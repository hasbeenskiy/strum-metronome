/**
 * Voice assets — the only place that knows where the recorded samples live.
 *
 * Separation of environments:
 *   • Web site / GitHub checkout — no voice files, no voice presets.
 *     IS_MOBILE_APP is false, so nothing here is ever called for sound.
 *   • Android APK — the .webm/.opus files are packed into assets/www/audio
 *     at build time and loaded locally. Users never pay for them.
 *
 * The module holds no synthesis: if a file is missing it asks the caller for
 * a placeholder buffer (see sound-presets.js), so the audio engine never has
 * to know whether a word came from disk or from code.
 */

/**
 * Are we inside the Android app?
 *
 * The Java bridge exists only in the APK, which makes it a reliable marker.
 * `window.__METRO_MOBILE__` overrides it for debugging a mobile build in a
 * desktop browser.
 */
export const IS_MOBILE_APP = (() => {
  try {
    if (typeof window === "undefined") return false;
    if (typeof window.__METRO_MOBILE__ === "boolean") return window.__METRO_MOBILE__;
    return !!(window.MetroNative && typeof window.MetroNative.readWwwAsset === "function");
  } catch {
    return false;
  }
})();

/** Words of the count; the index matches the file name (1.webm, 2.webm, ...). */
export const VOICE_WORDS = {
  en: ["One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine"],
  ru: ["Раз", "Два", "Три", "Четыре", "Пять", "Шесть", "Семь", "Восемь", "Девять"],
};

/** How many words the meter needs (2..9). */
export function voiceWordCount(beats) {
  return Math.max(2, Math.min(VOICE_WORDS.ru.length, Number(beats) || 4));
}

export function voiceLang(preset) {
  return preset === "voice_ru" ? "ru" : "en";
}

/** Word for a beat, cut to the meter (4/4 can never yield "девять"). */
export function voiceWordAt(preset, beats, index) {
  const words = VOICE_WORDS[voiceLang(preset)];
  const n = voiceWordCount(beats);
  return words[Math.max(0, Math.min(n - 1, Number(index) | 0))];
}

/* ------------------------------------------------------------------ */
/* Paths                                                               */
/* ------------------------------------------------------------------ */

const VOICE_DIR = "audio";
const VOICE_EXTS = ["webm", "mp3", "wav"];

function isAndroidAssetUrl() {
  try {
    return /android_asset/i.test(String(globalThis.location?.href || ""));
  } catch {
    return false;
  }
}

/**
 * Candidate URLs for one word.
 *
 * A leading slash (`/assets/audio/1.webm`) is never used: the app is served
 * from `file:///android_asset/www/index.html`, so an absolute path would
 * resolve to `file:///assets/...` and 404.
 */
export function voiceCandidates(preset, index) {
  const rel = `${VOICE_DIR}/${voiceLang(preset)}/${index + 1}`;
  const out = [];
  const push = (u) => { if (u && !out.includes(u)) out.push(u); };

  for (const ext of VOICE_EXTS) {
    push(`${rel}.${ext}`);
    try {
      const base = globalThis.document?.baseURI || globalThis.location?.href;
      if (base) push(new URL(`${rel}.${ext}`, base).href);
    } catch { /* ignore */ }
    if (isAndroidAssetUrl()) push(`file:///android_asset/www/${rel}.${ext}`);
  }
  return out;
}

/** Relative asset paths, used for the native base64 bridge. */
export function voiceBridgePaths(preset, index) {
  const rel = `${VOICE_DIR}/${voiceLang(preset)}/${index + 1}`;
  return VOICE_EXTS.map((ext) => `${rel}.${ext}`);
}

/* ------------------------------------------------------------------ */
/* Reading                                                             */
/* ------------------------------------------------------------------ */

async function fetchDecode(ctx, url) {
  const res = await fetch(url, { cache: "force-cache" });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const bytes = await res.arrayBuffer();
  if (!bytes || !bytes.byteLength) throw new Error("empty file");
  return await ctx.decodeAudioData(bytes);
}

function base64ToArrayBuffer(b64) {
  const bin = globalThis.atob(String(b64));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i) & 0xff;
  return out.buffer;
}

/**
 * Decode a sample through the native bridge.
 *
 * WebView often refuses to `fetch('file:///android_asset/...')`, which is why
 * the APK exposes `readWwwAssetBase64`. Base64 keeps the bytes intact where
 * the text bridge would corrupt them.
 */
async function bridgeDecode(ctx, preset, index) {
  const bridge = globalThis.window?.MetroNative;
  if (!bridge || typeof bridge.readWwwAssetBase64 !== "function") return null;
  for (const rel of voiceBridgePaths(preset, index)) {
    let b64 = null;
    try {
      b64 = bridge.readWwwAssetBase64(rel);
    } catch {
      b64 = null;
    }
    if (!b64) continue;
    try {
      return await ctx.decodeAudioData(base64ToArrayBuffer(b64));
    } catch { /* try the next extension */ }
  }
  return null;
}

const _voiceCache = new Map();

/** Drop decoded packs (e.g. after the files change on disk). */
export function clearVoiceCache() {
  _voiceCache.clear();
}

/**
 * Load the voice buffers for a preset and meter.
 *
 * Only the APK ever reaches this: on the web the voice presets are not shown,
 * so the call never happens. Every word is resolved independently — a missing
 * 3.webm only affects "Три".
 *
 * @param {AudioContext} ctx
 * @param {"voice_ru"|"voice_en"} preset
 * @param {number} beats meter size
 * @param {(beatIndex: number) => AudioBuffer} placeholder used when a file is absent
 * @returns {Promise<AudioBuffer[]>} indexed by beat number
 */
export function loadVoiceBuffers(ctx, preset, beats, placeholder) {
  const n = voiceWordCount(beats);
  const key = `${preset}|${n}|${ctx.sampleRate}`;
  if (_voiceCache.has(key)) return _voiceCache.get(key);

  const job = (async () => {
    const out = new Array(n);
    for (let i = 0; i < n; i++) {
      let decoded = null;

      for (const url of voiceCandidates(preset, i)) {
        try {
          decoded = await fetchDecode(ctx, url);
          break;
        } catch { /* next candidate */ }
      }

      // In the APK the fetch may be blocked by the WebView: use the bridge.
      if (!decoded && IS_MOBILE_APP) {
        decoded = await bridgeDecode(ctx, preset, i);
      }

      out[i] = decoded || (typeof placeholder === "function" ? placeholder(i) : null);
    }
    return out;
  })();

  _voiceCache.set(key, job);
  return job;
}
