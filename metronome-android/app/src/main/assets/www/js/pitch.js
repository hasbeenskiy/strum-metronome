/** YIN-like pitch detection. Quiet / unclear frames are rejected. */

const NOTE_NAMES = ["C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"];
const THRESHOLD = 0.12;

export function detectPitch(buf, sampleRate) {
  let rms = 0;
  let peak = 0;
  for (let i = 0; i < buf.length; i++) {
    const v = buf[i];
    rms += v * v;
    const a = Math.abs(v);
    if (a > peak) peak = a;
  }
  rms = Math.sqrt(rms / buf.length);
  if (rms < 0.045 || peak < 0.1) return null;

  const tauMin = Math.max(2, Math.floor(sampleRate / 1000));
  const tauMax = Math.min(Math.floor(buf.length / 2), Math.floor(sampleRate / 70));
  const diff = new Float32Array(tauMax);
  for (let tau = tauMin; tau < tauMax; tau++) {
    let sum = 0;
    const n = buf.length - tau;
    for (let i = 0; i < n; i++) {
      const d = buf[i] - buf[i + tau];
      sum += d * d;
    }
    diff[tau] = sum;
  }

  const cmnd = new Float32Array(tauMax);
  cmnd[0] = 1;
  let running = 0;
  let bestTau = -1;
  let best = 1;
  for (let tau = 1; tau < tauMax; tau++) {
    running += diff[tau];
    cmnd[tau] = (diff[tau] * tau) / Math.max(1e-8, running);
    if (tau >= tauMin && cmnd[tau] < THRESHOLD && cmnd[tau] < cmnd[tau - 1]) {
      if (tau + 1 < tauMax && cmnd[tau] <= cmnd[tau + 1] && cmnd[tau] < best) {
        best = cmnd[tau];
        bestTau = tau;
      }
    }
  }
  if (bestTau < 0) {
    for (let tau = tauMin + 1; tau < tauMax - 1; tau++) {
      if (cmnd[tau] < best && cmnd[tau] <= cmnd[tau - 1] && cmnd[tau] <= cmnd[tau + 1]) {
        best = cmnd[tau];
        bestTau = tau;
      }
    }
  }
  if (bestTau < 0 || best > 0.28) return null;

  const s0 = cmnd[bestTau - 1];
  const s1 = cmnd[bestTau];
  const s2 = bestTau + 1 < tauMax ? cmnd[bestTau + 1] : s1;
  const denom = 2 * s1 - s2 - s0;
  const shift = denom === 0 ? 0 : (s0 - s2) / (2 * denom);
  const tau = bestTau + shift;
  if (tau < 1) return null;
  const hz = sampleRate / tau;
  if (hz < 70 || hz > 1200) return null;

  const midiExact = 69 + 12 * (Math.log(hz / 440) / Math.LN2);
  const midi = Math.round(midiExact);
  const cents = (midiExact - midi) * 100;
  const pc = ((midi % 12) + 12) % 12;
  const octave = Math.floor(midi / 12) - 1;
  const clarity = 1 - best;
  if (clarity < 0.72) return null;

  return {
    hz,
    cents,
    midi,
    note: NOTE_NAMES[pc],
    pitchClass: pc,
    octave,
    clarity,
    rms,
  };
}

export class MicTuner {
  constructor(onPitch) {
    this.onPitch = onPitch;
    this.listening = false;
    this.stream = null;
    this.ctx = null;
    this.node = null;
    this.source = null;
  }

  async start() {
    if (this.listening) return;
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
      },
    });
    this.ctx = new AudioContext();
    this.source = this.ctx.createMediaStreamSource(this.stream);
    const bufSize = 2048;
    this.node = this.ctx.createScriptProcessor(bufSize, 1, 1);
    this.node.onaudioprocess = (e) => {
      const input = e.inputBuffer.getChannelData(0);
      const copy = new Float32Array(input);
      const result = detectPitch(copy, this.ctx.sampleRate);
      this.onPitch(result);
    };
    const mute = this.ctx.createGain();
    mute.gain.value = 0;
    this.source.connect(this.node);
    this.node.connect(mute);
    mute.connect(this.ctx.destination);
    this.listening = true;
  }

  stop() {
    this.listening = false;
    try { this.node?.disconnect(); } catch (_) {}
    try { this.source?.disconnect(); } catch (_) {}
    try { this.stream?.getTracks().forEach((t) => t.stop()); } catch (_) {}
    try { this.ctx?.close(); } catch (_) {}
    this.node = null;
    this.source = null;
    this.stream = null;
    this.ctx = null;
  }
}
