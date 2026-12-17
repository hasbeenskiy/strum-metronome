import {
  name,
  ACCIDENTALS,
  BEATS,
  BEATS_PRIMARY,
  KEYS,
  MAJOR,
  MINOR,
  MAJOR_SUFFIX,
  MINOR_SUFFIX,
  SHARED_SUFFIX,
  forMeter,
  normalizeSubdiv,
  alternatePattern,
  allDownPattern,
  clearPattern,
  isMutedStep,
  isSounding,
  isPairStep,
  isPalmStep,
  stripPair,
  withPair,
  isAllRests,
  nextCandidates,
  firstChordCandidates,
  basicTriads,
  keySignatureNotes,
  germanDisplayChord,
  fromGermanChord,
  percent,
  rhythmKeyIndex,
  rootOf,
  isMinorChord,
  compose,
  suffixLabel,
  tempoLabel,
  meterLabel,
  chords,
  romans,
  transposeChord,
  preferFlatForKey,
  spellChordForKey,
  formatKeyName,
  fingeringNameAliases,
  rootPitchClass,
  TUNINGS,
  tuningById,
  formatTuning,
  romanForChord,
  fifthsFromRhythm,
  minorFromRhythm,
  eventsFromGridChords,
  normalizeChordEvents,
  barCountFromEvents,
  remapChordEvents,
  stepCount,
  chordAtStep,
  remapStepValues,
  wouldLoseMeterDataOnCoarser,
} from "./theory.js?v=ux32";
import { MicTuner } from "./pitch.js";
import { MetronomeEngine } from "./metronome.js?v=ux84";
import {
  createTempoMap,
  normalizeTempoPoints,
  normalizeTempoShape,
  prepareTempo,
  barsUntilNextPoint,
  nextTempoChange,
  buildStepTimes,
} from "./tempo-map.js";
import {
  SOUND_PRESETS,
  normalizeSoundPreset,
  isVoicePreset,
  playbackPreset,
  VOICE_COUNT_ENABLED,
} from "./sound-presets.js?v=ux35";
import { IS_MOBILE_APP } from "./voice-assets.js";
import { CircleOfFifths } from "./circle.js";
import { StrumGrid, GUTTER as STRUM_GUTTER, VISIBLE_BARS, COUNT_H as STRUM_COUNT_H, STRUM_H as STRUM_ROW_H } from "./strum.js?v=ux37";
import {
  DRUM_KIT,
  DRUM_IDS,
  normalizeDrumList,
  drumMap,
  toggleDrum,
  removeDrumInst,
  buildDefaultDrums,
  splitInst,
  paintDrums,
} from "./drums.js";
import { mountDrumEditor } from "./drum-editor.js?v=ux47";
import {
  HELP_START_MD,
  HELP_ABOUT_MD,
  HELP_START_MD_EN,
  HELP_ABOUT_MD_EN,
} from "./help-content.js";
import {
  t,
  initLang,
  setLang,
  getLang,
  applyDomI18n,
  onLangChange,
  normalizeLang,
  isExplicitLang,
  detectDeviceLang,
} from "./i18n.js?v=ux45";
import { shareBeatStrike } from "./share-card.js?v=ux35";
import {
  STRING_NAMES,
  emptyFingering,
  normalizeFingering,
  parseFretToken,
  drawChordDiagram,
  hitTestDiagram,
  startChordGlowLoop,
  stopChordGlowLoop,
  soundingStringNumbers,
  songFretRows,
  rowsForFingering,
} from "./fretboard.js?v=ux7";
import { stringsFromFingering } from "./string-pitch.js?v=ux4";
import {
  bootStudio,
  buildMusicMeta,
  normalizeFxList,
  normalizeVideoPrefs,
  defaultVideoPrefs,
} from "./studio/index.js?v=ux66";
import { fxCovering } from "./studio/effects-model.js";

const store = {
  load(key, fallback) {
    try {
      const v = localStorage.getItem(key);
      return v == null ? fallback : JSON.parse(v);
    } catch {
      return fallback;
    }
  },
  save(key, value) {
    localStorage.setItem(key, JSON.stringify(value));
  },
};

/** Постоянные ячейки разборов в localStorage (`songSlots`). */
const SONG_SLOT_COUNT = 7;

/** Saved ru|en wins; otherwise device language. Never writes localStorage. */
function resolveStartupLang() {
  const saved = store.load("lang", null);
  if (isExplicitLang(saved)) return saved;
  return detectDeviceLang();
}

const state = {
  mode: "tuner",
  fifths: 0,
  minor: true,
  pickKeyOnly: false,
  piece: store.load("piece", []),
  bpm: (() => {
    const v = Number(store.load("bpm", 100));
    return Number.isFinite(v) ? Math.round(v * 100) / 100 : 100;
  })(),
  /** Смены темпа со 2-го такта: { bar, bpm }, bar с нуля. Такт 1 — поле BPM. */
  tempoPoints: [],
  /** Форма отрезка с 1-го такта: step | line. У каждой следующей точки своя shape. */
  tempoShape: "step",
  /** Подробности темпа свёрнуты, пока не нажата кнопка. */
  tempoDetailOpen: false,
  beats: store.load("beats", 4),
  subdiv: normalizeSubdiv(store.load("subdiv", 2)),
  pattern: store.load("pattern", null),
  patternsLinked: store.load("patternsLinked", true) !== false,
  barPatterns: null,
  /** null в клетке — 80. Число — своя громкость 0–100. */
  dynamics: null,
  barDynamics: null,
  /** Галочка только рисует заливку. На звук не влияет. */
  strokeVolumeFill: store.load("strokeVolumeFill", false) === true,
  keyIndex: store.load("keyIndex", 21),
  /** null = авто по имени Key; true = ♭; false = ♯ (только отображение). */
  keyPreferFlat: (() => {
    const v = store.load("keyPreferFlat", null);
    return v === true || v === false ? v : null;
  })(),
  keyHelpOpen: false,
  /** Черновик смены формы (до OK): at + исходный аккорд. */
  formDraftAt: -1,
  formDraftOriginal: null,
  gridChords: store.load("gridChords", ["—"]),
  chordEvents: null,
  barCount: 4,
  fingerings: {},
  flagChord: null,
  capo: Math.max(0, Math.min(7, Number(store.load("capo", 0)) || 0)),
  // Имена в сетке хранятся как аппликатура (что зажимаете).
  // «Под капо» / «Как звучит» — только вид, без транспонирования записи.
  chordView: store.load("chordView", "shapes") === "sounding" ? "sounding" : "shapes",
  /** Тумблер капо: "-" формы вниз / Key как звучит; "+" формы на месте / Key вверх. */
  capoSign: store.load("capoSign", "-") === "+" ? "+" : "-",
  /**
   * Якорь для галочки «Сохранить тональность»: не едет при смене капо с Keep off.
   * Обновляется при выборе Key и при снятии Keep (до +n).
   */
  capoKeepKeyIndex: (() => {
    const raw = store.load("capoKeepKeyIndex", null);
    if (raw == null || raw === "") {
      const k = Number(store.load("keyIndex", 21));
      return Number.isFinite(k) ? Math.max(0, Math.min(KEYS.length - 1, k | 0)) : 21;
    }
    const n = Number(raw);
    return Number.isFinite(n) ? Math.max(0, Math.min(KEYS.length - 1, n | 0)) : 21;
  })(),
  tuningId: store.load("tuningId", "standard") || "standard",
  sound: store.load("sound", true),
  clickWholes: store.load("clickWholes", true) !== false,
  // По умолчанию только целые доли 1–4; «выделенные» — по желанию
  clickSelected: store.load("clickSelected", false) === true,
  drumsSound: store.load("drumsSound", true) !== false,
  showRomans: store.load("showRomans", false) === true,
  altUp: true,
  tapLatencyMs: (() => {
    const n = Number(store.load("tapLatencyMs", 0));
    return clampTapLatency(n);
  })(),
  // «Под музыку»: первый тап — доля 1, без щелчков метронома. По умолчанию выкл.
  tapWithMusic: store.load("tapWithMusic", false) === true,
  /** Протап только в такте начала выделенного аккорда. */
  tapOneBar: store.load("tapOneBar", false) === true,
  editStrokes: true,
  tabPanelCollapsed: false,
  expandFingering: false,
  lang: initLang(resolveStartupLang()),
  songTitle: store.load("songTitle", "") || "",
  // Связь черновика с постоянной ячейкой (после Open/Save); null = только буфер.
  activeSlotIndex: (() => {
    const raw = store.load("activeSlotIndex", null);
    if (raw == null || raw === "") return null;
    const n = Number(raw);
    return Number.isInteger(n) && n >= 0 && n < SONG_SLOT_COUNT ? n : null;
  })(),
  songDirty: false,
  vibe: store.load("vibe", false) === true,
  /** Общая громкость 0–200, шаг 5. 100 — эталон. */
  masterVolume: (() => {
    const n = Number(store.load("masterVolume", 100));
    const pct = Number.isFinite(n) ? Math.max(0, Math.min(200, n)) : 100;
    return Math.round(pct / 5) * 5;
  })(),
  editIndex: -1,
  manualEditIndex: -1,
  pendingInsertAt: -1,
  selectedChordAt: -1,
  rangePhase: null,
  rangeStartAt: -1,
  fingeringDockOpen: store.load("fingeringDockOpen", false) === true,
  expandKeyboard: store.load("expandKeyboard", store.load("fingeringTall", false) === true) === true,
  // Подготовительный такт перед стартом — по умолчанию вкл.
  countIn: store.load("countIn", true) !== false,
  // Старт → сразу разворот сетки (можно выкл. в настройках)
  expandOnStart: store.load("expandOnStart", true) !== false,
  // Подсветка текущего аккорда при игре в полноэкране
  highlightPlayExpand: store.load("highlightPlayExpand", true) !== false,
  // При игре — заливка всех диапазонов аккордов своими цветами
  showAllChordFills: store.load("showAllChordFills", false) === true,
  // Другой тембр на 1-й счёт (по умолчанию вкл.)
  accentBeat1: store.load("accentBeat1", true) !== false,
  germanNotation: store.load("germanNotation", false) === true,
  // Звук боя выключен, пока его не включат в настройках.
  guitarSound: store.load("guitarSound", false) === true,
  // Общая громкость нетронутых ударов. Своего ползунка нет: громкость ставится на стрелке.
  guitarDynamics: 80,
  guitarUpGain: (() => {
    const n = Number(store.load("guitarUpGain", 0.72));
    return Number.isFinite(n) ? Math.max(0.15, Math.min(1, n)) : 0.72;
  })(),
  guitarUpBright: (() => {
    const n = Number(store.load("guitarUpBright", 1.28));
    return Number.isFinite(n) ? Math.max(1, Math.min(2, n)) : 1.28;
  })(),
  // Звуковой пак метронома: wood | digital | drums | voice_en | voice_ru
  soundPreset: normalizeSoundPreset(store.load("soundPreset", "wood")),

  // Барабанные акценты, нарисованные на сетке: [{at, inst}] (Pro)
  drumsByStep: normalizeDrumList(store.load("drumsByStep", [])),
  // false = pattern follows the strum arrows (template), true = user drew it
  drumsCustom: store.load("drumsCustom", false) === true,
  selectedDrumAt: -1,
  drumBrush: "kick",
  fingeringActiveId: store.load("fingeringActiveId", {}) || {},
  tuningDisplay: store.load("tuningDisplay", "name") === "notes" ? "notes" : "name",
  addChordFormMode: false,
  /** Раскрытый список всех основных ступеней под %-чипами. */
  metroAllDegreesOpen: false,
  metroSetupOpen: store.load("metroSetupOpen", false) === true,
  addChordPanelOpen: store.load("addChordPanelOpen", false) === true,
  keyPickerOpen: false,
  keyPickerMore: false,
  meterPickerOpen: false,
  /** FX placements on the grid. */
  fxByStep: normalizeFxList(store.load("fxByStep", [])),
  videoPrefs: normalizeVideoPrefs(store.load("videoPrefs", defaultVideoPrefs())),
  metroTab: ["songs", "setup", "rhythm", "tempo", "settings"].includes(store.load("metroTab", "songs"))
    ? store.load("metroTab", "songs")
    : "songs",
  overlayRow: -1,
  histogram: new Array(12).fill(0),
};

if (!state.pattern || isAllRests(state.pattern)) {
  state.pattern = alternatePattern(state.beats, state.subdiv);
} else {
  state.pattern = forMeter(state.pattern, state.beats, state.subdiv);
}
{
  const spb = stepCount(state.beats, state.subdiv);
  const savedEvents = store.load("chordEvents", null);
  const savedBars = store.load("barCount", null);
  if (Array.isArray(savedEvents) && savedEvents.length) {
    state.barCount = Math.max(1, Number(savedBars) || barCountFromEvents(savedEvents, spb));
    state.chordEvents = normalizeChordEvents(savedEvents, state.barCount * spb);
  } else {
    state.chordEvents = eventsFromGridChords(state.gridChords, state.beats, state.subdiv);
    state.barCount = Math.max(1, state.gridChords?.length || 1);
  }
  // Энгармоника под Key (Gbm→F#m при F#m и наоборот)
  state.chordEvents = state.chordEvents.map((e) => ({
    at: e.at,
    chord: e.chord && e.chord !== "—" ? spellForKey(e.chord) : e.chord,
  }));
  state.gridChords = state.chordEvents.map((e) => e.chord);
  const savedBarPats = store.load("barPatterns", null);
  if (Array.isArray(savedBarPats) && savedBarPats.length) {
    state.barPatterns = savedBarPats.map((p) => forMeter(p || state.pattern, state.beats, state.subdiv));
  } else {
    state.barPatterns = null;
    if (state.patternsLinked !== false) state.patternsLinked = true;
  }
  state.dynamics = remapStepValues(store.load("dynamics", null), state.beats, state.subdiv);
  const savedBarDyn = store.load("barDynamics", null);
  if (Array.isArray(savedBarDyn) && savedBarDyn.length) {
    state.barDynamics = savedBarDyn.map((row) => remapStepValues(row, state.beats, state.subdiv));
  } else {
    state.barDynamics = null;
  }
}
syncKeyFromIndex();

const $ = (id) => document.getElementById(id);

const els = {
  panelTuner: $("panel-tuner"),
  panelMetro: $("panel-metro"),
  modeBtns: [...document.querySelectorAll(".mode-btn")],
  noteName: $("note-name"),
  centsLabel: $("cents-label"),
  centsNeedle: $("cents-needle"),
  tunerStatus: $("tuner-status"),
  micBtn: $("mic-btn"),
  circleHint: $("circle-hint"),
  keyLine: $("key-line"),
  builderCard: $("builder-card"),
  builderTitle: $("builder-title"),
  builderClose: $("builder-close"),
  builderExpand: $("builder-expand"),
  builderDetails: $("builder-details"),
  builderManualInput: $("builder-manual-input"),
  builderManualApply: $("builder-manual-apply"),
  builderAddNew: $("builder-add-new"),
  suffixRow: $("suffix-row"),
  pieceSlots: $("piece-slots"),
  rankedRow: $("ranked-row"),
  applyKey: $("apply-key"),
  metroStatus: $("metro-status"),
  bpmValue: $("bpm-value"),
  tempoName: $("tempo-name"),
  bpmTapHint: $("bpm-tap-hint"),
  metroKey: $("metro-key"),
  keyHelp: $("key-help"),
  keyAccidental: $("key-accidental"),
  metroKeyMeta: $("metro-key-meta"),
  keySigHint: $("key-sig-hint"),
  keyPicker: $("key-picker"),
  metroSounding: $("metro-sounding"),
  setupToggle: $("setup-toggle"),
  setupSummary: $("setup-summary"),
  setupChevron: $("setup-chevron"),
  metroSetup: document.querySelector(".metro-setup"),
  metroSetupBody: $("metro-setup-body"),
  capoRow: $("capo-row"),
  capoLabel: $("capo-label"),
  capoActions: $("capo-actions"),
  capoToShapes: $("capo-to-shapes"),
  capoToSounding: $("capo-to-sounding"),
  tuningRow: $("tuning-row"),
  tuningNotes: $("tuning-notes"),
  meterRow: $("meter-row"),
  meterMore: $("meter-more"),
  meterPicker: $("meter-picker"),
  subdivRow: $("subdiv-row"),
  gridChordsRow: $("grid-chords-row"),
  manualChordInput: $("manual-chord-input"),
  manualChordAdd: $("manual-chord-add"),
  manualChordEdit: $("manual-chord-edit"),
  manualChordHint: $("manual-chord-hint"),
  metroRankedRow: $("metro-ranked-row"),
  metroFormRow: $("metro-form-row"),
  elClickWholes: $("click-wholes"),
  elClickSelected: $("click-selected"),
  showRomansToggle: $("show-romans"),
  vibeToggle: $("vibe-toggle"),
  startStop: $("start-stop"),
  chordsFullscreen: $("chords-fullscreen"),
  manualChordForm: $("manual-chord-form"),
  addChordCancel: $("add-chord-cancel"),
  expandKeyboardToggle: $("expand-keyboard"),
  countInToggle: $("count-in"),
  expandOnStartToggle: $("expand-on-start"),
  highlightPlayExpandToggle: $("highlight-play-expand"),
  showAllChordFillsToggle: $("show-all-chord-fills"),
  accentBeat1Toggle: $("accent-beat1"),
  germanNotationToggle: $("german-notation"),
  fingeringChordName: $("fingering-chord-name"),
  fingeringToGrid: $("fingering-to-grid"),
  subdivCycle: $("subdiv-cycle"),
  countInOverlay: $("count-in-overlay"),
  countInLabel: $("count-in-label"),
  chordsOverlay: $("chords-overlay"),
  chordsOverlayGrid: $("chords-overlay-grid"),
  chordsOverlayClose: $("chords-overlay-close"),
  tapOverlay: $("tap-overlay"),
  tapOverlayTitle: $("tap-overlay-title"),
  tapOverlayHint: $("tap-overlay-hint"),
  tapOverlayValue: $("tap-overlay-value"),
  tapOverlayClose: $("tap-overlay-close"),
  tapTarget: $("tap-target"),
  tapRhythmPad: $("tap-rhythm-pad"),
  tapRhythmTarget: $("tap-rhythm-target"),
  tapRhythmDone: $("tap-rhythm-done"),
  tapLatency: $("tap-latency"),
  guitarSoundToggle: $("guitar-sound"),
  strokeVolumeFill: $("stroke-volume-fill"),
  tapWithMusic: $("tap-with-music"),
  tapOneBar: $("tap-one-bar"),
  tapBeats: $("tap-beats"),
  jointEditBtn: $("joint-edit-btn"),
  patternPerBarBtn: $("pattern-per-bar"),
  patternAlternate: $("pattern-alternate"),
  strumExpandBtn: $("strum-expand-btn"),
  strumEditStrokes: $("strum-edit-strokes"),
  strumSelectChord: $("strum-select-chord"),
  strumScroll: $("strum-scroll"),
  addChordBelow: $("add-chord-below"),
  addChordDock: $("add-chord-dock"),
  addChordToggle: $("add-chord-toggle"),
  addChordBody: $("add-chord-body"),
  addChordChevron: $("add-chord-chevron"),
  chordFlagName: $("chord-flag-name"),
  chordFlagDiag: $("chord-flag-diag"),
  chordFlagEdit: $("chord-flag-edit"),
  fingeringDock: $("fingering-dock"),
  fingeringDockToggle: $("fingering-dock-toggle"),
  fingeringDockBody: $("fingering-dock-body"),
  fingeringDockChevron: $("fingering-dock-chevron"),
  fingeringEditor: $("fingering-editor"),
  fingeringTitle: $("fingering-title"),
  fingeringClose: $("fingering-close"),
  fingeringBase: $("fingering-base"),
  fingeringShapeLabel: $("fingering-shape-label"),
  fingeringCapo: $("fingering-capo"),
  fingeringEditDiag: $("fingering-edit-diag"),
  fingeringAudition: $("fingering-audition"),
  fingeringStrings: $("fingering-strings"),
  fingeringSave: $("fingering-save"),
  fingeringClear: $("fingering-clear"),
  gridCard: document.querySelector(".grid-card"),
  strumCanvas: $("strum"),
};

const circleCanvas = $("circle");
const circle = circleCanvas
  ? new CircleOfFifths(circleCanvas, {
    onChordTap: (idx, minor) => onSector(idx, minor),
    onCenterTap: () => {
      state.pickKeyOnly = true;
      if (els.circleHint) els.circleHint.textContent = "Сектор — только тональность";
    },
  })
  : null;

const strum = new StrumGrid($("strum"), {
  onPatternChanged: (p, bar) => {
    applyBarPattern(bar, p);
  },
  onInsertAt: (at) => beginInsertAt(at),
  onSelectEvent: (at, { fromLabel } = {}) => {
    if (at < 0) {
      state.selectedChordAt = -1;
      clearRangeDraft();
      state.flagChord = null;
      refreshFingeringDock(null);
      refreshRangeHint();
      refreshMetroRanked();
      syncChordDelete();
      return;
    }
    const ev = state.chordEvents.find((e) => e.at === at);
    // Один тап по аккорду — выделение и смена (панель «Добавить аккорд»)
    if (fromLabel) {
      state.selectedChordAt = at;
      if (ev && ev.chord && ev.chord !== "—") {
        state.flagChord = ev.chord;
        updateChordFlagForEvent(ev);
      } else {
        state.flagChord = null;
        refreshFingeringDock(null);
      }
      armRangeStart(at);
      refreshMetroRanked();
      syncChordDelete();
      beginEditEvent(at, { focusInput: false });
      openAddChordUnlessUserCollapsed();
      return;
    }
    state.selectedChordAt = at;
    if (ev && (!ev.chord || ev.chord === "—")) {
      beginEditEvent(at, { focusInput: false });
      armRangeStart(at);
      syncChordDelete();
      return;
    }
    if (ev) {
      state.flagChord = ev.chord;
      updateChordFlagForEvent(ev);
    }
    armRangeStart(at);
    refreshMetroRanked();
    syncChordDelete();
  },
  // Удержание аккорда — меню копировать / вставить / сдвиг / очистить
  onHoldEvent: (info) => {
    openChordHoldMenu(info);
  },
  onRangeClick: (at) => handleRangeClick(at),
  onStrokeOptions: (info) => openStrokeOptMenu(info),
  onCycleStep: (cur, step) => cycleStrokeForTemplate(cur, step),
  onSeekPlay: (info) => startMetroFromSeek(info),
});

// Drum taps are intercepted in the capture phase by drum-editor.js, exactly
// like effects-mode does for FX, so StrumGrid needs no extra flag.

// Drum accents are painted on top of the strum grid (same technique as FX).
const _origStrumDraw = strum.draw.bind(strum);
strum.draw = function patchedDrawWithDrums() {
  _origStrumDraw();
  if (!drumsVisible()) return;
  try {
    const list = normalizeDrumList(state.drumsByStep, strum.loopSteps());
    if (!list.length) return;
    const W = strum._contentWidth();
    const layout = strum._layout(W);
    paintDrums(strum.ctx, {
      layout,
      rows: strum.visibleCount(),
      blockH: strum._blockH(),
      countH: STRUM_COUNT_H,
      strumH: STRUM_ROW_H,
      windowStart: strum.windowStart || 0,
      map: drumMap(list),
      selected: state.selectedDrumAt ?? -1,
    });
  } catch (err) {
    // A paint problem must never break the grid or swallow the tap.
    console.warn("drums paint failed", err);
  }
};

let drumEditor = null;
let chartSoundSig = "";

function guitarStringsAt(absStep) {
  const chord = chordAtStep(state.chordEvents, absStep);
  if (!chord || chord === "—" || chord === "-") return null;
  return {
    chord,
    strings: stringsFromFingering({
      tuningNotes: tuningById(state.tuningId).notes,
      fingering: getFingering(chord),
      capo: state.capo,
    }),
  };
}

const engine = new MetronomeEngine({
  onTick: (beat, bar) => {
    if (beat < 0) {
      strum.setActive(-1, 0);
      state.overlayRow = -1;
      state.flagChord = null;
      highlightOverlayChord(-1);
      highlightGridChord(-1);
      updateChordFlag(-1, -1);
      stopTempoReadout();
      return;
    }
    const bars = Math.max(1, state.barCount);
    const barIdx = ((bar % bars) + bars) % bars;
    const spb = stepCount(state.beats, state.subdiv);
    const abs = barIdx * spb + beat;
    strum.setActive(beat, barIdx);
    state.overlayRow = abs;
    highlightOverlayChord(abs);
    highlightGridChord(abs);
    syncProGlowFromAbs(abs);
    updateChordFlag(barIdx, abs);
    soundingBar = bar;
    if (state.tempoPoints.length) {
      ensureTempoReadout();
      const glance = engine.tempoGlance();
      paintBpmReadout(glance?.bpm ?? state.bpm, !!glance?.moving);
      return;
    }
    paintBpmReadout(state.bpm, false);
  },
});
engine.guitarForStep = guitarStringsAt;
engine.guitarLevelFor = (bar, step) => cellDynamics(bar, step) / 100;
engine.setMasterVolume(state.masterVolume);

const MAX_GRID_CHORDS = 32;
const MAX_PIECE = 16;
let mic = null;
let holdTimer = null;
let holdFired = false;
const tapTimes = [];
let rhythmTap = null;
strum.strokeEditsBlocked = () => !!rhythmTap?.active;
let tapOverlayMode = null; // "bpm" | "rhythm"

function flashTapTarget(el) {
  const node = el || els.tapTarget;
  if (!node) return;
  node.classList.remove("is-hit");
  void node.offsetWidth;
  node.classList.add("is-hit");
  setTimeout(() => node.classList.remove("is-hit"), 160);
}

let bpmBumpTimer = 0;
function bumpBpmReadout() {
  const el = document.getElementById("bpm-value");
  if (!el) return;
  el.classList.remove("is-bump");
  void el.offsetWidth;
  el.classList.add("is-bump");
  clearTimeout(bpmBumpTimer);
  bpmBumpTimer = setTimeout(() => el.classList.remove("is-bump"), 180);
}

function renderTapBeats(count, active = 0) {
  if (!els.tapBeats) return;
  const n = Math.max(2, count | 0);
  if (els.tapBeats.childElementCount !== n) {
    els.tapBeats.innerHTML = "";
    for (let i = 0; i < n; i++) {
      const b = document.createElement("span");
      b.className = "tap-beat";
      b.textContent = String(i + 1);
      els.tapBeats.appendChild(b);
    }
  }
  [...els.tapBeats.children].forEach((el, i) => {
    el.classList.toggle("is-on", i === active);
  });
}

function openTapOverlay(mode) {
  tapOverlayMode = mode;
  if (!els.tapOverlay) return;
  els.tapOverlay.hidden = false;
  const latency = mode === "latency";
  if (els.tapOverlayTitle) {
    els.tapOverlayTitle.textContent = latency ? t("tapCalibrateTitle") : "Tap BPM";
  }
  if (els.tapOverlayValue) els.tapOverlayValue.textContent = "";
  if (els.tapBeats) els.tapBeats.hidden = true;
  if (els.tapOverlayHint) {
    els.tapOverlayHint.textContent = latency ? t("tapCalibrateHint") : t("tapOverlayHintBpm");
  }
}

function escapeHtml(s) {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    // Quotes too: this value is used inside HTML attributes (voice URI).
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Простой markdown → HTML: **жирный**, *курсив*, списки -, ## заголовки, --- */
function mdInline(s) {
  let t = escapeHtml(s);
  t = t.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  t = t.replace(/(^|[^*\w])\*([^*\n]+)\*(?!\*)/g, "$1<em>$2</em>");
  t = t.replace(/`([^`]+)`/g, "<code>$1</code>");
  t = t.replace(/«([^»]+)»/g, "«$1»");
  return t;
}

function mdToHelpHtml(text) {
  const lines = String(text || "").replace(/\r\n/g, "\n").trim().split("\n");
  const out = [];
  let list = null;
  const flushList = () => {
    if (!list) return;
    out.push(`<ul>${list.map((li) => `<li>${li}</li>`).join("")}</ul>`);
    list = null;
  };
  for (const raw of lines) {
    const line = raw.trimEnd();
    const trimmed = line.trim();
    if (!trimmed) {
      flushList();
      continue;
    }
    if (/^---+$/.test(trimmed)) {
      flushList();
      out.push("<hr>");
      continue;
    }
    const h = trimmed.match(/^(#{1,3})\s+(.+)$/);
    if (h) {
      flushList();
      const lvl = h[1].length;
      out.push(`<h${lvl + 2}>${mdInline(h[2])}</h${lvl + 2}>`);
      continue;
    }
    const li = trimmed.match(/^[-*•]\s+(.+)$/);
    if (li) {
      if (!list) list = [];
      list.push(mdInline(li[1]));
      continue;
    }
    flushList();
    out.push(`<p>${mdInline(trimmed)}</p>`);
  }
  flushList();
  return out.join("");
}

function helpStartMd() {
  return getLang() === "en" ? HELP_START_MD_EN : HELP_START_MD;
}

const APP_VERSION = "1.0.0";

function helpAboutMd() {
  const body = getLang() === "en" ? HELP_ABOUT_MD_EN : HELP_ABOUT_MD;
  const ver = getLang() === "en" ? `Version ${APP_VERSION}.` : `Версия ${APP_VERSION}.`;
  return `${body.trimEnd()}\n\n${ver}\n`;
}

function fillHelpPanel(panelId, text, { force = false } = {}) {
  const body = document.getElementById(panelId);
  if (!body) return;
  if (!force && body.dataset.loaded === "1") return;
  body.innerHTML = mdToHelpHtml(text);
  body.dataset.loaded = "1";
}

function reloadHelpPanels() {
  fillHelpPanel("help-body-start", helpStartMd(), { force: true });
  fillHelpPanel("help-body-about", helpAboutMd(), { force: true });
  try { window.__metroStudio?.syncStudioChrome?.(); } catch { /* */ }
}

function setHelpTab(tab) {
  const next = tab === "about" ? "about" : "start";
  document.querySelectorAll("[data-help-tab]").forEach((btn) => {
    const on = btn.dataset.helpTab === next;
    btn.classList.toggle("is-on", on);
    btn.setAttribute("aria-selected", on ? "true" : "false");
  });
  document.querySelectorAll("[data-help-panel]").forEach((panel) => {
    panel.hidden = panel.dataset.helpPanel !== next;
  });
  try { window.__metroStudio?.syncStudioChrome?.(); } catch { /* */ }
}

function openHelp() {
  const overlay = document.getElementById("help-overlay");
  if (!overlay) return;
  overlay.hidden = false;
  pushUiLayer("help");
  setHelpTab("start");
  reloadHelpPanels();
}

function closeHelp() {
  const overlay = document.getElementById("help-overlay");
  if (overlay) overlay.hidden = true;
  popUiLayer("help", true);
  try { window.__metroStudio?.syncStudioChrome?.(); } catch { /* */ }
}

function untitledTitle() {
  return t("untitled");
}

function syncLangChips() {
  const lang = getLang();
  document.querySelectorAll("[data-lang]").forEach((btn) => {
    const on = btn.dataset.lang === lang;
    btn.classList.toggle("is-on", on);
    btn.classList.toggle("is-ghost", !on);
  });
}

/* ---------------- Sound preset picker ---------------- */

function selectedSoundPreset() {
  return normalizeSoundPreset(state.soundPreset);
}

function syncSoundChips() {
  const cur = selectedSoundPreset();
  document.querySelectorAll("[data-sound]").forEach((btn) => {
    // Web build ships without the recorded voice: the pack simply does not
    // exist there, so its chip stays hidden instead of showing a dead option.
    // In the APK the same chips become visible.
    if (isVoicePreset(btn.dataset.sound)) {
      btn.hidden = !VOICE_COUNT_ENABLED || !IS_MOBILE_APP;
      if (btn.hidden) return;
    }
    const on = btn.dataset.sound === cur;
    btn.classList.toggle("is-on", on);
    btn.classList.toggle("is-ghost", !on);
    btn.classList.remove("is-locked");
    btn.title = "";
  });
}

function bindSoundPicker() {
  document.querySelectorAll("[data-sound]").forEach((btn) => {
    btn.addEventListener("click", () => setSoundPreset(btn.dataset.sound));
  });

  syncSoundChips();
}

/** Switch the sound pack (wood / digital / drums / voice_ru / voice_en). */
function setSoundPreset(id, { persist = true, preview = true } = {}) {
  const next = playbackPreset(id);
  // Голос временно выключен: пак не выбирается и не ждёт файлы.
  if (isVoicePreset(normalizeSoundPreset(id)) && !VOICE_COUNT_ENABLED) return;
  // Voice packs exist only in the APK (the samples are not in the repo).
  if (isVoicePreset(next) && !IS_MOBILE_APP) return;
  const changed = next !== state.soundPreset;
  state.soundPreset = next;
  if (persist) store.save("soundPreset", next);
  // First entry into the drums pack: lay the template down from the arrows.
  // Without this the pack would be silent, because drums only play painted
  // accents.
  if (next === "drums" && (!normalizeDrumList(state.drumsByStep, strum.loopSteps()).length || !strumHasArrows())) {
    state.drumsByStep = buildDrumTemplate();
    state.drumsCustom = false;
    store.save("drumsCustom", false);
    persistDrums();
  }
  if (next === "drums") {
    state.drumsSound = true;
    if (persist) store.save("drumsSound", true);
  }
  if (engine) engine.setSettings({ soundPreset: next, drumsSound: state.drumsSound !== false });
  if (next === "drums") syncDrumsToEngine();
  syncSoundChips();
  syncClickUi();
  syncExpandChrome();
  // Drum toolbar only exists in the drums pack.
  try { drumEditor?.ensure?.(); drumEditor?.sync?.(); } catch { /* */ }
  if (preview && changed) {
    try { engine?.preview("whole"); } catch { /* */ }
  }
}

/* ---------------- Drum accents on the grid ---------------- */

/** Drum editor is available whenever the drums pack is selected. */
function drumsVisible() {
  return selectedSoundPreset() === "drums";
}

/** Push the current accents into the engine so the scheduler uses them. */
function syncDrumsToEngine() {
  if (!engine) return;
  const list = normalizeDrumList(state.drumsByStep, strum.loopSteps());
  // barCount grows forever while playing, so the engine must know where the
  // song loop ends — drum accents repeat every loopBars bars.
  engine.setSettings({ drums: drumMap(list), loopBars: Math.max(1, strum.barCount | 0) });
}

function persistDrums() {
  store.save("drumsByStep", normalizeDrumList(state.drumsByStep, strum.loopSteps()));
}

/**
 * Tap on a grid cell while the drum editor is open.
 * Brush "eraser" clears the whole cell; an instrument brush adds/removes that
 * one layer, so a snare can sit on top of a hi-hat.
 */
/**
 * Cells affected by one drum edit.
 *
 * Mirrors how strum strokes work (see applyBarPattern):
 *   «Общий ритм» on  -> the edit applies to that cell in EVERY bar
 *   «Разный бой» off -> only the tapped cell changes
 */
function drumTargetsFor(abs, spb, bars) {
  if (!state.patternsLinked) return [abs];
  const cell = abs % spb;
  const out = [];
  for (let bar = 0; bar < bars; bar++) out.push(bar * spb + cell);
  return out;
}

/** Place / remove one instrument layer on a cell (drum brush). */
function placeDrumAt(abs) {
  if (!drumsVisible()) return;
  const loop = strum.loopSteps();
  const spb = Math.max(1, strum.stepsPerBar());
  const bars = Math.max(1, strum.barCount | 0);
  const at = ((abs % loop) + loop) % loop;
  const brush = state.drumBrush;
  if (!DRUM_IDS.includes(brush)) return;

  let list = normalizeDrumList(state.drumsByStep, loop);
  const targets = drumTargetsFor(at, spb, bars).filter((t) => t < loop);
  // One decision for the whole group: if the brush is already there everywhere,
  // the tap removes it everywhere; otherwise it is added everywhere.
  const everywhere = targets.every((t) => {
    const d = list.find((x) => x.at === t);
    return d && splitInst(d.inst).includes(brush);
  });
  for (const t of targets) {
    list = everywhere ? removeDrumInst(list, t, brush, loop) : toggleDrum(list, t, brush, loop);
  }
  state.drumsByStep = normalizeDrumList(list, loop);
  state.selectedDrumAt = at;
  markDrumsCustom();
  afterDrumEdit();
}

/** Eraser: wipe the cell (or the same cell in every bar when linked). */
function eraseDrumAt(abs) {
  if (!drumsVisible()) return;
  const loop = strum.loopSteps();
  const spb = Math.max(1, strum.stepsPerBar());
  const bars = Math.max(1, strum.barCount | 0);
  const at = ((abs % loop) + loop) % loop;
  const drop = new Set(drumTargetsFor(at, spb, bars).filter((t) => t < loop));
  state.drumsByStep = normalizeDrumList(state.drumsByStep, loop).filter((d) => !drop.has(d.at));
  state.selectedDrumAt = at;
  markDrumsCustom();
  afterDrumEdit();
}

/** User touched the drum grid: stop auto-regenerating from strum arrows. */
function markDrumsCustom() {
  if (state.drumsCustom) return;
  state.drumsCustom = true;
  store.save("drumsCustom", true);
}

/**
 * While the drum pattern is still the template, it follows the strum arrows:
 * change a stroke and the drums change with it. Once the user draws anything,
 * their pattern wins and this does nothing.
 */
function refreshDrumsIfAuto() {
  if (state.drumsCustom) return;
  if (selectedSoundPreset() !== "drums") return;
  if (!strum) return;
  state.drumsByStep = buildDrumTemplate();
  persistDrums();
  syncDrumsToEngine();
}

function afterDrumEdit() {
  persistDrums();
  syncDrumsToEngine();
  drumEditor?.sync?.();
  strum.draw();
}

function setDrumBrush(inst) {
  const allowed = [...DRUM_IDS, "eraser"];
  if (!allowed.includes(inst)) return;
  state.drumBrush = inst;
  store.save("drumBrush", inst);
  drumEditor?.sync?.();
}

/** Fill every bar with the agreed default pattern (kick / hat / snare). */
/** Build the template from the current strum arrows, one full bar at a time. */
function buildDrumTemplate() {
  const beats = Math.max(2, state.beats | 0);
  const spb = Math.max(1, strum.stepsPerBar(), beats * Math.max(1, state.subdiv | 0));
  const bars = Math.max(1, strum.barCount | 0, state.barCount | 0);
  return buildDefaultDrums({
    patternForBar: (bar) => strum.patternForBar(bar),
    barCount: bars,
    beats,
    spb,
  });
}

/** True when any bar still has a strum arrow. Empty grid should get a full drum template. */
function strumHasArrows() {
  const bars = Math.max(1, strum?.barCount | 0, state.barCount | 0);
  for (let bar = 0; bar < bars; bar++) {
    if (!isAllRests(strum.patternForBar(bar))) return true;
  }
  return false;
}

/**
 * Длина или размер изменились.
 * Шаблон строится заново. Нарисованные удары переносятся по доле такта,
 * всё за новой петлёй выбрасывается.
 */
function refitDrums(oldSpb, newSpb) {
  if (!Array.isArray(state.drumsByStep) || !state.drumsByStep.length) return;
  const n = Math.max(1, newSpb | 0);
  const bars = Math.max(1, state.barCount | 0);
  const loop = bars * n;
  if (!state.drumsCustom) {
    state.drumsByStep = buildDrumTemplate();
  } else {
    const o = Math.max(1, oldSpb | 0);
    const moved = [];
    for (const hit of state.drumsByStep) {
      const at0 = Math.max(0, hit.at | 0);
      const bar = Math.floor(at0 / o);
      if (bar >= bars) continue;
      const frac = (at0 % o) / o;
      const at = bar * n + Math.min(n - 1, Math.round(frac * n));
      if (at >= loop) continue;
      moved.push({ at, inst: hit.inst });
    }
    state.drumsByStep = normalizeDrumList(moved, loop);
  }
  persistDrums();
  syncDrumsToEngine();
}

/**
 * Fill every bar with the template (kick on beat 1, hat on beats, snare on
 * arrows). If the user already drew hits, ask first — the template replaces
 * them completely.
 */
async function fillDefaultDrums({ silent = false } = {}) {
  const existing = normalizeDrumList(state.drumsByStep, strum.loopSteps());
  if (!silent && existing.length) {
    const ok = await showAppDialog({
      title: t("drumsFillTitle"),
      hint: t("drumsFillHint"),
      actionLabel: t("drumsFillAction"),
    });
    if (!ok) return false;
  }
  state.drumsByStep = buildDrumTemplate();
  state.drumsCustom = false;
  store.save("drumsCustom", false);
  persistDrums();
  syncDrumsToEngine();
  strum.draw();
  return true;
}

function clearDrums() {
  state.drumsByStep = [];
  state.selectedDrumAt = -1;
  // Explicit "no drums" is a user decision: keep the template from coming back.
  markDrumsCustom();
  persistDrums();
  syncDrumsToEngine();
  strum.draw();
}

function applyLanguage(lang) {
  const next = normalizeLang(lang);
  state.lang = next;
  store.save("lang", next);
  setLang(next);
  applyDomI18n();
  syncLangChips();
  reloadHelpPanels();
  refreshUiAfterLang();
}

function refreshUiAfterLang() {
  try { refreshStatusStrip(); } catch { /* */ }
  try { refreshSongsPanel(); } catch { /* */ }
  try { syncSubdivCycleUi(); } catch { /* */ }
  try { syncClickUi(); } catch { /* */ }
  try { syncExpandChrome(); } catch { /* */ }
  try { syncSongSaveBtn(); } catch { /* */ }
  try { refreshMetroRanked(); } catch { /* */ }
  try { syncKeyAccidentalBtn(); } catch { /* */ }
  try { syncGermanNotationHelp(); } catch { /* */ }
  try { syncTapWithMusicUi(); } catch { /* */ }
  try { syncTapOneBarUi(); } catch { /* */ }
  try { refreshMetroHeader(); } catch { /* */ }
  try { refreshCapoSign(); } catch { /* */ }
  try {
    // Rebuild FX / export chrome in the new language
    ["studio-fx-mode-btn", "studio-fx-brushes", "studio-fx-clear-btn", "studio-video-export-btn", "studio-video-export-dialog"]
      .forEach((id) => document.getElementById(id)?.remove());
    window.__metroStudio?.syncStudioChrome?.();
  } catch { /* */ }
  const playing = !!(typeof engine !== "undefined" && engine?.playing);
  if (!playing) {
    if (els.metroStatus) els.metroStatus.textContent = t("ready");
    if (els.startStop) els.startStop.textContent = t("start");
  }
}

function closeTapOverlay({ cancelRhythm = false } = {}) {
  if (tapOverlayMode === "latency") stopLatencyCal();
  if (tapOverlayMode === "rhythm" && rhythmTap?.active) {
    if (cancelRhythm) stopTapRhythm(true);
    else commitTapRhythm();
  }
  tapOverlayMode = null;
  if (els.tapOverlay) els.tapOverlay.hidden = true;
}

function clampTapLatency(raw) {
  const n = Math.round(Number(raw));
  return Number.isFinite(n) ? Math.max(0, Math.min(250, n)) : 0;
}

function setTapLatency(raw) {
  const n = clampTapLatency(raw);
  state.tapLatencyMs = n;
  if (els.tapLatency && String(els.tapLatency.value) !== String(state.tapLatencyMs)) {
    els.tapLatency.value = String(state.tapLatencyMs);
  }
  // Сброс серии Tap BPM — иначе смешанные метки с разной задержкой
  tapTimes.length = 0;
  persist();
}

let latencyCalGen = 0;
let latencyCalTaps = null;

function stopLatencyCal() {
  latencyCalGen++;
  latencyCalTaps = null;
  if (!engine.running) {
    try { engine.cancelPendingAudio(); } catch { /* */ }
  }
}

function recordLatencyTap() {
  if (!latencyCalTaps || !engine.ctx) return;
  latencyCalTaps.push(engine.heardTime());
  flashTapTarget(document.getElementById("tap-target"));
}

async function startLatencyCal() {
  if (engine.running || rhythmTap?.active || tapOverlayMode === "latency") return;
  const gen = ++latencyCalGen;
  latencyCalTaps = [];
  openTapOverlay("latency");
  try { await engine.ensureAudio(); } catch { /* */ }
  if (gen !== latencyCalGen || engine.running || !engine.ctx) return;
  const beatSec = 60 / Math.max(20, Number(state.bpm) || 100);
  const beats = Math.max(1, state.beats | 0);
  const startAt = engine.ctx.currentTime + 0.12;
  const times = [];
  for (let i = 0; i < 8; i++) {
    const when = startAt + i * beatSec;
    times.push(when);
    engine.playBeatAt(when, { accent: i % beats === 0, beat: i % beats, beats });
  }
  const waitMs = Math.max(0, (times[7] + beatSec * 0.55 - engine.heardTime()) * 1000);
  await sleepMs(waitMs);
  if (gen !== latencyCalGen) return;
  const taps = latencyCalTaps || [];
  latencyCalTaps = null;
  const halfMs = beatSec * 500;
  const deltas = [];
  for (const tap of taps) {
    let best = null;
    for (const beat of times) {
      const d = (tap - beat) * 1000;
      if (best == null || Math.abs(d) < Math.abs(best)) best = d;
    }
    if (best != null && Math.abs(best) <= halfMs) deltas.push(best);
  }
  if (els.tapOverlayValue) {
    if (deltas.length < 3) {
      els.tapOverlayValue.textContent = t("tapCalibrateFail");
      return;
    }
    deltas.sort((a, b) => a - b);
    const mid = deltas[Math.floor(deltas.length / 2)];
    const kept = deltas.filter((d) => Math.abs(d - mid) <= 80);
    const pool = (kept.length ? kept : [mid]).slice().sort((a, b) => a - b);
    const med = pool[Math.floor(pool.length / 2)];
    const ms = clampTapLatency(Math.max(0, med));
    setTapLatency(ms);
    els.tapOverlayValue.textContent = t("tapCalibrateDone", { ms });
  }
}

function handleBpmTap() {
  // Без звука — preview/AudioContext только тормозят тап-темп
  const now = performance.now();
  tapTimes.push(now);
  // Длинная серия: окно ~8 с и до 24 интервалов → стабильный BPM
  while (tapTimes.length > 1 && now - tapTimes[0] > 8000) tapTimes.shift();
  while (tapTimes.length > 24) tapTimes.shift();
  flashTapTarget(document.getElementById("bpm-tap"));
  flashTapTarget(document.getElementById("tap-target"));
  if (tapTimes.length < 2) return;
  const intervals = [];
  for (let i = 1; i < tapTimes.length; i++) {
    const d = tapTimes[i] - tapTimes[i - 1];
    if (d >= 100 && d <= 3000) intervals.push(d); // 20–600 BPM
  }
  if (!intervals.length) return;
  const sorted = [...intervals].sort((a, b) => a - b);
  const med = sorted[Math.floor(sorted.length / 2)] || intervals[0];
  // Отсекаем выбросы вокруг медианы; при длинной серии — уже окно
  const lo = med * (intervals.length >= 6 ? 0.72 : 0.55);
  const hi = med * (intervals.length >= 6 ? 1.28 : 1.55);
  const filtered = intervals.filter((x) => x > lo && x < hi);
  const use = filtered.length >= 2 ? filtered : intervals;
  // Усечённое среднее: чем дольше тапают — тем ближе к медиане
  const useSorted = [...use].sort((a, b) => a - b);
  let avg;
  if (useSorted.length >= 5) {
    const trim = Math.floor(useSorted.length * 0.15);
    const core = useSorted.slice(trim, useSorted.length - trim || undefined);
    avg = core.reduce((s, x) => s + x, 0) / core.length;
  } else {
    avg = useSorted.reduce((s, x) => s + x, 0) / useSorted.length;
  }
  if (!(avg > 0)) return;
  let bpm = 60000 / avg;
  const n = tapTimes.length;
  // После 2+ интервалов доверяем замерам; лёгкое сглаживание только в начале
  if (n === 2) {
    /* первый интервал — как есть */
  } else if (n < 5) {
    bpm = state.bpm * 0.25 + bpm * 0.75;
  }
  const maxJump = n < 3 ? 40 : n < 6 ? 20 : n < 10 ? 12 : 6;
  bpm = Math.max(state.bpm - maxJump, Math.min(state.bpm + maxJump, bpm));
  if (Math.abs(bpm - state.bpm) < 0.05) return;
  setBpm(bpm);
}

function syncKeyFromIndex() {
  const want = KEYS[state.keyIndex] === "Abm" ? "G#m" : KEYS[state.keyIndex];
  for (let i = 0; i < 12; i++) {
    if (MINOR[i] === want) {
      state.fifths = i;
      state.minor = true;
      return;
    }
    if (MAJOR[i] === want) {
      state.fifths = i;
      state.minor = false;
      return;
    }
  }
}

let songDirtyReady = false;
/** Стабильный JSON черновика на момент Open/Save/discard — dirty = отличие от него. */
let songBaselineKey = "";

function tempoSchedule(barCount) {
  const n = Math.max(1, barCount | 0);
  state.tempoPoints = normalizeTempoPoints(state.tempoPoints, n);
  state.tempoShape = normalizeTempoShape(state.tempoShape);
  const spb = Math.max(1, String(state.pattern || "").length || stepCount(state.beats, state.subdiv));
  return buildStepTimes({
    bpm: state.bpm,
    bars: n,
    subdiv: state.subdiv,
    points: state.tempoPoints,
    shape: state.tempoShape,
    stepsPerBar: spb,
  });
}

let tempoMapFreeze = null;
let tempoSelection = new Set();
/** Начало выбранного отрезка (номер такта с нуля) или null. */
/** Точка, чей BPM сейчас в верхнем окне. null — общий темп. */
let tempoEditBar = null;
/** Начало выбранного отрезка (номер такта с нуля) или null. */
let tempoSeg = null;
/** Чем красить следующий нажатый отрезок, если кнопка вида уже нажата. */
let tempoBrush = "step";
let tempoBrushArmed = false;
let tempoPlayhead = null;
let tempoReadoutRaf = 0;
let soundingBar = 0;

function tempoMapGeom() {
  const canvas = document.getElementById("tempo-map");
  if (!canvas) return null;
  const cssW = canvas.clientWidth;
  const cssH = canvas.clientHeight || 132;
  if (cssW < 20) return null;
  const bars = Math.max(1, state.barCount | 0);
  const map = createTempoMap(state.bpm, bars, state.tempoPoints, state.tempoShape);
  const padL = 32;
  const padR = 10;
  const padT = 12;
  const padB = state.tempoPoints.length ? 30 : 18;
  const innerW = Math.max(1, cssW - padL - padR);
  const innerH = Math.max(1, cssH - padT - padB);
  const seen = [state.bpm, ...map.points.map((p) => p.bpm)];
  for (let b = 0; b < bars; b++) seen.push(map.at(null, b));
  const minV = Math.min(...seen);
  const maxV = Math.max(...seen);
  let lo = Math.max(20, Math.floor(minV / 10) * 10 - 10);
  let hi = Math.min(300, Math.ceil(maxV / 10) * 10 + 10);
  if (hi - lo < 30) {
    lo = Math.max(20, minV - 15);
    hi = Math.min(300, maxV + 15);
  }
  if (hi <= lo) {
    lo = 20;
    hi = 300;
  }
  if (tempoMapFreeze) {
    lo = tempoMapFreeze.lo;
    hi = tempoMapFreeze.hi;
  }
  const xOf = (bar) => padL + (Number(bar) / bars) * innerW;
  const yOf = (bpm) => padT + (1 - (clampBpm(bpm) - lo) / (hi - lo)) * innerH;
  const barOf = (x) => {
    const t = (x - padL) / innerW;
    return Math.max(0, Math.min(bars - 1, Math.floor(t * bars)));
  };
  const bpmOf = (y) => {
    const t = 1 - (y - padT) / innerH;
    return clampBpm(lo + t * (hi - lo));
  };
  return { canvas, cssW, cssH, bars, map, padL, padR, padT, lo, hi, xOf, yOf, barOf, bpmOf };
}

function drawTempoMap() {
  const g = tempoMapGeom();
  if (!g) return;
  const { canvas, cssW, cssH, bars, map, padL, padT, lo, hi, xOf, yOf } = g;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.round(cssW * dpr);
  canvas.height = Math.round(cssH * dpr);
  const ctx = canvas.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const css = getComputedStyle(document.documentElement);
  const ink = css.getPropertyValue("--ink").trim() || "#141816";
  const accent = css.getPropertyValue("--accent").trim() || "#1f6f5b";
  const grid = css.getPropertyValue("--line").trim() || "#c5cfc6";
  const mute = css.getPropertyValue("--mute").trim() || "#5c675f";
  ctx.clearRect(0, 0, cssW, cssH);
  ctx.strokeStyle = grid;
  ctx.lineWidth = 1;
  ctx.fillStyle = mute;
  ctx.font = "11px system-ui, sans-serif";
  ctx.textAlign = "right";
  ctx.textBaseline = "middle";
  for (const v of [lo, (lo + hi) / 2, hi]) {
    const y = yOf(v);
    ctx.beginPath();
    ctx.moveTo(padL, y);
    ctx.lineTo(cssW - 8, y);
    ctx.stroke();
    ctx.fillText(formatBpm(v), padL - 4, y);
  }
  const playN = Math.max(0, Math.min(32, Number(document.getElementById("play-bars")?.value) || 0));
  const muteN = Math.max(0, Math.min(32, Number(document.getElementById("mute-bars")?.value) || 0));
  const cycle = playN + muteN;
  if (cycle > 0 && playN > 0 && muteN > 0 && bars > 1) {
    const plotTop = padT;
    const plotBottom = cssH - (state.tempoPoints.length ? 30 : 18);
    for (let b = 0; b < bars; b++) {
      if ((b % cycle) < playN) continue;
      const left = xOf(b);
      const right = xOf(b + 1);
      ctx.fillStyle = "rgba(92, 103, 95, 0.16)";
      ctx.fillRect(left, plotTop, Math.max(1, right - left), plotBottom - plotTop);
    }
  }
  const nowBar = engine.running ? ((Math.floor(soundingBar) % bars) + bars) % bars : -1;
  const next = nextTempoChange(state.tempoPoints, Math.max(0, nowBar), bars, state.bpm);
  const segs = map.segments || [];
  const traceSeg = (seg) => {
    const a = seg.a;
    const b = seg.b;
    ctx.beginPath();
    if (seg.shape === "step") {
      ctx.moveTo(xOf(a.bar), yOf(a.bpm));
      ctx.lineTo(xOf(b.bar), yOf(a.bpm));
      ctx.lineTo(xOf(b.bar), yOf(b.bpm));
    } else {
      ctx.moveTo(xOf(a.bar), yOf(a.bpm));
      ctx.lineTo(xOf(b.bar), yOf(b.bpm));
    }
    ctx.stroke();
  };
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.strokeStyle = accent;
  ctx.lineWidth = 2;
  if (!segs.length) {
    ctx.beginPath();
    ctx.strokeStyle = accent;
    ctx.lineWidth = 2;
    ctx.moveTo(xOf(0), yOf(state.bpm));
    ctx.lineTo(xOf(bars), yOf(state.bpm));
    ctx.stroke();
  }
  for (const seg of segs) {
    ctx.strokeStyle = accent;
    ctx.lineWidth = tempoSeg === seg.start ? 3.5 : 2;
    traceSeg(seg);
  }
  const tail = segs[segs.length - 1];
  if (tail && tail.b.bar < bars) {
    ctx.strokeStyle = accent;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(xOf(tail.b.bar), yOf(tail.b.bpm));
    ctx.lineTo(xOf(bars), yOf(tail.b.bpm));
    ctx.stroke();
  }
  const dots = [{ bar: 0, bpm: state.bpm, anchor: true }, ...map.points.map((p) => ({ ...p, anchor: false }))];
  for (const d of dots) {
    const picked = tempoEditBar === d.bar;
    ctx.beginPath();
    ctx.fillStyle = picked ? "#fff" : accent;
    ctx.strokeStyle = accent;
    ctx.lineWidth = picked ? 2.5 : 2;
    ctx.arc(xOf(d.bar), yOf(d.bpm), picked ? 7 : 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    const label = formatBpm(d.bpm);
    const above = yOf(d.bpm) - 11;
    ctx.fillStyle = ink;
    ctx.font = "700 11px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = above < padT ? "top" : "bottom";
    ctx.fillText(label, xOf(d.bar), above < padT ? yOf(d.bpm) + 8 : above);
    if (next && d.bar === next.bar && engine.running) {
      ctx.fillStyle = mute;
      ctx.font = "10px system-ui, sans-serif";
      ctx.textBaseline = "top";
      ctx.fillText(`${t("cueIn")} ${next.bars}`, xOf(d.bar), yOf(d.bpm) + 8);
    }
  }
  if (tempoPlayhead && engine.running && state.tempoPoints.length) {
    const px = Math.max(0, Math.min(bars - 1, tempoPlayhead.x));
    ctx.beginPath();
    ctx.fillStyle = "#b42318";
    ctx.arc(xOf(px), yOf(tempoPlayhead.bpm), 4, 0, Math.PI * 2);
    ctx.fill();
  }
  const labelEvery = bars <= 12 ? 1 : (bars <= 24 ? 2 : 4);
  const bpmEvery = bars <= 12 ? 1 : labelEvery;
  ctx.font = "10px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "bottom";
  for (let b = 0; b < bars; b++) {
    const showIndex = b === 0 || b === bars - 1 || (b % labelEvery) === 0;
    const showBpm = state.tempoPoints.length && (b === nowBar || b === 0 || (b % bpmEvery) === 0 || map.points.some((p) => p.bar === b));
    if (showIndex) {
      ctx.fillStyle = mute;
      ctx.fillText(String(b + 1), xOf(b), state.tempoPoints.length ? cssH - 13 : cssH - 1);
    }
    if (!showBpm) continue;
    const tb = map.at(null, b);
    const segHere = segs.find((s) => b >= s.start && b < s.end) || segs[segs.length - 1];
    const moving = segHere && segHere.shape !== "step";
    const liveHere = b === nowBar && tempoPlayhead;
    ctx.fillStyle = b === nowBar ? ink : mute;
    ctx.font = b === nowBar ? "700 11px system-ui, sans-serif" : "10px system-ui, sans-serif";
    ctx.fillText(liveHere ? formatLiveBpm(tempoPlayhead.bpm, true) : formatLiveBpm(tb, moving), xOf(b), cssH - 1);
  }
  ctx.fillStyle = ink;
}

function tempoDetailInUse() {
  const play = Number(document.getElementById("play-bars")?.value) || 0;
  const mute = Number(document.getElementById("mute-bars")?.value) || 0;
  return state.tempoPoints.length > 0 || (play > 0 && mute > 0);
}

function syncTempoDetail() {
  const box = document.getElementById("tempo-detail");
  const btn = document.getElementById("tempo-detail-btn");
  if (box) box.hidden = !state.tempoDetailOpen;
  if (btn) {
    const on = !!state.tempoDetailOpen;
    btn.classList.toggle("is-on", on);
    btn.classList.toggle("is-ghost", !on);
    btn.classList.toggle("is-set", !on && tempoDetailInUse());
    btn.setAttribute("aria-expanded", on ? "true" : "false");
  }
}

function setTempoDetailOpen(on) {
  state.tempoDetailOpen = !!on;
  syncTempoDetail();
  fitTabPopover();
  if (state.tempoDetailOpen) requestAnimationFrame(() => drawTempoMap());
}

function shapeOfSegment(startBar) {
  if (!startBar) return normalizeTempoShape(state.tempoShape);
  const p = state.tempoPoints.find((pt) => pt.bar === startBar);
  return normalizeTempoShape(p?.shape || "line");
}

function setSegmentShape(startBar, shape) {
  const next = normalizeTempoShape(shape);
  if (!startBar) {
    state.tempoShape = next;
    return;
  }
  state.tempoPoints = state.tempoPoints.map((p) => (
    p.bar === startBar ? { bar: p.bar, bpm: p.bpm, shape: next } : p
  ));
}

function shapeForNewPoint(bar) {
  const existing = state.tempoPoints.find((p) => p.bar === bar);
  if (existing?.shape) return normalizeTempoShape(existing.shape);
  const g = tempoMapGeom();
  const seg = (g?.map.segments || []).find((s) => bar >= s.start && bar < s.end);
  return normalizeTempoShape(seg?.shape || state.tempoShape);
}

function selectTempoSegment(startBar) {
  const g = tempoMapGeom();
  const seg = (g?.map.segments || []).find((s) => s.start === startBar);
  if (!seg) return;
  let changed = false;
  if (tempoBrushArmed && shapeOfSegment(startBar) !== tempoBrush) {
    setSegmentShape(startBar, tempoBrush);
    changed = true;
  }
  tempoSeg = startBar;
  tempoBrushArmed = false;
  tempoBrush = shapeOfSegment(startBar);
  renderTempoPoints();
  if (!changed) return;
  persist();
  syncEngine();
  markSongDirty();
}

function showSongBpm() {
  if (els.bpmValue && document.activeElement !== els.bpmValue) els.bpmValue.value = formatBpm(state.bpm);
  if (els.tempoName) els.tempoName.textContent = tempoLabel(state.bpm);
}

function clearTempoPoints() {
  if (!state.tempoPoints.length) return;
  state.tempoPoints = [];
  tempoSeg = null;
  tempoEditBar = null;
  tempoSelection = new Set();
  showSongBpm();
  renderTempoPoints();
  persist();
  syncEngine();
  markSongDirty();
}

function renderTempoPoints() {
  const list = document.getElementById("tempo-point-list");
  if (tempoSeg != null && tempoSeg !== 0 && !state.tempoPoints.some((p) => p.bar === tempoSeg)) {
    tempoSeg = null;
  }
  const shown = tempoSeg != null ? shapeOfSegment(tempoSeg) : tempoBrush;
  document.querySelectorAll("[data-tempo-shape]").forEach((btn) => {
    const on = btn.dataset.tempoShape === shown;
    btn.classList.toggle("is-on", on);
    btn.classList.toggle("is-ghost", !on);
  });
  const hint = document.querySelector("#tempo-detail .tempo-map-hint");
  if (hint) {
    hint.textContent = tempoEditBar != null
      ? t("tempoPointEdit", { n: tempoEditBar + 1 })
      : t("tempoPointIdle");
  }
  if (list) {
    list.innerHTML = "";
    for (const p of state.tempoPoints) {
      const chip = document.createElement("button");
      chip.type = "button";
      chip.className = "chip";
      chip.textContent = t("tempoBarBpm", { n: p.bar + 1, bpm: formatBpm(p.bpm) });
      chip.addEventListener("click", () => {
        state.tempoPoints = state.tempoPoints.filter((x) => x.bar !== p.bar);
        if (tempoEditBar === p.bar) tempoEditBar = null;
        if (tempoSeg === p.bar) tempoSeg = null;
        tempoSelection.delete(p.bar);
        if (tempoEditBar == null) showSongBpm();
        renderTempoPoints();
        persist();
        syncEngine();
        markSongDirty();
      });
      list.appendChild(chip);
    }
  }
  syncTempoDetail();
  const even = document.getElementById("tempo-even");
  if (even) even.hidden = tempoSelection.size === 0;
  const clearPts = document.getElementById("tempo-clear-points");
  if (clearPts) clearPts.hidden = state.tempoPoints.length === 0;
  drawTempoMap();
}

function bpmOnForeignSegment(g, draggedBar, x) {
  let bpm = null;
  for (const seg of g.map.segments || []) {
    if (seg.a.bar === draggedBar || seg.b.bar === draggedBar) continue;
    const x0 = g.xOf(seg.a.bar);
    const x1 = g.xOf(seg.b.bar);
    const lo = Math.min(x0, x1);
    const hi = Math.max(x0, x1);
    if (x < lo || x > hi) continue;
    if (seg.shape === "step") bpm = seg.a.bpm;
    else {
      const t = hi === lo ? 0 : (x - x0) / (x1 - x0);
      bpm = seg.a.bpm + (seg.b.bpm - seg.a.bpm) * Math.max(0, Math.min(1, t));
    }
  }
  return bpm;
}

function distToSeg(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  if (len2 < 1e-6) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2));
  return Math.hypot(px - (ax + dx * t), py - (ay + dy * t));
}

function wireTempoMap() {
  const canvas = document.getElementById("tempo-map");
  if (!canvas || canvas.dataset.wired) return;
  canvas.dataset.wired = "1";
  let hold = null;
  const pos = (e) => {
    const r = canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const hitDot = (x, y) => {
    const g = tempoMapGeom();
    if (!g) return null;
    const dots = [{ bar: 0, bpm: state.bpm }, ...g.map.points];
    let best = null;
    let bestD = 28;
    for (const d of dots) {
      const dist = Math.hypot(x - g.xOf(d.bar), y - g.yOf(d.bpm));
      if (dist <= bestD) {
        bestD = dist;
        best = d;
      }
    }
    return best;
  };
  const hitSegment = (x, y) => {
    const g = tempoMapGeom();
    if (!g) return null;
    let best = null;
    let bestD = 16;
    for (const seg of g.map.segments || []) {
      const steps = Math.max(6, Math.round((seg.end - seg.start) * 6));
      const samples = [];
      if (seg.shape === "step") {
        samples.push([g.xOf(seg.a.bar), g.yOf(seg.a.bpm)]);
        samples.push([g.xOf(seg.b.bar), g.yOf(seg.a.bpm)]);
        samples.push([g.xOf(seg.b.bar), g.yOf(seg.b.bpm)]);
      } else {
        for (let i = 0; i <= steps; i++) {
          const t = i / steps;
          const eased = t;
          const bar = seg.a.bar + (seg.b.bar - seg.a.bar) * t;
          const bpm = seg.a.bpm + (seg.b.bpm - seg.a.bpm) * eased;
          samples.push([g.xOf(bar), g.yOf(bpm)]);
        }
      }
      for (let i = 1; i < samples.length; i++) {
        const d = distToSeg(x, y, samples[i - 1][0], samples[i - 1][1], samples[i][0], samples[i][1]);
        if (d < bestD) {
          bestD = d;
          best = seg.start;
        }
      }
    }
    return best;
  };
  const fillFields = (bar, bpm) => {
    const barInput = document.getElementById("tempo-point-bar");
    const bpmInput = document.getElementById("tempo-point-bpm");
    if (barInput && bar >= 1) barInput.value = String(bar + 1);
    if (bpmInput) bpmInput.value = formatBpm(bpm);
  };
  canvas.addEventListener("pointerdown", (e) => {
    if (e.button != null && e.button !== 0) return;
    const p = pos(e);
    const g = tempoMapGeom();
    if (!g) return;
    try { canvas.setPointerCapture(e.pointerId); } catch { /* уже захвачен */ }
    tempoMapFreeze = { lo: g.lo, hi: g.hi };
    const dot = hitDot(p.x, p.y);
    if (!dot) {
      hold = { mode: "empty", x: p.x, y: p.y, seg: hitSegment(p.x, p.y), moved: false };
      return;
    }
    const timer = dot.bar > 0 ? setTimeout(() => {
      if (!hold || hold.mode !== "point" || hold.moved || hold.bar !== dot.bar) return;
      state.tempoPoints = state.tempoPoints.filter((pt) => pt.bar !== dot.bar);
      if (tempoSeg === dot.bar) tempoSeg = null;
      if (tempoEditBar === dot.bar) {
        tempoEditBar = null;
        showSongBpm();
      }
      tempoSelection.delete(dot.bar);
      hold = { mode: "deleted" };
      renderTempoPoints();
      persist();
      syncEngine();
      markSongDirty();
    }, 420) : 0;
    hold = { mode: "point", bar: dot.bar, bpm: dot.bpm, x: p.x, y: p.y, moved: false, timer };
  });
  canvas.addEventListener("pointermove", (e) => {
    if (!hold || hold.mode === "deleted") return;
    const p = pos(e);
    if (!hold.moved) {
      if (Math.hypot(p.x - hold.x, p.y - hold.y) <= 10) return;
      hold.moved = true;
      clearTimeout(hold.timer);
      if (hold.mode === "point") hold.mode = "drag";
    }
    if (hold.mode !== "drag") return;
    const g = tempoMapGeom();
    if (!g) return;
    const free = g.bpmOf(p.y);
    const horizontal = Math.abs(p.x - hold.x) > Math.abs(p.y - hold.y);
    const stuck = horizontal ? bpmOnForeignSegment(g, hold.bar, p.x) : null;
    const bpm = horizontal ? (stuck == null ? hold.bpm : stuck) : free;
    hold.bpm = bpm;
    if (hold.bar === 0) {
      state.bpm = bpm;
      if (els.bpmValue && document.activeElement !== els.bpmValue) els.bpmValue.value = formatBpm(bpm);
      if (els.tempoName) els.tempoName.textContent = tempoLabel(bpm);
      drawTempoMap();
      return;
    }
    const prev = state.tempoPoints.find((pt) => pt.bar === hold.bar);
    state.tempoPoints = state.tempoPoints.map((pt) => (
      pt.bar === hold.bar ? { bar: pt.bar, bpm, shape: prev?.shape } : pt
    ));
    tempoEditBar = hold.bar;
    if (els.bpmValue && document.activeElement !== els.bpmValue) els.bpmValue.value = formatBpm(bpm);
    if (els.tempoName) els.tempoName.textContent = t("tempoBar", { n: hold.bar + 1 });
    drawTempoMap();
  });
  const finish = (e) => {
    if (!hold) {
      tempoMapFreeze = null;
      return;
    }
    clearTimeout(hold.timer);
    const mode = hold.mode;
    const seg = hold.seg;
    const at = { x: hold.x, y: hold.y };
    const barHeld = hold.bar;
    const bpmHeld = hold.bpm;
    const moved = hold.moved;
    hold = null;
    tempoMapFreeze = null;
    if (e?.type === "pointercancel" || mode === "deleted") return;
    if (mode === "drag") {
      persist();
      syncEngine();
      if (!engine.running) refreshStatusStrip();
      markSongDirty();
      renderTempoPoints();
      return;
    }
    if (moved) return;
    if (mode === "point") {
      tempoEditBar = barHeld;
      if (els.bpmValue) els.bpmValue.value = formatBpm(bpmHeld);
      if (els.tempoName) els.tempoName.textContent = barHeld > 0 ? t("tempoBar", { n: barHeld + 1 }) : tempoLabel(bpmHeld);
      renderTempoPoints();
      return;
    }
    if (mode === "empty") {
      if (seg != null) {
        tempoEditBar = null;
        if (els.bpmValue && document.activeElement !== els.bpmValue) els.bpmValue.value = formatBpm(state.bpm);
        if (els.tempoName) els.tempoName.textContent = tempoLabel(state.bpm);
        selectTempoSegment(seg);
        return;
      }
      const g = tempoMapGeom();
      if (!g) return;
      const bar = g.barOf(at.x);
      if (bar < 1) return;
      const bpm = g.bpmOf(at.y);
      state.tempoPoints = normalizeTempoPoints(
        [...state.tempoPoints.filter((pt) => pt.bar !== bar), { bar, bpm, shape: shapeForNewPoint(bar) }],
        g.bars,
        state.tempoShape,
      );
      tempoEditBar = bar;
      if (els.bpmValue) els.bpmValue.value = formatBpm(bpm);
      if (els.tempoName) els.tempoName.textContent = t("tempoBar", { n: bar + 1 });
      renderTempoPoints();
      persist();
      syncEngine();
      markSongDirty();
    }
  };
  canvas.addEventListener("pointerup", finish);
  canvas.addEventListener("pointercancel", finish);
  canvas.addEventListener("contextmenu", (e) => e.preventDefault());
  window.addEventListener("resize", () => {
    if (state.metroTab === "tempo") drawTempoMap();
  });
}

function addTempoPoint() {
  const bar1 = Number(document.getElementById("tempo-point-bar")?.value);
  const bpm = Number(document.getElementById("tempo-point-bpm")?.value);
  const bar = Math.round(bar1) - 1;
  state.tempoPoints = normalizeTempoPoints(
    [...state.tempoPoints.filter((p) => p.bar !== bar), { bar, bpm, shape: shapeForNewPoint(bar) }],
    Math.max(1, state.barCount | 0),
    state.tempoShape,
  );
  renderTempoPoints();
  persist();
  syncEngine();
  markSongDirty();
}

function formatLiveBpm(bpm, moving) {
  if (!moving) return formatBpm(bpm);
  const n = Math.round(Number(bpm) * 10) / 10;
  return Number.isFinite(n) ? n.toFixed(1) : formatBpm(bpm);
}

function putText(el, text) {
  if (el && el.textContent !== text) el.textContent = text;
}

function fillCue(el, parts) {
  if (!el) return;
  if (!parts) {
    el.hidden = true;
    return;
  }
  el.hidden = false;
  const slots = el.querySelectorAll("span");
  parts.forEach((text, i) => putText(slots[i], text));
}

function barsWord(n) {
  if (document.documentElement.lang === "en") return n === 1 ? t("barOne") : t("barMany");
  const n10 = n % 10;
  const n100 = n % 100;
  if (n10 === 1 && n100 !== 11) return t("barOne");
  if (n10 >= 2 && n10 <= 4 && (n100 < 12 || n100 > 14)) return t("barFew");
  return t("barMany");
}

function silenceCue(barNow) {
  const playN = engine.playBars | 0;
  const muteN = engine.muteBars | 0;
  const cycle = playN + muteN;
  if (!(cycle > 0 && playN > 0 && muteN > 0)) return null;
  const pos = ((barNow % cycle) + cycle) % cycle;
  if (pos < playN) return { silent: false, left: playN - pos, playN, muteN, pos, cycle };
  return { silent: true, left: cycle - pos, playN, muteN, pos, cycle };
}

function paintBpmReadout(bpm, moving, barNow) {
  if (Number.isFinite(barNow)) soundingBar = barNow;
  const bars = Math.max(1, state.barCount | 0);
  const songBar = ((Math.floor(soundingBar) % bars) + bars) % bars;
  const next = nextTempoChange(state.tempoPoints, songBar, bars, state.bpm);
  const cue = silenceCue(soundingBar);
  const shownBpm = formatLiveBpm(bpm, !!(moving && engine.running));
  putText(document.querySelector("#status-bpm .bpm-num"), shownBpm);
  fillCue(
    document.getElementById("status-tempo-next"),
    next && engine.running
      ? [formatBpm(next.bpm), t("cueIn"), String(next.bars), barsWord(next.bars)]
      : null,
  );
  const silenceCueEl = document.getElementById("status-silence-next");
  if (silenceCueEl) {
    fillCue(silenceCueEl, null);
    silenceCueEl.classList.remove("is-silence-soon", "is-silent");
  }
  const live = document.getElementById("tempo-silence-live");
  const liveText = document.getElementById("tempo-silence-live-text");
  const pips = document.getElementById("tempo-silence-pips");
  if (live && pips) {
    const show = !!(cue && engine.running);
    live.hidden = !show;
    if (liveText) liveText.hidden = true;
    if (show) {
      const marks = [];
      for (let i = 0; i < cue.cycle; i++) {
        const kind = i < cue.playN ? "sound" : "mute";
        marks.push(`<span class="silence-pip is-${kind}${i === cue.pos ? " is-now" : ""}"></span>`);
      }
      const pipHtml = marks.join("");
      if (pips.innerHTML !== pipHtml) pips.innerHTML = pipHtml;
      const stage = document.getElementById("silence-stage");
      const full = !!document.querySelector(".app.is-chords-full");
      if (stage) {
        stage.hidden = !full;
        if (full && stage.innerHTML !== pipHtml) stage.innerHTML = pipHtml;
      }
    } else {
      const stage = document.getElementById("silence-stage");
      if (stage) stage.hidden = true;
    }
  }
  const input = els.bpmValue;
  if (input && document.activeElement !== input && tempoEditBar == null && state.tempoPoints.length && engine.running) {
    const current = Number(input.value);
    if (!Number.isFinite(current) || Math.abs(current - Number(shownBpm)) > 0.001) input.value = shownBpm;
  }
}

function ensureTempoReadout() {
  if (tempoReadoutRaf || !engine.running) return;
  const frame = () => {
    if (!engine.running) {
      tempoReadoutRaf = 0;
      return;
    }
    tempoReadoutRaf = requestAnimationFrame(frame);
    if (!state.tempoPoints.length) return;
    const glance = engine.tempoGlance();
    if (!glance) return;
    tempoPlayhead = glance;
    paintBpmReadout(glance.bpm, glance.moving);
    if (state.tempoDetailOpen && state.metroTab === "tempo") drawTempoMap();
  };
  tempoReadoutRaf = requestAnimationFrame(frame);
}

function stopTempoReadout() {
  if (tempoReadoutRaf) cancelAnimationFrame(tempoReadoutRaf);
  tempoReadoutRaf = 0;
  tempoPlayhead = null;
  putText(document.querySelector("#status-bpm .bpm-num"), formatBpm(state.bpm));
  const chip = document.getElementById("status-bpm");
  if (chip) chip.classList.remove("is-silence-soon", "is-silent");
  for (const id of ["status-tempo-next", "status-silence-next"]) {
    const el = document.getElementById(id);
    if (!el) continue;
    el.hidden = true;
    el.classList.remove("is-silence-soon", "is-silent");
  }
  const live = document.getElementById("tempo-silence-live");
  if (live) live.hidden = true;
  if (els.bpmValue && document.activeElement !== els.bpmValue) els.bpmValue.value = formatBpm(state.bpm);
  if (els.tempoName) els.tempoName.textContent = tempoLabel(state.bpm);
  if (state.tempoDetailOpen) drawTempoMap();
}

function evenSelectedTempo() {
  if (!tempoSelection.size) return;
  const values = [];
  if (tempoSelection.has(0)) values.push(Number(state.bpm) || 0);
  for (const p of state.tempoPoints) {
    if (tempoSelection.has(p.bar)) values.push(p.bpm);
  }
  if (!values.length) return;
  const avg = Math.max(20, Math.min(300, Math.round(values.reduce((s, v) => s + v, 0) / values.length)));
  if (tempoSelection.has(0)) {
    state.bpm = avg;
    if (els.bpmValue && document.activeElement !== els.bpmValue) els.bpmValue.value = formatBpm(avg);
    if (els.tempoName) els.tempoName.textContent = tempoLabel(avg);
  }
  state.tempoPoints = state.tempoPoints.map((p) => (
    tempoSelection.has(p.bar) ? { bar: p.bar, bpm: avg, shape: p.shape } : p
  ));
  tempoSelection = new Set();
  persist();
  syncEngine();
  if (!engine.running) refreshStatusStrip();
  markSongDirty();
  renderTempoPoints();
}

function bindBpmTap(el) {
  if (!el || el.dataset.bpmTap) return;
  el.dataset.bpmTap = "1";
  let pid = null;
  el.addEventListener("pointerdown", (e) => {
    if (e.button != null && e.button !== 0) return;
    e.preventDefault();
    try { el.setPointerCapture(e.pointerId); } catch { /* */ }
    if (rhythmTap?.active) stopTapRhythm(true);
    pid = e.pointerId;
    el.classList.add("is-arming");
  });
  const end = (e) => {
    if (pid == null || (e.pointerId != null && e.pointerId !== pid)) return;
    pid = null;
    el.classList.remove("is-arming");
    if (e.type === "pointercancel") return;
    handleBpmTap();
  };
  el.addEventListener("pointerup", end);
  el.addEventListener("pointercancel", end);
}

function persist(opts = {}) {
  store.save("piece", state.piece);
  store.save("bpm", state.bpm);
  store.save("tempoPoints", state.tempoPoints);
  store.save("tempoShape", normalizeTempoShape(state.tempoShape));
  store.save("beats", state.beats);
  store.save("subdiv", state.subdiv);
  store.save("pattern", state.pattern);
  store.save("patternsLinked", state.patternsLinked);
  store.save("barPatterns", playbackBarPatterns());
  store.save("dynamics", state.dynamics);
  store.save("barDynamics", playbackBarDynamics());
  store.save("strokeVolumeFill", state.strokeVolumeFill);
  store.save("keyIndex", state.keyIndex);
  store.save("keyPreferFlat", state.keyPreferFlat);
  store.save("gridChords", state.gridChords);
  store.save("chordEvents", state.chordEvents);
  store.save("barCount", state.barCount);
  store.save("fingerings", state.fingerings);
  store.save("fingeringDockOpen", state.fingeringDockOpen);
  store.save("expandKeyboard", state.expandKeyboard);
  store.save("countIn", state.countIn);
  store.save("expandOnStart", state.expandOnStart);
  store.save("highlightPlayExpand", state.highlightPlayExpand);
  store.save("showAllChordFills", state.showAllChordFills);
  store.save("accentBeat1", state.accentBeat1);
  store.save("germanNotation", state.germanNotation);
  store.save("guitarSound", state.guitarSound);
  store.save("guitarUpGain", state.guitarUpGain);
  store.save("guitarUpBright", state.guitarUpBright);
  store.save("tuningDisplay", state.tuningDisplay);
  store.save("metroSetupOpen", state.metroSetupOpen);
  store.save("addChordPanelOpen", state.addChordPanelOpen);
  store.save("metroTab", state.metroTab);
  store.save("capo", state.capo);
  store.save("chordView", state.chordView);
  store.save("capoSign", state.capoSign === "+" ? "+" : "-");
  store.save("capoKeepKeyIndex", state.capoKeepKeyIndex | 0);
  store.save("tuningId", state.tuningId);
  store.save("sound", state.sound);
  store.save("clickWholes", state.clickWholes);
  store.save("clickSelected", state.clickSelected);
  store.save("showRomans", state.showRomans);
  store.save("altUp", state.altUp);
  store.save("tapLatencyMs", state.tapLatencyMs);
  store.save("tapWithMusic", state.tapWithMusic);
  store.save("tapOneBar", state.tapOneBar);
  store.save("editStrokes", state.editStrokes);
  store.save("vibe", state.vibe);
  store.save("masterVolume", state.masterVolume);
  store.save("songTitle", state.songTitle);
  store.save("activeSlotIndex", state.activeSlotIndex);
  store.save("fxByStep", normalizeFxList(state.fxByStep));
  store.save("videoPrefs", normalizeVideoPrefs(state.videoPrefs));
  // Не помечаем dirty на любой persist (настройки UI и т.п.) —
  // только если изменилось содержимое песни относительно baseline.
  if (!opts.soft && songDirtyReady) syncSongDirtyFromBaseline();
}

function buildExportSong() {
  const events = (state.chordEvents || []).map((e) => ({
    at: e.at | 0,
    chord: formatChordLabel(e.chord),
  }));
  const romans = {};
  for (const e of state.chordEvents || []) {
    const shown = formatChordLabel(e.chord);
    if (shown && shown !== "—" && !romans[shown]) {
      romans[shown] = romanForShownChord(e.chord);
    }
  }
  const fingerings = {};
  for (const e of state.chordEvents || []) {
    const shown = formatChordLabel(e.chord);
    if (!shown || shown === "—" || fingerings[shown]) continue;
    const f = getFingering(e.chord);
    if (f) fingerings[shown] = { base: f.base, frets: [...(f.frets || [])], capo: f.capo, showCapo: !!f.showCapo };
  }
  if (state.flagChord && state.flagChord !== "—") {
    const shown = formatChordLabel(state.flagChord);
    if (shown && shown !== "—" && !fingerings[shown]) {
      const f = getFingering(state.flagChord);
      if (f) fingerings[shown] = { base: f.base, frets: [...(f.frets || [])], capo: f.capo, showCapo: !!f.showCapo };
    }
  }
  return {
    pattern: state.pattern,
    barPatterns: playbackBarPatterns(),
    dynamics: remapStepValues(state.dynamics, state.beats, state.subdiv),
    barDynamics: playbackBarDynamics(),
    beats: state.beats,
    subdiv: state.subdiv,
    barCount: Math.max(1, state.barCount | 0),
    bpm: state.bpm,
    events,
    romans,
    showRomans: !!state.showRomans,
    fxByStep: normalizeFxList(state.fxByStep),
    videoPrefs: normalizeVideoPrefs(state.videoPrefs),
    meta: {
      ...buildMusicMeta(state),
      key: displayKeyName(),
      tuning: exportTuningLabel(),
    },
    fingerings,
    capo: state.capo | 0,
    soundPreset: playbackPreset(selectedSoundPreset()),
    clickWholes: state.clickWholes !== false,
    clickSelected: !!state.clickSelected,
    accentBeat1: state.accentBeat1 !== false,
    drumsByStep: normalizeDrumList(state.drumsByStep, strum.loopSteps()),
    playBars: Math.max(0, Math.min(32, Number(document.getElementById("play-bars")?.value) || 0)),
    muteBars: Math.max(0, Math.min(32, Number(document.getElementById("mute-bars")?.value) || 0)),
    tempoPoints: normalizeTempoPoints(state.tempoPoints, state.barCount),
    tempoShape: normalizeTempoShape(state.tempoShape),
    showAllChordFills: !!state.showAllChordFills,
  };
}

/**
 * Нормализованное состояние песни для сравнения (без updatedAt / occupied).
 * @param {object|null|undefined} slot снимок ячейки, captureSongSnapshot(), или null (пустой baseline)
 */
function songComparePayload(slot) {
  const beats = Math.max(2, Math.min(9, Number(slot?.beats) || 4));
  const subdiv = normalizeSubdiv(slot?.subdiv ?? 2);
  const linked = slot?.patternsLinked !== false;
  const rawEvents = Array.isArray(slot?.chordEvents) ? slot.chordEvents : [{ at: 0, chord: "—" }];
  const chordEvents = [];
  const seenAt = new Set();
  for (const e of rawEvents) {
    const at = Math.max(0, e?.at | 0);
    if (seenAt.has(at)) continue;
    seenAt.add(at);
    const chord = normalizeChordText(e?.chord) || "—";
    chordEvents.push({ at, chord });
  }
  chordEvents.sort((a, b) => a.at - b.at);
  if (!chordEvents.length) chordEvents.push({ at: 0, chord: "—" });

  let barPatterns = null;
  if (!linked && Array.isArray(slot?.barPatterns)) {
    barPatterns = slot.barPatterns.map((p) => String(p || ""));
  }
  const dynamics = remapStepValues(slot?.dynamics, beats, subdiv);
  const barDynamics = !linked && Array.isArray(slot?.barDynamics)
    ? slot.barDynamics.map((row) => remapStepValues(row, beats, subdiv))
    : null;

  const bpmRaw = Number(slot?.bpm);
  const bpm = Math.max(20, Math.min(300, Number.isFinite(bpmRaw) ? Math.round(bpmRaw * 100) / 100 : 100));

  return {
    title: String(slot?.title || untitledTitle()).trim() || untitledTitle(),
    bpm,
    tempoPoints: prepareTempo(slot?.tempoPoints, slot?.tempoShape, Math.max(1, Number(slot?.barCount) || 1)).points,
    tempoShape: prepareTempo(slot?.tempoPoints, slot?.tempoShape, Math.max(1, Number(slot?.barCount) || 1)).shape,
    beats,
    subdiv,
    pattern: String(slot?.pattern || alternatePattern(beats, subdiv)),
    patternsLinked: linked,
    barPatterns,
    dynamics,
    barDynamics,
    chordEvents,
    barCount: Math.max(1, Number(slot?.barCount) || 1),
    keyIndex: Number(slot?.keyIndex) | 0,
    keyPreferFlat: slot?.keyPreferFlat === true ? true : slot?.keyPreferFlat === false ? false : null,
    capo: Math.max(0, Math.min(7, Number(slot?.capo) || 0)),
    tuningId: slot?.tuningId || "standard",
    chordView: slot?.chordView === "sounding" ? "sounding" : "shapes",
    capoSign: slot?.capoSign === "+" ? "+" : "-",
    capoKeepKeyIndex: Number.isFinite(Number(slot?.capoKeepKeyIndex))
      ? Math.max(0, Math.min(KEYS.length - 1, Number(slot.capoKeepKeyIndex) | 0))
      : Number(slot?.keyIndex) | 0,
    showRomans: !!slot?.showRomans,
    altUp: slot?.altUp !== false,
    fxByStep: normalizeFxList(slot?.fxByStep),
  };
}

/** Стабильная сериализация для сравнения черновика и ячейки. */
function serializeSongState(slot) {
  return JSON.stringify(songComparePayload(slot));
}

function currentSongCompareKey() {
  return serializeSongState(captureSongSnapshot());
}

function syncSongDirtyFromBaseline() {
  const dirty = currentSongCompareKey() !== songBaselineKey;
  if (state.songDirty === dirty) return;
  state.songDirty = dirty;
  syncSongSaveBtn();
}

/** Пересчитать dirty по содержимому (не «любой persist»). */
function markSongDirty() {
  syncSongDirtyFromBaseline();
}

function clearSongDirty() {
  songBaselineKey = currentSongCompareKey();
  state.songDirty = false;
  syncSongSaveBtn();
}

function loadSongSlots() {
  const raw = store.load("songSlots", null);
  const arr = Array.isArray(raw) ? raw.slice(0, SONG_SLOT_COUNT) : [];
  while (arr.length < SONG_SLOT_COUNT) arr.push(null);
  // Новый массив каждый раз — мутации до записи не трогают state и прошлые снимки в памяти UI.
  return arr.map((s) => (s && typeof s === "object" && s.occupied ? s : null));
}

/**
 * Запись массива ячеек в localStorage.
 * @returns {{ ok: true } | { ok: false, reason: "quota" | "other" }}
 */
function saveSongSlots(slots) {
  try {
    store.save("songSlots", slots);
    return { ok: true };
  } catch (err) {
    const name = err && err.name;
    const code = err && err.code;
    const quota =
      name === "QuotaExceededError" ||
      code === 22 ||
      code === 1014;
    return { ok: false, reason: quota ? "quota" : "other" };
  }
}

/** Ошибка записи ячеек: sync API, диалог fire-and-forget (без async saveSongToSlot). */
function reportSongSlotsSaveError(reason, titleKey = "saveToSlot") {
  void showAppDialog({
    title: t(titleKey),
    hint: t(reason === "quota" ? "storageQuota" : "storageSaveFailed"),
    actionLabel: t("dialogConfirm"),
    showCancel: false,
  });
}

function captureSongSnapshot() {
  return {
    v: 1,
    occupied: true,
    title: state.songTitle || untitledTitle(),
    updatedAt: Date.now(),
    bpm: state.bpm,
    tempoPoints: normalizeTempoPoints(state.tempoPoints, state.barCount),
    tempoShape: normalizeTempoShape(state.tempoShape),
    beats: state.beats,
    subdiv: state.subdiv,
    pattern: state.pattern,
    barPatterns: playbackBarPatterns(),
    patternsLinked: !!state.patternsLinked,
    dynamics: remapStepValues(state.dynamics, state.beats, state.subdiv),
    barDynamics: playbackBarDynamics(),
    chordEvents: (state.chordEvents || []).map((e) => ({ at: e.at | 0, chord: e.chord })),
    barCount: state.barCount | 0,
    keyIndex: state.keyIndex | 0,
    keyPreferFlat: state.keyPreferFlat === true || state.keyPreferFlat === false ? state.keyPreferFlat : null,
    capo: state.capo | 0,
    tuningId: state.tuningId || "standard",
    chordView: state.chordView === "sounding" ? "sounding" : "shapes",
    capoSign: state.capoSign === "+" ? "+" : "-",
    capoKeepKeyIndex: state.capoKeepKeyIndex | 0,
    showRomans: !!state.showRomans,
    altUp: !!state.altUp,
    fxByStep: normalizeFxList(state.fxByStep),
    videoPrefs: normalizeVideoPrefs(state.videoPrefs),
  };
}

/** Пустой разбор для «Открыть» на свободной ячейке (в хранилище не пишется, пока не нажмут Сохранить). */
function emptySongSnapshot() {
  const beats = 4;
  const subdiv = 2;
  return {
    v: 1,
    occupied: true,
    title: untitledTitle(),
    updatedAt: 0,
    bpm: 100,
    tempoPoints: normalizeTempoPoints([], 1),
    tempoShape: normalizeTempoShape(null),
    beats,
    subdiv,
    pattern: alternatePattern(beats, subdiv),
    barPatterns: null,
    patternsLinked: true,
    dynamics: remapStepValues(null, beats, subdiv),
    barDynamics: null,
    chordEvents: [{ at: 0, chord: "—" }],
    barCount: 1,
    keyIndex: 0,
    keyPreferFlat: null,
    capo: 0,
    tuningId: "standard",
    chordView: "shapes",
    capoSign: "-",
    capoKeepKeyIndex: 0,
    showRomans: false,
    altUp: true,
    fxByStep: normalizeFxList(null),
    videoPrefs: normalizeVideoPrefs(null),
  };
}

function applySongSnapshot(slot) {
  if (!slot || !slot.occupied) return false;
  altFillPending = false;
  state.songTitle = slot.title || untitledTitle();
  state.bpm = Math.max(20, Math.min(300, Number(slot.bpm) || 100));
  {
    const tempo = prepareTempo(slot.tempoPoints, slot.tempoShape, Math.max(1, Number(slot.barCount) || 1));
    state.tempoPoints = tempo.points;
    state.tempoShape = tempo.shape;
    tempoBrush = tempo.shape;
    tempoBrushArmed = false;
    tempoSeg = null;
  }
  state.beats = Math.max(2, Math.min(9, Number(slot.beats) || 4));
  state.subdiv = normalizeSubdiv(slot.subdiv ?? 2);
  state.pattern = slot.pattern || alternatePattern(state.beats, state.subdiv);
  state.patternsLinked = slot.patternsLinked !== false;
  state.barPatterns = Array.isArray(slot.barPatterns) ? [...slot.barPatterns] : null;
  state.dynamics = remapStepValues(slot.dynamics, state.beats, state.subdiv);
  state.barDynamics = Array.isArray(slot.barDynamics)
    ? slot.barDynamics.map((row) => remapStepValues(row, state.beats, state.subdiv))
    : null;
  state.barCount = Math.max(1, Number(slot.barCount) || 1);
  state.chordEvents = normalizeChordEvents(
    Array.isArray(slot.chordEvents) ? slot.chordEvents : [{ at: 0, chord: "—" }],
    state.barCount * stepsPerBar()
  );
  syncGridChordsFromEvents();
  state.keyIndex = Number.isFinite(Number(slot.keyIndex)) ? Number(slot.keyIndex) : state.keyIndex;
  state.keyPreferFlat = slot.keyPreferFlat === true || slot.keyPreferFlat === false ? slot.keyPreferFlat : null;
  state.capo = Math.max(0, Math.min(7, Number(slot.capo) || 0));
  state.tuningId = slot.tuningId || "standard";
  state.chordView = slot.chordView === "sounding" ? "sounding" : "shapes";
  state.capoSign = slot.capoSign === "+" ? "+" : "-";
  {
    const keepRaw = Number(slot.capoKeepKeyIndex);
    state.capoKeepKeyIndex = Number.isFinite(keepRaw)
      ? Math.max(0, Math.min(KEYS.length - 1, keepRaw | 0))
      : state.keyIndex | 0;
  }
  state.showRomans = !!slot.showRomans;
  state.altUp = slot.altUp !== false;
  state.fxByStep = normalizeFxList(slot.fxByStep);
  if (slot.videoPrefs) state.videoPrefs = normalizeVideoPrefs(slot.videoPrefs);
  syncKeyFromIndex();
  renderTempoPoints();
  return true;
}

function formatSlotStamp(ts) {
  if (!ts) return "";
  try {
    return new Date(ts).toLocaleString("ru-RU", {
      day: "2-digit",
      month: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return "";
  }
}

function syncSongSaveBtn() {
  const btn = document.getElementById("song-save-btn");
  if (btn) {
    btn.classList.toggle("is-dirty", !!state.songDirty);
    const slot = state.activeSlotIndex;
    btn.title = slot == null
      ? t("saveDraftToSlot")
      : (state.songDirty
        ? t("saveLinkedDirty", { n: slot + 1 })
        : t("saveLinkedClean", { n: slot + 1 }));
  }
}

/** Компактная подпись строя для метаданных ячейки. */
function slotTuningCompact(slotOrId) {
  const id = typeof slotOrId === "string"
    ? slotOrId
    : (slotOrId?.tuningId || "standard");
  const t = tuningById(id);
  const compact = (t?.notes || [])
    .map((n) => String(n).replace("b", "♭").replace("#", "♯"))
    .join("");
  return compact || formatTuning(t).replace(/-/g, "") || "EADGBE";
}

function formatSongSlotMeta(slot) {
  if (!slot) return t("empty");
  const keyName = KEYS[slot.keyIndex] || "?";
  const capo = slot.capo > 0 ? t("slotCapo", { n: slot.capo }) : "";
  const when = formatSlotStamp(slot.updatedAt);
  const tune = slotTuningCompact(slot);
  return t("slotMeta", {
    bpm: formatBpm(slot.bpm),
    key: keyName,
    capo,
    tune,
    when: when ? ` · ${when}` : "",
  });
}

/** Каталог: открыть / очистить. Правка всегда в черновике (ячейка 0). */
function refreshSongsPanel() {
  const root = document.getElementById("songs-slots");
  if (!root) return;
  const slots = loadSongSlots();
  root.innerHTML = "";
  for (let i = 0; i < SONG_SLOT_COUNT; i++) {
    const slot = slots[i];
    const linked = state.activeSlotIndex === i;
    const card = document.createElement("div");
    card.className = `song-slot${slot ? "" : " is-empty"}${linked ? " is-linked" : ""}`;
    card.title = linked
      ? t("slotLinkedLine", { n: i + 1 })
      : (slot ? t("slotN", { n: i + 1 }) : t("slotEmptyLine", { n: i + 1 }));
    const title = document.createElement("p");
    title.className = "song-slot-title";
    title.textContent = slot
      ? `${slot.title || untitledTitle()}${linked ? t("draftSuffix") : ""}`
      : `${t("slotEmptyLine", { n: i + 1 })}${linked ? t("draftSuffix") : ""}`;
    card.appendChild(title);
    if (slot) {
      const meta = document.createElement("p");
      meta.className = "song-slot-meta";
      meta.textContent = formatSongSlotMeta(slot);
      card.appendChild(meta);
    }
    const actions = document.createElement("div");
    actions.className = "song-slot-actions";
    const openBtn = document.createElement("button");
    openBtn.type = "button";
    openBtn.className = "chip";
    openBtn.textContent = t("open");
    openBtn.addEventListener("click", () => openSongSlot(i));
    actions.appendChild(openBtn);
    if (slot) {
      const clearBtn = document.createElement("button");
      clearBtn.type = "button";
      clearBtn.className = "chip is-ghost";
      clearBtn.textContent = t("clear");
      clearBtn.addEventListener("click", () => clearSongSlot(i));
      actions.appendChild(clearBtn);
    }
    card.appendChild(actions);
    root.appendChild(card);
  }
}

/**
 * Записать черновик в ячейку.
 * @returns {boolean} true — запись и обновление UI успешны; false — ничего не меняли.
 */
function saveSongToSlot(index) {
  const i = index | 0;
  if (i < 0 || i >= SONG_SLOT_COUNT) return false;
  const slots = loadSongSlots();
  slots[i] = captureSongSnapshot();
  const res = saveSongSlots(slots);
  if (!res.ok) {
    reportSongSlotsSaveError(res.reason, "saveToSlot");
    return false;
  }
  state.activeSlotIndex = i;
  clearSongDirty();
  persist({ soft: true });
  refreshSongsPanel();
  refreshStatusStrip();
  return true;
}

/** @type {null | ((v: number|null) => void)} */
let songSlotPickerDone = null;

function closeSongSlotPicker(result = null) {
  if (typeof songSlotPickerDone === "function") {
    songSlotPickerDone(result);
    return true;
  }
  const dlg = document.getElementById("song-slot-picker");
  if (dlg && !dlg.hidden) {
    dlg.hidden = true;
    dlg.onclick = null;
    const list = document.getElementById("song-slot-picker-list");
    if (list) list.innerHTML = "";
    return true;
  }
  return false;
}

/** Click от жеста, который открыл окно, приходит без pointerdown по самому окну — его пропускаем.
 *  Следующий тап начинается уже на окне и закрывает сразу. detail === 0 — клавиатура
 *  и программный element.click(); таких вызовов на кнопках этих окон нет.
 *  accept() без события не пропускает действие. */
function armDialogOnOwnGesture(dlg) {
  let fromHere = false;
  const onPtr = () => { fromHere = true; };
  const accept = (e) => !!e && (fromHere || e.detail === 0);
  const onClickCapture = (e) => {
    if (accept(e)) return;
    e.preventDefault();
    e.stopPropagation();
    e.stopImmediatePropagation();
  };
  dlg.addEventListener("pointerdown", onPtr, true);
  dlg.addEventListener("click", onClickCapture, true);
  return {
    accept,
    unbind() {
      dlg.removeEventListener("pointerdown", onPtr, true);
      dlg.removeEventListener("click", onClickCapture, true);
    },
  };
}

/**
 * Пикер ячейки для записи черновика.
 * @returns {Promise<number|null>} индекс 0..N-1 или null при отмене
 */
function showSongSlotPicker() {
  return new Promise((resolve) => {
    const dlg = document.getElementById("song-slot-picker");
    const list = document.getElementById("song-slot-picker-list");
    const cancel = document.getElementById("song-slot-picker-cancel");
    const hint = document.getElementById("song-slot-picker-hint");
    if (!dlg || !list || !cancel) {
      resolve(null);
      return;
    }
    if (typeof songSlotPickerDone === "function") {
      songSlotPickerDone(null);
    }
    let settled = false;
    const gesture = armDialogOnOwnGesture(dlg);
    const done = (val) => {
      if (settled) return;
      settled = true;
      gesture.unbind();
      songSlotPickerDone = null;
      dlg.hidden = true;
      dlg.onclick = null;
      cancel.removeEventListener("click", onCancel);
      list.innerHTML = "";
      resolve(val);
    };
    songSlotPickerDone = done;
    const onCancel = (e) => {
      e.stopPropagation();
      if (!gesture.accept(e)) return;
      done(null);
    };

    const linked = state.activeSlotIndex;
    if (hint) {
      hint.textContent = linked == null
        ? t("saveToSlotHint")
        : t("pickerLinkedHint", { n: linked + 1 });
    }
    const slots = loadSongSlots();
    list.innerHTML = "";
    for (let i = 0; i < SONG_SLOT_COUNT; i++) {
      const slot = slots[i];
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `song-slot-picker-item${linked === i ? " is-linked" : ""}`;
      btn.setAttribute("role", "option");
      btn.setAttribute("aria-selected", linked === i ? "true" : "false");
      const title = document.createElement("span");
      title.className = "song-slot-title";
      title.textContent = slot
        ? `${t("slotN", { n: i + 1 })} · ${slot.title || untitledTitle()}`
        : t("slotEmptyLine", { n: i + 1 });
      btn.appendChild(title);
      const meta = document.createElement("span");
      meta.className = "song-slot-meta";
      meta.textContent = slot ? formatSongSlotMeta(slot) : t("freeSlot");
      btn.appendChild(meta);
      if (linked === i) {
        const badge = document.createElement("span");
        badge.className = "song-slot-picker-badge";
        badge.textContent = t("linkedDraft");
        btn.appendChild(badge);
      } else if (slot) {
        const badge = document.createElement("span");
        badge.className = "song-slot-picker-badge";
        badge.style.color = "var(--mute)";
        badge.textContent = t("overwrite");
        btn.appendChild(badge);
      }
      btn.addEventListener("click", (e) => {
        if (!gesture.accept(e)) return;
        done(i);
      });
      list.appendChild(btn);
    }
    dlg.hidden = false;
    cancel.addEventListener("click", onCancel);
    dlg.onclick = (e) => {
      if (!gesture.accept(e)) return;
      if (e.target === dlg) done(null);
    };
  });
}

/** «Сохранить» в шапке → пикер ячейки (с подтверждением перезаписи). */
async function promptSaveSongSlot() {
  const dest = await showSongSlotPicker();
  if (dest == null) return false;
  const slots = loadSongSlots();
  if (slots[dest]) {
    const ok = await showAppDialog({
      title: t("overwriteSlot"),
      hint: t("overwriteSlotHint", { n: dest + 1, title: slots[dest].title || untitledTitle() }),
      actionLabel: t("overwriteAction"),
    });
    if (!ok) return false;
  }
  return saveSongToSlot(dest);
}

async function openSongSlot(index) {
  const i = index | 0;
  if (i < 0 || i >= SONG_SLOT_COUNT) return;
  const slots = loadSongSlots();
  const slot = slots[i];

  // Актуальный dirty: только отличие песенного содержимого от baseline
  if (songDirtyReady) syncSongDirtyFromBaseline();

  const draftKey = currentSongCompareKey();
  // Пустая ячейка = «чистый» baseline; занятая — снимок из хранилища
  const slotKey = serializeSongState(slot);
  const draftMatchesTarget = draftKey === slotKey;
  // Черновик уже совпадает с этой ячейкой (или с «чистым» пустым — через baseline) — диалог не нужен
  if (state.songDirty && !draftMatchesTarget) {
    const choice = await showAppDialog({
      title: t("unsavedTitle"),
      hint: t("unsavedHint"),
      actionLabel: t("saveAndOpen"),
      secondaryLabel: t("discardAndOpen"),
    });
    if (choice === false) return;
    if (choice === true) {
      if (state.activeSlotIndex != null) {
        if (!saveSongToSlot(state.activeSlotIndex)) return;
      } else {
        const saved = await promptSaveSongSlot();
        if (!saved) return;
      }
    }
    // choice === "discard" — открыть без сохранения черновика
  }
  // перечитать: слот мог быть перезаписан dirty-save
  const fresh = loadSongSlots()[i];
  const toApply = fresh || emptySongSnapshot();
  if (!applySongSnapshot(toApply)) return;
  state.activeSlotIndex = i;
  clearSongDirty();
  persist({ soft: true });
  syncStrumPatterns();
  syncTimeline();
  refreshPiece();
  refreshMeters();
  refreshCapoRow();
  refreshTuningRow();
  refreshMetroHeader();
  refreshGridEditor();
  refreshKeyLine();
  syncClickUi();
  refreshMetroRanked();
  refreshStatusStrip();
  syncEngine();
  refreshSongsPanel();
  fingeringEditorGuardUntil = 0;
  if (els.fingeringEditor && !els.fingeringEditor.hidden) {
    closeFingeringEditor();
  }
  state.flagChord = null;
  refreshFingeringDock(null);
}

async function clearSongSlot(index) {
  const i = index | 0;
  if (i < 0 || i >= SONG_SLOT_COUNT) return;
  const slots = loadSongSlots();
  if (!slots[i]) return;
  const ok = await showAppDialog({
    title: t("clearSlotTitle"),
    hint: t("clearSlotHint", { n: i + 1, title: slots[i].title || untitledTitle() }),
    actionLabel: t("clear"),
  });
  if (!ok) return;
  slots[i] = null;
  const res = saveSongSlots(slots);
  if (!res.ok) {
    reportSongSlotsSaveError(res.reason, "clearSlotTitle");
    return;
  }
  if (state.activeSlotIndex === i) {
    state.activeSlotIndex = null;
  }
  persist({ soft: true });
  refreshSongsPanel();
  refreshStatusStrip();
}

const CHORD_LOOKALIKES = {
  "А": "A", "а": "A",
  "В": "B", "в": "B",
  "С": "C", "с": "C",
  "Е": "E", "е": "E",
  "Н": "H", "н": "H",
  "К": "K", "к": "K",
  "М": "M", "м": "M",
  "О": "O", "о": "O",
  "Р": "P", "р": "P",
  "Т": "T", "т": "T",
  "Х": "X", "х": "X",
};

function normalizeChordText(raw) {
  if (raw == null) return "";
  const folded = String(raw).trim().replace(/\s+/g, "").replace(/[АаВвСсЕеНнКкМмОоРрТтХх]/g, (ch) => CHORD_LOOKALIKES[ch] || ch);
  return folded.slice(0, 18);
}

function stepsPerBar() {
  return stepCount(state.beats, state.subdiv);
}

function loopSteps() {
  return Math.max(1, state.barCount) * stepsPerBar();
}

function syncGridChordsFromEvents() {
  state.gridChords = state.chordEvents.map((e) => e.chord);
}

/** ½ вниз = капо −1, 1 вниз = капо −2. Складывается с обычным капо. */
function tuningShift() {
  if (state.tuningId === "halfdown") return -1;
  if (state.tuningId === "fulldown") return -2;
  return 0;
}

function nameShift() {
  // Физический капо 0…7 плюс детюн: ½ вниз = −1, 1 вниз = −2.
  // Схема этот сдвиг не получает: точки двигает только state.capo.
  const n = (Number(state.capo) || 0) + tuningShift();
  return Math.max(-2, Math.min(7, n));
}

function pitchShift() {
  return nameShift();
}

/**
 * Есть физический капо или детюн — вид «Под капо»/«Как звучит» доступен.
 * Не смотрим на nameShift===0: капо 1 + ½ вниз (или капо 2 + 1 вниз)
 * взаимно гасят сдвиг имён, но тумблер и ступени от форм не сбрасываем.
 */
function pitchShiftActive() {
  return (state.capo | 0) > 0 || tuningShift() !== 0;
}

/**
 * Что видно в сетке.
 * Предпочтение (state.chordView) не затирается, когда кнопки недоступны
 * (нет ни капо, ни детюна).
 */
function effectiveChordView() {
  if (!pitchShiftActive()) return "sounding";
  return state.chordView === "sounding" ? "sounding" : "shapes";
}

/** Key на экране = тональность как звучит (state.keyIndex). */
function workingKeyIndex() {
  return state.keyIndex;
}

function workingKeyParts() {
  const index = workingKeyIndex();
  return {
    index,
    fifths: fifthsFromRhythm(index),
    minor: minorFromRhythm(index),
  };
}

/**
 * Тональность форм = Key − nameShift (капо + детюн).
 * Key Gm и ½ вниз (−1) → Am: в «Под капо» Am = i, не ii от Gm.
 * Key C#m и капо 4 → Am. Сдвиг в диезах, чтобы Fm−4 → C#m, не Dbm.
 */
function shapeKeyIndex() {
  const n = pitchShift();
  if (!n) return state.keyIndex;
  const sounded = KEYS[state.keyIndex] || "Am";
  const sharpIdx = findKeyIndexForName(transposeChord(sounded, -n, false));
  if (sharpIdx >= 0) return sharpIdx;
  const flatIdx = findKeyIndexForName(transposeChord(sounded, -n, true));
  return flatIdx >= 0 ? flatIdx : state.keyIndex;
}

function shapeKeyParts() {
  const index = shapeKeyIndex();
  return {
    index,
    fifths: fifthsFromRhythm(index),
    minor: minorFromRhythm(index),
  };
}

/** Для сетки/предложений: в «Под капо» — формы, в «Как звучит» — концерт. */
function viewKeyParts() {
  if (pitchShiftActive() && effectiveChordView() !== "sounding") return shapeKeyParts();
  return workingKeyParts();
}

/**
 * Глобальный режим написания: true=♭, false=♯, null=умолчание (эталон C/Am по тональности).
 * Три позиции кнопки ♯♭. Не подмешиваем preferFlatForKey — иначе Dm уходит в сплошные бемоли.
 */
function keyPreferFlatMode() {
  if (state.keyPreferFlat === true || state.keyPreferFlat === false) return state.keyPreferFlat;
  return null;
}

/** Написание форм под капо (C#m остаётся C#m, даже если Key = Fm). */
function shapePreferFlatMode() {
  if (state.keyPreferFlat === true || state.keyPreferFlat === false) return state.keyPreferFlat;
  return null;
}

/** В «Под капо» — знаки тональности форм; в «Как звучит» — знаки Key. */
function viewPreferFlatMode() {
  if (pitchShiftActive() && effectiveChordView() !== "sounding") return shapePreferFlatMode();
  return keyPreferFlatMode();
}

/**
 * Flat vs sharp for capo transpose.
 * При авто (♯♭) — как на экране Key: D#m/G#m → диезы, Ebm → бемоли
 * (KEYS хранит Ebm, а formatKeyName в каноне минора показывает D#m).
 */
function keyPreferFlat() {
  const p = keyPreferFlatMode();
  if (p === true || p === false) return p;
  const fromShown = preferFlatForKey(formatKeyName(KEYS[state.keyIndex] || "Am", null));
  return fromShown == null ? true : fromShown;
}

/** Имя Key для орфографии аккордов — то же написание, что в шапке (D#m не Ebm). */
function concertKeyNameForSpell() {
  return formatKeyName(KEYS[state.keyIndex] || "Am", state.keyPreferFlat);
}

function shapeKeyNameForSpell() {
  return formatKeyName(KEYS[shapeKeyIndex()] || "Am", state.keyPreferFlat);
}

function spellForKey(chord) {
  if (pitchShiftActive() && effectiveChordView() !== "sounding") {
    return spellChordForKey(chord, shapeKeyNameForSpell(), shapePreferFlatMode());
  }
  return spellChordForKey(chord, concertKeyNameForSpell(), keyPreferFlatMode());
}

function applyGermanDisplay(chord) {
  if (!state.germanNotation || !chord || chord === "—" || chord === "-") return chord;
  return germanDisplayChord(chord);
}

function exportTuningLabel() {
  const t = tuningById(state.tuningId);
  if (state.tuningDisplay === "name") return t?.label || "Standard";
  const notes = t?.notes || ["E", "A", "D", "G", "B", "E"];
  return notes.map((n) => {
    const shown = state.germanNotation ? germanDisplayChord(n) : String(n);
    return shown.replace(/#/g, "♯").replace(/b/g, "♭");
  }).join("-");
}

function displayKeyName() {
  const idx = workingKeyIndex();
  const raw = KEYS[idx] || "Am";
  return applyGermanDisplay(formatKeyName(raw, state.keyPreferFlat));
}

/** Подпись тональности в пикере с учётом глобального ♯/♭. */
function keyPickerLabel(fifthsIndex, minor) {
  const raw = minor ? MINOR[fifthsIndex] : MAJOR[fifthsIndex];
  return applyGermanDisplay(formatKeyName(raw, state.keyPreferFlat));
}

function soundingChord(stored) {
  if (!stored || stored === "—") return stored;
  const key = concertKeyNameForSpell();
  const n = pitchShift();
  if (!n) return spellForKey(stored);
  return spellChordForKey(transposeChord(stored, n, keyPreferFlat()), key, keyPreferFlatMode());
}

/** Shown name: shapes (как зажимаете) or concert pitch. Storage stays shapes. */
function displayChord(stored) {
  if (!stored || stored === "—") return stored;
  // Единый путь с spellForKey / spellChordForKey (не formatKeyName quality-canon).
  if (!pitchShift()) {
    return applyGermanDisplay(spellForKey(stored));
  }
  if (effectiveChordView() === "sounding") {
    return applyGermanDisplay(soundingChord(stored));
  }
  // «Формы»: знаки от тональности форм (C#m), не от звучащего Fm → не Dbm.
  return applyGermanDisplay(
    spellChordForKey(stored, shapeKeyNameForSpell(), shapePreferFlatMode()),
  );
}

/** UI/export: то же, что displayChord (без скобок с формой). */
function formatChordLabel(stored) {
  return displayChord(stored);
}

/** Typed/picked name in the current view → stored shape. */
function toStoredChord(shown) {
  if (!shown || shown === "—") return shown;
  const n = pitchShift();
  let stored = state.germanNotation ? fromGermanChord(shown) : shown;
  if (n && effectiveChordView() === "sounding") {
    stored = transposeChord(stored, -n, keyPreferFlat());
  }
  return spellForKey(stored);
}

/** Ступень по имени в сетке и текущему Key (эталон Am→i, C→III). */
function romanForShownChord(stored) {
  if (!stored || stored === "—") return "";
  const parts = viewKeyParts();
  const theory = effectiveChordView() === "sounding" ? soundingChord(stored) : stored;
  return romanForChord(parts.fifths, parts.minor, theory);
}

function romansMap() {
  const map = {};
  for (const e of state.chordEvents) {
    const shown = formatChordLabel(e.chord);
    if (shown && shown !== "—" && !map[shown]) map[shown] = romanForShownChord(e.chord);
  }
  return map;
}

function syncTimeline() {
  state.chordEvents = normalizeChordEvents(state.chordEvents, loopSteps());
  syncGridChordsFromEvents();
  syncBarPatternsLength();
  strum.barPatterns = playbackBarPatterns();
  strum.setTimeline({
    events: state.chordEvents.map((e) => ({ at: e.at, chord: formatChordLabel(e.chord) })),
    barCount: state.barCount,
    romans: romansMap(),
    showRomans: state.showRomans,
  });
  const times = tempoSchedule(Math.max(1, state.barCount | 0));
  engine.setSettings({
    barPatterns: playbackBarPatterns(),
    tempoByStep: Array.from(times.stepBpm),
    tempoGlide: normalizeTempoShape(state.tempoShape) !== "step"
      || state.tempoPoints.some((p) => p.shape && p.shape !== "step"),
    drums: drumMap(normalizeDrumList(state.drumsByStep, strum.loopSteps())),
    loopBars: Math.max(1, state.barCount | 0),
  });
  renderTempoPoints();
  const sig = (state.chordEvents || []).map((e) => {
    const frets = e.chord && e.chord !== "—" ? (getFingering(e.chord)?.frets || []).join(",") : "";
    return `${e.at}:${e.chord}:${frets}`;
  }).join("|") + `|${state.capo}|${state.tuningId}`;
  if (engine?.running && sig !== chartSoundSig) {
    try { engine.resyncChart(); } catch { /* схема обновится со следующего удара */ }
  }
  chartSoundSig = sig;
  if (state.selectedChordAt >= 0) {
    if (state.chordEvents.some((e) => e.at === state.selectedChordAt)) {
      strum.setSelected(state.selectedChordAt);
    } else {
      clearRangeDraft();
      state.selectedChordAt = -1;
      strum.setSelected(-1);
    }
  }
}

function clearRangeDraft() {
  state.rangePhase = null;
  state.rangeStartAt = -1;
  strum.clearRangeDraft();
}

/** Пунктир начала сразу при выборе; следующий клик по сетке — конец. */
function armRangeStart(at) {
  const loop = loopSteps();
  const start = ((at % loop) + loop) % loop;
  state.rangePhase = "end";
  state.rangeStartAt = start;
  strum.setRangeDraft(start);
  refreshRangeHint();
}

function writeGridHint(text, kind) {
  const full = !!document.getElementById("panel-metro")?.classList.contains("is-chords-full");
  const corner = document.getElementById("grid-corner-hint");
  const fxMode = !!document.querySelector(".app")?.classList.contains("is-fx-mode");
  if (els.manualChordHint) {
    els.manualChordHint.hidden = full || !text;
    els.manualChordHint.textContent = text || "";
  }
  if (!corner) return;
  if (full || !text) {
    corner.hidden = true;
    corner.textContent = "";
    corner.dataset.kind = "";
    return;
  }
  corner.hidden = false;
  corner.dataset.kind = kind || "range";
  corner.classList.toggle("is-fx", fxMode || kind === "fx");
  corner.textContent = text;
}

function refreshRangeHint() {
  const full = !!document.getElementById("panel-metro")?.classList.contains("is-chords-full");
  const fxMode = !!document.querySelector(".app")?.classList.contains("is-fx-mode");
  if (full) {
    writeGridHint("");
    return;
  }
  if (fxMode && document.getElementById("grid-corner-hint")?.dataset.kind === "fx") return;
  if (state.selectedChordAt >= 0) {
    const ev = state.chordEvents.find((e) => e.at === state.selectedChordAt)
      || chordEventAt(state.selectedChordAt);
    const name = ev?.chord && ev.chord !== "—" ? displayChord(ev.chord) : t("chordWord");
    writeGridHint(t("rangeHint", { name }), "range");
    return;
  }
  if (!state.editStrokes) {
    writeGridHint(t("selectHow"), "range");
    return;
  }
  writeGridHint("");
}

window.__metroGridHint = (text, kind) => {
  if (kind === "fx" && !text) {
    const corner = document.getElementById("grid-corner-hint");
    if (corner) corner.dataset.kind = "";
    refreshRangeHint();
    return;
  }
  writeGridHint(text, kind || "fx");
};

/** Клик по сетке при выборе = конец диапазона (начало уже в пунктире). */
function handleRangeClick(at) {
  if (state.selectedChordAt < 0) return;
  const loop = loopSteps();
  const raw = Number(at);
  if (raw === loop) at = loop;
  else at = ((raw % loop) + loop) % loop;

  if (state.rangePhase !== "end" || state.rangeStartAt < 0) {
    armRangeStart(at);
    return;
  }

  placeChordRange(state.selectedChordAt, state.rangeStartAt, at);
}

/**
 * Place selected chord at start; next list chord at end (if any).
 * Selected owns [start, end); events strictly inside are removed.
 * Last chord: trailing empty bars (only "—") are deleted entirely.
 */
function placeChordRange(selectedAt, startAt, endAt) {
  const spb = stepsPerBar();
  let loop = loopSteps();
  let start = ((startAt % loop) + loop) % loop;
  // end === loop — конец произведения (не сводить к 0 через %)
  let end = Number(endAt);
  if (!Number.isFinite(end) || end < 0) end = 0;
  if (end > loop) end = loop;
  else if (end < loop) end = ((end % loop) + loop) % loop;
  if (end <= start) {
    end = Math.min(loop, start + 1);
    if (end <= start) end = loop;
  }

  const idx = state.chordEvents.findIndex((e) => e.at === selectedAt);
  if (idx < 0) {
    clearRangeDraft();
    return;
  }
  const selected = state.chordEvents[idx];
  const nextEv = state.chordEvents[idx + 1] || null;
  const isRest = (e) => !e?.chord || e.chord === "—";
  let restEndsAt = loop;
  if (nextEv && isRest(nextEv)) {
    restEndsAt = loop;
    for (const e of state.chordEvents) {
      if (e.at > nextEv.at) {
        restEndsAt = e.at;
        break;
      }
    }
  }

  const kept = state.chordEvents.filter((e) => {
    if (e.at === selected.at) return false;
    if (nextEv && e.at === nextEv.at) return false;
    if (e.at > start && e.at < end) return false;
    if (!nextEv && e.at >= end) return false;
    return true;
  });
  kept.push({ at: start, chord: selected.chord });

  if (nextEv && end < loop) {
    const dropRest = isRest(nextEv)
      && selected.chord
      && selected.chord !== "—"
      && end >= restEndsAt;
    if (!dropRest) kept.push({ at: end, chord: nextEv.chord });
    state.chordEvents = normalizeChordEvents(kept, loop);
  } else if (!nextEv) {
    // Обрезаем произведение до конца диапазона; пустые такты после — удаляем
    const newBarCount = Math.max(1, Math.ceil(Math.max(end, 1) / spb));
    state.barCount = newBarCount;
    loop = newBarCount * spb;
    // «—» только если обрыв внутри последнего такта; на самом конце петли не нужен
    if (end > 0 && end < loop) {
      kept.push({ at: end, chord: "—" });
    }
    state.chordEvents = normalizeChordEvents(
      kept.filter((e) => e.at < loop && !(e.chord === "—" && e.at >= end && end === loop)),
      loop
    );
    syncBarPatternsLength();
  } else {
    state.chordEvents = normalizeChordEvents(kept, loop);
  }

  state.selectedChordAt = start;
  syncTimeline();
  refitDrums(spb, stepsPerBar());
  strum.setSelected(start);
  armRangeStart(start);
  refreshGridEditor();
  refreshMetroHeader();
  const placed = state.chordEvents.find((e) => e.at === start);
  if (placed) updateChordFlagForEvent(placed);
  persist();
}

function updateChordFlagForEvent(ev) {
  if (!ev) return;
  const spb = stepsPerBar();
  const barIdx = Math.floor(ev.at / spb);
  updateChordFlag(barIdx, ev.at);
}

/** Flat chord→shape maps migrate into `standard`; nested = per tuning bucket. */
function migrateFingerings(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { standard: {} };
  const keys = Object.keys(raw);
  if (!keys.length) return { standard: {} };
  const sample = raw[keys[0]];
  const looksFlat = sample
    && typeof sample === "object"
    && !Array.isArray(sample)
    && (Array.isArray(sample.frets) || "base" in sample || "frets" in sample);
  if (looksFlat) return { standard: { ...raw } };
  const out = { ...raw };
  if (!out.standard || typeof out.standard !== "object" || Array.isArray(out.standard)) {
    out.standard = {};
  }
  return out;
}

/** standard / ½ вниз / 1 вниз share one map; other tunings each have their own. */
function fingeringBucketId(tuningId = state.tuningId) {
  const id = tuningId || "standard";
  if (id === "standard" || id === "halfdown" || id === "fulldown") return "standard";
  return id;
}

/** Каталог из web/data/fingerings.json (несколько позиций на аккорд × строй). */
let fingeringCatalog = { version: 1, tunings: {}, aliases: {} };

function fingeringMap() {
  const bid = fingeringBucketId();
  if (!state.fingerings[bid] || typeof state.fingerings[bid] !== "object" || Array.isArray(state.fingerings[bid])) {
    state.fingerings[bid] = {};
  }
  return state.fingerings[bid];
}

function catalogTuningKey(tuningId = state.tuningId) {
  const id = tuningId || "standard";
  const aliases = fingeringCatalog.aliases || {};
  if (aliases[id]) return aliases[id];
  // Как в UI: ½/1 вниз делят схемы со standard, если в JSON нет своего ключа
  if ((id === "halfdown" || id === "fulldown") && !fingeringCatalog.tunings?.[id]) return "standard";
  return id;
}

function normalizeShapeEntry(raw, fallbackId = "shape") {
  const n = normalizeFingering(raw);
  return {
    id: String(raw?.id || fallbackId),
    label: String(raw?.label || raw?.id || fallbackId),
    base: n.base,
    frets: n.frets,
    capo: n.capo,
    showCapo: n.showCapo,
  };
}

/** Черновик формы с «+»: в карту попадает только по «Сохранить». */
let fingeringDraft = null;

function discardFingeringDraft() {
  fingeringDraft = null;
}

/** Пользовательская запись: legacy {base,frets} или { activeId, shapes, deleted, overrides }. */
function userShapesFor(chord) {
  const map = fingeringMap();
  let raw = null;
  for (const name of fingeringNameAliases(chord)) {
    if (map[name]) {
      raw = map[name];
      break;
    }
  }
  if (!raw) return null;
  const overrides = raw.overrides && typeof raw.overrides === "object" ? { ...raw.overrides } : {};
  const deleted = Array.isArray(raw.deleted) ? [...raw.deleted] : [];
  if (Array.isArray(raw.shapes) && raw.shapes.length) {
    return {
      activeId: raw.activeId || raw.shapes[0]?.id || "0",
      shapes: raw.shapes.map((s, i) => normalizeShapeEntry(s, s.id || String(i))),
      overrides,
      deleted,
    };
  }
  if (Array.isArray(raw.frets) || "base" in raw) {
    const one = normalizeShapeEntry({ ...raw, id: raw.id || "custom", label: raw.label || t("customShape") }, "custom");
    return { activeId: one.id, shapes: [one], overrides, deleted };
  }
  if (deleted.length || Object.keys(overrides).length) {
    return { activeId: raw.activeId || null, shapes: [], overrides, deleted };
  }
  return null;
}

function catalogShapesFor(chord) {
  const key = catalogTuningKey();
  const bucket = fingeringCatalog.tunings?.[key];
  if (!bucket) return [];
  for (const name of fingeringNameAliases(chord)) {
    const list = bucket[name];
    if (Array.isArray(list) && list.length) {
      return list.map((s, i) => normalizeShapeEntry(s, String(i)));
    }
  }
  return [];
}

function catalogShapeIds(chord) {
  return new Set(catalogShapesFor(chord).map((s) => s.id));
}

function isCatalogShape(chord, id) {
  if (!chord || !id) return false;
  return catalogShapeIds(chord).has(id);
}

function shapeFretKey(s) {
  const pressed = (s.frets || []).filter((f) => f > 0);
  if (pressed.length) return Math.min(...pressed);
  return Number(s.base) || 1;
}

/**
 * Каталог + правки на месте (тот же id) + свои формы.
 * deleted[] скрывает базовые; legacy overrides[catId]=userId — старые копии.
 */
function listFingeringShapes(chord) {
  if (!chord || chord === "—") return [];
  const user = userShapesFor(chord);
  const deleted = new Set(user?.deleted || []);
  const overrides = user?.overrides && typeof user.overrides === "object" ? user.overrides : {};
  const userById = new Map((user?.shapes || []).map((s) => [s.id, s]));
  const catIds = catalogShapeIds(chord);
  const out = [];
  const seen = new Set();

  for (const cat of catalogShapesFor(chord)) {
    if (deleted.has(cat.id)) continue;
    const legacyId = overrides[cat.id];
    if (legacyId && userById.has(legacyId)) {
      out.push({ ...normalizeShapeEntry(userById.get(legacyId), legacyId), locked: false });
      seen.add(legacyId);
      seen.add(cat.id);
      continue;
    }
    if (userById.has(cat.id)) {
      out.push({ ...normalizeShapeEntry(userById.get(cat.id), cat.id), locked: false });
      seen.add(cat.id);
      continue;
    }
    out.push({ ...normalizeShapeEntry(cat, cat.id), locked: true });
    seen.add(cat.id);
  }

  for (const s of user?.shapes || []) {
    if (seen.has(s.id) || deleted.has(s.id)) continue;
    if (catIds.has(s.id)) continue;
    out.push({ ...normalizeShapeEntry(s, s.id), locked: false });
  }

  if (fingeringDraft && fingeringDraft.chord === chord && !seen.has(fingeringDraft.shape.id)) {
    out.push({ ...normalizeShapeEntry(fingeringDraft.shape, fingeringDraft.shape.id), locked: false });
  }

  return out.sort((a, b) => shapeFretKey(a) - shapeFretKey(b));
}

function activeShapeId(chord) {
  if (!chord) return null;
  if (fingeringDraft && fingeringDraft.chord === chord) return fingeringDraft.shape.id;
  const shapes = listFingeringShapes(chord);
  const ids = new Set(shapes.map((s) => s.id));
  const user = userShapesFor(chord);
  if (user?.activeId && ids.has(user.activeId)) return user.activeId;
  const key = `${fingeringBucketId()}:${chord}`;
  const pref = state.fingeringActiveId?.[key];
  if (pref && ids.has(pref)) return pref;
  return shapes[0]?.id || null;
}

function setActiveShapeId(chord, id) {
  if (!chord || !id) return;
  const map = fingeringMap();
  const user = userShapesFor(chord);
  if (user?.shapes?.length || user?.deleted?.length || (user?.overrides && Object.keys(user.overrides).length)) {
    map[chord] = {
      activeId: id,
      shapes: user.shapes || [],
      overrides: user.overrides || {},
      deleted: user.deleted || [],
    };
    persist();
  } else {
    if (!state.fingeringActiveId) state.fingeringActiveId = {};
    state.fingeringActiveId[`${fingeringBucketId()}:${chord}`] = id;
    store.save("fingeringActiveId", state.fingeringActiveId);
  }
}

function getFingering(chord) {
  if (!chord || chord === "—") return emptyFingering();
  const shapes = listFingeringShapes(chord);
  if (!shapes.length) return emptyFingering();
  const aid = activeShapeId(chord);
  const hit = shapes.find((s) => s.id === aid) || shapes[0];
  return normalizeFingering(hit);
}

function activeShapeLocked(chord) {
  const shapes = listFingeringShapes(chord);
  const aid = activeShapeId(chord);
  const hit = shapes.find((s) => s.id === aid);
  return !!hit?.locked;
}

/** Сохранить активную форму (в т.ч. базовую — правка на месте, тот же id). */
function setStoredFingering(chord, raw) {
  if (!chord || chord === "—") return false;
  const aid = activeShapeId(chord) || raw?.id || "custom";
  const shapes = listFingeringShapes(chord);
  const next = normalizeShapeEntry({
    ...raw,
    id: aid,
    label: raw?.label || shapes.find((s) => s.id === aid)?.label || t("customShape"),
  }, aid);
  const user = userShapesFor(chord);
  let list = [...(user?.shapes || [])];
  if (list.some((s) => s.id === aid)) {
    list = list.map((s) => (s.id === aid ? next : s));
  } else {
    list = [...list, next];
  }
  const overrides = { ...(user?.overrides || {}) };
  // Правка базы на месте — убрать legacy-копию
  if (isCatalogShape(chord, aid)) delete overrides[aid];
  for (const [catId, userId] of Object.entries(overrides)) {
    if (userId === aid) delete overrides[catId];
  }
  const deleted = (user?.deleted || []).filter((id) => id !== aid);
  fingeringMap()[chord] = { activeId: next.id, shapes: list, overrides, deleted };
  return true;
}

/** Удалить активную форму (база → в deleted; своя → из shapes). */
function removeActiveFingeringShape(chord) {
  if (!chord) return;
  const aid = activeShapeId(chord);
  if (!aid) return;
  const user = userShapesFor(chord);
  const catIds = catalogShapeIds(chord);
  const overrides = { ...(user?.overrides || {}) };
  let list = [...(user?.shapes || [])];
  const deleted = new Set(user?.deleted || []);

  if (catIds.has(aid)) {
    deleted.add(aid);
    list = list.filter((s) => s.id !== aid);
    delete overrides[aid];
  } else {
    list = list.filter((s) => s.id !== aid);
    for (const [catId, userId] of Object.entries(overrides)) {
      if (userId === aid) {
        deleted.add(catId);
        delete overrides[catId];
      }
    }
  }

  const deletedArr = [...deleted];
  const remaining = listFingeringShapes(chord).filter((s) => s.id !== aid);
  // listFingeringShapes ещё со старым map — посчитаем next active вручную
  const nextShapes = catalogShapesFor(chord)
    .filter((s) => !deleted.has(s.id) && !overrides[s.id])
    .map((s) => (list.find((u) => u.id === s.id) ? list.find((u) => u.id === s.id) : s));
  const extras = list.filter((s) => !catIds.has(s.id));
  const visible = [...nextShapes, ...extras];
  const nextId = visible[0]?.id || null;

  if (list.length || deletedArr.length || Object.keys(overrides).length) {
    fingeringMap()[chord] = {
      activeId: nextId,
      shapes: list,
      overrides,
      deleted: deletedArr,
    };
  } else {
    delete fingeringMap()[chord];
  }
  if (state.fingeringActiveId) {
    delete state.fingeringActiveId[`${fingeringBucketId()}:${chord}`];
    store.save("fingeringActiveId", state.fingeringActiveId);
  }
}

/** Кандидаты URL: на Android file:// import.meta.url часто ломает fetch → пустой каталог. */
function fingeringsCatalogUrls() {
  const out = [];
  const push = (href) => {
    if (href && !out.includes(href)) out.push(href);
  };
  try {
    push(new URL("../data/fingerings.json", import.meta.url).href);
  } catch { /* */ }
  try {
    push(new URL("data/fingerings.json", document.baseURI || location.href).href);
  } catch { /* */ }
  push("data/fingerings.json");
  push("./data/fingerings.json");
  if (/android_asset/i.test(String(location.href || ""))) {
    push("file:///android_asset/www/data/fingerings.json");
  }
  return out;
}

function applyFingeringsCatalogData(data) {
  if (!data || typeof data !== "object" || !data.tunings) return false;
  fingeringCatalog = {
    version: data.version || 1,
    tunings: data.tunings || {},
    aliases: data.aliases || {},
  };
  return true;
}

async function loadFingeringsCatalog() {
  let lastErr = null;
  for (const href of fingeringsCatalogUrls()) {
    try {
      const res = await fetch(href, { cache: "no-cache" });
      if (!res.ok) throw new Error(`${res.status} ${href}`);
      const data = await res.json();
      if (!applyFingeringsCatalogData(data)) throw new Error(`bad catalog ${href}`);
      return;
    } catch (err) {
      lastErr = err;
    }
  }
  // Android WebView: AssetManager bypass when file:// fetch fails
  try {
    const bridge = typeof window !== "undefined" ? window.MetroNative : null;
    if (bridge && typeof bridge.readWwwAsset === "function") {
      const raw = bridge.readWwwAsset("data/fingerings.json");
      if (raw) {
        const data = JSON.parse(raw);
        if (applyFingeringsCatalogData(data)) return;
      }
    }
  } catch (err) {
    lastErr = err;
  }
  console.warn("fingerings.json:", lastErr);
  // Фоллбек: минимальный набор, если fetch с file:// не удался
  fingeringCatalog = {
    version: 1,
    aliases: { halfdown: "standard", fulldown: "standard" },
    tunings: {
      standard: {
        Em: [{ id: "open", label: t("openShape"), base: 1, frets: [0, 2, 2, 0, 0, 0] }],
        Am: [{ id: "open", label: t("openShape"), base: 1, frets: [-1, 0, 2, 2, 1, 0] }],
        G: [{ id: "open", label: t("openShape"), base: 1, frets: [3, 2, 0, 0, 0, 3] }],
        C: [{ id: "open", label: t("openShape"), base: 1, frets: [-1, 3, 2, 0, 1, 0] }],
        D: [{ id: "open", label: t("openShape"), base: 1, frets: [-1, -1, 0, 2, 3, 2] }],
        E: [{ id: "open", label: t("openShape"), base: 1, frets: [0, 2, 2, 1, 0, 0] }],
        A: [{ id: "open", label: t("openShape"), base: 1, frets: [-1, 0, 2, 2, 2, 0] }],
        F: [{ id: "1", label: "1", base: 1, frets: [1, 3, 3, 2, 1, 1] }],
      },
    },
  };
}

function nextCustomShapeLabel(chord) {
  const used = new Set(listFingeringShapes(chord).map((s) => String(s.label || "").trim()));
  for (let n = 1; n <= 99; n++) {
    const lab = String(n);
    if (!used.has(lab)) return lab;
  }
  return t("customShape");
}

function addNewFingeringShape(chord) {
  if (!chord || chord === "—") return;
  const id = `u${Date.now().toString(36)}`;
  const label = nextCustomShapeLabel(chord);
  const entry = normalizeShapeEntry({
    id,
    label,
    frets: [-1, -1, -1, -1, -1, -1],
    base: 1,
  }, id);
  fingeringDraft = { chord, shape: entry, prevActiveId: activeShapeId(chord) };
  refreshFingeringDock(chord);
  openFingeringEditor(chord);
  // Фокус на название формы — можно сразу переименовать
  requestAnimationFrame(() => {
    if (els.fingeringShapeLabel) {
      els.fingeringShapeLabel.value = label;
      els.fingeringShapeLabel.focus();
      els.fingeringShapeLabel.select();
    } else {
      els.fingeringChordName?.focus();
      els.fingeringChordName?.select();
    }
  });
}

/**
 * Согласие на правку базовой формы (сохраняем на месте, без копии).
 * @returns {Promise<boolean>}
 */
async function unlockCatalogShapeForEdit(chord) {
  if (!chord || chord === "—") return false;
  if (!activeShapeLocked(chord)) return true;
  return showAppDialog({
    title: t("baseShapeTitle"),
    hint: t("baseShapeHint"),
    actionLabel: t("editAction"),
  });
}

function refreshFingeringShapeRow(chord) {
  const row = document.getElementById("fingering-shape-row");
  if (!row) return;
  if (!chord || chord === "—") {
    row.hidden = true;
    row.innerHTML = "";
    return;
  }
  const shapes = listFingeringShapes(chord);
  const aid = activeShapeId(chord);
  row.hidden = false;
  row.innerHTML = "";
  for (const s of shapes) {
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = `chip${s.id === aid ? " is-on" : ""}`;
    chip.textContent = s.label || s.id;
    chip.title = s.id;
    chip.addEventListener("click", () => {
      if (fingeringDraft && fingeringDraft.shape.id !== s.id) discardFingeringDraft();
      setActiveShapeId(chord, s.id);
      refreshFingeringDock(chord);
      if (els.fingeringEditor && !els.fingeringEditor.hidden && state.flagChord === chord) {
        if (els.fingeringBase) els.fingeringBase.value = String(toEditorFingering(getFingering(chord)).base);
        syncFingeringShapeLabelField(chord);
        redrawFingeringEditor();
      }
    });
    row.appendChild(chip);
  }
  const plus = document.createElement("button");
  plus.type = "button";
  plus.className = "chip is-ghost";
  plus.textContent = "+";
  plus.title = t("newShapeTitle");
  plus.addEventListener("click", () => addNewFingeringShape(chord));
  row.appendChild(plus);
}

function chordEventAt(absStep) {
  let cur = state.chordEvents[0] || { at: 0, chord: "—" };
  for (const e of state.chordEvents) {
    if (e.at <= absStep) cur = e;
    else break;
  }
  return cur;
}

function updateChordFlag(barIdx, absStep) {
  if (barIdx < 0 || absStep < 0) {
    refreshFingeringDock(null);
    return;
  }
  // Во время игры — аккорд под плейхедом; на паузе — выбранный (если есть)
  const playing = !!engine.running;
  const ev = playing
    ? chordEventAt(absStep)
    : (state.selectedChordAt >= 0
      ? state.chordEvents.find((e) => e.at === state.selectedChordAt)
      : chordEventAt(absStep));
  const chord = ev?.chord && ev.chord !== "—" ? ev.chord : null;
  state.flagChord = chord;
  refreshFingeringDock(chord);
}

function syncFingeringChromeVisibility(chord) {
  const has = !!(chord && chord !== "—");
  const expanded = !!document.getElementById("panel-metro")?.classList.contains("is-chords-full");
  const showExpandFing = expanded && !!state.expandFingering;
  if (els.chordFlagDiag) els.chordFlagDiag.hidden = !has;
  if (els.chordFlagEdit) els.chordFlagEdit.hidden = !has || showExpandFing;
  const row = document.getElementById("fingering-shape-row");
  if (row && !has) {
    row.hidden = true;
    row.innerHTML = "";
  }
}

function syncProGlowFromAbs(_absStep) {
  // Realtime play: без glow/FX — только рендер MP4. На play глушим петлю, если была.
  if (engine.running) {
    if (state.proGlowStrings) {
      state.proGlowStrings = null;
      if (els.chordFlagDiag) {
        stopChordGlowLoop(els.chordFlagDiag);
        if (state.flagChord) {
          drawChordDiagram(
            els.chordFlagDiag,
            getFingering(state.flagChord),
            chordDiagOpts({ glowStrings: null }),
          );
        }
      }
    }
  }
}

function refreshFingeringDock(chord) {
  const has = !!(chord && chord !== "—");
  if (els.chordFlagName) {
    // Схема всегда имя формы под капо; та же орфография, что у сетки/displayChord.
    els.chordFlagName.textContent = has
      ? applyGermanDisplay(
          spellChordForKey(chord, shapeKeyNameForSpell(), shapePreferFlatMode()),
        )
      : t("fingering");
  }
  const sounds = document.getElementById("chord-flag-sounds");
  if (sounds) {
    sounds.hidden = true;
    sounds.textContent = "";
  }
  if (els.chordFlagDiag) {
    const ctx = els.chordFlagDiag.getContext("2d");
    if (!has) {
      stopChordGlowLoop(els.chordFlagDiag);
      if (ctx) ctx.clearRect(0, 0, els.chordFlagDiag.width, els.chordFlagDiag.height);
    } else {
      const fingering = getFingering(chord);
      const glow = state.proGlowStrings || null;
      drawChordDiagram(els.chordFlagDiag, fingering, chordDiagOpts({ glowStrings: glow }));
      if (glow && glow.length) {
        startChordGlowLoop(els.chordFlagDiag, () => {
          if (!state.proGlowStrings?.length || !state.flagChord) return null;
          return {
            fingering: getFingering(state.flagChord),
            glowStrings: state.proGlowStrings,
            opts: chordDiagOpts(),
          };
        });
      } else {
        stopChordGlowLoop(els.chordFlagDiag);
      }
    }
  }
  syncFingeringChromeVisibility(has ? chord : null);
  refreshFingeringShapeRow(has ? chord : null);
  refreshMetroFormChips(has ? chord : null);
  syncFingeringDockUi();
}

const FORM_QUICK = ["", "m", "7", "maj7", "m7", "sus4", "dim", "5"];
const FORM_GROUPS = [
  ["Мажор", ["", "6", "add9", "add11", "add#11", "maj7", "maj9", "maj7#11", "maj9#11"]],
  ["Минор", ["m", "m6", "m7", "m9", "m11", "m13", "m(add9)", "m(add11)", "m(maj7)", "m(maj9)"]],
  ["Доминанта", ["7", "9", "11", "13", "7b9", "7#9", "7#11", "7b13", "9#11", "13b9"]],
  ["Sus / 5", ["5", "sus2", "sus4"]],
  ["Dim / Aug", ["dim", "dim7", "m7b5", "m9b5", "aug"]],
];
const FORM_PAIR = {
  "": "m",
  m: "",
  "6": "m6",
  m6: "6",
  "7": "m7",
  m7: "7",
  "9": "m9",
  m9: "9",
  "11": "m11",
  m11: "11",
  "13": "m13",
  m13: "13",
  add9: "m(add9)",
  "m(add9)": "add9",
  add11: "m(add11)",
  "m(add11)": "add11",
  maj7: "m(maj7)",
  "m(maj7)": "maj7",
  maj9: "m(maj9)",
  "m(maj9)": "maj9",
};

function canonFormSuffix(suffix) {
  return suffix === "(#11)" ? "add#11" : suffix;
}

function formSuffixOf(chord) {
  const root = rootOf(chord);
  return canonFormSuffix(String(chord || "").slice(root.length));
}

function formSuffixIsMinor(suffix) {
  return suffix === "m" || (suffix.startsWith("m") && !suffix.startsWith("maj"));
}

function laneChord(chord, towardMinor) {
  const root = rootOf(chord);
  const suffix = formSuffixOf(chord);
  const pair = FORM_PAIR[suffix];
  if (pair != null) {
    const minorSide = formSuffixIsMinor(suffix) ? suffix : pair;
    const majorSide = formSuffixIsMinor(suffix) ? pair : suffix;
    return compose(root, towardMinor ? minorSide : majorSide);
  }
  return compose(root, towardMinor ? "m" : "");
}

function paintFormChips(row, chord, apply) {
  const root = rootOf(chord);
  const currentSuffix = formSuffixOf(normalizeChordText(chord) || chord);
  const expanded = row.dataset.expanded === "1";
  const prevBoard = row.querySelector(".form-chip-board");
  const keptScroll = prevBoard
    ? { top: prevBoard.scrollTop, left: prevBoard.scrollLeft }
    : null;
  row.innerHTML = "";
  row.classList.toggle("is-expanded", expanded);

  const chip = (parent, suffix, next, { lane = false } = {}) => {
    const button = document.createElement("button");
    button.type = "button";
    const on = !lane && suffix === currentSuffix;
    const missing = !listFingeringShapes(next).length;
    button.className = `chip${on ? " is-on" : ""}${missing ? " is-unavailable" : ""}`;
    button.textContent = suffixLabel(suffix);
    button.title = next;
    if (missing) button.disabled = true;
    else {
      button.addEventListener("click", () => {
        if (lane) apply(laneChord(chord, suffix === "m"));
        else apply(next);
      });
    }
    parent.appendChild(button);
  };

  const more = document.createElement("button");
  more.type = "button";
  more.className = "chip form-chip-more";
  more.textContent = expanded ? `${t("degrees")} ▴` : `${t("degrees")} ▾`;
  more.addEventListener("click", () => {
    row.dataset.expanded = expanded ? "" : "1";
    paintFormChips(row, chord, apply);
  });

  if (!expanded) {
    const quick = document.createElement("div");
    quick.className = "form-chip-quick";
    const head = document.createElement("div");
    head.className = "form-chip-scroll";
    for (const suffix of FORM_QUICK) {
      chip(head, suffix, compose(root, suffix), { lane: suffix === "" || suffix === "m" });
    }
    if (currentSuffix && !FORM_QUICK.includes(currentSuffix)) {
      chip(head, currentSuffix, compose(root, currentSuffix));
    }
    quick.appendChild(head);
    quick.appendChild(more);
    row.appendChild(quick);
    return;
  }

  const sheet = document.createElement("div");
  sheet.className = "form-chip-sheet";
  const board = document.createElement("div");
  board.className = "form-chip-board";
  const groups = document.createElement("div");
  groups.className = "form-chip-groups";
  for (const [, suffixes] of FORM_GROUPS) {
    const line = document.createElement("div");
    line.className = "form-chip-scroll";
    for (const suffix of suffixes) chip(line, suffix, compose(root, suffix));
    groups.appendChild(line);
  }
  board.appendChild(groups);
  sheet.appendChild(board);
  sheet.appendChild(more);
  row.appendChild(sheet);
  if (keptScroll) {
    board.scrollTop = keptScroll.top;
    board.scrollLeft = keptScroll.left;
  }
}

/** Формы: вкладки maj / m держат лад, надстройки его не сбрасывают. */
function refreshMetroFormChips(chord) {
  const row = els.metroFormRow;
  if (!row) return;
  if (!state.addChordFormMode || !chord || chord === "—") {
    row.hidden = true;
    row.innerHTML = "";
    return;
  }
  row.hidden = false;
  paintFormChips(row, chord, (next) => applyMetroForm(next));
}

function formEditAt() {
  if (state.pendingInsertAt >= 0) return state.pendingInsertAt;
  if (state.selectedChordAt >= 0) return state.selectedChordAt;
  if (state.manualEditIndex >= 0) {
    const ev = state.chordEvents[state.manualEditIndex];
    if (ev) return ev.at;
  }
  return -1;
}

function beginFormDraft() {
  const at = formEditAt();
  if (at < 0) return -1;
  if (state.formDraftAt !== at) {
    const ev = state.chordEvents.find((e) => e.at === at);
    state.formDraftAt = at;
    state.formDraftOriginal = ev?.chord ?? "—";
  }
  return at;
}

function discardFormDraft() {
  if (state.formDraftAt < 0 || state.formDraftOriginal == null) {
    state.formDraftAt = -1;
    state.formDraftOriginal = null;
    return;
  }
  const at = state.formDraftAt;
  const orig = state.formDraftOriginal;
  state.formDraftAt = -1;
  state.formDraftOriginal = null;
  const rest = state.chordEvents.filter((e) => e.at !== at);
  rest.push({ at, chord: orig });
  state.chordEvents = normalizeChordEvents(rest, loopSteps());
  syncGridChordsFromEvents();
  const shown = orig && orig !== "—" ? orig : null;
  state.flagChord = shown;
  if (els.manualChordInput) {
    els.manualChordInput.value = shown ? displayChord(shown) : "";
  }
  refreshFingeringDock(shown);
  syncTimeline();
  refreshGridEditor();
  refreshMetroHeader();
}

function commitFormDraft() {
  state.formDraftAt = -1;
  state.formDraftOriginal = null;
}

function applyMetroForm(chord) {
  const text = normalizeChordText(chord);
  if (!text) return;
  if (els.manualChordInput) els.manualChordInput.value = text;
  refreshMetroFormChips(text);

  const at = beginFormDraft();
  const stored = toStoredChord(text);
  if (at >= 0) {
    const rest = state.chordEvents.filter((e) => e.at !== at);
    rest.push({ at, chord: stored });
    state.chordEvents = normalizeChordEvents(rest, loopSteps());
    syncGridChordsFromEvents();
    state.selectedChordAt = at;
    state.pendingInsertAt = at;
    state.flagChord = stored;
    strum.setSelected(at);
    updateChordFlagForEvent({ at, chord: stored });
    syncTimeline();
    refreshGridEditor();
    refreshMetroHeader();
  } else {
    state.flagChord = stored;
  }
  refreshFingeringDock(stored);
  setFingeringDockOpen(true);
}

function setAddChordFormMode(on) {
  state.addChordFormMode = !!on;
  const body = els.addChordBody;
  if (body) body.classList.toggle("is-form-mode", state.addChordFormMode);
  if (els.manualChordForm) {
    els.manualChordForm.classList.toggle("is-on", state.addChordFormMode);
    els.manualChordForm.classList.toggle("is-ghost", !state.addChordFormMode);
  }
  if (els.metroRankedRow) {
    els.metroRankedRow.hidden = state.addChordFormMode || !state.addChordPanelOpen;
  }
  const seed = normalizeChordText(els.manualChordInput?.value)
    || state.flagChord
    || "";
  if (state.addChordFormMode) {
    if (seed && seed !== "—" && els.manualChordInput && !normalizeChordText(els.manualChordInput.value)) {
      els.manualChordInput.value = seed;
    }
    const shown = normalizeChordText(els.manualChordInput?.value) || seed;
    refreshMetroFormChips(shown);
  } else {
    refreshMetroFormChips("");
    if (state.addChordPanelOpen) refreshMetroRanked();
  }
}

function syncExpandKeyboardUi() {
  if (els.expandKeyboardToggle) els.expandKeyboardToggle.checked = !!state.expandKeyboard;
  const metro = document.getElementById("panel-metro");
  const expanded = !!metro?.classList.contains("is-chords-full");
  // Галочка включает левую аппликатуру в полноэкранном режиме (не клавиатуру аккордов)
  if (expanded) {
    state.expandFingering = !!state.expandKeyboard;
  }
}

/** ♬ с третьей вязкой — 32-е (в Unicode нет готового символа). */
const SUBDIV_32_ICON =
  '<svg class="subdiv-32-icon" viewBox="0 0 24 24" width="1.15em" height="1.15em" aria-hidden="true" focusable="false">' +
  '<ellipse cx="6.2" cy="18.2" rx="3.4" ry="2.5" fill="currentColor"/>' +
  '<ellipse cx="17.2" cy="18.2" rx="3.4" ry="2.5" fill="currentColor"/>' +
  '<path fill="currentColor" d="' +
  "M9 17.5V3.2h1.45v14.3H9zm11 0V3.2h1.45v14.3H20z" +
  "M9 3.2h12.45v1.55H9V3.2zm0 3.05h12.45v1.55H9V6.25zm0 3.05h12.45v1.55H9V9.3z" +
  '"/></svg>';

function syncSubdivCycleUi() {
  const btn = els.subdivCycle || document.getElementById("subdiv-cycle");
  if (!btn) return;
  const map = { 1: "♩", 2: "♪", 4: "♬" };
  const s = normalizeSubdiv(state.subdiv);
  if (s === 8) {
    btn.innerHTML = SUBDIV_32_ICON;
  } else {
    btn.textContent = map[s] || "♪";
  }
  btn.title = s === 1
    ? t("subdivQ")
    : s === 2
      ? t("subdivE")
      : s === 4
        ? t("subdivS")
        : t("subdivT");
}

function cycleSubdiv() {
  const order = [1, 2, 4, 8];
  const i = order.indexOf(normalizeSubdiv(state.subdiv));
  const next = order[(i < 0 ? 1 : i + 1) % order.length];
  void requestMeter(state.beats, next);
}

function syncTuningDisplayUi() {
  document.querySelectorAll("[data-tuning-disp]").forEach((btn) => {
    const on = btn.dataset.tuningDisp === state.tuningDisplay;
    btn.classList.toggle("is-on", on);
    btn.classList.toggle("is-ghost", !on);
  });
}

function syncFingeringDockUi() {
  const open = !!state.fingeringDockOpen;
  if (els.fingeringDockBody) els.fingeringDockBody.hidden = !open;
  if (els.fingeringDockChevron) els.fingeringDockChevron.textContent = open ? "▾" : "▴";
  if (els.fingeringDock) els.fingeringDock.classList.toggle("is-open", open);
}

function syncSetupUi() {
  if (!els.setupToggle) return;
  const open = !!state.metroSetupOpen;
  if (els.metroSetupBody) els.metroSetupBody.hidden = !open;
  if (els.setupChevron) els.setupChevron.textContent = open ? "▾" : "▸";
  els.setupToggle.setAttribute("aria-expanded", open ? "true" : "false");
  if (els.metroSetup) els.metroSetup.classList.toggle("is-open", open);
}

function syncAddChordPanelUi() {
  if (!els.addChordToggle) return;
  const open = !!state.addChordPanelOpen;
  if (!open) state.addChordFormMode = false;
  if (els.addChordBody) {
    els.addChordBody.hidden = !open;
    els.addChordBody.classList.toggle("is-form-mode", open && state.addChordFormMode);
  }
  if (els.addChordChevron) els.addChordChevron.textContent = open ? "▾" : "▸";
  els.addChordToggle.setAttribute("aria-expanded", open ? "true" : "false");
  if (els.addChordDock) els.addChordDock.classList.toggle("is-open", open);
  if (els.manualChordForm) {
    els.manualChordForm.classList.toggle("is-on", open && state.addChordFormMode);
    els.manualChordForm.classList.toggle("is-ghost", !(open && state.addChordFormMode));
  }
  if (!open) {
    if (els.metroFormRow) {
      els.metroFormRow.hidden = true;
      els.metroFormRow.innerHTML = "";
    }
  } else if (state.addChordFormMode) {
    setAddChordFormMode(true);
  }
}

function syncTabOverlayClass() {
  const pop = document.querySelector(".tab-popovers");
  if (!pop) return;
  const openPanel = [...document.querySelectorAll("[data-tab-panel]")].find((p) => !p.hidden);
  const open = !!openPanel;
  const tab = openPanel?.dataset.tabPanel || "";
  pop.classList.toggle("is-open", open);
  pop.classList.toggle("is-rhythm", tab === "rhythm");
  pop.classList.toggle("is-compact-card", open && tab !== "rhythm");
  const metro = document.getElementById("panel-metro");
  if (metro) {
    metro.classList.toggle("has-tab-overlay", open);
    metro.classList.toggle("has-rhythm-tab", tab === "rhythm");
  }
}

function collapseMetroTab() {
  if (state.tabPanelCollapsed) return;
  if (rhythmTap?.active) stopTapRhythm(true);
  state.tabPanelCollapsed = true;
  document.querySelectorAll("[data-tab-panel]").forEach((panel) => {
    panel.hidden = true;
  });
  document.querySelectorAll("[data-tab]").forEach((btn) => {
    btn.classList.remove("is-on");
    btn.setAttribute("aria-selected", "false");
  });
  syncTabOverlayClass();
  syncMetronomeSilence();
  popUiLayer(`tab:${state.metroTab}`, true);
  persist();
}

function setMetroTab(tab, opts = {}) {
  let next = ["songs", "setup", "rhythm", "tempo", "settings"].includes(tab) ? tab : "songs";
  // Повторное нажатие — свернуть и снять выделение вкладки
  if (!opts.force && state.metroTab === next && !state.tabPanelCollapsed) {
    collapseMetroTab();
    return;
  }
  if (rhythmTap?.active && next !== "rhythm") stopTapRhythm(true);
  state.metroTab = next;
  state.tabPanelCollapsed = false;
  document.querySelectorAll("[data-tab]").forEach((btn) => {
    const on = btn.dataset.tab === next;
    btn.classList.toggle("is-on", on);
    btn.setAttribute("aria-selected", on ? "true" : "false");
  });
  document.querySelectorAll("[data-tab-panel]").forEach((panel) => {
    panel.hidden = panel.dataset.tabPanel !== next;
  });
  syncTabOverlayClass();
  if (!opts.silent) {
    // Одна запись вкладки в стеке — иначе Back закрывает «старые» tab: по кругу
    for (let i = uiStack.length - 1; i >= 0; i--) {
      if (String(uiStack[i]).startsWith("tab:")) uiStack.splice(i, 1);
    }
    pushUiLayer(`tab:${next}`);
  }
  if (next === "songs") refreshSongsPanel();
  if (next === "tempo" && state.tempoDetailOpen) requestAnimationFrame(() => drawTempoMap());
  fitTabPopover();
  syncMetronomeSilence();
  persist();
}

function fitTabPopover() {
  // Темп/Key с кругом квинт — нужна высота побольше, иначе на телефоне скролл
  const tempo = state.metroTab === "tempo" && !state.tabPanelCollapsed;
  const keyOpen = tempo && !!state.keyPickerOpen;
  const detail = tempo && !!state.tempoDetailOpen;
  let ratio = 0.2;
  let minH = 128;
  if (tempo) {
    ratio = 0.62;
    minH = 260;
  }
  if (keyOpen) {
    ratio = 0.72;
    minH = 320;
  }
  if (detail) {
    ratio = Math.max(ratio, 0.78);
    minH = Math.max(minH, 420);
  }
  const maxH = tempo ? Math.round(window.innerHeight * 0.88) : 150;
  const h = Math.max(minH, Math.min(maxH, Math.round(window.innerHeight * ratio)));
  document.documentElement.style.setProperty("--tab-pop-h", `${h}px`);
}

function syncMetronomeSilence() {
  engine.menuSilent = !!(state.tapWithMusic && rhythmTap?.active);
}

function syncChordDelete() {
  const btn = document.getElementById("chord-delete");
  if (!btn) return;
  btn.hidden = false;
}

/** Пользователь сам свернул «Добавить аккорд» — не раскрывать по тапу на аккорд. */
let addChordUserCollapsed = false;

function setAddChordPanelOpen(on, { fromUser = false } = {}) {
  if (!on) discardFormDraft();
  if (fromUser) addChordUserCollapsed = !on;
  state.addChordPanelOpen = !!on;
  syncAddChordPanelUi();
  if (on) {
    pushUiLayer("add-chord");
    if (!state.addChordFormMode) refreshMetroRanked();
  } else popUiLayer("add-chord", true);
  persist();
}

function openAddChordUnlessUserCollapsed() {
  if (addChordUserCollapsed) return;
  setAddChordPanelOpen(true);
}

/** Стек открытых панелей/оверлеев — закрываются кнопкой/жестом «назад». */
const uiStack = [];

function pushUiLayer(id) {
  if (!id) return;
  if (uiStack[uiStack.length - 1] === id) return;
  uiStack.push(id);
  try {
    history.pushState({ metroUi: id, n: uiStack.length }, "");
  } catch { /* ignore */ }
}

function popUiLayer(id, silent) {
  if (id) {
    const i = uiStack.lastIndexOf(id);
    if (i >= 0) uiStack.splice(i, 1);
  } else {
    uiStack.pop();
  }
  if (!silent) { /* history already moved */ }
}

function closeTopUiLayer() {
  if (typeof closeDrumHint === "function") {
    closeDrumHint();
    return true;
  }
  if (closeSongSlotPicker(null)) return true;
  // Полноэкран: один свайп/назад — сразу свернуть (не через аппликатуру)
  if (document.getElementById("panel-metro")?.classList.contains("is-chords-full")) {
    for (let i = uiStack.length - 1; i >= 0; i--) {
      if (uiStack[i] === "strum-expand" || uiStack[i] === "fingering-dock") {
        uiStack.splice(i, 1);
      }
    }
    setStrumExpanded(false);
    persist();
    return true;
  }
  // Вкладка открыта, но стек пуст/рассинхрон — всё равно свернуть
  if (!state.tabPanelCollapsed && (!uiStack.length || !String(uiStack[uiStack.length - 1]).startsWith("tab:"))) {
    const openTab = [...document.querySelectorAll("[data-tab].is-on")].some(Boolean)
      || [...document.querySelectorAll("[data-tab-panel]")].some((p) => !p.hidden);
    if (openTab) {
      collapseMetroTab();
      return true;
    }
  }
  const id = uiStack.pop();
  if (!id) return false;
  if (id === "add-chord") {
    discardFormDraft();
    addChordUserCollapsed = true;
    state.addChordPanelOpen = false;
    syncAddChordPanelUi();
  } else if (id === "fingering-editor") {
    fingeringEditorGuardUntil = 0;
    closeFingeringEditor();
  } else if (id === "fingering-dock") {
    setFingeringDockOpen(false);
  } else if (id === "chords-overlay") {
    closeChordsOverlay();
  } else if (id === "help") {
    const help = document.getElementById("help-overlay");
    if (help) help.hidden = true;
  } else if (id === "select-hint") {
    const hint = document.getElementById("select-hint");
    if (hint) hint.hidden = true;
  } else if (id === "tap-overlay") {
    const tap = document.getElementById("tap-overlay");
    if (tap) tap.hidden = true;
  } else if (id === "key-picker") {
    setKeyPickerOpen(false);
  } else if (id === "stroke-opt") {
    closeStrokeOptMenu();
  } else if (id === "chord-hold") {
    closeChordHoldMenu();
  } else if (id === "strum-expand") {
    setStrumExpanded(false);
  } else if (String(id).startsWith("tab:")) {
    state.tabPanelCollapsed = true;
    document.querySelectorAll("[data-tab-panel]").forEach((p) => { p.hidden = true; });
    document.querySelectorAll("[data-tab]").forEach((btn) => {
      btn.classList.remove("is-on");
      btn.setAttribute("aria-selected", "false");
    });
    syncTabOverlayClass();
    syncMetronomeSilence();
  }
  persist();
  return true;
}

/**
 * @returns {Promise<boolean>}
 *   true — OK (подтверждение), false — «Отмена» или тап по фону
 */
/**
 * @returns {Promise<true|false|"discard">}
 * true — основная кнопка; "discard" — secondaryLabel; false — отмена / фон.
 */
function showAppDialog({ title, hint, actionLabel, showCancel = true, secondaryLabel = null }) {
  return new Promise((resolve) => {
    const dlg = document.getElementById("app-dialog");
    const titleEl = document.getElementById("app-dialog-title");
    const hintEl = document.getElementById("app-dialog-hint");
    const ok = document.getElementById("app-dialog-ok");
    const cancel = document.getElementById("app-dialog-cancel");
    const secondary = document.getElementById("app-dialog-secondary");
    const secondaryWrap = document.getElementById("app-dialog-secondary-wrap");
    if (!dlg || !ok || !cancel) {
      resolve(false);
      return;
    }
    if (titleEl) titleEl.textContent = title || "";
    if (hintEl) hintEl.textContent = hint || t("dialogConfirmHint");
    ok.textContent = actionLabel || t("dialogConfirm");
    cancel.hidden = !showCancel;
    const hasSecondary = !!(secondaryLabel && secondary && secondaryWrap);
    if (secondaryWrap) secondaryWrap.hidden = !hasSecondary;
    if (hasSecondary) secondary.textContent = secondaryLabel;
    dlg.hidden = false;
    // Не закрывать тем же жестом, которым открыли (pointerup/click «пробивает» фон)
    const gesture = armDialogOnOwnGesture(dlg);
    const done = (val) => {
      gesture.unbind();
      dlg.hidden = true;
      dlg.onclick = null;
      ok.removeEventListener("click", onOk);
      cancel.removeEventListener("click", onCancel);
      secondary?.removeEventListener("click", onSecondary);
      if (secondaryWrap) secondaryWrap.hidden = true;
      resolve(val);
    };
    const onOk = (e) => {
      e.stopPropagation();
      if (!gesture.accept(e)) return;
      done(true);
    };
    const onCancel = (e) => {
      e.stopPropagation();
      if (!gesture.accept(e)) return;
      done(false);
    };
    const onSecondary = (e) => {
      e.stopPropagation();
      if (!gesture.accept(e)) return;
      done("discard");
    };
    ok.addEventListener("click", onOk);
    cancel.addEventListener("click", onCancel);
    if (hasSecondary) secondary.addEventListener("click", onSecondary);
    dlg.onclick = (e) => {
      if (!gesture.accept(e)) return;
      if (e.target === dlg) done(false);
    };
  });
}

async function handleAppBack() {
  if (closeTopUiLayer()) return true;
  if (engine.running || countInAbort) {
    const ok = await showAppDialog({
      title: t("dialogPlayingTitle"),
      hint: t("dialogPlayingHint"),
      actionLabel: t("dialogStopExit"),
    });
    if (!ok) return true;
    stopMetroUi();
  }
  return false;
}

window.__metroHandleBack = () => {
  // sync wrapper: Android ждёт boolean
  if (closeTopUiLayer()) return true;
  if (!engine.running && !countInAbort) return false;
  if (!document.getElementById("app-dialog")?.hidden) return true;
  showAppDialog({
    title: t("dialogPlayingTitle"),
    hint: t("dialogPlayingHint"),
    actionLabel: t("dialogStopExit"),
  }).then((ok) => {
    if (!ok) return;
    stopMetroUi();
    try {
      if (window.MetroNative && typeof window.MetroNative.finish === "function") {
        window.MetroNative.finish();
      }
    } catch { /* ignore */ }
  });
  return true;
};

function setMetroSetupOpen(on) {
  state.metroSetupOpen = !!on;
  syncSetupUi();
  refreshMetroHeader();
  persist();
}

function setFingeringDockOpen(on) {
  state.fingeringDockOpen = !!on;
  syncFingeringDockUi();
  // Док — постоянный UI: не кладём в стек Back (иначе «двойной назад» не выходит)
  popUiLayer("fingering-dock", true);
  persist();
  if (state.fingeringDockOpen && state.flagChord) {
    refreshFingeringDock(state.flagChord);
  }
}

function browserFullscreenElement() {
  return document.fullscreenElement || document.webkitFullscreenElement || null;
}

/**
 * Жест «Старт» / пробел: окно браузера на весь экран.
 * В APK окно и так immersive. requestFullscreen() там без onShowCustomView
 * оставляет WebAudio «running», но AudioTrack мёртвый — щелчков нет,
 * пока следующий жест (Настройки) не поднимет выход заново.
 */
function requestPlayFullscreen() {
  if (IS_MOBILE_APP) return;
  const el = document.documentElement;
  const req = el.requestFullscreen || el.webkitRequestFullscreen || el.msRequestFullscreen;
  if (typeof req !== "function") return;
  try {
    const ret = req.call(el);
    if (ret && typeof ret.then === "function") ret.catch(() => {});
  } catch { /* нет жеста или API */ }
}

function exitPlayFullscreen() {
  if (!browserFullscreenElement()) return;
  const exit = document.exitFullscreen || document.webkitExitFullscreen || document.msExitFullscreen;
  if (typeof exit !== "function") return;
  try {
    const ret = exit.call(document);
    if (ret && typeof ret.then === "function") ret.catch(() => {});
  } catch { /* ignore */ }
}

/** Esc браузера вышел из полноэкрана чуть раньше нашего keydown — диалог «стоп» не показывать. */
let fullscreenLeftAt = 0;

function onBrowserFullscreenChange() {
  // Полноэкран браузера иногда подвешивает AudioContext уже после Старта.
  try {
    if (engine?.ctx?.state === "suspended") engine.ctx.resume().catch(() => {});
  } catch { /* */ }
  if (browserFullscreenElement()) return;
  fullscreenLeftAt = performance.now();
  if (!document.getElementById("panel-metro")?.classList.contains("is-chords-full")) return;
  setStrumExpanded(false);
}

/** @param {boolean} on
 *  @param {{ resumeFollow?: boolean }} [opts] resumeFollow — явный user expand / новый старт */
function setStrumExpanded(on, opts = {}) {
  if (on && opts.resumeFollow) strum.setFollowPlaying(true);
  strum.setExpanded(on);
  document.getElementById("panel-metro")?.classList.toggle("is-chords-full", !!on);
  const songEl = document.getElementById("status-song");
  if (songEl) songEl.hidden = !!on;
  // Класс на .app — кнопки шапки (share/collapse) вне #panel-metro
  document.querySelector(".app")?.classList.toggle("is-chords-full", !!on);
  if (els.strumScroll) els.strumScroll.classList.toggle("is-expanded", !!on);
  if (on) {
    clearRangeDraft();
    state.selectedChordAt = -1;
    strum.setSelected(-1);
    // Не копить fingering-dock в стеке — иначе нужен второй «назад»
    popUiLayer("fingering-dock", true);
    pushUiLayer("strum-expand");
    state.expandFingering = !!state.expandKeyboard;
    // В полноэкране только прячем UI правки; режим FX (вкл/выкл) сохраняем
    try { window.__metroStudio?.syncStudioChrome?.(); } catch { /* */ }
    document.getElementById("studio-fx-string-menu")?.remove();
  } else {
    closeShareMenu();
    popUiLayer("strum-expand", true);
    state.expandFingering = false;
    exitPlayFullscreen();
    document.getElementById("fingering-dock")?.classList.remove("is-expanded-show");
    try {
      // Вернуть fxEditMode если FX ещё включены
      const m = window.__metroStudio?.effects?.getMode?.();
      if (m === "on" || m === "anim") window.__metroStudio?.effects?.setMode?.(m);
      window.__metroStudio?.syncStudioChrome?.();
    } catch { /* */ }
  }
  syncPlayHighlightMode();
  syncExpandChrome();
  requestAnimationFrame(() => {
    strum._resize();
    strum.draw();
  });
  if (els.strumExpandBtn) {
    els.strumExpandBtn.classList.toggle("is-on", !!on);
    els.strumExpandBtn.classList.toggle("is-ghost", !on);
    els.strumExpandBtn.textContent = on ? t("collapseGrid") : t("expandGrid");
  }
}

function ensureExpandFingeringChord() {
  let chord = state.flagChord;
  if (!chord || chord === "—") {
    const ev = state.chordEvents.find((e) => e.chord && e.chord !== "—");
    if (ev) {
      chord = ev.chord;
      state.flagChord = chord;
    }
  }
  return chord && chord !== "—" ? chord : null;
}

function syncPlayHighlightMode() {
  const expanded = !!document.getElementById("panel-metro")?.classList.contains("is-chords-full");
  // В полноэкране можно отключить подсветку текущего аккорда
  strum.highlightPlaying = !expanded || !!state.highlightPlayExpand;
  strum.showAllChordFills = !!state.showAllChordFills;
  strum.draw();
}

function closeEscapeOverlay() {
  const help = document.getElementById("help-overlay");
  if (help && !help.hidden) {
    closeHelp();
    return true;
  }
  const keyPicker = document.getElementById("key-picker");
  if (keyPicker && !keyPicker.hidden) {
    setKeyPickerOpen(false);
    return true;
  }
  const meterPicker = document.getElementById("meter-picker");
  if (meterPicker && !meterPicker.hidden) {
    setMeterPickerOpen(false);
    return true;
  }
  const menu = document.getElementById("share-menu");
  if (menu && !menu.hidden) {
    closeShareMenu();
    return true;
  }
  return false;
}

function closeShareMenu() {
  const menu = document.getElementById("share-menu");
  if (menu) menu.hidden = true;
  document.getElementById("share-btn")?.setAttribute("aria-expanded", "false");
}

function placeShareMenu(menu) {
  const btn = document.getElementById("share-btn");
  if (!btn) return;
  const r = btn.getBoundingClientRect();
  menu.style.position = "fixed";
  menu.style.top = `${Math.round(r.bottom + 4)}px`;
  menu.style.right = `${Math.max(8, Math.round(window.innerWidth - r.right))}px`;
  menu.style.left = "auto";
  menu.style.zIndex = "220";
}

function openShareMenu() {
  const menu = document.getElementById("share-menu");
  if (!menu) return;
  if (!document.getElementById("panel-metro")?.classList.contains("is-chords-full")) return;
  menu.querySelectorAll("[data-share='video'], [data-share='audio']").forEach((el) => {
    el.hidden = false;
  });
  if (menu.parentElement !== document.body) document.body.appendChild(menu);
  placeShareMenu(menu);
  menu.hidden = false;
  document.getElementById("share-btn")?.setAttribute("aria-expanded", "true");
}

function toggleShareMenu() {
  const menu = document.getElementById("share-menu");
  if (!menu || menu.hidden) openShareMenu();
  else closeShareMenu();
}

async function runShareBeatStrike() {
  const events = (state.chordEvents || []).map((e) => ({
    at: e.at | 0,
    chord: formatChordLabel(e.chord),
  }));
  const romans = {};
  for (const e of state.chordEvents || []) {
    const shown = formatChordLabel(e.chord);
    if (shown && shown !== "—" && !romans[shown]) {
      romans[shown] = romanForShownChord(e.chord);
    }
  }
  await shareBeatStrike({
    songTitle: state.songTitle || untitledTitle(),
    barCount: Math.max(1, state.barCount | 0),
    pattern: state.pattern,
    barPatterns: playbackBarPatterns(),
    beats: state.beats,
    subdiv: state.subdiv,
    events,
    romans,
    showRomans: !!state.showRomans,
    capoFallback: state.capo | 0,
    getFingering: (chordName) => {
      const hit = (state.chordEvents || []).find((e) => displayChord(e.chord) === chordName);
      const stored = hit?.chord || chordName;
      return getFingering(stored);
    },
  });
}

function syncExpandChrome() {
  const metro = document.getElementById("panel-metro");
  const expanded = !!metro?.classList.contains("is-chords-full");
  const collapseBtn = document.getElementById("expand-collapse-btn");
  const wholesBtn = document.getElementById("strip-wholes-btn");
  const selectedBtn = document.getElementById("strip-selected-btn");
  const countInBtn = document.getElementById("strip-countin-btn");
  const fingBtn = document.getElementById("strip-fingering-btn");
  const shareBtn = document.getElementById("share-btn");
  const helpBtn = document.getElementById("help-btn");
  if (collapseBtn) collapseBtn.hidden = !expanded;
  const drums = selectedSoundPreset() === "drums";
  const drumsBtn = document.getElementById("strip-drums-btn");
  if (wholesBtn) wholesBtn.hidden = !expanded || drums;
  if (selectedBtn) selectedBtn.hidden = !expanded || drums;
  if (drumsBtn) {
    drumsBtn.hidden = !expanded || !drums;
    drumsBtn.classList.toggle("is-on", !!state.drumsSound);
    drumsBtn.setAttribute("aria-pressed", state.drumsSound ? "true" : "false");
  }
  if (countInBtn) {
    countInBtn.hidden = false;
    countInBtn.classList.toggle("is-on", !!state.countIn);
    countInBtn.title = state.countIn ? t("countInOn") : t("countInOff");
    countInBtn.setAttribute("aria-pressed", state.countIn ? "true" : "false");
  }
  if (fingBtn) {
    fingBtn.hidden = !expanded;
    fingBtn.classList.toggle("is-on", !!state.expandFingering);
  }
  if (shareBtn) shareBtn.hidden = !expanded;
  if (helpBtn) helpBtn.hidden = !!expanded;
  metro?.classList.remove("show-expand-keyboard");
  const dock = document.getElementById("fingering-dock");
  if (dock) {
    const show = expanded && !!state.expandFingering;
    dock.classList.toggle("is-expanded-show", show);
    if (show) {
      state.fingeringDockOpen = true;
      if (els.fingeringDockBody) els.fingeringDockBody.hidden = false;
      if (els.fingeringDockChevron) els.fingeringDockChevron.textContent = "▾";
      dock.classList.add("is-open");
      const chord = ensureExpandFingeringChord();
      refreshFingeringDock(chord);
    } else {
      syncFingeringChromeVisibility(state.flagChord);
    }
  }
  syncPlayHighlightMode();
}

const FINGERING_EDIT_OPTS = { capoFallback: 0, marksExtra: 14, editorMarks: true, openHitMin: 40, labelGutter: 28, baseFont: 13 };

/**
 * Song/part: 5 rows if any active form in chordEvents has span ≥ 5, else 4.
 * Single-chord preview (no song chords): rows from that form alone.
 */
function currentDiagramRows() {
  const list = [];
  for (const e of state.chordEvents || []) {
    if (!e?.chord || e.chord === "—") continue;
    list.push(getFingering(e.chord));
  }
  if (list.length) return songFretRows(list);
  if (state.flagChord && state.flagChord !== "—") {
    return rowsForFingering(getFingering(state.flagChord));
  }
  return 4;
}

function chordDiagOpts(extra = {}) {
  return {
    capoFallback: state.capo | 0,
    rows: currentDiagramRows(),
    ...extra,
  };
}

function fingeringEditOpts() {
  return { ...FINGERING_EDIT_OPTS, rows: currentDiagramRows() };
}

/** Капо на схеме и в звуке (fingeringWithCapo). В запись формы не запекается. */
function editorCapoOffset() {
  return Math.max(0, state.capo | 0);
}

/** Форма как в каталоге: лады от порожка. Капо прибавляется только при показе и звуке. */
function toEditorFingering(raw) {
  return {
    base: Math.max(1, Math.min(24, Number(raw?.base) || 1)),
    frets: Array.isArray(raw?.frets) ? [...raw.frets] : [-1, -1, -1, -1, -1, -1],
    capo: 0,
    showCapo: false,
  };
}

/** То, что в редакторе, так и хранится — без прибавления капо. */
function fromEditorFingering(disp) {
  const baseIn = Math.max(1, Math.min(24, Number(disp?.base) || 1));
  const fretsIn = Array.isArray(disp?.frets) ? [...disp.frets] : [-1, -1, -1, -1, -1, -1];
  return {
    base: baseIn,
    frets: fretsIn.map((v) => {
      if (v < 0) return -1;
      if (v === 0) return 0;
      return Math.min(24, v | 0);
    }),
    capo: 0,
    showCapo: false,
  };
}

function syncFingeringCapoHint() {
  const hint = document.getElementById("fingering-capo-hint");
  if (!hint) return;
  const n = editorCapoOffset();
  if (n > 0) {
    hint.hidden = false;
    hint.textContent = t("capoShapeHint", { n });
  } else {
    hint.hidden = true;
    hint.textContent = "";
  }
}

function auditionEditorChord() {
  const name = state.flagChord;
  if (!name || name === "—") return;
  const tuning = tuningById(state.tuningId);
  const strings = stringsFromFingering({
    tuningNotes: tuning?.notes,
    fingering: getFingering(name),
    capo: state.capo,
  });
  void engine.auditionGuitar(strings);
}

function redrawFingeringEditor() {
  const name = state.flagChord;
  if (!name || name === "—" || !els.fingeringEditDiag) return;
  const f = toEditorFingering(getFingering(name));
  // В редакторе — относительно капо; больше место над порожком под ○/×
  drawChordDiagram(els.fingeringEditDiag, f, fingeringEditOpts());
  syncFingeringCapoHint();
}

function syncFingeringShapeLabelField(chord) {
  if (!els.fingeringShapeLabel) return;
  if (!chord || chord === "—") {
    els.fingeringShapeLabel.value = "";
    return;
  }
  const aid = activeShapeId(chord);
  const shapes = listFingeringShapes(chord);
  const hit = shapes.find((s) => s.id === aid) || shapes[0];
  els.fingeringShapeLabel.value = hit?.label || aid || "";
}

function commitFingeringShapeLabel() {
  const name = state.flagChord;
  if (!name || name === "—" || !els.fingeringShapeLabel) return;
  const label = String(els.fingeringShapeLabel.value || "").trim() || t("customShape");
  if (fingeringDraft && fingeringDraft.chord === name) {
    fingeringDraft.shape = normalizeShapeEntry({ ...fingeringDraft.shape, label }, fingeringDraft.shape.id);
    els.fingeringShapeLabel.value = label;
    refreshFingeringShapeRow(name);
    return;
  }
  const f = getFingering(name);
  const aid = activeShapeId(name) || "custom";
  setStoredFingering(name, { ...f, id: aid, label });
  els.fingeringShapeLabel.value = label;
  persist();
  refreshFingeringShapeRow(name);
}

let fingeringEditorGuardUntil = 0;

async function openFingeringEditor(chord) {
  const name = chord || state.flagChord;
  if (!name || name === "—" || !els.fingeringEditor) return;
  if (document.getElementById("panel-metro")?.classList.contains("is-chords-full")) return;
  if (activeShapeLocked(name)) {
    const unlocked = await unlockCatalogShapeForEdit(name);
    if (!unlocked) return;
  }
  state.flagChord = name;
  const disp = toEditorFingering(getFingering(name));
  els.fingeringEditor.hidden = false;
  document.getElementById("panel-metro")?.classList.add("is-fingering-edit");
  // Короткий guard: тот же pointerup/click после удержания не должен сразу закрыть
  fingeringEditorGuardUntil = performance.now() + 350;
  if (els.fingeringTitle) els.fingeringTitle.textContent = `${t("fingering")} · ${displayChord(name)}`;
  if (els.fingeringChordName) els.fingeringChordName.value = displayChord(name);
  if (els.fingeringBase) els.fingeringBase.value = String(disp.base);
  syncFingeringShapeLabelField(name);
  syncFingeringCapoHint();
  setFingeringDockOpen(true);
  pushUiLayer("fingering-editor");
  requestAnimationFrame(() => {
    redrawFingeringEditor();
    // Без smooth — иначе контент уезжает под палец и pointerup попадает в «Закрыть»
    els.fingeringEditor?.scrollIntoView({ block: "nearest", behavior: "instant" });
  });
}

/** Применить имя из поля редактора и поставить аккорд в сетку. */
function placeChordFromFingeringEditor() {
  const raw = els.fingeringChordName?.value ?? state.flagChord;
  const text = normalizeChordText(raw);
  if (!text) {
    els.fingeringChordName?.focus();
    return;
  }
  const stored = toStoredChord(text);
  // Сохранить текущую схему под новым именем, если сменили
  if (state.flagChord && state.flagChord !== "—" && state.flagChord !== stored) {
    const f = getFingering(state.flagChord);
    const aid = activeShapeId(state.flagChord) || "custom";
    const lab = String(els.fingeringShapeLabel?.value || "").trim()
      || listFingeringShapes(state.flagChord).find((s) => s.id === aid)?.label
      || t("customShape");
    setStoredFingering(stored, { ...f, id: aid, label: lab });
  }
  state.flagChord = stored;
  if (els.fingeringTitle) els.fingeringTitle.textContent = `${t("fingering")} · ${displayChord(stored)}`;
  if (els.fingeringChordName) els.fingeringChordName.value = displayChord(stored);

  let at = state.pendingInsertAt >= 0
    ? state.pendingInsertAt
    : (state.selectedChordAt >= 0 ? state.selectedChordAt : -1);
  if (at == null || at < 0) {
    addBarWithChord(stored);
    at = (state.barCount - 1) * stepsPerBar();
  } else {
    const rest = state.chordEvents.filter((e) => e.at !== at);
    rest.push({ at, chord: stored });
    state.chordEvents = normalizeChordEvents(rest, loopSteps());
    syncGridChordsFromEvents();
  }
  state.selectedChordAt = at;
  state.pendingInsertAt = at;
  strum.setSelected(at);
  updateChordFlagForEvent({ at, chord: stored });
  syncTimeline();
  refreshGridEditor();
  refreshMetroHeader();
  refreshMetroRanked();
  refreshFingeringDock(stored);
  redrawFingeringEditor();
  if (els.chordsOverlay && !els.chordsOverlay.hidden) renderChordsOverlay();
  persist();
}

function closeFingeringEditor() {
  if (performance.now() < fingeringEditorGuardUntil) return;
  if (fingeringDraft) {
    discardFingeringDraft();
    refreshFingeringDock(state.flagChord);
  }
  if (els.fingeringEditor) els.fingeringEditor.hidden = true;
  document.getElementById("panel-metro")?.classList.remove("is-fingering-edit");
  popUiLayer("fingering-editor", true);
}

async function applyFingeringHit(hit) {
  const name = state.flagChord;
  if (!name || name === "—" || !hit) return;
  if (activeShapeLocked(name)) {
    const unlocked = await unlockCatalogShapeForEdit(name);
    if (!unlocked) return;
  }
  const disp = toEditorFingering(getFingering(name));
  const frets = [...disp.frets];
  const s = hit.string;
  if (hit.kind === "open") {
    frets[s] = frets[s] < 0 ? 0 : -1;
  } else if (hit.kind === "fret") {
    const relFret = disp.base + hit.rel - 1;
    frets[s] = frets[s] === relFret ? -1 : relFret;
  } else return;
  const stored = fromEditorFingering({ base: disp.base, frets });
  if (fingeringDraft && fingeringDraft.chord === name) {
    fingeringDraft.shape = normalizeShapeEntry({
      ...fingeringDraft.shape,
      base: stored.base,
      frets: stored.frets,
    }, fingeringDraft.shape.id);
    redrawFingeringEditor();
    refreshFingeringDock(name);
    return;
  }
  setStoredFingering(name, stored);
  persist();
  redrawFingeringEditor();
  refreshFingeringDock(name);
}

async function onFingeringCanvasPointer(canvas, e, { withCapo = false } = {}) {
  if (!canvas || !state.flagChord || state.flagChord === "—") return;
  // В полноэкранном режиме аппликатура только для просмотра
  if (document.getElementById("panel-metro")?.classList.contains("is-chords-full")) return;
  e.preventDefault();
  // Превью в доке — только открыть редактор, без рисования ноты
  if (canvas === els.chordFlagDiag) {
    await openFingeringEditor(state.flagChord);
    return;
  }
  if (canvas !== els.fingeringEditDiag) return;
  if (els.fingeringEditor?.hidden) {
    await openFingeringEditor(state.flagChord);
    return;
  }
  const rect = canvas.getBoundingClientRect();
  const x = e.clientX - rect.left;
  const y = e.clientY - rect.top;
  const disp = toEditorFingering(getFingering(state.flagChord));
  const hit = hitTestDiagram(canvas, x, y, disp, fingeringEditOpts());
  if (!hit) return;
  await applyFingeringHit(hit);
}

async function saveFingeringEditor() {
  const name = state.flagChord;
  if (!name || name === "—") return;
  if (activeShapeLocked(name)) {
    const unlocked = await unlockCatalogShapeForEdit(name);
    if (!unlocked) return;
  }
  const dispBase = Math.max(1, Math.min(24, Number(els.fingeringBase?.value) || 1));
  const label = String(els.fingeringShapeLabel?.value || "").trim()
    || listFingeringShapes(name).find((s) => s.id === activeShapeId(name))?.label
    || t("customShape");
  const disp = toEditorFingering(getFingering(name));
  const delta = dispBase - disp.base;
  const frets = disp.frets.map((v) => (v <= 0 ? v : v + delta));
  const stored = fromEditorFingering({ base: dispBase, frets });
  if (!setStoredFingering(name, { ...stored, label })) return;
  if (fingeringDraft && fingeringDraft.chord === name) discardFingeringDraft();
  persist();
  closeFingeringEditor();
  state.flagChord = name;
  refreshFingeringDock(name);
  setFingeringDockOpen(true);
}

async function clearFingeringEditor() {
  const name = state.flagChord;
  if (!name || name === "—") return;
  if (fingeringDraft && fingeringDraft.chord === name) {
    discardFingeringDraft();
    if (els.fingeringEditor) els.fingeringEditor.hidden = true;
    document.getElementById("panel-metro")?.classList.remove("is-fingering-edit");
    popUiLayer("fingering-editor", true);
    refreshFingeringDock(name);
    return;
  }
  const aid = activeShapeId(name);
  if (!aid) return;
  const isBase = isCatalogShape(name, aid) || activeShapeLocked(name);
  const ok = await showAppDialog({
    title: t("deleteShapeTitle"),
    hint: isBase
      ? t("deleteShapeBase")
      : t("deleteShapeCustom"),
    actionLabel: t("delete"),
  });
  if (!ok) return;
  removeActiveFingeringShape(name);
  persist();
  const left = listFingeringShapes(name);
  if (!left.length) {
    closeFingeringEditor();
    refreshFingeringDock(name);
    return;
  }
  // Остаёмся в редакторе и переключаемся на следующую форму
  const next = left.find((s) => s.id === activeShapeId(name)) || left[0];
  if (next?.id) setActiveShapeId(name, next.id);
  els.fingeringEditor.hidden = false;
  if (els.fingeringTitle) els.fingeringTitle.textContent = `${t("fingering")} · ${displayChord(name)}`;
  if (els.fingeringChordName) els.fingeringChordName.value = displayChord(name);
  if (els.fingeringBase) els.fingeringBase.value = String(toEditorFingering(getFingering(name)).base);
  syncFingeringShapeLabelField(name);
  if (!uiStack.includes("fingering-editor")) pushUiLayer("fingering-editor");
  redrawFingeringEditor();
  refreshFingeringDock(name);
}

function formatEventPos(at) {
  const spb = stepsPerBar();
  const bar = Math.floor(at / spb) + 1;
  const step = (at % spb) + 1;
  return `т${bar}·${step}`;
}

function beginInsertAt(at, { focusInput = false } = {}) {
  clearRangeDraft();
  state.pendingInsertAt = at;
  state.manualEditIndex = -1;
  state.selectedChordAt = at;
  strum.setSelected(at);
  if (els.manualChordEdit) els.manualChordEdit.hidden = true;
  if (els.manualChordAdd) els.manualChordAdd.textContent = "OK";
  if (els.manualChordInput) {
    els.manualChordInput.value = "";
    els.manualChordInput.placeholder = `аккорд с ${formatEventPos(at)}`;
    if (focusInput) els.manualChordInput.focus();
    else els.manualChordInput.blur();
  }
  if (els.manualChordHint) {
    els.manualChordHint.hidden = false;
    els.manualChordHint.textContent = `Новая линия с ${formatEventPos(at)} · введите аккорд и нажмите + или OK · Esc — отмена`;
  }
  refreshMetroRanked();
}

function beginEditEvent(at, { focusInput = false } = {}) {
  const ev = state.chordEvents.find((e) => e.at === at);
  if (!ev) {
    beginInsertAt(at, { focusInput });
    return;
  }
  state.selectedChordAt = at;
  strum.setSelected(at);
  updateChordFlagForEvent(ev);
  armRangeStart(at);
  state.pendingInsertAt = at;
  state.manualEditIndex = state.chordEvents.indexOf(ev);
  if (els.manualChordEdit) els.manualChordEdit.hidden = true;
  if (els.manualChordAdd) els.manualChordAdd.textContent = "OK";
  if (els.manualChordInput) {
    els.manualChordInput.value = ev.chord === "—" ? "" : displayChord(ev.chord);
    els.manualChordInput.placeholder = `аккорд с ${formatEventPos(at)}`;
    // Клавиатура — только после явного тапа по полю (focusInput)
    if (focusInput) {
      els.manualChordInput.focus();
      els.manualChordInput.select();
    } else {
      els.manualChordInput.blur();
    }
  }
  refreshGridEditor();
  refreshMetroRanked();
}

/**
 * Тап по клетке в режиме «Удары»: только шаблонная стрелка ↔ пусто.
 * Глушение / пара / арпеджиато — через меню удержания.
 */
function cycleStrokeForTemplate(cur, step) {
  const tpl = (state.altUp
    ? alternatePattern(state.beats, state.subdiv)
    : allDownPattern(state.beats, state.subdiv));
  const want = tpl[step] || (state.altUp ? (step % 2 === 0 ? "D" : "U") : "D");
  const base = stripPair(cur);
  if (!cur || cur === "-") return want;
  if (base === "M" || base === "m") return want;
  if (isPairStep(cur) || isPalmStep(cur) || base === "~" || base === "W" || base === "w" || base === "V" || base === "v" || base === want || base === "D" || base === "U") return "-";
  return want;
}

function soundingLabels() {
  if (state.capo <= 0) return null;
  return state.chordEvents.map((e) => soundingChord(e.chord));
}

function readClickTogglesFromDom() {
  // Только если чекбоксы уже синхронизированы с state; иначе HTML-default
  // (click-selected без checked) затирает сохранённое значение до визита в Настройки.
  if (els.elClickWholes && els.elClickWholes.dataset.synced === "1") {
    state.clickWholes = !!els.elClickWholes.checked;
  }
  if (els.elClickSelected && els.elClickSelected.dataset.synced === "1") {
    state.clickSelected = !!els.elClickSelected.checked;
  }
}

function dynamicsTemplate() {
  return Math.max(0, Math.min(100, Math.round(Number(state.guitarDynamics) || 0)));
}

/** Строка громкостей одного такта. null — шаблон. */
function dynamicsRow(bar) {
  const n = stepsPerBar();
  if (Array.isArray(state.barDynamics) && state.barDynamics.length) {
    const len = state.barDynamics.length;
    const i = ((bar % len) + len) % len;
    const row = state.barDynamics[i];
    if (Array.isArray(row) && row.length === n) return row;
  }
  if (Array.isArray(state.dynamics) && state.dynamics.length === n) return state.dynamics;
  return Array(n).fill(null);
}

/** Общий ритм с уже одинаковыми тактами хранит одну строку. Различающиеся — по тактам. */
function playbackBarPatterns() {
  if (!Array.isArray(state.barPatterns) || !state.barPatterns.length) return null;
  if (!state.patternsLinked) return state.barPatterns;
  const first = state.barPatterns[0];
  if (state.barPatterns.every((p) => p === first)) return null;
  return state.barPatterns;
}

function playbackBarDynamics() {
  if (!Array.isArray(state.barDynamics) || !state.barDynamics.length) return null;
  const rows = state.barDynamics.map((row) => remapStepValues(row, state.beats, state.subdiv));
  if (!state.patternsLinked) return rows;
  const first = JSON.stringify(rows[0]);
  if (rows.every((row) => JSON.stringify(row) === first)) return null;
  return rows;
}

/** Громкость клетки 0–100. Нет своей — шаблон. */
function cellDynamics(bar, step) {
  const row = dynamicsRow(bar);
  const v = row[step | 0];
  return v == null ? dynamicsTemplate() : v;
}

function syncBarDynamicsLength() {
  const beats = state.beats;
  const subdiv = state.subdiv;
  const n = Math.max(1, state.barCount);
  const base = remapStepValues(state.dynamics, beats, subdiv);
  const next = [];
  for (let i = 0; i < n; i++) {
    next[i] = remapStepValues(state.barDynamics?.[i] || base, beats, subdiv);
  }
  state.barDynamics = next;
  state.dynamics = next[0].slice();
}

/** Своё число, либо null если это снова шаблон. */
function setCellDynamics(bar, step, value) {
  const tpl = dynamicsTemplate();
  const n = Math.max(0, Math.min(100, Math.round(Number(value) || 0)));
  const stored = n === tpl ? null : n;
  const spb = stepsPerBar();
  if (step < 0 || step >= spb) return;
  syncBarDynamicsLength();
  if (state.patternsLinked) {
    state.barDynamics = state.barDynamics.map((row) => {
      const next = row.slice();
      next[step] = stored;
      return next;
    });
    state.dynamics = state.barDynamics[0].slice();
  } else {
    const i = Math.max(0, Math.min(state.barCount - 1, bar | 0));
    const row = state.barDynamics[i].slice();
    row[step] = stored;
    state.barDynamics[i] = row;
    if (i === 0) state.dynamics = row.slice();
  }
  if (strum) strum.draw();
  persist();
}

function syncEngine() {
  readClickTogglesFromDom();
  state.sound = !!(state.clickWholes || state.clickSelected);
  engine.setSettings({
    bpm: state.bpm,
    beats: state.beats,
    subdiv: state.subdiv,
    pattern: state.pattern,
    barPatterns: playbackBarPatterns(),
    soundEnabled: state.sound,
    playBars: Math.max(0, Math.min(32, Number(document.getElementById("play-bars")?.value) || 0)),
    muteBars: Math.max(0, Math.min(32, Number(document.getElementById("mute-bars")?.value) || 0)),
    tempoByStep: Array.from(tempoSchedule(Math.max(1, strum.barCount | 0)).stepBpm),
    tempoGlide: normalizeTempoShape(state.tempoShape) !== "step"
      || state.tempoPoints.some((p) => p.shape && p.shape !== "step"),
    clickWholes: !!state.clickWholes,
    clickSelected: !!state.clickSelected,
    vibeEnabled: !!state.vibe && isMetroNativeApp(),
    accentBeat1: !!state.accentBeat1,
    soundPreset: selectedSoundPreset(),
    drumsSound: state.drumsSound !== false,
    guitarEnabled: !!state.guitarSound,
    guitarGain: Math.max(0, Math.min(100, state.guitarDynamics | 0)) / 100,
    guitarUpGain: state.guitarUpGain,
    guitarUpBright: state.guitarUpBright,
    // Drums are looked up by loop position: without this the engine would
    // use bar 2, 3, 4... as absolute steps and lose every accent.
    drums: drumMap(normalizeDrumList(state.drumsByStep, strum.loopSteps())),
    loopBars: Math.max(1, strum.barCount | 0),
  });
  renderTempoPoints();
}

function syncBarPatternsLength() {
  const n = Math.max(1, state.barCount);
  const base = state.pattern || alternatePattern(state.beats, state.subdiv);
  const next = [];
  for (let i = 0; i < n; i++) {
    next[i] = forMeter(state.barPatterns?.[i] || base, state.beats, state.subdiv);
  }
  state.barPatterns = next;
}

function syncStrumPatterns() {
  syncBarPatternsLength();
  syncBarDynamicsLength();
  strum.volumeFill = !!state.strokeVolumeFill;
  strum.volumeAt = (bar, step) => cellDynamics(bar, step);
  strum.setGrid(state.beats, state.subdiv, state.pattern, {
    barPatterns: playbackBarPatterns(),
  });
}

function applyBarPattern(bar, pattern) {
  altFillPending = false;
  const p = forMeter(pattern, state.beats, state.subdiv);
  syncBarPatternsLength();
  const i = Math.max(0, Math.min(state.barCount - 1, bar | 0));
  const prev = forMeter(state.barPatterns[i] || state.pattern, state.beats, state.subdiv);
  if (state.patternsLinked) {
    state.barPatterns = state.barPatterns.map((row) => {
      const chars = forMeter(row || prev, state.beats, state.subdiv).split("");
      for (let s = 0; s < p.length; s++) {
        if (p[s] !== prev[s]) chars[s] = p[s];
      }
      return chars.join("");
    });
    state.pattern = state.barPatterns[0] || p;
  } else {
    state.barPatterns[i] = p;
    if (i === 0) state.pattern = p;
  }
  syncStrumPatterns();
  persist();
  syncEngine();
}

/** Только один такт — даже при patternsLinked === true. Не трогает флаг linked. */
function writeOnlyBarPattern(bar, pattern) {
  altFillPending = false;
  const p = forMeter(pattern, state.beats, state.subdiv);
  syncBarPatternsLength();
  const i = Math.max(0, Math.min(state.barCount - 1, bar | 0));
  state.barPatterns[i] = p;
  if (i === 0) state.pattern = p;
  syncStrumPatterns();
  persist();
  syncEngine();
}

function patternStringForBar(bar) {
  const i = Math.max(0, Math.min(Math.max(1, state.barCount) - 1, bar | 0));
  if (Array.isArray(state.barPatterns) && state.barPatterns.length) {
    return forMeter(state.barPatterns[i] || state.pattern, state.beats, state.subdiv);
  }
  return forMeter(state.pattern, state.beats, state.subdiv);
}

function resolveSelectedChordAt() {
  const at = state.selectedChordAt;
  if (!(at >= 0)) return -1;
  if (!state.chordEvents?.some((e) => e.at === at)) return -1;
  return at;
}

function targetBarFromSelectedChord() {
  const at = resolveSelectedChordAt();
  if (at < 0) return -1;
  return Math.floor(at / Math.max(1, stepsPerBar()));
}

function setPatternsLinked(linked) {
  // Флаг решает только, куда попадёт следующая правка доли.
  // Уже нарисованные такты не заменяются первым и не стираются.
  state.patternsLinked = !!linked;
  if (!linked) {
    const n = Math.max(1, state.barCount);
    if (!Array.isArray(state.barPatterns) || !state.barPatterns.length) {
      const base = state.pattern || alternatePattern(state.beats, state.subdiv);
      state.barPatterns = Array.from({ length: n }, () => base);
    }
    if (!Array.isArray(state.barDynamics) || !state.barDynamics.length) {
      const dyn = remapStepValues(state.dynamics, state.beats, state.subdiv);
      state.barDynamics = Array.from({ length: n }, () => dyn.slice());
    }
  }
  syncStrumPatterns();
  syncClickUi();
  persistDrums();
  persist();
  syncEngine();
}







function syncClickUi() {
  if (els.elClickWholes) {
    els.elClickWholes.checked = !!state.clickWholes;
    els.elClickWholes.dataset.synced = "1";
  }
  if (els.elClickSelected) {
    els.elClickSelected.checked = !!state.clickSelected;
    els.elClickSelected.dataset.synced = "1";
  }
  const drums = selectedSoundPreset() === "drums";
  for (const id of ["click-wholes", "click-selected", "accent-beat1"]) {
    const input = document.getElementById(id);
    const label = input?.closest("label.toggle");
    if (input) input.disabled = drums;
    label?.classList.toggle("is-disabled", drums);
  }
  syncVibeUi();
  const wholesBtn = document.getElementById("strip-wholes-btn");
  const selectedBtn = document.getElementById("strip-selected-btn");
  if (wholesBtn) {
    wholesBtn.classList.toggle("is-on", !!state.clickWholes);
    wholesBtn.setAttribute("aria-pressed", state.clickWholes ? "true" : "false");
  }
  if (selectedBtn) {
    selectedBtn.classList.toggle("is-on", !!state.clickSelected);
    selectedBtn.setAttribute("aria-pressed", state.clickSelected ? "true" : "false");
  }
  if (els.guitarSoundToggle) els.guitarSoundToggle.checked = !!state.guitarSound;
  const masterVol = document.getElementById("master-volume");
  const masterVolPct = document.getElementById("master-volume-pct");
  if (masterVol) masterVol.value = String(state.masterVolume);
  if (masterVolPct) masterVolPct.textContent = `${state.masterVolume}%`;
  if (els.strokeVolumeFill) els.strokeVolumeFill.checked = !!state.strokeVolumeFill;
  if (els.showRomansToggle) els.showRomansToggle.checked = !!state.showRomans;
  if (els.jointEditBtn) {
    els.jointEditBtn.classList.toggle("is-on", !!strum.jointEdit);
    els.jointEditBtn.classList.toggle("is-ghost", !strum.jointEdit);
    els.jointEditBtn.textContent = strum.jointEdit ? "Стыки ✓" : "Стыки";
  }
  if (els.patternAlternate) {
    els.patternAlternate.classList.toggle("is-on", !!state.altUp);
    els.patternAlternate.classList.toggle("is-ghost", !state.altUp);
  }
  if (els.patternPerBarBtn) {
    // The label states the CURRENT mode, so it must flip on every click.
    const perBar = !state.patternsLinked;
    els.patternPerBarBtn.classList.toggle("is-on", perBar);
    els.patternPerBarBtn.classList.toggle("is-ghost", !perBar);
    els.patternPerBarBtn.textContent = perBar ? t("modePerBar") : t("modeShared");
    els.patternPerBarBtn.title = perBar
      ? t("perBarTitle")
      : t("jointRhythmTitle");
    els.patternPerBarBtn.dataset.mode = perBar ? "perbar" : "shared";
  }
  if (els.strumEditStrokes) {
    const on = !!state.editStrokes;
    strum.editStrokes = on;
    els.strumEditStrokes.classList.toggle("is-on", on);
    els.strumEditStrokes.classList.toggle("is-ghost", !on);
    els.strumEditStrokes.textContent = t("strokes");
    els.strumEditStrokes.title = t("strokesTitle");
  }
  if (els.strumSelectChord) {
    const on = !state.editStrokes;
    els.strumSelectChord.classList.toggle("is-on", on);
    els.strumSelectChord.classList.toggle("is-ghost", !on);
  }
}

function setEditStrokes(on) {
  state.editStrokes = !!on;
  if (!state.editStrokes) closeStrokeOptMenu();
  closeChordHoldMenu();
  syncClickUi();
  persist();
  refreshRangeHint();
}

function setClickWholes(on) {
  state.clickWholes = !!on;
  syncClickUi();
  persist();
  syncEngine();
}

function setClickSelected(on) {
  state.clickSelected = !!on;
  syncClickUi();
  persist();
  syncEngine();
}

function setShowRomans(on) {
  state.showRomans = !!on;
  strum.setShowRomans(state.showRomans);
  syncClickUi();
  refreshGridEditor();
  if (els.chordsOverlay && !els.chordsOverlay.hidden) renderChordsOverlay();
  persist();
}

function openChordsOverlay() {
  if (!els.chordsOverlay || !els.chordsOverlayGrid) return;
  renderChordsOverlay();
  els.chordsOverlay.hidden = false;
  document.body.style.overflow = "hidden";
  pushUiLayer("chords-overlay");
}

function closeChordsOverlay() {
  popUiLayer("chords-overlay", true);
  if (!els.chordsOverlay) return;
  els.chordsOverlay.hidden = true;
  document.body.style.overflow = "";
}

function renderChordsOverlay() {
  if (!els.chordsOverlayGrid) return;
  els.chordsOverlayGrid.innerHTML = "";
  const abs = state.overlayRow;
  const activeAt = abs >= 0
    ? [...state.chordEvents].reverse().find((e) => e.at <= abs)?.at
    : -1;
  state.chordEvents.forEach((ev) => {
    const tile = document.createElement("div");
    tile.className = `chord-tile${ev.at === activeAt ? " is-active" : ""}`;
    tile.dataset.at = String(ev.at);
    const num = document.createElement("small");
    num.textContent = formatEventPos(ev.at);
    tile.appendChild(num);
    const shown = formatChordLabel(ev.chord);
    const rom = state.showRomans ? romanForShownChord(ev.chord) : "";
    tile.appendChild(document.createTextNode(rom ? `${rom} · ${shown}` : shown));
    els.chordsOverlayGrid.appendChild(tile);
  });
}

function highlightOverlayChord(absStep) {
  if (!els.chordsOverlay || els.chordsOverlay.hidden || !els.chordsOverlayGrid) return;
  const activeAt = absStep >= 0
    ? [...state.chordEvents].reverse().find((e) => e.at <= absStep)?.at
    : -1;
  els.chordsOverlayGrid.querySelectorAll(".chord-tile").forEach((tile) => {
    tile.classList.toggle("is-active", Number(tile.dataset.at) === activeAt);
  });
}

function highlightGridChord(absStep) {
  if (!els.gridChordsRow) return;
  const activeAt = absStep >= 0
    ? [...state.chordEvents].reverse().find((e) => e.at <= absStep && e.chord !== "—")?.at
    : -1;
  els.gridChordsRow.querySelectorAll("[data-chord-at]").forEach((chip) => {
    chip.classList.toggle("is-playing", Number(chip.dataset.chordAt) === activeAt);
  });
}

function setMode(mode) {
  state.mode = mode === "tuner" ? "metro" : mode;
  if (els.panelMetro) {
    els.panelMetro.classList.add("is-visible");
    els.panelMetro.setAttribute("aria-hidden", "false");
  }
  requestAnimationFrame(() => {
    strum._resize();
    strum.draw();
  });
}

function refreshKeyLine() {
  const n = name(state.fifths, state.minor);
  if (els.keyLine) els.keyLine.textContent = `Тональность ${n} · ${ACCIDENTALS[state.fifths]}`;
  if (circle) circle.setSelected(state.fifths, state.minor);
  syncTimeline();
  refreshGridEditor();
}

function onSector(idx, minor) {
  if (state.pickKeyOnly) {
    state.fifths = idx;
    state.minor = minor;
    state.pickKeyOnly = false;
    els.circleHint.textContent =
      "Сектор — аккорд · «Форма ▾» — уточнить. Центр — тональность.";
    refreshKeyLine();
    refreshRanked();
    return;
  }
  if (state.piece.length === 0) {
    state.fifths = idx;
    state.minor = minor;
    refreshKeyLine();
    refreshRanked();
  }
  if (state.piece.length >= MAX_PIECE) return;
  // С круга сразу Em / C — без подтверждения «m» / maj
  const chord = name(idx, minor);
  addChord(chord);
  offerFormRefine(chord, state.piece.length - 1, false);
}

function addChord(chord) {
  if (state.piece.length >= MAX_PIECE) return;
  state.piece.push(chord);
  persist();
  refreshPiece();
  refreshRanked();
}

function applyBuilderChord(chord) {
  const text = normalizeChordText(chord);
  if (!text) return;
  if (state.editIndex >= 0 && state.editIndex < state.piece.length) {
    state.piece[state.editIndex] = text;
  } else if (state.piece.length < MAX_PIECE) {
    state.piece.push(text);
    state.editIndex = state.piece.length - 1;
  } else {
    return;
  }
  persist();
  refreshPiece();
  refreshRanked();
  els.builderTitle.textContent = text;
  if (els.builderManualInput) els.builderManualInput.value = text;
  fillSuffixChips(text);
}

function refreshPiece() {
  if (!els.pieceSlots) return;
  els.pieceSlots.innerHTML = "";
  const slots = Math.min(MAX_PIECE, Math.max(4, state.piece.length + 1));
  for (let i = 0; i < slots; i++) {
    const filled = i < state.piece.length;
    const slot = document.createElement("button");
    slot.type = "button";
    slot.className = `slot${filled ? " is-filled" : ""}`;
    slot.innerHTML = `<small>${i + 1}</small>${filled ? displayChord(state.piece[i]) : "—"}`;
    if (filled) {
      const idx = i;
      slot.addEventListener("pointerdown", () => {
        holdFired = false;
        holdTimer = setTimeout(() => {
          holdFired = true;
          openBuilder(state.piece[idx], idx);
        }, 420);
      });
      slot.addEventListener("pointerup", () => {
        clearTimeout(holdTimer);
        if (!holdFired) {
          state.piece.splice(idx, 1);
          persist();
          refreshPiece();
          refreshRanked();
        }
      });
      slot.addEventListener("pointerleave", () => clearTimeout(holdTimer));
      slot.addEventListener("pointercancel", () => clearTimeout(holdTimer));
      slot.addEventListener("contextmenu", (e) => e.preventDefault());
    }
    els.pieceSlots.appendChild(slot);
  }
}

/** После добавления: полоска с аккордом и кнопкой «Форма ▾». expand=true — сразу чипы. */
function offerFormRefine(chord, slot, expand = false) {
  state.editIndex = slot;
  els.builderCard.hidden = false;
  els.builderTitle.textContent = chord;
  if (els.builderManualInput) {
    els.builderManualInput.value = chord;
    els.builderManualInput.placeholder = `вручную от ${rootOf(chord)}…`;
  }
  setBuilderExpanded(expand);
  if (expand) {
    fillSuffixChips(chord);
  }
  else if (els.suffixRow) els.suffixRow.innerHTML = "";
}

function setBuilderExpanded(on) {
  if (els.builderDetails) els.builderDetails.hidden = !on;
  if (els.builderExpand) {
    els.builderExpand.textContent = on ? "Форма ▴" : "Форма ▾";
    els.builderExpand.classList.toggle("is-on", !!on);
  }
}

function fillSuffixChips(chord) {
  if (!els.suffixRow) return;
  els.suffixRow.innerHTML = "";
  if (!chord || chord === "—") return;
  paintFormChips(els.suffixRow, chord, (next) => applyBuilderChord(next));
}

function openBuilder(chord, slot = -1) {
  if (slot < 0) {
    if (state.piece.length >= MAX_PIECE) return;
    addChord(chord);
    offerFormRefine(chord, state.piece.length - 1, true);
    return;
  }
  offerFormRefine(chord, slot, true);
}

function hideBuilder() {
  els.builderCard.hidden = true;
  setBuilderExpanded(false);
  if (els.suffixRow) els.suffixRow.innerHTML = "";
  state.editIndex = -1;
  if (els.builderManualInput) els.builderManualInput.value = "";
}

function submitBuilderManual() {
  if (!els.builderManualInput) return;
  applyBuilderChord(els.builderManualInput.value);
  setBuilderExpanded(true);
}

function addBlankBuilderChord() {
  if (state.piece.length >= MAX_PIECE) return;
  state.editIndex = -1;
  els.builderCard.hidden = false;
  els.builderTitle.textContent = "Новый аккорд";
  setBuilderExpanded(true);
  if (els.suffixRow) els.suffixRow.innerHTML = "";
  if (els.builderManualInput) {
    els.builderManualInput.value = "";
    els.builderManualInput.placeholder = "Am, E5, Cmaj7#11…";
    els.builderManualInput.focus();
  }
}

function refreshRanked() {
  if (!els.rankedRow) return;
  els.rankedRow.innerHTML = "";
  if (state.piece.length >= MAX_PIECE) {
    const tip = document.createElement("span");
    tip.className = "hint";
    tip.style.margin = "0";
    tip.textContent = `До ${MAX_PIECE} аккордов · тап стирает · удерж. — форма`;
    els.rankedRow.appendChild(tip);
    return;
  }
  const next = nextCandidates(state.fifths, state.minor, state.piece);
  for (const c of next) {
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = "chip";
    chip.textContent = `${c.roman}  ${displayChord(c.chord)}  ${percent(c, next)}`;
    chip.addEventListener("click", () => {
      if (state.piece.length >= MAX_PIECE) return;
      addChord(c.chord);
      offerFormRefine(c.chord, state.piece.length - 1, false);
    });
    els.rankedRow.appendChild(chip);
  }
}

function metroTargetAt() {
  if (state.pendingInsertAt >= 0) return state.pendingInsertAt;
  if (state.selectedChordAt >= 0) return state.selectedChordAt;
  return -1;
}

function progressionBefore(at) {
  // Только аккорды сетки до текущей доли — не state.piece (иначе «первый» слот
  // наследует старый круг и предлагает V вместо I).
  const path = [];
  for (const e of state.chordEvents) {
    if (e.at >= at) break;
    if (e.chord && e.chord !== "—") {
      path.push(effectiveChordView() === "sounding" ? soundingChord(e.chord) : e.chord);
    }
  }
  return path;
}

function hasNamedChords() {
  return state.chordEvents.some((e) => e.chord && e.chord !== "—");
}

function refreshMetroRanked() {
  const row = els.metroRankedRow;
  if (!row) return;
  const chordBody = document.getElementById("add-chord-body");
  if (state.addChordFormMode) {
    row.hidden = true;
    row.innerHTML = "";
    chordBody?.classList.remove("is-all-chords");
    return;
  }
  let at = metroTargetAt();
  // Нет выбранной доли — всё равно показываем первый аккорд тональности,
  // иначе панель открывается пустой.
  if (at < 0) at = 0;
  row.hidden = false;
  row.innerHTML = "";
  row.classList.toggle("is-all", !!state.metroAllDegreesOpen);
  chordBody?.classList.toggle("is-all-chords", !!state.metroAllDegreesOpen);
  if (at < 0) return;
  const path = progressionBefore(at);
  // «Под капо» — ступени от тональности форм (Am); «Как звучит» — от Key (C#m).
  const keyNow = viewKeyParts();
  const next = path.length
    ? nextCandidates(keyNow.fifths, keyNow.minor, path)
    : firstChordCandidates(keyNow.fifths, keyNow.minor);
  const pickChord = (theoryName) => {
    const shift = pitchShift();
    const shape = shift && effectiveChordView() === "sounding"
      ? transposeChord(theoryName, -shift, keyPreferFlat())
      : theoryName;
    if (metroTargetAt() < 0) {
      state.selectedChordAt = at;
      state.pendingInsertAt = at;
      strum.setSelected(at);
    }
    applySuggestedChord(shape);
    setFingeringDockOpen(true);
    openAddChordUnlessUserCollapsed();
  };
  const main = document.createElement("div");
  main.className = "metro-ranked-main";

  if (!state.metroAllDegreesOpen) {
    const shown = next.slice(0, 16);
    for (const c of shown) {
      const chip = document.createElement("button");
      chip.type = "button";
      chip.className = "chip";
      const shift = pitchShift();
      const shape = shift && effectiveChordView() === "sounding"
        ? transposeChord(c.chord, -shift, keyPreferFlat())
        : c.chord;
      chip.textContent = `${c.roman}  ${displayChord(shape)}  ${percent(c, next)}`;
      chip.title = path.length
        ? c.chord
        : `${c.roman} · ${c.chord} · знаков: ${c.accidentals ?? "—"}`;
      chip.addEventListener("click", () => pickChord(c.chord));
      main.appendChild(chip);
    }
  }

  if (state.metroAllDegreesOpen) {
    const { majors, minors } = basicTriads(keyNow.fifths, keyNow.minor);
    const grid = document.createElement("div");
    grid.className = "all-chord-grid";
    for (let i = 0; i < majors.length; i++) {
      const col = document.createElement("div");
      col.className = "all-chord-col";
      for (const line of [majors, minors]) {
        // roman+chord из одного объекта basicTriads(viewKeyParts) — как эталон сетки.
        // Не гоняем через −capo/displayChord(shape): theoryName уже в пространстве текущего вида.
        const { chord: theoryName, roman } = line[i];
        const chip = document.createElement("button");
        chip.type = "button";
        chip.className = "chip is-ghost";
        const label = applyGermanDisplay(spellForKey(theoryName));
        chip.textContent = `${roman}  ${label}`;
        chip.title = label;
        chip.addEventListener("click", () => pickChord(theoryName));
        col.appendChild(chip);
      }
      grid.appendChild(col);
    }
    main.appendChild(grid);
  }

  row.appendChild(main);

  const toggle = document.createElement("button");
  toggle.type = "button";
  toggle.className = `chip is-ghost metro-all-degrees-toggle${state.metroAllDegreesOpen ? " is-on" : ""}`;
  toggle.textContent = state.metroAllDegreesOpen ? `${t("degrees")} ▴` : `${t("degrees")} ▾`;
  toggle.title = t("degreesTitle");
  toggle.addEventListener("click", () => {
    state.metroAllDegreesOpen = !state.metroAllDegreesOpen;
    refreshMetroRanked();
  });
  row.appendChild(toggle);
}

function applySuggestedChord(chord) {
  const at = metroTargetAt();
  if (at < 0) return;
  const named = spellForKey(chord);
  const rest = state.chordEvents.filter((e) => e.at !== at);
  rest.push({ at, chord: named });
  state.chordEvents = normalizeChordEvents(rest, loopSteps());
  syncGridChordsFromEvents();
  state.selectedChordAt = at;
  state.pendingInsertAt = at;
  state.manualEditIndex = state.chordEvents.findIndex((e) => e.at === at);
  if (els.manualChordInput) els.manualChordInput.value = named;
  strum.setSelected(at);
  armRangeStart(at);
  updateChordFlagForEvent({ at, chord: named });
  syncTimeline();
  refreshGridEditor();
  refreshMetroHeader();
  refreshMetroRanked();
  persist();
}

function clampBpm(v) {
  const n = Math.round(Number(v) * 100) / 100;
  if (!Number.isFinite(n)) return state.bpm;
  return Math.max(20, Math.min(300, n));
}

/** Пустая строка и нечисло — null, чтобы поле не сбрасывало темп на 20. */
function parseBpmInput(raw) {
  const s = String(raw ?? "").replace(/[\s\u00a0\u202f\u2007\u2009\ufeff]+/g, "");
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

function commitBpmField() {
  const n = parseBpmInput(els.bpmValue.value);
  if (n == null) {
    const point = tempoEditBar > 0 ? state.tempoPoints.find((p) => p.bar === tempoEditBar) : null;
    els.bpmValue.value = formatBpm(point ? point.bpm : state.bpm);
    return;
  }
  setBpm(n);
}

function formatBpm(bpm) {
  const n = clampBpm(bpm);
  return Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/0+$/, "").replace(/\.$/, "");
}

function setBpm(next, { syncInput = true } = {}) {
  const bpm = clampBpm(next);
  if (tempoEditBar != null && tempoEditBar > 0) {
    const bar = tempoEditBar;
    if (!state.tempoPoints.some((p) => p.bar === bar)) tempoEditBar = null;
    else {
      state.tempoPoints = state.tempoPoints.map((p) => (
        p.bar === bar ? { bar: p.bar, bpm, shape: p.shape } : p
      ));
      if (syncInput) els.bpmValue.value = formatBpm(bpm);
      if (els.tempoName) els.tempoName.textContent = t("tempoBar", { n: bar + 1 });
      persist();
      syncEngine();
      markSongDirty();
      if (state.tempoDetailOpen) drawTempoMap();
      return;
    }
  }
  state.bpm = bpm;
  if (syncInput) els.bpmValue.value = formatBpm(state.bpm);
  els.tempoName.textContent = tempoLabel(state.bpm);
  persist();
  syncEngine();
  refreshStatusStrip();
  if (state.tempoDetailOpen) drawTempoMap();
}

/** − / +: дробное BPM сначала к целому (151.92 → 151 / 152), иначе ±1. */
function nudgeBpm(dir) {
  const point = tempoEditBar > 0 ? state.tempoPoints.find((p) => p.bar === tempoEditBar) : null;
  const b = Number(point ? point.bpm : state.bpm) || 0;
  const snap = dir < 0 ? Math.floor(b) : Math.ceil(b);
  if (Math.abs(b - snap) > 1e-6) setBpm(snap);
  else setBpm(b + dir);
}

function setKeyPickerOpen(on) {
  if (on && state.meterPickerOpen) setMeterPickerOpen(false);
  state.keyPickerOpen = !!on;
  if (on) {
    // Компакт вокруг C/Am; если текущая вне — сразу полный круг
    const parts = workingKeyParts();
    state.keyPickerMore = !KEY_COF_COMPACT.includes(parts.fifths);
  }
  if (els.metroKey) {
    els.metroKey.classList.toggle("is-on", state.keyPickerOpen);
    els.metroKey.setAttribute("aria-expanded", state.keyPickerOpen ? "true" : "false");
  }
  if (els.keyPicker) els.keyPicker.hidden = !state.keyPickerOpen;
  if (els.metroKeyMeta) els.metroKeyMeta.hidden = !!state.keyPickerOpen;
  if (state.keyPickerOpen) renderKeyPicker();
  fitTabPopover();
}

/**
 * Кварто-квинтовый порядок без энгармонических дублей:
 * слева бемоли (Db…Bb) → центр F C G D → справа диезы (A…F#).
 * Индексы MAJOR/MINOR: C#/Db | Ab…F | C | G…F#
 */
const KEY_COF_FULL = [7, 8, 9, 10, 11, 0, 1, 2, 3, 4, 5, 6];
/** Свернутый вид вокруг C/Am (2 ряда видно). */
const KEY_COF_COMPACT = [11, 0, 1, 2, 3, 4];

function keyCofColumns() {
  return state.keyPickerMore ? KEY_COF_FULL : KEY_COF_COMPACT;
}

function makeKeyChip(fifthsIndex, minor) {
  const label = keyPickerLabel(fifthsIndex, minor);
  const keyIndex = rhythmKeyIndex(fifthsIndex, minor);
  const chip = document.createElement("button");
  chip.type = "button";
  chip.className = `chip key-cof-chip${workingKeyIndex() === keyIndex ? " is-on" : ""}`;
  chip.textContent = label;
  chip.title = label;
  chip.addEventListener("click", (e) => {
    e.stopPropagation();
    setKeyPickerOpen(false);
    setWorkingKey(keyIndex);
  });
  return chip;
}

function renderKeyPicker() {
  if (!els.keyPicker) return;
  els.keyPicker.innerHTML = "";
  els.keyPicker.classList.toggle("is-more", !!state.keyPickerMore);

  const cols = document.createElement("div");
  cols.className = "key-cof-cols";
  for (const fi of keyCofColumns()) {
    const col = document.createElement("div");
    col.className = "key-cof-col";
    if (fi === 0) col.classList.add("is-tonic");
    if (fi >= 7 && fi <= 10) col.classList.add("is-flat-side");
    if (fi >= 3 && fi <= 6) col.classList.add("is-sharp-side");
    col.appendChild(makeKeyChip(fi, false));
    col.appendChild(makeKeyChip(fi, true));
    cols.appendChild(col);
  }
  els.keyPicker.appendChild(cols);

  const more = document.createElement("button");
  more.type = "button";
  more.className = `chip is-ghost key-more${state.keyPickerMore ? " is-on" : ""}`;
  more.textContent = state.keyPickerMore ? "▴" : "▾";
  more.title = state.keyPickerMore ? t("collapse") : t("more");
  more.setAttribute("aria-label", more.title);
  more.addEventListener("click", (e) => {
    e.stopPropagation();
    state.keyPickerMore = !state.keyPickerMore;
    renderKeyPicker();
  });
  els.keyPicker.appendChild(more);
}

function setKeyHelpOpen(on) {
  state.keyHelpOpen = !!on;
  const hint = els.keySigHint || document.getElementById("key-sig-hint");
  const btn = els.keyHelp || document.getElementById("key-help");
  if (btn) {
    btn.classList.toggle("is-on", state.keyHelpOpen);
    btn.setAttribute("aria-expanded", state.keyHelpOpen ? "true" : "false");
  }
  if (!hint) return;
  if (!state.keyHelpOpen) {
    hint.hidden = true;
    hint.textContent = "";
    return;
  }
  const prefer = keyPreferFlatMode();
  const { kind, notes } = keySignatureNotes(state.fifths, prefer);
  const sig = kind === "none" || !notes.length
    ? "нет знаков"
    : notes.map((n) => {
      const shown = state.germanNotation ? germanDisplayChord(n) : n;
      return shown.replace(/#/g, "♯").replace(/b/g, "♭");
    }).join(" ");
  const keyName = displayKeyName();
  hint.textContent = `${keyName}: ${sig}`;
  hint.hidden = false;
}

function toggleKeyHelp() {
  setKeyHelpOpen(!state.keyHelpOpen);
}

function respellChordsForKey() {
  state.chordEvents = normalizeChordEvents(
    state.chordEvents.map((e) => ({
      at: e.at,
      chord: e.chord && e.chord !== "—" ? spellForKey(e.chord) : e.chord,
    })),
    loopSteps(),
  );
  syncGridChordsFromEvents();
}

function setMetroKey(keyIndex) {
  const idx = Math.max(0, Math.min(KEYS.length - 1, Number(keyIndex) | 0));
  // Только тональность (и якорь Keep). Аккорды/формы не трогаем.
  state.keyIndex = idx;
  state.capoKeepKeyIndex = idx;
  syncKeyFromIndex();
  syncTimeline();
  persist();
  refreshMetroHeader();
  refreshKeyLine();
  refreshStatusStrip();
  syncKeyAccidentalBtn();
  refreshCapoSign();
  refreshMetroRanked();
  refreshGridEditor();
  if (state.flagChord) {
    refreshFingeringDock(state.flagChord);
    refreshMetroFormChips(state.flagChord);
  }
  if (els.chordsOverlay && !els.chordsOverlay.hidden) renderChordsOverlay();
  if (state.keyHelpOpen) setKeyHelpOpen(true);
}

/**
 * Три позиции: умолчание → диезы → бемоли → умолчание.
 * Меняет Key, цепочку, справку и подписи в пикере (модель не трогаем).
 */
function toggleKeyAccidental() {
  if (state.keyPreferFlat == null) state.keyPreferFlat = false;
  else if (state.keyPreferFlat === false) state.keyPreferFlat = true;
  else state.keyPreferFlat = null;

  syncTimeline();
  persist();
  refreshMetroHeader();
  refreshKeyLine();
  refreshStatusStrip();
  syncKeyAccidentalBtn();
  if (state.keyPickerOpen) renderKeyPicker();
  if (state.keyHelpOpen) setKeyHelpOpen(true);
  refreshMetroRanked();
  refreshGridEditor();
  if (state.flagChord) refreshMetroFormChips(state.flagChord);
  if (els.chordsOverlay && !els.chordsOverlay.hidden) renderChordsOverlay();
  if (state.flagChord) refreshFingeringDock(state.flagChord);
}

function syncKeyAccidentalBtn() {
  const btn = els.keyAccidental || document.getElementById("key-accidental");
  if (!btn) return;
  btn.hidden = false;
  const mode = state.keyPreferFlat;
  btn.classList.remove("is-flat", "is-sharp", "is-default");
  if (mode === true) {
    btn.textContent = "♭";
    btn.title = t("accidentalFlats");
    btn.classList.add("is-flat");
  } else if (mode === false) {
    btn.textContent = "♯";
    btn.title = t("accidentalSharps");
    btn.classList.add("is-sharp");
  } else {
    btn.textContent = "♯♭";
    btn.title = t("accidentalDefault");
    btn.classList.add("is-default");
  }
  btn.setAttribute("aria-label", btn.title);
}

function refreshStatusStrip() {
  const song = document.getElementById("status-song");
  const key = document.getElementById("status-key");
  const capo = document.getElementById("status-capo");
  const tuneEl = document.getElementById("status-tuning");
  const bpm = document.getElementById("status-bpm");
  if (song) {
    if (song.tagName === "INPUT") {
      if (document.activeElement !== song) song.value = state.songTitle || untitledTitle();
    } else {
      song.textContent = state.songTitle || untitledTitle();
    }
  }
  if (key) key.textContent = `Key ${displayKeyName()}`;
  if (tuneEl) {
    const t = tuningById(state.tuningId);
    const fmt = t ? formatTuning(t) : "E-A-D-G-B-E";
    const compact = (t?.notes || []).map((n) => String(n).replace("b", "♭").replace("#", "♯")).join("");
    if (state.tuningDisplay === "name") {
      tuneEl.textContent = t?.label || "Standard";
    } else {
      tuneEl.textContent = compact || fmt.replace(/-/g, "");
    }
    tuneEl.title = t ? `${t.label} · ${fmt}` : "Строй";
  }
  if (capo) {
    capo.textContent = state.capo > 0 ? `Capo ${state.capo}` : "Capo 0";
  }
  if (bpm && !(engine.running && state.tempoPoints.length)) {
    putText(bpm.querySelector(".bpm-num"), formatBpm(state.bpm));
  }
  syncSongSaveBtn();
  syncExpandChrome();
}

/** Индекс KEYS по имени (Am, Bm…), с энгармониками. */
function findKeyIndexForName(chordName) {
  if (!chordName || chordName === "—") return -1;
  const aliases = [chordName];
  if (chordName === "G#m") aliases.push("Abm");
  if (chordName === "Abm") aliases.push("G#m");
  aliases.push(transposeChord(chordName, 0, true), transposeChord(chordName, 0, false));
  for (const a of aliases) {
    const i = KEYS.indexOf(a);
    if (i >= 0) return i;
  }
  const minor = isMinorChord(chordName);
  const pc = rootPitchClass(chordName);
  if (pc == null) return -1;
  for (let k = 0; k < KEYS.length; k++) {
    if (isMinorChord(KEYS[k]) !== minor) continue;
    if (rootPitchClass(KEYS[k]) === pc) return k;
  }
  return -1;
}

/**
 * Сдвиг записи и/или Key. Капо не трогает.
 * shapes — формы в сетке; key — тональность как звучит.
 */
function transposeSongBy(delta, { shapes = true, key = true, refresh = true } = {}) {
  if (!delta) return;
  const prefer = keyPreferFlat();
  if (shapes) {
    state.chordEvents = normalizeChordEvents(
      state.chordEvents.map((e) => ({
        at: e.at,
        chord: e.chord && e.chord !== "—" ? transposeChord(e.chord, delta, prefer) : e.chord,
      })),
      loopSteps(),
    );
    if (state.flagChord && state.flagChord !== "—") {
      state.flagChord = transposeChord(state.flagChord, delta, prefer);
    }
  }
  if (key) {
    const nextName = transposeChord(KEYS[state.keyIndex] || "Am", delta, prefer);
    const nextIdx = findKeyIndexForName(nextName);
    if (nextIdx >= 0) {
      state.keyIndex = nextIdx;
      syncKeyFromIndex();
      if (shapes) respellChordsForKey();
    }
  } else if (shapes) {
    respellChordsForKey();
  }
  syncGridChordsFromEvents();
  if (!refresh) return;
  syncTimeline();
  refreshMetroHeader();
  refreshCapoSign();
  refreshGridEditor();
  refreshMetroRanked();
  if (state.flagChord) refreshFingeringDock(state.flagChord);
  persist();
}

/** Подпись галочки: якорь Keep, не «уезжающий» Key при капо с Keep off. */
function keepKeyLabelName() {
  const idx = Math.max(0, Math.min(KEYS.length - 1, state.capoKeepKeyIndex | 0));
  return applyGermanDisplay(formatKeyName(KEYS[idx] || "Am", state.keyPreferFlat));
}

/**
 * Keep key checkbox ↔ capoSign.
 * −→+: запомнить текущий Key в якорь, затем +n forms+key.
 * +→−: формы −n, Key вернуть к якорю (подпись Am остаётся Am при щелчках капо).
 * Снятие Keep — только после OK; Cancel ничего не меняет.
 */
async function setCapoSign(sign) {
  const next = sign === "+" ? "+" : "-";
  if (next === state.capoSign) {
    refreshCapoSign();
    return;
  }
  const n = state.capo | 0;
  if (n <= 0) {
    // Капо 0: только предпочтение; якорь = текущий Key.
    if (next === "+") state.capoKeepKeyIndex = state.keyIndex | 0;
    state.capoSign = next;
    refreshCapoSign();
    persist();
    return;
  }
  if (next === "+") {
    const curName = KEYS[state.keyIndex] || "Am";
    const shifted = transposeChord(curName, n, keyPreferFlat());
    const shiftedIdx = findKeyIndexForName(shifted);
    const newKey = applyGermanDisplay(
      formatKeyName(shiftedIdx >= 0 ? KEYS[shiftedIdx] : shifted, state.keyPreferFlat),
    );
    const ok = await showAppDialog({
      title: t("capoPlusWarnTitle", { newKey }),
      hint: t("capoPlusWarnText"),
      actionLabel: t("dialogConfirm"),
      showCancel: true,
    });
    if (!ok) {
      refreshCapoSign();
      return;
    }
    state.capoKeepKeyIndex = state.keyIndex | 0;
    state.capoSign = "+";
    transposeSongBy(n, { shapes: true, key: true });
    refreshCapoSign();
    return;
  }
  // Включить Keep: Key → якорь, формы на −капо (literal → fretted).
  state.capoSign = "-";
  transposeSongBy(-n, { shapes: true, key: false, refresh: false });
  state.keyIndex = Math.max(0, Math.min(KEYS.length - 1, state.capoKeepKeyIndex | 0));
  syncKeyFromIndex();
  syncGridChordsFromEvents();
  syncTimeline();
  persist();
  refreshMetroHeader();
  refreshKeyLine();
  refreshStatusStrip();
  syncKeyAccidentalBtn();
  refreshCapoSign();
  refreshMetroRanked();
  refreshGridEditor();
  if (state.flagChord) {
    refreshFingeringDock(state.flagChord);
    refreshMetroFormChips(state.flagChord);
  }
  if (els.chordsOverlay && !els.chordsOverlay.hidden) renderChordsOverlay();
}

/** Выбор в пикере — тональность; формы не двигаем. */
function setWorkingKey(keyIndex) {
  setMetroKey(keyIndex);
}

function fretUnit(n) {
  const en = document.documentElement.lang === "en";
  if (en) return n === 1 ? "fret" : "frets";
  const n10 = n % 10;
  const n100 = n % 100;
  if (n10 === 1 && n100 !== 11) return "лад";
  if (n10 >= 2 && n10 <= 4 && (n100 < 12 || n100 > 14)) return "лада";
  return "ладов";
}

function updateNoCapoHint() {
  const el = document.getElementById("no-capo-hint");
  if (!el) return;
  const capo = state.capo | 0;
  const tuning = state.tuningId || "standard";
  const ok = tuning === "standard" || tuning === "dropd" || tuning === "dropc"
    || tuning === "halfdown" || tuning === "fulldown";
  if (capo <= 0 || !ok) {
    el.hidden = true;
    el.textContent = "";
    return;
  }
  const low = tuning === "halfdown" || tuning === "fulldown";
  el.hidden = false;
  el.textContent = t(low ? "noCapoHintLow" : "noCapoHint", { n: capo, unit: fretUnit(capo) });
}

function refreshMetroHeader() {
  els.bpmValue.value = formatBpm(state.bpm);
  els.tempoName.textContent = tempoLabel(state.bpm);
  const shift = tuningShift();
  const capoTag = [
    state.capo > 0 ? `капо ${state.capo}` : "",
    shift === -1 ? "½ вниз" : "",
    shift === -2 ? "1 вниз" : "",
  ].filter(Boolean).join(" · ");
  if (els.metroKey) els.metroKey.textContent = `Key ${displayKeyName()}`;
  syncKeyAccidentalBtn();
  if (els.metroKeyMeta) {
    const named = state.chordEvents
      .filter((e) => e.chord && e.chord !== "—")
      .map((e) => formatChordLabel(e.chord));
    const parts = [capoTag, named.length ? named.join(" – ") : ""].filter(Boolean);
    els.metroKeyMeta.textContent = parts.join(" · ");
    els.metroKeyMeta.hidden = !!state.keyPickerOpen;
  }
  if (state.keyPickerOpen) renderKeyPicker();

  if (els.metroSounding) {
    // Дублирует переводчик/скобки — прячем, чтобы не плодить три намёка.
    els.metroSounding.hidden = true;
    els.metroSounding.textContent = "";
  }
  refreshCapoSign();
  refreshStatusStrip();

  if (els.capoLabel) {
    const tune = shift === -1 ? "½ вниз · как капо −1" : shift === -2 ? "1 вниз · как капо −2" : "";
    const capoBit = state.capo > 0 ? `капо ${state.capo}` : (tune ? "" : t("noCapo"));
    const view = effectiveChordView();
    const viewBit = view === "sounding" ? t("gridSounding") : t("gridShapes");
    els.capoLabel.textContent = [capoBit, tune, viewBit].filter(Boolean).join(" · ");
  }
  const viewLocked = !pitchShiftActive();
  const viewNow = effectiveChordView();
  if (els.capoActions) els.capoActions.hidden = false;
  if (els.capoToShapes) {
    els.capoToShapes.disabled = viewLocked;
    els.capoToShapes.classList.toggle("is-on", !viewLocked && viewNow !== "sounding");
    els.capoToShapes.classList.toggle("is-ghost", viewLocked || viewNow === "sounding");
  }
  if (els.capoToSounding) {
    els.capoToSounding.disabled = viewLocked;
    els.capoToSounding.classList.toggle("is-on", !viewLocked && viewNow === "sounding");
    els.capoToSounding.classList.toggle("is-ghost", viewLocked || viewNow !== "sounding");
  }
  if (els.tuningNotes) {
    const t = tuningById(state.tuningId);
    els.tuningNotes.textContent = `${t.label} · ${formatTuning(t)}`;
  }
  if (els.setupSummary) {
    const tuning = tuningById(state.tuningId);
    const tuneShift = tuningShift();
    const capoPart = state.capo === 0 && tuneShift === 0
      ? t("noCapo")
      : [state.capo > 0 ? `капо ${state.capo}` : "", tuneShift === -1 ? "капо −1" : "", tuneShift === -2 ? "капо −2" : ""].filter(Boolean).join(" · ") || t("noCapo");
    els.setupSummary.textContent = `${capoPart} · ${formatTuning(tuning)}`;
  }
  if (els.manualChordHint) {
    refreshRangeHint();
  }
  updateNoCapoHint();
}

function setCapo(n) {
  // 0…7; цикл 7→0 задаёт вызывающий код (тап в шапке)
  const next = Math.max(0, Math.min(7, n | 0));
  if (next === state.capo) return;
  const prev = state.capo | 0;
  const deltaCapo = next - prev;
  const sign = state.capoSign === "+" ? "+" : "-";
  state.capo = next;
  if (sign === "+") {
    // «+»: формы на месте, Key вверх/вниз на Δ
    if (deltaCapo) transposeSongBy(deltaCapo, { shapes: false, key: true, refresh: false });
  } else {
    // «−»: формы вниз на Δ, Key не трогаем
    if (deltaCapo) transposeSongBy(-deltaCapo, { shapes: true, key: false, refresh: false });
  }
  // При капо 0 галочку скрываем, но capoSign в state не сбрасываем.
  refreshCapoRow();
  refreshCapoSign();
  syncTimeline();
  refreshMetroHeader();
  refreshGridEditor();
  refreshMetroRanked();
  if (state.flagChord) refreshFingeringDock(state.flagChord);
  // Редактор: базовый лад пересчитывается относительно нового капо
  if (els.fingeringEditor && !els.fingeringEditor.hidden && state.flagChord) {
    if (els.fingeringBase) {
      els.fingeringBase.value = String(toEditorFingering(getFingering(state.flagChord)).base);
    }
    redrawFingeringEditor();
  }
  if (els.chordsOverlay && !els.chordsOverlay.hidden) renderChordsOverlay();
  persist();
  // Ступени пересчитываются в syncTimeline → romansMap
}

function refreshCapoSign() {
  const host = document.getElementById("capo-keep-key");
  const check = document.getElementById("capo-keep-key-check");
  const label = document.getElementById("capo-keep-key-label");
  // Всегда видна — можно заранее выбрать режим при капо 0.
  if (host) host.hidden = false;
  // Keep on: якорь = текущий Key (на случай внешних сдвигов Key с капо).
  if (state.capoSign !== "+") {
    state.capoKeepKeyIndex = state.keyIndex | 0;
  }
  if (label) {
    label.textContent = t("keepKey", { key: keepKeyLabelName() });
    host?.setAttribute("title", t("keepKeyTitle"));
  }
  if (check) {
    // Keep on = capoSign "-"; checked mirrors that.
    check.checked = state.capoSign !== "+";
  }
  refreshCapoTranslator();
}

/** Тональность форм (Key − капо/детюн). */
function getShapeKeyName() {
  return applyGermanDisplay(formatKeyName(KEYS[shapeKeyIndex()] || "Am", shapePreferFlatMode()));
}

/** Звучащая / отображаемая Key на экране. */
function getConcertKeyName() {
  return displayKeyName();
}

function getSoundingKeyName() {
  return getConcertKeyName();
}

function refreshCapoTranslator() {
  const el = document.getElementById("capo-translator");
  if (!el) return;
  if (!pitchShiftActive()) {
    el.hidden = true;
    el.textContent = "";
    return;
  }
  const capo = state.capo | 0;
  const shift = tuningShift();
  const bits = [];
  if (capo > 0) bits.push(t("capoN", { n: capo }));
  if (shift === -1) bits.push("½ вниз");
  if (shift === -2) bits.push("1 вниз");
  bits.push(`Key ${getConcertKeyName()}`);
  bits.push(`${t("shapesShort")}: ${getShapeKeyName()}`);
  bits.push(`${t("soundsShort")}: ${getSoundingKeyName()}`);
  el.hidden = false;
  el.textContent = bits.join(" · ");
}

function refreshCapoRow() {
  if (!els.capoRow) return;
  els.capoRow.innerHTML = "";
  // −1/−2 детюна в ряд не выводим — только физический капо 0…7.
  for (let n = 0; n <= 7; n++) {
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = `chip${state.capo === n ? " is-on" : ""}`;
    chip.textContent = n === 0 ? "0" : String(n);
    chip.title = n === 0 ? t("noCapo") : `Capo ${n}`;
    chip.addEventListener("click", () => setCapo(n));
    els.capoRow.appendChild(chip);
  }
  refreshCapoSign();
}

function setChordView(view) {
  if (!pitchShiftActive()) return;
  state.chordView = view === "sounding" ? "sounding" : "shapes";
  // Только вид сетки: запись и Key (звучание) не трогаем.
  syncTimeline();
  refreshMetroHeader();
  refreshCapoRow();
  refreshGridEditor();
  refreshMetroRanked();
  refreshFingeringDock(state.flagChord);
  if (els.chordsOverlay && !els.chordsOverlay.hidden) renderChordsOverlay();
  persist();
}

let strokeOptCtx = null;
let chordHoldCtx = null;
/** Session clipboard for chord-block copy/paste (not persisted). */
let chordClipboard = null;
let appToastTimer = null;

function closeStrokeOptMenu() {
  strokeOptCtx = null;
  const menu = document.getElementById("stroke-opt-menu");
  const vol = document.getElementById("stroke-vol");
  if (vol) vol.hidden = true;
  if (menu) menu.hidden = true;
}

function placeFloatingMenu(menu, anchor, clientX, clientY) {
  if (!menu) return;
  const pad = 8;
  const gap = 6;
  const mw = menu.offsetWidth || 160;
  const mh = menu.offsetHeight || 140;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const safeTop = pad + (Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--safe-top")) || 0);
  const box = anchor && Number.isFinite(anchor.left) ? anchor : null;
  let left;
  let top;
  if (box) {
    const spaceRight = vw - pad - box.right - gap;
    const spaceLeft = box.left - gap - pad;
    left = spaceRight >= mw || spaceRight >= spaceLeft ? box.right + gap : box.left - gap - mw;
    top = box.top;
  } else {
    left = (clientX || 0) + 12;
    top = (clientY || 0);
  }
  left = Math.max(pad, Math.min(left, vw - mw - pad));
  if (top + mh > vh - pad) top = vh - pad - mh;
  if (top < safeTop) top = safeTop;
  menu.style.left = `${left}px`;
  menu.style.top = `${top}px`;
}

function placeStrokeOptMenu(anchor, clientX, clientY) {
  placeFloatingMenu(document.getElementById("stroke-opt-menu"), anchor, clientX, clientY);
}

function showAppToast(text, ms = 2000) {
  const el = document.getElementById("app-toast");
  if (!el) return;
  el.textContent = text || "";
  el.hidden = !text;
  if (appToastTimer) clearTimeout(appToastTimer);
  if (!text) return;
  appToastTimer = setTimeout(() => {
    appToastTimer = null;
    el.hidden = true;
    el.textContent = "";
  }, Math.max(600, ms | 0));
}

function closeChordHoldMenu() {
  chordHoldCtx = null;
  const menu = document.getElementById("chord-hold-menu");
  if (menu) menu.hidden = true;
  // May be absent if opened without pushUiLayer (preferred); safe no-op.
  popUiLayer("chord-hold", true);
}

function chordBlockAt(at) {
  const events = state.chordEvents || [];
  const loop = loopSteps();
  const idx = events.findIndex((e) => e.at === at);
  if (idx < 0) return null;
  const start = events[idx].at | 0;
  const end = idx + 1 < events.length ? events[idx + 1].at | 0 : loop;
  return {
    idx,
    start,
    end,
    len: Math.max(0, end - start),
    chord: events[idx].chord,
  };
}

function touchBarPatternsLocal() {
  syncBarPatternsLength();
  syncBarDynamicsLength();
  state.patternsLinked = false;
}

function readStepChar(abs) {
  const spb = stepsPerBar();
  const bar = Math.floor(abs / spb);
  const step = abs % spb;
  syncBarPatternsLength();
  const pat = forMeter(state.barPatterns[bar] || state.pattern, state.beats, state.subdiv);
  return pat[step] || "-";
}

function writeStepChar(abs, ch) {
  touchBarPatternsLocal();
  const spb = stepsPerBar();
  const bar = Math.floor(abs / spb);
  const step = abs % spb;
  if (bar < 0 || bar >= state.barCount || step < 0 || step >= spb) return;
  const chars = forMeter(state.barPatterns[bar] || state.pattern, state.beats, state.subdiv).split("");
  chars[step] = ch || "-";
  state.barPatterns[bar] = chars.join("");
  if (bar === 0) state.pattern = state.barPatterns[0];
}

function readStepDyn(abs) {
  const spb = stepsPerBar();
  const bar = Math.floor(abs / spb);
  const step = abs % spb;
  syncBarDynamicsLength();
  const row = state.barDynamics?.[bar];
  return row ? row[step] : null;
}

function writeStepDyn(abs, value) {
  touchBarPatternsLocal();
  const spb = stepsPerBar();
  const bar = Math.floor(abs / spb);
  const step = abs % spb;
  if (bar < 0 || bar >= state.barCount || step < 0 || step >= spb) return;
  const row = state.barDynamics[bar].slice();
  row[step] = value == null ? null : value;
  state.barDynamics[bar] = row;
  if (bar === 0) state.dynamics = row.slice();
}

function snapshotChordBlock(at) {
  const block = chordBlockAt(at);
  if (!block || block.len <= 0) return null;
  const { start, end, len, chord } = block;
  const stepChars = [];
  const stepDyn = [];
  for (let abs = start; abs < end; abs++) {
    stepChars.push(readStepChar(abs));
    stepDyn.push(readStepDyn(abs));
  }
  const loop = loopSteps();
  const drums = normalizeDrumList(state.drumsByStep, loop)
    .filter((d) => d.at >= start && d.at < end)
    .map((d) => ({ at: d.at - start, inst: d.inst }));
  const fx = normalizeFxList(state.fxByStep, loop)
    .filter((f) => f.at < end && f.end > start)
    .map((f) => {
      const entry = {
        at: Math.max(f.at, start) - start,
        end: Math.min(f.end, end) - start,
        fxId: f.fxId,
      };
      if (f.fxId === "strings" && Array.isArray(f.strings)) entry.strings = f.strings.slice();
      return entry;
    })
    .filter((f) => f.end > f.at);
  return {
    chord,
    start,
    end,
    len,
    stepChars: stepChars.join(""),
    stepDyn: stepDyn.slice(),
    drums,
    fx,
  };
}

function writeChordBlockContent(start, snap, len) {
  const origin = start | 0;
  const span = len | 0;
  if (!snap || span <= 0 || !Number.isFinite(origin) || origin < 0) return;
  const n = Math.min(span, snap.len | 0);
  for (let i = 0; i < span; i++) {
    const abs = origin + i;
    if (i < n) {
      writeStepChar(abs, snap.stepChars[i] || "-");
      writeStepDyn(abs, snap.stepDyn?.[i]);
    } else {
      writeStepChar(abs, "-");
      writeStepDyn(abs, null);
    }
  }
  const loop = loopSteps();
  const end = origin + span;
  const keepDrums = normalizeDrumList(state.drumsByStep, loop)
    .filter((d) => d.at < origin || d.at >= end);
  const addDrums = (snap.drums || [])
    .map((d) => ({ at: origin + (d.at | 0), inst: d.inst }))
    .filter((d) => d.at >= origin && d.at < end);
  state.drumsByStep = normalizeDrumList([...keepDrums, ...addDrums], loop);
  if (addDrums.length) markDrumsCustom();

  const keepFx = normalizeFxList(state.fxByStep, loop)
    .filter((f) => f.end <= origin || f.at >= end);
  const addFx = (snap.fx || [])
    .map((f) => {
      const entry = {
        at: origin + (f.at | 0),
        end: origin + (f.end | 0),
        fxId: f.fxId,
      };
      if (f.fxId === "strings" && Array.isArray(f.strings)) entry.strings = f.strings.slice();
      return entry;
    })
    .filter((f) => f.at >= origin && f.end <= end && f.end > f.at);
  state.fxByStep = normalizeFxList([...keepFx, ...addFx], loop);
}

function refreshAfterChordBlockEdit(selectAt) {
  state.chordEvents = normalizeChordEvents(state.chordEvents, loopSteps());
  syncGridChordsFromEvents();
  if (selectAt != null && selectAt >= 0 && state.chordEvents.some((e) => e.at === selectAt)) {
    state.selectedChordAt = selectAt;
    const ev = state.chordEvents.find((e) => e.at === selectAt);
    state.flagChord = ev && ev.chord && ev.chord !== "—" ? ev.chord : null;
    strum.setSelected(selectAt);
    if (state.flagChord) updateChordFlagForEvent(ev);
    else refreshFingeringDock(null);
    armRangeStart(selectAt);
  }
  syncStrumPatterns();
  syncTimeline();
  refreshGridEditor();
  refreshMetroHeader();
  refreshMetroRanked();
  persistDrums();
  persist();
  syncEngine();
  syncChordDelete();
  if (strum) strum.draw();
}

function copyChordBlock(at) {
  const snap = snapshotChordBlock(at);
  if (!snap || !snap.chord || snap.chord === "—") return false;
  // Detach from live state so later edits don't mutate the clipboard.
  chordClipboard = {
    chord: snap.chord,
    len: snap.len,
    stepChars: String(snap.stepChars || ""),
    stepDyn: Array.isArray(snap.stepDyn) ? snap.stepDyn.slice() : [],
    drums: (snap.drums || []).map((d) => ({ at: d.at | 0, inst: d.inst })),
    fx: (snap.fx || []).map((f) => {
      const entry = { at: f.at | 0, end: f.end | 0, fxId: f.fxId };
      if (f.fxId === "strings" && Array.isArray(f.strings)) entry.strings = f.strings.slice();
      return entry;
    }),
  };
  showAppToast(t("chordHoldCopied"), 2000);
  return true;
}

function pasteChordBlock(at) {
  if (!chordClipboard) return false;
  const block = chordBlockAt(at);
  // Paste only into the held chord's span [start, end) — never the whole song
  // unless that span is the song (single chord event).
  if (!block || block.len <= 0) return false;
  const targetAt = block.start | 0;
  state.chordEvents = state.chordEvents.map((e) =>
    e.at === targetAt ? { at: e.at, chord: chordClipboard.chord } : e
  );
  writeChordBlockContent(block.start, chordClipboard, block.len);
  refreshAfterChordBlockEdit(targetAt);
  return true;
}

function clearChordBlockFull(at) {
  const block = chordBlockAt(at);
  if (!block || block.len <= 0) return false;
  const empty = {
    chord: "—",
    len: block.len,
    stepChars: "-".repeat(block.len),
    stepDyn: Array(block.len).fill(null),
    drums: [],
    fx: [],
  };
  const targetAt = block.start | 0;
  state.chordEvents = state.chordEvents.map((e) =>
    e.at === targetAt ? { at: e.at, chord: "—" } : e
  );
  writeChordBlockContent(block.start, empty, block.len);
  state.flagChord = null;
  refreshFingeringDock(null);
  cancelManualEdit();
  refreshAfterChordBlockEdit(targetAt);
  return true;
}

function moveChordBlock(at, dir) {
  const block = chordBlockAt(at);
  if (!block) return false;
  const otherIdx = block.idx + (dir < 0 ? -1 : 1);
  const events = state.chordEvents;
  if (otherIdx < 0 || otherIdx >= events.length) return false;
  const i = Math.min(block.idx, otherIdx);
  const aAt = events[i].at | 0;
  const bAt = events[i + 1].at | 0;
  const a = snapshotChordBlock(aAt);
  const b = snapshotChordBlock(bAt);
  if (!a || !b || a.len <= 0 || b.len <= 0) return false;
  // Use event `at` (snapshot.start) — never rely on a missing field.
  const start = a.start | 0;
  if (start !== aAt) return false;
  const newBAt = start;
  const newAAt = start + (b.len | 0);
  const nextEvents = events.slice();
  nextEvents[i] = { at: newBAt, chord: b.chord };
  nextEvents[i + 1] = { at: newAAt, chord: a.chord };
  state.chordEvents = normalizeChordEvents(nextEvents, loopSteps());
  // Wipe combined range then write B then A
  const combinedLen = (a.len | 0) + (b.len | 0);
  const blank = {
    chord: "—",
    len: combinedLen,
    stepChars: "-".repeat(combinedLen),
    stepDyn: Array(combinedLen).fill(null),
    drums: [],
    fx: [],
  };
  writeChordBlockContent(start, blank, combinedLen);
  writeChordBlockContent(newBAt, b, b.len);
  writeChordBlockContent(newAAt, a, a.len);
  // Pair is [a,b] at indices i,i+1. Moving the later block up → lands at newBAt;
  // moving the earlier block down → lands at newAAt.
  const movedAt = block.idx === i ? newAAt : newBAt;
  refreshAfterChordBlockEdit(movedAt);
  return true;
}

/** Ignore the ghost click that can land on the menu when the hold finger lifts. */
let chordHoldIgnoreUntil = 0;
let chordHoldActionLock = false;

function openChordHoldMenu(info) {
  const menu = document.getElementById("chord-hold-menu");
  if (!menu) return;
  const at = typeof info === "number" ? info : info?.at;
  if (at == null || at < 0) return;
  const block = chordBlockAt(at);
  if (!block) return;
  closeStrokeOptMenu();
  chordHoldCtx = {
    at: block.start | 0,
    clientX: info?.clientX,
    clientY: info?.clientY,
    anchor: info?.anchor,
  };
  const empty = !block.chord || block.chord === "—";
  const copyBtn = menu.querySelector('[data-chord-hold="copy"]');
  const pasteBtn = menu.querySelector('[data-chord-hold="paste"]');
  const upBtn = menu.querySelector('[data-chord-hold="up"]');
  const downBtn = menu.querySelector('[data-chord-hold="down"]');
  const clearBtn = menu.querySelector('[data-chord-hold="clear"]');
  if (copyBtn) {
    copyBtn.hidden = empty;
    copyBtn.disabled = empty;
  }
  if (pasteBtn) {
    pasteBtn.hidden = !chordClipboard;
    pasteBtn.disabled = !chordClipboard;
  }
  if (upBtn) {
    upBtn.disabled = block.idx <= 0;
  }
  if (downBtn) {
    downBtn.disabled = block.idx >= (state.chordEvents?.length || 0) - 1;
  }
  if (clearBtn) {
    clearBtn.hidden = empty;
    clearBtn.disabled = empty;
  }
  const canUp = block.idx > 0;
  const canDown = block.idx < (state.chordEvents?.length || 0) - 1;
  if (empty && !chordClipboard && !canUp && !canDown) {
    chordHoldCtx = null;
    return;
  }
  // Same as stroke-opt: transient menu, no history.pushState mid-gesture
  // (pushState during hold was cancelling the pointer on some WebViews).
  chordHoldIgnoreUntil = performance.now() + 450;
  chordHoldActionLock = false;
  menu.hidden = false;
  placeFloatingMenu(menu, chordHoldCtx.anchor, chordHoldCtx.clientX, chordHoldCtx.clientY);
}

function runChordHoldAction(action, at) {
  if (action === "copy") copyChordBlock(at);
  else if (action === "paste") pasteChordBlock(at);
  else if (action === "up") moveChordBlock(at, -1);
  else if (action === "down") moveChordBlock(at, 1);
  else if (action === "clear") clearChordBlockFull(at);
}

function openStrokeOptMenu({ bar, step, char, clientX, clientY, anchor }) {
  const menu = document.getElementById("stroke-opt-menu");
  if (!menu) return;
  closeChordHoldMenu();
  strokeOptCtx = { bar, step, char, clientX, clientY, anchor };
  const sounding = isSounding(char);
  const muteBtn = menu.querySelector('[data-stroke-opt="mute"]');
  if (muteBtn) {
    muteBtn.hidden = !sounding;
    muteBtn.classList.toggle("is-on", isMutedStep(char));
  }
  const pmBtn = menu.querySelector('[data-stroke-opt="pm"]');
  if (pmBtn) {
    pmBtn.hidden = !sounding;
    pmBtn.classList.toggle("is-on", isPalmStep(char));
  }
  const graceBtn = menu.querySelector('[data-stroke-opt="grace"]');
  if (graceBtn) graceBtn.classList.toggle("is-on", isPairStep(char));
  const waveBtn = menu.querySelector('[data-stroke-opt="wave"]');
  if (waveBtn) {
    waveBtn.hidden = !sounding;
    waveBtn.classList.toggle("is-on", char === "~" || char === "W" || char === "w" || char === "V" || char === "v");
  }
  const flipBtn = menu.querySelector('[data-stroke-opt="flip"]');
  if (flipBtn) {
    const base = stripPair(char);
    const canFlip = sounding && (base === "D" || base === "U" || base === "M" || base === "m" || base === "W" || base === "w" || base === "V" || base === "v" || base === "~" || base === "H" || base === "h");
    flipBtn.hidden = !canFlip;
    flipBtn.disabled = !canFlip;
  }
  const volBtn = menu.querySelector('[data-stroke-opt="volume"]');
  const vol = document.getElementById("stroke-vol");
  if (volBtn) volBtn.hidden = !sounding;
  if (vol) vol.hidden = true;
  if (sounding) syncStrokeVolumeSlider();
  menu.hidden = false;
  placeStrokeOptMenu(anchor, clientX, clientY);
}

function syncStrokeVolumeSlider() {
  if (!strokeOptCtx) return;
  const range = document.getElementById("stroke-vol-range");
  const label = document.getElementById("stroke-vol-value");
  const n = cellDynamics(strokeOptCtx.bar, strokeOptCtx.step);
  if (range) range.value = String(n);
  if (label) label.textContent = String(n);
}

function refreshTuningRow() {
  if (!els.tuningRow) return;
  els.tuningRow.innerHTML = "";
  for (const t of TUNINGS) {
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = `chip${state.tuningId === t.id ? " is-on" : ""}`;
    chip.textContent = t.label;
    chip.title = formatTuning(t);
    chip.addEventListener("click", (e) => {
      e.stopPropagation();
      state.tuningId = t.id;
      // Смена строя: по умолчанию «Как звучит» — ступени совпадают с Key, меньше сбоев.
      state.chordView = "sounding";
      // Откладываем перерисовку — иначе click «проваливается» в оверлей вкладки
      requestAnimationFrame(() => {
        refreshTuningRow();
        refreshCapoRow();
        syncTimeline();
        refreshMetroHeader();
        refreshGridEditor();
        refreshMetroRanked();
        refreshFingeringDock(state.flagChord);
        persist();
      });
    });
    els.tuningRow.appendChild(chip);
  }
}

function makeMeterChip(b, { inMore = false } = {}) {
  const chip = document.createElement("button");
  chip.type = "button";
  chip.className = `chip${b === state.beats ? " is-on" : ""}`;
  chip.textContent = meterLabel(b);
  chip.title = meterLabel(b);
  chip.addEventListener("click", () => {
    void requestMeter(b, state.subdiv).then((ok) => {
      if (ok && inMore) setMeterPickerOpen(false);
    });
  });
  return chip;
}

/** Свёрнутый ряд: выбранный размер и два обычных. Редкий размер занимает место 6/8. */
function collapsedMeters() {
  if (BEATS_PRIMARY.includes(state.beats)) return BEATS_PRIMARY;
  return [BEATS_PRIMARY[0], BEATS_PRIMARY[1], state.beats];
}

function setMeterPickerOpen(on) {
  if (on && state.keyPickerOpen) setKeyPickerOpen(false);
  state.meterPickerOpen = !!on;
  if (els.meterPicker) els.meterPicker.hidden = !state.meterPickerOpen;
  if (els.meterMore) {
    els.meterMore.classList.toggle("is-on", !!state.meterPickerOpen);
    els.meterMore.setAttribute("aria-expanded", state.meterPickerOpen ? "true" : "false");
    els.meterMore.textContent = state.meterPickerOpen ? "▴" : "▾";
    els.meterMore.title = state.meterPickerOpen ? t("collapse") : t("otherMeters");
  }
  if (state.meterPickerOpen) renderMeterPicker();
  fitTabPopover();
}

function renderMeterPicker() {
  if (!els.meterPicker) return;
  const shown = new Set(collapsedMeters());
  els.meterPicker.innerHTML = "";
  for (const b of BEATS) {
    if (shown.has(b)) continue;
    els.meterPicker.appendChild(makeMeterChip(b, { inMore: true }));
  }
}

function refreshMeters() {
  if (!els.meterRow) return;
  els.meterRow.innerHTML = "";
  for (const b of collapsedMeters()) {
    els.meterRow.appendChild(makeMeterChip(b));
  }
  if (els.meterMore) {
    els.meterMore.classList.toggle("is-on", !!state.meterPickerOpen);
  }
  if (state.meterPickerOpen) renderMeterPicker();
  syncSubdivCycleUi();
}

/** Normalize beats/subdiv the same way setMeter will apply (incl. ≤32 steps/bar). */
function resolveMeter(beats, subdiv) {
  let b = BEATS.includes(beats) ? beats : 4;
  let s = normalizeSubdiv(subdiv);
  while (b * s > 32 && s > 1) {
    s = s === 8 ? 4 : s === 4 ? 2 : 1;
  }
  return { beats: b, subdiv: s };
}

function meterSnapshotForLoss() {
  const patterns = [];
  if (!state.patternsLinked && Array.isArray(state.barPatterns) && state.barPatterns.length) {
    for (const p of state.barPatterns) patterns.push(p || state.pattern || "");
  } else {
    patterns.push(state.pattern || "");
  }
  const dynamicsRows = [];
  if (!state.patternsLinked && Array.isArray(state.barDynamics) && state.barDynamics.length) {
    for (const row of state.barDynamics) dynamicsRows.push(row);
  } else if (Array.isArray(state.dynamics)) {
    dynamicsRows.push(state.dynamics);
  }
  return { patterns, dynamicsRows, beats: state.beats, fromSub: normalizeSubdiv(state.subdiv) };
}

function wouldLoseCurrentMeterTo(toSub) {
  const snap = meterSnapshotForLoss();
  return wouldLoseMeterDataOnCoarser({
    patterns: snap.patterns,
    dynamicsRows: snap.dynamicsRows,
    beats: snap.beats,
    fromSub: snap.fromSub,
    toSub,
  });
}

/** Largest candidate < fromSub that resolveMeter keeps as-is and does not lose data. */
function findSafeCoarserSubdiv(fromSub, beats) {
  const from = normalizeSubdiv(fromSub);
  for (const cand of [4, 2, 1]) {
    if (cand >= from) continue;
    const eff = resolveMeter(beats, cand);
    if (eff.beats !== beats || eff.subdiv !== cand) continue;
    if (wouldLoseCurrentMeterTo(cand)) continue;
    return cand;
  }
  return null;
}

function subdivGridLabel(subdiv) {
  const s = normalizeSubdiv(subdiv);
  if (s === 1) return t("subdivGridQ");
  if (s === 2) return t("subdivGridE");
  if (s === 4) return t("subdivGridS");
  return t("subdivGridT");
}

let meterChangeBusy = false;

/**
 * UI entry for meter/subdiv changes. Warns before coarsening that would drop
 * strokes/dynamics; offers a safe coarser grid when possible.
 */
async function requestMeter(beats, subdiv) {
  if (meterChangeBusy) return false;
  meterChangeBusy = true;
  try {
    const applyResolved = (resolved) => {
      setMeter(resolved.beats, resolved.subdiv);
      return true;
    };

    const planOnce = () => {
      const current = resolveMeter(state.beats, state.subdiv);
      const target = resolveMeter(beats, subdiv);
      if (target.beats === current.beats && target.subdiv === current.subdiv) {
        return { kind: "noop" };
      }
      // Beats change (and any clamp it causes) is out of scope for this warning.
      if (target.beats !== current.beats) {
        return { kind: "apply", resolved: target };
      }
      if (target.subdiv >= current.subdiv) {
        return { kind: "apply", resolved: target };
      }
      if (!wouldLoseCurrentMeterTo(target.subdiv)) {
        return { kind: "apply", resolved: target };
      }
      const safe = findSafeCoarserSubdiv(current.subdiv, current.beats);
      return { kind: "warn", current, target, safe };
    };

    let plan = planOnce();
    if (plan.kind === "noop") return false;
    if (plan.kind === "apply") return applyResolved(plan.resolved);

    const dlg = plan.safe != null
      ? await showAppDialog({
        title: t("subdivLossTitle"),
        hint: t("subdivLossHint"),
        actionLabel: t("subdivGoSafe", { grid: subdivGridLabel(plan.safe) }),
        secondaryLabel: t("subdivForceAnyway", { grid: subdivGridLabel(plan.target.subdiv) }),
        showCancel: true,
      })
      : await showAppDialog({
        title: t("subdivLossTitle"),
        hint: t("subdivLossHint"),
        actionLabel: t("subdivKeepGrid"),
        secondaryLabel: t("subdivForceLoss"),
        showCancel: false,
      });

    // Re-validate: pattern/dynamics may have changed while the dialog was open.
    plan = planOnce();
    if (plan.kind === "noop") return false;
    if (plan.kind === "apply") return applyResolved(plan.resolved);

    if (plan.safe != null) {
      if (dlg === true) return applyResolved(resolveMeter(plan.current.beats, plan.safe));
      if (dlg === "discard") return applyResolved(plan.target);
      return false;
    }
    // No safe grid: primary = keep; secondary = force loss.
    if (dlg === "discard") return applyResolved(plan.target);
    return false;
  } finally {
    meterChangeBusy = false;
  }
}

function setMeter(beats, subdiv) {
  const oldSpb = stepsPerBar();
  const resolved = resolveMeter(beats, subdiv);
  state.beats = resolved.beats;
  state.subdiv = resolved.subdiv;
  if (isAllRests(state.pattern)) {
    state.pattern = alternatePattern(state.beats, state.subdiv);
  } else {
    state.pattern = forMeter(state.pattern, state.beats, state.subdiv);
  }
  if (state.barPatterns) {
    state.barPatterns = state.barPatterns.map((p) => forMeter(p || state.pattern, state.beats, state.subdiv));
  }
  state.dynamics = remapStepValues(state.dynamics, state.beats, state.subdiv);
  if (state.barDynamics) {
    state.barDynamics = state.barDynamics.map((row) => remapStepValues(row, state.beats, state.subdiv));
  }
  const newSpb = stepsPerBar();
  state.chordEvents = remapChordEvents(state.chordEvents, oldSpb, newSpb, state.barCount);
  syncGridChordsFromEvents();
  syncStrumPatterns();
  syncTimeline();
  refitDrums(oldSpb, newSpb);
  refreshMeters();
  refreshGridEditor();
  persist();
  syncEngine();
}

/** Второе нажатие ↓↑ добивает пустые клетки тем шаблоном, что уже стоит на ударах. */
let altFillPending = false;

const STROKE_DIR = { D: "U", U: "D", M: "m", m: "M", W: "w", w: "W", V: "v", v: "V", H: "h", h: "H" };

function patternRows() {
  if (!state.patternsLinked && Array.isArray(state.barPatterns) && state.barPatterns.length) {
    return state.barPatterns;
  }
  return [state.pattern || ""];
}

function rowHasEmpty(pattern) {
  return (pattern || "").includes("-");
}

function rowHasStroke(pattern) {
  return /[DUMmWwVvPpQqRrSsHh:~]/.test(pattern || "");
}

/** Направление уже стоящего удара → D или U шаблона. Пустая клетка и арпеджиато не трогаются. */
function setStrokeDirection(ch, want) {
  if (!ch || ch === "-" || ch === "~") return ch;
  const paired = isPairStep(ch);
  let base = stripPair(ch);
  const down = "DMWVH".includes(base);
  const up = "Umwvh".includes(base);
  if (!down && !up) return ch;
  if ((want === "D" && down) || (want === "U" && up)) return ch;
  base = STROKE_DIR[base] || base;
  return paired ? withPair(base, true) : base;
}

function remapStrokesToTemplate(pattern, template) {
  const n = template.length;
  const src = (pattern || "").padEnd(n, "-").slice(0, n);
  let out = "";
  for (let i = 0; i < n; i++) out += setStrokeDirection(src[i], template[i]);
  return out;
}

function applyPattern(next) {
  altFillPending = false;
  state.pattern = next;
  if (state.patternsLinked) {
    state.barPatterns = null;
  } else {
    syncBarPatternsLength();
    state.barPatterns = state.barPatterns.map(() => next);
  }
  syncStrumPatterns();
  persist();
  syncEngine();
}

const TAP_WITH_MUSIC_HINT = () => t("tapWithMusicHint");

function syncTapWithMusicUi() {
  if (els.tapWithMusic) els.tapWithMusic.checked = !!state.tapWithMusic;
  if (rhythmTap?.active) return;
  const hint = $("rhythm-tap-hint");
  if (!hint) return;
  if (state.tapWithMusic) {
    hint.hidden = false;
    hint.textContent = TAP_WITH_MUSIC_HINT();
  } else {
    const msg = TAP_WITH_MUSIC_HINT();
    if (hint.textContent === msg || !hint.textContent) {
      hint.hidden = true;
      hint.textContent = "";
    }
  }
}

function syncTapOneBarUi() {
  if (els.tapOneBar) els.tapOneBar.checked = !!state.tapOneBar;
}

function setTapWithMusic(on) {
  state.tapWithMusic = !!on;
  if (rhythmTap?.active) {
    rhythmTap.free = !!on;
    if (on) {
      // Галка вкл. во время протапа — стоп уже запланированных щелчков
      clearTimeout(rhythmTap.timer);
      rhythmTap.timer = null;
      try { engine.cancelPendingAudio(); } catch { /* ignore */ }
    } else if (!rhythmTap.timer) {
      if (!rhythmTap.originSet && engine.ctx) {
        rhythmTap.audioStart = engine.ctx.currentTime + 0.08;
        rhythmTap.originSet = true;
        rhythmTap.nextClickTime = rhythmTap.audioStart;
      }
      scheduleRhythmGuide();
      startRhythmPlayhead();
    }
  }
  syncTapWithMusicUi();
  syncMetronomeSilence();
  persist();
}

const TAP_ONE_BAR_HINT_KEY = "metro-tap-one-bar-hint-hidden";
let tapOneBarBusy = false;

async function confirmTapOneBarReplace(targetBar) {
  if (isAllRests(patternStringForBar(targetBar))) return true;
  if (store.load(TAP_ONE_BAR_HINT_KEY, false) === true) return true;
  return showDontShowAgainHint({
    storageKey: TAP_ONE_BAR_HINT_KEY,
    title: t("tapOneBarWarnTitle"),
    text: t("tapOneBarWarnText"),
    showCancel: true,
  });
}

function enableRhythmTapOneBar(rt, targetBar) {
  if (!rt?.active) return;
  const barLen = Math.max(1, rt.barLen || stepsPerBar());
  rt.oneBar = true;
  rt.targetBar = Math.max(0, Math.min(Math.max(1, state.barCount) - 1, targetBar | 0));
  rt.wrote = false;
  rt.buf = "-".repeat(barLen);
}

async function setTapOneBar(on) {
  if (tapOneBarBusy) return;
  if (!on) {
    state.tapOneBar = false;
    if (rhythmTap?.active) rhythmTap.oneBar = false;
    syncTapOneBarUi();
    persist();
    return;
  }

  if (rhythmTap?.active) {
    const targetBar = targetBarFromSelectedChord();
    if (targetBar < 0) {
      syncTapOneBarUi();
      return;
    }
    tapOneBarBusy = true;
    try {
      const ok = await confirmTapOneBarReplace(targetBar);
      if (!ok) {
        syncTapOneBarUi();
        return;
      }
      state.tapOneBar = true;
      enableRhythmTapOneBar(rhythmTap, targetBar);
      syncTapOneBarUi();
      persist();
    } finally {
      tapOneBarBusy = false;
    }
    return;
  }

  state.tapOneBar = true;
  syncTapOneBarUi();
  persist();
}

/**
 * Looping tap-rhythm on the Ритм tab (never the BPM overlay).
 * Guided: wood clicks on downbeats until Готово or Tap ритм again.
 * «Под музыку»: no guide clicks; the first human tap is beat 1.
 */
async function startTapRhythm() {
  const hint = $("rhythm-tap-hint");
  const btn = $("pattern-tap-rhythm");
  if (rhythmTap?.active) {
    commitTapRhythm();
    return;
  }
  // Актуализировать галочки до старта
  if (els.tapWithMusic) state.tapWithMusic = !!els.tapWithMusic.checked;
  if (els.tapOneBar) state.tapOneBar = !!els.tapOneBar.checked;

  const oneBar = !!state.tapOneBar;
  let targetBar = 0;
  if (oneBar) {
    targetBar = targetBarFromSelectedChord();
    if (targetBar < 0) {
      await showAppDialog({
        title: t("tapOneBarNeedChordTitle"),
        hint: t("tapOneBarNeedChord"),
        actionLabel: t("drumHintOk"),
        showCancel: false,
      });
      return;
    }
    const okReplace = await confirmTapOneBarReplace(targetBar);
    if (!okReplace) return;
  } else if (!isAllRests(state.pattern)) {
    const ok = await showAppDialog({
      title: t("tapRhythmClearTitle"),
      hint: t("tapRhythmClearHint"),
      actionLabel: t("tapRhythmClearAction"),
    });
    if (!ok) return;
  }
  if (engine.running) engine.stop();
  els.startStop.textContent = t("start");
  els.startStop.classList.remove("is-running");

  const barLen = Math.max(1, clearPattern(state.beats, state.subdiv).length);
  if (!oneBar) applyPattern("-".repeat(barLen));
  await engine.ensureAudio();
  try { engine.cancelPendingAudio(); } catch { /* ignore */ }
  syncEngine();
  syncMetronomeSilence();
  setMetroTab("rhythm", { force: true, fromTap: true });

  const free = !!state.tapWithMusic;
  const interval = engine.cellIntervalSec();
  const beats = Math.max(2, state.beats);
  const cellsPerBeat = barLen % beats === 0 ? barLen / beats : Math.max(1, state.subdiv);
  const audioStart = free ? 0 : engine.ctx.currentTime + 0.08;

  if (hint) {
    hint.hidden = false;
    hint.textContent = free
      ? TAP_WITH_MUSIC_HINT()
      : (state.altUp
        ? t("tapRhythmHintGuidedAlt")
        : t("tapRhythmHintGuidedDown"));
  }
  if (btn) {
    btn.classList.add("is-on");
    btn.textContent = t("stop");
  }

  rhythmTap = {
    active: true,
    free,
    originSet: !free,
    playheadOn: false,
    strokeCount: 0,
    barLen,
    interval,
    beats,
    cellsPerBeat,
    audioStart,
    nextClickTime: audioStart,
    clickIndex: 0,
    timer: null,
    raf: 0,
    oneBar,
    targetBar: oneBar ? targetBar : 0,
    wrote: false,
    buf: "-".repeat(barLen),
  };

  strum.setFollowPlaying(true);
  strum.setActive(0, oneBar ? targetBar : 0);

  if (!free) {
    scheduleRhythmGuide();
    startRhythmPlayhead();
  }
}

function scheduleRhythmGuide() {
  const scheduleGuide = () => {
    const rt = rhythmTap;
    // Гид щелчков независим от menuSilent (тот глушит основной метроном «под музыку»)
    if (!rt?.active || rt.free || !engine.ctx || !engine.buffers) return;
    if (engine.ctx.state === "suspended") {
      engine.ctx.resume().catch(() => {});
    }
    const now = engine.ctx.currentTime;
    const interval = rt.interval;
    if (!(interval > 0)) return;
    // Просроченные доли не догоняем пачкой. Иначе после скачка часов
    // несколько щелчков встают в один миг и гид звучит быстрее темпа.
    const late = now + 0.02 - rt.nextClickTime;
    if (late > interval * 0.5) {
      const steps = Math.floor(late / interval);
      if (steps > 0) {
        rt.nextClickTime += steps * interval;
        rt.clickIndex += steps;
      }
    }
    const horizon = now + Math.min(0.25, Math.max(0.12, interval * 2));
    while (rt.nextClickTime < horizon) {
      const cell = ((rt.clickIndex % rt.barLen) + rt.barLen) % rt.barLen;
      if (cell % rt.cellsPerBeat === 0) {
        const beat = Math.floor(cell / rt.cellsPerBeat) % rt.beats;
        const accent = !!state.accentBeat1 && beat === 0;
        engine.playBeatAt(rt.nextClickTime, { accent });
      }
      rt.nextClickTime += interval;
      rt.clickIndex++;
    }
    const untilNext = (rt.nextClickTime - engine.ctx.currentTime) * 1000;
    rt.timer = setTimeout(scheduleGuide, Math.max(16, Math.min(40, untilNext * 0.5)));
  };
  scheduleGuide();
}

function startRhythmPlayhead() {
  const rt = rhythmTap;
  if (!rt?.active || rt.playheadOn) return;
  rt.playheadOn = true;
  const tickVisual = () => {
    const cur = rhythmTap;
    if (!cur?.active || !cur.playheadOn || !engine.ctx) return;
    const interval = cur.free ? Math.max(1e-6, engine.cellIntervalSec()) : cur.interval;
    const barLen = cur.free ? Math.max(1, stepsPerBar()) : cur.barLen;
    const heard = engine.heardTime();
    const elapsed = heard - cur.audioStart;
    const cell = Math.max(0, Math.floor(elapsed / interval + 1e-4));
    const bars = Math.max(1, state.barCount);
    const step = cell % barLen;
    const bar = cur.oneBar
      ? Math.max(0, Math.min(cur.targetBar | 0, bars - 1))
      : Math.floor(cell / barLen) % bars;
    strum.setActive(step, bar);
    cur.raf = requestAnimationFrame(tickVisual);
  };
  tickVisual();
}

function writeRhythmCell(rt, idx) {
  const barLen = Math.max(1, rt.barLen);
  const writeStep = ((idx % barLen) + barLen) % barLen;
  const template = state.altUp
    ? alternatePattern(state.beats, state.subdiv)
    : allDownPattern(state.beats, state.subdiv);
  const hit = template[writeStep] || "D";
  if (rt.oneBar) {
    if (!rt.wrote) {
      rt.buf = "-".repeat(barLen);
      rt.wrote = true;
    }
    const chars = String(rt.buf || "").padEnd(barLen, "-").slice(0, barLen).split("");
    chars[writeStep] = hit;
    rt.buf = chars.join("");
    writeOnlyBarPattern(rt.targetBar | 0, rt.buf);
    return;
  }
  const chars = (state.pattern || "").padEnd(barLen, "-").slice(0, barLen).split("");
  chars[writeStep] = hit;
  applyPattern(chars.join(""));
}

function recordRhythmTap() {
  const rt = rhythmTap;
  if (!rt?.active || !engine.ctx) return;
  // Те же часы, что у подсветки: момент, который уже слышен, а не «сейчас»
  // аудиоконтекста. Иначе стрелка ставится позже доли, и сетка убегает вперёд.
  const heard = engine.heardTime();
  const trim = (state.tapLatencyMs || 0) / 1000;
  let idx;
  if (rt.free) {
    const barLen = Math.max(1, stepsPerBar());
    const interval = Math.max(1e-6, engine.cellIntervalSec());
    rt.barLen = barLen;
    rt.interval = interval;
    if (!rt.originSet) {
      // Downbeat is this tap. Playhead is not shifted by latency.
      // Quantized time would be negative by tapLatencyMs and wrap to the
      // last cell — keep the first hit on index 0.
      rt.originSet = true;
      rt.audioStart = heard;
      idx = 0;
      strum.setFollowPlaying(true);
      startRhythmPlayhead();
    } else {
      const elapsed = heard - rt.audioStart - trim;
      let q = Math.round(elapsed / interval);
      if (q < 0) q = 0;
      idx = q % barLen;
    }
  } else {
    const elapsed = heard - rt.audioStart - trim;
    idx = Math.round(elapsed / rt.interval);
    idx = ((idx % rt.barLen) + rt.barLen) % rt.barLen;
  }
  writeRhythmCell(rt, idx);
  flashTapTarget(els.tapRhythmTarget);
}

function commitTapRhythm() {
  if (!rhythmTap?.active) return;
  const empty = rhythmTap.oneBar
    ? !rhythmTap.wrote
    : isAllRests(state.pattern);
  stopTapRhythm(false);
  const hint = $("rhythm-tap-hint");
  if (hint) {
    hint.hidden = false;
    hint.textContent = empty
      ? t("tapRhythmEmpty")
      : (state.editStrokes
        ? t("tapRhythmSavedEdit")
        : t("tapRhythmSavedStrokes"));
  }
}

function stopTapRhythm(cancelled) {
  if (!rhythmTap) return;
  rhythmTap.active = false;
  clearTimeout(rhythmTap.timer);
  if (rhythmTap.raf) cancelAnimationFrame(rhythmTap.raf);
  rhythmTap = null;
  try { engine.cancelFutureAudio(); } catch { /* ignore */ }
  strum.setActive(-1, 0);
  const btn = $("pattern-tap-rhythm");
  if (btn) {
    btn.classList.remove("is-on");
    btn.textContent = t("startMetronome");
  }
  if (cancelled) {
    const hint = $("rhythm-tap-hint");
    if (hint) {
      hint.hidden = false;
      hint.textContent = t("tapRhythmCancelled");
    }
  }
}

function refreshGridEditor() {
  if (!els.gridChordsRow) return;
  els.gridChordsRow.innerHTML = "";
  state.chordEvents.forEach((ev, index) => {
    const wrap = document.createElement("div");
    wrap.style.display = "inline-flex";
    wrap.style.gap = "4px";
    wrap.style.alignItems = "center";

    const chip = document.createElement("button");
    chip.type = "button";
    chip.dataset.chordAt = String(ev.at);
    chip.className = `chip${ev.chord !== "—" ? " is-on" : ""}${state.manualEditIndex === index ? " is-ghost" : ""}`;
    const rom = state.showRomans ? romanForShownChord(ev.chord) : "";
    const shown = formatChordLabel(ev.chord);
    chip.textContent = rom ? `${rom} ${shown}` : shown;
    chip.title = `${formatEventPos(ev.at)} · тап — правка`;
    chip.addEventListener("click", () => beginEditEvent(ev.at));

    const pos = document.createElement("span");
    pos.className = "hint";
    pos.style.margin = "0";
    pos.textContent = formatEventPos(ev.at);

    const fing = document.createElement("button");
    fing.type = "button";
    fing.className = "chip chip-edit is-ghost";
    fing.textContent = "⌀";
    fing.title = "Аппликатура";
    fing.addEventListener("click", (e) => {
      e.stopPropagation();
      openFingeringEditor(ev.chord);
    });

    wrap.appendChild(chip);
    wrap.appendChild(pos);
    wrap.appendChild(fing);
    els.gridChordsRow.appendChild(wrap);
  });
  if (state.overlayRow >= 0) highlightGridChord(state.overlayRow);
}

function cancelManualEdit() {
  discardFormDraft();
  state.manualEditIndex = -1;
  state.pendingInsertAt = -1;
  if (els.manualChordEdit) els.manualChordEdit.hidden = true;
  if (els.manualChordAdd) els.manualChordAdd.textContent = "OK";
  if (els.manualChordInput && !state.flagChord) {
    els.manualChordInput.value = "";
    els.manualChordInput.placeholder = "Am, Cadd9, Fsus2…";
  }
  if (state.rangePhase === "end" || state.selectedChordAt >= 0) {
    refreshRangeHint();
  } else if (els.manualChordHint) {
    els.manualChordHint.hidden = true;
    els.manualChordHint.textContent = "";
  }
  setAddChordFormMode(false);
  refreshMetroHeader();
  refreshMetroRanked();
}

function removeEventAt(at) {
  if (at === 0) {
    state.chordEvents = state.chordEvents.map((e) =>
      e.at === 0 ? { at: 0, chord: "—" } : e
    );
  } else {
    state.chordEvents = state.chordEvents.filter((e) => e.at !== at);
  }
  state.chordEvents = normalizeChordEvents(state.chordEvents, loopSteps());
  syncGridChordsFromEvents();
}

/** Keep the time slot; name becomes «—», range stays and glows gray. */
function clearChordKeepSlot(at) {
  const idx = state.chordEvents.findIndex((e) => e.at === at);
  if (idx < 0) return;
  state.chordEvents = normalizeChordEvents(
    state.chordEvents.map((e) => (e.at === at ? { at: e.at, chord: "—" } : e)),
    loopSteps()
  );
  syncGridChordsFromEvents();
  state.selectedChordAt = at;
  state.flagChord = null;
  refreshFingeringDock(null);
  cancelManualEdit();
  strum.setSelected(at);
  armRangeStart(at);
  syncTimeline();
  refreshGridEditor();
  refreshMetroHeader();
  persist();
  refreshMetroRanked();
  syncChordDelete();
}

/** Drop the chord's whole span: the bars it occupies leave the scheme. */
function deleteChordPattern(at) {
  const spb = stepsPerBar();
  let target = state.selectedChordAt >= 0 ? state.selectedChordAt : at;
  if (target == null || target < 0) target = Math.max(0, (state.barCount - 1) * spb);
  const events = state.chordEvents;
  let idx = events.findIndex((e) => e.at === target);
  if (idx < 0) {
    idx = 0;
    for (let i = 0; i < events.length; i++) {
      if (events[i].at <= target) idx = i;
    }
  }
  const start = events[idx]?.at ?? 0;
  const end = idx + 1 < events.length ? events[idx + 1].at : state.barCount * spb;
  if (start % spb !== 0) {
    state.chordEvents = normalizeChordEvents(
      events.filter((e) => e.at !== start),
      loopSteps()
    );
    syncGridChordsFromEvents();
    state.selectedChordAt = -1;
    state.flagChord = null;
    refreshFingeringDock(null);
    cancelManualEdit();
    strum.setSelected(-1);
    clearRangeDraft();
    syncTimeline();
    refreshGridEditor();
    refreshMetroHeader();
    persist();
    refreshMetroRanked();
    syncChordDelete();
    return;
  }
  let firstBar = Math.floor(start / spb);
  let lastBar = Math.max(firstBar, Math.ceil(end / spb) - 1);
  if (state.barCount <= 1) {
    const cur = events[idx]?.chord;
    if (!cur || cur === "—") {
      // Один пустой (серый) аккорд — «Удалить» сбрасывает удары боя
      applyPattern(clearPattern(state.beats, state.subdiv));
      clearChordKeepSlot(0);
    } else {
      clearChordKeepSlot(0);
    }
    return;
  }
  const drop = Math.min(lastBar - firstBar + 1, state.barCount - 1);
  lastBar = firstBar + drop - 1;
  const cutStart = firstBar * spb;
  const cutEnd = (lastBar + 1) * spb;
  const shift = drop * spb;
  const next = [];
  for (const e of events) {
    if (e.at >= cutStart && e.at < cutEnd) continue;
    next.push({ at: e.at >= cutEnd ? e.at - shift : e.at, chord: e.chord });
  }
  if (state.barPatterns) {
    state.barPatterns.splice(firstBar, drop);
  }
  if (state.barDynamics) {
    state.barDynamics.splice(firstBar, drop);
  }
  state.barCount = Math.max(1, state.barCount - drop);
  state.chordEvents = normalizeChordEvents(next, state.barCount * spb);
  syncGridChordsFromEvents();
  state.selectedChordAt = -1;
  state.flagChord = null;
  refreshFingeringDock(null);
  cancelManualEdit();
  strum.setSelected(-1);
  clearRangeDraft();
  syncBarPatternsLength();
  syncStrumPatterns();
  syncTimeline();
  refitDrums(spb, spb);
  refreshGridEditor();
  refreshMetroHeader();
  persist();
  refreshMetroRanked();
  syncChordDelete();
}

function submitManualChord() {
  if (!els.manualChordInput) return;
  const text = normalizeChordText(els.manualChordInput.value);
  if (!text) {
    // Не открываем клавиатуру сами — пользователь тапнет по полю
    return;
  }
  commitFormDraft();
  const stored = toStoredChord(text);
  let at = state.pendingInsertAt >= 0
    ? state.pendingInsertAt
    : (state.manualEditIndex >= 0 ? state.chordEvents[state.manualEditIndex]?.at : -1);

  if (at == null || at < 0) {
    addBarWithChord(stored);
    at = (state.barCount - 1) * stepsPerBar();
  } else {
    const rest = state.chordEvents.filter((e) => e.at !== at);
    rest.push({ at, chord: stored });
    state.chordEvents = normalizeChordEvents(rest, loopSteps());
    syncGridChordsFromEvents();
  }
  state.selectedChordAt = at;
  state.pendingInsertAt = at;
  state.flagChord = stored;
  strum.setSelected(at);
  updateChordFlagForEvent({ at, chord: stored });
  state.manualEditIndex = -1;
  state.pendingInsertAt = -1;
  if (els.manualChordEdit) els.manualChordEdit.hidden = true;
  if (els.manualChordAdd) els.manualChordAdd.textContent = "OK";
  if (els.manualChordInput) {
    els.manualChordInput.value = "";
    els.manualChordInput.placeholder = "Am, Cadd9, Fsus2…";
  }
  setAddChordFormMode(false);
  syncTimeline();
  refreshGridEditor();
  refreshMetroHeader();
  refreshMetroRanked();
  refreshFingeringDock(stored);
  setAddChordPanelOpen(false);
  if (els.chordsOverlay && !els.chordsOverlay.hidden) renderChordsOverlay();
  persist();
}

function addBarWithChord(chord) {
  if (state.barCount >= MAX_GRID_CHORDS) return;
  const at = state.barCount * stepsPerBar();
  state.barCount += 1;
  const rest = [...state.chordEvents, { at, chord }];
  state.chordEvents = normalizeChordEvents(rest, loopSteps());
  syncGridChordsFromEvents();
  syncBarPatternsLength();
}

function addBarChord() {
  addEmptyBarChord();
}

function addEmptyBarChord() {
  if (state.barCount >= MAX_GRID_CHORDS) return;
  if (state.addChordFormMode) setAddChordFormMode(false);
  addBarWithChord("—");
  const at = (state.barCount - 1) * stepsPerBar();
  syncTimeline();
  refreshGridEditor();
  refreshMetroHeader();
  if (els.chordsOverlay && !els.chordsOverlay.hidden) renderChordsOverlay();
  persist();
  beginEditEvent(at);
  requestAnimationFrame(() => {
    if (els.strumScroll) els.strumScroll.scrollTop = els.strumScroll.scrollHeight;
  });
}

async function toggleMic() {
  if (mic?.listening) {
    mic.stop();
    mic = null;
    els.micBtn.textContent = "Микрофон";
    els.tunerStatus.textContent = "Микрофон выкл.";
    return;
  }
  try {
    mic = new MicTuner((result) => onPitch(result));
    await mic.start();
    els.micBtn.textContent = "Стоп";
    els.tunerStatus.textContent = "Слушаю ноту · тихие звуки игнорируются";
  } catch {
    els.tunerStatus.textContent = "Нет доступа к микрофону";
    mic = null;
  }
}

function onPitch(result) {
  if (!result) {
    for (let i = 0; i < 12; i++) state.histogram[i] *= 0.97;
    const max = Math.max(0.01, ...state.histogram);
    circle.setPlayed(state.histogram.map((v) => v / max));
    return;
  }
  els.noteName.textContent = result.note + result.octave;
  els.noteName.classList.remove("is-idle");
  const cents = Math.round(result.cents);
  const arrow = cents > 4 ? "↑ высоко" : cents < -4 ? "↓ низко" : "в строе";
  els.centsLabel.textContent = `${cents >= 0 ? "+" : ""}${cents} cent · ${arrow}`;
  els.centsLabel.classList.toggle("is-ok", Math.abs(cents) < 8);
  els.centsLabel.classList.toggle("is-off", Math.abs(cents) >= 8);
  els.centsNeedle.style.left = `${50 + Math.max(-48, Math.min(48, cents))}%`;

  if (result.rms < 0.05) return;
  state.histogram[result.pitchClass] += 1.1;
  for (let i = 0; i < 12; i++) state.histogram[i] *= 0.96;
  const max = Math.max(0.01, ...state.histogram);
  circle.setPlayed(state.histogram.map((v) => v / max));
}

let countInAbort = null;
let metroStartPending = false;

function hideCountInOverlay() {
  if (els.countInOverlay) els.countInOverlay.hidden = true;
  if (els.countInLabel) els.countInLabel.textContent = "";
}

/** Подготовительный такт: 4-3-2-1 или 3-2-1 по размерности (без GO). */
function countInLabels(beats) {
  const n = Math.max(2, Math.min(9, beats | 0));
  return Array.from({ length: n }, (_, i) => String(n - i));
}

function sleepMs(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException("Aborted", "AbortError"));
      return;
    }
    const t = setTimeout(() => resolve(), ms);
    signal?.addEventListener("abort", () => {
      clearTimeout(t);
      reject(new DOMException("Aborted", "AbortError"));
    }, { once: true });
  });
}

/**
 * Подготовительный такт. Возвращает audioTime, когда должна прозвучать 1-я доля метронома.
 */
async function runCountIn(signal) {
  hideCountInOverlay();
  if (els.countInOverlay) els.countInOverlay.hidden = false;
  if (!engine.hasBuffers() || engine.ctx?.state !== "running") await engine.ensureAudio();
  try { engine.cancelPendingAudio?.(); } catch { /* ignore */ }
  const ctx = engine.ctx;
  if (!ctx || !engine.hasBuffers()) {
    hideCountInOverlay();
    return null;
  }
  const labels = countInLabels(state.beats);
  const beatSec = 60 / Math.max(20, state.bpm);
  // Часы уже прогреты в toggleMetro. Дополнительный сон и запас 80 мс
  // слышны как пауза между кнопкой и первым щелчком счёта.
  const startAt = ctx.currentTime + 0.03;
  const times = labels.map((_, i) => startAt + i * beatSec);
  const metroAt = times[times.length - 1] + beatSec;
  // Each count-in click gets its own beat number, otherwise the voice would
  // repeat "Раз, Раз, Раз" for the whole preparatory bar.
  for (let i = 0; i < times.length; i++) {
    engine.playBeatAt(times[i], { accent: i === 0, beat: i, beats: labels.length });
  }
  // Первая доля в той же очереди, что и счёт — ровно через одну долю после последнего щелчка.
  engine.cueStart(0, 0, metroAt);
  for (let i = 0; i < labels.length; i++) {
    if (signal.aborted) throw new DOMException("Aborted", "AbortError");
    // heardTime, не currentTime: на телефоне динамик отстаёт сильнее, чем
    // outputLatency WebView, и цифра успевала раньше щелчка.
    const waitMs = Math.max(0, (times[i] - engine.heardTime()) * 1000);
    await sleepMs(waitMs, signal);
    if (els.countInLabel) els.countInLabel.textContent = labels[i];
  }
  // Счёт на экране, пока слушатель ещё не услышал первую долю.
  const handoffMs = Math.max(0, (metroAt - engine.heardTime()) * 1000);
  await sleepMs(handoffMs, signal);
  hideCountInOverlay();
  return metroAt;
}

/** @param {boolean} on
 *  @param {{ mediaState?: "playing"|"paused"|"stopped" }} [opts] */
function setMetroPlaying(on, opts = {}) {
  const playing = !!on;
  const mediaState = opts.mediaState || (playing ? "playing" : "stopped");
  document.getElementById("panel-metro")?.classList.toggle("is-playing", playing);
  document.querySelector(".app")?.classList.toggle("is-playing", playing);
  try {
    if (typeof window.MetroNative?.setPlaybackState === "function") {
      window.MetroNative.setPlaybackState(mediaState);
    } else {
      window.MetroNative?.setPlaybackActive?.(playing);
    }
  } catch { /* браузер без моста */ }
  publishBrowserMedia(mediaState);
  try {
    const fx = window.__metroStudio?.effects;
    const m = fx?.getMode?.();
    if (m === "on" || m === "anim") fx.setMode(m);
    else window.__metroStudio?.syncStudioChrome?.();
  } catch { /* */ }
}

function stopMetroUi(opts = {}) {
  setMetroPlaying(false, { mediaState: opts.mediaState || "stopped" });
  countInAbort?.abort();
  countInAbort = null;
  hideCountInOverlay();
  // Count-in клики живут в _liveSources при running=false — гасим явно
  try { engine.cancelPendingAudio(); } catch { /* ignore */ }
  if (engine.running) engine.stop();
  else {
    try { engine.stopKeepAlive?.(); } catch { /* ignore */ }
  }
  if (rhythmTap?.active) stopTapRhythm(true);
  // Пауза/стоп: без FX-мусора (особенно в полноэкране)
  try {
    state.proGlowStrings = null;
    if (els.chordFlagDiag) {
      stopChordGlowLoop(els.chordFlagDiag);
      if (state.flagChord) {
        drawChordDiagram(
          els.chordFlagDiag,
          getFingering(state.flagChord),
          chordDiagOpts({ glowStrings: null }),
        );
      }
    }
    window.__metroStudio?.effects?.redraw?.();
  } catch { /* */ }
  els.startStop.textContent = t("start");
  els.startStop.classList.remove("is-running");
  els.metroStatus.textContent = t("ready");
}

/** Полноэкран: если играет — seek/рестарт; если стоп — только выделить аккорд. */
async function startMetroFromSeek(info) {
  if (!info) return;
  const spb = stepsPerBar();
  let bar = info.bar | 0;
  let step = info.step | 0;
  let at = info.at != null ? Math.max(0, info.at | 0) : (bar * spb + step);
  if (info.kind === "chord" || (info.at != null && info.kind !== "step")) {
    at = Math.max(0, info.at | 0);
    bar = Math.floor(at / spb);
    step = at % spb;
  } else {
    bar = Math.max(0, info.bar | 0);
    step = Math.max(0, info.step | 0);
    at = bar * spb + step;
  }
  bar = Math.max(0, Math.min(Math.max(0, state.barCount - 1), bar));
  step = Math.max(0, Math.min(spb - 1, step));
  at = bar * spb + step;

  // В полноэкране тап не выделяет аккорд и не открывает правку границ.
  clearRangeDraft();
  state.selectedChordAt = -1;
  strum.setSelected(-1);
  const chordAt = chordEventAt(at);
  if (chordAt?.chord && chordAt.chord !== "—") {
    state.flagChord = chordAt.chord;
    refreshFingeringDock(chordAt.chord);
  } else {
    state.flagChord = null;
    refreshFingeringDock(null);
  }
  refreshRangeHint();

  if (!engine.running) {
    try { engine.unlockFromGesture(); } catch { /* */ }
  }

  if (rhythmTap?.active) stopTapRhythm(true);
  countInAbort?.abort();
  countInAbort = null;
  hideCountInOverlay();

  readClickTogglesFromDom();
  syncEngine();
  if (!engine.running && !(await ensureAudibleOrPrompt())) return;
  clearRangeDraft();
  els.startStop.textContent = t("stopPlay");
  els.startStop.classList.add("is-running");
  els.metroStatus.textContent = t("playing");
  setMetroPlaying(true);
  await engine.startFrom(step, bar);
  ensureTempoReadout();
}

const DRUM_HINT_KEY = "drumHintHide";
const GUITAR_HINT_KEY = "guitarHintHide";
const FX_HINT_KEY = "fxHintHide";
const VIBE_HINT_KEY = "vibeDeviceHintHide";
const VOLUME_BOOST_HINT_KEY = "metro-volume-boost-hint-hidden";
let volumeBoostHintInFlight = false;

function isMetroNativeApp() {
  try {
    return !!(window.MetroNative && typeof window.MetroNative.vibrate === "function");
  } catch {
    return false;
  }
}

/** Web: вибрация выключена и неактивна. Native: обычный toggle. */
function syncVibeUi() {
  const input = els.vibeToggle;
  const label = input?.closest("label.toggle");
  const native = isMetroNativeApp();
  if (!native) {
    state.vibe = false;
    if (input) {
      input.checked = false;
      input.disabled = true;
    }
    label?.classList.toggle("is-disabled", true);
    return;
  }
  if (input) {
    input.disabled = false;
    input.checked = !!state.vibe;
  }
  label?.classList.toggle("is-disabled", false);
}

/** true — внешний выход есть, false — только динамик телефона, null — нет моста. */
function externalAudioConnected() {
  try {
    const n = window.MetroNative;
    if (!n || typeof n.hasExternalAudio !== "function") return null;
    return !!n.hasExternalAudio();
  } catch {
    return null;
  }
}

let closeDrumHint = null;

/**
 * Общая плашка с чекбоксом «Больше не показывать» (#drum-hint).
 * Флаг в localStorage пишется только если галочка отмечена при OK.
 * @returns {Promise<boolean>} true при OK, false при Cancel / фоне / Back.
 */
function showDontShowAgainHint({ storageKey, title, text, unlockAudio = false, showCancel = false } = {}) {
  return new Promise((resolve) => {
    const dlg = document.getElementById("drum-hint");
    const titleEl = document.getElementById("drum-hint-title");
    const textEl = document.getElementById("drum-hint-text");
    const hideLabel = document.getElementById("drum-hint-hide-label");
    const hide = document.getElementById("drum-hint-hide");
    const ok = document.getElementById("drum-hint-ok");
    const cancel = document.getElementById("drum-hint-cancel");
    if (!dlg || !ok) {
      resolve(false);
      return;
    }
    if (titleEl) titleEl.textContent = title || "";
    if (textEl) textEl.textContent = text || "";
    if (hideLabel) hideLabel.textContent = t("drumHintHide");
    if (hide) hide.checked = false;
    ok.textContent = t("drumHintOk");
    if (cancel) {
      cancel.hidden = !showCancel;
      cancel.textContent = t("cancel");
    }
    dlg.hidden = false;
    const gesture = armDialogOnOwnGesture(dlg);
    const finish = (confirmed) => {
      gesture.unbind();
      closeDrumHint = null;
      // Без галочки / без OK ключ не трогаем — плашка снова появится.
      if (confirmed && hide?.checked && storageKey) store.save(storageKey, true);
      dlg.hidden = true;
      if (cancel) cancel.hidden = true;
      ok.removeEventListener("click", onOk);
      cancel?.removeEventListener("click", onCancel);
      dlg.onclick = null;
      resolve(!!confirmed);
    };
    closeDrumHint = () => finish(false);
    const onOk = (e) => {
      e.stopPropagation();
      if (!gesture.accept(e)) return;
      if (unlockAudio) {
        // Жест «ОК» — последний перед счётом. Заново открываем выход здесь,
        // пока WebView ещё считает это действием пользователя.
        try { engine.unlockFromGesture(); } catch { /* */ }
      }
      finish(true);
    };
    const onCancel = (e) => {
      e.stopPropagation();
      if (!gesture.accept(e)) return;
      finish(false);
    };
    ok.addEventListener("click", onOk);
    if (showCancel && cancel) cancel.addEventListener("click", onCancel);
    if (showCancel) {
      dlg.onclick = (e) => {
        if (!gesture.accept(e)) return;
        if (e.target === dlg) finish(false);
      };
    }
  });
}

function showDrumHint() {
  return showDontShowAgainHint({
    storageKey: DRUM_HINT_KEY,
    title: t("drumHintTitle"),
    text: t("drumHintText"),
    unlockAudio: true,
  });
}

/** Первое включение гитары на динамике телефона. В браузере без моста молчим. */
let guitarHintInFlight = false;
function maybeGuitarHint() {
  if (guitarHintInFlight) return Promise.resolve();
  if (store.load(GUITAR_HINT_KEY, false) === true) return Promise.resolve();
  if (externalAudioConnected() !== false) return Promise.resolve();
  guitarHintInFlight = true;
  return showDontShowAgainHint({
    storageKey: GUITAR_HINT_KEY,
    title: t("guitarHintTitle"),
    text: t("guitarHintText"),
  }).finally(() => {
    guitarHintInFlight = false;
  });
}

const SELECT_HINT_KEY = "metro-select-hint-seen";
let selectHintStep = 0;

function hideSelectHint() {
  const hint = document.getElementById("select-hint");
  if (hint) hint.hidden = true;
  popUiLayer("select-hint", true);
}

function renderSelectStep() {
  document.querySelectorAll("#select-hint [data-hint-step]").forEach((el) => {
    el.hidden = Number(el.dataset.hintStep) !== selectHintStep;
  });
  const back = document.getElementById("select-hint-back");
  if (back) back.hidden = selectHintStep === 0;
  const ok = document.getElementById("select-hint-ok");
  if (ok) ok.textContent = selectHintStep >= 2 ? t("selectHintDone") : t("selectHintOk");
}

function maybeSelectHint() {
  if (store.load(SELECT_HINT_KEY, false) === true) return;
  const hint = document.getElementById("select-hint");
  if (!hint) return;
  selectHintStep = 0;
  renderSelectStep();
  hint.hidden = false;
  pushUiLayer("select-hint");
}

function bindSelectHint() {
  document.getElementById("select-hint-back")?.addEventListener("click", () => {
    if (selectHintStep <= 0) return;
    selectHintStep -= 1;
    renderSelectStep();
  });
  document.getElementById("select-hint-ok")?.addEventListener("click", () => {
    if (selectHintStep < 2) {
      selectHintStep += 1;
      renderSelectStep();
      return;
    }
    store.save(SELECT_HINT_KEY, true);
    hideSelectHint();
  });
}

/** Первый старт барабанов на динамике телефона. В браузере без моста молчим. */
async function maybeDrumHint() {
  if (state.soundPreset !== "drums") return;
  if (store.load(DRUM_HINT_KEY, false) === true) return;
  const ext = externalAudioConnected();
  if (ext !== false) return;
  await showDrumHint();
}

/** Первое включение FX (on/anim). Без галочки — снова при следующем входе. */
async function maybeFxHint() {
  if (store.load(FX_HINT_KEY, false) === true) return;
  await showDontShowAgainHint({
    storageKey: FX_HINT_KEY,
    title: t("fxHintTitle"),
    text: t("fxHintText"),
  });
}

const BROWSER_MEDIA_ACTIONS = ["play", "pause", "stop"];

function clearBrowserMediaHandlers() {
  const session = navigator.mediaSession;
  if (!session) return;
  for (const action of BROWSER_MEDIA_ACTIONS) {
    try { session.setActionHandler(action, null); } catch { /* */ }
  }
  session.__metroBound = false;
}

/** Клавиша play/pause в браузере (на APK BT ведёт native MediaSession). */
function bindBrowserMediaSession() {
  const session = navigator.mediaSession;
  if (!session || session.__metroBound) return;
  session.__metroBound = true;
  try {
    session.metadata = new MediaMetadata({ title: "Метроном", artist: "Бой-Метроном" });
  } catch { /* старый браузер */ }
  const bind = (action, cmd) => {
    try { session.setActionHandler(action, () => window.__metroMedia(cmd)); } catch { /* action не поддержан */ }
  };
  bind("play", "play");
  bind("pause", "pause");
  bind("stop", "stop");
}

/**
 * @param {boolean|"playing"|"paused"|"stopped"} state
 * APK: browser не претендует (none + handlers off).
 * Web: playing / paused(+play handler) / stopped(none).
 */
function publishBrowserMedia(state) {
  const session = navigator.mediaSession;
  if (!session) return;
  const kind = state === true || state === "playing"
    ? "playing"
    : state === "paused"
      ? "paused"
      : "stopped";
  try {
    if (IS_MOBILE_APP) {
      // APK: только native MediaSession — browser не конкурирует в шторке/BT.
      clearBrowserMediaHandlers();
      try { session.metadata = null; } catch { /* */ }
      session.playbackState = "none";
      return;
    }
    if (kind === "playing") {
      bindBrowserMediaSession();
      session.playbackState = "playing";
      return;
    }
    if (kind === "paused") {
      bindBrowserMediaSession();
      session.playbackState = "paused";
      return;
    }
    clearBrowserMediaHandlers();
    try { session.metadata = null; } catch { /* */ }
    session.playbackState = "none";
  } catch { /* */ }
}

/** Кнопка колонки / гарнитуры / browser media keys. */
window.__metroMedia = (cmd) => {
  const going = !!(engine.running || countInAbort);
  if (cmd === "pause") {
    if (going) stopMetroUi({ mediaState: "paused" });
    return;
  }
  if (cmd === "stop") {
    if (going) stopMetroUi({ mediaState: "stopped" });
    return;
  }
  if (!going) toggleMetro();
};

async function toggleMetro() {
  // Стоп: идёт игра или ещё идёт 3–2–1. Повторный жест здесь по-прежнему останавливает.
  if (engine.running || countInAbort) {
    stopMetroUi();
    return;
  }
  // Второй старт, пока первый ещё не дошёл до await, игнорируется.
  if (metroStartPending) return;
  metroStartPending = true;
  try {
    await startMetro();
  } finally {
    metroStartPending = false;
  }
}

/** Тихо: ни пакетный звук, ни гитара не дадут щелчка. */
function isPlaybackSilent() {
  if (selectedSoundPreset() === "drums") {
    return state.drumsSound === false && !state.guitarSound;
  }
  return !state.clickWholes && !state.clickSelected && !state.guitarSound;
}

/** Включить звук текущего пакета (барабаны или щелчки на целые). */
function enableActivePackSound() {
  if (selectedSoundPreset() === "drums") {
    state.drumsSound = true;
    store.save("drumsSound", true);
  } else {
    state.clickWholes = true;
    store.save("clickWholes", true);
  }
  syncClickUi();
  try { syncExpandChrome(); } catch { /* */ }
  syncEngine();
}

/** false — пользователь отказался, старт отменить. */
async function ensureAudibleOrPrompt() {
  if (!isPlaybackSilent()) return true;
  const drums = selectedSoundPreset() === "drums";
  const ok = await showAppDialog({
    title: t("silentStartTitle"),
    hint: drums ? t("silentStartHintDrums") : t("silentStartHintClicks"),
    actionLabel: drums ? t("silentStartEnableDrums") : t("silentStartEnableClicks"),
  });
  if (!ok) return false;
  try { engine.unlockFromGesture(); } catch { /* */ }
  enableActivePackSound();
  return true;
}

async function startMetro() {
  commitFormDraft();
  if (rhythmTap?.active) stopTapRhythm(true);
  // Жест ещё жив: resume и ненулевой импульс должны уйти до первого await.
  try { engine.unlockFromGesture(); } catch { /* */ }
  // Галочки звука — из state (syncClickUi), DOM может быть «сырым» до открытия Настроек
  syncClickUi();
  syncMetronomeSilence();
  syncEngine();
  if (!(await ensureAudibleOrPrompt())) return;
  // FX только на стопе / в MP4 — на play никакой отрисовки
  try {
    state.proGlowStrings = null;
    if (els.chordFlagDiag) stopChordGlowLoop(els.chordFlagDiag);
    window.__metroStudio?.effects?.redraw?.();
  } catch { /* */ }
  clearRangeDraft();
  state.selectedChordAt = -1;
  strum.setSelected(-1);
  refreshRangeHint();
  els.startStop.textContent = t("stopPlay");
  els.startStop.classList.add("is-running");
  setMetroPlaying(true);
  strum.setFollowPlaying(true);
  if (state.expandOnStart) {
    setStrumExpanded(true, { resumeFollow: true });
    requestPlayFullscreen();
  }

  // Первый await. ensureAudio до своего ожидания успевает вызвать resume()
  // и отдать в динамик ненулевой буфер, пока жест Старта ещё жив.
  try { await engine.ensureAudio(); } catch { /* */ }
  try { await maybeDrumHint(); } catch { /* */ }

  let metroAt = null;
  if (state.countIn) {
    els.metroStatus.textContent = t("preparing");
    const ac = new AbortController();
    countInAbort = ac;
    try {
      metroAt = await runCountIn(ac.signal);
    } catch {
      stopMetroUi();
      return;
    } finally {
      if (countInAbort === ac) countInAbort = null;
    }
    if (ac.signal.aborted) {
      stopMetroUi();
      return;
    }
  }

  // cueStart уже запустил движок вместе со счётом. startFrom здесь снял бы первую долю.
  if (!engine.running) {
    await engine.startFrom(0, 0, { at: metroAt });
  }
  ensureTempoReadout();
  els.metroStatus.textContent = t("playing");
}

function wire() {
  els.modeBtns.forEach((btn) => btn.addEventListener("click", () => setMode(btn.dataset.mode)));
  if (els.micBtn) els.micBtn.addEventListener("click", toggleMic);
  if (els.metroKey) {
    els.metroKey.addEventListener("click", () => setKeyPickerOpen(!state.keyPickerOpen));
  }
  if (els.meterMore) {
    els.meterMore.addEventListener("click", () => setMeterPickerOpen(!state.meterPickerOpen));
  }
  if (els.keyAccidental) {
    els.keyAccidental.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      toggleKeyAccidental();
    });
  }
  if (els.keyHelp) {
    els.keyHelp.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      toggleKeyHelp();
    });
  }
  document.getElementById("capo-keep-key-check")?.addEventListener("change", (e) => {
    const keepOn = !!e.target.checked;
    // checked = Keep on = capoSign "-"
    void setCapoSign(keepOn ? "-" : "+").then(() => {
      // Cancel / no-op: sync checkbox back to state
      refreshCapoSign();
    });
  });
  const strokeMenu = document.getElementById("stroke-opt-menu");
  if (strokeMenu) {
    strokeMenu.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-stroke-opt]");
      if (!btn || !strokeOptCtx) return;
      e.stopPropagation();
      if (btn.dataset.strokeOpt === "mute") {
        strum.applyStrokeMute(strokeOptCtx.bar, strokeOptCtx.step);
      } else if (btn.dataset.strokeOpt === "pm") {
        strum.applyStrokePalm(strokeOptCtx.bar, strokeOptCtx.step);
      } else if (btn.dataset.strokeOpt === "grace") {
        strum.applyStrokeSpecial(strokeOptCtx.bar, strokeOptCtx.step, ":");
      } else if (btn.dataset.strokeOpt === "wave") {
        strum.applyStrokeSpecial(strokeOptCtx.bar, strokeOptCtx.step, "~");
      } else if (btn.dataset.strokeOpt === "flip") {
        strum.applyStrokeFlip(strokeOptCtx.bar, strokeOptCtx.step);
      } else if (btn.dataset.strokeOpt === "volume") {
        const vol = document.getElementById("stroke-vol");
        if (!vol) return;
        vol.hidden = !vol.hidden;
        if (!vol.hidden) syncStrokeVolumeSlider();
        placeStrokeOptMenu(strokeOptCtx.anchor, strokeOptCtx.clientX, strokeOptCtx.clientY);
        return;
      }
      closeStrokeOptMenu();
    });
    const volRange = document.getElementById("stroke-vol-range");
    if (volRange) {
      volRange.addEventListener("input", () => {
        if (!strokeOptCtx) return;
        setCellDynamics(strokeOptCtx.bar, strokeOptCtx.step, volRange.value);
        const label = document.getElementById("stroke-vol-value");
        if (label) label.textContent = volRange.value;
      });
    }
    document.addEventListener("pointerdown", (e) => {
      if (!strokeMenu.hidden && !strokeMenu.contains(e.target)) closeStrokeOptMenu();
    }, true);
  }
  const chordHoldMenu = document.getElementById("chord-hold-menu");
  if (chordHoldMenu) {
    const onChordHoldButton = (e) => {
      const btn = e.target.closest("[data-chord-hold]");
      if (!btn || !chordHoldCtx || btn.disabled || btn.hidden) return;
      if (performance.now() < chordHoldIgnoreUntil) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      if (chordHoldActionLock) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      chordHoldActionLock = true;
      e.preventDefault();
      e.stopPropagation();
      const at = chordHoldCtx.at;
      const action = btn.dataset.chordHold;
      closeChordHoldMenu();
      try {
        runChordHoldAction(action, at);
      } finally {
        setTimeout(() => { chordHoldActionLock = false; }, 0);
      }
    };
    // pointerup: reliable on WebView after long-press; click: keyboard / a11y fallback.
    chordHoldMenu.addEventListener("pointerup", onChordHoldButton);
    chordHoldMenu.addEventListener("click", onChordHoldButton);
    document.addEventListener("pointerdown", (e) => {
      if (chordHoldMenu.hidden || chordHoldMenu.contains(e.target)) return;
      // Don't dismiss from the same hold that opened the menu.
      if (performance.now() < chordHoldIgnoreUntil) return;
      closeChordHoldMenu();
    }, true);
  }
  if (els.capoToShapes) els.capoToShapes.addEventListener("click", () => setChordView("shapes"));
  if (els.capoToSounding) els.capoToSounding.addEventListener("click", () => setChordView("sounding"));
  if (els.chordFlagEdit) {
    els.chordFlagEdit.addEventListener("click", () => openFingeringEditor(state.flagChord));
  }
  if (els.chordFlagDiag) {
    // click (не pointerdown): иначе удержание открывает редактор, а отпускание
    // тем же жестом сразу закрывает (Закрыть / диалог / scroll под палец)
    els.chordFlagDiag.addEventListener("click", (e) => {
      e.preventDefault();
      onFingeringCanvasPointer(els.chordFlagDiag, e, { withCapo: true });
    });
  }
  if (els.fingeringEditDiag) {
    els.fingeringEditDiag.addEventListener("pointerdown", (e) => {
      onFingeringCanvasPointer(els.fingeringEditDiag, e, { withCapo: false });
    });
  }
  if (els.fingeringBase) {
    els.fingeringBase.addEventListener("change", async () => {
      if (!state.flagChord) return;
      if (activeShapeLocked(state.flagChord)) {
        const unlocked = await unlockCatalogShapeForEdit(state.flagChord);
        if (!unlocked) {
          els.fingeringBase.value = String(toEditorFingering(getFingering(state.flagChord)).base);
          return;
        }
      }
      const disp = toEditorFingering(getFingering(state.flagChord));
      const base = Math.max(1, Math.min(24, Number(els.fingeringBase.value) || 1));
      const delta = base - disp.base;
      const stored = fromEditorFingering({
        base,
        frets: disp.frets.map((v) => (v <= 0 ? v : v + delta)),
      });
      if (!setStoredFingering(state.flagChord, stored)) return;
      persist();
      redrawFingeringEditor();
      refreshFingeringDock(state.flagChord);
    });
  }
  if (els.fingeringClose) els.fingeringClose.addEventListener("click", () => closeFingeringEditor());
  if (els.fingeringAudition) {
    els.fingeringAudition.addEventListener("click", () => auditionEditorChord());
  }
  if (els.fingeringSave) els.fingeringSave.addEventListener("click", () => saveFingeringEditor());
  if (els.fingeringClear) els.fingeringClear.addEventListener("click", () => clearFingeringEditor());
  if (els.fingeringShapeLabel) {
    els.fingeringShapeLabel.addEventListener("change", () => commitFingeringShapeLabel());
    els.fingeringShapeLabel.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        commitFingeringShapeLabel();
        els.fingeringShapeLabel.blur();
      }
    });
  }
  if (els.fingeringToGrid) {
    els.fingeringToGrid.addEventListener("click", () => placeChordFromFingeringEditor());
  }
  if (els.fingeringChordName) {
    els.fingeringChordName.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        placeChordFromFingeringEditor();
      }
    });
  }
  if (els.builderClose) els.builderClose.addEventListener("click", () => hideBuilder());
  if (els.builderExpand) {
    els.builderExpand.addEventListener("click", () => {
      const open = els.builderDetails && els.builderDetails.hidden;
      const chord = state.editIndex >= 0 ? state.piece[state.editIndex] : els.builderTitle?.textContent;
      setBuilderExpanded(open);
      if (open && chord) {
        fillSuffixChips(chord);
      }
    });
  }
  if (els.builderManualApply) els.builderManualApply.addEventListener("click", () => submitBuilderManual());
  if (els.builderAddNew) els.builderAddNew.addEventListener("click", () => addBlankBuilderChord());
  if (els.builderManualInput) {
    els.builderManualInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        submitBuilderManual();
      }
      if (e.key === "Escape") hideBuilder();
    });
  }
  if (els.applyKey) els.applyKey.addEventListener("click", () => {
    state.keyIndex = rhythmKeyIndex(state.fifths, state.minor);
    // Аккорды как в произведении — без принудительного сдвига под капо
    const list = state.piece.length ? [...state.piece] : ["—"];
    state.chordEvents = eventsFromGridChords(list, state.beats, state.subdiv);
    state.barCount = Math.max(1, list.length);
    syncGridChordsFromEvents();
    syncTimeline();
    refreshGridEditor();
    refreshMetroHeader();
    if (els.chordsOverlay && !els.chordsOverlay.hidden) renderChordsOverlay();
    persist();
    setMode("metro");
  });

  if (els.manualChordAdd) {
    els.manualChordAdd.addEventListener("click", () => {
      // Редактирование существующего: «Удалить»
      if (els.manualChordAdd.textContent === "Удалить" && state.pendingInsertAt >= 0) {
        clearChordKeepSlot(state.pendingInsertAt);
        cancelManualEdit();
        syncTimeline();
        refreshGridEditor();
        refreshMetroHeader();
        if (els.chordsOverlay && !els.chordsOverlay.hidden) renderChordsOverlay();
        persist();
        return;
      }
      // Вставка / правка: «+» подтверждает, если есть текст; пусто — отмена
      if (state.pendingInsertAt >= 0 || state.manualEditIndex >= 0) {
        const text = normalizeChordText(els.manualChordInput?.value);
        if (text) {
          submitManualChord();
        } else {
          cancelManualEdit();
          refreshGridEditor();
        }
        return;
      }
      submitManualChord();
    });
  }
  if (els.manualChordEdit) {
    els.manualChordEdit.addEventListener("click", () => submitManualChord());
  }
  if (els.manualChordInput) {
    const syncDeleteLabel = () => {
      const named = state.chordEvents.some((e) =>
        e.at === state.pendingInsertAt && e.chord && e.chord !== "—"
      );
      const empty = !normalizeChordText(els.manualChordInput.value);
      if (els.manualChordAdd) els.manualChordAdd.textContent = named && empty ? "Удалить" : "OK";
    };
    els.manualChordInput.addEventListener("input", syncDeleteLabel);
    els.manualChordInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        submitManualChord();
      }
      if (e.key === "Escape") {
        if (state.rangePhase === "end") {
          clearRangeDraft();
          refreshRangeHint();
          e.preventDefault();
          return;
        }
        cancelManualEdit();
        refreshGridEditor();
      }
    });
  }

  $("bpm-minus").addEventListener("click", () => {
    flashTapTarget($("bpm-minus"));
    bumpBpmReadout();
    nudgeBpm(-1);
  });
  $("bpm-plus").addEventListener("click", () => {
    flashTapTarget($("bpm-plus"));
    bumpBpmReadout();
    nudgeBpm(1);
  });
  document.getElementById("panel-tempo")?.addEventListener("pointerdown", (e) => {
    const btn = e.target.closest("button");
    if (!btn || btn.id === "bpm-tap" || btn.id === "bpm-minus" || btn.id === "bpm-plus") return;
    flashTapTarget(btn);
  });

  els.bpmValue.addEventListener("change", () => commitBpmField());
  els.bpmValue.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      commitBpmField();
      els.bpmValue.blur();
    }
  });
  els.bpmValue.addEventListener("blur", () => commitBpmField());

  bindBpmTap(document.getElementById("bpm-tap"));

  els.subdivCycle?.addEventListener("click", () => cycleSubdiv());

  $("pattern-clear").addEventListener("click", () => {
    applyPattern(clearPattern(state.beats, state.subdiv));
    if (rhythmTap?.active) rhythmTap.strokeCount = 0;
  });
  if (els.patternAlternate) {
    els.patternAlternate.addEventListener("click", () => {
      if (rhythmTap?.active) {
        state.altUp = !state.altUp;
        rhythmTap.strokeCount = 0;
        syncClickUi();
        return;
      }
      const templateFor = (alt) => (alt
        ? alternatePattern(state.beats, state.subdiv)
        : allDownPattern(state.beats, state.subdiv));
      const rows = patternRows();
      const hasEmpty = rows.some(rowHasEmpty);
      const hasStroke = rows.some(rowHasStroke);
      // Удары уже стоят и есть пустые клетки: первое нажатие только
      // перекладывает их по новому шаблону, второе заполняет все клетки.
      if (altFillPending && hasEmpty && hasStroke) {
        applyPattern(templateFor(state.altUp));
        syncClickUi();
        return;
      }
      state.altUp = !state.altUp;
      const template = templateFor(state.altUp);
      if (hasEmpty && hasStroke) {
        const nextRows = rows.map((row) => remapStrokesToTemplate(row, template));
        if (!state.patternsLinked && Array.isArray(state.barPatterns) && state.barPatterns.length) {
          state.barPatterns = nextRows;
          state.pattern = nextRows[0] || template;
          syncStrumPatterns();
          persist();
          syncEngine();
        } else {
          applyPattern(nextRows[0] || template);
        }
        altFillPending = nextRows.some(rowHasEmpty);
      } else {
        applyPattern(template);
      }
      syncClickUi();
    });
  }
  $("pattern-tap-rhythm")?.addEventListener("click", () => startTapRhythm());
  if (els.patternPerBarBtn) {
    els.patternPerBarBtn.addEventListener("click", () => {
      setPatternsLinked(!state.patternsLinked);
    });
  }

  if (els.jointEditBtn) {
    els.jointEditBtn.addEventListener("click", () => {
      strum.setJointEdit(!strum.jointEdit);
      syncClickUi();
    });
  }
  if (els.strumExpandBtn) {
    els.strumExpandBtn.addEventListener("click", () => {
      const next = !strum.expanded;
      setStrumExpanded(next, next ? { resumeFollow: true } : undefined);
    });
  }
  if (els.strumScroll) strum.bindFollowScroll(els.strumScroll);
  if (els.strumEditStrokes) {
    els.strumEditStrokes.addEventListener("click", () => {
      setEditStrokes(true);
    });
  }
  if (els.strumSelectChord) {
    els.strumSelectChord.addEventListener("click", () => {
      setEditStrokes(false);
      maybeSelectHint();
    });
  }
  document.getElementById("chord-delete")?.addEventListener("click", () => {
    deleteChordPattern(state.selectedChordAt);
  });
  document.querySelectorAll(".app-tab").forEach((btn) => {
    btn.addEventListener("click", () => setMetroTab(btn.dataset.tab));
  });
  // Клик по пустой зоне оверлея (не по карточке вкладки) — свернуть.
  // pointerdown запоминаем: иначе после перерисовки чипа (строй/тональность)
  // «призрачный» click попадает в затемнение и ошибочно сворачивает вкладку.
  {
    const pop = document.querySelector(".tab-popovers");
    let backdropPtr = false;
    pop?.addEventListener("pointerdown", (e) => {
      backdropPtr = !e.target.closest("[data-tab-panel]");
    });
    pop?.addEventListener("click", (e) => {
      if (!pop.classList.contains("is-open")) return;
      if (e.target.closest("[data-tab-panel]")) return;
      if (!backdropPtr) return;
      backdropPtr = false;
      collapseMetroTab();
    });
  }
  if (els.setupToggle) {
    els.setupToggle.addEventListener("click", () => {
      setMetroSetupOpen(!state.metroSetupOpen);
    });
  }
  if (els.addChordToggle) {
    els.addChordToggle.addEventListener("click", () => {
      setAddChordPanelOpen(!state.addChordPanelOpen, { fromUser: true });
    });
  }
  if (els.fingeringDockToggle) {
    els.fingeringDockToggle.addEventListener("click", () => {
      setFingeringDockOpen(!state.fingeringDockOpen);
    });
  }

  const bindToggle = (el, apply) => {
    if (!el) return;
    const sync = () => apply(!!el.checked);
    el.addEventListener("change", sync);
    el.addEventListener("input", sync);
    el.addEventListener("click", () => {
      // Mobile WebView sometimes skips change — read after click
      setTimeout(sync, 0);
    });
  };
  bindToggle(els.guitarSoundToggle, (on) => {
    const turnedOn = on && !state.guitarSound;
    state.guitarSound = on;
    persist();
    syncEngine();
    if (turnedOn) void maybeGuitarHint();
  });
  bindToggle(els.strokeVolumeFill, (on) => {
    state.strokeVolumeFill = on;
    if (strum) {
      strum.volumeFill = on;
      strum.draw();
    }
    persist();
  });
  const applyMasterVolume = (raw, { fromUser = false } = {}) => {
    const prev = state.masterVolume;
    const next = Math.max(0, Math.min(200, Math.round(Number(raw) / 5) * 5));
    state.masterVolume = next;
    const slider = document.getElementById("master-volume");
    if (slider) slider.value = String(next);
    const pct = document.getElementById("master-volume-pct");
    if (pct) pct.textContent = `${next}%`;
    engine.setMasterVolume(next);
    persist({ soft: true });
    // Hint only on user-driven ≤100 → >100; never block/rollback apply; no restore-on-load.
    if (
      fromUser
      && prev <= 100
      && next > 100
      && !volumeBoostHintInFlight
      && store.load(VOLUME_BOOST_HINT_KEY, false) !== true
    ) {
      volumeBoostHintInFlight = true;
      void showDontShowAgainHint({
        storageKey: VOLUME_BOOST_HINT_KEY,
        title: t("volumeBoostWarnTitle"),
        text: t("volumeBoostWarnText"),
      }).finally(() => {
        volumeBoostHintInFlight = false;
      });
    }
  };
  document.getElementById("master-volume")?.addEventListener("input", (e) => {
    applyMasterVolume(e.target.value, { fromUser: true });
  });
  // Штрих на 100%: тап возвращает номинал (без подписи «100»).
  document.getElementById("master-volume-100")?.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    applyMasterVolume(100, { fromUser: true });
  });
  bindToggle(els.elClickWholes, setClickWholes);
  bindToggle(els.elClickSelected, setClickSelected);
  bindToggle(els.showRomansToggle, setShowRomans);

  syncVibeUi();
  if (els.vibeToggle) {
    let vibeBusy = false;
    els.vibeToggle.addEventListener("change", async () => {
      if (vibeBusy) return;
      const on = !!els.vibeToggle.checked;
      if (!isMetroNativeApp()) {
        state.vibe = false;
        syncVibeUi();
        syncEngine();
        persist();
        return;
      }
      vibeBusy = true;
      try {
        if (on && store.load(VIBE_HINT_KEY, false) !== true) {
          await showDontShowAgainHint({
            storageKey: VIBE_HINT_KEY,
            title: t("vibeDeviceWarnTitle"),
            text: t("vibeDeviceWarnText"),
          });
        }
        if (on) {
          try { window.MetroNative.vibrate(15); } catch { /* ignore */ }
        }
        state.vibe = on;
        persist();
        syncEngine();
        syncVibeUi();
      } finally {
        vibeBusy = false;
      }
    });
  }
  syncClickUi();

  document.getElementById("expand-collapse-btn")?.addEventListener("click", () => {
    setStrumExpanded(false);
  });
  document.getElementById("share-btn")?.addEventListener("click", () => {
    toggleShareMenu();
  });
  document.getElementById("share-menu")?.addEventListener("click", (e) => {
    const item = e.target.closest?.("[data-share]");
    if (!item || item.hidden) return;
    const kind = item.dataset.share;
    closeShareMenu();
    if (kind === "images") {
      void runShareBeatStrike();
      return;
    }
    if (kind === "video") window.__metroStudio?.exportUi?.open?.("video");
    else if (kind === "audio") window.__metroStudio?.exportUi?.open?.("audio");
  });
  document.addEventListener("pointerdown", (e) => {
    const menu = document.getElementById("share-menu");
    if (!menu || menu.hidden) return;
    if (e.target.closest?.("#share-menu, #share-btn")) return;
    closeShareMenu();
  }, true);
  document.getElementById("strip-wholes-btn")?.addEventListener("click", () => {
    if (!document.getElementById("panel-metro")?.classList.contains("is-chords-full")) return;
    setClickWholes(!state.clickWholes);
  });
  document.getElementById("strip-drums-btn")?.addEventListener("click", () => {
    if (!document.getElementById("panel-metro")?.classList.contains("is-chords-full")) return;
    if (selectedSoundPreset() !== "drums") return;
    state.drumsSound = !state.drumsSound;
    store.save("drumsSound", state.drumsSound);
    syncExpandChrome();
    syncEngine();
  });
  document.getElementById("strip-selected-btn")?.addEventListener("click", () => {
    if (!document.getElementById("panel-metro")?.classList.contains("is-chords-full")) return;
    setClickSelected(!state.clickSelected);
  });
  document.getElementById("strip-countin-btn")?.addEventListener("click", () => {
    if (!document.getElementById("panel-metro")?.classList.contains("is-chords-full")) return;
    state.countIn = !state.countIn;
    if (els.countInToggle) els.countInToggle.checked = !!state.countIn;
    syncExpandChrome();
    persist();
  });
  document.getElementById("strip-fingering-btn")?.addEventListener("click", () => {
    if (!document.getElementById("panel-metro")?.classList.contains("is-chords-full")) return;
    state.expandFingering = !state.expandFingering;
    // Синхронизируем галочку настроек с текущим показом аппликатуры
    state.expandKeyboard = !!state.expandFingering;
    if (els.expandKeyboardToggle) els.expandKeyboardToggle.checked = state.expandKeyboard;
    syncExpandChrome();
    persist();
    requestAnimationFrame(() => {
      strum._resize();
      strum.draw();
    });
  });

  if (els.tapTarget) {
    els.tapTarget.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      if (tapOverlayMode === "bpm") handleBpmTap();
      else if (tapOverlayMode === "latency") recordLatencyTap();
    });
  }
  if (els.tapRhythmTarget) {
    els.tapRhythmTarget.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      recordRhythmTap();
    });
  }
  if (els.tapRhythmDone) {
    els.tapRhythmDone.addEventListener("click", () => commitTapRhythm());
  }
  if (els.tapLatency) {
    els.tapLatency.value = String(state.tapLatencyMs);
    const applyLatency = () => setTapLatency(els.tapLatency.value);
    els.tapLatency.addEventListener("change", applyLatency);
    els.tapLatency.addEventListener("input", applyLatency);
  }
  document.getElementById("tap-latency-cal")?.addEventListener("click", () => {
    void startLatencyCal();
  });
  bindToggle(els.tapWithMusic, setTapWithMusic);
  if (els.tapOneBar) {
    els.tapOneBar.checked = !!state.tapOneBar;
    els.tapOneBar.addEventListener("change", () => {
      void setTapOneBar(!!els.tapOneBar.checked);
    });
  }
  if (els.tapOverlayClose) {
    els.tapOverlayClose.addEventListener("click", () => closeTapOverlay());
  }
  const helpBtn = document.getElementById("help-btn");
  const helpClose = document.getElementById("help-close");
  const helpOverlay = document.getElementById("help-overlay");
  let helpTapCount = 0;
  let helpTapAt = 0;
  let helpTapTimer = 0;
  let logoRaf = 0;
  let logoGen = 0;

  const logoOverlay = () => document.getElementById("logo-egg");

  /** Короткая вспышка в начале доли: strong, weak или пусто. Одновременно не бывают. */
  function logoPulse(startTs, nowMs) {
    const beats = Math.max(1, state.beats | 0);
    const bpm = Math.max(1, Number(state.bpm) || 100);
    const beatSec = 60 / bpm;
    const pulseSec = Math.min(0.08, beatSec * 0.32);
    if (engine?.running && engine.ctx && engine._noteLog?.length) {
      const t = engine.ctx.currentTime + 0.012;
      const subdiv = Math.max(1, engine.subdiv | 0);
      const log = engine._noteLog;
      let hit = null;
      for (let i = log.length - 1; i >= 0; i--) {
        const cell = log[i].beat | 0;
        if (log[i].when <= t && cell % subdiv === 0) {
          hit = log[i];
          break;
        }
      }
      if (hit) {
        if (t - hit.when > pulseSec) return "";
        const meter = Math.floor((hit.beat | 0) / subdiv);
        return meter % beats === 0 ? "strong" : "weak";
      }
    }
    const beatMs = beatSec * 1000;
    const elapsed = Math.max(0, nowMs - startTs);
    if (elapsed % beatMs > pulseSec * 1000) return "";
    const index = Math.floor(elapsed / beatMs + 1e-6);
    return index % beats === 0 ? "strong" : "weak";
  }

  function closeLogoEgg() {
    logoGen += 1;
    if (logoRaf) cancelAnimationFrame(logoRaf);
    logoRaf = 0;
    const overlay = logoOverlay();
    if (overlay) overlay.hidden = true;
  }

  function openLogoEgg() {
    const overlay = logoOverlay();
    if (!overlay) return;
    if (logoRaf) cancelAnimationFrame(logoRaf);
    overlay.hidden = false;
    overlay.dataset.pulse = "strong";
    const startTs = performance.now();
    const token = ++logoGen;
    let painted = "";
    const frame = () => {
      if (token !== logoGen) return;
      const pulse = logoPulse(startTs, performance.now());
      if (pulse !== painted) {
        painted = pulse;
        overlay.dataset.pulse = pulse;
      }
      logoRaf = requestAnimationFrame(frame);
    };
    logoRaf = requestAnimationFrame(frame);
  }

  if (helpBtn) {
    helpBtn.addEventListener("pointerdown", (e) => {
      if (e.button != null && e.button !== 0) return;
      e.preventDefault();
      const now = performance.now();
      if (now - helpTapAt > 450) helpTapCount = 0;
      helpTapAt = now;
      helpTapCount += 1;
      if (helpTapTimer) clearTimeout(helpTapTimer);
      helpTapTimer = 0;
      if (helpTapCount >= 7) {
        helpTapCount = 0;
        openLogoEgg();
        return;
      }
      helpTapTimer = setTimeout(() => {
        helpTapCount = 0;
        helpTapTimer = 0;
        openHelp();
      }, 280);
    });
    helpBtn.addEventListener("click", (e) => {
      if (e.detail === 0) openHelp();
    });
  }
  const logoEgg = document.getElementById("logo-egg");
  if (logoEgg) {
    logoEgg.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      closeLogoEgg();
    });
  }
  if (helpClose) helpClose.addEventListener("click", () => closeHelp());
  if (helpOverlay) {
    helpOverlay.addEventListener("click", (e) => {
      if (e.target === helpOverlay) closeHelp();
      const tab = e.target.closest?.("[data-help-tab]");
      if (tab) setHelpTab(tab.dataset.helpTab);
    });
  }

  if (els.chordsFullscreen) {
    els.chordsFullscreen.addEventListener("click", () => openChordsOverlay());
  }
  els.manualChordForm?.addEventListener("click", () => {
    setAddChordFormMode(!state.addChordFormMode);
  });
  els.addChordCancel?.addEventListener("click", () => {
    setAddChordPanelOpen(false, { fromUser: true });
  });
  if (els.expandKeyboardToggle) {
    els.expandKeyboardToggle.checked = state.expandKeyboard;
    bindToggle(els.expandKeyboardToggle, (on) => {
      state.expandKeyboard = on;
      syncExpandKeyboardUi();
      const metro = document.getElementById("panel-metro");
      if (metro?.classList.contains("is-chords-full")) {
        state.expandFingering = !!on;
      }
      syncExpandChrome();
      persist();
    });
  }
  if (els.countInToggle) {
    els.countInToggle.checked = state.countIn;
    bindToggle(els.countInToggle, (on) => {
      state.countIn = on;
      syncExpandChrome();
      persist();
    });
  }
  if (els.expandOnStartToggle) {
    els.expandOnStartToggle.checked = state.expandOnStart;
    bindToggle(els.expandOnStartToggle, (on) => {
      state.expandOnStart = on;
      persist();
    });
  }
  if (els.highlightPlayExpandToggle) {
    els.highlightPlayExpandToggle.checked = state.highlightPlayExpand;
    bindToggle(els.highlightPlayExpandToggle, (on) => {
      state.highlightPlayExpand = on;
      syncPlayHighlightMode();
      persist();
    });
  }
  if (els.showAllChordFillsToggle) {
    els.showAllChordFillsToggle.checked = state.showAllChordFills;
    bindToggle(els.showAllChordFillsToggle, (on) => {
      state.showAllChordFills = on;
      syncPlayHighlightMode();
      persist();
    });
  }
  if (els.accentBeat1Toggle) {
    els.accentBeat1Toggle.checked = state.accentBeat1;
    bindToggle(els.accentBeat1Toggle, (on) => {
      state.accentBeat1 = on;
      syncEngine();
      persist();
    });
  }
function syncGermanNotationHelp() {}

async function toggleGermanNotationHelp(e) {
  e?.preventDefault();
  e?.stopPropagation();
  const btn = document.getElementById("german-notation-help");
  if (btn) {
    btn.classList.add("is-on");
    btn.setAttribute("aria-expanded", "true");
  }
  await showAppDialog({
    title: t("germanNotationHelpTitle"),
    hint: `${t("germanNotationHelpH")}\n${t("germanNotationHelpB")}\n\n${t("germanNotationHelpExample")}`,
    actionLabel: t("drumHintOk"),
    showCancel: false,
  });
  if (btn) {
    btn.classList.remove("is-on");
    btn.setAttribute("aria-expanded", "false");
  }
}

  if (els.germanNotationToggle) {
    els.germanNotationToggle.checked = state.germanNotation;
    bindToggle(els.germanNotationToggle, (on) => {
      state.germanNotation = on;
      syncTimeline();
      refreshGridEditor();
      refreshMetroRanked();
      refreshRanked();
      refreshPiece();
      refreshMetroHeader();
      if (state.keyPickerOpen) renderKeyPicker();
      if (state.keyHelpOpen) setKeyHelpOpen(true);
      refreshFingeringDock(state.flagChord);
      if (els.fingeringEditor && !els.fingeringEditor.hidden
          && state.flagChord && state.flagChord !== "—") {
        const shown = displayChord(state.flagChord);
        if (els.fingeringTitle) els.fingeringTitle.textContent = `${t("fingering")} · ${shown}`;
        if (els.fingeringChordName) els.fingeringChordName.value = shown;
      }
      persist();
    });
  }
  const germanHelp = document.getElementById("german-notation-help");
  if (germanHelp) germanHelp.addEventListener("click", toggleGermanNotationHelp);
  document.querySelectorAll("[data-tuning-disp]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.tuningDisplay = btn.dataset.tuningDisp === "name" ? "name" : "notes";
      syncTuningDisplayUi();
      refreshStatusStrip();
      persist();
    });
  });
  if (els.chordsOverlayClose) {
    els.chordsOverlayClose.addEventListener("click", () => closeChordsOverlay());
  }
  if (els.chordsOverlay) {
    els.chordsOverlay.addEventListener("click", (e) => {
      if (e.target === els.chordsOverlay) closeChordsOverlay();
    });
  }
  document.addEventListener("fullscreenchange", onBrowserFullscreenChange);
  document.addEventListener("webkitfullscreenchange", onBrowserFullscreenChange);

  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      e.preventDefault();
      if (typeof closeDrumHint === "function") {
        closeDrumHint();
        return;
      }
      if (closeEscapeOverlay()) return;
      const layoutFull = !!document.getElementById("panel-metro")?.classList.contains("is-chords-full");
      const browserFull = !!browserFullscreenElement();
      if (layoutFull || browserFull) {
        if (layoutFull) setStrumExpanded(false);
        else exitPlayFullscreen();
        return;
      }
      if (performance.now() - fullscreenLeftAt < 500) return;
      handleAppBack();
      return;
    }
    // ПК: пробел — старт/стоп (не в полях ввода)
    if (e.code === "Space" || e.key === " ") {
      const t = e.target;
      const tag = t && t.tagName ? t.tagName.toLowerCase() : "";
      if (tag === "input" || tag === "textarea" || tag === "select" || t?.isContentEditable) return;
      e.preventDefault();
      toggleMetro();
    }
  });

  window.addEventListener("popstate", () => {
    closeTopUiLayer();
  });

  // Свайп влево/вправо только по полоске вкладок (не по содержимому панели —
  // иначе горизонтальный скролл пикера тональностей уводит на «Строй»).
  const swipeRoot = document.querySelector(".app-tabs");
  if (swipeRoot) {
    let sx = 0;
    let sy = 0;
    swipeRoot.addEventListener("pointerdown", (e) => {
      if (e.target.closest("button, input, a, canvas, label")) return;
      sx = e.clientX;
      sy = e.clientY;
    });
    swipeRoot.addEventListener("pointerup", (e) => {
      if (!sx && !sy) return;
      const dx = e.clientX - sx;
      const dy = e.clientY - sy;
      sx = sy = 0;
      if (Math.abs(dx) < 56 || Math.abs(dx) < Math.abs(dy) * 1.4) return;
      const order = ["tempo", "setup", "rhythm", "songs", "settings"];
      const i = order.indexOf(state.metroTab);
      if (i < 0) return;
      const next = order[Math.max(0, Math.min(order.length - 1, i + (dx < 0 ? 1 : -1)))];
      if (next !== state.metroTab) setMetroTab(next, { force: true });
    });
  }

  /** Полноэкран: спросить и выйти к вкладке (метроном не останавливаем). */
  async function leaveFullscreenForSettings(hintKey, go) {
    const full = !!document.getElementById("panel-metro")?.classList.contains("is-chords-full");
    if (!full) {
      go();
      return;
    }
    const ok = await showAppDialog({
      title: t(hintKey),
      hint: t("dialogConfirmHint"),
      actionLabel: t("fullscreenLeaveAction"),
    });
    if (!ok) return;
    setStrumExpanded(false);
    go();
  }

  document.getElementById("status-key")?.addEventListener("click", () => {
    leaveFullscreenForSettings("fullscreenLeaveKey", () => {
      setMetroTab("tempo", { force: true });
      setKeyPickerOpen(true);
      pushUiLayer("key-picker");
    });
  });
  document.getElementById("status-tuning")?.addEventListener("click", () => {
    leaveFullscreenForSettings("fullscreenLeaveTuning", () => {
      setMetroTab("setup", { force: true });
    });
  });
  {
    const capoBtn = document.getElementById("status-capo");
    if (capoBtn) {
      let holdTimer = null;
      let holdFired = false;
      const clearHold = () => {
        if (holdTimer) {
          clearTimeout(holdTimer);
          holdTimer = null;
        }
      };
      capoBtn.addEventListener("pointerdown", (e) => {
        if (e.button != null && e.button !== 0) return;
        holdFired = false;
        clearHold();
        try { capoBtn.setPointerCapture?.(e.pointerId); } catch { /* ignore */ }
        holdTimer = setTimeout(() => {
          holdTimer = null;
          holdFired = true;
          setCapo(Math.max(0, state.capo - 1));
        }, 420);
      });
      const endCapo = (e) => {
        if (e.button != null && e.button !== 0) return;
        clearHold();
        if (holdFired) {
          holdFired = false;
          return;
        }
        // Тап: +1, с максимума (7) снова в 0
        setCapo(state.capo >= 7 ? 0 : state.capo + 1);
      };
      capoBtn.addEventListener("pointerup", endCapo);
      capoBtn.addEventListener("pointercancel", () => {
        clearHold();
        holdFired = false;
      });
    }
  }
  document.getElementById("status-bpm")?.addEventListener("click", () => {
    leaveFullscreenForSettings("fullscreenLeaveBpm", () => {
      setMetroTab("tempo", { force: true });
    });
  });
  {
    const songEl = document.getElementById("status-song");
    if (songEl?.tagName === "INPUT") {
      const commitSong = () => {
        const next = String(songEl.value || "").trim() || untitledTitle();
        if (next === state.songTitle) {
          songEl.value = next;
          return;
        }
        state.songTitle = next;
        songEl.value = state.songTitle;
        persist();
        refreshStatusStrip();
        refreshSongsPanel();
      };
      songEl.addEventListener("focus", () => {
        if (songEl.value === untitledTitle()) songEl.select();
      });
      songEl.addEventListener("change", commitSong);
      songEl.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          songEl.blur();
        }
      });
      songEl.addEventListener("blur", commitSong);
    }
  }
  document.getElementById("song-save-btn")?.addEventListener("click", () => {
    void promptSaveSongSlot();
  });

  if (els.addChordBelow) {
    els.addChordBelow.addEventListener("click", () => addEmptyBarChord());
  }
  document.getElementById("add-chord-always")?.addEventListener("click", () => addEmptyBarChord());
  // Любой следующий жест (в том числе вкладка «Настройки») снова открывает
  // выход, если полноэкран или WebView успели подвесить контекст.
  document.addEventListener("pointerdown", () => {
    try {
      if (engine.ctx && engine.ctx.state === "suspended") engine.ctx.resume().catch(() => {});
    } catch { /* */ }
  }, true);
  els.startStop.addEventListener("pointerdown", () => {
    try { engine.unlockFromGesture(); } catch { /* */ }
  });
  els.startStop.addEventListener("click", toggleMetro);
}

async function init() {
  if (!tuningById(state.tuningId)) state.tuningId = "standard";
  // A saved voice pack must not survive on the web build: there are no
  // samples there, so fall back to the wood click instead of silent counting.
  if ((!VOICE_COUNT_ENABLED || !IS_MOBILE_APP) && isVoicePreset(normalizeSoundPreset(state.soundPreset))) {
    state.soundPreset = "wood";
    store.save("soundPreset", "wood");
  }
  state.fingerings = migrateFingerings(store.load("fingerings", {}) || {});
  await loadFingeringsCatalog();
  applyDomI18n();
  syncLangChips();
  onLangChange(() => {
    applyDomI18n();
    syncLangChips();
    refreshUiAfterLang();
  });
  document.querySelectorAll("[data-lang]").forEach((btn) => {
    btn.addEventListener("click", () => applyLanguage(btn.dataset.lang));
  });
  bindSoundPicker();
  drumEditor = mountDrumEditor({
    isAvailable: () => drumsVisible(),
    strum: () => strum,
    getBrush: () => state.drumBrush,
    setBrush: (id) => setDrumBrush(id),
    onTap: (abs) => placeDrumAt(abs),
    onErase: (abs) => eraseDrumAt(abs),
    onFill: () => fillDefaultDrums(),
    onClear: () => clearDrums(),
    onModeChange: (on) => {
      // While the drum brush is active, no chord stays highlighted.
      if (on) state.selectedChordAt = -1;
    },
    redraw: () => strum.draw(),
  });
  // Кнопка барабанов ставится в bootStudio → onStudioChrome, когда пак уже выбран.
  wire();
  syncStrumPatterns();
  syncTimeline();
  refreshPiece();
  refreshRanked();
  refreshMeters();
  refreshCapoRow();
  refreshTuningRow();
  refreshMetroHeader();
  refreshGridEditor();
  refreshKeyLine();
  syncClickUi();
  syncFingeringDockUi();
  syncExpandKeyboardUi();
  syncSubdivCycleUi();
  syncTuningDisplayUi();
  syncSetupUi();
  syncAddChordPanelUi();
  // Старт со свёрнутыми вкладками — больше места под сетку
  state.tabPanelCollapsed = true;
  document.querySelectorAll("[data-tab-panel]").forEach((p) => { p.hidden = true; });
  document.querySelectorAll("[data-tab]").forEach((btn) => {
    btn.classList.remove("is-on");
    btn.setAttribute("aria-selected", "false");
  });
  syncTabOverlayClass();
  setEditStrokes(true);
  state.altUp = true;
  syncClickUi();
  if (!hasNamedChords()) {
    state.selectedChordAt = 0;
    state.pendingInsertAt = 0;
    strum.setSelected(0);
    setFingeringDockOpen(true);
  }
  refreshMetroRanked();
  refreshStatusStrip();
  syncChordDelete();
  requestAnimationFrame(() => fitTabPopover());
  window.addEventListener("resize", () => fitTabPopover());
  syncTapWithMusicUi();
  syncTapOneBarUi();
  setStrumExpanded(false);
  syncPlayHighlightMode();
  syncEngine();
  setMode("metro");
  refreshSongsPanel();
  clearSongDirty();
  songDirtyReady = true;

  // FX + video/audio export
  window.__metroStudio = bootStudio({
    state,
    strum,
    persist,
    markSongDirty,
    confirmDialog: (opts) => showAppDialog(opts),
    buildExportSong,
    getSoundingStrings: () => {
      const chord = state.flagChord;
      if (!chord || chord === "—") {
        const ev = state.chordEvents.find((e) => e.chord && e.chord !== "—");
        if (!ev) return [1, 2, 3, 4, 5, 6];
        return soundingStringNumbers(getFingering(ev.chord), state.capo);
      }
      return soundingStringNumbers(getFingering(chord), state.capo);
    },
    onFxStringsChange: (strings) => {
      state.proGlowStrings = strings && strings.length ? strings : null;
      if (strings?.length) {
        if (!state.flagChord) {
          const ev = state.chordEvents.find((e) => e.chord && e.chord !== "—");
          if (ev) state.flagChord = ev.chord;
        }
        if (state.flagChord) refreshFingeringDock(state.flagChord);
      } else if (els.chordFlagDiag && !state.proGlowStrings) {
        stopChordGlowLoop(els.chordFlagDiag);
        if (state.flagChord) refreshFingeringDock(state.flagChord);
      } else if (state.flagChord) {
        refreshFingeringDock(state.flagChord);
      }
    },
    onStudioChrome: () => {
      try {
        drumEditor?.ensure?.();
        drumEditor?.sync?.();
      } catch { /* */ }
    },
    onChordPeek: (at) => {
      // FX: только показать аппликатуру, без панели «добавить» / смены аккорда
      const ev = state.chordEvents.find((e) => e.at === at);
      if (!ev?.chord || ev.chord === "—") return;
      state.selectedChordAt = at;
      state.pendingInsertAt = -1;
      clearRangeDraft();
      state.flagChord = ev.chord;
      strum.setSelected(at);
      strum.clearRangeDraft();
      updateChordFlagForEvent(ev);
      try { setAddChordPanelOpen(false, { fromUser: false }); } catch { /* */ }
      try { cancelManualEdit(); } catch { /* */ }
      try { setFingeringDockOpen(true); } catch { /* */ }
      refreshFingeringDock(ev.chord);
      syncChordDelete();
      refreshRangeHint();
    },
    onFxModeChange: (mode) => {
      // mode: 'off' | 'on' | 'anim' — в off полный ритм как раньше
      const edit = mode === "on" || mode === "anim";
      const wasEdit = !!document.querySelector(".app")?.classList.contains("is-fx-mode");
      document.querySelector(".app")?.classList.toggle("is-fx-mode", edit);
      document.getElementById("panel-metro")?.classList.toggle("is-fx-mode", edit);
      document.querySelector(".app")?.classList.toggle("is-fx-anim", mode === "anim");
      if (edit) {
        closeStrokeOptMenu();
        closeChordHoldMenu();
        state.pendingInsertAt = -1;
        clearRangeDraft();
        strum.clearRangeDraft();
        try { cancelManualEdit(); } catch { /* */ }
        try { setAddChordPanelOpen(false, { fromUser: false }); } catch { /* */ }
        // Плашка только при входе в FX (off → on/anim), не при on ↔ anim.
        if (!wasEdit) maybeFxHint();
      }
      try { syncChordDelete(); } catch { /* */ }
      try { refreshRangeHint(); } catch { /* */ }
    },
  });

  try {
    drumEditor?.ensure?.();
    drumEditor?.sync?.();
  } catch { /* */ }

  publishBrowserMedia(false);
  window.__metroReady = true;
  bindSelectHint();
  const bootErr = document.getElementById("boot-error");
  if (bootErr) bootErr.hidden = true;
  // Splash stays hidden until i18n is applied (no RU→EN flash).
  // resolveStartupLang → initLang already ran at state init; applyDomI18n above.
  const splash = document.getElementById("welcome-splash");
  const welcomeKey = "metro-welcome-seen";
  let seen = false;
  try { seen = localStorage.getItem(welcomeKey) === "1"; } catch { /* */ }
  if (splash && !seen) {
    applyDomI18n();
    splash.hidden = false;
    document.getElementById("welcome-continue")?.addEventListener("click", () => {
      splash.hidden = true;
      try { localStorage.setItem(welcomeKey, "1"); } catch { /* */ }
    }, { once: true });
  }
  for (const id of ["play-bars", "mute-bars"]) {
    document.getElementById(id)?.addEventListener("change", () => {
      syncEngine();
      syncTempoDetail();
    });
  }
  {
    const tempo = prepareTempo(
      store.load("tempoPoints", []),
      store.load("tempoShape", "step"),
      Math.max(1, state.barCount | 0),
    );
    state.tempoPoints = tempo.points;
    state.tempoShape = tempo.shape;
    tempoBrush = tempo.shape;
  }
  state.tempoDetailOpen = false;
  syncEngine();
  document.getElementById("tempo-point-add")?.addEventListener("click", () => addTempoPoint());
  document.getElementById("tempo-shape-row")?.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-tempo-shape]");
    if (!btn) return;
    tempoBrush = normalizeTempoShape(btn.dataset.tempoShape);
    tempoBrushArmed = tempoSeg == null;
    if (tempoSeg != null) setSegmentShape(tempoSeg, tempoBrush);
    renderTempoPoints();
    if (tempoSeg == null) return;
    persist();
    syncEngine();
    markSongDirty();
  });
  document.getElementById("tempo-detail-btn")?.addEventListener("click", () => {
    setTempoDetailOpen(!state.tempoDetailOpen);
  });
  document.getElementById("tempo-even")?.addEventListener("click", () => evenSelectedTempo());
  document.getElementById("tempo-clear-points")?.addEventListener("click", () => clearTempoPoints());
  wireTempoMap();
}

init().catch((err) => {
  console.error(err);
  const bootErr = document.getElementById("boot-error");
  if (bootErr) {
    bootErr.hidden = false;
    bootErr.textContent = "Ошибка запуска: " + (err && err.message ? err.message : String(err));
  }
});
