import { stripPair } from "./theory.js?v=ux30";

/**
 * Sound presets for the metronome.
 *
 * Every sound is synthesised here — no audio files in the package.
 * A preset decides which buffer plays on which grid cell; the scheduler in
 * metronome.js only asks `presetBuffers()` once and `pick()` per cell, so the
 * audio path (look-ahead scheduling on AudioContext.currentTime) is untouched.
 *
 * Presets are exclusive: switching to "drums" replaces the wood/tick layers
 * instead of mixing them (mixing two tick sounds produces mud).
 */

export const SOUND_PRESETS = [
  { id: "wood", label: "Дерево", labelEn: "Woodblock", pro: false },
  { id: "digital", label: "Электро", labelEn: "Digital", pro: false },
  { id: "drums", label: "Барабаны", labelEn: "Drums", pro: false },
  { id: "voice_en", label: "Голос EN", labelEn: "Voice EN", pro: false },
  { id: "voice_ru", label: "Голос RU", labelEn: "Voice RU", pro: false },
];

export const SOUND_IDS = SOUND_PRESETS.map((p) => p.id);

export function normalizeSoundPreset(id) {
  return SOUND_IDS.includes(id) ? id : "wood";
}

export function isVoicePreset(id) {
  return id === "voice_en" || id === "voice_ru";
}

/**
 * Голосовой счёт выключен, пока пак не обязателен для запуска.
 * Файлы и загрузчик остаются; движок в этом режиме не ждёт их.
 */
export const VOICE_COUNT_ENABLED = false;

/** Пак, которым реально щёлкаем. Голос временно заменяется деревом. */
export function playbackPreset(id) {
  const next = normalizeSoundPreset(id);
  if (!VOICE_COUNT_ENABLED && isVoicePreset(next)) return "wood";
  return next;
}

/* ------------------------------------------------------------------ */
/* Generators: every function writes samples into a Float32Array.      */
/* ------------------------------------------------------------------ */

function buffer(sampleRate, seconds) {
  const n = Math.max(1, Math.floor(sampleRate * seconds));
  const data = new Float32Array(n);
  return { data, sampleRate };
}

/** Rounded wood tick — the current classic click. */
function genWoodTick() {
  const { data, sampleRate: sr } = buffer(22050, 0.09);
  let noise = 0;
  for (let i = 0; i < data.length; i++) {
    const t = i / sr;
    noise = noise * 0.78 + (Math.random() * 2 - 1) * 0.22;
    const env = Math.exp(-t / 0.018);
    const body =
      Math.sin(2 * Math.PI * (820 + 90 * Math.exp(-t / 0.008)) * t) +
      0.28 * Math.sin(2 * Math.PI * 1240 * t);
    const dust = noise * Math.exp(-t / 0.006) * 0.18;
    data[i] = (body * 0.72 + dust) * env * 0.85;
  }
  return { data, sampleRate: sr };
}

/** Wood, slightly brighter — downbeat accent. */
function genWoodAccent() {
  const { data, sampleRate: sr } = buffer(22050, 0.09);
  let noise = 0;
  for (let i = 0; i < data.length; i++) {
    const t = i / sr;
    noise = noise * 0.78 + (Math.random() * 2 - 1) * 0.22;
    const env = Math.exp(-t / 0.016);
    const body =
      Math.sin(2 * Math.PI * (920 + 110 * Math.exp(-t / 0.007)) * t) +
      0.32 * Math.sin(2 * Math.PI * 1380 * t);
    const dust = noise * Math.exp(-t / 0.005) * 0.28;
    data[i] = (body * 0.78 + dust) * env * 0.92;
  }
  return { data, sampleRate: sr };
}

/** Short stick tick for subdivisions. */
function genStick() {
  const { data, sampleRate: sr } = buffer(22050, 0.09);
  let noise = 0;
  for (let i = 0; i < data.length; i++) {
    const t = i / sr;
    const env = Math.exp(-t / 0.008);
    noise = noise * 0.6 + (Math.random() * 2 - 1) * 0.4;
    const body = Math.sin(2 * Math.PI * 2400 * t) * Math.exp(-t / 0.0044);
    const click = noise * Math.exp(-t / 0.004);
    data[i] = (body * 0.55 + click * 0.9) * 0.35 * env;
  }
  return { data, sampleRate: sr };
}

/** Palm mute thud for muted strum cells. */
function genMute() {
  const { data, sampleRate: sr } = buffer(22050, 0.09);
  for (let i = 0; i < data.length; i++) {
    const t = i / sr;
    const env = Math.exp(-t / 0.03);
    const thud = Math.sin(2 * Math.PI * (110 + 40 * Math.exp(-t / 0.01)) * t);
    const dust = (Math.random() * 2 - 1) * Math.exp(-t / 0.008) * 0.25;
    data[i] = (thud * 0.7 + dust) * env * 0.8;
  }
  return { data, sampleRate: sr };
}

/**
 * "Пищалка" — electronic metronome beep.
 *
 * A raw square at 22050 Hz folds harmonics above Nyquist back into the
 * audible band, and that hiss is painful after a rest. Odd harmonics stop
 * near 3.4 kHz, so it stays a beep without the needle. Beat 1 is still a
 * fifth higher and longer.
 */
function genBeep(freq, { long = false } = {}) {
  const dur = long ? 0.09 : 0.065;
  const { data, sampleRate: sr } = buffer(22050, dur);
  const decay = long ? 0.035 : 0.02;
  const cut = 3400;
  const nyquist = sr / 2;
  for (let i = 0; i < data.length; i++) {
    const t = i / sr;
    const attack = Math.min(1, t / 0.0014);
    const env = attack * Math.exp(-t / decay);
    let y = 0;
    for (let k = 1; ; k += 2) {
      const f = freq * k;
      if (f >= cut || f >= nyquist) break;
      y += Math.sin(2 * Math.PI * f * t) / k;
    }
    data[i] = y * env;
  }
  peakScale(data, 0.72);
  return { data, sampleRate: sr };
}

/**
 * Scale a rendered hit so its peak is `target`.
 * Drums are summed in the audio graph (kick + snare, kick + hat), so each
 * voice keeps headroom instead of sitting at full scale.
 */
function peakScale(data, target) {
  let peak = 0;
  for (let i = 0; i < data.length; i++) peak = Math.max(peak, Math.abs(data[i]));
  const gain = peak > 0 ? target / peak : 1;
  for (let i = 0; i < data.length; i++) data[i] *= gain;
}

/** Last milliseconds go to silence, so a buffer never ends on a click. */
function fadeOut(data, sr, ms) {
  const n = Math.min(data.length, Math.floor(sr * ms / 1000));
  const start = data.length - n;
  for (let i = 0; i < n; i++) data[start + i] *= 1 - i / n;
}

/**
 * One dull copy of the hit, about 8 ms later.
 * Low-passed so it reads as a close room, not a second stroke.
 */
function addRoom(data, sr, delaySec, gain, fc) {
  const delay = Math.round(sr * delaySec);
  if (delay < 1 || delay >= data.length) return;
  const dry = data.slice();
  const a = 1 - Math.exp((-2 * Math.PI * fc) / sr);
  let lp = 0;
  for (let i = 0; i < data.length; i++) {
    const src = i >= delay ? dry[i - delay] : 0;
    lp += a * (src - lp);
    data[i] += lp * gain;
  }
}

/**
 * Kick, built like the earlier one: a pitch drop plus a short click.
 * The click is noise under 2.5 kHz and gone within 2 ms, so it marks the
 * beat without becoming a beep. The body leaves ~72 Hz and settles near
 * 50 Hz. The decay is long enough that a couple of those cycles are still
 * audible around 110 ms. Crest at the start, so the speaker moves on the
 * beat rather than a quarter-cycle later.
 */
function genKick() {
  const sr = 44100;
  const n = Math.floor(sr * 0.17);
  const data = new Float32Array(n);
  let phase = Math.PI / 2;
  let nPrev = 0;
  let lp1 = 0;
  let lp2 = 0;
  const lpA = 1 - Math.exp((-2 * Math.PI * 2500) / sr);
  let dcPrev = 0;
  let dc = 0;
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    const f = 50 + 22 * Math.exp(-t / 0.0045);
    const body = Math.sin(phase);
    phase += (2 * Math.PI * f) / sr;
    const raw = Math.random() * 2 - 1;
    const hpN = raw - nPrev;
    nPrev = raw;
    lp1 += lpA * (hpN - lp1);
    lp2 += lpA * (lp1 - lp2);
    const tick = lp2 * Math.exp(-t / 0.00055);
    const env = Math.exp(-t / 0.066);
    const attack = Math.min(1, t / 0.0002);
    const s = (body * env + tick * 0.42) * attack;
    const y = s - dcPrev + 0.9982 * dc;
    dcPrev = s;
    dc = y;
    data[i] = y;
  }
  addRoom(data, sr, 0.008, 0.14, 1400);
  fadeOut(data, sr, 12);
  peakScale(data, 0.75);
  return { data, sampleRate: sr };
}

/**
 * Phone / Bluetooth speaker kick. The approved genKick() is unchanged.
 * Its body sits at 40 Hz: a phone speaker drops that, and a small
 * loudspeaker turns the leftover into a short tick. This copy keeps a
 * low fundamental for headphones and adds short knocks at 130 and 230 Hz
 * (what a small cone can actually move) plus a slightly longer beater click.
 * No room slap — on a phone it reads as a second hit.
 */
function genKickPhone() {
  const sr = 44100;
  const n = Math.floor(sr * 0.15);
  const data = new Float32Array(n);
  let phase = Math.PI / 2;
  let phase2 = Math.PI / 2;
  let nPrev = 0;
  let lp1 = 0;
  let lp2 = 0;
  const lpA = 1 - Math.exp((-2 * Math.PI * 2200) / sr);
  let dcPrev = 0;
  let dc = 0;
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    const f = 64 + 36 * Math.exp(-t / 0.004);
    const body = Math.sin(phase) * Math.exp(-t / 0.045);
    phase += (2 * Math.PI * f) / sr;
    // Fixed knocks, not a swept octave: 130 Hz is what a small speaker
    // and a phone cone can move, 230 Hz still reads on a phone earpiece.
    // Both die before they become a tone.
    const knock = Math.sin(phase2) * Math.exp(-t / 0.032);
    phase2 += (2 * Math.PI * 130) / sr;
    const knockHi = Math.cos(2 * Math.PI * 230 * t) * Math.exp(-t / 0.012);
    const raw = Math.random() * 2 - 1;
    const hpN = raw - nPrev;
    nPrev = raw;
    lp1 += lpA * (hpN - lp1);
    lp2 += lpA * (lp1 - lp2);
    const tick = lp2 * Math.exp(-t / 0.0011);
    const attack = Math.min(1, t / 0.00012);
    const s = (body * 0.55 + knock * 0.95 + knockHi * 0.42 + tick * 0.4) * attack;
    const y = s - dcPrev + 0.994 * dc;
    dcPrev = s;
    dc = y;
    data[i] = y;
  }
  fadeOut(data, sr, 10);
  peakScale(data, 0.7);
  return { data, sampleRate: sr };
}

function biquadCoeffs(sr, freq, { kind, q = 0.707, db = 0 } = {}) {
  const w0 = (2 * Math.PI * freq) / sr;
  const cos = Math.cos(w0);
  const sin = Math.sin(w0);
  const alpha = sin / (2 * q);
  let b0 = 1;
  let b1 = 0;
  let b2 = 0;
  let a0 = 1;
  let a1 = 0;
  let a2 = 0;
  if (kind === "hpf") {
    b0 = (1 + cos) / 2;
    b1 = -(1 + cos);
    b2 = (1 + cos) / 2;
    a0 = 1 + alpha;
    a1 = -2 * cos;
    a2 = 1 - alpha;
  } else {
    const A = 10 ** (db / 40);
    b0 = 1 + alpha * A;
    b1 = -2 * cos;
    b2 = 1 - alpha * A;
    a0 = 1 + alpha / A;
    a1 = -2 * cos;
    a2 = 1 - alpha / A;
  }
  return {
    b0: b0 / a0,
    b1: b1 / a0,
    b2: b2 / a0,
    a1: a1 / a0,
    a2: a2 / a0,
    x1: 0,
    x2: 0,
    y1: 0,
    y2: 0,
  };
}

function biquadTick(f, x) {
  const y = f.b0 * x + f.b1 * f.x1 + f.b2 * f.x2 - f.a1 * f.y1 - f.a2 * f.y2;
  f.x2 = f.x1;
  f.x1 = x;
  f.y2 = f.y1;
  f.y1 = y;
  return y;
}

/**
 * Малый: корпус пластика и длинный треск подструнника.
 * Старая короткая формула — web/backup/drums-snare-hat-prev.js, в сборку не входит.
 * 160 Гц стартует с 200 и за 12 мс садится, чтобы щелчок пластика был плотным.
 * Треск режется на 4.35 кГц и приподнят на 2 дБ около 2.2 кГц, выше остаётся тарелке.
 */
function genSnare() {
  const sr = 44100;
  const n = Math.floor(sr * 0.2);
  const data = new Float32Array(n);
  let prev = 0;
  let hp = 0;
  let lp = 0;
  let phase = 0;
  const lpA = 1 - Math.exp((-2 * Math.PI * 4350) / sr);
  const mid = biquadCoeffs(sr, 2200, { kind: "peak", q: 1.1, db: 2 });
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    const noise = Math.random() * 2 - 1;
    const hpOut = noise - prev + 0.62 * hp;
    hp = hpOut;
    prev = noise;
    lp += lpA * (hpOut - lp);
    const crack = biquadTick(mid, lp) * (Math.exp(-t / 0.033) + Math.exp(-t / 0.04) * 0.28);
    const glide = Math.max(0, 1 - t / 0.012);
    const fBody = 160 + 40 * glide;
    phase += (2 * Math.PI * fBody) / sr;
    const body =
      Math.cos(phase) * Math.exp(-t / 0.042) * 0.5 +
      Math.cos(2 * Math.PI * 255 * t) * Math.exp(-t / 0.025) * 0.28;
    const attack = Math.min(1, t / 0.0002);
    data[i] = (crack * 0.85 + body) * attack;
  }
  fadeOut(data, sr, 12);
  peakScale(data, 0.58);
  return { data, sampleRate: sr };
}

/**
 * Тарелка: только верх 6–8.5 кГц. HPF 5.8 кГц убирает бумажный стук,
 * два полюса на 8.5 кГц снимают иглу выше.
 * open — целая доля, хвост 40 мс; иначе закрытая, 16 мс.
 * Старая формула — web/backup/drums-snare-hat-prev.js.
 */
function genHiHat({ open = false } = {}) {
  const sr = 44100;
  const decay = open ? 0.04 : 0.016;
  const n = Math.floor(sr * (open ? 0.24 : 0.12));
  const data = new Float32Array(n);
  let lp1 = 0;
  let lp2 = 0;
  const lpA = 1 - Math.exp((-2 * Math.PI * 8500) / sr);
  const hpf = biquadCoeffs(sr, 5800, { kind: "hpf", q: 0.707 });
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    const noise = Math.random() * 2 - 1;
    const high = biquadTick(hpf, noise);
    lp1 += lpA * (high - lp1);
    lp2 += lpA * (lp1 - lp2);
    const env = Math.exp(-t / decay) * 0.86 + Math.exp(-t / (open ? 0.09 : 0.04)) * 0.14;
    const attack = Math.min(1, t / 0.00012);
    data[i] = lp2 * env * attack;
  }
  fadeOut(data, sr, 8);
  peakScale(data, 0.46);
  return { data, sampleRate: sr };
}

/**
 * One stick impact: bending modes of a wooden rod plus a Hertz contact.
 * Modes 1450 / 3120 / 4930 Hz at 1 : 0.7 : 0.4, decays 6 / 4 / 2.5 ms.
 * Contact is 30% band-limited noise, 2–6 kHz, gone in about 1.2 ms.
 */
function renderStickImpact(sr, pitch) {
  const n = Math.floor(sr * 0.03);
  const data = new Float32Array(n);
  const modes = [
    { f: 1450, amp: 1.0, tau: 0.006 },
    { f: 3120, amp: 0.7, tau: 0.004 },
    { f: 4930, amp: 0.4, tau: 0.0025 },
  ];
  const p = pitch > 0 ? pitch : 1;
  let prev = 0;
  let hp = 0;
  let lp = 0;
  const hpR = Math.exp((-2 * Math.PI * 2000) / sr);
  const lpA = 1 - Math.exp((-2 * Math.PI * 6000) / sr);
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    let tonal = 0;
    for (let m = 0; m < modes.length; m++) {
      const mode = modes[m];
      tonal += Math.sin(2 * Math.PI * mode.f * p * t) * mode.amp * Math.exp(-t / mode.tau);
    }
    const noise = Math.random() * 2 - 1;
    hp = hpR * (hp + noise - prev);
    prev = noise;
    lp += lpA * (hp - lp);
    const imp = lp * Math.exp(-t / 0.0012);
    const attack = Math.min(1, t / 0.00012);
    data[i] = (tonal + imp * 0.3) * attack;
  }
  return data;
}

/**
 * Count-in sticks. The second hit is the same impact, bounced.
 * A gap of 5–11 ms at nearly half volume reads as an echo. Kept close
 * and quiet so it only thickens the click. Still not a fixed 8 ms comb.
 */
export function renderSticks({ bounceMs = null, bounceGain = null, pitch = 1 } = {}) {
  const sr = 44100;
  const bounce = bounceMs == null ? 0.0022 + Math.random() * 0.0016 : Math.max(0, bounceMs) / 1000;
  const bGain = bounceGain == null ? 0.12 + Math.random() * 0.06 : bounceGain;
  const hit = renderStickImpact(sr, pitch);
  const delay = Math.round(sr * bounce);
  const data = new Float32Array(hit.length + delay);
  for (let i = 0; i < hit.length; i++) data[i] += hit[i];
  for (let i = 0; i < hit.length; i++) data[i + delay] += hit[i] * bGain;
  fadeOut(data, sr, 5);
  peakScale(data, 0.62);
  return { data, sampleRate: sr };
}

/** Preview / export: one typical pair, bounce pinned so the file is stable. */
function genSticks() {
  return renderSticks({ bounceMs: 3, bounceGain: 0.15, pitch: 1 });
}

/** Place a rendered hit into an AudioBuffer at the context rate. */
export function audioBufferFromRaw(ctx, raw) {
  if (!ctx || !raw?.data) return null;
  const rate = ctx.sampleRate || raw.sampleRate;
  const src = raw.data;
  if (raw.sampleRate === rate) {
    const buf = ctx.createBuffer(1, src.length, rate);
    buf.getChannelData(0).set(src);
    return buf;
  }
  const ratio = raw.sampleRate / rate;
  const n = Math.max(1, Math.floor(src.length / ratio));
  const buf = ctx.createBuffer(1, n, rate);
  const dst = buf.getChannelData(0);
  for (let i = 0; i < n; i++) {
    const pos = i * ratio;
    const i0 = Math.floor(pos);
    const frac = pos - i0;
    const a = src[i0] || 0;
    const b = src[i0 + 1] || a;
    dst[i] = a + (b - a) * frac;
  }
  return buf;
}

/* ------------------------------------------------------------------ */
/* Preset -> buffers                                                   */
/* ------------------------------------------------------------------ */

/**
 * Build every buffer a preset needs. Called once per AudioContext, same as
 * the old buildDrumKit(), so the cost is paid at start-up and never per tick.
 */
export function buildPresetBuffers(presetId, ctxSampleRate, makeBuffer, opts) {
  const phoneKick = !!(opts && opts.phoneKick);
  const ids = normalizeSoundPreset(presetId);
  const out = {};
  const packed = (raw) => {
    if (!raw) return null;
    // Resample to the AudioContext rate so playback needs no conversion.
    if (raw.sampleRate === ctxSampleRate) {
      const buf = makeBuffer(1, raw.data.length, ctxSampleRate);
      buf.getChannelData(0).set(raw.data);
      return buf;
    }
    const src = raw.data;
    const ratio = raw.sampleRate / ctxSampleRate;
    const n = Math.max(1, Math.floor(src.length / ratio));
    const buf = makeBuffer(1, n, ctxSampleRate);
    const dst = buf.getChannelData(0);
    for (let i = 0; i < n; i++) {
      const pos = i * ratio;
      const i0 = Math.floor(pos);
      const frac = pos - i0;
      const a = src[i0] || 0;
      const b = src[i0 + 1] || a;
      dst[i] = a + (b - a) * frac;
    }
    return buf;
  };

  if (ids === "wood") {
    out.accent = packed(genWoodAccent());
    out.whole = packed(genWoodTick());
    out.tick = packed(genStick());
    out.mute = packed(genMute());
  } else if (ids === "digital") {
    // Downbeat is a fifth above (1050 vs 700) AND longer: two differences so
    // beat 1 is unmistakable even with BPM high.
    out.accent = packed(genBeep(1050, { long: true }));
    out.whole = packed(genBeep(700));
    out.tick = packed(genBeep(520));
    out.mute = packed(genMute());
  } else if (ids === "drums") {
    out.kick = packed(phoneKick ? genKickPhone() : genKick());
    out.snare = packed(genSnare());
    out.hat = packed(genHiHat());
    out.hatOpen = packed(genHiHat({ open: true }));
    out.mute = packed(genMute());
    // Count-in: two drumsticks clicking together, NOT the wood metronome tick.
    // This is the only sound the drums pack makes without painted accents.
    out.sticks = packed(genSticks());
  }
  // Voice presets produce no buffers — speech is scheduled separately.
  return out;
}

/**
 * Choose what to play for one grid cell.
 *
 * @param {object} a
 * @param {string} a.preset normalized preset id
 * @param {string} a.step   grid char: "-" "D" "U" "M" "m" ":" "~"
 * @param {boolean} a.downbeat cell falls on a beat (1,2,3,4)
 * @param {boolean} a.barStart cell is the first cell of the bar
 * @param {boolean} a.wantWhole "clicks on wholes" toggle
 * @param {boolean} a.wantSelected "clicks on selected cells" toggle
 * @param {boolean} a.accentBeat1 separate sound on beat 1
 * @returns {{buffer: string, gain: number}[]} buffers to trigger, in order
 */
/** One-shot sample used by audio export. Same generators as the live preset. */
export function rawHit(preset, id, opts) {
  if (preset === "digital") {
    if (id === "accent") return genBeep(1050, { long: true });
    if (id === "whole") return genBeep(700);
    if (id === "tick") return genBeep(520);
    return genMute();
  }
  if (preset === "drums") {
    if (id === "kick") return opts?.phoneKick ? genKickPhone() : genKick();
    if (id === "snare") return genSnare();
    if (id === "hat") return genHiHat();
    if (id === "hatOpen") return genHiHat({ open: true });
    if (id === "sticks") return genSticks();
    return genMute();
  }
  if (id === "accent") return genWoodAccent();
  if (id === "whole") return genWoodTick();
  if (id === "tick") return genStick();
  return genMute();
}

export function pick({ preset, step, downbeat, barStart, wantWhole, wantSelected, accentBeat1 }) {
  step = stripPair(step);
  const marked = step !== "-";
  const isMute = step === "M" || step === "m" || step === "V" || step === "v";
  const hasArrow = step === "D" || step === "U" || step === "W" || step === "w" || step === "V" || step === "v" || step === "~" || step === "H" || step === "h";

  if (preset === "drums") {
    // Drums are exclusive: they replace wood/tick entirely.
    const hits = [];
    if (barStart) {
      hits.push({ buffer: "kick", gain: 1 });
    } else if (downbeat) {
      hits.push({ buffer: "hatOpen", gain: 0.85 });
    }
    // Any arrow on a cell fires the snare as a strum landmark.
    if (hasArrow && (wantSelected || step === ":")) {
      hits.push({ buffer: "snare", gain: 0.9 });
    }
    if (!hits.length && downbeat && wantWhole) {
      hits.push({ buffer: "hatOpen", gain: 0.7 });
    }
    if (!hits.length && marked && wantSelected && isMute) {
      hits.push({ buffer: "mute", gain: 0.5 });
    }
    return hits;
  }

  // Wood / digital / voice share the same two-layer logic.
  // ":" is the double-subdivision marker: two quick ticks before the cell.
  if (wantSelected && step === ":") {
    return [
      { buffer: "tick", gain: 0.32 },
      { buffer: "tick", gain: 0.32 },
    ];
  }
  if (wantSelected && marked) {
    return [{ buffer: isMute ? "mute" : "tick", gain: isMute ? 0.5 : 0.55 }];
  }
  if (wantWhole && downbeat) {
    if (accentBeat1 && barStart) return [{ buffer: "accent", gain: 1 }];
    return [{ buffer: "whole", gain: accentBeat1 ? 0.58 : 0.64 }];
  }
  return [];
}


/* ------------------------------------------------------------------ */
/* Placeholder synth: shout for beat 1, wood for the rest              */
/* ------------------------------------------------------------------ */

/**
 * Dense synthetic "shout" used for beat 1 while the real recording is absent.
 * Body: 120 Hz sine with a fast downward glide; attack: short noise burst.
 * Dry and percussive, so it cuts through a guitar without sounding like TTS.
 */
function genShout() {
  const { data, sampleRate: sr } = buffer(22050, 0.24);
  let noise = 0;
  for (let i = 0; i < data.length; i++) {
    const t = i / sr;
    const attack = Math.min(1, t / 0.002);
    const env = Math.exp(-t / 0.075);
    // 150 -> 110 Hz glide gives it a human "hey!" weight
    const f = 110 + 40 * Math.exp(-t / 0.05);
    const body = Math.sin(2 * Math.PI * f * t) * 0.85;
    // a touch of formant around 700 Hz so it reads as a voice, not a sine
    const formant = Math.sin(2 * Math.PI * 700 * t) * Math.exp(-t / 0.03) * 0.22;
    noise = noise * 0.6 + (Math.random() * 2 - 1) * 0.4;
    const burst = noise * Math.exp(-t / 0.012) * 0.45;
    data[i] = (body + formant + burst) * env * attack * 0.9;
  }
  return { data, sampleRate: sr };
}

/** Convert raw mono samples to an AudioBuffer at the context sample rate. */
function rawToAudioBuffer(ctx, raw) {
  if (!raw) return null;
  const src = raw.data;
  if (raw.sampleRate === ctx.sampleRate) {
    const buf = ctx.createBuffer(1, src.length, ctx.sampleRate);
    buf.getChannelData(0).set(src);
    return buf;
  }
  const ratio = raw.sampleRate / ctx.sampleRate;
  const n = Math.max(1, Math.floor(src.length / ratio));
  const buf = ctx.createBuffer(1, n, ctx.sampleRate);
  const dst = buf.getChannelData(0);
  for (let i = 0; i < n; i++) {
    const pos = i * ratio;
    const i0 = Math.floor(pos);
    const frac = pos - i0;
    const a = src[i0] || 0;
    const b = src[i0 + 1] || a;
    dst[i] = a + (b - a) * frac;
  }
  return buf;
}

/** Placeholder buffer for a word that has no recording yet. */
export function placeholderVoiceBuffer(ctx, beatIndex) {
  const raw = beatIndex === 0 ? genShout() : genWoodTick();
  return rawToAudioBuffer(ctx, raw);
}
