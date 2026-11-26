package com.example.offlinemetronome;

import android.content.ClipData;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.media.MediaCodec;
import android.media.MediaCodecInfo;
import android.media.MediaFormat;
import android.media.MediaMuxer;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import android.util.Log;

import androidx.core.content.FileProvider;

import java.io.File;
import java.io.FileInputStream;
import java.io.OutputStream;
import java.nio.ByteBuffer;
import java.util.ArrayList;

/**
 * Encode JPEG frames (from WebView) into H.264 MP4 via MediaCodec + MediaMuxer.
 * Optional raw PCM 16-bit mono 44100 Hz muxed as AAC after video is encoded
 * (samples buffered so tracks can be added together).
 */
public final class Mp4Encoder {
    private static final String TAG = "Mp4Encoder";
    private static final int TIMEOUT_US = 10000;
    private static final int FRAME_RATE = 30;
    private static final int I_FRAME_INTERVAL = 1;
    private static final int AUDIO_SAMPLE_RATE = 44100;
    private static final int AUDIO_BIT_RATE = 128000;

    private static final class Sample {
        final byte[] data;
        final long ptsUs;
        final int flags;

        Sample(ByteBuffer buf, MediaCodec.BufferInfo info) {
            data = new byte[info.size];
            buf.position(info.offset);
            buf.limit(info.offset + info.size);
            buf.get(data);
            ptsUs = info.presentationTimeUs;
            flags = info.flags;
        }
    }

    private final Context context;
    private MediaCodec videoCodec;
    private File outFile;
    private int width;
    private int height;
    private long frameIndex;
    private byte[] audioPcm;
    private boolean finished;
    private boolean exactLuma;
    private MediaFormat videoFormat;
    private final ArrayList<Sample> videoSamples = new ArrayList<>();
    private final MediaCodec.BufferInfo bufferInfo = new MediaCodec.BufferInfo();

    public Mp4Encoder(Context context) {
        this.context = context.getApplicationContext();
    }

    public synchronized void begin(int w, int h, String baseName) throws Exception {
        begin(w, h, baseName, false, 0, false);
    }

    /** fullRange: метка 0–255. exactLuma: яркость пикселя пишется как есть, без сдвига 16. */
    public synchronized void begin(int w, int h, String baseName, boolean fullRange, int bitRate) throws Exception {
        begin(w, h, baseName, fullRange, bitRate, false);
    }

    public synchronized void begin(int w, int h, String baseName, boolean fullRange, int bitRate, boolean exactLuma) throws Exception {
        releaseInternal();
        width = (w / 2) * 2;
        height = (h / 2) * 2;
        if (width < 16 || height < 16) throw new IllegalArgumentException("bad size");
        this.exactLuma = exactLuma;
        frameIndex = 0;
        audioPcm = null;
        finished = false;
        videoFormat = null;
        videoSamples.clear();

        File dir = new File(context.getCacheDir(), "share");
        if (!dir.exists() && !dir.mkdirs()) throw new IllegalStateException("cache");
        String safe = (baseName != null ? baseName : "boy-metronome")
            .replaceAll("[^a-zA-Z0-9._\\-\\u0400-\\u04FF]", "_");
        if (safe.isEmpty()) safe = "boy-metronome";
        outFile = new File(dir, safe + "_" + System.currentTimeMillis() + ".mp4");

        MediaFormat format = MediaFormat.createVideoFormat(MediaFormat.MIMETYPE_VIDEO_AVC, width, height);
        format.setInteger(MediaFormat.KEY_COLOR_FORMAT,
            MediaCodecInfo.CodecCapabilities.COLOR_FormatYUV420SemiPlanar);
        int rate = bitRate > 0 ? bitRate : Math.max(2_500_000, width * height * 3);
        format.setInteger(MediaFormat.KEY_BIT_RATE, rate);
        if (fullRange) {
            format.setInteger(MediaFormat.KEY_COLOR_RANGE, MediaFormat.COLOR_RANGE_FULL);
        }
        format.setInteger(MediaFormat.KEY_FRAME_RATE, FRAME_RATE);
        format.setInteger(MediaFormat.KEY_I_FRAME_INTERVAL, I_FRAME_INTERVAL);

        videoCodec = MediaCodec.createEncoderByType(MediaFormat.MIMETYPE_VIDEO_AVC);
        try {
            videoCodec.configure(format, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE);
        } catch (Exception e) {
            format.setInteger(MediaFormat.KEY_COLOR_FORMAT,
                MediaCodecInfo.CodecCapabilities.COLOR_FormatYUV420Planar);
            videoCodec.configure(format, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE);
        }
        videoCodec.start();
    }

    public synchronized void setPcmBase64(String b64) {
        if (b64 == null || b64.isEmpty()) {
            audioPcm = null;
            return;
        }
        int comma = b64.indexOf(',');
        if (b64.startsWith("data:") && comma >= 0) b64 = b64.substring(comma + 1);
        audioPcm = Base64.decode(b64, Base64.DEFAULT);
    }

    public synchronized void appendJpegBase64(String b64) throws Exception {
        if (videoCodec == null || finished) throw new IllegalStateException("not started");
        if (b64 == null || b64.isEmpty()) return;
        int comma = b64.indexOf(',');
        if (b64.startsWith("data:") && comma >= 0) b64 = b64.substring(comma + 1);
        byte[] jpeg = Base64.decode(b64, Base64.DEFAULT);
        Bitmap bmp = BitmapFactory.decodeByteArray(jpeg, 0, jpeg.length);
        if (bmp == null) return;
        Bitmap scaled = bmp;
        if (bmp.getWidth() != width || bmp.getHeight() != height) {
            scaled = Bitmap.createScaledBitmap(bmp, width, height, true);
            if (scaled != bmp) bmp.recycle();
        }
        byte[] yuv = bitmapToNv12(scaled, width, height, exactLuma);
        scaled.recycle();
        queueVideoFrame(yuv, false);
        drainVideo(false);
        frameIndex++;
    }

    public synchronized String finishAndShare(String title, String text, boolean saveGallery) throws Exception {
        return finishAndShare(title, text, saveGallery, true);
    }

    public synchronized String finishAndShare(String title, String text, boolean saveGallery, boolean share) throws Exception {
        if (videoCodec == null || finished) throw new IllegalStateException("not started");
        queueVideoFrame(null, true);
        drainVideo(true);
        try {
            videoCodec.stop();
            videoCodec.release();
        } catch (Exception ignored) { /* */ }
        videoCodec = null;

        if (videoFormat == null || videoSamples.isEmpty()) {
            throw new IllegalStateException("no video");
        }

        ArrayList<Sample> audioSamples = new ArrayList<>();
        MediaFormat audioFormat = null;
        if (audioPcm != null && audioPcm.length > 0) {
            audioFormat = encodeAudioBuffered(audioSamples);
        }

        MediaMuxer muxer = new MediaMuxer(outFile.getAbsolutePath(), MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4);
        int vTrack = muxer.addTrack(videoFormat);
        int aTrack = -1;
        if (audioFormat != null) aTrack = muxer.addTrack(audioFormat);
        muxer.start();

        MediaCodec.BufferInfo info = new MediaCodec.BufferInfo();
        for (Sample s : videoSamples) {
            info.offset = 0;
            info.size = s.data.length;
            info.presentationTimeUs = s.ptsUs;
            info.flags = s.flags;
            muxer.writeSampleData(vTrack, ByteBuffer.wrap(s.data), info);
        }
        if (aTrack >= 0) {
            for (Sample s : audioSamples) {
                info.offset = 0;
                info.size = s.data.length;
                info.presentationTimeUs = s.ptsUs;
                info.flags = s.flags;
                muxer.writeSampleData(aTrack, ByteBuffer.wrap(s.data), info);
            }
        }
        muxer.stop();
        muxer.release();

        finished = true;
        File file = outFile;
        outFile = null;
        videoSamples.clear();
        audioPcm = null;

        if (file == null || !file.exists()) throw new IllegalStateException("no file");
        if (saveGallery) {
            try {
                saveToGallery(file, title);
            } catch (Exception e) {
                Log.w(TAG, "gallery save failed", e);
            }
        }
        if (share) shareFile(file, title, text);
        return file.getAbsolutePath();
    }

    public synchronized void cancel() {
        File f = outFile;
        releaseInternal();
        if (f != null && f.exists()) {
            //noinspection ResultOfMethodCallIgnored
            f.delete();
        }
    }

    private MediaFormat encodeAudioBuffered(ArrayList<Sample> outSamples) throws Exception {
        MediaFormat af = MediaFormat.createAudioFormat(MediaFormat.MIMETYPE_AUDIO_AAC, AUDIO_SAMPLE_RATE, 1);
        af.setInteger(MediaFormat.KEY_AAC_PROFILE, MediaCodecInfo.CodecProfileLevel.AACObjectLC);
        af.setInteger(MediaFormat.KEY_BIT_RATE, AUDIO_BIT_RATE);
        af.setInteger(MediaFormat.KEY_MAX_INPUT_SIZE, 16384);
        MediaCodec audioCodec = MediaCodec.createEncoderByType(MediaFormat.MIMETYPE_AUDIO_AAC);
        audioCodec.configure(af, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE);
        audioCodec.start();

        MediaFormat outFormat = null;
        int audioOffset = 0;
        final int bytesPerFrame = 2048;
        boolean inputDone = false;
        boolean outputDone = false;
        while (!outputDone) {
            if (!inputDone) {
                int inIx = audioCodec.dequeueInputBuffer(TIMEOUT_US);
                if (inIx >= 0) {
                    ByteBuffer inBuf = audioCodec.getInputBuffer(inIx);
                    inBuf.clear();
                    int remaining = audioPcm.length - audioOffset;
                    if (remaining <= 0) {
                        audioCodec.queueInputBuffer(inIx, 0, 0, 0, MediaCodec.BUFFER_FLAG_END_OF_STREAM);
                        inputDone = true;
                    } else {
                        int n = Math.min(bytesPerFrame, remaining);
                        inBuf.put(audioPcm, audioOffset, n);
                        long ptsUs = (audioOffset / 2L) * 1_000_000L / AUDIO_SAMPLE_RATE;
                        audioOffset += n;
                        audioCodec.queueInputBuffer(inIx, 0, n, ptsUs, 0);
                    }
                }
            }
            int outIx = audioCodec.dequeueOutputBuffer(bufferInfo, TIMEOUT_US);
            if (outIx == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
                outFormat = audioCodec.getOutputFormat();
            } else if (outIx >= 0) {
                ByteBuffer outBuf = audioCodec.getOutputBuffer(outIx);
                if ((bufferInfo.flags & MediaCodec.BUFFER_FLAG_CODEC_CONFIG) != 0) {
                    bufferInfo.size = 0;
                }
                if (bufferInfo.size > 0) {
                    outSamples.add(new Sample(outBuf, bufferInfo));
                }
                boolean eos = (bufferInfo.flags & MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0;
                audioCodec.releaseOutputBuffer(outIx, false);
                if (eos) outputDone = true;
            }
        }
        audioCodec.stop();
        audioCodec.release();
        if (outFormat == null) throw new IllegalStateException("no audio format");
        return outFormat;
    }

    private void queueVideoFrame(byte[] nv12, boolean eos) {
        int inIx = videoCodec.dequeueInputBuffer(100_000);
        if (inIx < 0) return;
        ByteBuffer inBuf = videoCodec.getInputBuffer(inIx);
        inBuf.clear();
        long ptsUs = frameIndex * 1_000_000L / FRAME_RATE;
        if (eos || nv12 == null) {
            videoCodec.queueInputBuffer(inIx, 0, 0, ptsUs, MediaCodec.BUFFER_FLAG_END_OF_STREAM);
        } else {
            inBuf.put(nv12);
            videoCodec.queueInputBuffer(inIx, 0, nv12.length, ptsUs, 0);
        }
    }

    private void drainVideo(boolean eos) {
        while (true) {
            int outIx = videoCodec.dequeueOutputBuffer(bufferInfo, eos ? 100_000 : TIMEOUT_US);
            if (outIx == MediaCodec.INFO_TRY_AGAIN_LATER) {
                if (!eos) return;
                continue;
            }
            if (outIx == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
                videoFormat = videoCodec.getOutputFormat();
                continue;
            }
            if (outIx < 0) return;
            ByteBuffer outBuf = videoCodec.getOutputBuffer(outIx);
            if ((bufferInfo.flags & MediaCodec.BUFFER_FLAG_CODEC_CONFIG) != 0) {
                // keep CSD in format; also store if size>0 for some devices
                if (bufferInfo.size > 0 && videoFormat == null) {
                    videoSamples.add(new Sample(outBuf, bufferInfo));
                }
            } else if (bufferInfo.size > 0) {
                videoSamples.add(new Sample(outBuf, bufferInfo));
            }
            boolean end = (bufferInfo.flags & MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0;
            videoCodec.releaseOutputBuffer(outIx, false);
            if (end) return;
            if (!eos) return;
        }
    }

    private static byte[] bitmapToNv12(Bitmap bmp, int w, int h, boolean exactLuma) {
        int[] argb = new int[w * h];
        bmp.getPixels(argb, 0, w, 0, 0, w, h);
        byte[] yuv = new byte[w * h * 3 / 2];
        int yIndex = 0;
        int uvIndex = w * h;
        for (int j = 0; j < h; j++) {
            for (int i = 0; i < w; i++) {
                int c = argb[j * w + i];
                int r = (c >> 16) & 0xff;
                int g = (c >> 8) & 0xff;
                int b = c & 0xff;
                int y = exactLuma ? g : (((66 * r + 129 * g + 25 * b + 128) >> 8) + 16);
                yuv[yIndex++] = (byte) Math.max(0, Math.min(255, y));
                if ((j % 2) == 0 && (i % 2) == 0) {
                    int u = ((-38 * r - 74 * g + 112 * b + 128) >> 8) + 128;
                    int v = ((112 * r - 94 * g - 18 * b + 128) >> 8) + 128;
                    // NV12: UVUV
                    yuv[uvIndex++] = (byte) Math.max(0, Math.min(255, u));
                    yuv[uvIndex++] = (byte) Math.max(0, Math.min(255, v));
                }
            }
        }
        return yuv;
    }

    private void shareFile(File file, String title, String text) {
        String authority = context.getPackageName() + ".fileprovider";
        Uri uri = FileProvider.getUriForFile(context, authority, file);
        Intent intent = new Intent(Intent.ACTION_SEND);
        intent.setType("video/mp4");
        intent.putExtra(Intent.EXTRA_STREAM, uri);
        intent.putExtra(Intent.EXTRA_SUBJECT, title != null ? title : "Бой-Метроном");
        if (text != null && !text.isEmpty()) intent.putExtra(Intent.EXTRA_TEXT, text);
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
        Intent chooser = Intent.createChooser(intent, title != null ? title : "Бой-Метроном");
        chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        context.startActivity(chooser);
    }

    /** Два ролика одной шторкой. ClipData нужен, чтобы Android 11+ отдал чтение обоих Uri. */
    public void shareFiles(File color, File mask, String title) {
        if (color == null || mask == null || !color.exists() || !mask.exists()) return;
        String authority = context.getPackageName() + ".fileprovider";
        Uri u1 = FileProvider.getUriForFile(context, authority, color);
        Uri u2 = FileProvider.getUriForFile(context, authority, mask);
        ArrayList<Uri> uris = new ArrayList<>();
        uris.add(u1);
        uris.add(u2);
        Intent intent = new Intent(Intent.ACTION_SEND_MULTIPLE);
        intent.setType("video/mp4");
        intent.putParcelableArrayListExtra(Intent.EXTRA_STREAM, uris);
        intent.putExtra(Intent.EXTRA_SUBJECT, title != null ? title : "Бой-Метроном");
        ClipData clip = ClipData.newUri(context.getContentResolver(), "color", u1);
        clip.addItem(new ClipData.Item(u2));
        intent.setClipData(clip);
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
        Intent chooser = Intent.createChooser(intent, title != null ? title : "Бой-Метроном");
        chooser.setClipData(clip);
        chooser.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
        context.startActivity(chooser);
    }

    private void saveToGallery(File file, String title) throws Exception {
        String name = file.getName();
        ContentValues values = new ContentValues();
        values.put(MediaStore.Video.Media.DISPLAY_NAME, name);
        values.put(MediaStore.Video.Media.MIME_TYPE, "video/mp4");
        values.put(MediaStore.Video.Media.TITLE, title != null ? title : name);
        if (Build.VERSION.SDK_INT >= 29) {
            values.put(MediaStore.Video.Media.RELATIVE_PATH, Environment.DIRECTORY_MOVIES + "/BoyMetronome");
            values.put(MediaStore.Video.Media.IS_PENDING, 1);
        }
        ContentResolver cr = context.getContentResolver();
        Uri uri = cr.insert(MediaStore.Video.Media.EXTERNAL_CONTENT_URI, values);
        if (uri == null) throw new IllegalStateException("insert");
        try (OutputStream os = cr.openOutputStream(uri);
             FileInputStream in = new FileInputStream(file)) {
            if (os == null) throw new IllegalStateException("stream");
            byte[] buf = new byte[8192];
            int n;
            while ((n = in.read(buf)) >= 0) os.write(buf, 0, n);
        }
        if (Build.VERSION.SDK_INT >= 29) {
            values.clear();
            values.put(MediaStore.Video.Media.IS_PENDING, 0);
            cr.update(uri, values, null, null);
        }
    }

    private void releaseInternal() {
        try {
            if (videoCodec != null) {
                videoCodec.stop();
                videoCodec.release();
            }
        } catch (Exception ignored) { /* */ }
        videoCodec = null;
        videoSamples.clear();
        videoFormat = null;
        outFile = null;
        finished = false;
        frameIndex = 0;
        audioPcm = null;
    }
}
