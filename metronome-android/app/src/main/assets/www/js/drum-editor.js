/**
 * Drum editor chrome, mirroring the FX toolbar:
 *
 *   [Барабаны] [K] [S] [H] [Заполнить] [Очистить]
 *
 * The button lives in #pattern-actions next to the stroke buttons, exactly like
 * the FX button. While the drum mode is on, a tap on a grid cell places or
 * removes a hit with the selected brush; leaving the mode restores normal
 * stroke editing.
 */

import { onLangChange, t } from "./i18n.js";

export const DRUM_EDIT_BRUSHES = [
  { id: "kick", label: "Бочка", labelEn: "Kick", short: "K", color: "#ff9f43" },
  { id: "snare", label: "Малый", labelEn: "Snare", short: "S", color: "#ff5a78" },
  { id: "hat", label: "Хай-хэт", labelEn: "Hi-Hat", short: "H", color: "#50c8ff" },
  { id: "eraser", label: "Ластик", labelEn: "Eraser", short: "⌫", color: "#8a9296" },
];

/**
 * Snare drum icon, drawn inline so it needs no asset and inherits the chip
 * colour through currentColor.
 */
const DRUM_ICON = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none"
  stroke="currentColor" stroke-width="1.8" stroke-linecap="round"
  stroke-linejoin="round" style="vertical-align:-2px">
  <ellipse cx="12" cy="8" rx="8" ry="3"/>
  <path d="M4 8v7c0 1.7 3.6 3 8 3s8-1.3 8-3V8"/>
  <path d="M9 11.2l0 6.6M15 11.2l0 6.6"/>
</svg>`;

/**
 * @param {object} api
 * @param {() => boolean} api.isAvailable
 * @param {() => object} api.strum          the StrumGrid instance
 * @param {() => string} api.getBrush
 * @param {(id: string) => void} api.setBrush
 * @param {(abs: number) => void} api.onTap  place/remove a hit on a cell
 * @param {(abs: number) => void} api.onErase clear a cell
 * @param {() => void} api.onFill
 * @param {() => void} api.onClear
 * @param {() => void} api.onModeChange   (on: boolean) => void
 * @param {() => void} api.redraw
 */
export function mountDrumEditor(api) {
  let on = false;

  function host() {
    return document.getElementById("pattern-actions");
  }

  function setMode(next) {
    const v = !!next && api.isAvailable();
    if (v === on) {
      sync();
      return;
    }
    on = v;
    const grid = api.strum?.();
    if (grid) grid.drumEditMode = on;
    api.onModeChange?.(on);
    sync();
    api.redraw?.();
  }

  /**
   * Keep StrumGrid from treating a drum tap as a chord edit, without
   * preventDefault — that would block horizontal scrolling of the canvas.
   */
  function drumModeOn() {
    if (!on) return false;
    if (document.getElementById("panel-metro")?.classList.contains("is-chords-full")) return false;
    return true;
  }

  function swallow(e) {
    if (!drumModeOn()) return false;
    e.stopImmediatePropagation();
    return true;
  }

  function bindCanvas() {
    const strum = api.strum?.();
    const canvas = strum?.canvas;
    if (!canvas || canvas.dataset.drumBound === "1") return;
    canvas.dataset.drumBound = "1";

    let activePointerId = null;
    let startX = 0;
    let startY = 0;
    let startHit = null;

    canvas.addEventListener("pointerdown", (e) => {
      if (!drumModeOn()) return;
      if (e.button != null && e.button !== 0) return;
      if (activePointerId != null) return;
      if (e.target !== canvas) return;
      const strumNow = api.strum?.();
      const rect = canvas.getBoundingClientRect();
      const hit = strumNow?._hit(
        e.clientX - rect.left,
        e.clientY - rect.top,
        canvas.clientWidth || rect.width,
      );
      // Строка аккорда уходит в струн: выбор аккорда, без удара и без сброса скролла.
      if (hit && (hit.type === "label" || hit.type === "event")) return;
      if (!swallow(e)) return;
      strumNow?._clearHold?.();
      if (strumNow) {
        strumNow._holdFired = false;
        strumNow._holdStroke = null;
      }
      activePointerId = e.pointerId;
      startX = e.clientX;
      startY = e.clientY;
      startHit = hit && (hit.type === "step" || hit.type === "joint") ? hit : null;
    }, true);

    canvas.addEventListener("pointermove", (e) => {
      if (e.pointerId !== activePointerId) return;
      swallow(e);
    }, true);

    canvas.addEventListener("pointerup", (e) => {
      if (e.pointerId !== activePointerId) return;
      if (!swallow(e)) return;
      const hit = startHit;
      const moved = Math.hypot(e.clientX - startX, e.clientY - startY);
      activePointerId = null;
      startHit = null;
      if (!hit || moved >= 8) return;
      const strumNow = api.strum?.();
      if (!strumNow) return;
      const abs = hit.at != null ? (hit.at | 0) : ((hit.bar | 0) * strumNow.stepsPerBar() + (hit.step | 0));
      if (api.getBrush?.() === "eraser") api.onErase?.(abs);
      else api.onTap?.(abs);
    }, true);

    canvas.addEventListener("pointercancel", (e) => {
      if (e.pointerId !== activePointerId) return;
      if (!swallow(e)) return;
      activePointerId = null;
      startHit = null;
    }, true);
  }

  const TOOLBAR_IDS = ["studio-fx-mode-btn", "pattern-alternate", "subdiv-cycle", "strum-edit-strokes"];

  /**
   * Undo everything the drum mode changed on the toolbar.
   *
   * State can get stranded when the pack is switched away from "drums" while
   * the editor is open: the buttons are removed, but the class and the
   * `disabled` flags used to survive, leaving the notes (♪) and clear (∅)
   * buttons hidden until something forced another sync.
   */
  function teardown(h) {
    const hostEl = h || host();
    if (hostEl) hostEl.classList.remove("is-drum-mode");
    for (const id of TOOLBAR_IDS) {
      const el = document.getElementById(id);
      if (el) el.disabled = false;
    }
  }

  function ensure() {
    const h = host();
    if (!h) return null;
    if (!api.isAvailable()) {
      // Not in the drums pack: remove our chrome entirely and
      // restore the toolbar it hid.
      teardown(h);
      document.getElementById("drum-mode-btn")?.remove();
      document.getElementById("drum-brushes-inline")?.remove();
      document.getElementById("drum-close-inline")?.remove();
      if (on) {
        on = false;
        const grid = api.strum?.();
        if (grid) grid.drumEditMode = false;
        api.onModeChange?.(false);
      }
      return null;
    }
    bindCanvas();
    let btn = document.getElementById("drum-mode-btn");
    if (btn) return h;

    btn = document.createElement("button");
    btn.type = "button";
    btn.className = "chip is-ghost studio-fx-keep";
    btn.id = "drum-mode-btn";
    // Compact icon instead of a word — saves a lot of room in the row.
    btn.innerHTML = DRUM_ICON;
    btn.setAttribute("aria-label", t("drumTool"));
    btn.style.padding = "0 7px";
    btn.style.lineHeight = "1";
    btn.title = t("drumDrawTitle");
    btn.addEventListener("click", () => setMode(!on));

    const brushes = document.createElement("span");
    brushes.className = "studio-fx-brushes studio-fx-keep";
    brushes.id = "drum-brushes-inline";
    brushes.hidden = true;

    const fill = document.createElement("button");
    fill.type = "button";
    fill.className = "chip";
    fill.id = "drum-fill-inline";
    fill.textContent = t("drumFill");
    fill.dataset.drumAction = "fill";
    fill.addEventListener("click", () => api.onFill());

    const clear = document.createElement("button");
    clear.type = "button";
    clear.className = "chip";
    clear.id = "drum-clear-inline";
    clear.textContent = t("drumClear");
    clear.dataset.drumAction = "clear";
    clear.addEventListener("click", () => api.onClear());

    brushes.appendChild(fill);
    brushes.appendChild(clear);

    for (const b of DRUM_EDIT_BRUSHES) {
      const el = document.createElement("button");
      el.type = "button";
      el.className = "chip is-ghost studio-fx-brush";
      el.dataset.drumBrush = b.id;
      el.textContent = b.short;
      el.title = t(b.id === "kick" ? "drumKick" : b.id === "snare" ? "drumSnare" : b.id === "hat" ? "drumHat" : "drumEraser");
      el.style.borderBottom = `3px solid ${b.color}`;
      el.addEventListener("click", () => {
        api.setBrush(b.id);
        sync();
      });
      brushes.insertBefore(el, fill);
    }

    // The mode button and its brushes sit at the left end, right after the
    // stroke tools.
    h.prepend(brushes);
    h.prepend(btn);

    // Close button: always the RIGHTMOST control of the row, so leaving the
    // editor is in the same place for drums and FX.
    const close = document.createElement("button");
    close.type = "button";
    close.className = "chip is-ghost studio-fx-keep";
    close.id = "drum-close-inline";
    close.textContent = "×";
    close.title = t("close");
    close.setAttribute("aria-label", close.title);
    close.style.padding = "0 9px";
    close.style.fontSize = "15px";
    close.style.lineHeight = "1";
    close.hidden = true;
    close.addEventListener("click", () => setMode(false));
    h.appendChild(close);

    bindCanvas();
    return h;
  }

  function sync() {
    const h = ensure();
    if (!h) return;
    const btn = document.getElementById("drum-mode-btn");
    if (btn) {
      btn.classList.toggle("is-on", on);
      btn.classList.toggle("is-ghost", !on);
      // While the drum editor is open the icon is hidden: leaving happens
      // through the × button only, so the toolbar never shows two exits.
      btn.hidden = on;
    }
    const brushes = document.getElementById("drum-brushes-inline");
    if (brushes) brushes.hidden = !on;
    const closeBtn = document.getElementById("drum-close-inline");
    if (closeBtn) {
      closeBtn.classList.add("studio-fx-keep");
      closeBtn.hidden = !on;
    }
    const cur = api.getBrush?.() || "kick";
    document.querySelectorAll("[data-drum-brush]").forEach((el) => {
      const sel = el.dataset.drumBrush === cur;
      el.classList.toggle("is-on", sel);
      el.classList.toggle("is-ghost", !sel);
    });

    // While drum editing is on, stroke/FX controls make no sense: a tap draws
    // a drum, it does not move a chord. They are hidden with a CLASS, not with
    // el.hidden, because effects-mode keeps re-setting hidden on its own
    // toolbar sync and would bring the FX button straight back.
    h.classList.toggle("is-drum-mode", on);
    for (const id of TOOLBAR_IDS) {
      const el = document.getElementById(id);
      if (el) el.disabled = on;
    }
  }

  onLangChange(() => {
    const fill = document.getElementById("drum-fill-inline");
    const clear = document.getElementById("drum-clear-inline");
    const mode = document.getElementById("drum-mode-btn");
    const closeBtn = document.getElementById("drum-close-inline");
    if (fill) fill.textContent = t("drumFill");
    if (clear) clear.textContent = t("drumClear");
    if (mode) {
      mode.setAttribute("aria-label", t("drumTool"));
      mode.title = t("drumDrawTitle");
    }
    if (closeBtn) {
      closeBtn.title = t("close");
      closeBtn.setAttribute("aria-label", t("close"));
    }
    const brushKey = { kick: "drumKick", snare: "drumSnare", hat: "drumHat", eraser: "drumEraser" };
    document.querySelectorAll("[data-drum-brush]").forEach((el) => {
      const key = brushKey[el.dataset.drumBrush];
      if (key) el.title = t(key);
    });
  });

  return { ensure, sync, setMode, isOn: () => on };
}
