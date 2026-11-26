/**
 * Drum accents drawn directly on the strum grid.
 *
 * Unlike FX (which are ranges), a drum hit is a point event: one cell, one
 * instrument. Tap a cell to place/remove, long-press (or the brush row) to pick
 * which instrument lands there.
 *
 * Storage: songs keep `drumsByStep` as [{ at, inst }] where `at` is the absolute
 * step like chord/fx events. `at` is normalised against the loop length.
 */

export const DRUM_KIT = [
  { id: "kick", label: "Бочка", labelEn: "Kick", short: "K", color: "#ff9f43" },
  { id: "snare", label: "Малый", labelEn: "Snare", short: "S", color: "#ff5a78" },
  { id: "hat", label: "Хай-хэт", labelEn: "Hi-Hat", short: "H", color: "#50c8ff" },
];

export const DRUM_IDS = DRUM_KIT.map((d) => d.id);

export function drumMeta(id) {
  return DRUM_KIT.find((d) => d.id === id) || null;
}

/**
 * Drum hits stored per cell. A cell can carry a base instrument (kick on the
 * bar start, hi-hat on other beats) plus an optional snare layer for arrows,
 * so `inst` may be "snare" alone or "kick+snare" / "hat+snare".
 */
export function splitInst(inst) {
  return String(inst || "").split("+").filter((x) => DRUM_IDS.includes(x));
}

export function joinInst(list) {
  return DRUM_IDS.filter((id) => list.includes(id)).join("+");
}

export function hasInst(inst, id) {
  return splitInst(inst).includes(id);
}

export function normalizeDrumList(raw, loopSteps = 0) {
  if (!Array.isArray(raw)) return [];
  const seen = new Map();
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const parts = splitInst(item.inst);
    if (!parts.length) continue;
    let at = Math.max(0, Number(item.at) | 0);
    // Короче петля — хвост выбрасывается. Сворачивать его в начало
    // значило бы затереть первые такты ударами из удалённых.
    if (loopSteps > 0 && at >= loopSteps) continue;
    // One entry per cell; a later hit replaces the earlier one.
    seen.set(at, { at, inst: joinInst(parts) });
  }
  return [...seen.values()].sort((a, b) => a.at - b.at);
}

/** Step index -> instrument id, for fast lookup while scheduling. */
export function drumMap(list) {
  const m = new Map();
  for (const d of list || []) m.set(d.at | 0, d.inst);
  return m;
}

export function toggleDrum(list, at, inst, loopSteps) {
  const cur = normalizeDrumList(list, loopSteps);
  const idx = cur.findIndex((d) => d.at === at);
  if (idx < 0) {
    cur.push({ at, inst });
    return normalizeDrumList(cur, loopSteps);
  }
  // Adding a layer (snare over a beat) keeps the base instrument; tapping the
  // same pair again removes the whole cell.
  const parts = splitInst(cur[idx].inst);
  const incoming = splitInst(inst);
  const same = parts.length === incoming.length && incoming.every((x) => parts.includes(x));
  if (same) {
    cur.splice(idx, 1);
  } else {
    cur[idx] = { at, inst: joinInst([...new Set([...parts, ...incoming])]) };
  }
  return normalizeDrumList(cur, loopSteps);
}

export function removeDrumInst(list, at, inst, loopSteps) {
  const cur = normalizeDrumList(list, loopSteps);
  const idx = cur.findIndex((d) => d.at === at);
  if (idx < 0) return cur;
  const rest = splitInst(cur[idx].inst).filter((x) => x !== inst);
  if (rest.length) cur[idx] = { at, inst: joinInst(rest) };
  else cur.splice(idx, 1);
  return normalizeDrumList(cur, loopSteps);
}

export function countDrums(list) {
  let n = 0;
  for (const d of normalizeDrumList(list)) n += splitInst(d.inst).length;
  return n;
}

/* ------------------------------------------------------------------ */
/* Default fill                                                        */
/* ------------------------------------------------------------------ */

/**
 * Default drum pattern for a bar, matching the agreed musical logic:
 *   - first beat of every bar  -> kick
 *   - other beats              -> hi-hat
 *   - any cell carrying a strum arrow (D/U) -> snare on top
 *
 * @param {object} a
 * @param {string} a.pattern  8-char strum pattern for the bar
 * @param {number} a.beats    beats per bar (2..9)
 * @param {number} a.spb      steps per bar
 * @param {number} a.barStart absolute step of the bar's first cell
 * @returns {{at:number, inst:string}[]}
 */
export function defaultDrumsForBar({ pattern, beats, spb, barStart }) {
  const chars = String(pattern || "");
  const n = Math.max(1, (spb | 0) || chars.length);
  const perBeat = n % beats === 0 ? n / beats : Math.max(1, n / Math.max(1, beats));
  const out = [];
  for (let i = 0; i < n; i++) {
    const step = chars[i] || "-";
    const isBeat = Number.isInteger(perBeat) && perBeat > 0 && i % perBeat === 0;
    const layers = [];
    if (i === 0) layers.push("kick");
    else if (isBeat) layers.push("hat");
    // Snare lands on top of the beat sound — it is the strum landmark.
    if (step === "D" || step === "U" || step === "W" || step === "w" || step === "V" || step === "v" || step === "~" || step === "H" || step === "h") layers.push("snare");
    if (layers.length) out.push({ at: barStart + i, inst: joinInst(layers) });
  }
  return out;
}

/** Default fill for every bar of the loop. */
export function buildDefaultDrums({ patternForBar, barCount, beats, spb }) {
  const out = [];
  for (let bar = 0; bar < Math.max(1, barCount); bar++) {
    const pattern = patternForBar(bar);
    out.push(
      ...defaultDrumsForBar({
        pattern,
        beats,
        spb,
        barStart: bar * spb,
      }),
    );
  }
  return normalizeDrumList(out, Math.max(1, barCount * spb));
}

/* ------------------------------------------------------------------ */
/* Drawing                                                             */
/* ------------------------------------------------------------------ */

/**
 * Paint drum markers onto the strum grid.
 *
 * The grid draws beats in the top "count" strip and strum cells in the row
 * below. Drum hits live on strum cells, so a marker is drawn as a small badge
 * at the cell's top-left corner — it never covers the arrow glyph.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {object} a
 * @param {{spb:number, cellW:number, origin:number}} a.layout
 * @param {number} a.rows      visible bars
 * @param {number} a.blockH    height of one bar block
 * @param {number} a.countH    height of the count strip
 * @param {number} a.strumH    height of the strum row
 * @param {number} a.windowStart  first visible bar index
 * @param {Map<number,string>} a.map  absolute step -> instrument
 * @param {number} a.selected  highlighted cell (absolute), -1 for none
 */
export function paintDrums(ctx, {
  layout, rows, blockH, countH, strumH, windowStart, map, selected = -1,
}) {
  if (!map || !map.size) return;
  const { spb, cellW, origin } = layout;
  const r = Math.max(4, Math.min(7, cellW * 0.22));

  for (let v = 0; v < rows; v++) {
    const bar = windowStart + v;
    const barStart = bar * spb;
    const top = v * blockH + countH;
    for (let i = 0; i < spb; i++) {
      const abs = barStart + i;
      const inst = map.get(abs);
      if (!inst) continue;
      const parts = splitInst(inst);
      if (!parts.length) continue;
      const r = Math.max(3.5, Math.min(7, cellW * 0.2));
      const cy = top + r + 1;
      parts.forEach((id, k) => {
        const meta = drumMeta(id);
        if (!meta) return;
        const cx = origin + i * cellW + r + 1 + k * (r * 1.7);
        ctx.save();
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.fillStyle = meta.color;
        ctx.fill();
        if (abs === selected) {
          ctx.strokeStyle = "#ffffff";
          ctx.lineWidth = 1.5;
          ctx.stroke();
        }
        ctx.fillStyle = "#101014";
        ctx.font = `bold ${Math.round(r * 1.1)}px system-ui, sans-serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(meta.short, cx, cy + 0.5);
        ctx.restore();
      });
    }
  }
  void strumH;
}
