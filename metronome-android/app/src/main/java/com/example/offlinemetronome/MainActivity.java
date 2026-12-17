package com.example.offlinemetronome;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.media.AudioAttributes;
import android.media.AudioDeviceInfo;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.media.MediaMetadata;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.os.VibratorManager;
import android.util.Base64;
import android.view.KeyEvent;
import android.view.View;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import androidx.core.content.FileProvider;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/** Landscape WebView. UI: assets/www (sync-web-assets.ps1). */
public class MainActivity extends Activity {
    private WebView web;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private AudioFocusRequest audioFocusRequest;
    private final AudioManager.OnAudioFocusChangeListener audioFocusListener = focusChange -> { };
    private MediaSession mediaSession;
    /** Метроном сейчас в PLAYING (движок/счёт). */
    private boolean mediaPlaying;
    /** До старта метронома уже играла чужая музыка (эвристика, не proof). */
    private boolean externalMusicLikely;
    /** Идёт внешний MEDIA_PAUSE / restore — игнор re-entrant onPause. */
    private boolean mediaDispatchGuard;
    private Mp4Encoder mp4Encoder;
    private Mp4Encoder mp4Mask;

    /** wired | bt-phones | bt-speaker | builtin. Wired includes USB and HDMI. */
    private String classifyRoute(AudioDeviceInfo[] devices) {
        boolean wired = false;
        boolean phones = false;
        boolean speaker = false;
        if (devices != null) {
            for (AudioDeviceInfo d : devices) {
                if (d == null) continue;
                int type = d.getType();
                if (isWiredOut(type)) {
                    wired = true;
                } else if (isBtPhoneType(type)) {
                    phones = true;
                } else if (isBtSpeakerType(type)) {
                    speaker = true;
                } else if (type == AudioDeviceInfo.TYPE_BLUETOOTH_A2DP
                        || type == AudioDeviceInfo.TYPE_BLUETOOTH_SCO) {
                    if (type == AudioDeviceInfo.TYPE_BLUETOOTH_SCO || isBudName(d.getProductName())) {
                        phones = true;
                    } else {
                        speaker = true;
                    }
                }
            }
        }
        if (wired) return "wired";
        if (phones && !speaker) return "bt-phones";
        if (speaker) return "bt-speaker";
        if (phones) return "bt-phones";
        return "builtin";
    }

    private static boolean isWiredOut(int type) {
        switch (type) {
            case AudioDeviceInfo.TYPE_WIRED_HEADPHONES:
            case AudioDeviceInfo.TYPE_WIRED_HEADSET:
            case AudioDeviceInfo.TYPE_USB_HEADSET:
            case AudioDeviceInfo.TYPE_USB_DEVICE:
            case AudioDeviceInfo.TYPE_LINE_ANALOG:
            case AudioDeviceInfo.TYPE_HDMI:
            case AudioDeviceInfo.TYPE_DOCK:
                return true;
            default:
                return false;
        }
    }

    private static boolean isBtPhoneType(int type) {
        if (Build.VERSION.SDK_INT >= 28 && type == AudioDeviceInfo.TYPE_HEARING_AID) return true;
        return Build.VERSION.SDK_INT >= 31 && type == AudioDeviceInfo.TYPE_BLE_HEADSET;
    }

    private static boolean isBtSpeakerType(int type) {
        return Build.VERSION.SDK_INT >= 31 && type == AudioDeviceInfo.TYPE_BLE_SPEAKER;
    }

    /** bud, pods, ear, headphone, airpods, freebuds, galaxy buds. Empty name is a speaker. */
    private static boolean isBudName(CharSequence name) {
        if (name == null) return false;
        String n = name.toString().toLowerCase(Locale.ROOT);
        if (n.isEmpty()) return false;
        return n.contains("bud")
                || n.contains("pods")
                || n.contains("ear")
                || n.contains("headphone")
                || n.contains("airpods")
                || n.contains("freebuds")
                || n.contains("galaxy buds");
    }

    private AudioDeviceInfo[] mediaOutputs(AudioManager am) {
        if (Build.VERSION.SDK_INT >= 33) {
            try {
                AudioAttributes attrs = new AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_MEDIA)
                        .build();
                List<AudioDeviceInfo> list = am.getAudioDevicesForAttributes(attrs);
                if (list != null && !list.isEmpty()) {
                    return list.toArray(new AudioDeviceInfo[0]);
                }
            } catch (Exception ignored) { /* fall through */ }
        }
        AudioDeviceInfo[] all = am.getDevices(AudioManager.GET_DEVICES_OUTPUTS);
        return all != null ? all : new AudioDeviceInfo[0];
    }

    private String currentAudioRoute() {
        try {
            AudioManager am = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
            if (am == null) return "builtin";
            return classifyRoute(mediaOutputs(am));
        } catch (Exception ignored) {
            return "builtin";
        }
    }

    public class MetroBridge {
        @JavascriptInterface
        /** Короткий импульс на сильную долю. Без post — меньше опоздания к щелчку. */
        public void vibrate(int ms) {
            doVibrate(ms);
        }

        /**
         * Read a file under assets/www (e.g. "data/fingerings.json").
         * Used when WebView fetch(file:///android_asset/...) fails.
         */
        @JavascriptInterface
        public String readWwwAsset(String relativePath) {
            if (relativePath == null) return null;
            String rel = relativePath.trim().replace('\\', '/');
            while (rel.startsWith("./")) rel = rel.substring(2);
            if (rel.startsWith("/")) rel = rel.substring(1);
            if (rel.startsWith("www/")) rel = rel.substring(4);
            if (rel.isEmpty() || rel.contains("..") || rel.startsWith("assets/")) return null;
            String assetPath = "www/" + rel;
            try (InputStream in = getAssets().open(assetPath);
                 ByteArrayOutputStream bos = new ByteArrayOutputStream(Math.max(4096, in.available()))) {
                byte[] buf = new byte[8192];
                int n;
                while ((n = in.read(buf)) >= 0) bos.write(buf, 0, n);
                return new String(bos.toByteArray(), StandardCharsets.UTF_8);
            } catch (Exception e) {
                return null;
            }
        }

        /**
         * Read a BINARY asset (voice samples) as Base64.
         * <p>
         * WebView often blocks fetch("file:///android_asset/..."), and the text
         * bridge above would corrupt audio bytes, so the JS side decodes this
         * Base64 into an ArrayBuffer and passes it to decodeAudioData.
         */
        @JavascriptInterface
        public String readWwwAssetBase64(String relativePath) {
            if (relativePath == null) return null;
            String rel = relativePath.trim().replace('\\', '/');
            while (rel.startsWith("./")) rel = rel.substring(2);
            if (rel.startsWith("/")) rel = rel.substring(1);
            if (rel.startsWith("www/")) rel = rel.substring(4);
            if (rel.isEmpty() || rel.contains("..") || rel.startsWith("assets/")) return null;
            String assetPath = "www/" + rel;
            try (InputStream in = getAssets().open(assetPath);
                 ByteArrayOutputStream bos = new ByteArrayOutputStream(Math.max(8192, in.available()))) {
                byte[] buf = new byte[16384];
                int n;
                while ((n = in.read(buf)) >= 0) bos.write(buf, 0, n);
                return Base64.encodeToString(bos.toByteArray(), Base64.NO_WRAP);
            } catch (Exception e) {
                return null;
            }
        }

        /**
         * Share one or more PNGs. payloadJson:
         * [{"name":"a.png","data":"<base64>"}, ...]
         * WebView file:// does not support navigator.share({files}).
         */
        @JavascriptInterface
        public void sharePngs(String payloadJson, String title, String text) {
            final String json = payloadJson != null ? payloadJson : "[]";
            final String t = title != null ? title : "Бой-Метроном";
            final String body = text != null ? text : "";
            mainHandler.post(() -> doSharePngs(json, t, body));
        }

        /**
         * Состояние метронома для native MediaSession / BT.
         * playing | paused | stopped (и legacy boolean через overloaded bridge из JS string).
         */
        @JavascriptInterface
        public void setPlaybackActive(boolean playing) {
            mainHandler.post(() -> applyPlaybackState(playing ? "playing" : "stopped"));
        }

        @JavascriptInterface
        public void setPlaybackState(String state) {
            final String s = state != null ? state : "stopped";
            mainHandler.post(() -> applyPlaybackState(s));
        }

        /** Закрыть Activity (двойной Back / после стопа метронома). */
        @JavascriptInterface
        public void finish() {
            mainHandler.post(() -> {
                try {
                    MainActivity.this.finish();
                } catch (Exception ignored) { /* */ }
            });
        }

        @JavascriptInterface
        public void beginMp4(int width, int height, String baseName) {
            final int w = width;
            final int h = height;
            final String name = baseName;
            mainHandler.post(() -> {
                try {
                    if (mp4Encoder == null) mp4Encoder = new Mp4Encoder(MainActivity.this);
                    mp4Encoder.begin(w, h, name);
                    notifyMp4Js("{\"ok\":true,\"phase\":\"begin\"}");
                } catch (Exception e) {
                    notifyMp4Js("{\"ok\":false,\"error\":\"" + esc(e.getMessage()) + "\"}");
                }
            });
        }

        @JavascriptInterface
        public void setMp4Pcm(String pcmBase64) {
            final String b64 = pcmBase64;
            mainHandler.post(() -> {
                try {
                    if (mp4Encoder != null) mp4Encoder.setPcmBase64(b64);
                    notifyMp4Js("{\"ok\":true,\"phase\":\"pcm\"}");
                } catch (Exception e) {
                    notifyMp4Js("{\"ok\":false,\"error\":\"" + esc(e.getMessage()) + "\"}");
                }
            });
        }

        @JavascriptInterface
        public void appendMp4Frame(String jpegBase64) {
            final String b64 = jpegBase64;
            mainHandler.post(() -> {
                try {
                    if (mp4Encoder == null) throw new IllegalStateException("no encoder");
                    mp4Encoder.appendJpegBase64(b64);
                    notifyMp4Js("{\"ok\":true,\"phase\":\"frame\"}");
                } catch (Exception e) {
                    notifyMp4Js("{\"ok\":false,\"error\":\"" + esc(e.getMessage()) + "\"}");
                }
            });
        }

        @JavascriptInterface
        public void beginMp4Pair(int width, int height, String baseName) {
            final int w = width;
            final int h = height;
            final String name = baseName == null || baseName.isEmpty() ? "boy-metronome" : baseName;
            mainHandler.post(() -> {
                try {
                    if (mp4Encoder == null) mp4Encoder = new Mp4Encoder(MainActivity.this);
                    if (mp4Mask == null) mp4Mask = new Mp4Encoder(MainActivity.this);
                    mp4Encoder.begin(w, h, name + "-color", true, 0);
                    int maskRate = Math.max(12_000_000, w * h * 8);
                    mp4Mask.begin(w, h, name + "-alpha", true, maskRate, true);
                    notifyMp4Js("{\"ok\":true,\"phase\":\"begin\"}");
                } catch (Exception e) {
                    notifyMp4Js("{\"ok\":false,\"error\":\"" + esc(e.getMessage()) + "\"}");
                }
            });
        }

        @JavascriptInterface
        public void appendMp4Pair(String colorBase64, String maskBase64) {
            final String color = colorBase64;
            final String mask = maskBase64;
            mainHandler.post(() -> {
                try {
                    if (mp4Encoder == null || mp4Mask == null) throw new IllegalStateException("no encoder");
                    mp4Encoder.appendJpegBase64(color);
                    mp4Mask.appendJpegBase64(mask);
                    notifyMp4Js("{\"ok\":true,\"phase\":\"frame\"}");
                } catch (Exception e) {
                    notifyMp4Js("{\"ok\":false,\"error\":\"" + esc(e.getMessage()) + "\"}");
                }
            });
        }

        @JavascriptInterface
        public void finishMp4Pair(String title, String text, boolean saveGallery) {
            final String t = title;
            final String body = text;
            final boolean gallery = saveGallery;
            mainHandler.post(() -> {
                try {
                    if (mp4Encoder == null || mp4Mask == null) throw new IllegalStateException("no encoder");
                    String colorPath = mp4Encoder.finishAndShare(t, body, gallery, false);
                    String maskPath = mp4Mask.finishAndShare(t == null ? "alpha" : t + " alpha", "", gallery, false);
                    mp4Encoder.shareFiles(new java.io.File(colorPath), new java.io.File(maskPath), t);
                    notifyMp4Js("{\"ok\":true,\"phase\":\"done\",\"path\":\"" + esc(colorPath) + "\"}");
                } catch (Exception e) {
                    notifyMp4Js("{\"ok\":false,\"error\":\"" + esc(e.getMessage()) + "\"}");
                }
            });
        }

        @JavascriptInterface
        public void finishMp4(String title, String text, boolean saveGallery) {
            final String t = title;
            final String body = text;
            final boolean gallery = saveGallery;
            mainHandler.post(() -> {
                try {
                    if (mp4Encoder == null) throw new IllegalStateException("no encoder");
                    String path = mp4Encoder.finishAndShare(t, body, gallery);
                    notifyMp4Js("{\"ok\":true,\"phase\":\"done\",\"path\":\"" + esc(path) + "\"}");
                } catch (Exception e) {
                    notifyMp4Js("{\"ok\":false,\"error\":\"" + esc(e.getMessage()) + "\"}");
                }
            });
        }

        /**
         * Вызов с жеста «Старт». WebView часто резолвит AudioContext.resume(),
         * не открыв AudioTrack, пока у Activity нет фокуса звука.
         */
        @JavascriptInterface
        public void warmAudio() {
            mainHandler.post(() -> warmAudioOnMain());
        }

        @JavascriptInterface
        public void requestPlaybackDuck() {
            mainHandler.post(() -> requestPlaybackDuck());
        }

        @JavascriptInterface
        public void releasePlaybackDuck() {
            mainHandler.post(() -> abandonMusicFocus());
        }

        /**
         * True when playback can leave the phone speaker: Bluetooth, a wired
         * headset, USB audio, HDMI. The built-in speaker alone is false.
         * getDevices lists present outputs, so a connected headset shows up
         * next to the speaker.
         */
        @JavascriptInterface
        public boolean hasExternalAudio() {
            return !"builtin".equals(currentAudioRoute());
        }

        /** builtin | bt-speaker | bt-phones | wired. Wired is the full mix. */
        @JavascriptInterface
        public String audioRoute() {
            return currentAudioRoute();
        }

        @JavascriptInterface
        public void cancelMp4() {
            mainHandler.post(() -> {
                if (mp4Encoder != null) mp4Encoder.cancel();
                if (mp4Mask != null) mp4Mask.cancel();
                notifyMp4Js("{\"ok\":true,\"phase\":\"cancel\"}");
            });
        }
    }

    private static String esc(String s) {
        if (s == null) return "";
        return s.replace("\\", "\\\\").replace("\"", "\\\"").replace("\n", " ");
    }

    private void notifyMp4Js(String json) {
        if (web == null) return;
        String payload = json != null ? json : "{}";
        web.evaluateJavascript(
            "(function(){try{if(window.__metroMp4Status)window.__metroMp4Status(" + JSONObject.quote(payload) + ");}catch(e){}})()",
            null
        );
    }

    private void doVibrate(int ms) {
        try {
            Vibrator vib;
            if (Build.VERSION.SDK_INT >= 31) {
                VibratorManager vm = (VibratorManager) getSystemService(Context.VIBRATOR_MANAGER_SERVICE);
                vib = vm != null ? vm.getDefaultVibrator() : null;
            } else {
                vib = (Vibrator) getSystemService(Context.VIBRATOR_SERVICE);
            }
            if (vib == null || !vib.hasVibrator()) return;
            // API 29+: сухой системный клик вместо жужжания.
            if (Build.VERSION.SDK_INT >= 29) {
                vib.vibrate(VibrationEffect.createPredefined(VibrationEffect.EFFECT_HEAVY_CLICK));
                return;
            }
            int duration = Math.max(1, Math.min(ms > 0 ? ms : 15, 40));
            if (Build.VERSION.SDK_INT >= 26) {
                vib.vibrate(VibrationEffect.createOneShot(duration, VibrationEffect.DEFAULT_AMPLITUDE));
            } else {
                vib.vibrate(duration);
            }
        } catch (Exception ignored) { /* */ }
    }

    private void doSharePngs(String payloadJson, String title, String text) {
        try {
            JSONArray arr = new JSONArray(payloadJson);
            if (arr.length() == 0) return;

            File dir = new File(getCacheDir(), "share");
            if (!dir.exists() && !dir.mkdirs()) return;
            File[] old = dir.listFiles();
            if (old != null) {
                for (File f : old) {
                    //noinspection ResultOfMethodCallIgnored
                    f.delete();
                }
            }

            ArrayList<Uri> uris = new ArrayList<>();
            String authority = getPackageName() + ".fileprovider";
            for (int i = 0; i < arr.length(); i++) {
                JSONObject o = arr.getJSONObject(i);
                String name = o.optString("name", "share_" + (i + 1) + ".png");
                name = name.replaceAll("[^a-zA-Z0-9._\\-\\u0400-\\u04FF]", "_");
                String lower = name.toLowerCase();
                boolean wav = lower.endsWith(".wav");
                if (!wav && !lower.endsWith(".png")) name = name + ".png";
                String b64 = o.optString("data", "");
                if (b64.isEmpty()) continue;
                int comma = b64.indexOf(',');
                if (b64.startsWith("data:") && comma >= 0) {
                    b64 = b64.substring(comma + 1);
                }
                byte[] bytes = Base64.decode(b64, Base64.DEFAULT);
                File out = new File(dir, name);
                try (FileOutputStream fos = new FileOutputStream(out)) {
                    fos.write(bytes);
                }
                Uri uri = FileProvider.getUriForFile(this, authority, out);
                uris.add(uri);
            }
            if (uris.isEmpty()) return;

            Intent intent;
            String mime = "image/png";
            if (!uris.isEmpty()) {
                String first = arr.optJSONObject(0) != null
                    ? arr.optJSONObject(0).optString("name", "")
                    : "";
                if (first.toLowerCase().endsWith(".wav")) mime = "audio/wav";
            }
            if (uris.size() == 1) {
                intent = new Intent(Intent.ACTION_SEND);
                intent.setType(mime);
                intent.putExtra(Intent.EXTRA_STREAM, uris.get(0));
            } else {
                intent = new Intent(Intent.ACTION_SEND_MULTIPLE);
                intent.setType(mime);
                intent.putParcelableArrayListExtra(Intent.EXTRA_STREAM, uris);
            }
            intent.putExtra(Intent.EXTRA_SUBJECT, title);
            if (text != null && !text.isEmpty()) {
                intent.putExtra(Intent.EXTRA_TEXT, text);
            }
            intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            Intent chooser = Intent.createChooser(intent, title);
            chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(chooser);
        } catch (Exception ignored) { /* */ }
    }

    @Override
    @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
    @SuppressWarnings("deprecation")
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        applyImmersive();

        mp4Encoder = new Mp4Encoder(this);

        web = new WebView(this);
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            web.setForceDarkAllowed(false);
        }
        setContentView(web);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(true);
        s.setAllowContentAccess(true);
        s.setAllowFileAccessFromFileURLs(true);
        s.setAllowUniversalAccessFromFileURLs(true);
        // Локальные скрипты не должны переживать обновление: иначе WebView
        // рисует старое арпеджиато и стирает стрелку.
        s.setCacheMode(WebSettings.LOAD_NO_CACHE);
        web.clearCache(true);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            s.setSafeBrowsingEnabled(false);
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            s.setAlgorithmicDarkeningAllowed(false);
        } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            s.setForceDark(WebSettings.FORCE_DARK_OFF);
        }

        web.addJavascriptInterface(new MetroBridge(), "MetroNative");

        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return false;
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onPermissionRequest(PermissionRequest request) {
                request.deny();
            }

            @Override
            public void onShowCustomView(View view, CustomViewCallback callback) {
                // document.requestFullscreen() без своего view глушит WebAudio,
                // а страница остаётся на месте. Отменяем на следующем кадре:
                // синхронный onCustomViewHidden из этого колбэка на части WebView
                // заходит в onHide рекурсивно. Activity и так immersive.
                mainHandler.post(() -> {
                    if (callback != null) callback.onCustomViewHidden();
                });
            }
        });

        web.loadUrl("file:///android_asset/www/index.html");
        ensureMediaSession();
    }

    /**
     * AVRCP (колонка, гарнитура) → MediaSession.Callback, не lifecycle Activity.
     * PLAYING: сессия активна. PAUSED/STOPPED: setActive(false), чтобы шторка/BT
     * снова управляли фоновой музыкой. Pause: сначала чужая музыка (best-effort).
     */
    private void ensureMediaSession() {
        if (mediaSession != null) return;
        mediaSession = new MediaSession(this, "OfflineMetronome");
        mediaSession.setFlags(MediaSession.FLAG_HANDLES_MEDIA_BUTTONS | MediaSession.FLAG_HANDLES_TRANSPORT_CONTROLS);
        mediaSession.setCallback(new MediaSession.Callback() {
            @Override
            public void onPlay() {
                // Сессия активна только пока метроном играет — Play сюда редко доходит.
                sendMediaCommand("play");
            }

            @Override
            public void onPause() {
                if (mediaDispatchGuard) return;
                if (mediaPlaying && externalMusicLikely) {
                    pauseExternalMusicThenRestoreSession();
                    return;
                }
                if (mediaPlaying) {
                    publishPlayback("paused");
                    sendMediaCommand("pause");
                }
            }

            @Override
            public void onStop() {
                if (mediaDispatchGuard) return;
                if (mediaPlaying) {
                    publishPlayback("stopped");
                    sendMediaCommand("stop");
                }
            }
        });
        try {
            mediaSession.setMetadata(new MediaMetadata.Builder()
                .putString(MediaMetadata.METADATA_KEY_TITLE, getString(R.string.app_name))
                .putString(MediaMetadata.METADATA_KEY_ARTIST, getString(R.string.app_name))
                .build());
        } catch (Exception ignored) { /* колонка и без подписи примет кнопку */ }
        publishPlayback("stopped");
    }

    private void sendMediaCommand(String cmd) {
        mainHandler.post(() -> {
            if (web == null) return;
            String arg = "stop".equals(cmd) ? "stop" : ("pause".equals(cmd) ? "pause" : "play");
            web.evaluateJavascript(
                "(function(){try{if(window.__metroMedia)window.__metroMedia('" + arg + "');}catch(e){}})()",
                null);
        });
    }

    private void applyPlaybackState(String state) {
        String s = state == null ? "stopped" : state.trim().toLowerCase(Locale.US);
        if ("playing".equals(s) || "true".equals(s) || "1".equals(s)) {
            // До активации своей сессии: чужая музыка ещё может отражаться в isMusicActive.
            if (!mediaPlaying) {
                try {
                    AudioManager am = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
                    externalMusicLikely = am != null && am.isMusicActive();
                } catch (Exception e) {
                    externalMusicLikely = false;
                }
            }
            publishPlayback("playing");
            return;
        }
        if ("paused".equals(s)) {
            externalMusicLikely = false;
            publishPlayback("paused");
            return;
        }
        externalMusicLikely = false;
        publishPlayback("stopped");
    }

    private void publishPlayback(String kind) {
        if (mediaSession == null) return;
        boolean playing = "playing".equals(kind);
        mediaPlaying = playing;
        long actions = PlaybackState.ACTION_PLAY
            | PlaybackState.ACTION_PAUSE
            | PlaybackState.ACTION_PLAY_PAUSE
            | PlaybackState.ACTION_STOP;
        int state = playing
            ? PlaybackState.STATE_PLAYING
            : ("paused".equals(kind) ? PlaybackState.STATE_PAUSED : PlaybackState.STATE_STOPPED);
        try {
            // PAUSED/STOPPED не держат сессию активной — иначе шторка перехватывает музыку.
            mediaSession.setActive(playing);
            mediaSession.setPlaybackState(new PlaybackState.Builder()
                .setActions(actions)
                .setState(state, PlaybackState.PLAYBACK_POSITION_UNKNOWN, playing ? 1f : 0f)
                .build());
        } catch (Exception ignored) { /* */ }
    }

    /**
     * Best-effort Pause чужому плееру. dispatchMediaKeyEvent не подтверждает доставку.
     * После пары KeyEvent — post restore своей PLAYING-сессии (следующий Pause → метроном).
     */
    private void pauseExternalMusicThenRestoreSession() {
        mediaDispatchGuard = true;
        try {
            if (mediaSession != null) mediaSession.setActive(false);
            AudioManager am = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
            if (am != null) {
                long now = SystemClock.uptimeMillis();
                am.dispatchMediaKeyEvent(new KeyEvent(now, now, KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_MEDIA_PAUSE, 0));
                am.dispatchMediaKeyEvent(new KeyEvent(now, now + 1, KeyEvent.ACTION_UP, KeyEvent.KEYCODE_MEDIA_PAUSE, 0));
            }
        } catch (Exception ignored) { /* fallback: следующий Pause остановит метроном */ }
        externalMusicLikely = false;
        mainHandler.postDelayed(() -> {
            try {
                if (mediaPlaying) publishPlayback("playing");
            } finally {
                mediaDispatchGuard = false;
            }
        }, 280);
    }

    private void releaseMediaSession() {
        if (mediaSession == null) return;
        try {
            mediaSession.setActive(false);
            mediaSession.release();
        } catch (Exception ignored) { /* */ }
        mediaSession = null;
    }

    private void applyImmersive() {
        getWindow().getDecorView().setSystemUiVisibility(
            View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                | View.SYSTEM_UI_FLAG_FULLSCREEN
                | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
        );
    }

    @Override
    public void onBackPressed() {
        if (web == null) {
            finish();
            return;
        }
        web.evaluateJavascript(
            "(function(){try{return !!(window.__metroHandleBack&&window.__metroHandleBack());}catch(e){return false;}})()",
            value -> runOnUiThread(() -> {
                boolean handled = "true".equals(value) || "\"true\"".equals(value);
                if (!handled) {
                    finish();
                }
            })
        );
    }

    private void warmAudioOnMain() {
        if (web != null) {
            web.onResume();
            web.resumeTimers();
        }
    }

    /**
     * Запасной фокус только на время щелчков, если без него контекст молчит.
     * MAY_DUCK не ставит чужой плеер на паузу (GAIN на onResume это делал).
     */
    private void requestPlaybackDuck() {
        try {
            AudioManager am = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
            if (am == null) return;
            if (audioFocusRequest == null) {
                AudioAttributes attrs = new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_MEDIA)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                    .build();
                audioFocusRequest = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK)
                    .setAudioAttributes(attrs)
                    .setOnAudioFocusChangeListener(audioFocusListener)
                    .setWillPauseWhenDucked(false)
                    .setAcceptsDelayedFocusGain(true)
                    .build();
            }
            am.requestAudioFocus(audioFocusRequest);
        } catch (Exception ignored) { /* щелчки и так могут идти поверх музыки */ }
    }

    private void abandonMusicFocus() {
        try {
            AudioManager am = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
            if (am != null && audioFocusRequest != null) am.abandonAudioFocusRequest(audioFocusRequest);
        } catch (Exception ignored) { /* */ }
    }

    @Override
    protected void onResume() {
        super.onResume();
        warmAudioOnMain();
        applyImmersive();
        publishPlayback(mediaPlaying ? "playing" : "stopped");
    }

    @Override
    protected void onPause() {
        abandonMusicFocus();
        if (web != null) web.onPause();
        super.onPause();
    }

    @Override
    protected void onDestroy() {
        releaseMediaSession();
        if (mp4Encoder != null) {
            mp4Encoder.cancel();
            mp4Encoder = null;
        }
        if (mp4Mask != null) {
            mp4Mask.cancel();
            mp4Mask = null;
        }
        if (web != null) {
            web.removeJavascriptInterface("MetroNative");
            web.loadUrl("about:blank");
            web.destroy();
            web = null;
        }
        super.onDestroy();
    }
}
