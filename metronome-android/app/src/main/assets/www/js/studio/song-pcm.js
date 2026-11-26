/**
 * Offline mix of the metronome the user hears: wood/digital clicks,
 * or painted drums when that pack is on. Sample times follow the grid.
 */
import { stepCount } from "../theory.js";
import { pick, rawHit } from "../sound-presets.js?v=ux35";
import { buildStepTimes } from "../tempo-map.js";

export const PCM_RATE = 44100;

export function cellIntervalSec(bpm, subdiv) {
  const b = Math.max(20, Number(bpm) || 100);
  const s = Math.max(1, Number(subdiv) || 1);
  return 60 / b / s;
}

function stepsPerBar(pattern, beats, subdiv) {
  const n = String(pattern || "").length;
  if (n > 0) return n;
  return Math.max(1, stepCount(beats, subdiv));
}

function patternForBar(bar, pattern, barPatterns) {
  if (Array.isArray(barPatterns) && barPatterns.length) {
    const i = ((bar % barPatterns.length) + barPatterns.length) % barPatterns.length;
    return barPatterns[i] || pattern || "";
  }
  return pattern || "";
}

function mixHit(f32, rate, atSample, raw, gain) {
  if (!raw || !raw.data) return;
  const ratio = raw.sampleRate / rate;
  const n = Math.floor(raw.data.length / ratio);
  for (let i = 0; i < n; i++) {
    const ix = atSample + i;
    if (ix < 0 || ix >= f32.length) continue;
    const pos = i * ratio;
    const i0 = pos | 0;
    const frac = pos - i0;
    const a = raw.data[i0] || 0;
    const b = raw.data[i0 + 1] || a;
    f32[ix] += (a + (b - a) * frac) * gain;
  }
}

/**
 * Mono int16, 44100 Hz, one pass of the song.
 * A sounding cell's attack sits on its grid time.
 * ":" places two ticks inside the same cell (halfway and three quarters).
 */
export function buildSongPcm(song) {
  const rate = PCM_RATE;
  const preset = song.soundPreset === "digital" || song.soundPreset === "drums"
    ? song.soundPreset
    : "wood";
  const spb = stepsPerBar(song.pattern, song.beats, song.subdiv);
  const bars = Math.max(1, song.barCount | 0);
  const times = buildStepTimes({
    bpm: song.bpm,
    bars,
    subdiv: song.subdiv,
    points: song.tempoPoints,
    shape: song.tempoShape,
    stepsPerBar: spb,
  });
  const totalSteps = times.stepAt.length;
  const stepAt = times.stepAt;
  const n = Math.max(1, Math.ceil(times.duration * rate) + Math.floor(rate * 0.25));
  const f32 = new Float32Array(n);
  const subdiv = Math.max(1, song.subdiv | 0);
  const wantWhole = song.clickWholes !== false;
  const wantSelected = !!song.clickSelected;
  const accentBeat1 = song.accentBeat1 !== false;
  const playN = song.playBars | 0;
  const muteN = song.muteBars | 0;
  const cycle = playN + muteN;
  const drums = new Map();
  if (preset === "drums" && Array.isArray(song.drumsByStep)) {
    for (const d of song.drumsByStep) {
      if (d && d.inst) drums.set(d.at | 0, String(d.inst));
    }
  }
  const cache = new Map();
  // Ролик и WAV всегда с полным низом, даже если сейчас играет динамик телефона.
  const forceFullRange = true;
  const hit = (id) => {
    if (!cache.has(id)) cache.set(id, rawHit(preset, id, { phoneKick: !forceFullRange }));
    return cache.get(id);
  };

  for (let step = 0; step < totalSteps; step++) {
    const bar = Math.floor(step / spb) % bars;
    const stepInterval = times.stepLen[step];
    if (cycle > 0 && playN > 0 && muteN > 0 && (Math.floor(step / spb) % cycle) >= playN) continue;
    const pat = patternForBar(bar, song.pattern, song.barPatterns);
    const ch = pat[step % spb] || "-";
    const beatInBar = step % spb;
    const downbeat = beatInBar % subdiv === 0;
    const barStart = beatInBar === 0;
    const t0 = Math.round(stepAt[step] * rate);
    if (preset === "drums") {
      const painted = drums.get(step);
      if (!painted) continue;
      for (const id of painted.split("+")) {
        if (!id) continue;
        const voice = id === "hat" && downbeat ? "hatOpen" : id;
        const g = id === "snare" ? 0.9 : id === "hat" ? 0.7 : 1;
        mixHit(f32, rate, t0, hit(voice), g);
      }
      continue;
    }
    const hits = pick({
      preset,
      step: ch,
      downbeat,
      barStart,
      wantWhole,
      wantSelected,
      accentBeat1,
    });
    const delta = Math.round((stepInterval / 4) * rate);
    for (let k = 0; k < hits.length; k++) {
      const h = hits[k];
      const offset = ch === ":" && hits.length === 2 ? (k === 0 ? 2 * delta : 3 * delta) : 0;
      mixHit(f32, rate, t0 + offset, hit(h.buffer), h.gain);
    }
  }

  const buf = new Int16Array(n);
  for (let i = 0; i < n; i++) {
    const x = f32[i];
    const a = x < 0 ? -x : x;
    const y = a <= 0.8 ? a : 0.8 + 0.18 * Math.tanh((a - 0.8) / 0.18);
    const v = Math.max(-1, Math.min(1, x < 0 ? -y : y));
    buf[i] = (v * 32767) | 0;
  }
  return buf;
}

export function pcmToWavBytes(int16, rate = PCM_RATE) {
  const dataSize = int16.length * 2;
  const buf = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buf);
  const ascii = (offset, text) => {
    for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i));
  };
  ascii(0, "RIFF");
  view.setUint32(4, 36 + dataSize, true);
  ascii(8, "WAVE");
  ascii(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  ascii(36, "data");
  view.setUint32(40, dataSize, true);
  new Int16Array(buf, 44).set(int16);
  return new Uint8Array(buf);
}

/** First sample whose |amplitude| crosses `gate`, or -1. */
export function firstPeak(int16, from, gate = 1200) {
  const start = Math.max(0, from | 0);
  for (let i = start; i < int16.length; i++) {
    if (Math.abs(int16[i]) >= gate) return i;
  }
  return -1;
}
