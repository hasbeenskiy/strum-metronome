/**
 * Fullscreen share: PNG cards (4 bars/page) → navigator.share({ files }).
 */
import { isSounding, colorForRoman, isArpeggioStep, isPairStep, isPalmStep, stripPair } from "./theory.js?v=ux30";
import { drawChordDiagramAt, songFretRows } from "./fretboard.js?v=ux6";
import { t } from "./i18n.js?v=ux30";

const BARS_PER_PAGE = 4;
const CARD_W = 1080;
const HEADER_H = 140;
const BAR_ROW_H = 180;
const CHORDS_ZONE_H = 260;
const FOOTER_H = 24;
const PAD_X = 60;
const GUTTER = 160;
const COUNT_H = 48;
const STRUM_H = 100;

function safeFileName(title) {
  return String(title || "boy-metronome")
    .trim()
    .replace(/[^\w\u0400-\u04FF\-]+/g, "_")
    .replace(/_+/g, "_")
    .slice(0, 48) || "boy-metronome";
}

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

function stackForBar(events, bar, spb) {
  const barStart = bar * spb;
  const barEnd = barStart + spb;
  const starting = events.filter((e) => e.at >= barStart && e.at < barEnd && e.chord);
  if (starting.length) return starting;
  const contAt = eventAtOrBefore(events, barStart);
  const cont = events.find((e) => e.at === contAt);
  if (cont && cont.chord) return [cont];
  return [{ at: barStart, chord: "—" }];
}

function chordColorAt(events, abs, romans) {
  const at = eventAtOrBefore(events, abs);
  const ev = events.find((e) => e.at === at);
  if (!ev || !ev.chord || ev.chord === "—") return null;
  return colorForRoman((romans && romans[ev.chord]) || "");
}

function uniqueChordsOnBars(events, barFrom, barTo, spb) {
  const start = barFrom * spb;
  const end = barTo * spb;
  const out = [];
  const seen = new Set();
  for (let abs = start; abs < end; abs++) {
    const at = eventAtOrBefore(events, abs);
    const ev = events.find((e) => e.at === at);
    if (!ev?.chord || ev.chord === "—") continue;
    if (seen.has(ev.chord)) continue;
    seen.add(ev.chord);
    out.push(ev.chord);
  }
  return out;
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

function drawWaveMark(ctx, arrowCx, cy, tw, th, color) {
  const amp = Math.max(2.4, tw * 0.45);
  const halfH = Math.max(8, th * 0.95);
  const x0 = arrowCx - tw - amp - 2;
  ctx.beginPath();
  for (let i = 0; i <= 8; i++) {
    const u = i / 8;
    const yy = cy - halfH + u * halfH * 2;
    const xx = x0 + Math.sin(u * Math.PI * 2) * amp;
    if (i === 0) ctx.moveTo(xx, yy);
    else ctx.lineTo(xx, yy);
  }
  ctx.strokeStyle = color;
  ctx.lineWidth = 2.2;
  ctx.lineCap = "round";
  ctx.stroke();
}

function drawArrow(ctx, x, y, w, h, step, color) {
  if (step === "-" || !isSounding(step)) return;
  if (step === ":") {
    const cx = x + w / 2;
    const arrowH = Math.max(20, h - 20);
    const cy = y + 18 + arrowH / 2;
    const tw = Math.min(w, arrowH) * 0.28;
    const th = Math.min(w, arrowH) * 0.34;
    const arrowColor = color || "#2a3340";
    const ptw = tw * 0.42;
    const pth = th * 0.5;
    const gap = Math.max(ptw * 2.2, 4);
    const rightCx = x + w - ptw - 2;
    const leftCx = rightCx - gap;
    fillMiniArrow(ctx, leftCx, cy, ptw, pth, true, arrowColor);
    fillMiniArrow(ctx, rightCx, cy, ptw, pth, false, arrowColor);
    return;
  }
  const base = stripPair(step);
  const mute = base === "M" || base === "m" || base === "V" || base === "v";
  const pm = isPalmStep(step);
  const down = base === "D" || base === "M" || base === "W" || base === "V" || base === "~" || base === "H";
  const cx = x + w / 2;
  const optY = y + 14;
  const arrowTop = y + 18;
  const arrowH = Math.max(20, h - 20);
  const cy = arrowTop + arrowH / 2;
  const tw = Math.min(w, arrowH) * 0.28;
  const th = Math.min(w, arrowH) * 0.34;
  const arrowColor = color || (mute ? "#7a8790" : pm ? "#5c6770" : "#2a3340");
  fillMiniArrow(ctx, cx, cy, tw, th, down, arrowColor);
  if (isPairStep(step)) {
    const ptw = tw * 0.42;
    const pth = th * 0.5;
    const gap = Math.max(ptw * 2.2, 4);
    const rightCx = x + w - ptw - 2;
    const leftCx = rightCx - gap;
    fillMiniArrow(ctx, leftCx, cy, ptw, pth, true, arrowColor);
    fillMiniArrow(ctx, rightCx, cy, ptw, pth, false, arrowColor);
  }
  if (isArpeggioStep(step)) drawWaveMark(ctx, cx, cy, tw, th, arrowColor);
  if (mute) {
    ctx.fillStyle = arrowColor;
    ctx.font = "700 18px Outfit, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("×", cx, optY);
  } else if (pm) {
    ctx.fillStyle = arrowColor;
    ctx.font = "700 14px Outfit, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("PM", cx, optY);
  }
}

function drawShareBar(ctx, {
  bar, top, gridW, left, cellW, spb, subdiv, pattern, barPatterns, events, loop, romans, showRomans,
}) {
  const countTop = top;
  const strumTop = top + COUNT_H;
  const barStart = bar * spb;
  const stack = stackForBar(events, bar, spb);
  const pat = patternForBar(bar, pattern, barPatterns);

  // Paper block on dark card
  ctx.fillStyle = "#f4f6f4";
  roundRect(ctx, left, countTop, gridW, COUNT_H + STRUM_H, 12);
  ctx.fill();

  // Gutter
  ctx.fillStyle = "#ecefeb";
  roundRect(ctx, left, countTop, GUTTER - 8, COUNT_H + STRUM_H, 10);
  ctx.fill();

  const stackH = COUNT_H + STRUM_H;
  const rowH = stack.length ? stackH / stack.length : stackH;
  stack.forEach((ev, i) => {
    const y = countTop + i * rowH;
    const empty = !ev.chord || ev.chord === "—";
    const col = empty ? null : colorForRoman((romans && romans[ev.chord]) || "");
    if (!empty) {
      ctx.fillStyle = col;
      roundRect(ctx, left + 4, y + 3, GUTTER - 16, rowH - 6, 8);
      ctx.fill();
    } else {
      ctx.fillStyle = "#d5dbd6";
      roundRect(ctx, left + 4, y + 3, GUTTER - 16, rowH - 6, 8);
      ctx.fill();
    }
    const rom = !empty && showRomans ? (romans[ev.chord] || "") : "";
    ctx.fillStyle = empty ? "#6b746e" : "#fff";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    if (rom && rowH > 36) {
      ctx.font = "700 16px Outfit, sans-serif";
      ctx.fillText(rom, left + (GUTTER - 8) / 2, y + rowH * 0.28);
    }
    const label = empty ? "—" : ev.chord;
    const fs = label.length > 8 ? 18 : label.length > 5 ? 22 : 26;
    ctx.font = `700 ${fs}px Outfit, sans-serif`;
    ctx.fillText(label, left + (GUTTER - 8) / 2, y + rowH * (rom && rowH > 36 ? 0.62 : 0.5));
  });

  // Сетка на всю правую часть плашки. Линии сквозные, угол обрезает скругление плашки.
  const gridLeft = left + GUTTER;
  const gridTop = countTop;
  const gridRight = left + gridW;
  const barH = COUNT_H + STRUM_H;
  const colW = (gridRight - gridLeft) / spb;
  const capR = 12;
  ctx.save();
  roundRightRect(ctx, gridLeft, gridTop, gridRight - gridLeft, barH, capR);
  ctx.clip();

  for (let i = 0; i < spb; i++) {
    const x = gridLeft + i * colW;
    const w = i === spb - 1 ? gridRight - x : colW;
    ctx.fillStyle = "#fff";
    ctx.fillRect(x, countTop, w, COUNT_H);
    if (i % subdiv === 0) {
      ctx.fillStyle = "#141816";
      ctx.font = "700 22px Outfit, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(String(Math.floor(i / subdiv) + 1), x + colW / 2, countTop + COUNT_H / 2);
    }
  }

  for (let i = 0; i < spb; i++) {
    const x = gridLeft + i * colW;
    const w = i === spb - 1 ? gridRight - x : colW;
    const abs = barStart + i;
    const tint = chordColorAt(events, abs, romans);
    ctx.fillStyle = tint ? `${tint}33` : "#f7f9f7";
    ctx.fillRect(x, strumTop, w, STRUM_H);
    drawArrow(ctx, x + 4, strumTop + 6, colW - 8, STRUM_H - 12, pat[i] || "-", tint || undefined);
  }

  for (let i = 1; i < spb; i++) {
    const beat = i % subdiv === 0;
    ctx.strokeStyle = beat ? "#b8c0b9" : "#d5dbd5";
    ctx.lineWidth = beat ? 2.2 : 1.5;
    const x = gridLeft + i * colW;
    ctx.beginPath();
    ctx.moveTo(x, gridTop - 4);
    ctx.lineTo(x, gridTop + barH + 4);
    ctx.stroke();
  }
  ctx.strokeStyle = "#cfd6d0";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(gridLeft - 4, strumTop);
  ctx.lineTo(gridRight + 4, strumTop);
  ctx.stroke();
  ctx.strokeStyle = "#c5cfc6";
  ctx.lineWidth = 2;
  roundRightRect(ctx, gridLeft + 1, gridTop + 1, gridRight - gridLeft - 2, barH - 2, capR - 1);
  ctx.stroke();
  ctx.restore();
}

function drawMetronomeIcon(ctx, cx, cy, size) {
  const h = size;
  const half = size * 0.55;
  ctx.strokeStyle = "#FFFFFF";
  ctx.lineWidth = Math.max(2, size * 0.12);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.moveTo(cx, cy + h * 0.45);
  ctx.lineTo(cx - half, cy + h * 0.45);
  ctx.lineTo(cx, cy - h * 0.5);
  ctx.lineTo(cx + half, cy + h * 0.45);
  ctx.closePath();
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(cx, cy + h * 0.28);
  ctx.lineTo(cx + h * 0.28, cy - h * 0.28);
  ctx.stroke();
}

function renderPageCanvas(opts) {
  const {
    pageIndex, pagesCount, barFrom, barTo, songTitle,
    pattern, barPatterns, beats, subdiv, events, romans, showRomans, getFingering, capoFallback,
  } = opts;
  const barCount = Math.max(0, barTo - barFrom);
  const spb = stepsPerBar(pattern);
  const pageChords = uniqueChordsOnBars(events, barFrom, barTo, spb);
  const headerHeight = HEADER_H;
  const gridHeight = Math.max(1, barCount) * BAR_ROW_H;
  const chordsHeight = pageChords.length > 0 ? CHORDS_ZONE_H : 0;
  const footerHeight = FOOTER_H;
  const height = headerHeight + gridHeight + chordsHeight + footerHeight;

  const canvas = document.createElement("canvas");
  canvas.width = CARD_W;
  canvas.height = height;
  const ctx = canvas.getContext("2d");

  ctx.fillStyle = "#121212";
  ctx.fillRect(0, 0, CARD_W, height);

  // Header
  ctx.fillStyle = "rgba(255, 255, 255, 0.72)";
  ctx.font = "32px Outfit, sans-serif";
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText(`${pageIndex + 1}/${pagesCount}`, PAD_X, 70);

  const gridLeft = PAD_X;
  const gridW = CARD_W - PAD_X * 2;
  const cellW = (gridW - GUTTER - 8) / spb;
  const loop = Math.max(barTo * spb, events.reduce((m, e) => Math.max(m, (e.at | 0) + 1), 1));

  for (let b = 0; b < barCount; b++) {
    const bar = barFrom + b;
    const top = headerHeight + b * BAR_ROW_H + 12;
    drawShareBar(ctx, {
      bar,
      top,
      gridW,
      left: gridLeft,
      cellW,
      spb,
      subdiv: Math.max(1, subdiv | 0),
      pattern,
      barPatterns,
      events,
      loop,
      romans: romans || {},
      showRomans: !!showRomans,
    });
  }

  // Fingerings centered — rows from whole song (any span≥5 → 5)
  if (pageChords.length > 0) {
    const songForms = [];
    for (const e of events || []) {
      if (!e?.chord || e.chord === "—") continue;
      const sf = typeof getFingering === "function" ? getFingering(e.chord) : null;
      if (sf) songForms.push(sf);
    }
    const rows = songFretRows(songForms);
    const chordsY = headerHeight + gridHeight + 28;
    const cardW = 150;
    const cardH = 200;
    const gap = 36;
    const totalW = pageChords.length * cardW + (pageChords.length - 1) * gap;
    let x0 = Math.max(PAD_X, (CARD_W - totalW) / 2);
    // If too many, shrink
    let w = cardW;
    let g = gap;
    if (totalW > CARD_W - PAD_X * 2) {
      w = Math.floor((CARD_W - PAD_X * 2 - (pageChords.length - 1) * 16) / pageChords.length);
      g = 16;
      x0 = PAD_X;
    }
    pageChords.forEach((chord, i) => {
      const x = x0 + i * (w + g);
      // Light plate behind diagram
      ctx.fillStyle = "#1a1c1a";
      roundRect(ctx, x - 6, chordsY - 8, w + 12, cardH + 16, 12);
      ctx.fill();
      const f = typeof getFingering === "function" ? getFingering(chord) : null;
      if (f) {
        drawChordDiagramAt(ctx, f, x, chordsY, w, cardH, {
          title: chord,
          titleH: 26,
          titleFont: "700 22px Outfit, sans-serif",
          capoFallback: capoFallback || 0,
          rows,
          ink: "#f4f7f4",
          mute: "#f4f7f4",
          accent: "#f4f7f4",
        });
      }
    });
  }

  return canvas;
}

function canvasToBlob(canvas) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error("toBlob failed"));
    }, "image/png");
  });
}

function downloadFiles(files) {
  for (const file of files) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(file);
    a.download = file.name;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(a.href);
  }
}

async function blobToBase64(blob) {
  const buf = await blob.arrayBuffer();
  const bytes = new Uint8Array(buf);
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

/** Android WebView: MetroNative.sharePngs (navigator.share files недоступен с file://). */
async function shareViaNativeBridge(files, title, text) {
  const bridge = typeof window !== "undefined" ? window.MetroNative : null;
  if (!bridge || typeof bridge.sharePngs !== "function") return false;
  const payload = [];
  for (const file of files) {
    payload.push({
      name: file.name || "boy-metronome.png",
      data: await blobToBase64(file),
    });
  }
  bridge.sharePngs(JSON.stringify(payload), title || "Умный Блокнот-Метроном", text || "");
  return true;
}

function yieldFrame() {
  return new Promise((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(resolve));
  });
}

function ensureShareOverlay() {
  let el = document.getElementById("share-render-overlay");
  if (el) return el;
  el = document.createElement("div");
  el.id = "share-render-overlay";
  el.className = "share-render-overlay";
  el.hidden = true;
  el.innerHTML = `<div class="share-render-card" role="status" aria-live="polite">
    <span class="share-render-spin" aria-hidden="true"></span>
    <span id="share-render-text"></span>
  </div>`;
  document.body.appendChild(el);
  return el;
}

function showShareOverlay(n, total) {
  const el = ensureShareOverlay();
  const text = el.querySelector("#share-render-text");
  if (text) text.textContent = t("shareRendering", { n, total });
  el.hidden = false;
  return el;
}

/**
 * @param {object} opts
 * @param {string} opts.songTitle
 * @param {number} opts.barCount
 * @param {string} opts.pattern
 * @param {string[]|null} opts.barPatterns
 * @param {number} opts.beats
 * @param {number} opts.subdiv
 * @param {{at:number,chord:string}[]} opts.events
 * @param {Record<string,string>} [opts.romans]
 * @param {boolean} [opts.showRomans]
 * @param {(chord:string)=>object} opts.getFingering
 * @param {number} [opts.capoFallback]
 */
export async function shareBeatStrike(opts = {}) {
  const barCount = Math.max(1, opts.barCount | 0);
  const pagesCount = Math.ceil(barCount / BARS_PER_PAGE);
  const songTitle = opts.songTitle || "Без названия";
  const shareBtn = document.getElementById("share-btn");
  let overlay = null;

  try {
    overlay = showShareOverlay(1, Math.max(1, pagesCount));
    if (shareBtn) shareBtn.disabled = true;

    const filesToShare = [];
    for (let p = 0; p < pagesCount; p++) {
      showShareOverlay(p + 1, pagesCount);
      await yieldFrame();
      const barFrom = p * BARS_PER_PAGE;
      const barTo = Math.min(barCount, barFrom + BARS_PER_PAGE);
      const canvas = renderPageCanvas({
        pageIndex: p,
        pagesCount,
        barFrom,
        barTo,
        songTitle,
        pattern: opts.pattern,
        barPatterns: opts.barPatterns,
        beats: opts.beats,
        subdiv: opts.subdiv,
        events: opts.events || [],
        romans: opts.romans,
        showRomans: opts.showRomans,
        getFingering: opts.getFingering,
        capoFallback: opts.capoFallback,
      });
      const blob = await canvasToBlob(canvas);
      const file = new File(
        [blob],
        `${safeFileName(songTitle)}_p${p + 1}.png`,
        { type: "image/png" },
      );
      filesToShare.push(file);
    }

    if (!filesToShare.length) return;

    const shareText = "Схема ритма и аккордов";

    // Android APK: сначала нативный Intent (WebView + file:// не шарит File)
    try {
      if (await shareViaNativeBridge(filesToShare, songTitle, shareText)) return;
    } catch (err) {
      console.warn("native share failed", err);
    }

    try {
      const shareData = {
        files: filesToShare,
        title: songTitle,
        text: shareText,
      };
      if (navigator.canShare?.({ files: filesToShare })) {
        await navigator.share(shareData);
        return;
      }
    } catch (err) {
      if (err && (err.name === "AbortError" || err.name === "NotAllowedError")) return;
      console.warn("share failed, fallback download", err);
    }

    downloadFiles(filesToShare);
  } finally {
    if (overlay) overlay.hidden = true;
    if (shareBtn) shareBtn.disabled = false;
  }
}
