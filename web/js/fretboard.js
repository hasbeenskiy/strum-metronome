/**
 * Guitar chord diagram helpers.
 * frets[6]: low E → high e. Values: -1 mute, 0 open, 1..N fret (absolute),
 * or relative to base when drawing a 4–5 fret window (opts.rows).
 */

export const STRING_NAMES = ["E", "A", "D", "G", "B", "e"];

/** Default / clamp for diagram fret rows (song can switch 4↔5). */
const FRET_ROWS_MIN = 4;
const FRET_ROWS_MAX = 5;
const FRET_ROWS_DEFAULT = 4;

/** Pressed-fret span: max−min+1, ignore mute (x/−1) and open (0). */
export function fretSpan(frets) {
  let min = Infinity;
  let max = -Infinity;
  for (const raw of frets || []) {
    const v = Number(raw);
    if (!Number.isFinite(v) || v <= 0) continue;
    if (v < min) min = v;
    if (v > max) max = v;
  }
  if (!(max >= min && Number.isFinite(max))) return 0;
  return max - min + 1;
}

export function clampFretRows(n) {
  const v = Math.round(Number(n));
  if (!Number.isFinite(v)) return FRET_ROWS_DEFAULT;
  return Math.max(FRET_ROWS_MIN, Math.min(FRET_ROWS_MAX, v));
}

/** Single form / catalog preview: 5 if span ≥ 5, else 4. */
export function rowsForFingering(fingering) {
  return fretSpan(fingering?.frets) >= 5 ? 5 : 4;
}

/**
 * Song/part: if ANY active form has span ≥ 5 → 5 rows for the whole grid;
 * otherwise 4. fingerings = list of { frets } (or raw frets arrays).
 */
export function songFretRows(fingerings) {
  for (const item of fingerings || []) {
    const frets = Array.isArray(item) ? item : item?.frets;
    if (fretSpan(frets) >= 5) return 5;
  }
  return 4;
}

export function emptyFingering() {
  return { base: 1, frets: [-1, -1, -1, -1, -1, -1], capo: 0, showCapo: false };
}

/** Номера струн 1..6, которые звучат в схеме (не ×). 1=e … 6=E. */
export function soundingStringNumbers(fingering, capoFallback = 0) {
  const f = fingeringWithCapo(fingering, capoFallback);
  const out = [];
  for (let i = 0; i < 6; i++) {
    if ((f.frets[i] ?? -1) >= 0) out.push(6 - i);
  }
  return out.sort((a, b) => a - b);
}

export function normalizeFingering(raw) {
  // base до 24 — иначе схемы на высоких ладах + капо ломались (clamp 12)
  const base = Math.max(1, Math.min(24, Number(raw?.base) || 1));
  const capo = Math.max(0, Math.min(7, Number(raw?.capo) || 0));
  const showCapo = !!raw?.showCapo;
  const frets = [];
  for (let i = 0; i < 6; i++) {
    const v = raw?.frets?.[i];
    if (v == null || v === "" || v === "x" || v === "X" || v === -1) frets.push(-1);
    else if (v === "o" || v === "O" || v === 0 || v === "0") frets.push(0);
    else frets.push(Math.max(0, Math.min(24, Number(v) | 0)));
  }
  return { base, frets, capo, showCapo };
}

export function parseFretToken(raw) {
  const t = String(raw ?? "").trim().toLowerCase();
  if (!t || t === "x" || t === "-") return -1;
  if (t === "o" || t === "0") return 0;
  const n = Number(t);
  if (!Number.isFinite(n)) return -1;
  return Math.max(0, Math.min(24, Math.round(n)));
}

/**
 * Капо сдвигает любую форму: лады считаются от капо, не от порожка.
 * — base 1 (открытая / F): окно начинается на ладу капо, ○ — бывшие открытые;
 * — base > 1 (Gm с 3-го и прочие баррэ): окно и лады + капо (3 + капо 2 → 5).
 * shiftedFromOpen только у base 1. Иначе баррэ, чьё окно совпало бы с капо,
 * рисовало точки первого лада как открытые.
 */
export function fingeringWithCapo(fingering, capoFallback) {
  const f = normalizeFingering(fingering);
  const wasOpen = !!fingering?.shiftedFromOpen;
  const already = wasOpen || !!fingering?.capoApplied;
  const c = f.capo > 0 ? f.capo : Math.max(0, capoFallback | 0);
  if (c <= 0) return { ...f, capo: 0, showCapo: false, shiftedFromOpen: false, capoApplied: false };
  if (already) {
    return { ...f, capo: c, showCapo: true, shiftedFromOpen: wasOpen, capoApplied: true };
  }
  const frets = f.frets.map((v) => (v < 0 ? -1 : v === 0 ? c : v + c));
  if (f.base === 1) {
    const n = normalizeFingering({
      base: c,
      frets,
      capo: c,
      showCapo: true,
    });
    return { ...n, shiftedFromOpen: true, capoApplied: true };
  }
  const n = normalizeFingering({
    base: f.base + c,
    frets,
    capo: c,
    showCapo: true,
  });
  return { ...n, shiftedFromOpen: false, capoApplied: true };
}

/** Рядов в ролике — по span формы (песня берёт max через songFretRows). */
export function videoFretRows(fingering, _capoFallback = 0) {
  return rowsForFingering(fingering);
}

/**
 * Если после капо точки не влезают в base..base+rows−1 — временно поднять
 * display base (Esus2 + capo). Каталог не меняем; span > rows по-прежнему клип.
 */
function fitDisplayBase(f, rows, capoN) {
  const capoOnBase = capoN > 0 && f.base === capoN && !!f.shiftedFromOpen;
  const isOpenMark = (v) =>
    v === 0 || (capoN > 0 && v === capoN && (capoOnBase || v < f.base));
  let maxDot = 0;
  for (const v of f.frets || []) {
    if (v > 0 && !isOpenMark(v) && v > maxDot) maxDot = v;
  }
  if (maxDot <= 0) return f;
  const windowEnd = f.base + rows - 1;
  if (maxDot <= windowEnd) return f;
  const raised = Math.max(1, maxDot - rows + 1);
  if (raised === f.base) return f;
  return { ...f, base: raised };
}

/** Capo + optional temporary base raise for the draw window. */
export function displayFingering(fingering, capoFallback = 0, rows = FRET_ROWS_DEFAULT) {
  const nRows = clampFretRows(rows);
  let f = fingeringWithCapo(fingering, capoFallback);
  const capoN = f.capo > 0 ? f.capo : 0;
  return fitDisplayBase(f, nRows, capoN);
}

/** Ширина левого поля под номер лада. «12» шире, чем «3». */
export function fretLabelGutter(fingering, capoFallback = 0, rows = FRET_ROWS_DEFAULT) {
  const f = displayFingering(fingering, capoFallback, rows);
  const capoN = f.capo > 0 ? f.capo : 0;
  const capoOnBase = capoN > 0 && f.base === capoN && !!f.shiftedFromOpen;
  if (!(f.base > 1 && !capoOnBase)) return 11;
  return Math.max(30, 14 + String(f.base).length * 12);
}

/**
 * Геометрия схемы: гриф всегда одного размера (как открытый Am).
 * Номер базового лада — узкая полоска слева (без сжатия сетки).
 * Капо — полоска у верхнего лада, подпись «Capo N» сверху по центру.
 */
export function diagramLayout(W, H, fingering, opts = {}) {
  const title = opts.title || "";
  const capoFallback = opts.capoFallback || 0;
  const rows = clampFretRows(opts.rows ?? FRET_ROWS_DEFAULT);
  const f = displayFingering(fingering, capoFallback, rows);
  const capoN = f.capo > 0 ? f.capo : 0;
  // Полоска капо / ○ на ладу капо — только после сдвига открытой формы
  const capoOnBase = capoN > 0 && f.base === capoN && !!f.shiftedFromOpen;
  const showCapoLabel = capoN > 0;
  const needBaseLabel = f.base > 1 && !capoOnBase;
  // ○: настоящая открытая, струна на капо у открытой формы, или открытая
  // ниже окна баррэ (Gm с открытой струной: звучит с капо, точки в окне нет).
  const isOpenMark = (v) => v === 0 || (capoN > 0 && v === capoN && (capoOnBase || v < f.base));
  const hasOpenMute = f.frets.some((v) => v < 0 || isOpenMark(v));
  // Слева место под номер лада. В ролике поле шире, чтобы «12» не прилипало к краю.
  let labelGutter = 11;
  if (opts.labelGutter > 0) labelGutter = opts.labelGutter;
  else if (opts.balancedMarks && needBaseLabel) {
    labelGutter = Math.max(30, 14 + String(f.base).length * 12);
  }
  let padL = 2;
  let padR = 4;
  let padB = 4;
  const titleH = title ? Math.max(12, Number(opts.titleH) || 12) : 0;
  const capoHead = showCapoLabel
    ? (opts.balancedMarks ? Math.round(Math.max(20, Math.min(30, W * 0.07))) : 12)
    : 0;
  const marksExtra = Math.max(0, Number(opts.marksExtra) || 0);
  // Шапка o/× всегда одной высоты, даже если все струны зажаты.
  // editorMarks — только ручной редактор: крупнее ○/×, лишнее берётся у сетки ладов.
  let marksH = 22 + marksExtra + (opts.editorMarks ? 14 : 0);
  // Крупная схема ролика: кружок ○ и точка не должны упираться в порожек и край кадра.
  let nutGap = 0;
  if (opts.balancedMarks) {
    const est = opts.cellH > 0
      ? Math.min(Math.max(16, opts.cellH), Math.max(16, (W - labelGutter - 8) / 5))
      : Math.min(
        Math.max(16, (W - labelGutter - 8) / 5),
        Math.max(16, (H - titleH - capoHead - marksH - padB) / rows),
      );
    const r = est * 0.2;
    nutGap = Math.max(5, r * 0.55);
    marksH = Math.max(marksH, r * 2 + nutGap + 4);
    padR = Math.max(padR, Math.ceil(r + 3));
    padB = Math.max(padB, 16, Math.ceil(r + 8));
    padL = Math.max(padL, Math.ceil(r * 0.4));
  }
  const headH = titleH + capoHead + marksH;
  // Крайняя струна совпадает с правым краем сетки, точка выступает за неё.
  const estCell = Math.min(
    Math.max(8, (W - labelGutter - padL) / 5),
    Math.max(8, (H - headH - padB) / rows),
  );
  const dotR = opts.balancedMarks ? estCell * 0.2 : estCell * 0.32;
  padR = Math.max(padR, Math.ceil(dotR + 2));
  const fullGridW = Math.max(40, W - labelGutter - padL - padR);
  // Ролик: шаг струн на 12% уже. Высота лада та же, лишняя ширина остаётся справа.
  const pitch = opts.stringPitch > 0 && opts.stringPitch < 1 ? opts.stringPitch : 1;
  const gridW = fullGridW * pitch;
  const passedCell = opts.cellH > 0 ? opts.cellH : 0;
  const gridH = passedCell
    ? passedCell * rows
    : Math.max(0, H - headH - padB);
  const cellW = gridW / 5;
  const cellH = passedCell || gridH / rows;
  const left = labelGutter + padL;
  const top = headH;
  const gridRight = left + 5 * cellW;
  return {
    f, capoN, capoOnBase, showCapoLabel, needBaseLabel, isOpenMark, hasOpenMute,
    labelGutter, padL, padR, titleH, capoHead, marksH, headH, padB, rows, nutH: 3, nutGap,
    gridW, gridH, cellW, cellH, left, top, gridRight, W, H,
    usedH: headH + gridH + padB,
  };
}

/**
 * Клик по схеме (CSS-пиксели).
 * kind: "open" — зона ×/○ над порожком; "fret" — клетка лада (rel 1..rows).
 */
export function hitTestDiagram(canvas, cssX, cssY, fingering, opts = {}) {
  if (!canvas) return null;
  const W = canvas.clientWidth || 70;
  const H = canvas.clientHeight || 96;
  const L = diagramLayout(W, H, fingering, opts);
  const { left, top, cellW, cellH, rows, marksH, gridRight } = L;
  if (cssX < left - 4 || cssX > gridRight + 4) return null;
  const s = Math.max(0, Math.min(5, Math.round((cssX - left) / cellW)));
  // Зона ○/× — расширяемая (в редакторе openHitMin заметно больше)
  const openHit = Math.max(marksH, Number(opts.openHitMin) || marksH);
  if (cssY >= top - openHit && cssY < top) {
    return { string: s, kind: "open" };
  }
  if (cssY >= top && cssY <= top + rows * cellH) {
    const rel = Math.floor((cssY - top) / cellH) + 1;
    if (rel < 1 || rel > rows) return null;
    return { string: s, kind: "fret", rel };
  }
  return null;
}

/**
 * Draw chord chart into any 2d context in local coords (0..W, 0..H).
 * opts.ink / opts.mute — цвета для тёмных карточек шаринга.
 */
export function paintChordDiagram(ctx, fingering, W, H, opts = {}) {
  if (!ctx || W <= 0 || H <= 0) return;
  const title = opts.title || "";
  const ink = opts.ink || "#141816";
  const mute = opts.mute || "#5c675f";
  const accent = opts.accent || "#1f6f5b";
  const L = diagramLayout(W, H, fingering, opts);
  const {
    f, capoN, capoOnBase, showCapoLabel, needBaseLabel, isOpenMark, titleH, capoHead, marksH, rows, nutH, nutGap,
    cellW, cellH, left, top, gridRight,
  } = L;

  let headY = 1;
  if (title) {
    ctx.fillStyle = ink;
    ctx.font = opts.titleFont || "700 11px Outfit, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    ctx.fillText(title, (left + gridRight) / 2, headY);
    headY += titleH;
  }

  if (showCapoLabel) {
    ctx.fillStyle = accent;
    const capoFs = opts.balancedMarks ? Math.max(14, capoHead - 8) : 8;
    ctx.font = `700 ${capoFs}px system-ui,sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(`Capo ${capoN}`, (left + gridRight) / 2, headY + capoHead / 2);
  }

  // ○ / × над порожком. На крупной схеме шаринга потолок 7.5 px делал
  // открытые струны крошечными рядом с точками зажатых.
  const cell = Math.min(cellW, cellH);
  const markR = opts.editorMarks
    ? Math.max(5.8, Math.min(cellW * 0.45, 11.25))
    : opts.balancedMarks
      ? cell * 0.2
      : Math.max(3.85, Math.min(cellW * 0.3, 7.5));
  const markFs = opts.editorMarks
    ? Math.max(16, Math.min(Math.round(cellW * 0.82), 27))
    : opts.balancedMarks
      ? Math.round(cell * 0.42)
      : Math.max(11, Math.min(Math.round(cellW * 0.55), 18));
  // ○ выше порожка, с зазором: иначе нулевая линия срезает низ кружка.
  const marksY = nutGap > 0
    ? top - nutGap - markR
    : top - marksH / 2;
  ctx.font = `700 ${markFs}px Outfit, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (let s = 0; s < 6; s++) {
    const x = left + s * cellW;
    const v = f.frets[s];
    if (v < 0) {
      ctx.fillStyle = mute;
      ctx.fillText("×", x, marksY);
    } else if (isOpenMark(v)) {
      ctx.strokeStyle = ink;
      ctx.lineWidth = Math.max(1.4, markR * 0.28);
      ctx.beginPath();
      ctx.arc(x, marksY, markR, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  ctx.strokeStyle = ink;
  ctx.lineWidth = f.base <= 1 && !capoOnBase ? nutH : 1.2;
  ctx.beginPath();
  ctx.moveTo(left, top);
  ctx.lineTo(gridRight, top);
  ctx.stroke();

  ctx.lineWidth = 1;
  ctx.strokeStyle = mute;
  for (let r = 1; r <= rows; r++) {
    const y = top + r * cellH;
    ctx.beginPath();
    ctx.moveTo(left, y);
    ctx.lineTo(left + 5 * cellW, y);
    ctx.stroke();
  }

  const glowNums = Array.isArray(opts.glowStrings) ? opts.glowStrings : null;
  const glowSet = new Set(
    (glowNums || [])
      .map((n) => Number(n) | 0)
      .filter((n) => n >= 1 && n <= 6)
      .map((n) => 6 - n),
  );
  const gridBottom = top + rows * cellH;
  // Glow: до порожка/лада — голубая НЕПОДВИЖНАЯ; ниже — голубая (волну рисует paintGlowingStrings)
  for (let s = 0; s < 6; s++) {
    const x = left + s * cellW;
    const waveY = glowWaveStartY(f, L, s);
    if (glowSet.has(s) && waveY < gridBottom - 1) {
      ctx.strokeStyle = "rgba(90, 210, 255, 0.95)";
      ctx.lineWidth = 1.35;
      if (waveY > top + 0.5) {
        ctx.beginPath();
        ctx.moveTo(x, top);
        ctx.lineTo(x, waveY);
        ctx.stroke();
      }
      // ниже waveY — только подложка; колыхание поверх
      ctx.beginPath();
      ctx.moveTo(x, waveY);
      ctx.lineTo(x, gridBottom);
      ctx.stroke();
    } else {
      ctx.strokeStyle = mute;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x, top);
      ctx.lineTo(x, gridBottom);
      ctx.stroke();
    }
  }
  ctx.lineWidth = 1;
  ctx.strokeStyle = mute;

  // Волна ПОД точками аппликатуры (кружок закрывает струну)
  if (glowNums && glowNums.length) {
    paintGlowingStrings(ctx, f, L, glowNums, opts);
  }

  if (capoOnBase) {
    const barH = Math.max(5, Math.min(8, cellH * 0.28));
    const midY = top + cellH / 2;
    const barY = midY - barH / 2;
    const barX = left - 1;
    const barW = gridRight - left + 2;
    ctx.fillStyle = accent;
    roundRectPath(ctx, barX, barY, barW, barH, 2);
    ctx.fill();
  } else if (needBaseLabel) {
    // Подпись — лад от капо (каталожный base), не абсолют на грифе.
    // Cm base 3 + Capo 1: окно на 4-м, слева пишем «3». В JSON base не меняем.
    const labelBase = capoN > 0 ? Math.max(1, (f.base | 0) - capoN) : (f.base | 0);
    const baseFs = opts.baseFont || (opts.balancedMarks ? 15 : 11);
    ctx.fillStyle = capoN > 0 ? accent : mute;
    ctx.font = `700 ${baseFs}px system-ui,sans-serif`;
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    ctx.fillText(String(labelBase), Math.max(baseFs, left - 3), top + cellH / 2);
  }

  for (let s = 0; s < 6; s++) {
    const v = f.frets[s];
    if (v <= 0 || isOpenMark(v)) continue;
    const rel = v - (f.base - 1);
    if (rel < 1 || rel > rows) continue;
    const x = left + s * cellW;
    const y = top + (rel - 0.5) * cellH;
    ctx.fillStyle = ink;
    ctx.beginPath();
    ctx.arc(x, y, opts.balancedMarks ? cell * 0.2 : Math.min(cellW, cellH) * 0.32, 0, Math.PI * 2);
    ctx.fill();
  }
}

/** Draw chart at (x,y) into an existing context. */
export function drawChordDiagramAt(ctx, fingering, x, y, W, H, opts = {}) {
  if (!ctx) return;
  ctx.save();
  ctx.translate(x, y);
  paintChordDiagram(ctx, fingering, W, H, opts);
  ctx.restore();
}

/** Draw compact vertical chord chart into a canvas (CSS pixels). */
export function drawChordDiagram(canvas, fingering, opts = {}) {
  if (!canvas) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const W = canvas.clientWidth || 70;
  const H = canvas.clientHeight || 96;
  canvas.width = Math.round(W * dpr);
  canvas.height = Math.round(H * dpr);
  const ctx = canvas.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, W, H);
  paintChordDiagram(ctx, fingering, W, H, opts);
}

/** Центр точки аппликатуры (для подсветки). */
function glowOriginY(f, L, stringIndex) {
  const { top, cellH, rows, isOpenMark, capoOnBase } = L;
  const v = f.frets[stringIndex];
  if (v < 0) return top;
  if (v > 0 && !isOpenMark(v)) {
    const rel = v - (f.base - 1);
    if (rel >= 1 && rel <= rows) return top + (rel - 0.5) * cellH;
    if (rel > rows) return top + (rows - 0.15) * cellH;
    if (rel < 1 && capoOnBase) return top + cellH * 0.45;
    return top + 0.35 * cellH;
  }
  if (capoOnBase && (isOpenMark(v) || v === 0)) return top + cellH * 0.45;
  return top;
}

/**
 * Старт волны: нижняя горизонталь лада/капо (порожек звучащего участка).
 * Выше — голубая прямая без колыхания.
 */
function glowWaveStartY(f, L, stringIndex) {
  const { top, cellH, rows, isOpenMark, capoOnBase } = L;
  const v = f.frets[stringIndex];
  if (v < 0) return top;
  if (v > 0 && !isOpenMark(v)) {
    const rel = v - (f.base - 1);
    if (rel >= 1 && rel <= rows) return top + rel * cellH; // линия лада снизу клетки
    if (rel > rows) return top + rows * cellH;
    if (rel < 1 && capoOnBase) return top + cellH;
    return top + cellH;
  }
  if (capoOnBase && (isOpenMark(v) || v === 0)) return top + cellH;
  return top; // открытая от настоящего порожка
}

/**
 * Glow + wave from fret/nut wire toward bridge.
 * Above waveStart — cyan static (drawn in paintChordDiagram).
 */
function paintGlowingStrings(ctx, f, L, glowNums, opts = {}) {
  const { left, top, cellW, cellH, rows, gridRight } = L;
  const t = Number(opts.glowTime);
  const time = Number.isFinite(t) ? t : (typeof performance !== "undefined" ? performance.now() : Date.now()) * 0.001;
  const gridBottom = top + rows * cellH;

  for (const num of glowNums) {
    const n = Number(num) | 0;
    if (n < 1 || n > 6) continue;
    const s = 6 - n; // frets[0]=low E=#6 … frets[5]=high e=#1
    const x0 = left + s * cellW;
    const v = f.frets[s];
    if (v < 0) continue; // × — не в аккорде

    const fretY = glowWaveStartY(f, L, s);

    // Thickness → amplitude; 6–5–4 ещё −25%
    const thick = (n - 1) / 5; // 0..1  (6 → 1)
    const ampMul = Number(opts.glowAmpByNum?.[n]);
    const ampScale = Number.isFinite(ampMul) ? Math.max(0, ampMul) : 1;
    const bassCut = n >= 4 ? 0.75 : 1;
    const amp = (0.35 + 1.4 * thick) * Math.min(cellW, cellH) * 0.1
      * (1 - 0.1 * thick) * ampScale * bassCut
      * (Number(opts.waveScale) > 0 ? Number(opts.waveScale) : 1);
    const hz = 4.8 - thick * 2.2;
    const phase = n * 1.17;
    const segs = 36;
    const liveLen = Math.max(4, gridBottom - fretY);

    ctx.save();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.rect(left - cellW * 0.35, top - 2, (gridRight - left) + cellW * 0.7, gridBottom - top + 4);
    ctx.clip();

    const drawWave = (width, alpha, ampScale) => {
      ctx.beginPath();
      for (let i = 0; i <= segs; i++) {
        const u = i / segs;
        const y = fretY + u * liveLen;
        // у порожка почти 0, максимум в середине живой длины
        const envelope = Math.sin(Math.PI * Math.min(1, u * 1.05));
        const wobble = (
          Math.sin(2 * Math.PI * hz * time + phase + u * Math.PI * 1.15)
          + 0.35 * Math.sin(2 * Math.PI * (hz * 1.7) * time + phase * 1.3 + u * 4)
        ) * amp * ampScale * envelope * 0.82;
        if (i === 0) ctx.moveTo(x0 + wobble, y);
        else ctx.lineTo(x0 + wobble, y);
      }
      ctx.strokeStyle = `rgba(90, 210, 255, ${alpha})`;
      ctx.lineWidth = width;
      ctx.stroke();
    };

    drawWave(Math.max(5, cellW * (0.28 + thick * 0.26)), 0.18 + thick * 0.1, 1.25);
    drawWave(Math.max(2.2, cellW * (0.12 + thick * 0.1)), 0.55 + thick * 0.25, 1);
    drawWave(Math.max(1.1, cellW * 0.06), 0.85, 0.55);

    const pulse = 0.35 + 0.25 * Math.sin(2 * Math.PI * hz * time + phase);
    ctx.fillStyle = `rgba(140, 235, 255, ${0.28 + pulse * 0.22})`;
    ctx.beginPath();
    ctx.arc(x0, fretY, 1.8 + thick * 1.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

/** RAF helper: keep glowing strings alive while glowStrings is set. */
export function startChordGlowLoop(canvas, getDrawArgs) {
  stopChordGlowLoop(canvas);
  let raf = 0;
  let last = 0;
  const tick = (now) => {
    const args = typeof getDrawArgs === "function" ? getDrawArgs() : null;
    if (!args || !args.fingering || !args.glowStrings?.length) {
      canvas.__glowRaf = 0;
      return;
    }
    // ~18 fps — маленькая схема, не конкурирует с щелчками метронома
    if (!last || now - last >= 55) {
      last = now;
      drawChordDiagram(canvas, args.fingering, {
        ...args.opts,
        glowStrings: args.glowStrings,
        glowTime: now * 0.001,
      });
    }
    raf = requestAnimationFrame(tick);
    canvas.__glowRaf = raf;
  };
  raf = requestAnimationFrame(tick);
  canvas.__glowRaf = raf;
}

export function stopChordGlowLoop(canvas) {
  if (!canvas) return;
  if (canvas.__glowRaf) {
    cancelAnimationFrame(canvas.__glowRaf);
    canvas.__glowRaf = 0;
  }
}

function roundRectPath(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}
