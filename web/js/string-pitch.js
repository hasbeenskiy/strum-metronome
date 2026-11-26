/**
 * Высота струны читается с аппликатуры, не из имени аккорда.
 * × (−1) молчит, 0 — открытая струна текущего строя, N — эта открытая + N ладов.
 * Капо — те же правила, что у схемы (fingeringWithCapo).
 *
 * Равномерная темперация, A4 = 440 Гц ровно:
 *   hz = 440 * 2^((midi - 69) / 12)
 * В синтез уходит это значение без округления.
 */

import { fingeringWithCapo } from "./fretboard.js?v=ux4";

export const A4 = 440;

const PC = {
  C: 0, "C#": 1, Db: 1, D: 2, "D#": 3, Eb: 3, E: 4,
  F: 5, "F#": 6, Gb: 6, G: 7, "G#": 8, Ab: 8,
  A: 9, "A#": 10, Bb: 10, B: 11,
};

const SHARP = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const FLAT = ["C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"];

export function pitchClassOf(name) {
  const n = String(name ?? "").trim().replace("♯", "#").replace("♭", "b");
  const pc = PC[n];
  if (pc == null) throw new Error(`unknown pitch class: ${name}`);
  return pc;
}

/** hz = 440 * 2^((midi-69)/12). Без округления. */
export function hzFromMidi(midi) {
  return A4 * 2 ** ((midi - 69) / 12);
}

export function noteFromMidi(midi, preferFlat = false) {
  const m = midi | 0;
  const pc = ((m % 12) + 12) % 12;
  return {
    note: (preferFlat ? FLAT : SHARP)[pc],
    octave: Math.floor(m / 12) - 1,
    pc,
  };
}

/**
 * Открытые струны: нижняя — ближайшая к MIDI 40,
 * каждая следующая — ближайшее вхождение того же класса ВЫШЕ предыдущей.
 * Standard → E2 A2 D3 G3 B3 E4 (40 45 50 55 59 64).
 */
export function openStringMidis(notes) {
  const names = Array.isArray(notes) && notes.length === 6 ? notes : ["E", "A", "D", "G", "B", "E"];
  const midis = new Array(6);
  midis[0] = midiNearest(pitchClassOf(names[0]), 40);
  for (let i = 1; i < 6; i++) midis[i] = midiAbove(pitchClassOf(names[i]), midis[i - 1]);
  return midis;
}

function midiNearest(pc, target) {
  let best = target;
  let bestD = 99;
  for (let m = target - 18; m <= target + 18; m++) {
    if (((m % 12) + 12) % 12 !== pc) continue;
    const d = Math.abs(m - target);
    if (d < bestD || (d === bestD && m < best)) {
      bestD = d;
      best = m;
    }
  }
  return best;
}

function midiAbove(pc, prev) {
  let m = prev + 1;
  while (((m % 12) + 12) % 12 !== pc) m++;
  return m;
}

function prefersFlats(notes) {
  return (notes || []).some((n) => /b|♭/.test(String(n)));
}

/**
 * Шесть струн схемы, уже с капо.
 * string: 6 = толстая … 1 = тонкая. index: 0 = толстая.
 * silent: ×. hz — полная точность, null если молчит.
 */
export function stringsFromFingering({ tuningNotes, fingering, capo = 0 } = {}) {
  const notes = Array.isArray(tuningNotes) && tuningNotes.length === 6
    ? tuningNotes
    : ["E", "A", "D", "G", "B", "E"];
  const sounded = fingeringWithCapo(fingering, capo);
  const opens = openStringMidis(notes);
  const preferFlat = prefersFlats(notes);
  const frets = sounded.frets || [];
  const out = [];
  for (let i = 0; i < 6; i++) {
    const fret = frets[i] == null ? -1 : frets[i];
    const string = 6 - i;
    if (fret < 0) {
      out.push({
        index: i,
        string,
        fret: -1,
        silent: true,
        midi: null,
        hz: null,
        note: null,
        octave: null,
        openNote: notes[i],
      });
      continue;
    }
    const midi = opens[i] + fret;
    const named = noteFromMidi(midi, preferFlat);
    out.push({
      index: i,
      string,
      fret,
      silent: false,
      midi,
      hz: hzFromMidi(midi),
      note: named.note,
      octave: named.octave,
      openNote: notes[i],
    });
  }
  return out;
}

function pad(value, width) {
  return String(value).padStart(width, " ");
}

function rowLine(row) {
  if (row.silent) {
    return `${pad(row.string, 2)}  ${pad("×", 4)}  молчит`;
  }
  const name = `${row.note}${row.octave}`;
  return `${pad(row.string, 2)}  ${pad(row.fret, 4)}  ${name.padEnd(4, " ")}  midi ${pad(row.midi, 3)}  ${row.hz.toFixed(6)} Hz`;
}

/**
 * Текст для сверки. tunings — список {id, label, notes}.
 * shapes — { title, tuningNotes, fingering, capo }.
 * Частоты считает stringsFromFingering, не таблица вручную.
 */
export function renderHzTable({ tunings, shapes }) {
  const lines = [];
  lines.push("Частоты струн. Равномерная темперация, A4 = 440 Гц.");
  lines.push("hz = 440 * 2^((midi - 69) / 12)");
  lines.push("Нота снимается с аппликатуры: × молчит, 0 — открытая струна строя, N — открытая + N ладов.");
  lines.push("Струна 6 — толстая, струна 1 — тонкая. Имя аккорда только выбирает схему.");
  lines.push("Капо сдвигает любую форму: 0 → лад капо, N → N+капо. base 1 начинает окно на капо; base > 1 сдвигает окно вместе с ладами.");
  lines.push("Колонки: струна, лад, нота, midi, Гц.");
  lines.push("");
  lines.push("=== Открытые струны ===");
  for (const t of tunings || []) {
    lines.push("");
    lines.push(`## ${t.id}  ${t.label}  ${t.notes.join("-")}`);
    const rows = stringsFromFingering({
      tuningNotes: t.notes,
      fingering: { base: 1, frets: [0, 0, 0, 0, 0, 0], capo: 0 },
      capo: 0,
    });
    for (const row of rows) lines.push(rowLine(row));
  }
  lines.push("");
  lines.push("=== Схемы ===");
  for (const shape of shapes || []) {
    lines.push("");
    lines.push(`## ${shape.title}`);
    const stored = (shape.fingering?.frets || []).join(",");
    lines.push(`строй ${ (shape.tuningNotes || []).join("-") }  capo ${shape.capo | 0}  base ${shape.fingering?.base ?? 1}  frets ${stored}`);
    const rows = stringsFromFingering({
      tuningNotes: shape.tuningNotes,
      fingering: shape.fingering,
      capo: shape.capo | 0,
    });
    const sounded = rows.map((r) => (r.silent ? "x" : String(r.fret))).join(",");
    lines.push(`лады после капо: ${sounded}`);
    for (const row of rows) lines.push(rowLine(row));
  }
  lines.push("");
  return lines.join("\n");
}
