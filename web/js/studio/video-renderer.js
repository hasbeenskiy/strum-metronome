/**
 * Frame-by-frame video renderer (solid bg, music header, grid/scene, FX).
 * 9:16 layout respects Shorts/Reels/TT/RuTube safe zones.
 */
import { isSounding, colorForRoman, isArpeggioStep, isPairStep, isPalmStep, stripPair } from "../theory.js?v=ux30";
import {
  paintChordDiagram,
  soundingStringNumbers,
  diagramLayout,
  videoFretRows,
  fretLabelGutter,
  songFretRows,
} from "../fretboard.js?v=ux6";
import { strokeKind, strumEvents, gracePairEvents, gracePluckPlan } from "../strum-synth.js?v=ux56";
import { aspectSize, bgColor, fxCovering, normalizeFxList, normalizeVideoPrefs } from "./effects-model.js";
import { drawFxAnimated, fxAnimDur } from "./effects-runtime.js";
import { buildStepTimes, locateStep } from "../tempo-map.js";

const FPS = 30;
const HEADER_H_16 = 72;
const HEADER_H_9 = 88;
/** Reused offscreen canvas for fingering frames (avoid alloc per frame). */
let _fingeringCanvas = null;
/** Строка превью 16:9: карточка и такт вместе, с затуханием вниз. */
let _wideRow = null;
/** Кадр для наложения: без фона и без цветного свечения, альфа остаётся в холсте. */
let _frameOverlay = false;
let _pairColor = null;
let _pairMask = null;

/** Safe margins as fractions of frame — avoid platform UI (YT/Reels/TT/RuTube). */
const SAFE_9 = { top: 0.10, bottom: 0.20, left: 0.045, right: 0.15 };
const SAFE_16 = { top: 0.06, bottom: 0.10, left: 0.05, right: 0.05 };

function stepsPerBar(pattern) {
  return Math.max(1, (pattern || "----").length);
}

function patternForBar(bar, pattern, barPatterns) {
  if (Array.isArray(barPatterns) && barPatterns.length) {
    const i = ((bar % barPatterns.length) + barPatterns.length) % barPatterns.length;
    return barPatterns[i] || pattern;
  }
  return pattern;
}

function eventAtOrBefore(events, abs) {
  let at = 0;
  for (const e of events) {
    if (e.at <= abs) at = e.at;
    else break;
  }
  return at;
}

function roundRightRect(ctx, x, y, w, h, r) {
  const rr = Math.min(Math.max(0, r), w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x + w - rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.lineTo(x, y + h);
  ctx.closePath();
}

function roundRect(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function fillMiniArrow(ctx, cx, cy, tw, th, down, fill) {
  ctx.beginPath();
  if (down) {
    ctx.moveTo(cx, cy + th);
    ctx.lineTo(cx - tw, cy - th * 0.55);
    ctx.lineTo(cx + tw, cy - th * 0.55);
  } else {
    ctx.moveTo(cx, cy - th);
    ctx.lineTo(cx - tw, cy + th * 0.55);
    ctx.lineTo(cx + tw, cy + th * 0.55);
  }
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
}

function drawArrow(ctx, x, y, w, h, step, color) {
  if (step === "-" || !isSounding(step)) return;
  const base = stripPair(step);
  const mute = base === "M" || base === "m" || base === "V" || base === "v";
  const pm = isPalmStep(step);
  const down = base === "D" || base === "M" || base === "W" || base === "V" || base === "~" || base === "H";
  const cx = x + w / 2;
  const optY = y + h * 0.16;
  const arrowTop = y + h * 0.2;
  const arrowH = Math.max(12, h * 0.68);
  const cy = arrowTop + arrowH / 2;
  const tw = Math.min(w, arrowH) * 0.28;
  const th = Math.min(w, arrowH) * 0.34;
  const fill = color || (mute ? "#7a8790" : pm ? "#5c6770" : "#2a3340");
  fillMiniArrow(ctx, cx, cy, tw, th, down, fill);
  if (isPairStep(step)) {
    const ptw = tw * 0.42;
    const pth = th * 0.5;
    const gap = Math.max(ptw * 2.2, 3);
    const rightCx = x + w - ptw - 1;
    const leftCx = rightCx - gap;
    fillMiniArrow(ctx, leftCx, cy, ptw, pth, true, fill);
    fillMiniArrow(ctx, rightCx, cy, ptw, pth, false, fill);
  }
  if (isArpeggioStep(step)) {
    const amp = Math.max(2, tw * 0.45);
    const halfH = Math.max(6, th * 0.95);
    const x0 = cx - tw - amp - 2;
    ctx.beginPath();
    for (let i = 0; i <= 8; i++) {
      const u = i / 8;
      const yy = cy - halfH + u * halfH * 2;
      const xx = x0 + Math.sin(u * Math.PI * 2) * amp;
      if (i === 0) ctx.moveTo(xx, yy);
      else ctx.lineTo(xx, yy);
    }
    ctx.strokeStyle = fill;
    ctx.lineWidth = Math.max(1.3, w * 0.04);
    ctx.lineCap = "round";
    ctx.stroke();
  }
  if (mute) {
    ctx.fillStyle = fill;
    ctx.font = `700 ${Math.max(10, h * 0.2)}px system-ui,sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("×", cx, optY);
  } else if (pm) {
    ctx.fillStyle = fill;
    ctx.font = `700 ${Math.max(9, h * 0.16)}px system-ui,sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("PM", cx, optY);
  }
}

function cellIntervalSec(bpm, subdiv) {
  const b = Math.max(20, Number(bpm) || 100);
  const s = Math.max(1, Number(subdiv) || 1);
  return 60 / b / s;
}

function songTimes(song) {
  return buildStepTimes({
    bpm: song.bpm,
    bars: Math.max(1, song.barCount | 0),
    subdiv: song.subdiv,
    points: song.tempoPoints,
    shape: song.tempoShape,
    stepsPerBar: stepsPerBar(song.pattern),
  });
}

export function computeDurationSec(opts) {
  return songTimes(opts).duration;
}

/** Строка параметров на плашке. textX — ось шестой струны. */
function drawWideStatus(ctx, meta, plateX, textX, panelTop) {
  const chips = [];
  if (meta.key) chips.push(`Key ${meta.key}`);
  if (meta.tuning) chips.push(meta.tuning);
  if (meta.capo != null) chips.push(`Capo ${meta.capo}`);
  if (meta.bpm != null) chips.push(`${meta.bpm} BPM`);
  if (meta.meter) chips.push(meta.meter);
  const text = chips.join(" · ");
  if (!text) return;
  const fs = Math.round(HEADER_H_16 * 0.22);
  ctx.font = `500 ${fs}px system-ui,sans-serif`;
  const tw = ctx.measureText(text).width;
  const plateH = fs + 16;
  const plateY = panelTop - 8 - plateH;
  const plateW = Math.max(48, textX - plateX + tw + 16);
  const shade = ctx.createLinearGradient(plateX, plateY, plateX, plateY + plateH);
  shade.addColorStop(0, "rgba(8,10,12,0.82)");
  shade.addColorStop(1, "rgba(8,10,12,0.58)");
  ctx.fillStyle = shade;
  roundRect(ctx, plateX, plateY, plateW, plateH, 16);
  ctx.fill();
  ctx.fillStyle = "rgba(255,255,255,0.78)";
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText(text, textX, plateY + plateH / 2);
}

function strokeCharAt(song, absStep) {
  const spb = stepsPerBar(song.pattern);
  const bar = Math.floor(absStep / Math.max(1, spb));
  const step = absStep % Math.max(1, spb);
  const pat = patternForBar(bar, song.pattern, song.barPatterns) || song.pattern || "";
  return pat[step] || "-";
}

function chordAtStep(events, absStep) {
  const at = eventAtOrBefore(events, absStep);
  const ev = events.find((e) => e.at === at);
  return ev?.chord && ev.chord !== "—" ? ev.chord : null;
}

/**
 * Glow follows the guitar schedule: strumEvents offsets, plus the grace-pair
 * rake (cell/2 and 3·cell/4, ~72% of a cell/4 window). Rest «-» stays dark.
 */
function resolveStrokeGlow(song, absStep, localT, interval, stepLen) {
  const chord = chordAtStep(song.events || [], absStep);
  if (!chord) return { strings: null, ampBy: null, fingering: null };
  const fingering = song.fingerings?.[chord] || null;
  if (!fingering) return { strings: null, ampBy: null, fingering: null };
  const capo = song.capo | 0;
  let nums = soundingStringNumbers(fingering, capo);
  if (!nums.length) return { strings: null, ampBy: null, fingering };

  const fx = fxCovering(song.fxByStep, absStep);
  if (fx?.fxId === "strings" && Array.isArray(fx.strings) && fx.strings.length) {
    const set = new Set(nums);
    const picked = fx.strings.map((n) => n | 0).filter((n) => set.has(n));
    nums = picked.length ? picked : nums.slice(0, 1);
  }

  const strings = nums.map((n) => ({
    index: 6 - (n | 0),
    string: n | 0,
    silent: false,
    hz: 110,
  }));
  const cellAt = (i) => {
    const len = stepLen?.[i];
    return Math.max(0.02, Number.isFinite(len) && len > 0 ? len : (Number(interval) || 0.25));
  };
  const step = strokeCharAt(song, absStep);
  const kind = strokeKind(step);
  const damp = !!(kind && (kind.muted || kind.pm));
  // Глушение обрывает звон. Иначе струны прошлого боя в том же аккорде
  // продолжают колыхаться, пока не встретится пауза-серый аккорд.
  const hits = [];
  if (!damp) {
    for (const ev of priorSustainHits(song, absStep, chord, strings, cellAt)) {
      hits.push({ ...ev, offset: PRIOR_SUSTAIN });
    }
  }
  hits.push(...stepHits(strings, step, cellAt(absStep)));
  return ampsFromHits(hits, localT, fingering);
}

function stepHits(strings, step, cell) {
  const kind = strokeKind(step);
  const hits = [];
  if (kind) {
    for (const ev of strumEvents(strings, {
      direction: kind.direction,
      muted: kind.muted,
      wave: kind.wave,
      pm: !!kind.pm,
      cellSec: cell,
    })) {
      if (ev.palm || ev.index == null) continue;
      hits.push(ev);
    }
  }
  // Звук пары не зависит от глушения. Q/q тоже рисуют два коротких прохода.
  if (isPairStep(step)) {
    hits.push(...graceVisualHits(strings, cell));
  }
  return hits;
}

/** Последний незаглушенный бой внутри того же аккорда. Серый аккорд обрывает поиск. */
function priorSustainHits(song, absStep, chord, strings, cellAt) {
  for (let prev = absStep - 1; prev >= 0; prev--) {
    if (chordAtStep(song.events || [], prev) !== chord) return [];
    const step = strokeCharAt(song, prev);
    const kind = strokeKind(step);
    if (kind && (kind.muted || kind.pm)) return [];
    if (!kind && !isPairStep(step)) continue;
    return stepHits(strings, step, cellAt(prev));
  }
  return [];
}

/** Same schedule as gracePairEvents: second half of the cell. */
function graceVisualHits(strings, cell) {
  const passes = gracePairEvents(strings, { cellSec: cell });
  const out = [];
  for (const p of passes) {
    const plan = gracePluckPlan(strings, { up: p.up, dur: p.dur });
    for (let i = 0; i < plan.length; i++) {
      out.push({
        index: plan[i].spec.index | 0,
        offset: p.offset + plan[i].at,
        gain: p.gain * (1 - i * 0.055),
      });
    }
  }
  return out;
}

/** Метка звона прошлого боя. Свой проход тоже бывает чуть раньше клетки, но не на секунды. */
const PRIOR_SUSTAIN = -10;

function ampsFromHits(hits, localT, fingering) {
  /** @type {Record<number, {offset:number, gain:number}>} */
  const latest = {};
  for (const ev of hits) {
    const offset = Number(ev.offset) || 0;
    if (localT < offset) continue;
    const num = 6 - (ev.index | 0);
    const prevHit = latest[num];
    if (!prevHit || offset >= prevHit.offset) latest[num] = { offset, gain: Number(ev.gain) || 1 };
  }
  const active = [];
  /** @type {Record<number, number>} */
  const ampBy = {};
  for (const numStr of Object.keys(latest)) {
    const num = numStr | 0;
    const hit = latest[num];
    const prior = hit.offset <= PRIOR_SUSTAIN;
    const age = prior ? 1 : localT - hit.offset;
    const attack = prior ? 1 : Math.min(1, age / 0.045);
    const amp = Math.max(0.1, (0.25 + 0.75 * attack) * hit.gain);
    active.push(num);
    ampBy[num] = amp;
  }
  return { strings: active.length ? active : null, ampBy, fingering };
}

function songFretMetrics(song) {
  const capo = song.capo | 0;
  const list = Object.values(song.fingerings || {}).filter(Boolean);
  const rows = songFretRows(list);
  let gutter = 11;
  for (const f of list) {
    gutter = Math.max(gutter, fretLabelGutter(f, capo, rows));
  }
  return { rows, gutter, list, capo };
}

function drawSceneLayer(ctx, area, absStep, events, tPulse, glowOpts = null, romans = null, roomy = false, metrics = null) {
  const { x, y, w, h } = area;
  if (h < 40) return;
  const chord = chordAtStep(events, absStep);
  const col = chord ? colorForRoman((romans && romans[chord]) || "") : "#445055";

  if (!_frameOverlay) {
    const g = ctx.createRadialGradient(x + w / 2, y + h * 0.55, 8, x + w / 2, y + h * 0.5, Math.max(w, h) * 0.55);
    g.addColorStop(0, hexAlpha(col, 0.35 + 0.25 * tPulse));
    g.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = g;
    ctx.fillRect(x, y, w, h);
  }

  const showDiag = !!(glowOpts?.showFingering && glowOpts?.fingering && h >= 90);
  if (showDiag && roomy && area.axisX) {
    const pad = 16;
    const axisX = area.axisX;
    const rightLimit = area.rightLimit;
    const maxInner = Math.max(120, rightLimit - axisX - pad * 2);
    const fing = glowOpts.fingering;
    const capo = glowOpts.capo | 0;
    const rows = metrics?.rows || videoFretRows(fing, capo);
    const gutter = Math.max(fretLabelGutter(fing, capo, rows), metrics?.gutter || 11);
    let nameSize = Math.round(Math.min(40, w * 0.07));
    const fitName = (size) => {
      ctx.font = `700 ${size}px system-ui,sans-serif`;
      return ctx.measureText(chord || "—").width;
    };
    while (nameSize > 18 && fitName(nameSize) > maxInner) nameSize -= 1;
    const nameW = fitName(nameSize);
    const nameH = nameSize + 8;
    let diagW = Math.max(140, Math.min(maxInner, Math.round(w * 0.44)));
    let cellH = Math.max(26, Math.round(diagW * 0.16));
    const samples = metrics?.list?.length ? metrics.list : [fing];
    const tallest = (ch) => {
      let t = 0;
      for (const f of samples) {
        t = Math.max(t, diagramLayout(diagW, 800, f, {
          rows,
          cellH: ch,
          balancedMarks: true,
          capoFallback: capo,
          labelGutter: gutter,
        }).usedH);
      }
      return t;
    };
    let plateInner = nameH + 6 + tallest(cellH);
    const room = h - 8;
    if (plateInner + pad * 2 > room && tallest(cellH) > 0) {
      cellH = Math.max(18, Math.floor(cellH * (room - pad * 2 - nameH - 6) / tallest(cellH)));
      plateInner = nameH + 6 + tallest(cellH);
    }
    const used = diagramLayout(diagW, 800, fing, {
      rows,
      cellH,
      balancedMarks: true,
      capoFallback: capo,
      labelGutter: gutter,
    }).usedH;
    const capoFs = Math.max(14, Math.round(Math.min(30, diagW * 0.07)) - 8);
    ctx.font = `700 ${capoFs}px system-ui,sans-serif`;
    const capoW = (fing.capo | 0) > 0 || capo > 0 ? ctx.measureText(`Capo ${fing.capo || capo}`).width : 0;
    const plateW = Math.min(rightLimit - axisX, Math.ceil(Math.max(diagW, nameW, capoW) + pad * 2));
    const plateH = Math.ceil(plateInner + pad * 2);
    const plateY = y;
    ctx.save();
    const shade = ctx.createLinearGradient(axisX, plateY, axisX, plateY + plateH);
    shade.addColorStop(0, "rgba(8,10,12,0.82)");
    shade.addColorStop(1, "rgba(8,10,12,0.58)");
    ctx.fillStyle = shade;
    roundRect(ctx, axisX, plateY, plateW, plateH, 16);
    ctx.fill();
    ctx.restore();

    const dx = axisX + pad;
    const nameY = plateY + pad;
    ctx.fillStyle = "#fff";
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    ctx.font = `700 ${nameSize}px system-ui,sans-serif`;
    ctx.fillText(chord || "—", dx, nameY);

    if (!_fingeringCanvas) _fingeringCanvas = document.createElement("canvas");
    const off = _fingeringCanvas;
    const scale = 2;
    const cssW = Math.max(140, Math.round(diagW));
    const cssH = Math.max(120, Math.round(used));
    off.width = Math.round(cssW * scale);
    off.height = Math.round(cssH * scale);
    const octx = off.getContext("2d");
    octx.setTransform(scale, 0, 0, scale, 0, 0);
    octx.clearRect(0, 0, cssW, cssH);
    paintChordDiagram(octx, fing, cssW, cssH, {
      capoFallback: capo,
      glowStrings: glowOpts.strings || null,
      glowTime: glowOpts.glowTime,
      glowAmpByNum: glowOpts.ampBy || null,
      ink: "#f4f7f4",
      mute: "#f4f7f4",
      accent: "#f4f7f4",
      balancedMarks: true,
      waveScale: 0.55,
      rows,
      cellH,
      labelGutter: gutter,
      stringPitch: 0.88,
    });
    ctx.drawImage(off, dx, nameY + nameH, cssW, cssH);
  } else if (showDiag) {
    // Имя сверху, схема слева под ним
    const nameSize = Math.round(Math.min(h * (roomy ? 0.1 : 0.16), w * 0.07, roomy ? 40 : 36));
    const nameH = nameSize + 8;
    const diagH = Math.min(h - nameH - 8, w * (roomy ? 0.52 : 0.42));
    const diagW = Math.min(w * (roomy ? 0.44 : 0.38), diagH * 0.9);
    const dx = x + 6;
    const nameY = y + 4;
    const dy = nameY + nameH;

    ctx.fillStyle = "#fff";
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    ctx.font = `700 ${Math.max(20, nameSize)}px system-ui,sans-serif`;
    ctx.fillText(chord || "—", dx, nameY);

    if (!_fingeringCanvas) _fingeringCanvas = document.createElement("canvas");
    const off = _fingeringCanvas;
    const scale = 2;
    const cssW = Math.max(140, Math.round(diagW));
    const cssH = Math.max(160, Math.round(diagH));
    off.width = Math.round(cssW * scale);
    off.height = Math.round(cssH * scale);
    const octx = off.getContext("2d");
    octx.setTransform(scale, 0, 0, scale, 0, 0);
    octx.clearRect(0, 0, cssW, cssH);
    paintChordDiagram(octx, glowOpts.fingering, cssW, cssH, {
      capoFallback: glowOpts.capo | 0,
      glowStrings: glowOpts.strings || null,
      glowTime: glowOpts.glowTime,
      glowAmpByNum: glowOpts.ampBy || null,
      ink: "#f4f7f4",
      mute: "#f4f7f4",
      accent: "#f4f7f4",
      balancedMarks: true,
      waveScale: 0.55,
      rows: metrics?.rows || videoFretRows(glowOpts.fingering, glowOpts.capo | 0),
    });
    ctx.drawImage(off, dx, dy, cssW, cssH);
  } else {
    ctx.fillStyle = "#fff";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = `700 ${Math.round(Math.min(h * 0.42, w * 0.18))}px system-ui,sans-serif`;
    ctx.fillText(chord || "—", x + w / 2, y + h * 0.48);
  }
}

function hexAlpha(hex, a) {
  const h = String(hex || "#ffffff").replace("#", "");
  if (h.length !== 6) return `rgba(80,80,80,${a})`;
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  return `rgba(${r},${g},${b},${a})`;
}

/**
 * Draw one compact rhythm bar strip (count + arrows).
 */
function drawOneBar(ctx, {
  left, top, gridW, barH, bar, pattern, barPatterns, beats, subdiv,
  events, romans, showRomans, fxByStep, absStep, localT, interval, isCurrent,
  paintAll = true, swatch = false, fillRow = false,
}) {
  const spb = stepsPerBar(pattern);
  const gutter = swatch ? 20 : Math.round(Math.min(72, gridW * 0.13));
  const countH = fillRow ? Math.round(barH * 0.36) : Math.round(barH * 0.34);
  const strumH = fillRow ? barH - countH : Math.max(28, Math.round(barH * 0.58));
  const barStart = bar * spb;
  const pat = patternForBar(bar, pattern, barPatterns);
  const activeStep = absStep % spb;
  const activeBar = Math.floor(absStep / Math.max(1, spb));

  const countTop = top;
  const strumTop = top + countH;
  // Полупрозрачная «стеклянная» сетка — фон ролика просвечивает (H.264 без alpha)
  const plateA = isCurrent ? 0.42 : 0.28;
  ctx.globalAlpha = plateA;
  ctx.fillStyle = "rgba(247, 249, 247, 0.92)";
  roundRect(ctx, left, countTop, gridW, countH + strumH, 10);
  ctx.fill();
  ctx.globalAlpha = plateA * 0.85;
  ctx.fillStyle = "rgba(230, 235, 230, 0.9)";
  roundRect(ctx, left, countTop, gutter - 4, countH + strumH, 8);
  ctx.fill();
  ctx.globalAlpha = isCurrent ? 1 : 0.88;

  // Label: chord covering playhead (current) or bar start (next)
  const labelAt = isCurrent
    ? eventAtOrBefore(events, absStep)
    : eventAtOrBefore(events, barStart);
  const ev = events.find((e) => e.at === labelAt);
  const empty = !ev?.chord || ev.chord === "—";
  const colorThis = !empty && !!paintAll;
  const col = colorThis ? colorForRoman((romans && romans[ev.chord]) || "") : null;
  if (colorThis) {
    ctx.globalAlpha = isCurrent ? 0.92 : 0.75;
    ctx.fillStyle = col;
    const chipX = swatch ? left + 4 : left + 3;
    const chipW = swatch ? gutter - 8 : gutter - 12;
    roundRect(ctx, chipX, countTop + 4, chipW, countH + strumH - 8, swatch ? 5 : 7);
    ctx.fill();
    ctx.globalAlpha = isCurrent ? 1 : 0.88;
  }
  if (!swatch) {
    ctx.fillStyle = colorThis ? "#fff" : (empty ? "rgba(80,90,84,0.7)" : "#1c2420");
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const label = empty ? "—" : ev.chord;
    const fs = Math.max(13, Math.min(24, (gutter - 14) / Math.max(2, label.length) * 1.55));
    ctx.font = `700 ${fs}px system-ui,sans-serif`;
    ctx.fillText(label, left + (gutter - 4) / 2, countTop + (countH + strumH) / 2);
    if (!empty && showRomans && romans?.[ev.chord]) {
      ctx.font = `700 ${Math.max(10, fs * 0.5)}px system-ui,sans-serif`;
      ctx.fillText(romans[ev.chord], left + (gutter - 4) / 2, countTop + 12);
    }
  }

  const gridLeft = left + gutter;
  const gridRight = left + gridW;
  const stripH = countH + strumH;
  const colW = (gridRight - gridLeft) / spb;
  const capR = 10;
  ctx.save();
  roundRightRect(ctx, gridLeft, countTop, gridRight - gridLeft, stripH, capR);
  ctx.clip();

  for (let i = 0; i < spb; i++) {
    const x = gridLeft + i * colW;
    const w = i === spb - 1 ? gridRight - x : colW;
    ctx.globalAlpha = isCurrent ? 0.38 : 0.26;
    ctx.fillStyle = "rgba(255,255,255,0.95)";
    ctx.fillRect(x, countTop, w, countH);
    if (i % Math.max(1, subdiv) === 0) {
      ctx.globalAlpha = isCurrent ? 1 : 0.85;
      ctx.fillStyle = "#f2f5f2";
      ctx.font = `700 ${Math.max(12, countH * 0.42)}px system-ui,sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(String(Math.floor(i / Math.max(1, subdiv)) + 1), x + colW / 2, countTop + countH / 2);
    }

    const abs = barStart + i;
    const tint = (() => {
      const a = eventAtOrBefore(events, abs);
      if (!paintAll) return null;
      const e = events.find((z) => z.at === a);
      return e?.chord && e.chord !== "—" ? colorForRoman((romans && romans[e.chord]) || "") : null;
    })();
    const active = isCurrent && bar === activeBar && i === activeStep;
    ctx.globalAlpha = isCurrent ? (active ? 0.55 : 0.32) : 0.22;
    if (active) ctx.fillStyle = "rgba(255, 210, 220, 0.9)";
    else if (tint) ctx.fillStyle = hexAlpha(tint, 0.35);
    else ctx.fillStyle = "rgba(247, 249, 247, 0.75)";
    ctx.fillRect(x, strumTop, w, strumH);
    ctx.globalAlpha = isCurrent ? 1 : 0.8;
    drawArrow(ctx, x + 3, strumTop + 3, colW - 6, strumH - 6, pat[i] || "-", tint || undefined);

    // FX поверх полупрозрачных ячеек — на полной непрозрачности
    if (isCurrent) {
      const fx = fxCovering(fxByStep, abs);
      if (fx) {
        const inPlay = absStep >= fx.at && absStep < fx.end && abs === absStep;
        const sinceStart = (absStep - fx.at) * interval + localT;
        const dur = fxAnimDur(fx.fxId);
        // Прошедшая доля дорисовывает хвост один раз. Новый удар с нуля не начинается.
        const tail = abs < absStep && sinceStart >= 0 && sinceStart < dur;
        if (inPlay || tail) {
          const tAnim = inPlay ? localT : sinceStart;
          ctx.globalAlpha = 1;
          drawFxAnimated({
            ctx,
            x: x + 1,
            y: strumTop + 1,
            w: w - 2,
            h: strumH - 2,
            fxId: fx.fxId,
            t: tAnim,
            loop: false,
            chordColor: tint,
          });
        }
      }
    }
  }
  ctx.globalAlpha = isCurrent ? 0.75 : 0.5;
  const div = Math.max(1, subdiv);
  for (let i = 1; i < spb; i++) {
    ctx.strokeStyle = i % div === 0
      ? "rgba(200, 210, 205, 0.85)"
      : "rgba(180, 190, 185, 0.55)";
    ctx.lineWidth = 1.25;
    const x = gridLeft + i * colW;
    ctx.beginPath();
    ctx.moveTo(x, countTop - 4);
    ctx.lineTo(x, countTop + stripH + 4);
    ctx.stroke();
  }
  ctx.strokeStyle = "rgba(220, 228, 222, 0.8)";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(gridLeft - 4, strumTop);
  ctx.lineTo(gridRight + 4, strumTop);
  ctx.stroke();
  ctx.strokeStyle = "rgba(210, 218, 214, 0.9)";
  roundRightRect(ctx, gridLeft + 0.75, countTop + 0.75, gridRight - gridLeft - 1.5, stripH - 1.5, capR - 0.75);
  ctx.stroke();
  ctx.restore();
  ctx.globalAlpha = 1;
  return countH + strumH;
}

/**
 * Текущий такт. Второй не рисуем: при одном такте он повторял тот же аккорд
 * и занимал середину кадра, где в Shorts стоит человек.
 */
function drawCurrentBar(ctx, area, opts, absStep, localT, interval) {
  const { x: left, y: top0, w: gridW, h: bandH } = area;
  const spb = stepsPerBar(opts.pattern);
  const barCount = Math.max(1, opts.barCount | 0);
  const activeBar = Math.floor(absStep / spb) % barCount;
  const barH = Math.min(118, bandH);
  drawOneBar(ctx, {
    left,
    top: top0,
    gridW,
    barH,
    bar: activeBar,
    isCurrent: true,
    pattern: opts.pattern,
    barPatterns: opts.barPatterns,
    beats: opts.beats,
    subdiv: opts.subdiv,
    events: opts.events || [],
    romans: opts.romans,
    showRomans: opts.showRomans,
    paintAll: opts.showAllChordFills === true,
    fxByStep: opts.fxByStep,
    absStep,
    localT,
    interval,
  });
}

function nextChordName(events, absStep) {
  const at = eventAtOrBefore(events, absStep);
  for (const e of events || []) {
    if (e.at <= at) continue;
    if (e.chord && e.chord !== "—") return e.chord;
  }
  return null;
}

function wideDiagramUsed(diagW, cellH, fing, capo, gutter, rows) {
  return diagramLayout(diagW, 800, fing, {
    rows,
    cellH,
    balancedMarks: true,
    capoFallback: capo,
    labelGutter: gutter,
    stringPitch: 0.88,
  }).usedH;
}

/** Высота грифа одна на ролик: по самой длинной форме. */
function wideFretBox(metrics, capo, diagW, cellH) {
  const gutter = metrics?.gutter || 11;
  const rows = metrics?.rows || 4;
  const samples = metrics?.list?.length ? metrics.list : [{ base: 1, frets: [-1, 0, 2, 2, 1, 0] }];
  let used = 0;
  for (const f of samples) {
    used = Math.max(used, wideDiagramUsed(diagW, cellH, f, capo, gutter, rows));
  }
  return { gutter, used, rows };
}

function paintWideDiagram(fing, cssW, cssH, opts) {
  if (!_fingeringCanvas) _fingeringCanvas = document.createElement("canvas");
  const off = _fingeringCanvas;
  const scale = 2;
  off.width = Math.round(cssW * scale);
  off.height = Math.round(cssH * scale);
  const octx = off.getContext("2d");
  octx.setTransform(scale, 0, 0, scale, 0, 0);
  octx.clearRect(0, 0, cssW, cssH);
  paintChordDiagram(octx, fing, cssW, cssH, opts);
  return off;
}

/**
 * 16:9: две карточки слева от боя, блок приподнят над таймлайном плеера.
 * 9:16 сюда не заходит.
 */
function drawWideStage(ctx, frame) {
  const { w, h, rightLimit, layers, song, metrics, glowOpts, absStep, localT, interval } = frame;
  const events = song.events || [];
  const axisX = Math.round(64 * w / 1920);
  const lift = Math.round(58 * h / 1080);
  const barGap = 18;
  const showCards = !!(glowOpts && glowOpts.showFingering !== false && (layers === "both" || layers === "scene" || layers === "grid"));
  const showBar = layers !== "scene";

  if (!showCards) {
    const barH = Math.min(118, Math.round(h * 0.22));
    const top = h - lift - barH;
    drawWideStatus(ctx, song.meta || {}, axisX, axisX + 16, top);
    if (showBar) {
      drawCurrentBar(ctx, { x: axisX, y: top, w: Math.max(80, rightLimit - axisX), h: barH }, song, absStep, localT, interval);
    }
    return;
  }

  const capo = glowOpts.capo | 0;
  const chord = chordAtStep(events, absStep);
  const next = nextChordName(events, absStep);
  const names = [];
  if (chord) names.push(chord);
  if (next) names.push(next);
  for (const ev of events) {
    if (ev.chord && ev.chord !== "—") names.push(ev.chord);
  }
  const nameCap = 220;
  let nameSize = 34;
  const nameWidth = (size) => {
    ctx.font = `700 ${size}px system-ui,sans-serif`;
    let widest = 48;
    for (const name of names) widest = Math.max(widest, ctx.measureText(name).width);
    if (capo > 0) {
      ctx.font = `700 ${Math.max(14, size - 12)}px system-ui,sans-serif`;
      widest = Math.max(widest, ctx.measureText(`Capo ${capo}`).width);
    }
    return widest;
  };
  while (nameSize > 16 && nameWidth(nameSize) > nameCap) nameSize -= 1;
  const nameField = 20;
  const nameCol = Math.ceil(Math.min(nameCap, nameWidth(nameSize))) + nameField;

  const pad = 12;
  const cardGap = 8;
  let diagW = 168;
  let cellH = 24;
  let box = wideFretBox(metrics, capo, diagW, cellH);
  const headerClear = Math.round(h * 0.06) + HEADER_H_16 + 24;
  const maxDock = Math.max(160, h - lift - headerClear);
  let plateH = Math.ceil(box.used + pad * 2);
  let dockH = plateH * 2 + cardGap;
  if (dockH > maxDock && box.used > 0) {
    const budget = (maxDock - cardGap) / 2 - pad * 2;
    cellH = Math.max(14, Math.floor(cellH * budget / box.used));
    box = wideFretBox(metrics, capo, diagW, cellH);
    plateH = Math.ceil(box.used + pad * 2);
    dockH = plateH * 2 + cardGap;
  }

  const plateW = pad + diagW + 12 + nameCol + pad;
  const dockBottom = h - lift;
  const dockTop = dockBottom - dockH;

  const drawCard = (g, name, top, live) => {
    g.save();
    const shade = g.createLinearGradient(axisX, top, axisX, top + plateH);
    shade.addColorStop(0, "rgba(8,10,12,0.82)");
    shade.addColorStop(1, "rgba(8,10,12,0.58)");
    g.fillStyle = shade;
    roundRect(g, axisX, top, plateW, plateH, 16);
    g.fill();
    g.restore();
    if (!name) return;
    const fing = song.fingerings?.[name] || null;
    if (fing) {
      const rows = box.rows || metrics?.rows || videoFretRows(fing, capo);
      const used = wideDiagramUsed(diagW, cellH, fing, capo, box.gutter, rows);
      const cssH = Math.max(80, Math.round(used));
      const bmp = paintWideDiagram(fing, diagW, cssH, {
        capoFallback: capo,
        glowStrings: live ? (glowOpts.strings || null) : null,
        glowTime: live ? glowOpts.glowTime : 0,
        glowAmpByNum: live ? (glowOpts.ampBy || null) : null,
        ink: "#f4f7f4",
        mute: "#f4f7f4",
        accent: "#f4f7f4",
        balancedMarks: true,
        waveScale: 0.55,
        rows,
        cellH,
        labelGutter: box.gutter,
        stringPitch: 0.88,
      });
      g.drawImage(bmp, axisX + pad, top + pad, diagW, cssH);
    }
    const textX = axisX + pad + diagW + 12;
    const capoFs = Math.max(14, nameSize - 12);
    const blockH = nameSize + (capo > 0 ? capoFs + 6 : 0);
    let textY = top + (plateH - blockH) / 2;
    g.fillStyle = "#fff";
    g.textAlign = "left";
    g.textBaseline = "top";
    g.font = `700 ${nameSize}px system-ui,sans-serif`;
    g.fillText(name, textX, textY);
    if (capo > 0) {
      textY += nameSize + 6;
      g.fillStyle = "#f4f7f4";
      g.font = `700 ${capoFs}px system-ui,sans-serif`;
      g.fillText(`Capo ${capo}`, textX, textY);
    }
  };

  const spb = stepsPerBar(song.pattern);
  const barCount = Math.max(1, song.barCount | 0);
  const activeBar = Math.floor(absStep / spb) % barCount;
  const nextBar = (activeBar + 1) % barCount;
  const barX = axisX + plateW + barGap;
  const barW = Math.max(80, rightLimit - barX);

  const paintBar = (target, barIndex, top, live) => {
    drawOneBar(target, {
      left: barX,
      top,
      gridW: barW,
      barH: plateH,
      bar: barIndex,
      isCurrent: live,
      pattern: song.pattern,
      barPatterns: song.barPatterns,
      beats: song.beats,
      subdiv: song.subdiv,
      events,
      romans: song.romans,
      showRomans: song.showRomans,
      paintAll: song.showAllChordFills === true,
      fxByStep: song.fxByStep,
      absStep,
      localT,
      interval,
      swatch: true,
      fillRow: true,
    });
  };

  const stringLeft = diagramLayout(diagW, 800, { base: 1, frets: [-1, 0, 2, 2, 1, 0] }, {
    rows: box.rows || metrics?.rows || 4,
    cellH,
    balancedMarks: true,
    capoFallback: capo,
    labelGutter: box.gutter,
    stringPitch: 0.88,
  }).left;
  drawWideStatus(ctx, song.meta || {}, axisX, axisX + pad + stringLeft, dockTop);
  drawCard(ctx, chord, dockTop, true);
  if (showBar) paintBar(ctx, activeBar, dockTop, true);

  const rowTop = dockTop + plateH + cardGap;
  const rowW = showBar ? rightLimit - axisX : plateW;
  if (!_wideRow) _wideRow = document.createElement("canvas");
  _wideRow.width = Math.max(1, Math.ceil(rowW));
  _wideRow.height = Math.max(1, Math.ceil(plateH));
  const rowCtx = _wideRow.getContext("2d");
  rowCtx.setTransform(1, 0, 0, 1, 0, 0);
  rowCtx.clearRect(0, 0, rowW, plateH);
  rowCtx.save();
  rowCtx.translate(-axisX, -rowTop);
  drawCard(rowCtx, next, rowTop, false);
  if (showBar) paintBar(rowCtx, nextBar, rowTop, false);
  rowCtx.restore();
  rowCtx.globalCompositeOperation = "destination-in";
  const fade = rowCtx.createLinearGradient(0, 0, 0, plateH);
  fade.addColorStop(0, "rgba(0,0,0,0.78)");
  fade.addColorStop(1, "rgba(0,0,0,0.55)");
  rowCtx.fillStyle = fade;
  rowCtx.fillRect(0, 0, rowW, plateH);
  ctx.drawImage(_wideRow, axisX, rowTop, rowW, plateH);
}

/**
 * Render one frame at timeSec into canvas; returns canvas.
 */
export function renderVideoFrame(canvas, timeSec, song) {
  const prefs = normalizeVideoPrefs(song.videoPrefs);
  const { w, h } = aspectSize(prefs.aspect);
  if (!canvas) canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  _frameOverlay = !!(song && song.overlay);
  const ctx = canvas.getContext("2d");
  if (_frameOverlay) ctx.clearRect(0, 0, w, h);
  else {
    ctx.fillStyle = bgColor(prefs.bgId);
    ctx.fillRect(0, 0, w, h);
  }

  const is916 = prefs.aspect !== "16:9";
  const safe = is916 ? SAFE_9 : SAFE_16;
  const padL = Math.round(w * safe.left);
  const padR = Math.round(w * safe.right);
  const axisX = is916 ? Math.round(64 * w / 1080) : padL;
  const rightLimit = is916 ? Math.round(w * 0.85) : w - padR;
  const contentW = (is916 ? rightLimit : w - padR) - (is916 ? axisX : padL);
  const metrics = songFretMetrics(song);
  const safeTop = Math.round(h * safe.top);
  const safeBottom = Math.round(h * safe.bottom);

  const headerH = is916 ? HEADER_H_9 : HEADER_H_16;
  const headerY = safeTop;
  const contentTop = headerY + headerH + 8;
  if (is916) {
    const pad = 16;
    const gutter = metrics?.gutter || 11;
    const maxInner = Math.max(120, rightLimit - axisX - pad * 2);
    const diagW = Math.max(140, Math.min(maxInner, Math.round(contentW * 0.44)));
    const cellH = Math.max(26, Math.round(diagW * 0.16));
    const stringLeft = diagramLayout(diagW, 800, { base: 1, frets: [-1, 0, 2, 2, 1, 0] }, {
      rows: metrics?.rows || 4,
      cellH,
      balancedMarks: true,
      labelGutter: gutter,
      stringPitch: 0.88,
    }).left;
    drawWideStatus(ctx, song.meta || {}, axisX, axisX + pad + stringLeft, contentTop);
  }
  const contentBottom = h - safeBottom;
  const bodyH = Math.max(120, contentBottom - contentTop);

  const times = songTimes(song);
  const loc = locateStep(times, timeSec);
  const totalSteps = Math.max(1, times.stepAt.length);
  const absStep = Math.min(totalSteps - 1, loc.absStep);
  const localT = loc.localT;
  const interval = loc.interval;
  const tPulse = 1 - Math.min(1, localT / Math.max(0.001, interval));

  const layers = prefs.layers;
  const songFx = {
    ...song,
    fxByStep: normalizeFxList(song.fxByStep),
  };

  const glow = resolveStrokeGlow(songFx, absStep, localT, interval, times.stepLen);
  const glowOpts = prefs.showFingering !== false
    ? {
      showFingering: true,
      fingering: glow.fingering,
      strings: glow.strings,
      ampBy: glow.ampBy,
      capo: song.capo | 0,
      glowTime: timeSec,
    }
    : null;

  if (!is916) {
    drawWideStage(ctx, {
      w, h, rightLimit, layers, song: songFx, metrics, glowOpts,
      absStep, localT, interval,
    });
    return canvas;
  }

  if (layers === "scene") {
    const sceneH = Math.min(bodyH * (is916 ? 0.36 : 0.42), is916 ? h * 0.3 : h * 0.4);
    drawSceneLayer(ctx, {
      x: padL, y: contentTop, w: contentW, h: sceneH, axisX: is916 ? axisX : 0, rightLimit,
    }, absStep, song.events || [], tPulse, glowOpts, song.romans, is916, metrics);
  } else if (layers === "grid") {
    const barH = Math.min(118, is916 ? h * 0.14 : h * 0.28);
    const bandTop = is916 ? contentBottom - barH - 8 : contentTop + (bodyH - barH) * 0.5;
    drawCurrentBar(ctx, {
      x: is916 ? axisX : padL, y: bandTop, w: contentW, h: barH,
    }, songFx, absStep, localT, interval);
  } else {
    // 9:16: схема у верхнего края, один такт у нижнего, середина пустая.
    const wantFing = prefs.showFingering !== false;
    const sceneH = Math.min(
      Math.round(bodyH * (wantFing ? (is916 ? 0.34 : 0.3) : 0.16)),
      Math.round(h * (wantFing ? (is916 ? 0.28 : 0.18) : 0.1)),
    );
    drawSceneLayer(ctx, {
      x: padL, y: contentTop, w: contentW, h: sceneH, axisX: is916 ? axisX : 0, rightLimit,
    }, absStep, song.events || [], tPulse, glowOpts, song.romans, is916, metrics);

    const barH = Math.min(118, is916 ? h * 0.13 : h * 0.22);
    const bandTop = contentBottom - barH - 4;
    drawCurrentBar(ctx, {
      x: is916 ? axisX : padL, y: bandTop, w: contentW, h: barH,
    }, songFx, absStep, localT, interval);
  }

  return canvas;
}

/**
 * Пара для монтажа: цвет уже смешан с чёрным, маска — яркость равна альфе кадра.
 * Оба кадра из одного прохода, чтобы номера совпали.
 */
export function renderOverlayPair(src, timeSec, song) {
  const frame = renderVideoFrame(src, timeSec, { ...song, overlay: true });
  const w = frame.width;
  const h = frame.height;
  if (!_pairColor) _pairColor = document.createElement("canvas");
  if (!_pairMask) _pairMask = document.createElement("canvas");
  _pairColor.width = w;
  _pairColor.height = h;
  _pairMask.width = w;
  _pairMask.height = h;
  const cctx = _pairColor.getContext("2d");
  cctx.setTransform(1, 0, 0, 1, 0, 0);
  cctx.fillStyle = "#000000";
  cctx.fillRect(0, 0, w, h);
  cctx.drawImage(frame, 0, 0);
  const img = frame.getContext("2d").getImageData(0, 0, w, h);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const a = d[i + 3];
    d[i] = a;
    d[i + 1] = a;
    d[i + 2] = a;
    d[i + 3] = 255;
  }
  _pairMask.getContext("2d").putImageData(img, 0, 0);
  return {
    colorUrl: _pairColor.toDataURL("image/png"),
    maskUrl: _pairMask.toDataURL("image/png"),
  };
}

/** Generate mono s16le PCM 44100Hz click track for duration. */
export function buildClicksPcm(opts) {
  const rate = 44100;
  const times = songTimes(opts);
  const dur = times.duration;
  const n = Math.max(1, Math.floor(dur * rate));
  const f32 = new Float32Array(n);
  const spb = stepsPerBar(opts.pattern);
  const subdiv = Math.max(1, opts.subdiv | 0);
  const clickLen = Math.floor(rate * 0.012);

  const totalSteps = times.stepAt.length;
  for (let step = 0; step < totalSteps; step++) {
    const isBeat = step % subdiv === 0;
    const isOne = step % spb === 0;
    if (!isBeat) continue;
    const t0 = Math.round(times.stepAt[step] * rate);
    const freq = isOne ? 1600 : 1100;
    const amp = isOne ? 0.38 : 0.24;
    for (let i = 0; i < clickLen; i++) {
      const ix = t0 + i;
      if (ix < 0 || ix >= n) break;
      // Экспоненциальный спад — без щелчка на обрыве линейной огибающей
      const env = Math.exp(-i / (clickLen * 0.28));
      f32[ix] += Math.sin(2 * Math.PI * freq * (i / rate)) * amp * env;
    }
  }
  const buf = new Int16Array(n);
  for (let i = 0; i < n; i++) {
    // мягкий limiter вместо hard clip
    let v = f32[i];
    if (v > 0.95) v = 0.95 + (v - 0.95) * 0.15;
    else if (v < -0.95) v = -0.95 + (v + 0.95) * 0.15;
    v = Math.max(-1, Math.min(1, v));
    buf[i] = (v * 32767) | 0;
  }
  return buf;
}

export function pcmToBase64(int16) {
  const bytes = new Uint8Array(int16.buffer, int16.byteOffset, int16.byteLength);
  let bin = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

export { FPS, cellIntervalSec };
