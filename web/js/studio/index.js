/**
 * Effects and export bootstrap (FX + video/audio export).
 */
import { defaultVideoPrefs, normalizeFxList, normalizeVideoPrefs } from "./effects-model.js";
import { mountEffectsMode } from "./effects-mode.js?v=ux48";
import { mountVideoExportUi, buildMusicMeta } from "./video-export-ui.js?v=ux66";

/**
 * @param {object} ctx
 * @param {object} ctx.state
 * @param {import('../strum.js').StrumGrid} ctx.strum
 * @param {() => void} ctx.persist
 * @param {() => void} ctx.markSongDirty
 */
export function bootStudio(ctx) {
  if (!Array.isArray(ctx.state.fxByStep)) ctx.state.fxByStep = [];
  if (!ctx.state.videoPrefs) ctx.state.videoPrefs = defaultVideoPrefs();

  const effects = mountEffectsMode({
    strum: ctx.strum,
    getState: () => ctx.state,
    patchStudioState: (patch) => {
      if (patch.fxByStep) ctx.state.fxByStep = normalizeFxList(patch.fxByStep);
      ctx.markSongDirty?.();
    },
    persistSong: () => ctx.persist?.(),
    confirmDialog: (opts) => ctx.confirmDialog?.(opts) ?? Promise.resolve(false),
    getSoundingStrings: () => ctx.getSoundingStrings?.() || [],
    onFxStringsChange: (strings) => ctx.onFxStringsChange?.(strings),
    onFxModeChange: (on) => ctx.onFxModeChange?.(on),
    onChordPeek: (at) => ctx.onChordPeek?.(at),
  });

  const exportUi = mountVideoExportUi({
    getVideoPrefs: () => normalizeVideoPrefs(ctx.state.videoPrefs),
    setVideoPrefs: (p) => {
      ctx.state.videoPrefs = normalizeVideoPrefs(p);
      ctx.persist?.();
    },
    getExportSong: () => ctx.buildExportSong(),
    setShowAllChordFills: (on) => {
      ctx.state.showAllChordFills = !!on;
      const box = document.getElementById("show-all-chord-fills");
      if (box) box.checked = !!on;
      ctx.strum.showAllChordFills = !!on;
      ctx.strum.draw?.();
      ctx.persist?.();
    },
    onExportDone: () => {},
  });

  function syncStudioChrome() {
    effects.ensureChrome();
    effects.redraw();
    try { ctx.onStudioChrome?.(); } catch { /* */ }
  }

  syncStudioChrome();

  return {
    syncStudioChrome,
    effects,
    exportUi,
    buildMusicMeta,
    normalizeFxList,
    normalizeVideoPrefs,
  };
}

export { buildMusicMeta, normalizeFxList, normalizeVideoPrefs, defaultVideoPrefs };
