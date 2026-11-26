/**
 * MP4 export dialog + encode orchestration.
 */
import {
  BG_PRESETS,
  aspectSize,
  defaultVideoPrefs,
  normalizeFxList,
  normalizeVideoPrefs,
} from "./effects-model.js";
import {
  FPS,
  computeDurationSec,
  pcmToBase64,
  renderVideoFrame,
  renderOverlayPair,
} from "./video-renderer.js?v=ux52";
import { buildSongPcm, pcmToWavBytes } from "./song-pcm.js?v=ux35";
import { encodeMp4WithFrames, encodeMp4Pair, hasNativeMp4 } from "./mp4-bridge.js";
import { KEYS, formatTuning, tuningById } from "../theory.js";
import { t } from "../i18n.js?v=ux30";

function bytesToBase64(bytes) {
  let bin = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

async function shareSongAudio(song) {
  const pcm = buildSongPcm(song);
  const wav = pcmToWavBytes(pcm);
  const b64 = bytesToBase64(wav);
  const bridge = typeof window !== "undefined" ? window.MetroNative : null;
  if (bridge && typeof bridge.sharePngs === "function") {
    bridge.sharePngs(JSON.stringify([{ name: "metronome.wav", data: b64 }]), t("audioExport"), "");
    return;
  }
  const blob = new Blob([wav], { type: "audio/wav" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "metronome.wav";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

/**
 * @param {object} api
 * @param {() => object} api.getExportSong  full song payload for renderer
 * @param {() => object} api.getVideoPrefs
 * @param {(p: object) => void} api.setVideoPrefs
 * @param {() => void} [api.onExportDone]
 */
export function mountVideoExportUi(api) {
  let abort = null;

  function ensureFxToggle(dlg) {
    if (dlg.querySelector("#studio-video-fx")) return;
    const fingLabel = dlg.querySelector("#studio-video-fingering")?.closest("label");
    const lab = document.createElement("label");
    lab.className = "toggle studio-video-clicks";
    lab.innerHTML = `<span>${t("videoFx")}</span>
          <input type="checkbox" id="studio-video-fx" checked />`;
    if (fingLabel?.parentNode) fingLabel.parentNode.insertBefore(lab, fingLabel.nextSibling);
    else dlg.querySelector(".studio-video-dialog-card")?.appendChild(lab);
    lab.querySelector("#studio-video-fx")?.addEventListener("change", (e) => {
      const prefs = normalizeVideoPrefs({
        ...api.getVideoPrefs(),
        withFx: !!e.target.checked,
      });
      api.setVideoPrefs(prefs);
    });
  }

  function ensureDialog() {
    let dlg = document.getElementById("studio-video-export-dialog");
    if (dlg) {
      ensureFxToggle(dlg);
      return dlg;
    }
    dlg = document.createElement("div");
    dlg.id = "studio-video-export-dialog";
    dlg.className = "studio-video-dialog";
    dlg.hidden = true;
    dlg.innerHTML = `
      <div class="studio-video-dialog-card" role="dialog" aria-labelledby="studio-video-title">
        <h3 id="studio-video-title">${t("videoExportTitle")}</h3>
        <div class="chip-row" id="pro-export-tabs">
          <button type="button" class="chip is-on" data-export="video">${t("videoTab")}</button>
          <button type="button" class="chip is-ghost" data-export="audio">${t("audioTab")}</button>
        </div>
        <div data-video-only>
        <div class="studio-video-field">
          <span>${t("videoFrame")}</span>
          <div class="chip-row">
            <button type="button" class="chip" data-aspect="9:16">9:16</button>
            <button type="button" class="chip is-ghost" data-aspect="16:9">16:9</button>
          </div>
        </div>
        <div class="studio-video-field">
          <span>${t("videoBg")}</span>
          <div class="chip-row" id="studio-video-bgs"></div>
        </div>
        <div class="studio-video-field">
          <span>${t("videoLayers")}</span>
          <div class="chip-row">
            <button type="button" class="chip" data-layers="both">${t("videoBoth")}</button>
            <button type="button" class="chip is-ghost" data-layers="grid">${t("videoGrid")}</button>
            <button type="button" class="chip is-ghost" data-layers="scene">${t("videoScene")}</button>
          </div>
        </div>
        <label class="toggle studio-video-clicks"><span>${t("videoClicks")}</span>
          <input type="checkbox" id="studio-video-clicks" checked />
        </label>
        <label class="toggle studio-video-clicks"><span>${t("videoFingering")}</span>
          <input type="checkbox" id="studio-video-fingering" checked />
        </label>
        <label class="toggle studio-video-clicks"><span>${t("exportAllChords")}</span>
          <input type="checkbox" id="studio-video-all-chords" />
        </label>
        <label class="toggle studio-video-clicks"><span>${t("videoFx")}</span>
          <input type="checkbox" id="studio-video-fx" checked />
        </label>
        <label class="toggle studio-video-clicks"><span>${t("videoOverlay")}</span>
          <input type="checkbox" id="studio-video-overlay" />
        </label>
        </div>
        <p class="hint" id="studio-video-hint"></p>
        <div class="studio-video-progress" id="studio-video-progress" hidden>
          <div class="studio-video-bar"><i id="studio-video-bar-fill"></i></div>
          <span id="studio-video-progress-text">0%</span>
        </div>
        <div class="chip-row" style="justify-content:flex-end;gap:8px;margin-top:12px">
          <button type="button" class="chip is-ghost" id="studio-video-cancel">${t("cancel")}</button>
          <button type="button" class="chip is-on" id="studio-video-go">${t("videoExport")}</button>
        </div>
      </div>
    `;
    document.body.appendChild(dlg);

    const bgs = dlg.querySelector("#studio-video-bgs");
    for (const b of BG_PRESETS) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "chip is-ghost";
      btn.dataset.bg = b.id;
      btn.textContent = b.label;
      btn.style.borderBottom = `3px solid ${b.color}`;
      bgs.appendChild(btn);
    }

    dlg.addEventListener("click", (e) => {
      if (e.target === dlg) close();
    });
    dlg.querySelector("#studio-video-cancel")?.addEventListener("click", () => {
      if (abort) abort.abort();
      close();
    });
    dlg.querySelector("#studio-video-go")?.addEventListener("click", () => startExport());

    dlg.querySelectorAll("[data-aspect]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const prefs = normalizeVideoPrefs({ ...api.getVideoPrefs(), aspect: btn.dataset.aspect });
        api.setVideoPrefs(prefs);
        syncForm();
      });
    });
    dlg.querySelectorAll("[data-layers]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const prefs = normalizeVideoPrefs({ ...api.getVideoPrefs(), layers: btn.dataset.layers });
        api.setVideoPrefs(prefs);
        syncForm();
      });
    });
    bgs.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-bg]");
      if (!btn) return;
      const prefs = normalizeVideoPrefs({ ...api.getVideoPrefs(), bgId: btn.dataset.bg });
      api.setVideoPrefs(prefs);
      syncForm();
    });
    dlg.querySelector("#studio-video-clicks")?.addEventListener("change", (e) => {
      const prefs = normalizeVideoPrefs({
        ...api.getVideoPrefs(),
        withClicks: !!e.target.checked,
      });
      api.setVideoPrefs(prefs);
    });
    dlg.querySelector("#studio-video-fingering")?.addEventListener("change", (e) => {
      const prefs = normalizeVideoPrefs({
        ...api.getVideoPrefs(),
        showFingering: !!e.target.checked,
      });
      api.setVideoPrefs(prefs);
    });
    dlg.querySelector("#studio-video-fx")?.addEventListener("change", (e) => {
      const prefs = normalizeVideoPrefs({
        ...api.getVideoPrefs(),
        withFx: !!e.target.checked,
      });
      api.setVideoPrefs(prefs);
    });
    dlg.querySelector("#studio-video-all-chords")?.addEventListener("change", (e) => {
      api.setShowAllChordFills?.(!!e.target.checked);
    });
    dlg.querySelectorAll("[data-export]").forEach((btn) => {
      btn.addEventListener("click", () => {
        dlg.dataset.mode = btn.dataset.export === "audio" ? "audio" : "video";
        syncForm();
      });
    });

    return dlg;
  }

  function syncForm() {
    const dlg = ensureDialog();
    const prefs = normalizeVideoPrefs(api.getVideoPrefs());
    dlg.querySelectorAll("[data-aspect]").forEach((b) => {
      const on = b.dataset.aspect === prefs.aspect;
      b.classList.toggle("is-on", on);
      b.classList.toggle("is-ghost", !on);
    });
    dlg.querySelectorAll("[data-layers]").forEach((b) => {
      const on = b.dataset.layers === prefs.layers;
      b.classList.toggle("is-on", on);
      b.classList.toggle("is-ghost", !on);
    });
    dlg.querySelectorAll("[data-bg]").forEach((b) => {
      const on = b.dataset.bg === prefs.bgId;
      b.classList.toggle("is-on", on);
      b.classList.toggle("is-ghost", !on);
    });
    const clicks = dlg.querySelector("#studio-video-clicks");
    if (clicks) clicks.checked = prefs.withClicks !== false;
    const fing = dlg.querySelector("#studio-video-fingering");
    if (fing) fing.checked = prefs.showFingering !== false;
    const withFx = dlg.querySelector("#studio-video-fx");
    if (withFx) withFx.checked = prefs.withFx !== false;
    const allChords = dlg.querySelector("#studio-video-all-chords");
    const song = api.getExportSong();
    if (allChords) allChords.checked = !!song.showAllChordFills;
    const mode = dlg.dataset.mode === "audio" ? "audio" : "video";
    dlg.dataset.mode = mode;
    dlg.querySelectorAll("[data-video-only]").forEach((el) => {
      el.hidden = mode === "audio";
    });
    dlg.querySelectorAll("[data-export]").forEach((b) => {
      const on = b.dataset.export === mode;
      b.classList.toggle("is-on", on);
      b.classList.toggle("is-ghost", !on);
    });
    const go = dlg.querySelector("#studio-video-go");
    if (go) go.textContent = mode === "audio" ? t("audioExport") : t("videoExport");

    const dur = computeDurationSec(song);
    const hint = dlg.querySelector("#studio-video-hint");
    if (hint) {
      const native = hasNativeMp4();
      hint.textContent = mode === "audio"
        ? t("audioDur", { sec: dur.toFixed(1) })
        : (native
          ? `${t("videoDur", { sec: dur.toFixed(1) })} · ${FPS} fps · H.264`
          : t("videoNoNative", { sec: dur.toFixed(1) }));
    }
  }

  function open(mode) {
    const dlg = ensureDialog();
    if (mode === "audio" || mode === "video") dlg.dataset.mode = mode;
    dlg.hidden = false;
    syncForm();
  }

  function close() {
    const dlg = document.getElementById("studio-video-export-dialog");
    if (dlg) dlg.hidden = true;
    const prog = document.getElementById("studio-video-progress");
    if (prog) prog.hidden = true;
  }

  async function startExport() {
    const dlg = ensureDialog();
    const go = dlg.querySelector("#studio-video-go");
    const prog = dlg.querySelector("#studio-video-progress");
    const fill = dlg.querySelector("#studio-video-bar-fill");
    const ptext = dlg.querySelector("#studio-video-progress-text");
    if (go) go.disabled = true;
    if (prog) prog.hidden = false;

    abort = new AbortController();
    try {
      const song = api.getExportSong();
      const prefs = normalizeVideoPrefs(api.getVideoPrefs());
      song.videoPrefs = prefs;
      song.showAllChordFills = !!dlg.querySelector("#studio-video-all-chords")?.checked;
      song.fxByStep = prefs.withFx === false ? [] : normalizeFxList(song.fxByStep);
      if (dlg.dataset.mode === "audio") {
        await shareSongAudio(song);
        close();
        api.onExportDone?.();
        return;
      }
      const { w, h } = aspectSize(prefs.aspect);
      const dur = computeDurationSec(song);
      const totalFrames = Math.max(1, Math.ceil(dur * FPS));
      const canvas = document.createElement("canvas");

      let pcmBase64 = "";
      if (prefs.withClicks) {
        const pcm = buildSongPcm(song);
        pcmBase64 = pcmToBase64(pcm);
      }

      if (!hasNativeMp4()) {
        renderVideoFrame(canvas, Math.min(dur * 0.25, 2), song);
        const a = document.createElement("a");
        a.href = canvas.toDataURL("image/jpeg", 0.9);
        a.download = `${(song.meta?.songTitle || "export").replace(/\s+/g, "_")}_preview.jpg`;
        a.click();
        throw new Error("MP4 только в Android-сборке");
      }

      // Stream frames one-by-one (no full RAM buffer)
      const overlay = !!dlg.querySelector("#studio-video-overlay")?.checked;
      const frames = overlay
        ? {
          length: totalFrames,
          [Symbol.iterator]: function* () {
            for (let i = 0; i < totalFrames; i++) {
              yield renderOverlayPair(canvas, i / FPS, song);
            }
          },
        }
        : {
          length: totalFrames,
          [Symbol.iterator]: function* () {
            for (let i = 0; i < totalFrames; i++) {
              renderVideoFrame(canvas, i / FPS, song);
              yield canvas.toDataURL("image/jpeg", 0.85);
            }
          },
        };

      const encode = overlay ? encodeMp4Pair : encodeMp4WithFrames;
      await encode({
        width: w,
        height: h,
        baseName: song.meta?.songTitle || "boy-metronome",
        pcmBase64,
        frames,
        signal: abort.signal,
        title: song.meta?.songTitle || "Умный Блокнот-Метроном",
        text: "",
        saveGallery: true,
        onProgress: (p, i, n) => {
          if (fill) fill.style.width = `${Math.round(p * 100)}%`;
          if (ptext) ptext.textContent = `Кадр ${i}/${n}`;
        },
      });

      close();
      api.onExportDone?.();
    } catch (e) {
      const hint = dlg.querySelector("#studio-video-hint");
      if (hint) hint.textContent = e?.message || "Ошибка экспорта";
    } finally {
      if (go) go.disabled = false;
      abort = null;
    }
  }

  function bindExportButton() {
    document.getElementById("studio-video-export-btn")?.addEventListener("click", () => open());
  }

  return { open, close, bindExportButton, syncForm };
}

/** Build meta line fields from app state. */
export function buildMusicMeta(state) {
  const key = KEYS[state.keyIndex] || "Am";
  const t = tuningById(state.tuningId);
  const tuning = state.tuningDisplay === "name"
    ? (t?.label || "Standard")
    : formatTuning(t);
  const meter = `${state.beats}/4`;
  return {
    songTitle: state.songTitle || "Без названия",
    key,
    tuning,
    capo: state.capo | 0,
    bpm: Math.round((Number(state.bpm) || 100) * 100) / 100,
    meter,
  };
}
