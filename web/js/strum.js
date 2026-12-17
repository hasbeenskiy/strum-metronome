import { isSounding, cycleStep, chordAtStep, colorForRoman, toggleMuteStep, flipStrokeDirection, isArpeggioStep, isPairStep, isPalmStep, stripPair, togglePairStep, togglePalmStep, withPair } from "./theory.js?v=ux30";

export const GUTTER = 78;
export const COUNT_H = 22;
export const STRUM_H = 34;
export const BLOCK_GAP = 4;
export const VISIBLE_BARS = 4;
/** Мин. ширина ячейки; при 32-х сетка шире экрана → горизонтальный скролл. */
const MIN_CELL_W = 16;
const PLUS_R = 7;

/** Ужимает подпись аккорда в ширину колонки. ctx.font уже выставлен. */
function fitCanvasLabel(ctx, text, maxW) {
  const raw = String(text || "");
  if (ctx.measureText(raw).width <= maxW) return raw;
  const ell = "…";
  let lo = 0;
  let hi = raw.length;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (ctx.measureText(raw.slice(0, mid) + ell).width <= maxW) lo = mid;
    else hi = mid - 1;
  }
  return lo ? raw.slice(0, lo) + ell : ell;
}

/**
 * UG-style board with stacked clickable chords per bar.
 * Select chord → 1st click start, 2nd click end (next in list starts there).
 */
export class StrumGrid {
  constructor(canvas, {
    onPatternChanged,
    onInsertAt,
    onSelectEvent,
    onHoldEvent,
    onRangeClick,
    onStrokeOptions,
    onCycleStep,
    onSeekPlay,
  } = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.onPatternChanged = onPatternChanged || (() => {});
    this.onInsertAt = onInsertAt || (() => {});
    this.onSelectEvent = onSelectEvent || (() => {});
    this.onHoldEvent = onHoldEvent || (() => {});
    this.onRangeClick = onRangeClick || (() => {});
    this.onStrokeOptions = onStrokeOptions || (() => {});
    this.onCycleStep = onCycleStep || null;
    this.onSeekPlay = onSeekPlay || null;
    this.pattern = "DUDUDUDU";
    this.barPatterns = null;
    this.volumeFill = false;
    this.volumeAt = null;
    this.volumeColor = "#1f6f5b";
    this.beats = 4;
    this.subdiv = 2;
    this.events = [{ at: 0, chord: "—" }];
    this.barCount = 1;
    this.romans = {};
    this.showRomans = false;
    this.activeIndex = -1;
    this.activeBar = 0;
    this.playingAt = -1;
    this.windowStart = 0;
    this.jointEdit = false;
    this.editStrokes = false;
    this.strokeEditsBlocked = null;
    this.expanded = false;
    /** Подсветка текущего аккорда при игре (как при выборе). */
    this.highlightPlaying = true;
    /** При игре заливка всех диапазонов аккордов своими цветами сразу. */
    this.showAllChordFills = false;
    /** Автоскролл к активному такту; гасится после вертикального user-scroll. */
    this.followPlaying = true;
    this._progScroll = false;
    this._followScrollEl = null;
    this._followLastTop = 0;
    this._followTouchY0 = null;
    this.selectedAt = -1;
    this.pendingStart = -1;
    this._labelHits = [];
    this._bind();
    this._resize();
    this.draw();
  }

  setFollowPlaying(on) {
    this.followPlaying = !!on;
  }

  setJointEdit(on) {
    this.jointEdit = !!on;
    this.draw();
  }

  setExpanded(on) {
    this.expanded = !!on;
    this.windowStart = 0;
    this._resize();
    this.draw();
    if (this.expanded) this.scrollActiveIntoView();
  }

  /** Always draw all bars; viewport height is CSS scroll on the parent. */
  visibleCount() {
    return Math.max(1, this.barCount);
  }

  setSelected(at) {
    this.selectedAt = at == null ? -1 : at;
    if (this.selectedAt < 0) this.pendingStart = -1;
    this.draw();
  }

  setRangeDraft(startAt) {
    this.pendingStart = startAt == null ? -1 : startAt;
    this.draw();
  }

  clearRangeDraft() {
    this.pendingStart = -1;
    this.draw();
  }

  setGrid(beats, subdiv, pattern, { barPatterns } = {}) {
    this.beats = Math.max(2, beats);
    this.subdiv = subdiv;
    this.pattern = pattern;
    this.barPatterns = Array.isArray(barPatterns) && barPatterns.length ? barPatterns : null;
    this._resize();
    this.draw();
  }

  patternForBar(bar) {
    if (this.barPatterns?.length) {
      const i = ((bar % this.barPatterns.length) + this.barPatterns.length) % this.barPatterns.length;
      return this.barPatterns[i] || this.pattern;
    }
    return this.pattern;
  }

  setTimeline({ events, barCount, romans, showRomans } = {}) {
    this.events = events?.length ? events : [{ at: 0, chord: "—" }];
    this.barCount = Math.max(1, barCount | 0);
    this.romans = romans || {};
    if (showRomans != null) this.showRomans = !!showRomans;
    if (this.activeBar >= this.barCount) this.activeBar = 0;
    if (this.selectedAt >= 0 && !this.events.some((e) => e.at === this.selectedAt)) {
      this.selectedAt = -1;
    }
    this._fitWindow();
    this._resize();
    this.draw();
  }

  setShowRomans(on) {
    this.showRomans = !!on;
    this.draw();
  }

  setActive(index, bar = 0) {
    this.activeIndex = index;
    this.activeBar = Math.max(0, Math.min(bar, Math.max(0, this.barCount - 1)));
    if (index < 0) {
      this.playingAt = -1;
    } else {
      const abs = this.activeBar * this.stepsPerBar() + index;
      this.playingAt = this._eventAtOrBefore(abs);
    }
    this._fitWindow();
    this.draw();
    this.scrollActiveIntoView();
  }

  stepsPerBar() {
    return Math.max(1, this.pattern.length);
  }

  loopSteps() {
    return this.barCount * this.stepsPerBar();
  }

  _fitWindow() {
    this.windowStart = 0;
  }

  _blockH() {
    return COUNT_H + STRUM_H + BLOCK_GAP;
  }

  /** Раскладка долей. «Пара» живёт внутри своей клетки и сетку не сдвигает. */
  _layout(width) {
    const spb = Math.max(1, this.stepsPerBar());
    const usable = Math.max(8, width - GUTTER - 8);
    const cellW = usable / spb;
    return { spb, cellW, lead: 0, origin: GUTTER };
  }

  _contentWidth() {
    const parentW = this.canvas.parentElement?.clientWidth || 360;
    const spb = Math.max(1, this.stepsPerBar());
    const need = GUTTER + 8 + spb * MIN_CELL_W;
    return Math.max(parentW, need);
  }

  _resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cssW = this._contentWidth();
    const rows = this.visibleCount();
    const cssH = rows * this._blockH() + 4;
    this.canvas.width = Math.round(cssW * dpr);
    this.canvas.height = Math.round(cssH * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.canvas.style.width = `${cssW}px`;
    this.canvas.style.height = `${cssH}px`;
  }

  /**
   * Привязка скролл-контейнера: вертикальный user-scroll гасит followPlaying.
   * Программный scrollActiveIntoView не считается пользовательским.
   */
  bindFollowScroll(scroller) {
    if (!scroller || scroller === this._followScrollEl) return;
    this._followScrollEl = scroller;
    this._followLastTop = scroller.scrollTop | 0;
    const THRESH = 10;
    scroller.addEventListener("wheel", (e) => {
      if (e.deltaY) this.followPlaying = false;
    }, { passive: true });
    scroller.addEventListener("touchstart", (e) => {
      this._followTouchY0 = e.touches[0] ? e.touches[0].clientY : null;
    }, { passive: true });
    scroller.addEventListener("touchmove", (e) => {
      if (this._followTouchY0 == null || !e.touches[0]) return;
      if (Math.abs(e.touches[0].clientY - this._followTouchY0) >= THRESH) {
        this.followPlaying = false;
        this._followTouchY0 = null;
      }
    }, { passive: true });
    scroller.addEventListener("touchend", () => { this._followTouchY0 = null; }, { passive: true });
    scroller.addEventListener("touchcancel", () => { this._followTouchY0 = null; }, { passive: true });
    scroller.addEventListener("scroll", () => {
      const top = scroller.scrollTop | 0;
      if (this._progScroll) {
        this._followLastTop = top;
        return;
      }
      if (top !== this._followLastTop) this.followPlaying = false;
      this._followLastTop = top;
    }, { passive: true });
  }

  /** Scroll parent so the active bar stays in view. */
  scrollActiveIntoView() {
    if (!this.followPlaying) return;
    const parent = this.canvas.parentElement;
    if (!parent || parent.clientHeight <= 0) return;
    const top = this.activeBar * this._blockH();
    const bottom = top + this._blockH();
    let next = parent.scrollTop;
    if (top < parent.scrollTop) next = top;
    else if (bottom > parent.scrollTop + parent.clientHeight) next = bottom - parent.clientHeight;
    if (next === parent.scrollTop) return;
    this._progScroll = true;
    parent.scrollTop = next;
    this._followLastTop = parent.scrollTop | 0;
    requestAnimationFrame(() => {
      this._progScroll = false;
      this._followLastTop = parent.scrollTop | 0;
    });
  }

  _clearHold() {
    if (this._holdTimer != null) {
      clearTimeout(this._holdTimer);
      this._holdTimer = null;
    }
  }

  setStepChar(bar, step, ch) {
    const barI = bar | 0;
    const cur = this.patternForBar(barI);
    const chars = cur.split("");
    if (step < 0 || step >= chars.length) return;
    chars[step] = ch;
    const next = chars.join("");
    // Не писать в массив тактов до колбэка: это тот же массив, что у состояния,
    // и общий ритм тогда не видит, какая доля изменилась.
    this.onPatternChanged(next, barI);
  }

  applyStrokeMute(bar, step) {
    const cur = this.patternForBar(bar | 0);
    const ch = cur[step] || "-";
    this.setStepChar(bar, step, toggleMuteStep(ch));
  }

  applyStrokePalm(bar, step) {
    const cur = this.patternForBar(bar | 0);
    const ch = cur[step] || "-";
    this.setStepChar(bar, step, togglePalmStep(ch));
  }

  applyStrokeFlip(bar, step) {
    const cur = this.patternForBar(bar | 0);
    const ch = cur[step] || "-";
    const next = flipStrokeDirection(ch);
    if (next === ch) return;
    this.setStepChar(bar, step, next);
  }

  /**
   * «:» — флаг пары поверх того же удара. «~» — арпеджиато слева от стрелки.
   * Направление, глушение и вторая опция не сбрасываются.
   */
  applyStrokeSpecial(bar, step, code) {
    const cur = this.patternForBar(bar | 0);
    const ch = cur[step] || "-";
    if (code === ":") {
      this.setStepChar(bar, step, togglePairStep(ch));
      return;
    }
    if (code !== "~") return;
    const pair = isPairStep(ch);
    const base = stripPair(ch);
    const off = { W: "D", w: "U", V: "M", v: "m", "~": "D" };
    const on = { D: "W", U: "w", M: "V", m: "v", "-": "W", H: "W", h: "w" };
    const next = off[base] || on[base];
    if (!next || next === base) return;
    this.setStepChar(bar, step, withPair(next, pair));
  }

  _bind() {
    this._holdTimer = null;
    this._holdFired = false;
    this._holdStroke = null;
    this._holdOrigin = null;
    this._holdPointerId = null;

    this.canvas.addEventListener("pointerdown", (e) => {
      // FX-режим: правки аккордов/ударов выключены (effects-mode ловит в capture)
      if (this.fxEditMode) return;
      if (e.button != null && e.button !== 0) return;
      this._holdFired = false;
      this._holdStroke = null;
      this._holdOrigin = null;
      this._holdPointerId = null;
      this._clearHold();
      const rect = this.canvas.getBoundingClientRect();
      const hit = this._hit(e.clientX - rect.left, e.clientY - rect.top, rect.width);
      if (!hit) return;

      // В развороте удары не правятся — только seek (на pointerup)
      if (this.expanded && (hit.type === "step" || hit.type === "label" || hit.type === "event")) {
        return;
      }

      // Удержание ячейки → меню опций и в «Ударах», и в «Выделении».
      // Короткий тап в «Выделении» по-прежнему двигает конец диапазона.
      if (hit.type === "step") {
        if (this.strokeEditsBlocked?.()) return;
        if (this.editStrokes && this.canvas.setPointerCapture) {
          try { this.canvas.setPointerCapture(e.pointerId); } catch { /* ignore */ }
        }
        this._holdOrigin = { x: e.clientX, y: e.clientY };
        this._holdPointerId = e.pointerId;
        this._holdStroke = {
          bar: hit.bar | 0,
          step: hit.step | 0,
          clientX: e.clientX,
          clientY: e.clientY,
        };
        this._holdTimer = setTimeout(() => {
          this._holdTimer = null;
          this._holdFired = true;
          const s = this._holdStroke;
          if (!s) return;
          const pat = this.patternForBar(s.bar);
          this.onStrokeOptions({
            bar: s.bar,
            step: s.step,
            char: pat[s.step] || "-",
            clientX: s.clientX,
            clientY: s.clientY,
            anchor: this._cellClientBox(s.bar, s.step),
          });
        }, 420);
        return;
      }

      if (hit.type !== "label" && hit.type !== "event") return;
      const ev = this.events.find((x) => x.at === hit.at);
      if (!ev) return;
      // Reduce callout / text-select / scroll gesture steal on chord labels.
      try { e.preventDefault(); } catch { /* ignore */ }
      if (this.canvas.setPointerCapture) {
        try { this.canvas.setPointerCapture(e.pointerId); } catch { /* ignore */ }
      }
      this._holdOrigin = { x: e.clientX, y: e.clientY };
      this._holdPointerId = e.pointerId;
      const holdAt = hit.at;
      const holdX = e.clientX;
      const holdY = e.clientY;
      this._holdTimer = setTimeout(() => {
        this._holdTimer = null;
        this._holdFired = true;
        this.onHoldEvent({
          at: holdAt,
          clientX: holdX,
          clientY: holdY,
          anchor: this._labelClientBox(holdAt),
        });
      }, 420);
    });
    // Cancel hold only on real movement (not pointerleave — noisy at canvas edge
    // and with setPointerCapture on the left chord gutter).
    this.canvas.addEventListener("pointermove", (e) => {
      if (this._holdTimer == null || !this._holdOrigin) return;
      if (this._holdPointerId != null && e.pointerId !== this._holdPointerId) return;
      const dx = e.clientX - this._holdOrigin.x;
      const dy = e.clientY - this._holdOrigin.y;
      if (dx * dx + dy * dy > 14 * 14) {
        this._clearHold();
        this._holdOrigin = null;
      }
    });
    this.canvas.addEventListener("pointercancel", () => {
      this._clearHold();
      this._holdOrigin = null;
      this._holdPointerId = null;
    });
    this.canvas.addEventListener("contextmenu", (e) => e.preventDefault());

    this.canvas.addEventListener("pointerup", (e) => {
      if (e.button != null && e.button !== 0) return;
      this._clearHold();
      this._holdOrigin = null;
      this._holdPointerId = null;
      if (this._holdFired) {
        this._holdFired = false;
        this._holdStroke = null;
        return;
      }
      this._holdStroke = null;
      const rect = this.canvas.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      const hit = this._hit(x, y, rect.width);
      if (!hit) return;

      // FX-режим: обработчик в effects-mode (capture)
      if (this.fxEditMode) return;

      // Полноэкран: аккорд — играть от него, доля — играть от доли.
      // Стыки, «+» и выделение границ здесь не действуют.
      if (this.expanded) {
        if (!this.onSeekPlay) return;
        if (hit.type === "step") {
          const abs = hit.at != null ? hit.at : (hit.bar * this.stepsPerBar() + hit.step);
          this.onSeekPlay({ kind: "step", bar: hit.bar | 0, step: hit.step | 0, at: abs });
          return;
        }
        if (hit.type === "label" || hit.type === "event") {
          const at = hit.at | 0;
          this.onSeekPlay({
            kind: "chord",
            at,
            bar: Math.floor(at / this.stepsPerBar()),
            step: at % this.stepsPerBar(),
          });
          return;
        }
        return;
      }

      if (hit.type === "label") {
        // Серая ячейка слева = «Добавить аккорд» + выделение
        this.selectedAt = hit.at;
        this.pendingStart = -1;
        this.draw();
        this.onSelectEvent(hit.at, { fromLabel: true });
        return;
      }
      if (hit.type === "event") {
        const ev = this.events.find((x) => x.at === hit.at);
        const empty = !ev?.chord || ev.chord === "—";
        if (empty) {
          this.selectedAt = hit.at;
          this.pendingStart = -1;
          this.draw();
          this.onSelectEvent(hit.at);
          return;
        }
        if (this.selectedAt === hit.at) {
          this.selectedAt = -1;
          this.pendingStart = -1;
          this.draw();
          this.onSelectEvent(-1);
        } else {
          this.selectedAt = hit.at;
          this.pendingStart = -1;
          this.draw();
          this.onSelectEvent(hit.at);
        }
        return;
      }

      // Последняя доля песни при выбранном аккорде входит в диапазон, стрелка не крутится.
      if (hit.type === "step" && !this.editStrokes && this.selectedAt >= 0 && hit.bar === this.barCount - 1) {
        const spb = this.stepsPerBar();
        if (hit.step === spb - 1) {
          this.onRangeClick(this.loopSteps());
          return;
        }
      }

      // «Удары»: клетка крутит - → D → U → … и не двигает долю аккорда.
      // Во время Tap ритм ручные удары не пишем — их ставит протап.
      if (hit.type === "step" && this.editStrokes) {
        if (this.strokeEditsBlocked?.()) return;
        const bar = hit.bar | 0;
        const cur = this.patternForBar(bar);
        const chars = cur.split("");
        if (hit.step < 0 || hit.step >= chars.length) return;
        const prev = chars[hit.step];
        const ch = this.onCycleStep
          ? this.onCycleStep(prev, hit.step, bar)
          : cycleStep(prev);
        this.setStepChar(bar, hit.step, ch);
        return;
      }

      // Выбран аккорд: клик по стыку/ячейке/«+» — конец диапазона
      // На ячейке боя конец = после этой доли (at+1), чтобы последняя доля тоже выбиралась
      if (this.selectedAt >= 0 && (hit.type === "joint" || hit.type === "step" || hit.type === "plus")) {
        let at = hit.at != null ? hit.at : (hit.bar * this.stepsPerBar() + hit.step);
        if (hit.type === "step") {
          at = Math.min(this.loopSteps(), at + 1);
        }
        this.onRangeClick(at);
        return;
      }

      // «+» / пустой стык без выбора — ручная вставка имени
      if (hit.type === "plus") {
        this.onInsertAt(hit.at);
        return;
      }

      if (hit.type === "joint" && this.selectedAt < 0) {
        const occupied = this.events.some((e) => e.at === hit.at);
        if (!occupied && hit.at > 0) {
          this.onInsertAt(hit.at);
          return;
        }
      }

      if (hit.type === "step" && this.selectedAt < 0) {
        const abs = hit.at != null ? hit.at : hit.bar * this.stepsPerBar() + hit.step;
        const at = this._eventAtOrBefore(abs);
        const ev = this.events.find((e) => e.at === at);
        if (!ev?.chord || ev.chord === "—") return;
        this.selectedAt = at;
        this.pendingStart = -1;
        this.draw();
        this.onSelectEvent(at);
      }
    });
    window.addEventListener("resize", () => {
      this._resize();
      this.draw();
    });
  }

  /** Chords shown in a bar's left stack: those that start in this bar. */
  _stackForBar(bar) {
    const spb = this.stepsPerBar();
    const barStart = bar * spb;
    const barEnd = barStart + spb;
    const starting = this.events.filter(
      (e) => e.at >= barStart && e.at < barEnd && e.chord
    );
    if (starting.length) return starting;
    const contAt = this._eventAtOrBefore(barStart);
    const cont = this.events.find((e) => e.at === contAt);
    if (cont && cont.chord) return [cont];
    return [{ at: barStart, chord: "—" }];
  }

  _eventRange(at) {
    const loop = this.loopSteps();
    const start = ((at % loop) + loop) % loop;
    let end = loop;
    for (const e of this.events) {
      if (e.at > start) {
        end = e.at;
        break;
      }
    }
    return { start, end };
  }

  _inRange(abs, start, end) {
    if (start < end) return abs >= start && abs < end;
    return abs >= start || abs < end;
  }

  /** Цвет ступени показанного имени. Пустой аккорд → null, вне тональности → серый. */
  _romanColor(chord) {
    if (!chord || chord === "—" || chord === "-") return null;
    return colorForRoman((this.romans && this.romans[chord]) || "");
  }

  /** Цвет аккорда, владеющего шагом abs (пусто / «—» → null). */
  _chordColorAt(abs) {
    const at = this._eventAtOrBefore(abs);
    if (at < 0) return null;
    const ev = this.events.find((e) => e.at === at);
    if (!ev || !ev.chord || ev.chord === "—") return null;
    return this._romanColor(ev.chord);
  }

  /** Клетка удара в координатах экрана — меню встаёт рядом, не поверх стрелки. */
  _cellClientBox(bar, step) {
    const rect = this.canvas.getBoundingClientRect();
    const { cellW, origin } = this._layout(rect.width);
    const v = (bar | 0) - (this.windowStart || 0);
    const strumTop = v * this._blockH() + COUNT_H;
    const left = origin + (step | 0) * cellW;
    return {
      left: rect.left + left,
      top: rect.top + strumTop,
      right: rect.left + left + cellW,
      bottom: rect.top + strumTop + STRUM_H,
    };
  }

  /** Подпись аккорда в координатах экрана — меню удержания рядом с ярлыком. */
  _labelClientBox(at) {
    const rect = this.canvas.getBoundingClientRect();
    const lab = this._labelHits.find((l) => l.at === at);
    if (!lab) return null;
    return {
      left: rect.left + lab.x,
      top: rect.top + lab.y,
      right: rect.left + lab.x + lab.w,
      bottom: rect.top + lab.y + lab.h,
    };
  }

  _hit(x, y, width) {
    const { spb, cellW, origin } = this._layout(width);
    const blockH = this._blockH();

    for (const lab of this._labelHits) {
      if (x >= lab.x && x <= lab.x + lab.w && y >= lab.y && y <= lab.y + lab.h) {
        return { type: "label", at: lab.at };
      }
    }

    const viewRows = this.visibleCount();
    for (let v = 0; v < viewRows; v++) {
      const bar = this.windowStart + v;
      if (bar >= this.barCount) break;
      const top = v * blockH;
      const countTop = top;
      const strumTop = top + COUNT_H;
      const barStart = bar * spb;

      if (y >= countTop && y < countTop + COUNT_H && x >= origin) {
        // Prefer joint snap
        for (let i = 0; i <= spb; i++) {
          const jx = origin + i * cellW;
          const dx = x - jx;
          const dy = y - (countTop + COUNT_H / 2);
          if (dx * dx + dy * dy <= (PLUS_R + 8) * (PLUS_R + 8)) {
            // i===spb → конец такта (= loop на последнем такте — допустимый конец диапазона)
            const jointAt = i >= spb ? (bar + 1) * spb : barStart + i;
            const loop = this.loopSteps();
            if (i > 0 && i < spb && jointAt < loop && !this.events.some((e) => e.at === jointAt)) {
              return { type: "plus", at: jointAt };
            }
            return {
              type: "joint",
              at: Math.min(jointAt, loop),
              bar,
              step: Math.min(i, spb - 1),
            };
          }
        }
        const step = Math.floor((x - origin) / cellW);
        if (step >= 0 && step < spb) {
          const abs = barStart + step;
          const ev = this.events.find((e) => e.at === abs);
          if (ev) return { type: "event", at: abs };
          return { type: "joint", at: abs, bar, step };
        }
      }

      if (y >= strumTop && y < strumTop + STRUM_H && x >= origin) {
        const step = Math.floor((x - origin) / cellW);
        if (step >= 0 && step < spb) {
          return { type: "step", step, bar, at: barStart + step };
        }
      }
    }
    return null;
  }

  _eventAtOrBefore(abs) {
    let at = 0;
    for (const e of this.events) {
      if (e.at <= abs) at = e.at;
      else break;
    }
    return at;
  }

  draw() {
    const W = this._contentWidth();
    const cssW = parseFloat(this.canvas.style.width) || 0;
    const cssH = parseFloat(this.canvas.style.height) || 0;
    const Hneed = this.visibleCount() * this._blockH() + 4;
    if (!this.canvas.width || Math.abs(cssW - W) > 0.5 || Math.abs(cssH - Hneed) > 0.5) {
      this._resize();
    }
    const ctx = this.ctx;
    const viewRows = this.visibleCount();
    const H = viewRows * this._blockH() + 4;
    ctx.clearRect(0, 0, W, H);
    this._labelHits = [];

    const { spb, cellW, lead, origin } = this._layout(W);
    this.windowStart = 0;

    for (let v = 0; v < viewRows; v++) {
      const bar = v;
      const top = v * this._blockH();
      if (bar >= this.barCount) {
        this._drawEmptyBlock(top, W);
        continue;
      }
      this._drawBar(bar, top, W, cellW, spb, origin, lead);
    }
  }

  _drawEmptyBlock(top, W) {
    const ctx = this.ctx;
    ctx.fillStyle = "#eef1ee";
    roundRect(ctx, 0, top, W, COUNT_H + STRUM_H, 8);
    ctx.fill();
  }

  _drawBar(bar, top, W, cellW, spb, origin = GUTTER, lead = 0) {
    const ctx = this.ctx;
    const countTop = top;
    const strumTop = top + COUNT_H;
    const barStart = bar * spb;
    const isActiveBar = bar === this.activeBar && this.activeIndex >= 0;
    const stack = this._stackForBar(bar);
    const selected = this.selectedAt >= 0
      ? this.events.find((e) => e.at === this.selectedAt)
      : null;
    const playing = this.playingAt >= 0
      ? this.events.find((e) => e.at === this.playingAt)
      : null;
    const playAsFocus = this.highlightPlaying !== false ? playing : null;
    const focus = selected || playAsFocus;
    const focusRange = focus ? this._eventRange(focus.at) : null;
    const focusIsRest = !!(focus && (!focus.chord || focus.chord === "—"));
    const focusColor = focus
      ? (this._romanColor(focus.chord) || (focusIsRest ? "#8a938c" : null))
      : null;
    const selRange = focusRange;
    const selColor = focusColor;
    // Полноэкран: заливка всегда; обычный вид — только пока играет
    const paintAll = !!this.showAllChordFills && (this.playingAt >= 0 || !!this.expanded);

    // Left stack of chords (all starting in this bar, or continuation)
    ctx.fillStyle = "#ecefeb";
    roundRect(ctx, 0, countTop, GUTTER - 6, COUNT_H + STRUM_H, 8);
    ctx.fill();

    const stackH = COUNT_H + STRUM_H;
    const rowH = stack.length ? stackH / stack.length : stackH;
    stack.forEach((ev, i) => {
      const y = countTop + i * rowH;
      const empty = !ev.chord || ev.chord === "—";
      const playLit = this.highlightPlaying !== false
        && this.playingAt >= 0
        && ev.at === this.playingAt;
      const isLit = ev.at === this.selectedAt || playLit;
      const allLit = paintAll && !empty;
      const col = empty ? null : this._romanColor(ev.chord);
      if (empty && isLit) {
        ctx.fillStyle = "#d5dbd6";
        roundRect(ctx, 1, y + 1, GUTTER - 8, rowH - 2, 6);
        ctx.fill();
      } else if (!empty && (isLit || allLit) && col) {
        ctx.fillStyle = col;
        roundRect(ctx, 1, y + 1, GUTTER - 8, rowH - 2, 6);
        ctx.fill();
      }
      const rom = !empty && this.showRomans ? (this.romans[ev.chord] || "") : "";
      const onColor = !empty && (isLit || allLit);
      ctx.fillStyle = onColor ? "#fff" : "#5c675f";
      ctx.font = "700 8px Outfit, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      if (rom && rowH > 16) ctx.fillText(rom, (GUTTER - 6) / 2, y + rowH * 0.28);
      ctx.fillStyle = onColor ? "#fff" : (empty ? "#6b746e" : "#141816");
      const rawLabel = empty ? "—" : ev.chord;
      const fs = rawLabel.length > 8 ? 8 : rawLabel.length > 5 ? 9 : 11;
      ctx.font = `700 ${fs}px Outfit, sans-serif`;
      const label = empty ? rawLabel : fitCanvasLabel(ctx, rawLabel, GUTTER - 14);
      ctx.fillText(label, (GUTTER - 6) / 2, y + rowH * (rom && rowH > 16 ? 0.62 : 0.5));
      this._labelHits.push({ at: ev.at, x: 0, y, w: GUTTER - 6, h: rowH });
    });

    // Целая сетка на прямоугольник долей; внешнее скругление только обрезает её.
    const barH = COUNT_H + STRUM_H;
    const frameX = origin;
    const frameW = spb * cellW;
    const frameRight = frameX + frameW;
    const capR = 8;
    ctx.save();
    roundRightRect(ctx, frameX, countTop, Math.max(1, frameW), barH, capR);
    ctx.clip();

    for (let i = 0; i < spb; i++) {
      const x = origin + i * cellW;
      const w = i === spb - 1 ? frameRight - x : cellW;
      ctx.fillStyle = "#fff";
      ctx.fillRect(x, countTop, w, COUNT_H);
      if (i % this.subdiv === 0) {
        ctx.fillStyle = "#141816";
        ctx.font = "700 10px Outfit, sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(String(Math.floor(i / this.subdiv) + 1), x + cellW / 2, countTop + COUNT_H / 2);
      }
    }

    // Линия старта — как при редактировании (выбор или текущий при игре)
    if (focus && focusColor) {
      const local = focus.at - barStart;
      if (local >= 0 && local < spb) {
        const lx = origin + local * cellW;
        ctx.strokeStyle = focusColor;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(lx, countTop);
        ctx.lineTo(lx, strumTop + STRUM_H);
        ctx.stroke();
      }
    }

    // Draft start after first range click (dashed)
    const draftColor = selected
      ? (this._romanColor(selected.chord) || ((!selected.chord || selected.chord === "—") ? "#8a938c" : null))
      : null;
    if (this.pendingStart >= 0 && draftColor) {
      const local = this.pendingStart - barStart;
      if (local >= 0 && local < spb) {
        const lx = origin + local * cellW;
        ctx.strokeStyle = draftColor;
        ctx.lineWidth = 2.5;
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.moveTo(lx, countTop);
        ctx.lineTo(lx, strumTop + STRUM_H);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }

    // Strum row — arrows tinted for selected / playing / all-chord fills
    const pat = this.patternForBar(bar);
    for (let i = 0; i < spb; i++) {
      const x = origin + i * cellW;
      const abs = barStart + i;
      const active = isActiveBar && i === this.activeIndex;
      let tintColor = null;
      if (paintAll) {
        tintColor = this._chordColorAt(abs);
      } else if (selRange && selColor && this._inRange(abs, selRange.start, selRange.end)) {
        tintColor = selColor;
      }
      const w = i === spb - 1 ? frameRight - x : cellW;
      ctx.fillStyle = active ? "#ffe8ec" : tintColor ? `${tintColor}22` : "#f7f9f7";
      ctx.fillRect(x, strumTop, w, STRUM_H);
      const arrowColor = tintColor || undefined;
      const ch = pat[i] || "-";
      const boxX = x + 2;
      const boxY = strumTop + 4;
      const boxW = cellW - 4;
      const boxH = STRUM_H - 8;
      const vol = this.volumeFill && typeof this.volumeAt === "function"
        ? Math.max(0, Math.min(100, Number(this.volumeAt(bar, i)) || 0)) / 100
        : null;
      this._drawStep(boxX, boxY, boxW, boxH, ch, arrowColor, vol);
    }

    for (let i = 1; i < spb; i++) {
      const beat = i % this.subdiv === 0;
      ctx.strokeStyle = beat ? "#b8c0b9" : "#d5dbd5";
      ctx.lineWidth = beat ? 1.4 : 1;
      const x = frameX + i * cellW;
      ctx.beginPath();
      ctx.moveTo(x, countTop - 2);
      ctx.lineTo(x, countTop + barH + 2);
      ctx.stroke();
    }
    ctx.strokeStyle = "#cfd6d0";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(frameX - 2, strumTop);
    ctx.lineTo(frameRight + 2, strumTop);
    ctx.stroke();
    ctx.strokeStyle = "#c5cfc6";
    ctx.lineWidth = 1;
    roundRightRect(ctx, frameX + 0.5, countTop + 0.5, frameW - 1, barH - 1, capR - 0.5);
    ctx.stroke();
    ctx.restore();
  }

  /**
   * Пара — две мелкие стрелки у правого края клетки:
   * вниз, затем вверх. Это последняя четверть клетки, перед следующей долей.
   */
  _drawGracePair(x, y, w, h, color, volume) {
    const fill = color || "#2a3340";
    const arrowTop = y + 9;
    const arrowH = Math.max(10, h - 10);
    const cy = arrowTop + arrowH / 2;
    const tw = Math.min(w, arrowH) * 0.16;
    const th = Math.min(w, arrowH) * 0.22;
    const gap = Math.max(tw * 2.4, Math.min(w * 0.22, 8));
    const margin = 2;
    const rightCx = x + w - margin - tw;
    const leftCx = Math.max(x + tw + 1, rightCx - gap);
    this._drawMiniArrow(leftCx, cy, tw, th, true, fill, volume);
    this._drawMiniArrow(rightCx, cy, tw, th, false, fill, volume);
  }

  /** Вертикальная волна слева от стрелки. Сама стрелка не сдвигается. */
  _drawWaveMark(arrowCx, cy, tw, th, color) {
    const ctx = this.ctx;
    const amp = 2.1;
    const halfH = Math.max(5, th * 0.95);
    const x0 = arrowCx - tw - amp - 1.5;
    ctx.beginPath();
    for (let i = 0; i <= 8; i++) {
      const u = i / 8;
      const yy = cy - halfH + u * halfH * 2;
      const xx = x0 + Math.sin(u * Math.PI * 2) * amp;
      if (i === 0) ctx.moveTo(xx, yy);
      else ctx.lineTo(xx, yy);
    }
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.4;
    ctx.lineCap = "round";
    ctx.stroke();
  }

  _drawMiniArrow(cx, cy, tw, th, down, fill, volume) {
    const ctx = this.ctx;
    const path = () => {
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
    };
    path();
    if (volume == null || !Number.isFinite(volume)) {
      ctx.fillStyle = fill;
      ctx.fill();
      return;
    }
    // Контур стрелки всегда целиком. Заливка громкости — только внутри него, снизу вверх.
    if (volume > 0) {
      const top = down ? cy - th * 0.55 : cy - th;
      const bot = down ? cy + th : cy + th * 0.55;
      const cut = bot - (bot - top) * Math.max(0, Math.min(1, volume));
      ctx.save();
      path();
      ctx.clip();
      ctx.fillStyle = fill;
      ctx.fillRect(cx - tw - 2, cut, tw * 2 + 4, bot - cut + 2);
      ctx.restore();
    }
    path();
    ctx.strokeStyle = fill;
    ctx.lineWidth = 1.4;
    ctx.lineJoin = "miter";
    ctx.miterLimit = 2;
    ctx.stroke();
  }

  _drawStep(x, y, w, h, step, color, volume) {
    if (step === "-" || !isSounding(step)) return;
    if (step === ":") {
      this._drawGracePair(x, y, w, h, color || "#2a3340", volume);
      return;
    }
    const ctx = this.ctx;
    const base = stripPair(step);
    const arp = isArpeggioStep(base);
    const mute = base === "M" || base === "m" || base === "V" || base === "v";
    const pm = isPalmStep(step);
    const down = base === "D" || base === "M" || base === "W" || base === "V" || base === "~" || base === "H";
    const cx = x + w / 2;
    // Слот опций сверху ячейки (глушение × / арпеджиато) — одна высота для ↓ и ↑
    const optY = y + 7;
    const arrowTop = y + 9;
    const arrowH = Math.max(10, h - 10);
    const cy = arrowTop + arrowH / 2;
    const tw = Math.min(w, arrowH) * 0.28;
    const th = Math.min(w, arrowH) * 0.34;
    const fill = color || (mute ? "#7a8790" : pm ? "#5c6770" : "#2a3340");
    this._drawMiniArrow(cx, cy, tw, th, down, fill, volume);
    if (arp) this._drawWaveMark(cx, cy, tw, th, fill);
    if (isPairStep(step)) this._drawGracePair(x, y, w, h, fill, volume);
    if (mute) {
      ctx.fillStyle = fill;
      ctx.font = "700 9px Outfit, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("×", cx, optY);
    } else if (pm) {
      ctx.fillStyle = fill;
      ctx.font = "700 8px Outfit, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("PM", cx, optY);
    }
  }
}

/** Прямой левый край и скругление справа — торец такта без рамки сетки. */
function roundRightRect(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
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
