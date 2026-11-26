/**
 * Tempo map. Bar 0 is the main BPM.
 * Each segment from one point to the next is its own shape:
 * step holds, line is a straight ramp. A saved "curve" becomes a step.
 * A point's `shape` is the segment that STARTS at that point.
 * The segment that starts at bar 0 is `tempoShape` on the song, not on a point.
 */

export function clampBpm(bpm) {
  const n = Math.round(Number(bpm) * 100) / 100;
  if (!Number.isFinite(n)) return 100;
  return Math.max(20, Math.min(300, n));
}

export function normalizeTempoShape(shape) {
  if (shape === "line" || shape === "step") return shape;
  return "step";
}

/** User points only: bar ≥ 1 and inside the song. One point per bar. */
export function normalizeTempoPoints(raw, barCount, fallbackShape = "line") {
  const maxBar = Math.max(1, Number(barCount) || 1) - 1;
  const fill = normalizeTempoShape(fallbackShape);
  const map = new Map();
  if (!Array.isArray(raw)) return [];
  for (const p of raw) {
    const bar = Math.round(Number(p?.bar));
    const bpm = Number(p?.bpm);
    if (!Number.isFinite(bar) || !Number.isFinite(bpm)) continue;
    if (bar < 1 || bar > maxBar) continue;
    map.set(bar, { bpm: clampBpm(bpm), shape: normalizeTempoShape(p?.shape || fill) });
  }
  return [...map.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([bar, v]) => ({ bar, bpm: v.bpm, shape: v.shape }));
}

/** Old saves stored one shape for the whole map and no per-point shape. */
export function prepareTempo(points, shape, barCount) {
  const head = normalizeTempoShape(shape);
  return {
    shape: head,
    points: normalizeTempoPoints(points, barCount, head),
  };
}

function keysOf(bpm, bars, points, headShape) {
  const n = Math.max(1, bars | 0);
  const head = normalizeTempoShape(headShape);
  const pts = normalizeTempoPoints(points, n, head);
  const keys = [{ bar: 0, bpm: clampBpm(bpm), shape: head }, ...pts];
  const end = n - 1;
  if (keys[keys.length - 1].bar < end) {
    const last = keys[keys.length - 1];
    keys.push({ bar: end, bpm: last.bpm, shape: "step", tail: true });
  }
  return { n, pts, keys };
}

function sampleKeys(keys, x) {
  if (!keys.length) return 100;
  if (keys.length === 1) return keys[0].bpm;
  const lo = keys[0].bar;
  const hi = keys[keys.length - 1].bar;
  const xx = Math.max(lo, Math.min(hi, Number(x) || 0));
  let i = 0;
  while (i < keys.length - 2 && xx >= keys[i + 1].bar) i++;
  const a = keys[i];
  const b = keys[i + 1];
  if (xx <= a.bar) return a.bpm;
  if (xx >= b.bar) return b.bpm;
  const span = b.bar - a.bar;
  const t = span > 0 ? (xx - a.bar) / span : 0;
  if (a.shape === "step") return a.bpm;
  return a.bpm + (b.bpm - a.bpm) * t;
}

function holdAt(keys, x) {
  let bpm = keys[0].bpm;
  for (const k of keys) {
    if (k.bar <= x + 1e-9) bpm = k.bpm;
    else break;
  }
  return bpm;
}

export function createTempoMap(bpm, bars, points, shape) {
  const { n, pts, keys } = keysOf(bpm, bars, points, shape);
  const segments = [];
  for (let i = 0; i < keys.length - 1; i++) {
    segments.push({
      start: keys[i].bar,
      end: keys[i + 1].bar,
      shape: normalizeTempoShape(keys[i].shape),
      a: keys[i],
      b: keys[i + 1],
    });
  }
  const at = (_ignored, x) => clampBpm(sampleKeys(keys, Math.max(0, Math.min(n - 1, Number(x) || 0))));
  const hold = (x) => clampBpm(holdAt(keys, Math.max(0, Math.min(n - 1, Number(x) || 0))));
  return {
    bars: n,
    points: pts,
    keys,
    segments,
    at,
    hold,
    byBar() {
      const out = new Array(n);
      for (let b = 0; b < n; b++) out[b] = at(null, b);
      return out;
    },
  };
}

export function buildTempoByBar(bpm, bars, points, shape) {
  return createTempoMap(bpm, bars, points, shape).byBar();
}

/** Next marked tempo: its BPM and how many bars until it. */
export function nextTempoChange(points, barIndex, barCount, startBpm) {
  const n = Math.max(1, barCount | 0);
  const b = ((barIndex % n) + n) % n;
  const pts = normalizeTempoPoints(points, n);
  const start = clampBpm(startBpm);
  for (const p of pts) {
    if (p.bar > b) return { bpm: p.bpm, bars: p.bar - b, bar: p.bar };
  }
  if (!pts.length) return null;
  const endBpm = pts[pts.length - 1].bpm;
  if (Math.abs(endBpm - start) > 0.001) {
    const bars = n - b;
    return bars > 0 ? { bpm: start, bars, bar: 0 } : null;
  }
  if (b === 0) return { bpm: pts[0].bpm, bars: pts[0].bar, bar: pts[0].bar };
  return { bpm: pts[0].bpm, bars: (n - b) + pts[0].bar, bar: pts[0].bar };
}

export function barsUntilNextPoint(points, barIndex, barCount, startBpm) {
  const next = nextTempoChange(points, barIndex, barCount, startBpm);
  return next ? next.bars : 0;
}

export function cellIntervalSec(bpm, subdiv) {
  return 60 / (clampBpm(bpm) * Math.max(1, subdiv | 0));
}

/** Cumulative time of every cell. A step segment holds; a line moves inside the bar. */
export function buildStepTimes({ bpm, bars, subdiv, points, shape, stepsPerBar }) {
  const nBars = Math.max(1, bars | 0);
  const spb = Math.max(1, stepsPerBar | 0);
  const map = createTempoMap(bpm, nBars, points, shape);
  const segAt = (bar) => {
    for (const s of map.segments) {
      if (bar >= s.start && bar < s.end) return s;
    }
    return map.segments[map.segments.length - 1] || null;
  };
  const glide = map.segments.some((s) => s.shape !== "step");
  const total = Math.max(1, nBars * spb);
  const stepAt = new Float64Array(total);
  const stepLen = new Float64Array(total);
  const stepBpm = new Float64Array(total);
  let acc = 0;
  for (let step = 0; step < total; step++) {
    const bar = Math.floor(step / spb) % nBars;
    const sub = step % spb;
    const moving = segAt(bar)?.shape !== "step";
    const x = Math.min(nBars - 1, bar + (moving && spb > 1 ? sub / spb : 0));
    const at = map.at(null, x);
    stepAt[step] = acc;
    stepBpm[step] = at;
    const len = cellIntervalSec(at, subdiv);
    stepLen[step] = len;
    acc += len;
  }
  const schedule = new Array(nBars);
  for (let b = 0; b < nBars; b++) schedule[b] = map.at(null, b);
  return { stepAt, stepLen, stepBpm, duration: acc, schedule, spb, bars: nBars, glide };
}

export function locateStep(times, timeSec) {
  const at = times?.stepAt;
  const n = at?.length || 0;
  if (!n) return { absStep: 0, localT: 0, interval: 0.5 };
  const t = Math.max(0, Number(timeSec) || 0);
  let lo = 0;
  let hi = n - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (at[mid] <= t + 1e-9) lo = mid;
    else hi = mid - 1;
  }
  return {
    absStep: lo,
    localT: Math.max(0, t - at[lo]),
    interval: times.stepLen[lo] || 0.5,
  };
}
