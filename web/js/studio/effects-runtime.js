/**
 * Procedural beat FX — peak on beat (t≈0), then settle.
 */

function clamp01(t) {
  return t < 0 ? 0 : t > 1 ? 1 : t;
}

function easeOutCubic(t) {
  const u = 1 - clamp01(t);
  return 1 - u * u * u;
}

function easeInOutSine(t) {
  return 0.5 - 0.5 * Math.cos(Math.PI * clamp01(t));
}

function hexAlpha(hex, a) {
  const h = String(hex || "#ffffff").replace("#", "");
  if (h.length !== 6) return `rgba(180,140,255,${a})`;
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  return `rgba(${r},${g},${b},${a})`;
}

/** Кульминация на бите (u=0), к концу цикла почти тишина. */
function beatHit(u) {
  return Math.pow(1 - clamp01(u), 2.4);
}

/**
 * Низкий огонь у дна клетки.
 * t=0 — вспышка «спички», потом короткие языки тлеют внизу.
 */
function drawEmber(ctx, x, y, w, h, t) {
  const TAU = Math.PI * 2;
  const tt = ((Number(t) % 1) + 1) % 1;
  const hit = beatHit(tt);
  const attack = Math.pow(hit, 0.42);
  const settle = 0.24 + 0.76 * hit;
  const cx = x + w * 0.5;
  const base = y + h * 0.98;
  const H = h * (0.28 + 0.68 * attack);
  const coreExpand = easeOutCubic(1 - hit);
  const coreLife = 0.28 + 0.72 * Math.pow(hit, 0.68);
  const coreFlashT = clamp01(tt / 0.16);
  const coreFlashRadius = Math.max(w, h) * (0.12 + 3.88 * easeOutCubic(coreFlashT));
  const coreFlashAlpha = 0.98 - 0.18 * coreFlashT;
  const coreBurstRadius = Math.max(w, h) * (0.1 + 3.9 * easeOutCubic(coreFlashT));
  const coreBurstAlpha = 0.98 - 0.12 * coreFlashT;
  const sway = Math.sin(tt * 8.5) * w * (0.025 + 0.04 * hit);

  ctx.save();
  ctx.beginPath();
  ctx.rect(x - 4, y - 3, w + 8, h + 6);
  ctx.clip();

  // Острая атака на мгновение засвечивает всю клетку, затем быстро отпускает.
  if (attack > 0.08) {
    const wash = ctx.createRadialGradient(cx, base - H * 0.5, 0, cx, base - H * 0.42, Math.max(w, h) * 0.9);
    wash.addColorStop(0, `rgba(255, 248, 206, ${0.48 * attack})`);
    wash.addColorStop(0.28, `rgba(255, 188, 62, ${0.28 * attack})`);
    wash.addColorStop(0.7, `rgba(255, 84, 18, ${0.14 * attack})`);
    wash.addColorStop(1, "rgba(255, 38, 0, 0)");
    ctx.globalAlpha = 1;
    ctx.fillStyle = wash;
    ctx.fillRect(x - 4, y - 3, w + 8, h + 6);
    ctx.fillStyle = `rgba(255, 178, 48, ${0.11 * attack})`;
    ctx.fillRect(x - 4, y - 3, w + 8, h + 6);
  }

  // Wide neon aura: bright on attack, but kept behind the crisp silhouette.
  const aura = ctx.createRadialGradient(cx, base - H * 0.35, 0, cx, base - H * 0.2, w * 0.72);
  aura.addColorStop(0, `rgba(255, 210, 92, ${0.34 * attack})`);
  aura.addColorStop(0.35, `rgba(255, 112, 24, ${0.2 * settle})`);
  aura.addColorStop(0.72, `rgba(255, 55, 12, ${0.08 * settle})`);
  aura.addColorStop(1, "rgba(255, 35, 0, 0)");
  ctx.fillStyle = aura;
  ctx.beginPath();
  ctx.ellipse(cx + sway, base - H * 0.3, w * (0.62 + 0.12 * attack), H * 0.72, 0, 0, TAU);
  ctx.fill();

  const tongues = [
    { ox: -0.40, hh: 0.42, ww: 0.24, ph: 0.4 },
    { ox: -0.24, hh: 0.76, ww: 0.27, ph: 1.8 },
    { ox: -0.07, hh: 0.58, ww: 0.25, ph: 2.7 },
    { ox: 0.10, hh: 1.00, ww: 0.30, ph: 0.1 },
    { ox: 0.28, hh: 0.68, ww: 0.27, ph: 2.2 },
    { ox: 0.43, hh: 0.36, ww: 0.22, ph: 3.1 },
  ];

  // Separate irregular tongues create one broad flame instead of petals/drops.
  for (const f of tongues) {
    const wave = Math.sin(tt * 11 + f.ph) * 0.055 + Math.sin(tt * 5.3 + f.ph * 2) * 0.035;
    const fh = H * f.hh * (0.92 + wave) * (0.72 + 0.28 * settle);
    const fw = w * f.ww * (0.86 + 0.16 * attack);
    const bx = cx + f.ox * w + sway * (0.45 + Math.abs(f.ox));
    const tipX = bx + Math.sin(tt * 7.5 + f.ph) * w * (0.035 + 0.025 * attack);
    const tipY = base - fh;
    const g = ctx.createLinearGradient(bx, base, tipX, tipY);
    g.addColorStop(0, "#ff6a0a");
    g.addColorStop(0.22, "#ff9d19");
    g.addColorStop(0.5, "#ffc44f");
    g.addColorStop(0.78, "#ffe6a0");
    g.addColorStop(1, `rgba(255,255,235,${0.68 + 0.25 * attack})`);

    ctx.globalAlpha = 0.82;
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(bx - fw * 0.58, base);
    ctx.bezierCurveTo(bx - fw * 0.82, base - fh * 0.25, bx - fw * 0.42, tipY + fh * 0.28, tipX, tipY);
    ctx.bezierCurveTo(tipX + fw * 0.44, tipY + fh * 0.3, bx + fw * 0.78, base - fh * 0.22, bx + fw * 0.58, base);
    ctx.closePath();
    ctx.fill();
  }

  // Ядро живёт дольше вспышки: сначала белое и компактное, затем расширяется.
  const coreX = cx + sway * 0.5;
  const coreY = base - H * (0.2 + 0.08 * coreExpand);
  const coreW = w * (0.16 + 0.23 * coreExpand);
  const coreH = H * (0.22 + 0.34 * coreExpand);
  const core = ctx.createRadialGradient(coreX, coreY, 0, coreX, coreY, Math.max(coreW, coreH));
  const white = 0.42 + 0.58 * hit;
  core.addColorStop(0, `rgba(255,255,255,${0.98 * coreLife})`);
  core.addColorStop(0.16, `rgba(255,255,242,${0.94 * coreLife})`);
  core.addColorStop(0.38, `rgba(255,${Math.round(232 + 20 * white)},${Math.round(142 + 88 * white)},${0.78 * coreLife})`);
  core.addColorStop(0.7, `rgba(255,174,32,${0.42 * settle})`);
  core.addColorStop(1, "rgba(255,80,10,0)");
  ctx.globalAlpha = 0.94;
  ctx.fillStyle = core;
  ctx.beginPath();
  ctx.ellipse(coreX, coreY, coreW, coreH, 0, 0, TAU);
  ctx.fill();

  // Умеренный засвет от того же нижнего ядра: фон клетки остаётся видимым.
  if (tt < 0.1) {
    const burstT = clamp01(tt / 0.045);
    const burstRadius = Math.max(coreW, coreH)
      * (1 + 3.4 * easeOutCubic(burstT));
    const burstFade = 0.42 * (1 - 0.45 * clamp01(tt / 0.1));
    const burst = ctx.createRadialGradient(coreX, coreY, 0, coreX, coreY, burstRadius);
    burst.addColorStop(0, `rgba(255,255,255,${0.54 * burstFade})`);
    burst.addColorStop(0.22, `rgba(255,255,242,${0.42 * burstFade})`);
    burst.addColorStop(0.52, `rgba(255,241,190,${0.24 * burstFade})`);
    burst.addColorStop(0.78, `rgba(255,218,120,${0.1 * burstFade})`);
    burst.addColorStop(1, "rgba(255,190,70,0)");
    ctx.globalAlpha = 1;
    ctx.fillStyle = burst;
    ctx.beginPath();
    ctx.arc(coreX, coreY, burstRadius, 0, TAU);
    ctx.fill();
  }

  if (hit > 0.08) {
    for (let i = 0; i < 9; i++) {
      const seed = i * 1.618 + 0.4;
      const sp = (tt * (1.1 + (i % 4) * 0.19) + i * 0.113) % 1;
      const fade = hit * Math.sin(sp * Math.PI);
      const sx = cx + (i - 4) * w * 0.095 + Math.sin(tt * (7 + i) + seed) * w * 0.08;
      const sy = base - H * (0.66 + sp * 0.5);
      const sz = Math.max(0.7, Math.min(w, h) * (0.008 + (i % 3) * 0.003));
      ctx.globalAlpha = 0.78 * fade;
      ctx.fillStyle = i % 3 === 0 ? "#fffde8" : "#ffd15f";
      ctx.beginPath();
      ctx.moveTo(sx, sy - sz * 2.1);
      ctx.lineTo(sx + sz * 0.7, sy);
      ctx.lineTo(sx, sy + sz * 1.4);
      ctx.lineTo(sx - sz * 0.7, sy);
      ctx.closePath();
      ctx.fill();
    }
    for (let i = 0; i < 3; i++) {
      const sp = (tt * (0.38 + i * 0.1) + i * 0.31) % 1;
      const sx = cx + Math.sin(tt * 2.8 + i * 2.1) * w * 0.22;
      const sy = y + h * (0.16 + sp * 0.32);
      ctx.globalAlpha = 0.12 * hit * (1 - sp);
      ctx.strokeStyle = "#fff0cf";
      ctx.lineWidth = Math.max(1, w * 0.018);
      ctx.beginPath();
      ctx.moveTo(sx, sy + h * 0.1);
      ctx.bezierCurveTo(sx - w * 0.12, sy, sx + w * 0.12, sy - h * 0.08, sx, sy - h * 0.18);
      ctx.stroke();
    }
  }

  ctx.restore();
}

export function drawFxBadge(ctx, x, y, w, h, fxId, strings) {
  const cx = x + w / 2;
  const cy = y + h / 2;
  const r = Math.min(w, h);
  ctx.save();
  if (fxId === "pulse") {
    const g = ctx.createRadialGradient(cx, cy, 1, cx, cy, r * 0.42);
    g.addColorStop(0, "rgba(255, 245, 250, 0.82)");
    g.addColorStop(0.28, "rgba(255, 120, 150, 0.42)");
    g.addColorStop(1, "rgba(255, 80, 110, 0)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.42, 0, Math.PI * 2);
    ctx.fill();
    for (let i = 0; i < 3; i++) {
      ctx.strokeStyle = i === 0 ? "rgba(255, 75, 115, 0.95)" : "rgba(255, 155, 180, 0.7)";
      ctx.lineWidth = Math.max(1.2, w * (i === 0 ? 0.055 : 0.035));
      ctx.beginPath();
      ctx.arc(cx, cy, r * (0.18 + i * 0.105), 0, Math.PI * 2);
      ctx.stroke();
    }
  } else if (fxId === "ember") {
    // статика ≈ после вспышки
    drawEmber(ctx, x, y, w, h, 0.35);
  } else if (fxId === "bloom") {
    const g = ctx.createRadialGradient(cx, cy, 1, cx, cy, r * 0.52);
    g.addColorStop(0, "rgba(240, 220, 255, 0.75)");
    g.addColorStop(0.4, "rgba(180, 140, 255, 0.4)");
    g.addColorStop(1, "rgba(180, 140, 255, 0)");
    ctx.fillStyle = g;
    ctx.fillRect(x, y, w, h);
  } else if (fxId === "strings") {
    const nums = Array.isArray(strings) && strings.length ? strings : [1];
    const label = nums.join("·");
    ctx.fillStyle = "rgba(245, 252, 255, 0.9)";
    const bw = Math.min(w - 4, Math.max(14, label.length * 7 + 8));
    const bh = Math.min(h - 4, 14);
    const bx = cx - bw / 2;
    const by = cy - bh / 2;
    ctx.beginPath();
    const rr = 4;
    ctx.moveTo(bx + rr, by);
    ctx.arcTo(bx + bw, by, bx + bw, by + bh, rr);
    ctx.arcTo(bx + bw, by + bh, bx, by + bh, rr);
    ctx.arcTo(bx, by + bh, bx, by, rr);
    ctx.arcTo(bx, by, bx + bw, by, rr);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = "#0b3a4a";
    ctx.font = `500 ${Math.max(9, Math.min(12, w * 0.32))}px system-ui,sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(label, cx, cy + 0.5);
  }
  ctx.restore();
}

/** Длительность одноразовой вспышки. После неё эффект не запускается снова. */
export function fxAnimDur(fxId) {
  if (fxId === "bloom") return 0.7;
  if (fxId === "ember") return 1;
  if (fxId === "strings") return 0.7;
  return 0.65;
}

export function drawFxAnimated(opts) {
  const { ctx, x, y, w, h, fxId, t, chordColor } = opts;
  const cx = x + w / 2;
  const cy = y + h / 2;
  const dur = fxAnimDur(fxId);
  // loop: false — экспорт. Время больше длительности не начинает удар заново.
  const loop = opts.loop !== false;
  if (t < 0) return;
  // Конец вспышки — тишина. Остаток по модулю снова давал бы удар с нуля.
  if (!loop && t >= dur) return;
  const tt = t > dur ? t % dur : t;
  const u = tt / dur;
  const hit = beatHit(u); // общий «удар бита» для всех FX

  if (fxId === "pulse") {
    // Удар: вспышка → 5 колец + искры по касательной
    const a = hit;
    const R = Math.min(w, h);
    ctx.save();
    const flash = ctx.createRadialGradient(cx, cy, 0, cx, cy, R * (0.6 + 0.5 * hit));
    flash.addColorStop(0, `rgba(255, 255, 255, ${0.9 * a})`);
    flash.addColorStop(0.15, `rgba(255, 120, 160, ${0.7 * a})`);
    flash.addColorStop(0.4, `rgba(255, 60, 100, ${0.4 * a})`);
    flash.addColorStop(0.7, `rgba(255, 30, 70, ${0.15 * a})`);
    flash.addColorStop(1, "rgba(255, 20, 50, 0)");
    ctx.fillStyle = flash;
    ctx.beginPath();
    ctx.arc(cx, cy, R * (0.55 + 0.5 * hit), 0, Math.PI * 2);
    ctx.fill();

    for (let ring = 0; ring < 5; ring++) {
      const ru = clamp01(u - ring * 0.055);
      if (ru <= 0 && ring > 0) continue;
      const ra = beatHit(ru) * (0.95 - ring * 0.12);
      const r = R * (0.1 + (0.5 + ring * 0.16) * easeOutCubic(Math.max(ru, 0.001)));
      ctx.globalAlpha = Math.max(0, ra);
      ctx.strokeStyle = ring === 0
        ? "#ff3d66"
        : ring < 3
          ? `rgba(255, ${140 + ring * 20}, ${170 + ring * 10}, 0.95)`
          : "rgba(255, 200, 210, 0.75)";
      ctx.lineWidth = Math.max(1.4, w * 0.085) * (1 - ru * 0.55) * (1 - ring * 0.08);
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();
      // пунктирное вторичное кольцо
      if (ring < 3 && ra > 0.2) {
        ctx.globalAlpha = ra * 0.35;
        ctx.setLineDash([Math.max(2, w * 0.06), Math.max(3, w * 0.08)]);
        ctx.beginPath();
        ctx.arc(cx, cy, r * 1.08, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }

    // Искры на атаке
    if (hit > 0.25) {
      for (let i = 0; i < 8; i++) {
        const ang = (i / 8) * Math.PI * 2 + u * 2.5;
        const dist = R * (0.2 + 0.55 * easeOutCubic(1 - hit));
        const px = cx + Math.cos(ang) * dist;
        const py = cy + Math.sin(ang) * dist;
        ctx.globalAlpha = hit * (0.5 + 0.5 * Math.sin(i + u * 8));
        ctx.fillStyle = i % 2 ? "#fff" : "#ffb0c0";
        ctx.beginPath();
        ctx.arc(px, py, Math.max(0.8, R * 0.035 * hit), 0, Math.PI * 2);
        ctx.fill();
      }
    }

    ctx.globalAlpha = 1;
    const core = ctx.createRadialGradient(cx, cy, 0, cx, cy, R * 0.42);
    core.addColorStop(0, `rgba(255, 255, 255, ${0.95 * a})`);
    core.addColorStop(0.3, `rgba(255, 140, 170, ${0.65 * a})`);
    core.addColorStop(0.65, `rgba(255, 70, 110, ${0.35 * a})`);
    core.addColorStop(1, "rgba(255, 50, 80, 0)");
    ctx.fillStyle = core;
    ctx.beginPath();
    ctx.arc(cx, cy, R * 0.38 * (0.85 + 0.25 * hit), 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return;
  }

  if (fxId === "ember") {
    drawEmber(ctx, x, y, w, h, tt);
    return;
  }

  if (fxId === "bloom") {
    const col = chordColor || "#b48cff";
    const a = hit * 0.95;
    const bloom = easeOutCubic(hit);
    const r = Math.min(w, h) * (0.18 + 0.9 * bloom);
    ctx.save();

    // Внешняя дымка
    let g = ctx.createRadialGradient(cx, cy, 1, cx, cy, r * 1.45);
    g.addColorStop(0, hexAlpha(col, 0.28 * a));
    g.addColorStop(0.45, hexAlpha(col, 0.12 * a));
    g.addColorStop(1, hexAlpha(col, 0));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(cx, cy, r * 1.45, 0, Math.PI * 2);
    ctx.fill();

    // Два слоя лепестков (сдвиг по фазе)
    for (let layer = 0; layer < 2; layer++) {
      const petals = 8;
      const lag = layer * 0.12;
      const la = a * (layer === 0 ? 0.55 : 0.35) * (0.5 + 0.5 * bloom);
      ctx.globalAlpha = la;
      for (let i = 0; i < petals; i++) {
        const ang = (i / petals) * Math.PI * 2 + u * (0.25 + layer * 0.1) + lag;
        const pr = r * (0.75 + layer * 0.2);
        const ox = cx + Math.cos(ang) * pr * (0.28 + layer * 0.08);
        const oy = cy + Math.sin(ang) * pr * (0.28 + layer * 0.08);
        ctx.fillStyle = hexAlpha(col, 0.45 - layer * 0.1);
        ctx.beginPath();
        ctx.ellipse(ox, oy, pr * (0.16 + layer * 0.04), pr * (0.42 + layer * 0.08), ang, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    ctx.globalAlpha = 1;
    g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
    g.addColorStop(0, `rgba(255,255,255,${0.65 * a})`);
    g.addColorStop(0.18, hexAlpha(col, 0.85 * a));
    g.addColorStop(0.45, hexAlpha(col, 0.4 * a));
    g.addColorStop(0.75, hexAlpha(col, 0.15 * a));
    g.addColorStop(1, hexAlpha(col, 0));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();

    // Двойное кольцо
    ctx.globalAlpha = a * 0.7;
    ctx.strokeStyle = hexAlpha(col, 0.9);
    ctx.lineWidth = Math.max(1.2, w * 0.04);
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.48, 0, Math.PI * 2);
    ctx.stroke();
    ctx.globalAlpha = a * 0.35;
    ctx.lineWidth = Math.max(1, w * 0.025);
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.68, 0, Math.PI * 2);
    ctx.stroke();

    // Блики на атаке
    if (hit > 0.3) {
      for (let i = 0; i < 6; i++) {
        const ang = (i / 6) * Math.PI * 2 + u;
        const px = cx + Math.cos(ang) * r * 0.35;
        const py = cy + Math.sin(ang) * r * 0.35;
        ctx.globalAlpha = hit * 0.55;
        ctx.fillStyle = "#fff";
        ctx.beginPath();
        ctx.arc(px, py, Math.max(0.7, r * 0.04), 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
    return;
  }

  if (fxId === "strings") {
    // Вспышка + 6 «струн» с фазовым шиммером и бегущими искрами
    const a = 0.22 + 0.78 * hit;
    const R = Math.min(w, h);
    ctx.save();
    if (hit > 0.15) {
      const flash = ctx.createRadialGradient(cx, cy, 0, cx, cy, R * 0.85);
      flash.addColorStop(0, `rgba(220, 250, 255, ${0.55 * hit})`);
      flash.addColorStop(0.45, `rgba(100, 210, 240, ${0.22 * hit})`);
      flash.addColorStop(1, "rgba(80, 210, 255, 0)");
      ctx.fillStyle = flash;
      ctx.fillRect(x - 1, y - 1, w + 2, h + 2);
    }
    ctx.strokeStyle = `rgba(120, 225, 245, ${0.4 + 0.55 * hit})`;
    ctx.lineWidth = Math.max(1.2, w * 0.04) * (1 + 0.35 * hit);
    const inset = 2.5;
    ctx.strokeRect(x + inset, y + inset, w - inset * 2, h - inset * 2);

    const nStr = 6;
    for (let i = 0; i < nStr; i++) {
      const lx = x + w * (0.18 + i * 0.13);
      const thick = i / (nStr - 1);
      const wobAmp = (0.5 + 1.8 * hit) * (0.7 + thick * 0.5);
      ctx.strokeStyle = `rgba(${140 + thick * 40}, ${230}, 255, ${0.18 + 0.35 * a * (0.6 + thick * 0.4)})`;
      ctx.lineWidth = Math.max(0.7, w * (0.012 + thick * 0.018));
      ctx.beginPath();
      const segs = 12;
      for (let s = 0; s <= segs; s++) {
        const v = s / segs;
        const yy = y + 4 + v * (h - 8);
        const wob = Math.sin(u * Math.PI * 2 * (1.2 + thick) + i * 1.1 + v * 4) * wobAmp
          * Math.sin(Math.PI * v);
        if (s === 0) ctx.moveTo(lx + wob, yy);
        else ctx.lineTo(lx + wob, yy);
      }
      ctx.stroke();

      // бегущая искра по струне
      if (hit > 0.1) {
        const sp = (u * 1.4 + i * 0.13) % 1;
        const sy = y + 4 + easeInOutSine(sp) * (h - 8);
        const sx = lx + Math.sin(u * 8 + i) * wobAmp * 0.4;
        ctx.globalAlpha = a * (0.4 + 0.6 * hit) * Math.sin(sp * Math.PI);
        ctx.fillStyle = "#e8fbff";
        ctx.beginPath();
        ctx.arc(sx, sy, Math.max(1, w * 0.028), 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;
      }
    }
    ctx.restore();
  }
}

export function drawFxMarksForBar(ctx, {
  bar, top, gutter, cellW, countH, strumH, fxByStep,
}) {
  const list = (fxByStep || []).filter((f) => f.bar === bar);
  for (const f of list) {
    const x = gutter + f.step * cellW;
    const y = top + countH;
    drawFxBadge(ctx, x + 2, y + 2, cellW - 4, strumH - 4, f.fxId, f.strings);
  }
}
