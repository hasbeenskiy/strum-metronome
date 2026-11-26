/**
 * FX modes (Pro):
 *   off  — обычный ритм/аккорды/удары, без цветной суеты
 *   on   — настройка FX (статичное превью), удары/аккорды TABOO
 *   anim — то же + анимация превью
 */
import {
  FX_PRESETS,
  fxStyle,
  normalizeFxList,
  normalizeStrings,
  placeFxRange,
  removeFxAt,
  upsertFx,
} from "./effects-model.js";
import { drawFxAnimated, drawFxBadge, fxAnimDur } from "./effects-runtime.js";
import { GUTTER, COUNT_H, STRUM_H } from "../strum.js";
import { t } from "../i18n.js";

/** @typedef {'off'|'on'|'anim'} FxMode */

/** Тот же правый торец, что у сетки: заливка FX не возвращает прямой угол. */
function clipBarCap(ctx, top, gridW, barH) {
  const r = Math.min(8, gridW / 2, barH / 2);
  const x = GUTTER;
  ctx.beginPath();
  ctx.moveTo(x, top);
  ctx.lineTo(x + gridW - r, top);
  ctx.arcTo(x + gridW, top, x + gridW, top + barH, r);
  ctx.arcTo(x + gridW, top + barH, x, top + barH, r);
  ctx.lineTo(x, top + barH);
  ctx.closePath();
  ctx.clip();
}

/**
 * @param {object} api
 * @param {import('../strum.js').StrumGrid} api.strum
 * @param {() => object} api.getState
 * @param {(patch: object) => void} api.patchStudioState
 * @param {() => void} api.persistSong
 * @param {(opts: {title:string, hint?:string, actionLabel?:string}) => Promise<boolean>} [api.confirmDialog]
 * @param {() => number[]} [api.getSoundingStrings]
 * @param {(strings: number[]|null) => void} [api.onFxStringsChange]
 * @param {(mode: FxMode) => void} [api.onFxModeChange]
 * @param {(at: number) => void} [api.onChordPeek]  показать аппликатуру без правки/добавления
 */
export function mountEffectsMode(api) {
  const { strum } = api;
  /** @type {FxMode} */
  let mode = "off";
  let brushFxId = "pulse";
  let selectedAt = -1;
  let rangePhase = null; // null | "end"
  let rangeStartAt = -1;
  let savedStrokeEditsBlocked = null;
  let previewRaf = 0;
  let previewT0 = 0;
  let placingLock = false; // after place, next click/drag sets end (not re-select)
  /** @type {null | { pointerId: number, startAbs: number, endAbs: number, moved: boolean, mode: 'place'|'resize' }} */
  let drag = null;

  const isFullscreen = () => !!strum.expanded
    || !!document.getElementById("panel-metro")?.classList.contains("is-chords-full");
  // В полноэкране ряда кнопок нет, поэтому правка FX на сетке тоже выключена.
  // Сам режим (вкл/аним) сохраняется и возвращается после сворачивания.
  const blockEdit = () => isFullscreen();
  const isEdit = () => (mode === "on" || mode === "anim") && !blockEdit();
  // Редактор барабанов забирает сетку: удары ставятся им, превью FX не рисуется.
  // Сам режим FX (вкл/аним) при этом не сбрасывается.
  const drumsOwnGrid = () => !!strum.drumEditMode;
  const wantAnim = () => mode === "anim" && !blockEdit();
  // FX только если режим не off (вкл/аним). Play сам по себе FX не включает.
  const fxEnabled = () => mode !== "off";

  const origDraw = strum.draw.bind(strum);
  strum.draw = function patchedDraw() {
    origDraw();
    // Сетка: FX-превью ТОЛЬКО в редактуре (обычный экран, стоп).
    // Play / полноэкран / пауза — без FX-мусора. Анимация — в MP4-экспорте.
    // Пока открыты барабаны, эффекты на клетке не показываем: хватает того, что FX включён.
    if (!isEdit() || drumsOwnGrid()) return;

    const st = api.getState();
    const loop = strum.loopSteps();
    const list = normalizeFxList(st.fxByStep, loop);
    if (!list.length) return;

    const ctx = strum.ctx;
    const W = strum.canvas.clientWidth || 360;
    const spb = strum.stepsPerBar();
    const cellW = (W - GUTTER - 8) / spb;
    const blockH = strum._blockH();
    const nowSec = (performance.now() - previewT0) * 0.001;

    for (const fx of list) {
      const selected = isEdit() && fx.at === selectedAt;
      const style = fxStyle(fx.fxId);
      const span = Math.max(1, fx.end - fx.at);
      for (let abs = fx.at; abs < fx.end; abs++) {
        const bar = Math.floor(abs / spb);
        const step = abs % spb;
        if (bar < 0 || bar >= strum.barCount) continue;
        const top = bar * blockH;
        const x = GUTTER + step * cellW;
        const y = top + COUNT_H;

        ctx.fillStyle = selected ? style.fillSel : style.fill;
        const lastStep = step === spb - 1;
        if (lastStep) {
          ctx.save();
          clipBarCap(ctx, top, spb * cellW, COUNT_H + STRUM_H);
        }
        ctx.fillRect(x, y, cellW, STRUM_H);
        if (lastStep) ctx.restore();

        const bx = x + 2;
        const by = y + 2;
        const bw = cellW - 4;
        const bh = STRUM_H - 4;

        if (wantAnim()) {
          const local = (abs - fx.at) / span;
          // Тот же ход, что у огня: вспышка с нуля, длина — своя у каждого FX.
          const dur = fxAnimDur(fx.fxId);
          const phase = (nowSec + local * 0.12) % dur;
          drawFxAnimated({
            ctx, x: bx, y: by, w: bw, h: bh,
            fxId: fx.fxId, t: phase, chordColor: style.color,
          });
          if (fx.fxId === "strings" && abs === fx.at) {
            drawFxBadge(ctx, bx, by, bw, bh, fx.fxId, fx.strings);
          }
        } else {
          drawFxBadge(ctx, bx, by, bw, bh, fx.fxId, fx.strings);
        }
      }

      {
        const bar = Math.floor(fx.at / spb);
        const step = fx.at % spb;
        if (bar >= 0 && bar < strum.barCount) {
          const top = bar * blockH;
          const x = GUTTER + step * cellW;
          ctx.strokeStyle = style.color;
          ctx.lineWidth = selected ? 3.2 : 2;
          ctx.beginPath();
          ctx.moveTo(x, top);
          ctx.lineTo(x, top + COUNT_H + STRUM_H);
          ctx.stroke();
        }
      }
      if (fx.fxId !== "strings" && fx.end > fx.at + 1) {
        const endAbs = Math.max(fx.at + 1, fx.end) - 1;
        const bar = Math.floor(endAbs / spb);
        const step = endAbs % spb;
        if (bar >= 0 && bar < strum.barCount) {
          const top = bar * blockH;
          const x = GUTTER + (step + 1) * cellW;
          ctx.strokeStyle = style.color;
          ctx.globalAlpha = selected ? 0.9 : 0.4;
          ctx.lineWidth = 1.5;
          ctx.setLineDash(selected ? [] : [3, 3]);
          ctx.beginPath();
          ctx.moveTo(x, top + COUNT_H);
          ctx.lineTo(x, top + COUNT_H + STRUM_H);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.globalAlpha = 1;
        }
      }
    }

    // Drag preview — диапазон FX или ластик (не Струны)
    if (isEdit() && drag && brushFxId !== "strings") {
      const erasing = brushFxId === "eraser" || drag.mode === "erase";
      const a = Math.min(drag.startAbs, drag.endAbs);
      const b = Math.max(drag.startAbs, drag.endAbs);
      for (let abs = a; abs < b; abs++) {
        const bar = Math.floor(abs / spb);
        const step = abs % spb;
        if (bar < 0 || bar >= strum.barCount) continue;
        const top = bar * blockH;
        const x = GUTTER + step * cellW;
        ctx.fillStyle = erasing ? "rgba(90, 96, 100, 0.35)" : fxStyle(brushFxId).fillSel;
        ctx.globalAlpha = 0.55;
        const lastStep = step === spb - 1;
        if (lastStep) {
          ctx.save();
          clipBarCap(ctx, top, spb * cellW, COUNT_H + STRUM_H);
        }
        ctx.fillRect(x, top + COUNT_H, cellW, STRUM_H);
        if (lastStep) ctx.restore();
        ctx.globalAlpha = 1;
        if (erasing) {
          ctx.strokeStyle = "rgba(60, 64, 68, 0.7)";
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(x + 4, top + COUNT_H + 4);
          ctx.lineTo(x + cellW - 4, top + COUNT_H + STRUM_H - 4);
          ctx.moveTo(x + cellW - 4, top + COUNT_H + 4);
          ctx.lineTo(x + 4, top + COUNT_H + STRUM_H - 4);
          ctx.stroke();
        }
      }
      if (!erasing) {
        const style = fxStyle(brushFxId);
        ctx.strokeStyle = style.color;
        ctx.lineWidth = 2;
        ctx.setLineDash([5, 3]);
        const bar0 = Math.floor(a / spb);
        const step0 = a % spb;
        if (bar0 >= 0 && bar0 < strum.barCount) {
          const x0 = GUTTER + step0 * cellW;
          const top0 = bar0 * blockH;
          ctx.beginPath();
          ctx.moveTo(x0, top0 + COUNT_H);
          ctx.lineTo(x0, top0 + COUNT_H + STRUM_H);
          ctx.stroke();
        }
        const endCell = Math.max(a, b - 1);
        const bar1 = Math.floor(endCell / spb);
        const step1 = endCell % spb;
        if (bar1 >= 0 && bar1 < strum.barCount) {
          const x1 = GUTTER + (step1 + 1) * cellW;
          const top1 = bar1 * blockH;
          ctx.beginPath();
          ctx.moveTo(x1, top1 + COUNT_H);
          ctx.lineTo(x1, top1 + COUNT_H + STRUM_H);
          ctx.stroke();
        }
        ctx.setLineDash([]);
      }
    } else if (isEdit() && rangePhase === "end" && rangeStartAt >= 0 && brushFxId !== "strings" && brushFxId !== "eraser") {
      const style = fxStyle(brushFxId);
      const bar = Math.floor(rangeStartAt / spb);
      const step = rangeStartAt % spb;
      if (bar >= 0 && bar < strum.barCount) {
        const top = bar * blockH;
        const x = GUTTER + step * cellW;
        ctx.strokeStyle = style.color;
        ctx.lineWidth = 2.5;
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.moveTo(x, top);
        ctx.lineTo(x, top + COUNT_H + STRUM_H);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }
  };

  function hasFxData() {
    const list = normalizeFxList(api.getState().fxByStep, strum.loopSteps());
    return list.length > 0;
  }

  /** RAF только в «FX · аним». */
  function needAnimLoop() {
    return isEdit() && wantAnim() && hasFxData();
  }

  function ensurePreviewLoop() {
    if (!needAnimLoop()) {
      stopPreviewLoop();
      return;
    }
    if (previewRaf) return;
    previewT0 = performance.now();
    const tick = () => {
      previewRaf = 0;
      if (!needAnimLoop()) return;
      strum.draw();
      previewRaf = requestAnimationFrame(tick);
    };
    previewRaf = requestAnimationFrame(tick);
  }

  function stopPreviewLoop() {
    if (previewRaf) cancelAnimationFrame(previewRaf);
    previewRaf = 0;
  }

  // Подхват RAF при старте/стопе метронома (полноэкран тоже)
  const origSetActive = strum.setActive.bind(strum);
  strum.setActive = function patchedSetActive(index, bar) {
    origSetActive(index, bar);
    ensurePreviewLoop();
  };

  let hintTimer = null;
  function setHint(text) {
    clearTimeout(hintTimer);
    const full = !!document.getElementById("panel-metro")?.classList.contains("is-chords-full");
    const say = full ? "" : (text || "");
    if (typeof window.__metroGridHint === "function") window.__metroGridHint(say, "fx");
    if (!say) return;
    hintTimer = setTimeout(() => {
      if (typeof window.__metroGridHint === "function") window.__metroGridHint("", "fx");
    }, 4200);
  }

  function eraseOverlapping(fromAbs, toAbsExclusive) {
    const loop = Math.max(1, strum.loopSteps());
    const a = Math.min(fromAbs, toAbsExclusive);
    let b = Math.max(fromAbs, toAbsExclusive);
    if (b <= a) b = Math.min(loop, a + 1);
    const list = normalizeFxList(api.getState().fxByStep, loop);
    const next = list.filter((f) => !(f.end > a && f.at < b));
    if (next.length === list.length) return false;
    api.patchStudioState({ fxByStep: next });
    api.persistSong();
    if (selectedAt >= 0 && !next.some((f) => f.at === selectedAt)) {
      selectedAt = -1;
      rangePhase = null;
      placingLock = false;
    }
    syncStringsUi();
    strum.draw();
    return true;
  }

  /** @type {null | { abs: number, timer: number, fired: boolean }} */
  let stringsHold = null;

  function allowedStrings() {
    const raw = api.getSoundingStrings?.();
    const allowed = Array.isArray(raw) ? raw.map((n) => Number(n) | 0).filter((n) => n >= 1 && n <= 6) : [];
    return allowed.length ? [...new Set(allowed)].sort((a, b) => a - b) : [1, 2, 3, 4, 5, 6];
  }

  function clampStringsToChord(strings) {
    const allow = new Set(allowedStrings());
    const next = normalizeStrings(strings).filter((n) => allow.has(n));
    if (next.length) return next;
    const first = allowedStrings()[0];
    return first ? [first] : [1];
  }

  function closeStringMenu() {
    document.getElementById("studio-fx-string-menu")?.remove();
  }

  document.addEventListener("pointerdown", (e) => {
    const menu = document.getElementById("studio-fx-string-menu");
    if (!menu) return;
    if (menu.contains(e.target)) return;
    closeStringMenu();
  }, true);

  function applyChecklistStrings(menu, allow, { persist = true } = {}) {
    const picks = [...menu.querySelectorAll("input[type=checkbox]:checked")]
      .map((el) => Number(el.dataset.string) | 0)
      .filter((n) => n >= 1 && n <= 6);
    // хотя бы одна — иначе откат на первую звучащую
    let nextStr = clampStringsToChord(picks.length ? picks : [allow[0] || 1]);
    if (!picks.length) {
      const first = menu.querySelector(`input[data-string="${nextStr[0]}"]`);
      if (first) first.checked = true;
    }
    const loop = strum.loopSteps();
    const fxList = normalizeFxList(api.getState().fxByStep, loop);
    const fx = fxList.find((f) => f.at === selectedAt);
    if (fx?.fxId === "strings") {
      api.patchStudioState({ fxByStep: upsertFx(fxList, { ...fx, strings: nextStr }) });
      if (persist) api.persistSong();
    }
    api.onFxStringsChange?.(nextStr);
    strum.draw();
    return nextStr;
  }

  function openStringChecklist(abs, atPoint = null) {
    closeStringMenu();
    const allow = allowedStrings();
    const loop = strum.loopSteps();
    let list = normalizeFxList(api.getState().fxByStep, loop);
    let cur = list.find((f) => f.at === abs && f.fxId === "strings")
      || list.find((f) => abs >= f.at && abs < f.end && f.fxId === "strings");
    if (!cur) {
      placeSingle(abs, "strings", loop, { strings: [allow[0] || 1] });
      list = normalizeFxList(api.getState().fxByStep, loop);
      cur = list.find((f) => f.at === abs);
    }
    selectedAt = cur?.at ?? abs;
    const selected = new Set(clampStringsToChord(cur?.strings));
    const menu = document.createElement("div");
    menu.id = "studio-fx-string-menu";
    menu.className = "studio-fx-string-menu";
    menu.innerHTML = `<div class="studio-fx-string-menu-title">${t("fxStringsTitle")}</div>`;
    for (const n of allow) {
      const lab = document.createElement("label");
      lab.className = "studio-fx-string-menu-item";
      const cb = document.createElement("input");
      cb.type = "checkbox";
      cb.checked = selected.has(n);
      cb.dataset.string = String(n);
      cb.addEventListener("change", () => {
        applyChecklistStrings(menu, allow, { persist: true });
      });
      lab.appendChild(cb);
      lab.appendChild(document.createTextNode(` ${n}`));
      menu.appendChild(lab);
    }
    const done = document.createElement("button");
    done.type = "button";
    done.className = "chip is-on";
    done.textContent = "OK";
    done.addEventListener("click", () => {
      applyChecklistStrings(menu, allow, { persist: true });
      closeStringMenu();
      const fxList = normalizeFxList(api.getState().fxByStep, loop);
      const fx = fxList.find((f) => f.at === selectedAt);
      api.onFxStringsChange?.(fx?.fxId === "strings" ? normalizeStrings(fx.strings) : null);
      strum.draw();
    });
    menu.appendChild(done);
    menu.style.visibility = "hidden";
    document.body.appendChild(menu);
    // У пальца: позиция после layout (иначе offsetW/H = 0)
    const place = () => {
      const mx = Number(atPoint?.x);
      const my = Number(atPoint?.y);
      const pad = 8;
      const mw = menu.offsetWidth || 120;
      const mh = menu.offsetHeight || 200;
      let left;
      let top;
      if (Number.isFinite(mx) && Number.isFinite(my)) {
        left = mx + 14;
        top = my - Math.round(mh * 0.4);
      } else {
        const canvasRect = canvas.getBoundingClientRect();
        left = canvasRect.left + 24;
        top = canvasRect.top + 40;
      }
      left = Math.max(pad, Math.min(window.innerWidth - mw - pad, left));
      top = Math.max(pad, Math.min(window.innerHeight - mh - pad, top));
      menu.style.left = `${left}px`;
      menu.style.top = `${top}px`;
      menu.style.visibility = "visible";
    };
    requestAnimationFrame(place);
    api.onFxStringsChange?.(clampStringsToChord(cur?.strings));
    strum.draw();
    setHint(t("fxHintStringsOk"));
  }

  function cycleStringAt(abs) {
    const allow = allowedStrings();
    const loop = strum.loopSteps();
    const list = normalizeFxList(api.getState().fxByStep, loop);
    const existing = list.find((f) => abs >= f.at && abs < f.end);
    if (existing?.fxId === "strings") {
      const cur = clampStringsToChord(existing.strings);
      const single = cur.length === 1 ? cur[0] : allow[0];
      const idx = Math.max(0, allow.indexOf(single));
      const next = allow[(idx + 1) % allow.length] || allow[0] || 1;
      placeSingle(existing.at, "strings", loop, { strings: [next] });
      setHint(t("fxHintStringMany", { n: next }));
      return;
    }
    placeSingle(abs, "strings", loop, { strings: [allow[0] || 1] });
    setHint(t("fxHintStringOne", { n: allow[0] || 1 }));
  }

  function syncStringsUi({ keepMenu = false } = {}) {
    if (!keepMenu) closeStringMenu();
    // старые чипы в доке — убрать
    const legacy = document.getElementById("studio-fx-strings");
    if (legacy) legacy.remove();
    const list = normalizeFxList(api.getState().fxByStep, strum.loopSteps());
    const cur = list.find((f) => f.at === selectedAt);
    const show = isEdit() && cur?.fxId === "strings";
    let selected = normalizeStrings(cur?.strings);
    const allowSet = new Set(allowedStrings());
    if (show && cur && selected.some((n) => !allowSet.has(n))) {
      selected = clampStringsToChord(selected);
      api.patchStudioState({ fxByStep: upsertFx(list, { ...cur, strings: selected }) });
      api.persistSong();
    }
    api.onFxStringsChange?.(show ? selected : null);
  }

  function selectFx(at, { armRange } = {}) {
    if (brushFxId === "eraser") return;
    const list = normalizeFxList(api.getState().fxByStep, strum.loopSteps());
    const cur = list.find((f) => f.at === at);
    const wantRange = armRange != null
      ? !!armRange
      : !!(cur && cur.fxId !== "strings");
    selectedAt = at;
    rangePhase = wantRange ? "end" : null;
    rangeStartAt = at;
    placingLock = wantRange;
    const name = FX_PRESETS.find((p) => p.id === cur?.fxId)?.short || "FX";
    setHint(cur?.fxId === "strings"
      ? t("fxHintStringsEdit", { name })
      : t("fxHintRangeEdit", { name }));
    syncStringsUi();
    strum.draw();
  }

  function clearFxSelection() {
    selectedAt = -1;
    rangePhase = null;
    rangeStartAt = -1;
    placingLock = false;
    drag = null;
    setHint(isEdit() ? t("fxHintPlace", { name: FX_PRESETS.find((p) => p.id === brushFxId)?.short || "FX" }) : "");
    syncStringsUi();
    strum.draw();
  }

  async function clearAllFx() {
    if (!isEdit()) return;
    const list = normalizeFxList(api.getState().fxByStep, strum.loopSteps());
    if (!list.length) {
      setHint(t("fxClearEmpty"));
      return;
    }
    if (typeof api.confirmDialog !== "function") return;
    const ok = await api.confirmDialog({
      title: t("fxClearConfirmTitle"),
      hint: t("fxClearConfirmHint", { n: list.length }),
      actionLabel: t("fxClearAction"),
    });
    if (!ok) return;
    closeStringMenu();
    selectedAt = -1;
    rangePhase = null;
    rangeStartAt = -1;
    placingLock = false;
    drag = null;
    api.patchStudioState({ fxByStep: [] });
    api.persistSong();
    api.onFxStringsChange?.(null);
    setHint(t("fxCleared"));
    syncStringsUi();
    strum.draw();
  }

  const canvas = strum.canvas;

  const swallowKitchen = (e) => {
    if (drumsOwnGrid()) {
      drag = null;
      return false;
    }
    if (!isEdit()) return false;
    e.preventDefault();
    e.stopImmediatePropagation();
    return true;
  };

  function rawHitFromEvent(e) {
    const rect = canvas.getBoundingClientRect();
    return strum._hit(e.clientX - rect.left, e.clientY - rect.top, rect.width);
  }

  /** Клик по аккорду слева / по событию — только аппликатура. */
  function tryPeekChord(hit) {
    if (!hit || (hit.type !== "label" && hit.type !== "event")) return false;
    const at = hit.at | 0;
    const ev = (strum.events || []).find((x) => x.at === at);
    if (!ev?.chord || ev.chord === "—") {
      setHint(t("fxHintChordOff"));
      return true; // съели клик, но не открываем добавление
    }
    api.onChordPeek?.(at);
    setHint(t("fxHintFingering", { name: ev.chord }));
    // после peek flagChord обновлён — превью всех звучащих
    const all = allowedStrings();
    api.onFxStringsChange?.(all.length ? all : null);
    return true;
  }

  function hitAbsFromEvent(e) {
    const hit = rawHitFromEvent(e);
    if (!hit || (hit.type !== "step" && hit.type !== "joint")) return null;
    const loop = Math.max(1, strum.loopSteps());
    const spb = strum.stepsPerBar();
    let abs = hit.at != null ? (hit.at | 0) : ((hit.bar | 0) * spb + (hit.step | 0));
    if (abs > loop) abs = loop;
    if (hit.type === "step") abs = Math.min(abs, loop - 1);
    abs = Math.max(0, abs);
    return { hit, abs, loop, spb };
  }

  function exclusiveEnd(abs, hitType, loop) {
    let endAt = abs;
    if (hitType === "step") endAt = Math.min(loop, abs + 1);
    return Math.max(0, Math.min(loop, endAt));
  }

  function commitRange(startAt, endAt) {
    const loop = Math.max(1, strum.loopSteps());
    let list = normalizeFxList(api.getState().fxByStep, loop);
    const a = Math.min(startAt, endAt);
    let b = Math.max(startAt, endAt);
    if (b <= a) b = Math.min(loop, a + 1);
    const id = brushFxId || "pulse";
    const cur = (selectedAt >= 0 && list.find((f) => f.at === selectedAt))
      || list.find((f) => f.at === a)
      || null;
    const strings = cur?.fxId === "strings"
      ? normalizeStrings(cur.strings)
      : (id === "strings" ? [1] : null);
    // Гарантируем запись с нужным at, затем растягиваем
    if (!list.some((f) => f.at === a)) {
      list = upsertFx(list.filter((f) => !(f.end > a && f.at < b)), {
        at: a,
        end: Math.min(loop, a + 1),
        fxId: cur?.fxId || id,
        ...(strings ? { strings: strings.length ? strings : [1] } : {}),
      });
    }
    const sel = list.find((f) => f.at === a)?.at ?? selectedAt;
    const out = placeFxRange(list, sel, a, b, loop);
    api.patchStudioState({ fxByStep: out });
    api.persistSong();
    const still = out.find((f) => f.at === a) || out.find((f) => a >= f.at && a < f.end);
    selectFx(still ? still.at : a);
    setHint(t("fxHintEndSet"));
    ensurePreviewLoop();
  }

  function placeSingle(abs, fxId, loop, { strings } = {}) {
    let list = normalizeFxList(api.getState().fxByStep, loop);
    list = list.filter((f) => !(abs >= f.at && abs < f.end));
    const neu = {
      at: abs,
      end: Math.min(loop, abs + 1),
      fxId,
      ...(fxId === "strings"
        ? { strings: clampStringsToChord(strings) }
        : {}),
    };
    list = upsertFx(list, neu);
    api.patchStudioState({ fxByStep: list });
    api.persistSong();
    selectFx(abs);
    ensurePreviewLoop();
  }

  canvas.addEventListener("pointerdown", (e) => {
    if (!swallowKitchen(e)) return;
    if (e.button != null && e.button !== 0) return;
    strum._clearHold?.();
    strum._holdFired = false;
    strum._holdStroke = null;

    // Аккорд слева — можно выбрать для аппликатуры (без добавления)
    const raw = rawHitFromEvent(e);
    if (tryPeekChord(raw)) return;

    const info = hitAbsFromEvent(e);
    if (!info) return;
    const { hit, abs, loop } = info;
    const fxId = brushFxId || "pulse";
    let list = normalizeFxList(api.getState().fxByStep, loop);

    // —— Ластик: тап/тяни — стереть FX в зоне ——
    if (fxId === "eraser") {
      placingLock = false;
      rangePhase = null;
      selectedAt = -1;
      drag = {
        pointerId: e.pointerId,
        startAbs: abs,
        endAbs: Math.min(loop, abs + 1),
        eraseOrigin: abs,
        moved: false,
        mode: "erase",
      };
      try { canvas.setPointerCapture?.(e.pointerId); } catch { /* */ }
      setHint(t("fxHintEraseDrag"));
      strum.draw();
      return;
    }

    // —— Струны: тап = цикл, удержание = мульти-список ——
    if (fxId === "strings") {
      drag = null;
      if (stringsHold?.timer) clearTimeout(stringsHold.timer);
      stringsHold = {
        abs,
        clientX: e.clientX,
        clientY: e.clientY,
        fired: false,
        timer: window.setTimeout(() => {
          if (!stringsHold || stringsHold.abs !== abs) return;
          stringsHold.fired = true;
          openStringChecklist(abs, {
            x: stringsHold.clientX,
            y: stringsHold.clientY,
          });
        }, 420),
      };
      try { canvas.setPointerCapture?.(e.pointerId); } catch { /* */ }
      return;
    }

    // Уже ждём конец → drag/tap сдвигает end от rangeStartAt
    if (placingLock && selectedAt >= 0 && rangePhase === "end") {
      drag = {
        pointerId: e.pointerId,
        startAbs: rangeStartAt,
        endAbs: exclusiveEnd(abs, hit.type, loop),
        moved: false,
        mode: "resize",
      };
      try { canvas.setPointerCapture?.(e.pointerId); } catch { /* */ }
      strum.draw();
      return;
    }

    const existing = list.find((f) => abs >= f.at && abs < f.end);
    if (existing) {
      if (fxId !== existing.fxId) {
        placeSingle(abs, fxId, loop);
        drag = {
          pointerId: e.pointerId,
          startAbs: abs,
          endAbs: Math.min(loop, abs + 1),
          moved: false,
          mode: "place",
        };
      } else {
        selectFx(existing.at);
        drag = {
          pointerId: e.pointerId,
          startAbs: existing.at,
          endAbs: existing.end,
          moved: false,
          mode: "resize",
        };
      }
      try { canvas.setPointerCapture?.(e.pointerId); } catch { /* */ }
      strum.draw();
      return;
    }

    // Пустая доля — новый FX; тяни до нужного конца
    placeSingle(abs, fxId, loop);
    drag = {
      pointerId: e.pointerId,
      startAbs: abs,
      endAbs: Math.min(loop, abs + 1),
      moved: false,
      mode: "place",
    };
    try { canvas.setPointerCapture?.(e.pointerId); } catch { /* */ }
    setHint(t("fxHintDragLen", { name: FX_PRESETS.find((p) => p.id === fxId)?.short || "FX" }));
    strum.draw();
  }, true);

  canvas.addEventListener("pointermove", (e) => {
    if (drumsOwnGrid()) return;
    if (!drag || drag.pointerId !== e.pointerId) return;
    if (!isEdit() || brushFxId === "strings") return;
    e.preventDefault();
    e.stopImmediatePropagation();
    const info = hitAbsFromEvent(e);
    if (!info) return;
    if (drag.mode === "erase") {
      const o = drag.eraseOrigin != null ? drag.eraseOrigin : drag.startAbs;
      const nextStart = Math.min(o, info.abs);
      const nextEnd = Math.max(o, info.abs) + 1;
      if (nextStart === drag.startAbs && nextEnd === drag.endAbs) return;
      drag.startAbs = nextStart;
      drag.endAbs = nextEnd;
      drag.moved = true;
      strum.draw();
      return;
    }
    const endAbs = exclusiveEnd(info.abs, info.hit.type, info.loop);
    const nextEnd = Math.max(drag.startAbs + 1, endAbs);
    if (nextEnd === drag.endAbs) return;
    drag.endAbs = nextEnd;
    drag.moved = true;
    strum.draw();
  }, true);

  canvas.addEventListener("pointerup", (e) => {
    if (!swallowKitchen(e)) return;
    if (e.button != null && e.button !== 0) return;

    if (brushFxId === "strings" && stringsHold) {
      const hold = stringsHold;
      stringsHold = null;
      if (hold.timer) clearTimeout(hold.timer);
      try { canvas.releasePointerCapture?.(e.pointerId); } catch { /* */ }
      if (!hold.fired) cycleStringAt(hold.abs);
      return;
    }

    if (drag && drag.pointerId === e.pointerId) {
      const d = drag;
      drag = null;
      try { canvas.releasePointerCapture?.(e.pointerId); } catch { /* */ }
      if (brushFxId === "strings") {
        syncStringsUi();
        strum.draw();
        return;
      }
      if (d.mode === "erase" || brushFxId === "eraser") {
        const info = hitAbsFromEvent(e);
        const o = d.eraseOrigin != null ? d.eraseOrigin : d.startAbs;
        let a = d.startAbs;
        let b = d.endAbs;
        if (info) {
          a = Math.min(o, info.abs);
          b = Math.max(o, info.abs) + 1;
        }
        const removed = eraseOverlapping(a, b);
        setHint(removed ? t("fxHintErased") : t("fxHintEmpty"));
        strum.draw();
        return;
      }
      const info = hitAbsFromEvent(e);
      let endAbs = d.endAbs;
      if (info) {
        endAbs = Math.max(d.startAbs + 1, exclusiveEnd(info.abs, info.hit.type, info.loop));
      }
      if (d.moved || d.mode === "resize") {
        commitRange(d.startAbs, endAbs);
      } else {
        setHint(t("fxHintDragEnd", { name: FX_PRESETS.find((p) => p.id === brushFxId)?.short || "FX" }));
        syncStringsUi();
        strum.draw();
      }
      return;
    }

    const info = hitAbsFromEvent(e);
    if (!info) return;
    const { hit, abs, loop } = info;
    if (brushFxId !== "strings" && brushFxId !== "eraser"
      && placingLock && selectedAt >= 0 && rangePhase === "end") {
      commitRange(rangeStartAt, exclusiveEnd(abs, hit.type, loop));
    }
  }, true);

  canvas.addEventListener("pointercancel", (e) => {
    swallowKitchen(e);
    if (stringsHold?.timer) clearTimeout(stringsHold.timer);
    stringsHold = null;
    if (drag && drag.pointerId === e.pointerId) {
      drag = null;
      strum.draw();
    }
  }, true);
  canvas.addEventListener("contextmenu", (e) => {
    if (isEdit()) { e.preventDefault(); e.stopImmediatePropagation(); }
  }, true);

  window.addEventListener("keydown", (e) => {
    if (!isEdit()) return;
    if (e.key === "Escape") {
      clearFxSelection();
      e.preventDefault();
    }
    if ((e.key === "Delete" || e.key === "Backspace") && selectedAt >= 0) {
      const loop = strum.loopSteps();
      const next = removeFxAt(normalizeFxList(api.getState().fxByStep, loop), selectedAt);
      api.patchStudioState({ fxByStep: next });
      api.persistSong();
      clearFxSelection();
      setHint(t("fxHintDeleted"));
      e.preventDefault();
    }
    if (selectedAt >= 0 && e.key >= "1" && e.key <= "6") {
      const list = normalizeFxList(api.getState().fxByStep, strum.loopSteps());
      const cur = list.find((f) => f.at === selectedAt);
      if (cur?.fxId === "strings") {
        toggleString(Number(e.key));
        e.preventDefault();
      }
    }
  });

  function ensureChrome() {
    const host = document.getElementById("pattern-actions");
    // Экспорт живёт в шапке полноэкрана, не в строке редактора.
    document.getElementById("studio-video-export-btn")?.remove();
    // убрать старую отдельную строку FX
    const legacyRow = document.getElementById("studio-fx-actions");
    if (legacyRow && legacyRow.parentElement !== host) legacyRow.remove();

    if (blockEdit()) {
      closeStringMenu();
      clearFxSelection();
      strum.fxEditMode = false;
      if (savedStrokeEditsBlocked != null) {
        strum.strokeEditsBlocked = savedStrokeEditsBlocked;
        savedStrokeEditsBlocked = null;
      }
      syncToolbarVisibility();
      ensurePreviewLoop();
      return;
    }
    if (host && !document.getElementById("studio-fx-mode-btn")) {
      const modeBtn = document.createElement("button");
      modeBtn.type = "button";
      modeBtn.className = "chip is-ghost studio-fx-keep";
      modeBtn.id = "studio-fx-mode-btn";
      modeBtn.title = t("fxModeTitle");
      modeBtn.textContent = "FX";
      modeBtn.addEventListener("click", () => cycleMode());

      const brushes = document.createElement("span");
      brushes.className = "studio-fx-brushes studio-fx-keep";
      brushes.id = "studio-fx-brushes";
      brushes.hidden = true;

      const clearBtn = document.createElement("button");
      clearBtn.type = "button";
      clearBtn.className = "chip is-ghost studio-fx-keep";
      clearBtn.id = "studio-fx-clear-btn";
      clearBtn.title = t("fxClearTitle");
      clearBtn.textContent = t("fxClear");
      clearBtn.hidden = true;
      clearBtn.addEventListener("click", () => clearAllFx());

      // Close button: leaves the FX editor and returns to normal editing.
      const closeBtn = document.createElement("button");
      closeBtn.type = "button";
      closeBtn.className = "chip is-ghost studio-fx-keep";
      closeBtn.id = "studio-fx-close-btn";
      closeBtn.textContent = "×";
      closeBtn.title = t("closePanel");
      closeBtn.setAttribute("aria-label", t("closePanel"));
      closeBtn.style.padding = "0 9px";
      closeBtn.style.fontSize = "15px";
      closeBtn.style.lineHeight = "1";
      closeBtn.hidden = true;
      closeBtn.addEventListener("click", () => setMode("off"));

      host.prepend(clearBtn);
      host.prepend(brushes);
      host.prepend(modeBtn);
      // Close sits at the far right of the row, matching the drum editor.
      host.appendChild(closeBtn);

      const brushList = [
        ...FX_PRESETS,
        { id: "eraser", label: t("fxEraserLabel"), short: t("fxEraser"), color: "#8a9296" },
      ];
      for (const p of brushList) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "chip is-ghost studio-fx-brush";
        b.dataset.fxId = p.id;
        if (p.id === "strings") {
          b.textContent = document.documentElement.lang === "en" ? "Strings" : "Струны";
          b.title = b.textContent;
        } else if (p.id === "eraser") {
          b.textContent = t("fxEraser");
          b.title = t("fxEraserLabel");
        } else {
          b.textContent = p.short;
          b.title = p.label;
        }
        b.style.borderBottom = `3px solid ${p.color}`;
        b.addEventListener("click", () => {
          const same = brushFxId === p.id;
          brushFxId = p.id;
          drag = null;
          placingLock = false;
          rangePhase = null;
          if (p.id === "eraser" || p.id === "strings" || !same) {
            if (p.id === "eraser" || !same) selectedAt = -1;
          }
          syncBrushes();
          syncStringsUi();
          if (p.id === "eraser") {
            setHint(t("fxHintEraser"));
          } else if (p.id === "strings") {
            setHint(t("fxHintStrings"));
          } else {
            setHint(same
              ? t("fxHintDragLen", { name: p.short })
              : t("fxHintPlace", { name: p.short }));
          }
          strum.draw();
        });
        brushes.appendChild(b);
      }

      // Тап по схеме аккорда — превью колыхания всех звучащих струн
      const diag = document.getElementById("chord-flag-diag");
      if (diag && !diag.dataset.proGlowTap) {
        diag.dataset.proGlowTap = "1";
        diag.addEventListener("click", () => {
          if (!isEdit()) return;
          const all = allowedStrings();
          api.onFxStringsChange?.(all.length ? all : null);
          setHint(t("fxHintPreview"));
        });
      }
    }
    syncToolbarVisibility();
    syncBrushes();
    syncModeBtn();
    syncStringsUi();
  }

  function syncToolbarVisibility() {
    const brushes = document.getElementById("studio-fx-brushes");
    const clearBtn = document.getElementById("studio-fx-clear-btn");
    const modeBtn = document.getElementById("studio-fx-mode-btn");
    const edit = isEdit();
    if (modeBtn) modeBtn.hidden = blockEdit();
    if (brushes) brushes.hidden = !edit;
    if (clearBtn) clearBtn.hidden = !edit;
    const closeBtn = document.getElementById("studio-fx-close-btn");
    if (closeBtn) closeBtn.hidden = !edit;
  }

  function toggleString(n) {
    if (!isEdit()) return;
    if (!allowedStrings().includes(n)) return;
    const loop = strum.loopSteps();
    const list = normalizeFxList(api.getState().fxByStep, loop);
    const cur = list.find((f) => f.at === selectedAt);
    if (!cur || cur.fxId !== "strings") return;
    const set = new Set(clampStringsToChord(cur.strings));
    if (set.has(n)) {
      if (set.size > 1) set.delete(n);
    } else set.add(n);
    const next = upsertFx(list, { ...cur, strings: [...set].sort((a, b) => a - b) });
    api.patchStudioState({ fxByStep: next });
    api.persistSong();
    syncStringsUi();
    strum.draw();
  }

  function syncBrushes() {
    syncToolbarVisibility();
    const brushes = document.getElementById("studio-fx-brushes");
    if (!brushes) return;
    brushes.querySelectorAll(".studio-fx-brush").forEach((b) => {
      const on = brushFxId && b.dataset.fxId === brushFxId;
      b.classList.toggle("is-on", !!on);
      b.classList.toggle("is-ghost", !on);
    });
  }

  function syncModeBtn() {
    const btn = document.getElementById("studio-fx-mode-btn");
    if (!btn) return;
    btn.classList.toggle("is-on", mode !== "off");
    btn.classList.toggle("is-ghost", mode === "off");
    btn.classList.toggle("is-anim", mode === "anim");
    btn.textContent = mode === "off" ? "FX" : mode === "on" ? t("fxOn") : t("fxAnim");
    btn.title = mode === "off"
      ? t("fxOffTitle")
      : mode === "on"
        ? t("fxOnTitle")
        : t("fxAnimTitle");
  }

  function cycleMode() {
    const order = ["off", "on", "anim"];
    const i = order.indexOf(mode);
    setMode(order[(i + 1) % order.length]);
  }

  /** @param {FxMode} next */
  function setMode(next) {
    if (next !== "off" && next !== "on" && next !== "anim") next = "off";
    const prev = mode;
    mode = next;
    strum.fxEditMode = isEdit();

    if (isEdit()) {
      if (savedStrokeEditsBlocked == null) {
        savedStrokeEditsBlocked = strum.strokeEditsBlocked;
      }
      strum.strokeEditsBlocked = () => true;
      strum._clearHold?.();
      strum._holdFired = false;
      strum._holdStroke = null;
      strum.setSelected(-1);
      strum.clearRangeDraft();
      setHint(t("fxHintTapStart", { name: FX_PRESETS.find((p) => p.id === brushFxId)?.short || "FX" }));
    } else {
      if (savedStrokeEditsBlocked != null) {
        strum.strokeEditsBlocked = savedStrokeEditsBlocked;
        savedStrokeEditsBlocked = null;
      }
      clearFxSelection();
      setHint("");
    }
    // RAF: аним-режим или playback (в т.ч. после сброса в off при полноэкране)
    ensurePreviewLoop();

    if (prev !== mode) api.onFxModeChange?.(mode);
    else api.onFxModeChange?.(mode);
    syncModeBtn();
    syncBrushes();
    syncToolbarVisibility();
    syncStringsUi();
    strum.draw();
  }

  return {
    ensureChrome,
    setMode,
    setActive: (on) => setMode(on ? (mode === "anim" ? "anim" : "on") : "off"),
    isActive: () => isEdit(),
    getMode: () => mode,
    redraw: () => strum.draw(),
    getSelectedFx: () => {
      const list = normalizeFxList(api.getState().fxByStep, strum.loopSteps());
      return list.find((f) => f.at === selectedAt) || null;
    },
  };
}
