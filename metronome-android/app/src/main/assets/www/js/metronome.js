/** Metronome with percussion-style clicks (not sine beeps). */

import { isSounding, isPairStep, normalizeSubdiv } from "./theory.js?v=ux30";
import {
  buildPresetBuffers,
  playbackPreset,
  isVoicePreset,
  pick,
  placeholderVoiceBuffer,
  renderSticks,
  audioBufferFromRaw,
  VOICE_COUNT_ENABLED,
} from "./sound-presets.js?v=ux35";
import { loadVoiceBuffers } from "./voice-assets.js";
import { strokeKind, strokeLead, renderString, renderPalm, renderGraceStrum, strumEvents, gracePairEvents } from "./strum-synth.js?v=ux72";

const GUITAR_HEADROOM = 4;

export class MetronomeEngine {
  constructor({ onTick } = {}) {
    this.onTick = onTick || (() => {});
    this.ctx = null;
    this.running = false;
    this.bpm = 100;
    this.beats = 4;
    this.subdiv = 2;
    this.pattern = "--------";
    this.barPatterns = null;
    this.soundEnabled = true;
    this.playBars = 0;
    this.muteBars = 0;
    this.clickWholes = true;
    this.clickSelected = true;
    this.vibeEnabled = false;
    this.nextNoteTime = 0;
    this.beatIndex = 0;
    this.barCount = 0;
    this.timerId = null;
    this._pendingVisual = [];
    this._visualRaf = 0;
    this.buffers = null;
    this.accentBeat1 = true;
    this._liveSources = [];
    this._keepAlive = null;
    // Sound pack: wood | digital | drums | voice_en | voice_ru
    this.soundPreset = "wood";
    this._presetBuilt = null;
    // Voice pack: one AudioBuffer per beat, loaded from audio/<lang>/N.webm
    // (falling back to a synthetic placeholder while the files are missing).
    this.voiceBuffers = null;
    this._voiceLoading = null;
    // Drum accents drawn on the grid: Map<absoluteStep, "kick+snare">.
    this.drums = null;
    this.drumsSound = true;
    // Number of bars in the song loop; drums repeat every loopBars bars.
    this.loopBars = 1;
    this._absStep = 0;
    this._master = null;
    this._masterLevel = 1;
    this._sinkLive = false;
    this._resumePromise = null;
    // Громкость нетронутого удара — 80%. Вверх тише и ярче.
    this.guitarGain = 0.8;
    this.guitarUpGain = 0.72;
    this.guitarUpBright = 1.28;
    // Звук гитары выключен, пока его не включат в настройках.
    this.guitarEnabled = false;
    this._guitarChord = "";
    this._guitarVoices = [];
    this._auditionVoices = [];
    // (absStep) => строки аппликатуры с точными Гц, или null.
    this.guitarForStep = null;
    this._stringCache = new Map();
    this._phoneSpeakerOn = null;
    this._phoneKickOn = null;
    // Опережение подсветки: медиана периода экрана, не аудиочасы.
    this._rafStamp = 0;
    this._frameSamples = [];
    this._frameSec = 0;
    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "hidden") {
          this._resetFrameLead();
          this._clearVisualTicks();
        }
      });
    }
  }

  /** Сброс замера кадра: уход в фон или старт без истории. */
  _resetFrameLead() {
    this._rafStamp = 0;
    this._frameSamples = [];
    this._frameSec = 0;
  }

  /**
   * Интервал только по timestamp колбэка requestAnimationFrame.
   * Вне 6–20 мс замер не копится, точка отсчёта всё равно обновляется.
   * Первый вызов после сброса лишь ставит точку, без интервала.
   */
  _noteFrame(ts) {
    const stamp = Number(ts);
    if (!(stamp > 0)) return;
    const prev = this._rafStamp;
    this._rafStamp = stamp;
    if (!(prev > 0)) return;
    const dt = stamp - prev;
    if (!(dt >= 6 && dt <= 20)) return;
    this._frameSamples.push(dt);
    if (this._frameSamples.length > 7) this._frameSamples.shift();
    if (this._frameSamples.length < 5) return;
    const sorted = this._frameSamples.slice().sort((a, b) => a - b);
    this._frameSec = sorted[(sorted.length / 2) | 0] / 1000;
  }

  /**
   * Половина измеренного периода. 0, пока нет пяти годных кадров:
   * компенсация выключена, вспышка ждёт первый RAF после hearAt.
   * С hearAt сравнивается только AudioContext.currentTime.
   */
  _visualHalfSec() {
    return this._frameSec > 0 ? this._frameSec / 2 : 0;
  }

  /** Switch the sound pack. Buffers are rebuilt once, then reused. */
  setSoundPreset(id) {
    const next = playbackPreset(id);
    if (next === this.soundPreset && this._presetBuilt === next) return;
    this.soundPreset = next;
    if (this.ctx) {
      this.buffers = this._buildBuffers();
      this._presetBuilt = next;
    }
    if (VOICE_COUNT_ENABLED && isVoicePreset(next)) {
      this.loadVoice();
    } else {
      this.voiceBuffers = null;
      this._voiceLoading = null;
    }
    if (this._guitarBus) this._attachGuitarBus();
  }

  /**
   * Load the voice pack for the current meter. Samples are decoded once and
   * played with AudioBufferSourceNode, so the count is sample-accurate and
   * never drifts from the grid.
   */
  loadVoice() {
    if (!VOICE_COUNT_ENABLED) return Promise.resolve(null);
    if (!this.ctx || !isVoicePreset(this.soundPreset)) return Promise.resolve(null);
    if (this.voiceBuffers) return Promise.resolve(this.voiceBuffers);
    if (this._voiceLoading) return this._voiceLoading;
    const preset = this.soundPreset;
    const beats = this.beats;
    this._voiceLoading = loadVoiceBuffers(this.ctx, preset, beats, (i) => placeholderVoiceBuffer(this.ctx, i))
      .then((buffers) => {
        if (this.soundPreset === preset) this.voiceBuffers = buffers;
        return buffers;
      })
      .catch(() => null);
    return this._voiceLoading;
  }

  /**
   * builtin | bt-speaker | bt-phones | wired | full.
   * full — ПК и любой запуск без моста: мониторный микс.
   */
  _audioRoute() {
    try {
      const n = window.MetroNative;
      if (n && typeof n.audioRoute === "function") {
        const r = String(n.audioRoute() || "");
        if (r === "builtin" || r === "bt-speaker" || r === "bt-phones" || r === "wired") return r;
      }
    } catch { /* нет моста */ }
    return "full";
  }

  /** Только встроенный динамик. Пара и ладонь на колонке и в капсулах не меняются. */
  _phoneSpeaker() {
    return this._audioRoute() === "builtin";
  }

  /** Бочка со стуком 130/230 Гц: динамик телефона и маленькая Bluetooth-колонка. */
  _wantsPhoneKick() {
    const r = this._audioRoute();
    return r === "builtin" || r === "bt-speaker";
  }

  _buildBuffers() {
    const speaker = this._phoneSpeaker();
    const kick = this._wantsPhoneKick();
    if ((this._phoneSpeakerOn !== speaker || this._phoneKickOn !== kick) && this._stringCache) {
      this._stringCache.clear();
    }
    this._phoneSpeakerOn = speaker;
    this._phoneKickOn = kick;
    return buildPresetBuffers(
      this.soundPreset,
      this.ctx.sampleRate,
      (ch, len, rate) => this.ctx.createBuffer(ch, len, rate),
      { phoneKick: kick },
    );
  }

  _createContext() {
    if (this.ctx) return;
    try {
      // interactive — меньший буфер. Не менять на playback: визуал уже
      // компенсирует baseLatency, а не запас «музыкального» буфера.
      this.ctx = new AudioContext({ latencyHint: "interactive" });
    } catch {
      try { this.ctx = new AudioContext(); } catch { this.ctx = null; }
    }
    this._attachMaster();
  }

  /** Все щелчки идут сюда. Фильтры маршрута стоят в графе постоянно. */
  _attachMaster() {
    const ctx = this.ctx;
    if (!ctx) return;
    if (!this._master) {
      this._master = ctx.createGain();
      this._master.gain.value = 1;
    }
    if (!this._routeReady) {
      const cut = ctx.createBiquadFilter();
      cut.type = "highpass";
      cut.Q.value = 0.707;
      cut.frequency.value = 20;
      const cut2 = ctx.createBiquadFilter();
      cut2.type = "highpass";
      cut2.Q.value = 0.707;
      cut2.frequency.value = 20;
      const shelf = ctx.createBiquadFilter();
      shelf.type = "highshelf";
      shelf.frequency.value = 2500;
      shelf.gain.value = 0;
      const routeGain = ctx.createGain();
      routeGain.gain.value = 1;
      this._speakerCut = cut;
      this._speakerCut2 = cut2;
      this._speakerShelf = shelf;
      this._routeGain = routeGain;
      this._master.connect(cut);
      cut.connect(cut2);
      cut2.connect(shelf);
      shelf.connect(routeGain);
      this._attachMasterCeiling(routeGain);
      this._routeReady = true;
    }
    this._attachGuitarBus();
    this._applyRoute(false);
  }

  /** Плавно сдвинуть параметр. Первый вызов ставит значение сразу, без свипа. */
  _glideParam(param, value, smooth) {
    const ctx = this.ctx;
    if (!param || !ctx) return;
    if (!smooth) {
      try { param.cancelScheduledValues(ctx.currentTime); } catch { /* */ }
      param.value = value;
      return;
    }
    const t = ctx.currentTime;
    try {
      param.cancelScheduledValues(t);
      param.setValueAtTime(param.value, t);
      param.setTargetAtTime(value, t, 0.02);
    } catch {
      param.value = value;
    }
  }

  /**
   * Оба среза и полка едут вместе.
   * builtin: мастер 155 Гц, полка −6.5 дБ на 2.5 кГц.
   * bt-speaker: гитара 100 Гц, мастер прозрачный.
   * bt-phones: полка −4 дБ на 3.5 кГц, гейн 0.5.
   * wired / full: оба среза 20 Гц, полка 0, гейн 1.
   */
  _applyRoute(smooth) {
    const route = this._audioRoute();
    const builtin = route === "builtin";
    const btSpeaker = route === "bt-speaker";
    const btPhones = route === "bt-phones";
    const masterHz = builtin ? 155 : 20;
    const guitarHz = btSpeaker ? 100 : 20;
    const shelfHz = btPhones ? 3500 : 2500;
    const shelfDb = builtin ? -6.5 : btPhones ? -4 : 0;
    const gain = btPhones ? 0.5 : 1;
    this._glideParam(this._speakerCut?.frequency, masterHz, smooth);
    this._glideParam(this._speakerCut2?.frequency, masterHz, smooth);
    this._glideParam(this._guitarHpf?.frequency, guitarHz, smooth);
    this._glideParam(this._guitarTrim?.gain, this._guitarInputGain(builtin), smooth);
    this._glideParam(this._speakerShelf?.frequency, shelfHz, smooth);
    this._glideParam(this._speakerShelf?.gain, shelfDb, smooth);
    this._glideParam(this._routeGain?.gain, gain, smooth);
    if (this._masterCeil) this._masterCeil.curve = this._masterCeilingCurve(builtin);
    if (this._guitarCeil) this._guitarCeil.curve = this._guitarCeilingCurve(builtin);
    if (this._finalCeil) this._finalCeil.curve = this._finalCeilingCurve(builtin);
    this._routeId = route;
  }

  /**
   * Потолок всего микса. Касательная в колене равна 1.
   * Наушники: линейно до 0,80, асимптота 0,98.
   * Динамик: линейно до 0,55, асимптота 0,82. Фильтры уже стоят до него,
   * иначе субниз открывает колено и сажает остальной микс.
   * WaveShaper видит только −1…1, поэтому перед ним 1/4 и после ×4.
   */
  _masterCeilingCurve(speaker) {
    const n = 4096;
    const headroom = 4;
    const knee = speaker ? 0.55 : 0.8;
    const span = speaker ? 0.27 : 0.18;
    const curve = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const x = ((i / (n - 1)) * 2 - 1) * headroom;
      const a = x < 0 ? -x : x;
      const y = a <= knee ? a : knee + span * Math.tanh((a - knee) / span);
      curve[i] = (x < 0 ? -y : y) / headroom;
    }
    return curve;
  }

  /**
   * Финальный soft-brickwall после _limiter (после userGain × до 4).
   * s — до trim; u = s/N; Curve(u) = F(Nu)/N; y = N·Curve(u) = F(s).
   * Наушники: колено 0,90 → 0,98. Динамик: 0,70 → 0,88.
   * У |s|=N функция почти у потолка, производная ≈ 0 (tanh).
   */
  _finalCeilingCurve(speaker) {
    const n = 4096;
    const N = 4;
    const knee = speaker ? 0.7 : 0.9;
    const ceil = speaker ? 0.88 : 0.98;
    const span = ceil - knee;
    const curve = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const s = ((i / (n - 1)) * 2 - 1) * N;
      const a = s < 0 ? -s : s;
      const y = a <= knee ? a : knee + span * Math.tanh((a - knee) / span);
      curve[i] = (s < 0 ? -y : y) / N;
    }
    return curve;
  }

  _attachMasterCeiling(from) {
    const ctx = this.ctx;
    const speaker = this._phoneSpeaker();
    if (!this._masterCeil) {
      const headroom = 4;
      const trim = ctx.createGain();
      trim.gain.value = 1 / headroom;
      const shaper = ctx.createWaveShaper();
      shaper.oversample = "none";
      const makeup = ctx.createGain();
      makeup.gain.value = headroom;
      this._masterTrim = trim;
      this._masterCeil = shaper;
      this._masterMakeup = makeup;
      const userGain = ctx.createGain();
      userGain.gain.value = this._masterLevel;
      const limiter = ctx.createDynamicsCompressor();
      limiter.threshold.value = -3;
      limiter.knee.value = 6;
      limiter.ratio.value = 12;
      limiter.attack.value = 0.002;
      limiter.release.value = 0.1;
      this._userGain = userGain;
      this._limiter = limiter;
    }
    // Финальная защита: _userGain → _limiter → trim → shaper → makeup → dest.
    // Параметры _limiter в этом проходе не трогаем.
    if (!this._finalCeil) {
      const finalN = 4;
      const finalTrim = ctx.createGain();
      finalTrim.gain.value = 1 / finalN;
      const finalShaper = ctx.createWaveShaper();
      finalShaper.oversample = "2x";
      const finalMakeup = ctx.createGain();
      finalMakeup.gain.value = finalN;
      this._finalTrim = finalTrim;
      this._finalCeil = finalShaper;
      this._finalMakeup = finalMakeup;
    }
    this._masterCeil.curve = this._masterCeilingCurve(speaker);
    this._finalCeil.curve = this._finalCeilingCurve(speaker);
    from.connect(this._masterTrim);
    this._masterTrim.connect(this._masterCeil);
    this._masterCeil.connect(this._masterMakeup);
    this._masterMakeup.connect(this._userGain);
    this._userGain.connect(this._limiter);
    this._limiter.connect(this._finalTrim);
    this._finalTrim.connect(this._finalCeil);
    this._finalCeil.connect(this._finalMakeup);
    this._finalMakeup.connect(ctx.destination);
  }

  // До гитарного шейпера оставляем на динамике половину буста в дБ.
  // Общий коэффициент сохраняет баланс струн и действует и на уже звучащие ноты.
  _guitarInputGain(builtin) {
    const boost = builtin ? Math.max(1, this._masterLevel) : 1;
    return 1 / (GUITAR_HEADROOM * Math.sqrt(boost));
  }

  /**
   * Мягкий потолок суммы струн, отдельно от мастер-потолка,
   * чтобы аккорд не качал бочку.
   * Наушники: до 0,65 линейно, экспонента к 0,95.
   * Динамик: до 0,42 линейно, tanh к 0,70, касательная в колене равна 1.
   * WaveShaper видит только −1…1, поэтому кривая посчитана с запасом ×4.
   */
  _guitarCeilingCurve(speaker) {
    const n = 4096;
    const headroom = GUITAR_HEADROOM;
    const knee = speaker ? 0.42 : 0.65;
    const ceil = speaker ? 0.70 : 0.95;
    const curve = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const x = ((i / (n - 1)) * 2 - 1) * headroom;
      const a = x < 0 ? -x : x;
      let y;
      if (speaker) {
        const span = ceil - knee;
        y = a <= knee ? a : knee + span * Math.tanh((a - knee) / span);
      } else {
        y = a <= knee
          ? a
          : knee + (ceil - knee) * (1 - Math.exp(-(a - knee) / 0.45));
      }
      curve[i] = (x < 0 ? -y : y) / headroom;
    }
    return curve;
  }

  /** После шины: потолок только на полном диапазоне, затем панорама. */
  _rewireGuitarBus() {
    const ctx = this.ctx;
    const bus = this._guitarBus;
    if (!ctx || !bus || !this._master) return;
    const dest = this._guitarPan || this._master;
    const speaker = this._phoneSpeaker();
    if (this._guitarWired) return;
    try { bus.disconnect(); } catch { /* ещё не был подключён */ }
    if (!this._guitarHpf) {
      const hpf = ctx.createBiquadFilter();
      hpf.type = "highpass";
      hpf.Q.value = 0.707;
      hpf.frequency.value = 20;
      this._guitarHpf = hpf;
    }
    if (!this._guitarCeil) {
      const trim = ctx.createGain();
      trim.gain.value = this._guitarInputGain(speaker);
      const shaper = ctx.createWaveShaper();
      shaper.oversample = "none";
      const makeup = ctx.createGain();
      makeup.gain.value = GUITAR_HEADROOM;
      this._guitarTrim = trim;
      this._guitarCeil = shaper;
      this._guitarMakeup = makeup;
    }
    this._guitarCeil.curve = this._guitarCeilingCurve(speaker);
    bus.connect(this._guitarHpf);
    this._guitarHpf.connect(this._guitarTrim);
    this._guitarTrim.connect(this._guitarCeil);
    this._guitarCeil.connect(this._guitarMakeup);
    this._guitarMakeup.connect(dest);
    this._guitarWired = true;
  }

  /**
   * Шина гитары: при барабанах чуть тише (−1.7 дБ), и всегда слегка вправо.
   * Щелчки и барабаны остаются в _master, строго по центру.
   */
  _attachGuitarBus() {
    const ctx = this.ctx;
    if (!ctx || !this._master) return;
    if (!this._guitarBus) {
      this._guitarBus = ctx.createGain();
      try {
        this._guitarPan = ctx.createStereoPanner();
        this._guitarPan.pan.value = 0.18;
        this._guitarPan.connect(this._master);
      } catch {
        this._guitarPan = null;
      }
    }
    this._rewireGuitarBus();
    const duck = this.soundPreset === "drums" && this.drumsSound !== false ? 0.82 : 1;
    this._guitarRest = duck;
    const t = ctx.currentTime;
    try {
      this._guitarBus.gain.cancelScheduledValues(t);
      this._guitarBus.gain.setValueAtTime(this._guitarBus.gain.value, t);
      this._guitarBus.gain.linearRampToValueAtTime(duck, t + 0.03);
    } catch {
      this._guitarBus.gain.value = duck;
    }
  }

  /**
   * На клетке с бочкой гитара на 20 мс садится до 0,70 и за 25 мс
   * возвращается к базе барабанов. Старт струны не сдвигается.
   */
  _duckGuitarForKick(time) {
    const bus = this._guitarBus;
    const ctx = this.ctx;
    if (!bus || !ctx || this.soundPreset !== "drums") return;
    const g = bus.gain;
    const t = Math.max(ctx.currentTime, Number.isFinite(time) ? time : ctx.currentTime);
    const rest = this._guitarRest > 0 ? this._guitarRest : 0.82;
    const dip = Math.min(rest, 0.70);
    try {
      g.cancelScheduledValues(t);
      g.setValueAtTime(dip, t);
      g.setValueAtTime(dip, t + 0.020);
      g.linearRampToValueAtTime(rest, t + 0.045);
    } catch { /* соседняя бочка не должна оборвать очередь */ }
  }

  _isNativeApp() {
    try {
      return !!(window.MetroNative && typeof window.MetroNative.readWwwAsset === "function");
    } catch {
      return false;
    }
  }

  _warmNative() {
    try {
      if (window.MetroNative && typeof window.MetroNative.warmAudio === "function") {
        window.MetroNative.warmAudio();
      }
    } catch { /* браузер без моста */ }
  }

  /** Вызов из pointerdown / начала жеста, без await: жест ещё жив. */
  unlockFromGesture() {
    if (this.running) return;
    this._createContext();
    if (!this.ctx) return;
    if (this.ctx.state === "suspended") {
      this._resumePromise = this.ctx.resume().catch(() => {});
    }
    this._attachMaster();
    // Pro-era playPrime (слышимый толчок на Старт) снят: выход держит keep-alive.
    if (this._isNativeApp()) this.startKeepAlive();
    this._warmNative();
  }

  /**
   * Повторно цепляем выход к динамику, пока жест ещё жив.
   * suspend() здесь нельзя: его resume() случается уже после жеста,
   * и WebView оставляет контекст suspended — метроном молчит до Настроек.
   */
  async reopenSink() {
    if (!this._isNativeApp()) return;
    const ctx = this.ctx;
    if (!ctx || this.running) return;
    this.startKeepAlive();
    if (this._sinkLive) return;
    if (ctx.state === "suspended") {
      try { this._resumePromise = ctx.resume().catch(() => {}); } catch { /* */ }
    }
    this._attachMaster();
    if (this._resumePromise) {
      try {
        await Promise.race([
          this._resumePromise,
          new Promise((resolve) => setTimeout(resolve, 200)),
        ]);
      } catch { /* */ }
      this._resumePromise = null;
    }
    this._sinkLive = ctx.state === "running";
  }

  async ensureAudio() {
    this._createContext();
    if (!this.ctx) return;
    // reopenSink до первого await успевает resume() внутри жеста Старта.
    await this.reopenSink();
    // Холодный старт: часы могут прыгнуть, и щелчок через прыжок пропадает.
    // Уже идущие часы не ждём заново — иначе перед каждым Стартом тишина.
    if (!(this._clockStable && this.ctx.state === "running")) {
      await this.waitForRunningClock();
      if (this.ctx.state === "running") this._clockStable = true;
    }
    const kick = this._wantsPhoneKick();
    const speaker = this._phoneSpeaker();
    if (!this.buffers || this._presetBuilt !== this.soundPreset || this._phoneKickOn !== kick || this._phoneSpeakerOn !== speaker) {
      this.buffers = this._buildBuffers();
      this._presetBuilt = this.soundPreset;
      this._attachMaster();
    } else if (this._routeId !== this._audioRoute()) {
      this._applyRoute(true);
    }
    if (VOICE_COUNT_ENABLED && isVoicePreset(this.soundPreset)) {
      // Decode the pack before the first beat so nothing is fetched mid-count.
      await this.loadVoice();
    }
  }

  /** resume() на WebView иногда не завершается и держит Старт навсегда. */
  _resumeLimited(ms = 250) {
    const ctx = this.ctx;
    if (!ctx || ctx.state === "running") return Promise.resolve();
    return Promise.race([
      ctx.resume().catch(() => {}),
      new Promise((resolve) => setTimeout(resolve, ms)),
    ]);
  }

  /** Ждём ровный ход часов, а не первый рывок currentTime. */
  async waitForRunningClock() {
    const ctx = this.ctx;
    if (!ctx) return;
    // В браузере достаточно убедиться, что часы поехали.
    if (!this._isNativeApp()) {
      const started = ctx.currentTime;
      for (let i = 0; i < 8; i++) {
        if (ctx.state === "suspended") await this._resumeLimited();
        if (ctx.state === "running" && ctx.currentTime > started + 0.01) return;
        await new Promise((resolve) => setTimeout(resolve, 16));
      }
      return;
    }
    let last = ctx.currentTime;
    for (let i = 0; i < 8; i++) {
      if (ctx.state === "suspended") await this._resumeLimited(200);
      await new Promise((resolve) => setTimeout(resolve, 20));
      const now = ctx.currentTime;
      const delta = now - last;
      last = now;
      // Один ровный шаг часов достаточен: копить 60 мс было слышно как задержку Старта.
      if (ctx.state === "running" && delta > 0.005 && delta < 0.05) return;
    }
  }

  /**
   * Момент, который слушатель слышит сейчас.
   * На WebView outputLatency часто только baseLatency (~20 мс), а динамик
   * отстаёт заметно сильнее — сетка протапа тогда убегает вперёд от щелчка.
   */
  speakerLeadSec() {
    let lat = this.outputLatencySec();
    if (this._isNativeApp() && lat < 0.09) lat = 0.09;
    return lat;
  }

  heardTime() {
    if (!this.ctx) return 0;
    return this.ctx.currentTime - this.speakerLeadSec();
  }

  _clearVisualTicks() {
    this._pendingVisual = [];
    if (this._visualRaf) cancelAnimationFrame(this._visualRaf);
    this._visualRaf = 0;
  }

  _armVisual(targetAudioTime, callback, nearest = false) {
    if (!this._pendingVisual) this._pendingVisual = [];
    this._pendingVisual.push({ targetAudioTime, callback, nearest: !!nearest });
    if (this._visualRaf) return;
    const step = (ts) => {
      this._visualRaf = 0;
      this._noteFrame(ts);
      if (!this.ctx) {
        this._pendingVisual = [];
        return;
      }
      const now = this.ctx.currentTime;
      const half = this._visualHalfSec();
      const keep = [];
      const due = [];
      let latest = null;
      for (const ev of this._pendingVisual) {
        const gate = ev.nearest ? ev.targetAudioTime - half : ev.targetAudioTime;
        if (now < gate) {
          keep.push(ev);
          continue;
        }
        if (ev.nearest) {
          if (!latest || ev.targetAudioTime >= latest.targetAudioTime) latest = ev;
        } else due.push(ev);
      }
      this._pendingVisual = keep;
      for (const ev of due) {
        try { ev.callback(); } catch { /* кадр подсветки не роняет метроном */ }
      }
      if (latest) {
        try { latest.callback(); } catch { /* кадр подсветки не роняет метроном */ }
      }
      if (keep.length) this._visualRaf = requestAnimationFrame(step);
    };
    this._visualRaf = requestAnimationFrame(step);
  }

  /** Секунды от currentTime до динамика. outputLatency уже включает буфер контекста. */
  outputLatencySec() {
    if (!this.ctx) return 0;
    const out = Number(this.ctx.outputLatency);
    const base = Number(this.ctx.baseLatency) || 0;
    const lat = Number.isFinite(out) && out > 0 ? out : base;
    return Math.max(0, Math.min(0.35, lat));
  }

  /** 0–100: (v/100)². 100–200: +6 дБ на каждые 50% (150 → +6 дБ / gain 2, 200 → +12 дБ / gain 4). */
  _outputGainFor(percent) {
    const v = Math.max(0, Math.min(200, Number(percent) || 0));
    if (v <= 100) return (v / 100) ** 2;
    const db = ((v - 100) / 50) * 6;
    return 10 ** (db / 20);
  }

  /** Общая громкость 0–200. 100 — эталон. Выше — буст перед лимитером. */
  setMasterVolume(percent) {
    const n = Number(percent);
    const pct = Number.isFinite(n) ? Math.max(0, Math.min(200, n)) : 100;
    this._masterLevel = this._outputGainFor(pct);
    const g = this._userGain?.gain;
    if (!g || !this.ctx) return;
    const now = this.ctx.currentTime;
    g.cancelScheduledValues(now);
    g.setValueAtTime(g.value, now);
    g.linearRampToValueAtTime(this._masterLevel, now + 0.03);
    const trim = this._guitarTrim?.gain;
    if (trim && this._routeId === "builtin") {
      trim.cancelScheduledValues(now);
      trim.setValueAtTime(trim.value, now);
      trim.linearRampToValueAtTime(this._guitarInputGain(true), now + 0.03);
    }
  }

  setSettings(s = {}) {
    if (s.bpm != null) this.bpm = Math.max(20, Math.min(300, Math.round(Number(s.bpm) * 100) / 100));
    if (s.beats != null) this.beats = Math.max(2, Math.min(9, Number(s.beats) || 4));
    if (s.subdiv != null) this.subdiv = normalizeSubdiv(s.subdiv);
    if (s.pattern != null) this.pattern = s.pattern;
    if ("barPatterns" in s) {
      this.barPatterns = Array.isArray(s.barPatterns) && s.barPatterns.length ? s.barPatterns : null;
    }
    if ("soundEnabled" in s) this.soundEnabled = !!s.soundEnabled;
    if ("playBars" in s) this.playBars = Math.max(0, Math.min(32, s.playBars | 0));
    if ("muteBars" in s) this.muteBars = Math.max(0, Math.min(32, s.muteBars | 0));
    if ("tempoByBar" in s) this.tempoByBar = Array.isArray(s.tempoByBar) && s.tempoByBar.length ? s.tempoByBar : null;
    if ("tempoByStep" in s) this.tempoByStep = Array.isArray(s.tempoByStep) && s.tempoByStep.length ? s.tempoByStep : null;
    if ("tempoGlide" in s) this.tempoGlide = !!s.tempoGlide;
    if ("clickWholes" in s) this.clickWholes = !!s.clickWholes;
    if ("clickSelected" in s) this.clickSelected = !!s.clickSelected;
    if ("vibeEnabled" in s) this.vibeEnabled = !!s.vibeEnabled;
    if ("accentBeat1" in s) this.accentBeat1 = !!s.accentBeat1;
    if ("soundPreset" in s) this.setSoundPreset(s.soundPreset);
    if (VOICE_COUNT_ENABLED && "beats" in s && isVoicePreset(this.soundPreset)) {
      // Meter changed: the pack needs a different set of words.
      this.voiceBuffers = null;
      this._voiceLoading = null;
      this.loadVoice();
    }
    if ("drums" in s) this.drums = s.drums || null;
    if ("drumsSound" in s) {
      this.drumsSound = !!s.drumsSound;
      this._attachGuitarBus();
    }
    if ("loopBars" in s) this.loopBars = Math.max(1, Number(s.loopBars) | 0 || 1);
    if ("guitarGain" in s) {
      const g = Number(s.guitarGain);
      this.guitarGain = Number.isFinite(g) ? Math.max(0, Math.min(1, g)) : this.guitarGain;
    }
    if ("guitarEnabled" in s) {
      const on = !!s.guitarEnabled;
      if (!on && this.guitarEnabled) this._dampGuitar(this.ctx?.currentTime);
      this.guitarEnabled = on;
    }
    if ("guitarUpGain" in s) {
      const g = Number(s.guitarUpGain);
      this.guitarUpGain = Number.isFinite(g) ? Math.max(0.15, Math.min(1, g)) : this.guitarUpGain;
    }
    if ("guitarUpBright" in s) {
      const b = Number(s.guitarUpBright);
      this.guitarUpBright = Number.isFinite(b) ? Math.max(1, Math.min(2, b)) : this.guitarUpBright;
    }
  }

  async start() {
    return this.startFrom(0, 0);
  }

  /**
   * Поставить первую долю на audio clock сразу, вместе со щелчками счёта.
   * Без ensureAudio, stop и cancelPendingAudio: поздний startFrom снимал
   * уже поставленную долю и ставил её заново после паузы.
   */
  cueStart(beat = 0, bar = 0, at) {
    if (!this.ctx || !Number.isFinite(at)) return false;
    if (this.running) return true;
    this._stopAudition();
    this.running = true;
    const n = Math.max(1, (this.patternForBar(bar | 0) || this.pattern || "----").length);
    this.beatIndex = Math.max(0, Math.min(n - 1, beat | 0));
    this.barCount = Math.max(0, bar | 0);
    this._clicks = [];
    this._noteLog = [];
    this.nextNoteTime = at;
    this.startKeepAlive();
    this.scheduler();
    return true;
  }

  /**
   * Старт с конкретной доли.
   * @param {{ at?: number|null }} opts
   *   at — абсолютное audioTime первой доли (после count-in); без лишнего lead.
   */
  async startFrom(beat = 0, bar = 0, { at = null } = {}) {
    const warm = this.ctx
      && this.ctx.state === "running"
      && this._presetBuilt === this.soundPreset
      && this.hasBuffers();
    // Count-in уже прогрел часы. Повторный waitForRunningClock на WebView
    // съедает 60–400 мс и отодвигает первую долю — слышно как пауза.
    if (!warm) await this.ensureAudio();
    if (this.running) this.stop({ silent: true });
    this._stopAudition();
    this.running = true;
    const n = Math.max(1, (this.patternForBar(bar | 0) || this.pattern || "----").length);
    this.beatIndex = Math.max(0, Math.min(n - 1, beat | 0));
    this.barCount = Math.max(0, bar | 0);
    this._clicks = [];
    this._noteLog = [];
    const now = this.ctx.currentTime;
    if (at != null && Number.isFinite(at)) {
      // Точная стыковка с концом подготовки — без второго «зазора»
      this.nextNoteTime = Math.max(at, now);
    } else {
      // Минимальный lead: путь уже прогрет keep-alive / count-in.
      // Большой lead (60ms+) на высоких BPM ощущается как опоздание 1-й доли.
      this.nextNoteTime = now + 0.02;
    }
    this.startKeepAlive();
    this.scheduler();
  }

  stop({ silent = false } = {}) {
    this.running = false;
    this._clicks = [];
    this._noteLog = [];
    if (this.timerId != null) {
      clearTimeout(this.timerId);
      this.timerId = null;
    }
    this.stopKeepAlive();
    this._clearVisualTicks();
    // Стоп = сразу тишина (count-in и очередь кликов)
    this.cancelPendingAudio();
    if (!silent) this.onTick(-1, 0);
  }

  /**
   * Держит AudioTrack открытым между ударами.
   * 0.00001 на 16-битном выходе WebView округляется в ноль: для дерева
   * это незаметно (щелчок почти сразу), для барабанов пауза длиннее —
   * дорожка засыпает, и звук возвращается только со следующего жеста.
   * 28 Гц динамик телефона почти не воспроизводит.
   */
  startKeepAlive() {
    if (this._keepAlive) return;
    if (!this.ctx) return;
    try {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      const native = this._isNativeApp();
      osc.frequency.value = native ? 28 : 40;
      // На телефоне у порога 16 бит: выход не засыпает и старт не щёлкает.
      g.gain.value = native ? 0.0003 : 0.00001;
      osc.connect(g);
      g.connect(this._master || this.ctx.destination);
      osc.start();
      this._keepAlive = { osc, g };
    } catch {
      this._keepAlive = null;
    }
  }

  stopKeepAlive() {
    const ka = this._keepAlive;
    this._keepAlive = null;
    if (!ka) return;
    const ctx = this.ctx;
    try {
      if (ctx && ka.g) {
        const t = ctx.currentTime;
        ka.g.gain.cancelScheduledValues(t);
        ka.g.gain.setValueAtTime(ka.g.gain.value, t);
        ka.g.gain.linearRampToValueAtTime(0, t + 0.02);
        ka.osc.stop(t + 0.028);
      } else {
        ka.osc.stop();
      }
    } catch { /* ignore */ }
  }

  /**
   * Щелчок тапа сразу, без waitForRunningClock.
   * preview() на каждый тап заново греет часы (доли секунды) — отсюда
   * задержка, а скачок currentTime сбивает гид в пачку щелчков.
   */
  playTap() {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== "running" || !this.hasBuffers()) {
      void this.preview("whole");
      return;
    }
    const when = ctx.currentTime + 0.03;
    if (this.soundPreset === "drums" || isVoicePreset(this.soundPreset)) {
      this.playBeatAt(when, { accent: true, beat: 0, beats: Math.max(2, this.beats) });
      return;
    }
    const buf = this.buffers?.whole || this.buffers?.accent;
    this.playBuffer(buf, when, 1);
  }

  /** One-shot preview of the current preset (for UI buttons / sound picker). */
  async preview(kind = "whole") {
    await this.ensureAudio();
    const when = this.ctx.currentTime + 0.02 + this.outputLatencySec() * 0.1;
    if (isVoicePreset(this.soundPreset)) {
      const buf = this.voiceBuffers?.[0];
      // Чуть вперёд от «now», иначе на WebView клик иногда глохнет в прошлом
      if (buf) this.playBuffer(buf, when, 1);
      return;
    }
    const buf = this.buffers?.[kind] || this.buffers?.whole || this.buffers?.kick;
    // Чуть вперёд от «now», иначе на WebView клик иногда глохнет в прошлом
    this.playBuffer(buf, when, 1);
  }

  cellIntervalSec() {
    return 60 / (this.bpm * Math.max(1, this.subdiv));
  }

  bpmForBar(bar) {
    const list = this.tempoByBar;
    if (!list || !list.length) return this.bpm;
    const loop = list.length;
    const i = ((bar % loop) + loop) % loop;
    const v = Number(list[i]);
    return Number.isFinite(v) ? v : this.bpm;
  }

  cellIntervalForBar(bar) {
    return 60 / (this.bpmForBar(bar) * Math.max(1, this.subdiv));
  }

  /** BPM of one grid cell. tempoByStep is one pass of the song, cell by cell. */
  bpmForCell(bar, beat) {
    const list = this.tempoByStep;
    const spb = Math.max(1, (this.pattern || "-").length);
    if (!list || !list.length) return this.bpmForBar(bar);
    const loopBars = Math.max(1, this.loopBars || 1);
    const barInLoop = ((bar % loopBars) + loopBars) % loopBars;
    const i = barInLoop * spb + Math.max(0, beat | 0);
    const v = Number(list[Math.min(list.length - 1, i)]);
    return Number.isFinite(v) ? v : this.bpm;
  }

  cellIntervalForBeat(bar, beat) {
    return 60 / (this.bpmForCell(bar, beat) * Math.max(1, this.subdiv));
  }

  noteClick(when, bpm, dur, x0, x1, bpmNext) {
    if (!this._clicks) this._clicks = [];
    this._clicks.push({ when, bpm, dur, x0, x1, bpmNext });
    if (this._clicks.length > 80) this._clicks.splice(0, this._clicks.length - 80);
  }

  /** Where the sounding tempo is right now, for a smooth BPM readout. */
  tempoGlance() {
    const clicks = this._clicks;
    if (!this.ctx || !clicks?.length) return null;
    const now = this.ctx.currentTime;
    let i = 0;
    while (i + 1 < clicks.length && clicks[i + 1].when <= now + 0.0001) i++;
    const c = clicks[i];
    if (now < c.when) return { bpm: c.bpm, x: c.x0, moving: false };
    const t = c.dur > 0 ? Math.min(1, (now - c.when) / c.dur) : 0;
    const next = Number.isFinite(c.bpmNext) ? c.bpmNext : c.bpm;
    return {
      bpm: c.bpm + (next - c.bpm) * t,
      x: c.x0 + (c.x1 - c.x0) * t,
      moving: Math.abs(next - c.bpm) > 0.05,
    };
  }


  /**
   * Play the preset's beat sound at an explicit audio time.
   * Used by the count-in and the rhythm guide so they follow the chosen pack
   * instead of hard-coding buffer names.
   */
  playBeatAt(time, { accent = false, beat = 0, beats = 0 } = {}) {
    if (!this.ctx) return false;
    if (isVoicePreset(this.soundPreset)) {
      // Sample-accurate: the word is a plain buffer, placed on the audio clock.
      // Count-in stays a bit quieter than the main count.
      const buf = this.voiceBuffers?.[beat | 0] || this.voiceBuffers?.[0];
      if (!buf) return false;
      this.playBuffer(buf, time, accent ? 0.85 : 0.75);
      return true;
    }
    if (!this.buffers) return false;
    // Drums pack counts in with drumsticks, not with a metronome click.
    // Each count is its own impact: random bounce, and a slight lift on
    // beats 1 and 3 (or the last click when the meter has no 3rd beat).
    if (this.soundPreset === "drums") {
      if (this.drumsSound === false) return false;
      const n = beats | 0;
      const b = beat | 0;
      const lift = n > 0 && (b === 0 || b === 2 || (n < 3 && b === n - 1));
      const raw = renderSticks({ pitch: lift ? 1.03 : 1 });
      const sticks = audioBufferFromRaw(this.ctx, raw);
      if (!sticks) return false;
      const gain = (accent ? 1 : 0.8) * (lift ? 1.15 : 1);
      this.playBuffer(sticks, time, gain);
      return true;
    }
    const buf = accent
      ? (this.buffers.accent || this.buffers.whole || this.buffers.kick)
      : (this.buffers.whole || this.buffers.accent || this.buffers.hat);
    if (!buf) return false;
    this.playBuffer(buf, time, accent ? 1 : 0.62);
    return true;
  }

  /** True once the current preset has usable buffers. */
  /** True when the current pack has anything to play (drives the count-in). */
  hasBuffers() {
    if (isVoicePreset(this.soundPreset)) {
      return !!this.voiceBuffers && this.voiceBuffers.length > 0;
    }
    return !!this.buffers
      && (!!this.buffers.whole || !!this.buffers.accent || !!this.buffers.kick);
  }

  /** Silent-ish buffer used to warm the audio path before the count-in. */
  warmupBuffer() {
    if (isVoicePreset(this.soundPreset)) return this.voiceBuffers?.[0] || null;
    return this.buffers?.whole || this.buffers?.accent || this.buffers?.kick || null;
  }

  scheduler() {
    if (!this.running) return;
    if (this._routeId !== this._audioRoute()) {
      const kick = this._wantsPhoneKick();
      const speaker = this._phoneSpeaker();
      if (this._phoneKickOn !== kick || this._phoneSpeakerOn !== speaker) {
        this.buffers = this._buildBuffers();
      }
      this._applyRoute(true);
    }
    // Горизонт 0.5 с — запас при hitch UI (FX-отрисовка и т.п.)
    const horizon = 0.5;
    const now = this.ctx.currentTime;
    while (this.nextNoteTime < now + horizon) {
      let when = this.nextNoteTime;
      if (when < now - 0.08) {
        // Сильно отстали — догоняем без кучи запоздалых щелчков
        this.nextNoteTime = now + 0.01;
        continue;
      }
      if (when < now) {
        // Чуть опоздали из‑за UI — всё равно щёлкаем (тише, чем пропуск)
        when = now + 0.004;
      }
      // Absolute step *inside the loop*, used to look up painted drum accents.
      // barCount keeps growing forever (0,1,2,3...), so it must be wrapped:
      // drum accents are stored per loop cell (0..loopSteps-1).
      const bpmNow = this.bpmForCell(this.barCount, this.beatIndex);
      const dur = 60 / (bpmNow * Math.max(1, this.subdiv));
      const spb = Math.max(1, (this.pattern || "-").length);
      const loopBars = Math.max(1, this.loopBars || 1);
      const barInLoop = ((this.barCount % loopBars) + loopBars) % loopBars;
      const x0 = barInLoop + this.beatIndex / spb;
      const x1 = barInLoop + (this.beatIndex + 1) / spb;
      const nextBeat = this.beatIndex + 1 < spb ? this.beatIndex + 1 : 0;
      const nextBar = this.beatIndex + 1 < spb ? this.barCount : this.barCount + 1;
      const nextBpm = this.tempoGlide ? this.bpmForCell(nextBar, nextBeat) : bpmNow;
      this.noteClick(when, bpmNow, dur, x0, Math.min(loopBars, x1), nextBpm);
      const cellN = Math.max(1, (this.patternForBar(this.barCount) || this.pattern || "-").length);
      const drumBars = this.barPatterns?.length || loopBars;
      const drumBar = ((this.barCount % drumBars) + drumBars) % drumBars;
      this._absStep = drumBar * cellN + this.beatIndex;
      try {
        this.scheduleNote(this.beatIndex, when, this.barCount);
      } catch { /* один сбойный щелчок не должен остановить очередь */ }
      if (!this._noteLog) this._noteLog = [];
      this._noteLog.push({
        when,
        beat: this.beatIndex,
        bar: this.barCount,
        chord: this._guitarChord || "",
      });
      if (this._noteLog.length > 80) this._noteLog.splice(0, this._noteLog.length - 80);
      this.advance();
    }
    this.timerId = setTimeout(() => this.scheduler(), 5);
  }

  advance() {
    this.nextNoteTime += this.cellIntervalForBeat(this.barCount, this.beatIndex);
    const n = Math.max(1, this.pattern.length);
    this.beatIndex++;
    if (this.beatIndex >= n) {
      this.beatIndex = 0;
      this.barCount++;
    }
  }

  patternForBar(bar) {
    if (this.barPatterns?.length) {
      const i = ((bar % this.barPatterns.length) + this.barPatterns.length) % this.barPatterns.length;
      return this.barPatterns[i] || this.pattern;
    }
    return this.pattern;
  }

  scheduleNote(beat, time, bar) {
    const pat = this.patternForBar(bar);
    const step = pat[beat] || "-";
    const marked = isSounding(step);
    const n = Math.max(1, pat.length);
    const beats = Math.max(2, this.beats || 4);
    const cellsPerBeat = n % beats === 0 ? n / beats : Math.max(1, this.subdiv);
    const downbeat = beat % cellsPerBeat === 0;
    // Two independent click layers (галочки):
    //  - wholes: классический деревянный щелчок на 1,2,3,4
    //  - selected: щелчок только на отмеченных клетках боя (не на целых, если те уже звучат)
    // Целые: только 1–2–3–4 (между долями тишина).
    // Выделенные: по отмеченным клеткам боя (галочка по умолчанию выкл.).
    const wantWhole = this.clickWholes && downbeat;
    const wantSelected = this.clickSelected && marked;
    const playN = this.playBars | 0;
    const muteN = this.muteBars | 0;
    const cycle = playN + muteN;
    const barMuted = cycle > 0 && playN > 0 && muteN > 0 && (this.barCount % cycle) >= playN;
    const audible = this.soundEnabled !== false && !this.menuSilent && !barMuted;
    // Downbeat of the bar (not just of the screen): first cell of a bar.
    const barStart = beat === 0;
    // Тот же when, что у src.start: ближе 20 мс к «сейчас» буфер сдвигается.
    const soundAt = this._bufferStart(time);

    if (this.soundPreset === "drums") {
      // Свой выключатель, не галочки щелчков: те в этом паке заблокированы.
      if (this.drumsSound !== false && !this.menuSilent && !barMuted) {
        const painted = this.drums ? this.drums.get(this._absStep) : null;
        if (painted) {
          for (const id of painted.split("+")) {
            const voice = id === "hat" && downbeat ? "hatOpen" : id;
            const buf = this.buffers?.[voice] || this.buffers?.[id];
            if (buf) {
              const g = id === "snare" ? 0.9 : id === "hat" ? 0.7 : 1;
              this.playBuffer(buf, soundAt, g);
              if (id === "kick") this._duckGuitarForKick(time);
            }
          }
        }
      }
    } else if (audible) {
      if (isVoicePreset(this.soundPreset)) {
        if (wantWhole && downbeat) {
          const beatNo = Math.floor(beat / cellsPerBeat);
          const buf = this.voiceBuffers?.[beatNo] || this.voiceBuffers?.[0];
          if (buf) this.playBuffer(buf, soundAt, barStart ? 1 : 0.85);
        }
      } else if (this.buffers) {
        const hits = pick({
          preset: this.soundPreset,
          step,
          downbeat,
          barStart,
          wantWhole,
          wantSelected,
          accentBeat1: this.accentBeat1,
        });
        if (hits.length) {
          const span = this.cellIntervalForBeat(bar, beat);
          const gap = span / 10;
          for (let k = 0; k < hits.length; k++) {
            const h = hits[k];
            const buf = this.buffers[h.buffer];
            if (!buf) continue;
            const offset = step === ":" && hits.length === 2 ? (span / 2 + (k === 0 ? -gap : gap)) : 0;
            this.playBuffer(buf, soundAt + offset, h.gain);
          }
        }
      }
    }

    // Бой гитары не зависит от галочек щелчков. Включается отдельно.
    this._scheduleGuitar(step, soundAt, bar, beat, barMuted);

    const hearAt = soundAt + this.speakerLeadSec();
    // Ближайший вызов RAF к hearAt. Вибрация ниже остаётся на своём времени.
    this._armVisual(hearAt, () => {
      if (!this.running) return;
      this.onTick(beat, bar);
    }, true);
    // Вибрация: ~28 мс до soundAt (разгон мотора), без speakerLead — иначе всегда поздно.
    if (this.vibeEnabled && downbeat && !barMuted) {
      const vibeAt = soundAt - 0.028;
      this._armVisual(vibeAt, () => {
        if (!this.running || !this.vibeEnabled) return;
        pulseVibrate(15);
      });
    }
  }

  _guitarLevel(bar, beat) {
    if (typeof this.guitarLevelFor === "function") {
      const v = Number(this.guitarLevelFor(bar, beat));
      if (Number.isFinite(v)) return Math.max(0, Math.min(1, v));
    }
    return this.guitarGain;
  }

  _scheduleGuitar(step, time, bar, beat, barMuted) {
    const blocked = !this.guitarEnabled || this.menuSilent || barMuted;
    if (blocked || !this.guitarForStep) {
      if (this._guitarChord) {
        this._dampGuitar(time);
        this._guitarChord = "";
      }
      return;
    }
    let pack = null;
    try { pack = this.guitarForStep(this._absStep); } catch { pack = null; }
    const strings = Array.isArray(pack) ? pack : pack?.strings;
    const chord = Array.isArray(pack) ? "" : (pack?.chord || "");
    if (!chord || chord === "—" || chord === "-") {
      if (this._guitarChord) this._dampGuitar(time);
      this._guitarChord = "";
      return;
    }
    const kind = strokeKind(step);
    const events = kind
      ? strumEvents(strings, {
        direction: kind.direction,
        muted: kind.muted,
        wave: kind.wave,
        pm: !!kind.pm,
        cellSec: this.cellIntervalForBeat(bar, beat),
        upGain: this.guitarUpGain,
        upBright: this._phoneSpeaker() ? Math.min(this.guitarUpBright, 1.08) : this.guitarUpBright,
      })
      : [];
    // Проход может начаться раньше доли: глушим с его первой струны.
    let startAt = time;
    for (const ev of events) startAt = Math.min(startAt, time + (ev.offset || 0));
    // Ближе 20 мс к «сейчас» старт не встанет: опоздавший проход сдвигаем целиком, не сжимаем.
    const late = this.ctx ? this.ctx.currentTime + 0.02 - startAt : 0;
    if (late > 0) {
      time += late;
      startAt += late;
    }
    if (kind?.pm) this._dampGuitar(startAt, 0.03);
    else if (chord !== this._guitarChord || kind?.muted) this._dampGuitar(startAt);
    this._guitarChord = chord;
    const level = this._guitarLevel(bar, beat);
    if (level > 0) {
      for (let i = 0; i < events.length; i++) {
        const ev = events[i];
        const buf = ev.palm ? this._palmBuffer() : this._stringBuffer(ev);
        if (!buf) continue;
        this._playGuitar(buf, time + (ev.offset || 0), level * (ev.gain || 1));
      }
    }
    if (isPairStep(step) && level > 0) {
      // Пара ведёт в следующий удар: уходит раньше вместе с его проходом, зазор тот же.
      this._playGracePair(strings, time - this._nextStrokeLead(strings, bar, beat), bar, beat, level);
    }
  }

  _nextStrokeLead(strings, bar, beat) {
    const n = Math.max(1, this.pattern.length);
    const nextBar = beat + 1 < n ? bar : bar + 1;
    const nextBeat = beat + 1 < n ? beat + 1 : 0;
    return strokeLead(strings, this._stepChar(nextBar, nextBeat), this.cellIntervalForBeat(nextBar, nextBeat));
  }

  _cachedRaw(key, make) {
    if (!this._stringCache) this._stringCache = new Map();
    const hit = this._stringCache.get(key);
    if (hit) return hit;
    const raw = make();
    const buf = audioBufferFromRaw(this.ctx, raw);
    if (!buf) return null;
    this._stringCache.set(key, buf);
    if (this._stringCache.size > 28) {
      const oldest = this._stringCache.keys().next().value;
      this._stringCache.delete(oldest);
    }
    return buf;
  }

  _stringBuffer(ev) {
    if (!this.ctx || !(ev?.hz > 0)) return null;
    const bright = Math.round((ev.bright || 1) * 100);
    const key = [
      this.ctx.sampleRate,
      ev.index | 0,
      ev.midi ?? Math.round(ev.hz * 1000),
      ev.fret | 0,
      ev.muted ? 1 : 0,
      ev.dig ? 1 : 0,
      ev.pm ? 1 : 0,
      bright,
      ev.pm && this._phoneSpeakerOn ? 1 : 0,
    ].join("|");
    return this._cachedRaw(key, () => renderString(this.ctx.sampleRate, ev, {
      muted: !!ev.muted,
      bright: ev.bright || 1,
      dig: !!ev.dig,
      pm: !!ev.pm,
      speaker: !!(ev.pm && this._phoneSpeakerOn),
    }));
  }

  _playGracePair(strings, time, bar, beat, level = this.guitarGain) {
    const events = gracePairEvents(strings, {
      cellSec: this.cellIntervalForBeat(bar, beat),
      upGain: this.guitarUpGain,
      upBright: this._phoneSpeaker() ? Math.min(this.guitarUpBright, 1.08) : this.guitarUpBright,
    });
    for (let i = 0; i < events.length; i++) {
      const ev = events[i];
      const buf = this._graceBuffer(strings, ev);
      if (!buf) continue;
      this._playGuitar(buf, time + ev.offset, level * (ev.gain || 1));
    }
  }

  _graceBuffer(strings, ev) {
    if (!this.ctx) return null;
    const key = [
      "grace",
      this.ctx.sampleRate,
      ev.up ? 1 : 0,
      Math.round((ev.dur || 0) * 1000),
      Math.round((ev.bright || 1) * 100),
      (strings || []).map((s) => (s?.silent ? "x" : s?.midi ?? Math.round((s?.hz || 0) * 1000))).join("."),
      this._phoneSpeaker() ? 1 : 0,
    ].join("|");
    return this._cachedRaw(key, () => renderGraceStrum(this.ctx.sampleRate, strings, {
      up: !!ev.up,
      dur: ev.dur,
      bright: ev.bright || 1,
      speaker: this._phoneSpeaker(),
    }));
  }

  _palmBuffer() {
    if (!this.ctx) return null;
    const key = `palm|${this.ctx.sampleRate}`;
    return this._cachedRaw(key, () => renderPalm(this.ctx.sampleRate));
  }

  /**
   * Одно медленное арпеджио формы из редактора: 6-я струна → 1-я, ~80 мс.
   * Пока идёт песня — сразу выход, до аудио и до глушения.
   * Узлы только в _auditionVoices, струны песни не трогает.
   */
  async auditionGuitar(strings) {
    if (this.running) return;
    await this.ensureAudio();
    if (this.running || !this.ctx) return;
    this._stopAudition();
    const live = (strings || [])
      .filter((s) => s && !s.silent && s.hz > 0)
      .sort((a, b) => (a.index | 0) - (b.index | 0));
    const t0 = this.ctx.currentTime + 0.03;
    for (let i = 0; i < live.length; i++) {
      const s = live[i];
      const buf = this._stringBuffer({
        index: s.index | 0,
        hz: s.hz,
        fret: Math.max(0, s.fret | 0),
        midi: s.midi,
        bright: 1,
        muted: false,
        dig: false,
        pm: false,
      });
      if (!buf) continue;
      this._playAudition(buf, t0 + i * 0.08, this.guitarGain);
    }
  }

  _stopAudition() {
    const ctx = this.ctx;
    const list = this._auditionVoices || [];
    this._auditionVoices = [];
    if (!ctx || !list.length) return;
    const t = ctx.currentTime;
    const fade = 0.02;
    for (const v of list) {
      try {
        const g = v.gain?.gain;
        if (g) {
          g.cancelScheduledValues(t);
          g.setValueAtTime(g.value, t);
          g.linearRampToValueAtTime(0, t + fade);
        }
        v.src.stop(t + fade + 0.004);
      } catch { /* ignore */ }
    }
  }

  _playAudition(buf, time, gainValue) {
    if (!buf || !this.ctx) return;
    try {
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      const gain = this.ctx.createGain();
      gain.gain.value = gainValue;
      src.connect(gain);
      gain.connect(this._guitarBus || this._master || this.ctx.destination);
      const now = this.ctx.currentTime;
      let when = Number.isFinite(time) ? time : now;
      if (when < now + 0.02) when = now + 0.02;
      try {
        src.start(when);
      } catch {
        try { src.start(this.ctx.currentTime + 0.02); } catch { return; }
      }
      const entry = { src, gain, when };
      this._auditionVoices.push(entry);
      src.onended = () => {
        const i = this._auditionVoices.indexOf(entry);
        if (i >= 0) this._auditionVoices.splice(i, 1);
      };
    } catch { /* одна струна не должна оборвать очередь */ }
  }

  _playGuitar(buf, time, gainValue) {
    if (!buf || !this.ctx) return;
    try {
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      const gain = this.ctx.createGain();
      gain.gain.value = gainValue;
      src.connect(gain);
      gain.connect(this._guitarBus || this._master || this.ctx.destination);
      const now = this.ctx.currentTime;
      let when = Number.isFinite(time) ? time : now;
      if (when < now + 0.02) when = now + 0.02;
      try {
        src.start(when);
      } catch {
        try { src.start(this.ctx.currentTime + 0.02); } catch { return; }
      }
      const entry = { src, gain, when };
      this._guitarVoices.push(entry);
      src.onended = () => {
        const i = this._guitarVoices.indexOf(entry);
        if (i >= 0) this._guitarVoices.splice(i, 1);
      };
    } catch { /* одна струна не должна оборвать очередь */ }
  }

  /**
   * Короткий спад уже звучащих струн. Щелчки метронома не трогает.
   * fadeSec 0.03 — приглушение ладонью, в том числе подряд и на короткой клетке.
   * Сначала снимаем расписание, потом ставим текущее значение, потом пандус:
   * иначе Web Audio ругается на наложение автоматизации.
   */
  _dampGuitar(time, fadeSec = 0.028) {
    const ctx = this.ctx;
    const list = this._guitarVoices || [];
    this._guitarVoices = [];
    if (!ctx || !list.length) return;
    const t = Math.max(ctx.currentTime, Number.isFinite(time) ? time : ctx.currentTime);
    const fade = Math.max(0.005, Number(fadeSec) || 0.028);
    for (const v of list) {
      try {
        const g = v.gain?.gain;
        if (g) {
          g.cancelScheduledValues(t);
          g.setValueAtTime(g.value, t);
          g.linearRampToValueAtTime(0, t + fade);
        }
        v.src.stop(t + fade + 0.004);
      } catch { /* ignore */ }
    }
  }

  /** start(time) ближе 20 мс к «сейчас» WebView выбрасывает. Подсветка берёт тот же when. */
  _bufferStart(time) {
    const now = this.ctx ? this.ctx.currentTime : 0;
    let when = Number.isFinite(time) ? time : now;
    if (when < now + 0.02) when = now + 0.02;
    return when;
  }

  playBuffer(buf, time, gainValue) {
    if (!buf || !this.ctx) return;
    try {
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      const gain = this.ctx.createGain();
      gain.gain.value = gainValue;
      src.connect(gain);
      gain.connect(this._master || this.ctx.destination);
      const when = this._bufferStart(time);
      try {
        src.start(when);
      } catch {
        try { src.start(this.ctx.currentTime + 0.02); } catch { return; }
      }
      if (!this._liveSources) this._liveSources = [];
      const entry = { src, gain, when };
      this._liveSources.push(entry);
      src.onended = () => {
        const i = this._liveSources.indexOf(entry);
        if (i >= 0) this._liveSources.splice(i, 1);
      };
    } catch { /* один щелчок не должен оборвать планировщик */ }
  }

  _absFor(bar, beat) {
    const cellN = Math.max(1, (this.patternForBar(bar) || this.pattern || "-").length);
    const loopBars = Math.max(1, this.loopBars || 1);
    const drumBars = this.barPatterns?.length || loopBars;
    const drumBar = ((bar % drumBars) + drumBars) % drumBars;
    return drumBar * cellN + (beat | 0);
  }

  _stepChar(bar, beat) {
    const pat = this.patternForBar(bar) || this.pattern || "-";
    return pat[beat] || "-";
  }

  _barIsMuted(bar) {
    const playN = this.playBars | 0;
    const muteN = this.muteBars | 0;
    const cycle = playN + muteN;
    if (!(cycle > 0 && playN > 0 && muteN > 0)) return false;
    const wrapped = ((bar % cycle) + cycle) % cycle;
    return wrapped >= playN;
  }

  _chordAtCell(bar, beat) {
    if (!this.guitarForStep) return "";
    let pack = null;
    try { pack = this.guitarForStep(this._absFor(bar, beat)); } catch { pack = null; }
    if (!pack || Array.isArray(pack)) return "";
    const chord = pack.chord || "";
    if (!chord || chord === "—" || chord === "-") return "";
    return chord;
  }

  /** Снять гитарные удары, которые ещё не начались. Щелчки не трогает. */
  _dropFutureGuitar(cutoff) {
    const voices = this._guitarVoices || [];
    const keep = [];
    for (const v of voices) {
      if (v.when != null && v.when <= cutoff) {
        keep.push(v);
        continue;
      }
      try { v.src.stop(0); } catch { /* ignore */ }
    }
    this._guitarVoices = keep;
  }

  /**
   * Аккорд добавили или сменили по ходу игры.
   * Если под уже поставленными ударами имя не менялось (новый такт в конце и т.п.) —
   * ничего не трогаем: иначе будущие проходы срывались и вставали пачкой «сейчас».
   * Щелчки метронома не трогает. Подсветку долей не сбрасывает.
   */
  resyncChart() {
    if (!this.running || !this.ctx || !this.guitarEnabled) return;
    const now = this.ctx.currentTime;
    const margin = now + 0.03;
    const log = this._noteLog || [];
    let sounded = null;
    let anyChange = false;
    for (const n of log) {
      if (n.when <= margin) sounded = n;
      const next = this._chordAtCell(n.bar, n.beat);
      if (next !== (n.chord || "")) anyChange = true;
    }
    if (!anyChange) return;

    this._dropFutureGuitar(margin);
    if (sounded) {
      const nextChord = this._chordAtCell(sounded.bar, sounded.beat);
      if (nextChord !== (sounded.chord || "")) {
        this._guitarChord = sounded.chord || "";
        this._absStep = this._absFor(sounded.bar, sounded.beat);
        this._scheduleGuitar(
          this._stepChar(sounded.bar, sounded.beat),
          now,
          sounded.bar,
          sounded.beat,
          this._barIsMuted(sounded.bar),
        );
        sounded.chord = this._guitarChord || "";
      } else {
        this._guitarChord = sounded.chord || "";
      }
    }
    // Не сдвигать почти наступившие удары к «сейчас» — иначе слышен общий срыв.
    const earliest = now + 0.025;
    for (const n of log) {
      if (n.when <= margin || n.when < earliest) continue;
      this._absStep = this._absFor(n.bar, n.beat);
      this._scheduleGuitar(
        this._stepChar(n.bar, n.beat),
        n.when,
        n.bar,
        n.beat,
        this._barIsMuted(n.bar),
      );
      n.chord = this._guitarChord || "";
    }
    if (sounded) {
      this._guitarChord = this._chordAtCell(sounded.bar, sounded.beat) || sounded.chord || "";
    }
  }

  /** Снять клики, которые ещё не начались (текущий дозвучит). */
  cancelFutureAudio() {
    const list = this._liveSources || [];
    const now = this.ctx ? this.ctx.currentTime : 0;
    const keep = [];
    for (const entry of list) {
      const src = entry?.src || entry;
      const when = entry?.when;
      if (when != null && when <= now + 0.002) {
        keep.push(entry);
        continue;
      }
      try { src.stop(0); } catch { /* ignore */ }
    }
    this._liveSources = keep;
    const voices = this._guitarVoices || [];
    if (!voices.length) return;
    const guitarKeep = [];
    for (const v of voices) {
      if (v.when != null && v.when <= now + 0.002) {
        guitarKeep.push(v);
        continue;
      }
      try { v.src.stop(0); } catch { /* ignore */ }
    }
    this._guitarVoices = guitarKeep;
    if (!guitarKeep.length) this._guitarChord = "";
  }

  /** Снять все one-shot клики, включая текущий (протап / preview). */
  cancelPendingAudio() {
    const list = this._liveSources || [];
    this._liveSources = [];
    const ctx = this.ctx;
    const t = ctx ? ctx.currentTime : 0;
    for (const entry of list) {
      const src = entry?.src || entry;
      try {
        const g = entry?.gain?.gain;
        if (g && ctx) {
          g.cancelScheduledValues(t);
          g.setValueAtTime(g.value, t);
          g.linearRampToValueAtTime(0, t + 0.012);
          src.stop(t + 0.018);
        } else {
          src.stop(0);
        }
      } catch { /* ignore */ }
    }
    this._dampGuitar(t);
    this._guitarChord = "";
  }
}

function pulseVibrate(ms) {
  try {
    if (window.MetroNative && typeof window.MetroNative.vibrate === "function") {
      window.MetroNative.vibrate(ms | 0);
      return;
    }
  } catch { /* ignore */ }
  if (typeof navigator !== "undefined" && navigator.vibrate) {
    try { navigator.vibrate(ms); } catch { /* ignore */ }
  }
}
