import {
  MAJOR_SHOWN,
  MAJOR_ALT,
  MINOR_SHOWN,
  MINOR_ALT,
  FIFTHS_PC,
  name,
  functionNumber,
} from "./theory.js";

const I_COLOR = "#b7e04a";
const REL_COLOR = "#8fbf4a";
const IV_COLOR = "#c6e377";
const V_COLOR = "#f5a54a";
const PLAYED = "#e8f3ff";
const LINE = "#222222";
const TEXT = "#111111";
const MUTE = "#555555";

/** Margin for top ♭/♯ outside the ring. */
const PAD = 52;

export class CircleOfFifths {
  constructor(canvas, { onChordTap, onCenterTap } = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.onChordTap = onChordTap || (() => {});
    this.onCenterTap = onCenterTap || (() => {});
    this.selected = 0;
    this.selectedMinor = true;
    this.played = new Array(12).fill(0);
    this._bind();
    this.resize();
  }

  /** Keep bitmap sharp and sized to the visible card (avoids blank/tiny canvas). */
  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cssW = this.canvas.clientWidth || this.canvas.parentElement?.clientWidth || 360;
    this.canvas.width = Math.round(cssW * dpr);
    this.canvas.height = Math.round(cssW * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.canvas.style.width = "100%";
    this.canvas.style.height = "auto";
    this._cssSize = cssW;
    this.draw();
  }

  setSelected(fifths, minor) {
    this.selected = ((fifths % 12) + 12) % 12;
    this.selectedMinor = !!minor;
    this.draw();
  }

  setPlayed(hist) {
    if (!hist) return;
    for (let i = 0; i < 12; i++) this.played[i] = hist[i] || 0;
    this.draw();
  }

  _size() {
    return this._cssSize || this.canvas.clientWidth || 360;
  }

  _radius() {
    return this._size() / 2 - PAD;
  }

  _bind() {
    this.canvas.addEventListener("pointerup", (e) => {
      if (e.button != null && e.button !== 0) return;
      const rect = this.canvas.getBoundingClientRect();
      const size = this._size();
      const x = ((e.clientX - rect.left) / Math.max(1, rect.width)) * size;
      const y = ((e.clientY - rect.top) / Math.max(1, rect.height)) * size;
      this._hit(x, y);
    });
    window.addEventListener("resize", () => this.resize());
  }

  _hit(x, y) {
    const size = this._size();
    const cx = size / 2;
    const cy = size / 2;
    const r = this._radius();
    const dx = x - cx;
    const dy = y - cy;
    const dist = Math.hypot(dx, dy);
    const holeR = r * 0.28;
    const mid = r * 0.62;
    if (dist <= holeR) {
      this.onCenterTap();
      return;
    }
    if (dist > r) return;
    this.onChordTap(this._indexAt(dx, dy), dist < mid);
  }

  _indexAt(dx, dy) {
    let a = (Math.atan2(dy, dx) * 180) / Math.PI;
    let rel = a - -90 + 15;
    while (rel < 0) rel += 360;
    while (rel >= 360) rel -= 360;
    return Math.floor(rel / 30) % 12;
  }

  draw() {
    const ctx = this.ctx;
    if (!this._cssSize) {
      this.resize();
      return;
    }
    const size = this._size();
    const cx = size / 2;
    const cy = size / 2;
    const r = this._radius();
    ctx.clearRect(0, 0, size, size);

    const mid = r * 0.62;
    const holeR = r * 0.28;

    for (let i = 0; i < 12; i++) {
      const start = ((-90 + i * 30 - 15) * Math.PI) / 180;
      const end = start + (30 * Math.PI) / 180;
      const fnMaj = functionNumber(this.selected, this.selectedMinor, i, false);
      const fnMin = functionNumber(this.selected, this.selectedMinor, i, true);
      this._slice(cx, cy, mid, r, start, end, this._color(fnMaj, false, FIFTHS_PC[i]));
      this._slice(cx, cy, holeR, mid, start, end, this._color(fnMin, true, (FIFTHS_PC[i] + 9) % 12));
    }

    ctx.strokeStyle = LINE;
    ctx.lineWidth = 3;
    for (const rad of [r, mid, holeR]) {
      ctx.beginPath();
      ctx.arc(cx, cy, rad, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.textAlign = "center";
    ctx.textBaseline = "middle";

    // ♭ on F|C boundary, ♯ on C|G boundary — outside ring (reference)
    const outR = r + 28;
    const flatAng = ((-105) * Math.PI) / 180;
    const sharpAng = ((-75) * Math.PI) / 180;
    ctx.fillStyle = TEXT;
    ctx.font = "bold 32px Outfit, sans-serif";
    ctx.fillText("♭", cx + Math.cos(flatAng) * outR, cy + Math.sin(flatAng) * outR);
    ctx.fillText("♯", cx + Math.cos(sharpAng) * outR, cy + Math.sin(sharpAng) * outR);

    for (let i = 0; i < 12; i++) {
      const ang = ((-90 + i * 30) * Math.PI) / 180;
      const cos = Math.cos(ang);
      const sin = Math.sin(ang);

      ctx.fillStyle = TEXT;
      const alt = MAJOR_ALT[i];
      if (alt) {
        ctx.font = "bold 27px Outfit, sans-serif";
        ctx.fillText(MAJOR_SHOWN[i], cx + cos * r * 0.84, cy + sin * r * 0.84 - 9);
        ctx.fillStyle = MUTE;
        ctx.font = "17px Outfit, sans-serif";
        ctx.fillText(alt, cx + cos * r * 0.84, cy + sin * r * 0.84 + 13);
        ctx.fillStyle = TEXT;
      } else {
        ctx.font = "bold 32px Outfit, sans-serif";
        ctx.fillText(MAJOR_SHOWN[i], cx + cos * r * 0.82, cy + sin * r * 0.82);
      }

      const malt = MINOR_ALT[i];
      if (malt) {
        ctx.font = "bold 21px Outfit, sans-serif";
        ctx.fillText(MINOR_SHOWN[i], cx + cos * r * 0.45, cy + sin * r * 0.45 - 8);
        ctx.fillStyle = MUTE;
        ctx.font = "15px Outfit, sans-serif";
        ctx.fillText(malt, cx + cos * r * 0.45, cy + sin * r * 0.45 + 11);
        ctx.fillStyle = TEXT;
      } else {
        ctx.font = "bold 23px Outfit, sans-serif";
        ctx.fillText(MINOR_SHOWN[i], cx + cos * r * 0.45, cy + sin * r * 0.45);
      }

      const fnMaj = functionNumber(this.selected, this.selectedMinor, i, false);
      if (fnMaj > 0) {
        ctx.font = "17px Outfit, sans-serif";
        ctx.fillText(String(fnMaj), cx + cos * r * 0.68, cy + sin * r * 0.68);
      }
      const fnMin = functionNumber(this.selected, this.selectedMinor, i, true);
      if (fnMin > 0) {
        ctx.font = "17px Outfit, sans-serif";
        ctx.fillText(String(fnMin), cx + cos * r * 0.34, cy + sin * r * 0.34);
      }
    }

    ctx.fillStyle = "#fafafa";
    ctx.beginPath();
    ctx.arc(cx, cy, holeR - 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = TEXT;
    ctx.font = "bold 28px Outfit, sans-serif";
    ctx.fillText(name(this.selected, this.selectedMinor), cx, cy);
  }

  _slice(cx, cy, r0, r1, a0, a1, color) {
    const ctx = this.ctx;
    ctx.beginPath();
    ctx.arc(cx, cy, r1, a0, a1);
    ctx.arc(cx, cy, r0, a1, a0, true);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
    ctx.strokeStyle = LINE;
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }

  _color(fn, inner, pc) {
    if (fn === 1) return inner ? REL_COLOR : I_COLOR;
    if (fn === 3 || fn === 6 || fn === 4) return inner ? REL_COLOR : IV_COLOR;
    if (fn === 5 || fn === 7) return V_COLOR;
    if (this.played[pc] > 0.18) return PLAYED;
    return inner ? "#f7f7f7" : "#ffffff";
  }
}
