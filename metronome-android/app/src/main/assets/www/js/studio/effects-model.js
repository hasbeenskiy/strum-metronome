/** FX placements as ranges on the rhythm timeline (like chord spans). */

export const FX_PRESETS = [
  { id: "pulse", label: "Pulse Hit", short: "Pulse", color: "#ff5a78", fill: "rgba(255,90,120,0.22)", fillSel: "rgba(255,90,120,0.38)" },
  { id: "ember", label: "Ember Rise", short: "Ember", color: "#ff8c28", fill: "rgba(255,140,40,0.22)", fillSel: "rgba(255,140,40,0.40)" },
  { id: "bloom", label: "Chord Bloom", short: "Bloom", color: "#b48cff", fill: "rgba(180,140,255,0.22)", fillSel: "rgba(180,140,255,0.40)" },
  { id: "strings", label: "Струны", short: "Струны", color: "#50c8ff", fill: "rgba(80,200,255,0.20)", fillSel: "rgba(80,200,255,0.38)" },
];

export function fxStyle(fxId) {
  return FX_PRESETS.find((p) => p.id === fxId) || FX_PRESETS[0];
}

export const FX_IDS = FX_PRESETS.map((p) => p.id);

export const BG_PRESETS = [
  { id: "black", label: "Чёрный", color: "#000000" },
  { id: "charcoal", label: "Уголь", color: "#121212" },
  { id: "navy", label: "Глубокий синий", color: "#0b1220" },
  { id: "stage", label: "Сцена", color: "#1a1020" },
  { id: "slate", label: "Серый", color: "#2a2e32" },
];

function absOf(bar, step, spb) {
  return (bar | 0) * Math.max(1, spb | 0) + (step | 0);
}

/** Normalize to { at, end, fxId, strings? } where end is exclusive (like chords). */
export function normalizeFxList(raw, loopSteps = 0) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const fxId = String(item.fxId || "");
    if (!FX_IDS.includes(fxId)) continue;

    let at;
    let end;
    if (item.at != null) {
      at = Math.max(0, Number(item.at) | 0);
      end = item.end != null ? Math.max(0, Number(item.end) | 0) : at + 1;
    } else {
      // legacy point: { bar, step }
      const bar = Math.max(0, Number(item.bar) | 0);
      const step = Math.max(0, Number(item.step) | 0);
      const spb = Math.max(1, Number(item.spb) | 0) || 8;
      at = absOf(bar, step, spb);
      end = at + 1;
    }
    if (loopSteps > 0) {
      at = Math.min(at, loopSteps);
      end = Math.min(Math.max(end, at + 1), loopSteps);
    } else if (end <= at) {
      end = at + 1;
    }
    const entry = { at, end, fxId };
    if (fxId === "strings") {
      // Струны — только одна доля, без диапазона
      entry.end = Math.min(
        loopSteps > 0 ? loopSteps : end,
        at + 1,
      );
      const strings = normalizeStrings(item.strings);
      entry.strings = strings.length ? strings : [1];
    }
    out.push(entry);
  }
  out.sort((a, b) => a.at - b.at || a.end - b.end);
  return out;
}

export function normalizeStrings(raw) {
  const set = new Set();
  if (!Array.isArray(raw)) return [];
  for (const n of raw) {
    const v = Number(n) | 0;
    if (v >= 1 && v <= 6) set.add(v);
  }
  return [...set].sort((a, b) => a - b);
}

export function fxCovering(list, abs) {
  const arr = list || [];
  return arr.find((f) => abs >= f.at && abs < f.end) || null;
}

export function fxAtStart(list, abs) {
  return (list || []).find((f) => f.at === abs) || null;
}

export function removeFxAt(list, at) {
  return (list || []).filter((f) => f.at !== at);
}

export function upsertFx(list, fx) {
  const next = removeFxAt(list, fx.at);
  next.push(fx);
  return normalizeFxList(next);
}

/** Place / extend selected FX range [start, end). Strings stay 1 cell. */
export function placeFxRange(list, selectedAt, startAt, endAt, loop) {
  const cur = (list || []).find((f) => f.at === selectedAt);
  if (!cur) return normalizeFxList(list);
  if (cur.fxId === "strings") {
    return normalizeFxList(list, loop); // нельзя растягивать
  }
  let start = ((startAt % loop) + loop) % loop;
  let end = Number(endAt);
  if (!Number.isFinite(end) || end < 0) end = 0;
  if (end > loop) end = loop;
  else if (end < loop) end = ((end % loop) + loop) % loop;
  if (end <= start) {
    end = Math.min(loop, start + 1);
    if (end <= start) end = loop;
  }
  const next = (list || []).filter((f) => {
    if (f.at === selectedAt) return false;
    // drop overlapping interiors
    if (f.at > start && f.at < end) return false;
    if (f.at >= start && f.at < end) return false;
    if (f.end > start && f.at < end) return false;
    return true;
  });
  next.push({
    at: start,
    end,
    fxId: cur.fxId,
  });
  return normalizeFxList(next, loop);
}

export function defaultVideoPrefs() {
  return {
    aspect: "9:16",
    bgId: "charcoal",
    layers: "both",
    withClicks: true,
    showFingering: true,
    withFx: true,
  };
}

export function normalizeVideoPrefs(raw) {
  const d = defaultVideoPrefs();
  if (!raw || typeof raw !== "object") return d;
  const aspect = raw.aspect === "16:9" ? "16:9" : "9:16";
  const bg = BG_PRESETS.some((b) => b.id === raw.bgId) ? raw.bgId : d.bgId;
  const layers = raw.layers === "grid" || raw.layers === "scene" || raw.layers === "both"
    ? raw.layers
    : d.layers;
  return {
    aspect,
    bgId: bg,
    layers,
    withClicks: raw.withClicks !== false,
    showFingering: raw.showFingering !== false,
    withFx: raw.withFx !== false,
  };
}

export function bgColor(bgId) {
  return BG_PRESETS.find((b) => b.id === bgId)?.color || "#121212";
}

export function aspectSize(aspect) {
  if (aspect === "16:9") return { w: 1920, h: 1080 };
  return { w: 1080, h: 1920 };
}
