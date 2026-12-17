import { stripPair } from "./theory.js?v=ux30";

/**
 * Шесть формул струны, как отдельные формулы у бочки и малого.
 * Лад не выбирает тембр: он задаёт точный основной тон и укорачивает
 * рабочую длину этой струны. Обертоны чуть выше кратных из-за жёсткости,
 * основной тон остаётся ровно в Гц.
 *
 * Комплект 12–53, обмотка 80/20, медиатор Tortex ~0.75 мм над розеткой.
 * Третья струна по умолчанию в обмотке. Голая формула G лежит рядом.
 */

/** Пока true — звучит обмотанная G. Голая формула в G_STRING_PLAIN. */
export const G_STRING_WOUND = true;

/** Голая третья, если G_STRING_WOUND выключить. */
export const G_STRING_PLAIN = {
  name: "G",
  gauge: 0.02,
  wound: false,
  B: 0.00022,
  t60: 1.15,
  pole: 0.4,
  pick: 0.72,
  zip: 0,
  h2: 0.48,
  h3: 0.18,
  body: [0.22, 0.55, 0.62],
};

/** index 0 — толстая ми, index 5 — тонкая. */
export const STRING_RECIPES = [
  { name: "E", gauge: 0.053, wound: true, B: 0.000045, t60: 2.15, pole: 0.74, pick: 0.4, zip: 0.18, h2: 0.24, h3: 0.09, body: [1, 0.32, 0.06] },
  { name: "A", gauge: 0.042, wound: true, B: 0.000055, t60: 1.95, pole: 0.7, pick: 0.44, zip: 0.16, h2: 0.26, h3: 0.1, body: [0.7, 0.52, 0.1] },
  { name: "D", gauge: 0.032, wound: true, B: 0.000075, t60: 1.75, pole: 0.66, pick: 0.5, zip: 0.15, h2: 0.28, h3: 0.11, body: [0.4, 0.8, 0.2] },
  { name: "G", gauge: 0.024, wound: true, B: 0.00012, t60: 1.55, pole: 0.6, pick: 0.56, zip: 0.14, h2: 0.3, h3: 0.12, body: [0.28, 0.68, 0.36] },
  { name: "B", gauge: 0.016, wound: false, B: 0.0002, t60: 1.2, pole: 0.38, pick: 0.74, zip: 0, h2: 0.46, h3: 0.16, body: [0.08, 0.4, 0.86] },
  { name: "e", gauge: 0.012, wound: false, B: 0.00028, t60: 1.0, pole: 0.3, pick: 0.82, zip: 0, h2: 0.5, h3: 0.18, body: [0.04, 0.24, 1] },
];

/**
 * Корпус OM: выше и слабее дредноута. Низ / верх / воздух.
 * Все три моды на 0,85 от прежних: корпус чуть дальше от бочки,
 * основной тон струны это не двигает. Ладонь режет их своим boxGain.
 */
const OM_MODES = [
  { freq: 138, q: 6.5, gain: 0.102 },
  { freq: 236, q: 5.2, gain: 0.0765 },
  { freq: 478, q: 4.2, gain: 0.038 },
];

export function recipeFor(index) {
  const i = Math.max(0, Math.min(5, index | 0));
  if (i === 2 && !G_STRING_WOUND) return G_STRING_PLAIN;
  return STRING_RECIPES[i];
}

/** D/W вниз, U/w вверх; M/V и m/v — то же с глушением. H/h — ладонь. Пара флаг не меняет удар. */
export function strokeKind(step) {
  if (step === ":") return null;
  const base = stripPair(step);
  if (base === "H" || base === "h") {
    return { direction: base === "H" ? "down" : "up", muted: false, wave: false, pm: true };
  }
  if (base === "D" || base === "W" || base === "M" || base === "V") {
    return {
      direction: "down",
      muted: base === "M" || base === "V",
      wave: base === "W" || base === "V",
      pm: false,
    };
  }
  if (base === "U" || base === "w" || base === "m" || base === "v") {
    return {
      direction: "up",
      muted: base === "m" || base === "v",
      wave: base === "w" || base === "v",
      pm: false,
    };
  }
  return null;
}

function lcg(seed) {
  return (Math.imul(1664525, seed) + 1013904223) >>> 0;
}

/** Задержка петли, при которой основной тон ровно hz. */
function loopDelaySamples(sr, hz, pole) {
  const w = (2 * Math.PI * hz) / sr;
  const phase = -Math.atan2(pole * Math.sin(w), 1 - pole * Math.cos(w));
  return Math.max(2, (2 * Math.PI + phase) / w);
}

function loopLoss(hz, t60) {
  const loops = Math.max(1, hz * t60);
  return 0.001 ** (1 / loops);
}

/** n-й обертон чуть выше кратного. При n = 1 частота ровно f1. */
export function partialHz(f1, n, B) {
  const b = B > 0 ? B : 0;
  const k = Math.max(1, n);
  return k * f1 * Math.sqrt((1 + b * k * k) / (1 + b));
}

function makeResonator(sr, freq, q, gain) {
  const w = (2 * Math.PI * freq) / sr;
  const R = Math.exp((-Math.PI * freq) / (q * sr));
  return {
    b0: (1 - R) * gain,
    a1: 2 * R * Math.cos(w),
    a2: R * R,
    z1: 0,
    z2: 0,
  };
}

function resonatorTick(res, x) {
  const y = res.b0 * x + res.a1 * res.z1 - res.a2 * res.z2;
  res.z2 = res.z1;
  res.z1 = y;
  return y;
}

/** Низкочастотный толчок ладони: широкий, без узкого пика. */
function makeLowpass(sr, freq, q) {
  const w = (2 * Math.PI * freq) / sr;
  const cos = Math.cos(w);
  const alpha = Math.sin(w) / (2 * (q > 0 ? q : 0.8));
  const a0 = 1 + alpha;
  return {
    b0: ((1 - cos) / 2) / a0,
    b1: (1 - cos) / a0,
    b2: ((1 - cos) / 2) / a0,
    a1: (-2 * cos) / a0,
    a2: (1 - alpha) / a0,
    z1: 0,
    z2: 0,
  };
}

function biquadTick(f, x) {
  const y = f.b0 * x + f.z1;
  f.z1 = f.b1 * x - f.a1 * y + f.z2;
  f.z2 = f.b2 * x - f.a2 * y;
  return y;
}

function lengthRatio(fret) {
  const f = Math.max(0, fret | 0);
  return 2 ** (-f / 12);
}

function voiceOf(recipe, fret, bright, muted) {
  const L = lengthRatio(fret);
  const b = bright > 0 ? bright : 1;
  const B = recipe.B * (1 / (L * L));
  const t60 = muted ? 0.05 : recipe.t60 * (0.35 + 0.65 * L);
  let pole = recipe.pole - (b - 1) * 0.14 - (1 - L) * 0.06 - (muted ? 0 : 0.05);
  pole = Math.max(0.12, Math.min(0.86, pole));
  const pick = recipe.pick * (0.75 + 0.25 * b) * (muted ? 1.15 : 1 + (1 - L) * 0.18);
  const h2 = (muted ? recipe.h2 * 0.9 : recipe.h2 * 1.15) * (0.82 + 0.18 * b);
  const h3 = (muted ? recipe.h3 * 0.7 : recipe.h3 * 1.15) * (0.8 + 0.2 * b);
  const zip = recipe.wound && !muted ? recipe.zip : (recipe.wound ? recipe.zip * 0.45 : 0);
  const body = fret === 0 && !muted ? 0.82 : (muted ? 1 : 0.55);
  return { B, t60, pole, pick, h2, h3, zip, body, wound: !!recipe.wound };
}

/**
 * Один буфер одной струны.
 * spec: { index, hz, fret }. bright > 1 — ярче (удар вверх).
 * У приглушения voiceOf всегда с яркостью 1: поле bright только
 * отделяет плотный низ вниз от более лёгкого вверх.
 * Высота — нота струны. Общий корпус 236/478 Гц сюда не попадает,
 * иначе любой аккорд звучит одним и тем же хвостом.
 */
export function renderString(sampleRate, spec, { muted = false, bright = 1, limit = 0, dig = false, pm = false, speaker = false, pickMult = 1, bodyMult = 1 } = {}) {
  const sr = sampleRate > 0 ? sampleRate : 44100;
  const hz0 = spec?.hz;
  if (!(hz0 > 0)) return null;
  const choked = !!pm && !muted;
  const palmUp = choked && bright > 1;
  const hz = choked ? hz0 * 2 ** (8 / 1200) : hz0;
  const recipe = recipeFor(spec.index | 0);
  const fret = Math.max(0, spec.fret | 0);
  const voice = voiceOf(recipe, fret, choked ? 1 : bright, muted);
  // Ладонь: u = 0 на толстой ми, u = 1 на тонкой. Срез и хвост падают плавно.
  const palmU = Math.max(0, Math.min(5, spec.index | 0)) / 5;
  const palmT60 = 0.15 - 0.11 * palmU;
  const natural = muted ? 0.065 : choked ? palmT60 : Math.min(2.4, Math.max(0.35, voice.t60 * 0.72));
  const dur = limit > 0 ? Math.min(natural, limit) : natural;
  const n = Math.max(1, Math.floor(sr * dur));
  const data = new Float32Array(n);
  const pickScale = pickMult > 0 ? pickMult : 1;
  const bodyScale = bodyMult > 0 ? bodyMult : 1;
  const sticky = !!dig && !muted && !choked;
  const pole = sticky
    ? Math.max(0.1, voice.pole * 0.72)
    : choked
      ? Math.min(0.9, voice.pole + (palmUp ? 0.04 : 0.1))
      : voice.pole;
  const D = loopDelaySamples(sr, hz, pole);
  const bufLen = Math.ceil(D) + 3;
  const buf = new Float32Array(bufLen);
  const loss = loopLoss(hz, choked ? palmT60 : voice.t60);
  const feed = 1 - pole;
  const f2 = partialHz(hz, 2, voice.B);
  const f3 = partialHz(hz, 3, voice.B);
  const toneN = Math.max(4, Math.round(sr * (muted ? 0.009 : Math.min(0.022, 2 / hz))));
  const h2 = voice.h2 * (choked ? 0 : 1) * (sticky ? 1.5 : 1);
  const h3 = voice.h3 * (choked ? 0 : 1) * (sticky ? 1.7 : 1);
  const pickN = Math.max(2, Math.round(sr * (muted ? 0.0022 : sticky ? 0.004 : 0.0028)));
  const pickGain = (sticky ? 2.4 : choked ? (palmUp ? 0.36 : 0.22) : muted ? 1 : 1.7) * pickScale;
  // Длинный скрип только у обмотки. Голые B/e — короткий щелчок, без трения.
  const zipAmt = choked ? 0 : (sticky ? (voice.wound ? voice.zip * 1.35 : 0) : voice.zip);
  const zipN = zipAmt > 0 ? Math.round(sr * (sticky ? 0.006 : 0.0045)) : 0;
  let wpos = 0;
  let lp = 0;
  let prev = 0;
  let pickLp1 = 0;
  let pickLp2 = 0;
  let zipLp = 0;
  const zipHz = sticky ? 5600 : 3200;
  const zipA = 1 - Math.exp((-2 * Math.PI * zipHz) / sr);
  // Глухой бой: срез только щелчка, логарифм от 2 кГц (толстая) до 7 кГц (тонкая).
  const pickHz = muted
    ? 2000 * (3.5 ** (Math.max(0, Math.min(5, spec.index | 0)) / 5))
    : (!sticky && !choked && !speaker ? 9000 : 6500);
  const pickA = 1 - Math.exp((-2 * Math.PI * pickHz) / sr);
  let seed = (Math.round(hz * 100) + (spec.index | 0) * 97 + (muted ? 13 : 0)) >>> 0;
  const tone = muted ? 0.06 : 1;
  // Щелчок глухого — это производная шума, ниже ~200 Гц его нет.
  // Корпус и толстые струны кормим отдельным коротким низом, не петлёй струны.
  const stringU = Math.max(0, Math.min(5, spec.index | 0)) / 5;
  const bodyDrive = muted ? new Float32Array(n) : null;
  const bodyN = muted ? Math.round(sr * 0.014) : 0;
  const bodyAmp = muted ? 8 * (1 - 0.55 * stringU) : 0;
  let bodyLp = 0;
  const bodyA = 1 - Math.exp((-2 * Math.PI * 180) / sr);
  const thumpN = muted ? Math.min(Math.round(sr * 0.02), Math.max(toneN, Math.round(sr / hz))) : 0;
  const thumpAmp = muted ? (1 - stringU) * (1 - stringU) * 0.85 : 0;

  for (let i = 0; i < n; i++) {
    const t = i / sr;
    let exc = 0;
    if (i < toneN) {
      const env = Math.sin((Math.PI * i) / toneN);
      exc += (Math.sin(2 * Math.PI * hz * t)
        + h2 * Math.sin(2 * Math.PI * f2 * t)
        + h3 * Math.sin(2 * Math.PI * f3 * t)) * env * tone;
    }
    if (i < pickN) {
      seed = lcg(seed);
      const white = seed / 4294967296 * 2 - 1;
      const hp = white - prev;
      prev = white;
      pickLp1 += pickA * (hp - pickLp1);
      pickLp2 += pickA * (pickLp1 - pickLp2);
      exc += pickLp2 * (1 - i / pickN) * voice.pick * pickGain;
    } else if (prev !== 0 && i === pickN) {
      prev = 0;
    }
    if (muted && i < bodyN) {
      seed = lcg(seed);
      const w = seed / 4294967296 * 2 - 1;
      bodyLp += bodyA * (w - bodyLp);
      bodyDrive[i] = bodyLp * (1 - i / bodyN) * bodyAmp;
    }
    if (i < zipN) {
      seed = lcg(seed);
      const white = seed / 4294967296 * 2 - 1;
      zipLp += zipA * (white - zipLp);
      exc += zipLp * Math.exp(-t / (sticky ? 0.0009 : 0.0014)) * zipAmt;
    }

    let r = wpos - D;
    r %= bufLen;
    if (r < 0) r += bufLen;
    const i0 = Math.floor(r);
    const frac = r - i0;
    const x = buf[i0] * (1 - frac) + buf[(i0 + 1) % bufLen] * frac;
    lp = feed * x + pole * lp;
    const y = lp * loss + exc;
    buf[wpos] = y;
    wpos++;
    if (wpos >= bufLen) wpos = 0;
    data[i] = y;
  }

  const boxGain = choked
    ? (palmUp ? [0.08, 0, 0] : [0.16, 0, 0])
    : [1, 1, 1];
  const modes = OM_MODES.map((m, k) => makeResonator(
    sr,
    m.freq,
    m.q,
    m.gain * (recipe.body[k] || 0) * voice.body * boxGain[k] * (sticky ? 0.62 : 1) * bodyScale,
  ));
  let xm1 = 0;
  let hp1 = 0;
  const palmLp = choked ? makeLowpass(sr, 420 - 220 * palmU, 0.8) : null;
  const slapN = choked ? Math.max(2, Math.round(sr * 0.006)) : 0;
  const slapHpK = Math.exp((-2 * Math.PI * 1500) / sr);
  const slapLpA = 1 - Math.exp((-2 * Math.PI * 3000) / sr);
  let slapPrev = 0;
  let slapHp = 0;
  let slapLp = 0;
  let slapSeed = (Math.round(hz * 17) + (spec.index | 0) * 53 + 9) >>> 0;
  // Шум некоррелирован по струнам, но на шести струнах всё равно складывается.
  // Гейн ниже толчка: если в начале H появится песок, снизить ещё на 20–30%.
  const slapGain = 0.16;
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const drive = data[i] + (bodyDrive ? bodyDrive[i] : 0);
    let box = 0;
    for (let b = 0; b < modes.length; b++) box += resonatorTick(modes[b], drive);
    const mixed = data[i] + box;
    const hp = mixed - xm1 + 0.995 * hp1;
    xm1 = mixed;
    hp1 = hp;
    if (!choked) {
      let y = hp;
      if (thumpAmp > 0 && i < thumpN) {
        y += Math.sin((2 * Math.PI * hz * i) / sr) * Math.sin((Math.PI * i) / thumpN) * thumpAmp;
      }
      out[i] = y;
      continue;
    }
    let y = biquadTick(palmLp, hp);
    if (i < slapN) {
      slapSeed = lcg(slapSeed);
      const white = slapSeed / 4294967296 * 2 - 1;
      slapHp = slapHpK * (slapHp + white - slapPrev);
      slapPrev = white;
      slapLp += slapLpA * (slapHp - slapLp);
      y += slapLp * Math.exp(-i / (sr * 0.0016)) * slapGain;
    }
    out[i] = y;
  }
  const fade = Math.round(sr * 0.012);
  for (let i = 0; i < fade && i < n; i++) {
    const k = (n - 1 - i);
    out[k] *= i / fade;
  }
  if (choked && speaker) {
    // Динамик режет всё ниже 155 Гц. Чистый синус второй гармоники звучит
    // как синтезатор. Мягкое ограничение самого толчка даёт обертоны
    // струны, и они гаснут вместе с ней. На тонких струнах драйв слабее.
    const drive = 1.3 + 1.6 * (1 - palmU);
    const norm = Math.tanh(drive);
    for (let i = 0; i < n; i++) out[i] = Math.tanh(out[i] * drive) / norm;
  }
  peakScale(out, muted ? 0.72 : 0.88);
  return { data: out, sampleRate: sr };
}

/** Удар ребра ладони о подставку. Один на глушение, не на каждую струну. */
export function renderPalm(sampleRate) {
  const sr = sampleRate > 0 ? sampleRate : 44100;
  const n = Math.floor(sr * 0.07);
  const data = new Float32Array(n);
  let prev = 0;
  let lp = 0;
  const lpA = 1 - Math.exp((-2 * Math.PI * 420) / sr);
  let seed = 17;
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    seed = lcg(seed);
    const white = seed / 4294967296 * 2 - 1;
    const hp = white - prev;
    prev = white;
    lp += lpA * (hp - lp);
    const thud = Math.sin(2 * Math.PI * 118 * t) * Math.exp(-t / 0.012);
    const edge = lp * Math.exp(-t / 0.0035);
    const attack = Math.min(1, t / 0.00025);
    data[i] = (thud * 0.85 + edge * 0.45) * attack;
  }
  peakScale(data, 0.7);
  return { data, sampleRate: sr };
}

function peakScale(data, target) {
  let peak = 0;
  for (let i = 0; i < data.length; i++) {
    const a = data[i] < 0 ? -data[i] : data[i];
    if (a > peak) peak = a;
  }
  if (peak > 0.0001) {
    const g = target / peak;
    for (let i = 0; i < data.length; i++) data[i] *= g;
  }
}

function liveStrings(strings) {
  return (strings || [])
    .filter((s) => s && !s.silent && s.hz > 0)
    .sort((a, b) => (a.index | 0) - (b.index | 0));
}

/**
 * Середина аккорда для пары. 1–3 живые — все.
 * Дальше три центральные, старт округлён вверх, чтобы выпадал бас.
 * Позиции — в этом списке, не абсолютный номер струны.
 */
export function graceMiddleStrings(strings) {
  const live = liveStrings(strings);
  if (live.length <= 3) return live;
  const start = Math.ceil((live.length - 3) / 2);
  return live.slice(start, start + 3);
}

/**
 * Моменты щипков пары внутри окна dur.
 * Оставшиеся струны стоят там же, где стояли в полном проходе,
 * а не с нуля окна. Иначе после отсечения баса пара начинается раньше.
 */
export function gracePluckPlan(strings, { up = false, dur = 0.06 } = {}) {
  const all = liveStrings(strings);
  const mid = graceMiddleStrings(strings);
  if (!mid.length || !(dur > 0)) return [];
  const seq = up ? [...mid].reverse() : mid.slice();
  const nAll = all.length;
  const fullRake = nAll <= 1 ? 0 : dur * 0.45;
  const fullGap = nAll <= 1 ? 0 : fullRake / (nAll - 1);
  let slot0 = 0;
  if (nAll > 3) {
    const start = Math.ceil((nAll - 3) / 2);
    slot0 = up ? nAll - start - seq.length : start;
  }
  const t0 = slot0 * fullGap;
  return seq.map((spec, i) => ({ spec, at: t0 + fullGap * i }));
}

function rakeSpan(count, cellSec, cap) {
  if (count <= 1) return 0;
  const span = Math.max(0.02, Number(cellSec) || 0.25);
  return Math.min(cap, Math.max(0.008, span * 0.32));
}

/**
 * На сколько проход начинается раньше доли.
 * Удар слышен там, где громкие струны: в открытом бое это верх, у ладони бас.
 * Громкие в конце прохода — удар слышен примерно через треть прохода,
 * в начале — почти сразу. Без сдвига вниз звучит на 12–15 мс позже вверх.
 * Глухой удар слышен по шлепку в начале, волна — по первой струне.
 */
function strumLead(rake, { up = false, muted = false, wave = false, pm = false } = {}) {
  if (muted || wave || !(rake > 0)) return 0;
  const loudLast = pm ? up : !up;
  return rake * (loudLast ? 0.33 : 0.065);
}

/**
 * На сколько проход всё ещё начинается раньше доли.
 * ux56: обычный бой сдвинут позже на pre-roll вниз (rake×0.33),
 * поэтому открытые D и U больше не уходят в минус. Разница D/U внутри прохода та же.
 * Волна и глухой шлепок как были на 0.
 */
export function strokeLead(strings, step, cellSec = 0.25) {
  const kind = strokeKind(step);
  if (!kind) return 0;
  const cell = Math.max(0.02, Number(cellSec) || 0.25);
  const rake = rakeSpan(liveStrings(strings).length, cell, kind.muted ? 0.04 : 0.046);
  const lead = strumLead(rake, { up: kind.direction === "up", muted: kind.muted, wave: kind.wave, pm: !!kind.pm });
  const align = !kind.muted && !kind.wave && rake > 0 ? rake * 0.33 : 0;
  return Math.max(0, lead - align);
}

function pushPass(events, ordered, { offset0, rake, gain, bright, muted, dig = false, pm = false }) {
  const gap = ordered.length <= 1 ? 0 : rake / (ordered.length - 1);
  for (let i = 0; i < ordered.length; i++) {
    const s = ordered[i];
    const idx = s.index | 0;
    const treble = pm && idx >= 3 ? 0.12 : 1;
    events.push({
      index: idx,
      hz: s.hz,
      fret: Math.max(0, s.fret | 0),
      midi: s.midi,
      offset: offset0 + gap * i,
      gain: gain * (1 - i * (muted ? 0.12 : 0.055)) * treble,
      bright,
      muted: !!muted,
      dig: !!dig,
      pm: !!pm,
      palm: false,
    });
  }
}

/**
 * Расписание удара: крестики уже выкинуты и не занимают время.
 * offset считается от доли. ux56: обычный бой сдвинут позже на rake×0.33,
 * чтобы первая струна вниз совпала с долей. Вверх сдвигается на ту же величину.
 * Вверх тише и ярче — числа upGain / upBright приходят из динамики.
 * Волна — один взмах медиатора в сторону стрелки: 70% клетки, не дольше 320 мс.
 * В этом приёме струна звонче обычного боя: больше обертонов, меньше корпуса.
 */
export function strumEvents(strings, {
  direction = "down",
  muted = false,
  wave = false,
  pm = false,
  cellSec = 0.25,
  upGain = 0.72,
  upBright = 1.28,
} = {}) {
  const lowToHigh = liveStrings(strings);
  if (!lowToHigh.length && !muted) return [];
  const cell = Math.max(0.02, Number(cellSec) || 0.25);
  const up0 = direction === "up";
  const events = [];
  // Атаки медиатора не совпадают, поэтому это не защита от клипа,
  // а выравнивание энергии хвоста. Волна звенит вместе, но реже
  // совпадает пиками, поэтому степень мягче.
  const nLive = lowToHigh.length;
  // Волна: щелчки громче, поэтому общий гейн ещё на ~12% ниже, чтобы пики не складывались.
  const balance = nLive <= 1
    ? (wave ? 0.88 : 1)
    : (wave ? 0.88 / Math.pow(nLive, 0.25) : 1 / Math.sqrt(nLive));

  const pass = (up, offset0, rake) => {
    const ordered = up ? [...lowToHigh].reverse() : lowToHigh;
    if (!ordered.length) return;
    pushPass(events, ordered, {
      offset0,
      rake,
      gain: (up ? upGain : 1) * balance,
      bright: up ? upBright : 1,
      muted,
      pm,
    });
  };

  if (muted) {
    events.push({ palm: true, offset: 0, gain: (up0 ? upGain : 1) * balance, muted: true, bright: 1 });
  }

  if (wave) {
    const ordered = up0 ? [...lowToHigh].reverse() : lowToHigh.slice();
    const span = Math.min(cell * 0.7, 0.32);
    const rake = ordered.length <= 1 ? 0 : span;
    pushPass(events, ordered, {
      offset0: 0,
      rake,
      gain: (up0 ? upGain : 1) * balance,
      bright: up0 ? upBright : 1,
      muted,
      dig: true,
    });
    return events;
  }

  const rake = rakeSpan(lowToHigh.length, cell, muted ? 0.04 : 0.046);
  // Одинаковый сдвиг D и U: pre-roll вниз (rake×0.33). Баланс 0.33/0.065 не меняется.
  // Глухой шлепок strumLead и так даёт 0 — align для muted тоже 0.
  const align = !muted && rake > 0 ? rake * 0.33 : 0;
  pass(up0, -strumLead(rake, { up: up0, muted, pm }) + align, rake);
  return events;
}

/**
 * Пара — два коротких боя в последней трети клетки, прямо перед следующей.
 * Длина каждого = cell/6. Старт: 2·cell/3 (вниз), затем 5·cell/6 (вверх).
 * Окно — последняя треть клетки. Второй заканчивается ровно на следующей.
 * Обычный удар сюда не входит.
 */
export function gracePairEvents(strings, { cellSec = 0.25, upGain = 0.72, upBright = 1.28 } = {}) {
  const live = liveStrings(strings);
  if (!live.length) return [];
  const cell = Math.max(0.02, Number(cellSec) || 0.25);
  const span = cell / 6;
  return [
    { offset: (cell * 2) / 3, dur: span, up: false, gain: 1, bright: 1, grace: true },
    { offset: (cell * 5) / 6, dur: span, up: true, gain: upGain, bright: upBright, grace: true },
  ];
}

/** Один короткий бой пары: проход умещается в dur и обрывается вместе с окном. */
export function renderGraceStrum(sampleRate, strings, { up = false, dur = 0.06, bright = 1, speaker = false } = {}) {
  const sr = sampleRate > 0 ? sampleRate : 44100;
  const plan = gracePluckPlan(strings, { up, dur });
  if (!plan.length || !(dur > 0)) return null;
  // Без буста атаки: на короткой паре щелчок шуршит и размазывает ноту.
  const speed = speaker ? 0 : Math.max(0, Math.min(1, (0.040 - dur) / (0.040 - 0.018)));
  const pickMult = 0.7;
  const bodyMult = 1 - 0.25 * speed;
  const n = Math.max(1, Math.floor(sr * dur));
  const data = new Float32Array(n);
  for (let s = 0; s < plan.length; s++) {
    const start = Math.round(sr * plan[s].at);
    const remain = (n - start) / sr;
    if (remain <= 0) continue;
    const raw = renderString(sr, plan[s].spec, { bright, limit: remain, pickMult, bodyMult, speaker });
    if (!raw) continue;
    const level = 1 - s * 0.055;
    const src = raw.data;
    for (let i = 0; i < src.length && start + i < n; i++) data[start + i] += src[i] * level;
  }
  const fade = Math.min(n, Math.max(1, Math.round(sr * Math.min(0.008, dur * 0.2))));
  for (let i = 0; i < fade; i++) data[n - 1 - i] *= i / fade;
  // Ниже обычного боя примерно на 30%: связка сидит в глубине микса.
  const target = 0.62 / Math.sqrt(Math.max(1, plan.length));
  peakScale(data, target);
  return { data, sampleRate: sr };
}
