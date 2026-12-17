/** Circle of fifths, chords, progression ranking — shared logic for web → Android port. */

export const MAJOR = ["C", "G", "D", "A", "E", "B", "F#", "C#", "Ab", "Eb", "Bb", "F"];
export const MINOR = ["Am", "Em", "Bm", "F#m", "C#m", "G#m", "Ebm", "Bbm", "Fm", "Cm", "Gm", "Dm"];
/** Primary labels as on reference: flats at bottom (G♭/D♭), sharps as alts. */
export const MAJOR_SHOWN = ["C", "G", "D", "A", "E", "B", "G♭", "D♭", "A♭", "E♭", "B♭", "F"];
export const MAJOR_ALT = [null, null, null, null, null, null, "F♯", "C♯", null, null, null, null];
export const MINOR_SHOWN = ["Am", "Em", "Bm", "F♯m", "C♯m", "G♯m", "E♭m", "B♭m", "Fm", "Cm", "Gm", "Dm"];
export const MINOR_ALT = [null, null, null, null, null, "A♭m", "D♯m", null, null, null, null, null];
export const FIFTHS_PC = [0, 7, 2, 9, 4, 11, 6, 1, 8, 3, 10, 5];
export const ACCIDENTALS = [
  "нет знаков", "1♯", "2♯", "3♯", "4♯", "5♯", "6♯", "7♯ / 5♭", "4♭", "3♭", "2♭", "1♭",
];

/** Все поддерживаемые размеры (число «долей» в сетке). */
export const BEATS = [2, 3, 4, 5, 6, 7, 9];
/** Главный ряд: самые ходовые. */
export const BEATS_PRIMARY = [4, 3, 6];
/** «Подробнее»: редкие / дополнительные. */
export const BEATS_EXTRA = [2, 5, 7, 9];
/**
 * `:` пара без удара (пустая клетка). Поверх стрелки пара — P/p и дальше.
 * Пара — флаг поверх удара, как глушение и арпеджиато:
 * P/p вниз/вверх, Q/q то же с глушением, R/r с арпеджиато, S/s оба.
 * `W`/`w` арпеджиато, `V`/`v` арпеджиато с глушением. `~` старая волна вниз.
 * `H`/`h` приглушение ладонью вниз/вверх. С чаком, волной и парой не сочетается.
 */
export const CYCLE = ["-", "D", "U", "M", "m", ":", "~"];

const PAIR_ON = {
  D: "P", U: "p", M: "Q", m: "q", W: "R", w: "r", V: "S", v: "s", "~": "R", "-": "P", ":": "P",
};
const PAIR_OFF = {
  P: "D", p: "U", Q: "M", q: "m", R: "W", r: "w", S: "V", s: "v", ":": "D",
};

/** Снять флаг пары. «:» остаётся ударом вниз. */
export function stripPair(step) {
  return PAIR_OFF[step] || step;
}

export function isPairStep(step) {
  return Object.prototype.hasOwnProperty.call(PAIR_OFF, step);
}

/** Повесить или снять пару, не трогая направление, глушение и арпеджиато. */
export function withPair(step, on) {
  if (!on) {
    if (step === ":") return "-";
    return stripPair(step);
  }
  // Пустая клетка: только пара, без удара в ноль.
  if (step === "-" || step === ":") return ":";
  let base = stripPair(step);
  if (base === "H") base = "D";
  else if (base === "h") base = "U";
  return PAIR_ON[base] || "P";
}

export function togglePairStep(step) {
  return withPair(step, !isPairStep(step));
}
export const MAX_STEPS_PER_BAR = 32;
export const KEYS = [
  "C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B",
  "Cm", "C#m", "Dm", "Ebm", "Em", "Fm", "F#m", "Gm", "Abm", "Am", "Bbm", "Bm",
];

/** Major-family + extensions (power/sus/dim/aug — в SHARED_SUFFIX). */
export const MAJOR_SUFFIX = [
  "", "6", "maj7", "7", "9", "11", "13",
  "add9", "add11", "add#11", "(#11)", "maj9", "maj7#11", "maj9#11",
  "7b9", "7#9", "7#11", "7b13", "9#11", "13b9",
  "dim7",
];
/** Minor-family only (sus/power/dim/aug — в SHARED_SUFFIX, не «минорные»). */
export const MINOR_SUFFIX = [
  "m", "m6", "m7", "m9", "m11", "m13", "m(add9)", "m(add11)",
  "m7b5", "m9b5", "m(maj7)", "m(maj9)",
];
/** Extra qualities always offered when refining (power, sus, …). */
export const SHARED_SUFFIX = ["5", "sus2", "sus4", "dim", "aug", "6", "7", "9", "11", "add9", "dim7"];

export function wrap12(i) {
  return ((i % 12) + 12) % 12;
}

export function name(fifthsIndex, minor) {
  const i = wrap12(fifthsIndex);
  return minor ? MINOR[i] : MAJOR[i];
}

export function pitchClassOfMajor(fifthsIndex) {
  return FIFTHS_PC[wrap12(fifthsIndex)];
}

export function chordName(pc, minor) {
  const names = ["C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"];
  return names[wrap12(pc)] + (minor ? "m" : "");
}

export function chords(fifthsIndex, minor) {
  const I = pitchClassOfMajor(fifthsIndex);
  if (minor) {
    const i = (I + 9) % 12;
    return [
      chordName(i, true),
      chordName((i + 3) % 12, false),
      chordName((i + 8) % 12, false),
      chordName((i + 10) % 12, false),
      chordName((i + 5) % 12, true),
      chordName((i + 7) % 12, true),
      chordName((i + 7) % 12, false), // V
      chordName((i + 5) % 12, false), // IV — Radioactive-style
      chordName(i, false),            // I — E in Em
    ];
  }
  return [
    chordName(I, false),
    chordName((I + 7) % 12, false),
    chordName((I + 9) % 12, true),
    chordName((I + 5) % 12, false),
    chordName((I + 2) % 12, true),
    chordName((I + 4) % 12, true),
    chordName((I + 10) % 12, false),
    chordName((I + 2) % 12, false),
  ];
}

export function romans(minor) {
  return minor
    ? ["i", "III", "VI", "VII", "iv", "v", "V", "IV", "I"]
    : ["I", "V", "vi", "IV", "ii", "iii", "bVII", "II"];
}

export function functionNumber(selected, selectedMinor, sector, sectorMinor) {
  selected = wrap12(selected);
  sector = wrap12(sector);
  if (selectedMinor) {
    if (sectorMinor && sector === selected) return 1;
    if (!sectorMinor && sector === selected) return 3;
    if (!sectorMinor && sector === (selected + 11) % 12) return 6;
    if (!sectorMinor && sector === (selected + 1) % 12) return 7;
    return 0;
  }
  if (!sectorMinor && sector === selected) return 1;
  if (!sectorMinor && sector === (selected + 1) % 12) return 5;
  if (!sectorMinor && sector === (selected + 11) % 12) return 4;
  if (sectorMinor && sector === selected) return 6;
  return 0;
}

export function rhythmKeyIndex(fifthsIndex, minor) {
  const want = name(fifthsIndex, minor);
  for (let i = 0; i < KEYS.length; i++) {
    if (KEYS[i] === want) return i;
    if (want === "G#m" && KEYS[i] === "Abm") return i;
  }
  return minor ? 21 : 0;
}

export function fifthsFromRhythm(keyIndex) {
  let n = KEYS[keyIndex] || "Am";
  const minor = keyIndex >= 12;
  if (n === "Abm") n = "G#m";
  for (let i = 0; i < 12; i++) {
    if (minor && MINOR[i] === n) return i;
    if (!minor && MAJOR[i] === n) return i;
  }
  return 0;
}

export function minorFromRhythm(keyIndex) {
  return keyIndex >= 12;
}

export function rootOf(chord) {
  if (!chord) return "C";
  let n = 1;
  if (chord.length >= 2) {
    const c = chord[1];
    if (c === "#" || c === "b" || c === "♯" || c === "♭") n = 2;
  }
  return chord.slice(0, Math.min(n, chord.length));
}

function slashParts(chord) {
  const i = String(chord).indexOf("/");
  if (i < 0) return { head: chord, bass: null };
  return { head: chord.slice(0, i), bass: chord.slice(i + 1) };
}

function joinSlash(head, bass) {
  return bass == null ? head : `${head}/${bass}`;
}

/** Первая буква корня — заглавная. Суффикс (m7, maj) не меняется. */
function capRootLetter(piece) {
  if (!piece) return piece;
  return piece.charAt(0).toUpperCase() + piece.slice(1);
}

/**
 * Международный корень → немецкий. Bb раньше B: rootOf забирает «Bb» целиком.
 * A# и B# не трогаются.
 */
function germanRoot(root) {
  if (root === "Bb" || root === "B♭") return "B";
  if (root === "B") return "H";
  return root;
}

/** Немецкий корень → международный. Одиночная B → Bb; уже набранное Bb остаётся Bb. */
function internationalRoot(root) {
  if (root === "H") return "B";
  if (root === "B") return "Bb";
  return root;
}

function mapChordPiece(piece, mapRoot, capitalize) {
  if (!piece) return piece;
  const s = capitalize ? capRootLetter(piece) : piece;
  const root = rootOf(s);
  return mapRoot(root) + s.slice(root.length);
}

/** Подпись: Bm7 → Hm7, Bbm7 → Bm7, G/B → G/H, C/Bb → C/B. */
export function germanDisplayChord(chord) {
  if (!chord || chord === "—" || chord === "-") return chord;
  const { head, bass } = slashParts(chord);
  return joinSlash(
    mapChordPiece(head, germanRoot, false),
    bass == null ? null : mapChordPiece(bass, germanRoot, false),
  );
}

/**
 * Ввод при немецкой галочке: Hm7 → Bm7, B7 → Bb7, hm7 → Bm7, b7 → Bb7, g/h → G/B.
 * Вызывать до transposeChord / spellChordForKey.
 */
export function fromGermanChord(chord) {
  if (!chord || chord === "—" || chord === "-") return chord;
  const { head, bass } = slashParts(chord);
  return joinSlash(
    mapChordPiece(head, internationalRoot, true),
    bass == null ? null : mapChordPiece(bass, internationalRoot, true),
  );
}

export function isMinorChord(chord) {
  if (!chord) return false;
  const rest = chord.slice(rootOf(chord).length);
  return rest.startsWith("m") && !rest.startsWith("maj");
}

export function compose(root, suffix) {
  if (!suffix) return root;
  return root + suffix;
}

export function suffixLabel(suffix) {
  if (suffix === "" || suffix == null) return "maj";
  if (suffix === "(#11)") return "#11";
  return suffix;
}

const PC_SHARP = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const PC_FLAT = ["C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"];
/** Same mixed spelling as KEYS / chordName (C#, Eb, F#, Ab, Bb…). */
const PC_MIXED = ["C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"];
/** Круг квинт / пикер тональности: Db не C#, G#m не Abm. */
const PC_CANON_MAJOR = ["C", "Db", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"];
const PC_CANON_MINOR = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "Bb", "B"];
/**
 * Эталон хроматики: мажор как C (bII/bIII/bVI/bVII, #IV), минор как Am (bII, #III/#IV/#VI/#VII).
 * Индекс = полутон от тоники. b → PC_FLAT, # → PC_SHARP, иначе буква ступени.
 */
const MAJOR_CHROMATIC_ROMAN = ["I", "bII", "II", "bIII", "III", "IV", "#IV", "V", "bVI", "VI", "bVII", "VII"];
const MINOR_CHROMATIC_ROMAN = ["I", "bII", "II", "III", "#III", "IV", "#IV", "V", "VI", "#VI", "VII", "#VII"];
const DEGREE_ROMAN = ["I", "II", "III", "IV", "V", "VI", "VII"];
const LETTER_ORDER = ["C", "D", "E", "F", "G", "A", "B"];
const ROOT_PC = {
  C: 0, "C#": 1, "C♯": 1, Db: 1, "D♭": 1,
  D: 2, "D#": 3, "D♯": 3, Eb: 3, "E♭": 3,
  E: 4, F: 5, "F#": 6, "F♯": 6, Gb: 6, "G♭": 6,
  G: 7, "G#": 8, "G♯": 8, Ab: 8, "A♭": 8,
  A: 9, "A#": 10, "A♯": 10, Bb: 10, "B♭": 10, B: 11,
};

/**
 * Написание по тональности: F#m и B/E/A/D/G → диезы, Abm/F/Dm → бемоли.
 * C и Am без знаков → null (смешанное).
 */
export function preferFlatForKey(keyName) {
  const name = String(keyName || "");
  const root = rootOf(name);
  if (/[b♭]/.test(root)) return true;
  if (/[#♯]/.test(root)) return false;
  const i = MAJOR.indexOf(name) >= 0 ? MAJOR.indexOf(name) : MINOR.indexOf(name);
  if (i >= 1 && i <= 7) return false;
  if (i >= 8) return true;
  return null;
}

/** Black-key roots that have enharmonic ♯/♭ spellings (C#/Db …). */
export function keyHasEnharmonicToggle(keyName) {
  const pc = rootPitchClass(keyName);
  return pc === 1 || pc === 3 || pc === 6 || pc === 8 || pc === 10;
}

/** Буква N-й ступени от тоники + знак, чтобы совпасть с pitch class. */
function spellNaturalDegreeRoot(tonicRoot, degree /* 1..7 */, pc) {
  const tonicLetter = tonicRoot[0] && tonicRoot[0].toUpperCase();
  const li = LETTER_ORDER.indexOf(tonicLetter);
  if (li < 0) return PC_MIXED[pc];
  const letter = LETTER_ORDER[(li + degree - 1) % 7];
  for (const name of [letter, `${letter}#`, `${letter}b`]) {
    if (ROOT_PC[name] === pc) return name;
  }
  return PC_MIXED[pc];
}

/**
 * Корень по эталону C/Am: знак из римской ступени (#→диезы, b→бемоли),
 * натуральные — буквой ступени от тоники (Fm III → Ab, не G#).
 */
function spellPcForKeyMode(pc, keyName) {
  const tonicPc = rootPitchClass(keyName);
  if (tonicPc == null) return PC_MIXED[wrap12(pc)];
  const step = (wrap12(pc) - tonicPc + 12) % 12;
  const minorKey = isMinorChord(keyName);
  const roman = (minorKey ? MINOR_CHROMATIC_ROMAN : MAJOR_CHROMATIC_ROMAN)[step];
  if (roman.startsWith("b")) return PC_FLAT[wrap12(pc)];
  if (roman.startsWith("#")) return PC_SHARP[wrap12(pc)];
  const degree = DEGREE_ROMAN.indexOf(roman) + 1;
  return spellNaturalDegreeRoot(rootOf(keyName), degree, wrap12(pc));
}

/**
 * Respell enharmonic roots to match the key (Gbm↔F#m, G#m↔Abm).
 * Quality / suffix is preserved. Slash bass uses the same table as the root.
 * @param {boolean|null|undefined} preferOverride true=♭, false=♯, null=эталон C/Am по тональности, undefined=from keyName
 */
export function spellChordForKey(chord, keyName, preferOverride) {
  if (!chord || chord === "—" || chord === "-") return chord;
  // undefined → эталон C/Am; true/false — принудительно из тумблера.
  const prefer = preferOverride !== undefined ? preferOverride : null;
  const spellPiece = (piece) => {
    if (!piece) return piece;
    const root = rootOf(piece);
    const rest = piece.slice(root.length);
    const pc = ROOT_PC[root];
    if (pc == null) return piece;
    if (prefer === true) return PC_FLAT[pc] + rest;
    if (prefer === false) return PC_SHARP[pc] + rest;
    return spellPcForKeyMode(pc, keyName) + rest;
  };
  const { head, bass } = slashParts(chord);
  return joinSlash(spellPiece(head), bass == null ? null : spellPiece(bass));
}

/**
 * Подпись тональности / корня для UI.
 * accidentalMode: null канон, false диезы, true бемоли.
 * Хранение KEYS / сетки не меняет.
 */
export function formatKeyName(canonicalKey, accidentalMode) {
  if (!canonicalKey || canonicalKey === "—" || canonicalKey === "-") return canonicalKey;
  const { head, bass } = slashParts(canonicalKey);
  const spell = (piece) => {
    if (!piece) return piece;
    const root = rootOf(piece);
    const rest = piece.slice(root.length);
    const pc = ROOT_PC[root];
    if (pc == null) return piece;
    const minor = rest.startsWith("m") && !rest.startsWith("maj");
    let names = PC_CANON_MAJOR;
    if (accidentalMode === true) names = PC_FLAT;
    else if (accidentalMode === false) names = PC_SHARP;
    else names = minor ? PC_CANON_MINOR : PC_CANON_MAJOR;
    return names[pc] + rest;
  };
  return bass == null ? spell(head) : `${spell(head)}/${spell(bass)}`;
}

/** Каноническое имя для каталога аппликатур (смешанные корни как в KEYS). */
export function canonicalChordName(chord) {
  if (!chord || chord === "—" || chord === "-") return chord;
  const root = rootOf(chord);
  const rest = chord.slice(root.length);
  const pc = ROOT_PC[root];
  if (pc == null) return chord;
  return PC_MIXED[pc] + rest;
}

/** Имена для поиска аппликатуры: канон + ♯ + ♭ (C# ↔ Db). */
export function fingeringNameAliases(chord) {
  if (!chord || chord === "—" || chord === "-") return [];
  const root = rootOf(chord);
  const rest = chord.slice(root.length);
  const pc = ROOT_PC[root];
  if (pc == null) return [chord];
  const out = [];
  const push = (n) => {
    if (n && !out.includes(n)) out.push(n);
  };
  push(chord);
  push(PC_MIXED[pc] + rest);
  push(PC_SHARP[pc] + rest);
  push(PC_FLAT[pc] + rest);
  const paren = rest.replace(/^m(add\d+)$/, "m($1)");
  const bare = rest.replace(/^m\((add\d+)\)$/, "m$1");
  for (const alt of [paren, bare]) {
    if (alt === rest) continue;
    push(PC_MIXED[pc] + alt);
    push(PC_SHARP[pc] + alt);
    push(PC_FLAT[pc] + alt);
  }
  return out;
}

/** Prefer flats for display when capo / common guitar keys. */
export function transposeChord(chord, semitones, preferFlat = true) {
  if (!chord || chord === "—" || chord === "-") return chord;
  const root = rootOf(chord);
  const rest = chord.slice(root.length);
  const pc = ROOT_PC[root];
  if (pc == null) return chord;
  const next = wrap12(pc + semitones);
  const names = preferFlat ? PC_FLAT : PC_SHARP;
  return names[next] + rest;
}

export function soundingFromCapo(shapeChord, capoFrets) {
  return transposeChord(shapeChord, Math.max(0, capoFrets | 0), true);
}

export function shapeFromSounding(soundingChord, capoFrets) {
  return transposeChord(soundingChord, -Math.max(0, capoFrets | 0), true);
}

export function rootPitchClass(chord) {
  if (!chord || chord === "—" || chord === "-") return null;
  const pc = ROOT_PC[rootOf(chord)];
  return pc == null ? null : pc;
}

const DEGREE_COLOR = {
  1: "#3d9b4a",
  2: "#5b8def",
  3: "#8e63d9",
  4: "#2aa0a0",
  5: "#e39b2b",
  6: "#d45d96",
  7: "#d64d4d",
};
const DEGREE_INDEX = { VII: 7, VI: 6, IV: 4, III: 3, II: 2, V: 5, I: 1 };
const ROMAN_NEUTRAL = "#8a938c";

function mixWhite(hex, whitePart) {
  const h = String(hex).replace("#", "");
  const ch = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
  const mix = ch.map((c) => Math.round(c * (1 - whitePart) + 255 * whitePart));
  return `#${mix.map((n) => n.toString(16).padStart(2, "0")).join("")}`;
}

/**
 * Цвет ступени. Префикс b/# — светлый оттенок той же ступени (смешение с белым, не opacity).
 * vii° насыщенный, bVII светлый. Пустая или чужая строка — серый.
 */
export function colorForRoman(roman) {
  const s = String(roman || "").toUpperCase();
  const m = s.match(/^([B#♭♯])?(VII|VI|IV|III|II|V|I)/);
  if (!m) return ROMAN_NEUTRAL;
  const base = DEGREE_COLOR[DEGREE_INDEX[m[2]]];
  if (!base) return ROMAN_NEUTRAL;
  return m[1] ? mixWhite(base, 0.5) : base;
}

/** Color by position on the circle of fifths (stable per root). */
export function colorForChordRoot(chord) {
  const pc = rootPitchClass(chord);
  if (pc == null) return "#8a938c";
  const fifthsIdx = FIFTHS_PC.indexOf(pc);
  const i = fifthsIdx >= 0 ? fifthsIdx : 0;
  // CoF-ish palette: tonic green → dominant orange → farther cooler/warmer
  const PALETTE = [
    "#6bbf3d", // C
    "#8fbf4a", // G
    "#b7e04a", // D
    "#d4e05c", // A
    "#e8c84a", // E
    "#f5a54a", // B
    "#e8885a", // F#
    "#d46b6b", // C#
    "#c45a8c", // G#
    "#9b6bc4", // D#
    "#6b8ac4", // A#
    "#5aa8a0", // F
  ];
  return PALETTE[i % 12];
}

export const TUNINGS = [
  { id: "standard", label: "Standard", notes: ["E", "A", "D", "G", "B", "E"] },
  { id: "dropd", label: "Drop D", notes: ["D", "A", "D", "G", "B", "E"] },
  { id: "dropc", label: "Drop C", notes: ["C", "G", "C", "F", "A", "D"] },
  { id: "dadgad", label: "DADGAD", notes: ["D", "A", "D", "G", "A", "D"] },
  { id: "openg", label: "Open G", notes: ["D", "G", "D", "G", "B", "D"] },
  { id: "opend", label: "Open D", notes: ["D", "A", "D", "F#", "A", "D"] },
  { id: "halfdown", label: "½ вниз", notes: ["Eb", "Ab", "Db", "Gb", "Bb", "Eb"] },
  { id: "fulldown", label: "1 вниз", notes: ["D", "G", "C", "F", "A", "D"] },
];

export function tuningById(id) {
  return TUNINGS.find((t) => t.id === id) || TUNINGS[0];
}

export function formatTuning(tuning) {
  const t = typeof tuning === "string" ? tuningById(tuning) : tuning;
  return (t?.notes || TUNINGS[0].notes).join("-");
}

function rootEquals(a, b) {
  const pa = rootPitchClass(a);
  const pb = rootPitchClass(b);
  if (pa == null || pb == null || pa !== pb) return false;
  return romanQuality(a) === romanQuality(b);
}

/**
 * Сырой вес ≠ процент. Веса сравнивают кандидатов; проценты даёт percent()
 * после нормировки: q(r) = weight(r) / Σ weight. Вес 1.63 ≠ 163%.
 *
 * Минор, старт: целевая доля тоники i задаётся константой ниже.
 * Остальные стартовые веса масштабируются, чтобы сохранить пропорции между собой.
 */
export const MINOR_TONIC_START_PROBABILITY = 0.6;

/**
 * Исходные сырые веса первого аккорда (минор), до масштабирования под 60%.
 * Вес 0 → ступень не показывается в подсказках (ни старт, ни «следующий»).
 * Пример: I: 0 и IV: 0 — A и D при Key Am не в чипах.
 */
const MINOR_FIRST_RAW = {
  i: 1, III: 0.92, VI: 0.55, VII: 0.42, iv: 0.2, v: 0.16, V: 0.18, IV: 0, I: 0,
};

/**
 * Сырые веса первого аккорда (мажор). Уже ≈ целевые доли после percent()
 * (сумма ненулевых = 1): I 60%, vi 15%, IV 9%, V 7%, ii/bVII/iii по 3%.
 * II: 0 → скрыт в подсказках (dorian остаётся в romans/chords для контекстов).
 */
const MAJOR_FIRST_RAW = {
  I: 0.60, vi: 0.15, IV: 0.09, V: 0.07, ii: 0.03, bVII: 0.03, iii: 0.03, II: 0,
};

/** false, если в FIRST_RAW явно указано 0. */
function isDegreeEnabled(roman, minor) {
  const raw = minor ? MINOR_FIRST_RAW : MAJOR_FIRST_RAW;
  if (!Object.prototype.hasOwnProperty.call(raw, roman)) return true;
  return Number(raw[roman]) !== 0;
}

/**
 * Сырые веса старта в миноре: i фиксирован, остальные × k,
 * k = wT·(1−p)/(p·S), чтобы q(i)=p после percent(). Нулевые веса в сумму S не входят.
 */
function minorFirstWeightsScaled() {
  const p = MINOR_TONIC_START_PROBABILITY;
  const wT = MINOR_FIRST_RAW.i;
  let S = 0;
  for (const [r, w] of Object.entries(MINOR_FIRST_RAW)) {
    if (r !== "i" && w > 0) S += w;
  }
  const k = S > 0 ? (wT * (1 - p)) / (p * S) : 0;
  const out = { i: wT };
  for (const [r, w] of Object.entries(MINOR_FIRST_RAW)) {
    if (r !== "i") out[r] = w > 0 ? w * k : 0;
  }
  return out;
}

const MINOR_FIRST_SCALED = minorFirstWeightsScaled();

/** Сырой вес первого аккорда по ступени. Мажор не масштабируется. */
function firstScore(roman, minor) {
  if (!isDegreeEnabled(roman, minor)) return 0;
  const table = minor ? MINOR_FIRST_SCALED : MAJOR_FIRST_RAW;
  return table[roman] ?? 0.08;
}

/**
 * Переходы по ступеням (сырые веса).
 * В миноре v = Em, V = E мажор — разные ключи. Усиление E — через веса →V / V→i,
 * не через глобальный patternBoost.
 * Эталон Am–F–C–G = i→VI→III→VII; неизвестная пара → 0.08; повтор ступени → 0.1.
 */
function transScore(from, to, minor) {
  if (!from) return firstScore(to, minor);
  if (from === to) return 0.1;
  const key = `${from}>${to}`;
  // Минор: усилен V (E maj). Смена одного веса в строке меняет % у всех кандидатов строки
  // (нормировка на сумму строки в percent / nextCandidates).
  // Базовые переходы (сырые веса). i>V и V>i — разные направления.
  // Особые истории — MINOR_CONTEXT_WEIGHTS / patternBoost, не универсальный T.
  const minorMap = {
    // После Am: F > C > Dm > G.
    "i>VI": 1.0,
    "i>III": 0.78,
    "i>VII": 0.55,
    "i>iv": 0.60,
    "i>v": 0.22,
    "i>V": 0.12,
    "i>IV": 0.14,
    "i>I": 0.08,
    // После F.
    "VI>III": 1.0,
    "VI>i": 0.55,
    "VI>VII": 0.42,
    "VI>iv": 0.18,
    "VI>V": 0.16,
    // После C.
    "III>VII": 1.0,
    "III>i": 0.4,
    "III>VI": 0.32,
    "III>IV": 0.28,
    "III>I": 0.12,
    "III>V": 0.16,
    // После G.
    "VII>i": 0.98,
    "VII>III": 1.10,
    "VII>IV": 0.18,
    "VII>VI": 0.26,
    "VII>V": 0.12,
    // После Dm.
    "iv>i": 0.30,
    "iv>VII": 0.35,
    "iv>v": 0.55,
    "iv>V": 0.50,
    // После Em.
    "v>i": 0.78,
    "v>V": 0.12,
    // После E мажор — Am около 94%.
    "V>i": 9.0,
    "IV>i": 0.38,
    "IV>V": 0.16,
    "I>i": 0.28,
    "I>V": 0.16,
  };
  // Мажор: fallback, когда нет MAJOR_CONTEXT_WEIGHTS. Ориентиры — одиночные профили.
  const majorMap = {
    "I>V": 1.0, "I>IV": 0.75, "I>vi": 0.50, "I>ii": 0.125, "I>iii": 0.08, "I>bVII": 0.08,
    "V>I": 1.0, "V>vi": 0.42, "V>IV": 0.17, "V>ii": 0.08, "V>iii": 0.08,
    "IV>V": 1.0, "IV>I": 0.89, "IV>vi": 0.22, "IV>ii": 0.08, "IV>iii": 0.08,
    "vi>IV": 1.0, "vi>I": 0.67, "vi>ii": 0.33, "vi>V": 0.11, "vi>iii": 0.08,
    "ii>V": 1.0, "ii>I": 0.67, "ii>vi": 0.33, "ii>IV": 0.16, "ii>iii": 0.08,
    "iii>vi": 1.0, "iii>I": 0.45, "iii>IV": 0.27, "iii>V": 0.08, "iii>ii": 0.08,
    "bVII>IV": 1.0, "bVII>I": 0.70, "bVII>V": 0.20, "bVII>vi": 0.08, "bVII>ii": 0.08,
    "II>V": 0.65, "II>I": 0.35, "II>vi": 0.20,
  };
  return (minor ? minorMap : majorMap)[key] ?? 0.08;
}

function romanOfPiece(chord, ch, rom) {
  for (let i = 0; i < ch.length; i++) {
    if (rootEquals(chord, ch[i])) return rom[i];
  }
  return null;
}

function romanQuality(chord) {
  const rest = chord.slice(rootOf(chord).length).toLowerCase();
  if (rest.startsWith("dim") || rest.startsWith("m7b5")) return "dim";
  if (rest.startsWith("m") && !rest.startsWith("maj")) return "min";
  return "maj";
}

/**
 * Ступень по полутону от тоники (эталон C / Am), качество — по аккорду.
 * Не зависит от энгармонического написания (F в B → #IV, не bV).
 */
export function romanForChord(fifthsIndex, minor, chord) {
  if (!chord || chord === "—" || chord === "-") return "";
  const notePc = rootPitchClass(chord);
  if (notePc == null) return "";
  const majorTonic = pitchClassOfMajor(fifthsIndex);
  const tonicPc = minor ? (majorTonic + 9) % 12 : majorTonic;
  const step = (notePc - tonicPc + 12) % 12;
  let roman = (minor ? MINOR_CHROMATIC_ROMAN : MAJOR_CHROMATIC_ROMAN)[step];
  const q = romanQuality(chord);
  if (q !== "maj") roman = roman.toLowerCase();
  if (q === "dim") roman += "°";
  return roman;
}

/** 12 мажоров и 12 миноров от тоники по полутонам. Имя — смешанное; показ через spellForKey. */
export function basicTriads(fifthsIndex, minor) {
  const majorTonic = pitchClassOfMajor(fifthsIndex);
  const tonic = minor ? (majorTonic + 9) % 12 : majorTonic;
  const line = (isMinor) => {
    const out = [];
    for (let step = 0; step < 12; step++) {
      const name = chordName((tonic + step) % 12, isMinor);
      out.push({ chord: name, roman: romanForChord(fifthsIndex, minor, name) });
    }
    return out;
  };
  return { majors: line(false), minors: line(true) };
}

/** Migrate legacy one-chord-per-bar list → timed events (absolute cell index). */
export function eventsFromGridChords(gridChords, beats, subdiv) {
  const spb = stepCount(beats, subdiv);
  const list = Array.isArray(gridChords) && gridChords.length ? gridChords : ["—"];
  const events = list.map((chord, i) => ({
    at: i * spb,
    chord: chord && chord !== "—" ? chord : "—",
  }));
  return normalizeChordEvents(events, list.length * spb);
}

export function normalizeChordEvents(events, loopSteps) {
  const n = Math.max(1, loopSteps | 0);
  const map = new Map();
  for (const e of events || []) {
    if (!e || e.chord == null) continue;
    const at = ((Number(e.at) | 0) % n + n) % n;
    map.set(at, { at, chord: String(e.chord) || "—" });
  }
  if (!map.has(0)) map.set(0, { at: 0, chord: "—" });
  return [...map.values()].sort((a, b) => a.at - b.at);
}

export function chordAtStep(events, absStep) {
  const list = events?.length ? events : [{ at: 0, chord: "—" }];
  let cur = list[0].chord;
  for (const e of list) {
    if (e.at <= absStep) cur = e.chord;
    else break;
  }
  return cur;
}

export function barCountFromEvents(events, stepsPerBar) {
  const spb = Math.max(1, stepsPerBar | 0);
  let maxAt = 0;
  for (const e of events || []) maxAt = Math.max(maxAt, e.at | 0);
  return Math.max(1, Math.floor(maxAt / spb) + 1);
}

/** Remap event positions when meter/subdivision changes. */
export function remapChordEvents(events, oldSpb, newSpb, barCount) {
  const o = Math.max(1, oldSpb | 0);
  const n = Math.max(1, newSpb | 0);
  const bars = Math.max(1, barCount | 0);
  const remapped = (events || []).map((e) => {
    const bar = Math.floor((e.at | 0) / o);
    const frac = ((e.at | 0) % o) / o;
    const at = Math.min(bars * n - 1, bar * n + Math.round(frac * n));
    return { at, chord: e.chord };
  });
  return normalizeChordEvents(remapped, bars * n);
}

/**
 * Готовые распределения для коротких историй мажора (сумма ≈ 1 → % после percent()).
 * Ключ = path.join("-") по romans(false): I V vi IV ii iii bVII II.
 * «others» размазаны по оставшимся ступеням (включая II, если не задан явно).
 *
 * Конфликты спецификации:
 * - path ["ii"]: item 5 (vacuum after Dm) vs item 21 (started with Dm) —
 *   одна и та же история; берём item 21 (детальное: +IV 7%).
 * - "I-IV-V": item 9 (I 80%/vi 15%) vs item 19 (I 90%/vi 7%) — item 19 supersedes 9.
 */
const MAJOR_CONTEXT_WEIGHTS = {
  // After C
  "I": {
    V: 0.40, IV: 0.30, vi: 0.20, ii: 0.05,
    I: 0.0125, iii: 0.0125, bVII: 0.0125, II: 0.0125,
  },
  // After G
  "V": {
    I: 0.60, vi: 0.25, IV: 0.10,
    V: 0.01, ii: 0.01, iii: 0.01, bVII: 0.01, II: 0.01,
  },
  // After F
  "IV": {
    V: 0.45, I: 0.40, vi: 0.10,
    IV: 0.01, ii: 0.01, iii: 0.01, bVII: 0.01, II: 0.01,
  },
  // After Am
  "vi": {
    IV: 0.45, I: 0.30, ii: 0.15, V: 0.05,
    vi: 0.0125, iii: 0.0125, bVII: 0.0125, II: 0.0125,
  },
  // After Dm — item 21 preferred over item 5 (same path ["ii"])
  "ii": {
    V: 0.45, I: 0.30, vi: 0.15, IV: 0.07,
    ii: 0.0075, iii: 0.0075, bVII: 0.0075, II: 0.0075,
  },
  // After Em
  "iii": {
    vi: 0.55, I: 0.25, IV: 0.15,
    V: 0.01, ii: 0.01, iii: 0.01, bVII: 0.01, II: 0.01,
  },
  // After Bb
  "bVII": {
    IV: 0.50, I: 0.35, V: 0.10,
    vi: 0.01, ii: 0.01, iii: 0.01, bVII: 0.01, II: 0.01,
  },
  // C→F
  "I-IV": {
    V: 0.70, vi: 0.25,
    I: 0.008333, IV: 0.008333, ii: 0.008333, iii: 0.008333, bVII: 0.008333, II: 0.008335,
  },
  // C→F→G — item 19 supersedes softer item 9 (I 80%/vi 15%)
  "I-IV-V": {
    I: 0.90, vi: 0.07,
    V: 0.005, IV: 0.005, ii: 0.005, iii: 0.005, bVII: 0.005, II: 0.005,
  },
  // C→G→Am
  "I-V-vi": {
    IV: 0.75, I: 0.15, ii: 0.07,
    V: 0.006, vi: 0.006, iii: 0.006, bVII: 0.006, II: 0.006,
  },
  // C→Dm — item 22 detail (II kept for dorian flavour)
  "I-ii": {
    V: 0.35, I: 0.25, vi: 0.15, IV: 0.10, II: 0.06, iii: 0.05, bVII: 0.03, ii: 0.01,
  },
  // C→Am
  "I-vi": {
    IV: 0.60, ii: 0.25, V: 0.10,
    I: 0.01, vi: 0.01, iii: 0.01, bVII: 0.01, II: 0.01,
  },
  // Dm→G
  "ii-V": {
    I: 0.92, vi: 0.05,
    V: 0.005, IV: 0.005, ii: 0.005, iii: 0.005, bVII: 0.005, II: 0.005,
  },
  // C→F→Dm
  "I-IV-ii": {
    V: 0.60, vi: 0.25, I: 0.10,
    IV: 0.01, ii: 0.01, iii: 0.01, bVII: 0.01, II: 0.01,
  },
  // G→C (path only V-I; start was not C)
  "V-I": {
    IV: 0.55, vi: 0.30, V: 0.10,
    I: 0.01, ii: 0.01, iii: 0.01, bVII: 0.01, II: 0.01,
  },
  // F→Dm
  "IV-ii": {
    V: 0.70, vi: 0.20, I: 0.05,
    IV: 0.01, ii: 0.01, iii: 0.01, bVII: 0.01, II: 0.01,
  },
  // C→G short trap
  "I-V": {
    vi: 0.50, I: 0.34, IV: 0.10,
    V: 0.01, ii: 0.01, iii: 0.01, bVII: 0.02, II: 0.01,
  },
  // C→F→G→C finale — soft landing / repeat I
  "I-IV-V-I": {
    I: 0.93,
    V: 0.01, vi: 0.01, IV: 0.01, ii: 0.01, iii: 0.01, bVII: 0.01, II: 0.01,
  },
};

/**
 * Готовые распределения для коротких историй (сумма ≈ 1 → % после percent()).
 * Перекрывают transScore+patternBoost, пока path совпадает с ключом.
 * i-III-VII задаёт D (IV) явно — даже если IV:0 в MINOR_FIRST_RAW.
 */
const MINOR_CONTEXT_WEIGHTS = {
  "VI": {
    i: 0.29, III: 0.12, VI: 0.04, VII: 0.29, iv: 0.17, v: 0.03, V: 0.04, IV: 0.02,
  },
  // F → G без предшествующего Am.
  "VI-VII": {
    i: 0.60,   // Am — 60%
    III: 0.25, // C — 25%
    VI: 0.01,  // F — 1%
    VII: 0.01, // G — 1%
    iv: 0.01,  // Dm — 1%
    v: 0.10,   // Em — 10%
    V: 0.01,   // E — 1%
    IV: 0.01,  // D — 1%
  },
  "III": {
    i: 0.30, III: 0.05, VI: 0.10, VII: 0.35, iv: 0.08, v: 0.04, V: 0.05, IV: 0.03,
  },
  "i-VI": {
    i: 0.15, III: 0.42, VI: 0.03, VII: 0.28, iv: 0.05, v: 0.02, V: 0.03, IV: 0.02,
  },
  "v": {
    i: 0.49, III: 0.27, VI: 0.15, VII: 0.03, iv: 0.02, v: 0.01, V: 0.02, IV: 0.01,
  },
  "i-iv": {
    i: 0.03, III: 0.20, VI: 0.25, VII: 0.15, iv: 0.01, v: 0.15, V: 0.20, IV: 0.01,
  },
  "VI-iv": {
    i: 0.30, III: 0.07, VI: 0.04, VII: 0.35, iv: 0.01, v: 0.03, V: 0.18, IV: 0.02,
  },
  "i-VI-iv": {
    i: 0.20, III: 0.10, VI: 0.05, VII: 0.25, iv: 0.02, v: 0.05, V: 0.28, IV: 0.05,
  },
  "i-III-VII": {
    i: 0.41, III: 0.01, VI: 0.04, VII: 0.01, iv: 0.03, v: 0.11, V: 0.29, IV: 0.1,
  },
  // Am → G → C → ?
  "i-VII-III": {
    i: 0.25, III: 0.02, VI: 0.45, VII: 0.02, iv: 0.10, v: 0.10, V: 0.05, IV: 0.01,
  },
};

/**
 * Множитель к сырому весу по истории path (не универсальный T).
 * Не дублирует MINOR_CONTEXT_WEIGHTS: для ключей профиля (VI, III, i-VI, v, i-iv, …) веса уже там.
 */
function patternBoost(path, next, minor) {
  const p = path.join("-");
  if (minor) {
    if (p === "i-VI" && next === "III") return 1.35; // Am–F → C
    if (p === "i-VI-III" && next === "VII") return 2.5; // Am–F–C → G
    if (p === "VI-III" && next === "VII") return 1.4; // F–C → G
    if (p === "i-VI-III-VII" && next === "i") return 1.6; // Am–F–C–G → Am
    if (p === "i-VI-VII" && next === "i") return 1.5; // Am–F–G → Am
    if (p === "i-VII-III" && next === "V") return 2.5; // Am–G–C → E
    if (p === "i-VII" && next === "III") return 2.5; // Am–G → C
    // После F→Dm: ослабить E (G > Am > E)
    if (p === "VI-iv" && next === "V") return 0.5;
    // После Am→F→Dm: E чуть выше G (~3 п.п. при текущих T)
    if (p === "i-VI-iv" && next === "V") return 0.82;
    // После C→G: Am чуть вероятнее
    if (p === "III-VII" && next === "i") return 1.3;
  } else {
    if (p === "I-vi-IV" && next === "V") return 2.2;
    if (p === "I-V-vi" && next === "IV") return 2.0;
    if (p === "vi-IV-I" && next === "V") return 1.8;
  }
  return 1;
}

/** Число диезов/бемолей у тональности на круге (0 = C / Am). */
export function accidentalsCount(fifthsIndex) {
  const i = wrap12(fifthsIndex);
  return i <= 6 ? i : 12 - i;
}

const SIG_SHARPS = ["F#", "C#", "G#", "D#", "A#", "E#", "B#"];
const SIG_FLATS = ["Bb", "Eb", "Ab", "Db", "Gb", "Cb", "Fb"];

/**
 * Знаки при ключе. preferFlat: true=♭, false=♯, null=авто по стороне круга.
 * Авто: i≥7 как на пикере/каноне (Db, Bbm → ♭), i≤6 → ♯ (F#, D#m).
 * Принудительный режим респеллит те же ступени (Bb→A# и т.п.).
 */
export function keySignatureNotes(fifthsIndex, preferFlat) {
  const i = wrap12(fifthsIndex);
  if (i === 0) return { kind: "none", notes: [] };

  const autoFlat = i >= 7;
  const useFlat = preferFlat === true
    ? true
    : preferFlat === false
      ? false
      : autoFlat;

  // Базовый набор по стороне круга (до респелла)
  let base;
  if (autoFlat || i >= 6 && preferFlat === true) {
    const n = (12 - i) % 12;
    if (!n) return { kind: "none", notes: [] };
    base = { kind: "flat", notes: SIG_FLATS.slice(0, Math.min(7, n)) };
  } else if (i >= 1 && i <= 7) {
    base = { kind: "sharp", notes: SIG_SHARPS.slice(0, i) };
  } else {
    const n = (12 - i) % 12;
    if (!n) return { kind: "none", notes: [] };
    base = { kind: "flat", notes: SIG_FLATS.slice(0, Math.min(7, n)) };
  }

  if ((useFlat && base.kind === "flat") || (!useFlat && base.kind === "sharp")) {
    return base;
  }
  // Респелл: те же pitch class, другое написание
  const names = useFlat ? PC_FLAT : PC_SHARP;
  return {
    kind: useFlat ? "flat" : "sharp",
    notes: base.notes.map((n) => {
      const pc = ROOT_PC[n];
      return pc == null ? n : names[pc];
    }),
  };
}

/** Подпись для UI: «нет знаков» / «F♯ C♯» / «B♭ E♭». */
export function keySignatureLabel(fifthsIndex, preferFlat) {
  const { kind, notes } = keySignatureNotes(fifthsIndex, preferFlat);
  if (kind === "none" || !notes.length) return "нет знаков";
  return notes.map((n) => n.replace(/#/g, "♯").replace(/b/g, "♭")).join(" ");
}

/**
 * Первый аккорд, когда в сетке ещё нет прогрессии.
 * Вероятность ступени в выбранной тональности (I/i первая); при смене Key — та же логика.
 */
export function firstChordCandidates(fifthsIndex = 0, minor = false) {
  const ch = chords(fifthsIndex, minor);
  const rom = romans(minor);
  const n = accidentalsCount(fifthsIndex);
  const out = ch
    .map((chord, i) => ({
      chord,
      roman: rom[i],
      score: firstScore(rom[i], minor),
      accidentals: n,
    }))
    .filter((c) => isDegreeEnabled(c.roman, minor))
    .filter((x) => !(minor && x.roman === "I"));
  out.sort((a, b) => b.score - a.score);
  return out;
}

export function nextCandidates(fifthsIndex, minor, piece) {
  const pathChords = (piece || []).filter((c) => c && c !== "—");
  if (!pathChords.length) return firstChordCandidates(fifthsIndex, minor);

  const ch = chords(fifthsIndex, minor);
  const rom = romans(minor);
  const path = pathChords.map((c) => romanOfPiece(c, ch, rom)).filter(Boolean);
  const prevRoman = path.length ? path[path.length - 1] : null;
  const contextWeights = minor
    ? MINOR_CONTEXT_WEIGHTS[path.join("-")]
    : MAJOR_CONTEXT_WEIGHTS[path.join("-")];
  const out = ch.map((chord, i) => {
    const roman = rom[i];
    if (minor && roman === "I") return null;
    if (contextWeights) {
      return {
        chord,
        roman,
        score: contextWeights[roman] ?? 0,
      };
    }
    if (!isDegreeEnabled(roman, minor)) return null;
    let p = prevRoman == null
      ? firstScore(roman, minor)
      : transScore(prevRoman, roman, minor);
    p *= patternBoost(path, roman, minor);
    return { chord, roman, score: p };
  }).filter(Boolean);

  out.sort((a, b) => b.score - a.score);
  return out;
}

/** Нормировка сырых score → проценты для UI (сумма ≈ 100%). */
export function percent(c, all) {
  const sum = all.reduce((s, x) => s + Math.max(0, x.score), 0) || 1;
  const pct = (100 * Math.max(0, c.score)) / sum;
  if (pct <= 0) return "0%";
  if (pct < 1) return "<1%";
  return `${Math.round(pct)}%`;
}

/** Доля 0..1 для тестов / отладки (без округления в строку). */
export function probabilityShare(c, all) {
  const sum = all.reduce((s, x) => s + Math.max(0, x.score), 0) || 1;
  return Math.max(0, c.score) / sum;
}

export function normalizeSubdiv(subdiv) {
  if (subdiv === 1 || subdiv === 4 || subdiv === 8) return subdiv;
  return 2;
}

export function stepCount(beats, subdiv) {
  return Math.max(2, Math.min(MAX_STEPS_PER_BAR, Math.max(2, beats) * normalizeSubdiv(subdiv)));
}

/** Default: down–up–down–up for every cell. */
export function alternatePattern(beats, subdiv) {
  const n = stepCount(beats, subdiv);
  let s = "";
  for (let i = 0; i < n; i++) s += i % 2 === 0 ? "D" : "U";
  return s;
}

export function allDownPattern(beats, subdiv) {
  return "D".repeat(stepCount(beats, subdiv));
}

export function clearPattern(beats, subdiv) {
  return "-".repeat(stepCount(beats, subdiv));
}

export function isAllRests(pattern) {
  return !pattern || !/[DUMmWwVvPpQqRrSsHh:~]/.test(pattern);
}

export function forMeter(pattern, beats, subdiv) {
  subdiv = normalizeSubdiv(subdiv);
  beats = Math.max(2, beats);
  const n = Math.max(2, Math.min(MAX_STEPS_PER_BAR, beats * subdiv));
  // «:» и знаки арпеджиато — полноправные шаги той же длины.
  // Выкинуть символ значит укоротить такт и погасить остальные стрелки.
  pattern = (pattern || "--------").replace(/[^DUMmWwVvPpQqRrSsHh:~-]/g, "");
  if (pattern.length === n) return pattern;
  let oldSub = 1;
  if (pattern.length % beats === 0) {
    const maybe = pattern.length / beats;
    if (maybe === 1 || maybe === 2 || maybe === 4 || maybe === 8) oldSub = maybe;
  }
  if (oldSub === subdiv) {
    return (pattern + "-".repeat(n)).slice(0, n);
  }
  let out = "";
  for (let b = 0; b < beats; b++) {
    const cells = Array(subdiv).fill("-");
    for (let s = 0; s < oldSub; s++) {
      const idx = b * oldSub + s;
      const c = idx < pattern.length ? pattern[idx] : "-";
      if (oldSub < subdiv) {
        const dest = Math.floor((s * subdiv) / oldSub);
        if (dest < subdiv) cells[dest] = c;
      } else {
        const group = oldSub / subdiv;
        if (group > 0 && s % group === 0) {
          const dest = s / group;
          if (dest < subdiv) cells[dest] = c;
        }
      }
    }
    out += cells.join("");
  }
  return (out + "-".repeat(n)).slice(0, n);
}

/**
 * Перенос чисел по тем же клеткам, что forMeter переносит стрелки.
 * Пустая клетка — null (шаблон). Длина всегда равна шагам такта.
 */
/** Same semantics as remapStepValues: null/"" = template; 0–100 (incl. 0) = set. */
export function cleanDynamicsValue(v) {
  if (v == null || v === "") return null;
  const num = Number(v);
  return Number.isFinite(num) ? Math.max(0, Math.min(100, Math.round(num))) : null;
}

export function remapStepValues(values, beats, subdiv) {
  subdiv = normalizeSubdiv(subdiv);
  beats = Math.max(2, beats);
  const n = Math.max(2, Math.min(MAX_STEPS_PER_BAR, beats * subdiv));
  const src = Array.isArray(values) ? values : [];
  const len = src.length;
  const clean = cleanDynamicsValue;
  if (len === n) return src.slice(0, n).map(clean);
  let oldSub = 1;
  if (len > 0 && len % beats === 0) {
    const maybe = len / beats;
    if (maybe === 1 || maybe === 2 || maybe === 4 || maybe === 8) oldSub = maybe;
  }
  if (oldSub === subdiv || len === 0) {
    const out = Array(n).fill(null);
    for (let i = 0; i < Math.min(n, len); i++) out[i] = clean(src[i]);
    return out;
  }
  const out = [];
  for (let b = 0; b < beats; b++) {
    const cells = Array(subdiv).fill(null);
    for (let s = 0; s < oldSub; s++) {
      const idx = b * oldSub + s;
      const c = idx < len ? clean(src[idx]) : null;
      if (oldSub < subdiv) {
        const dest = Math.floor((s * subdiv) / oldSub);
        if (dest < subdiv) cells[dest] = c;
      } else {
        const group = oldSub / subdiv;
        if (group > 0 && s % group === 0) {
          const dest = s / group;
          if (dest < subdiv) cells[dest] = c;
        }
      }
    }
    out.push(...cells);
  }
  while (out.length < n) out.push(null);
  return out.slice(0, n);
}

const PATTERN_CONTENT_RE = /[DUMmWwVvPpQqRrSsHh:~]/;

/**
 * True if coarsening fromSub → toSub would drop sounding pattern cells
 * (same keep rule as forMeter when oldSub > subdiv).
 */
export function wouldLosePatternOnCoarser(pattern, beats, fromSub, toSub) {
  fromSub = normalizeSubdiv(fromSub);
  toSub = normalizeSubdiv(toSub);
  beats = Math.max(2, beats);
  if (fromSub <= toSub) return false;
  const group = fromSub / toSub;
  if (!Number.isInteger(group) || group <= 1) return false;
  const src = String(pattern || "").replace(/[^DUMmWwVvPpQqRrSsHh:~-]/g, "");
  for (let b = 0; b < beats; b++) {
    for (let s = 0; s < fromSub; s++) {
      if (s % group === 0) continue;
      const idx = b * fromSub + s;
      const c = idx < src.length ? src[idx] : "-";
      if (PATTERN_CONTENT_RE.test(c)) return true;
    }
  }
  return false;
}

/**
 * True if coarsening would drop a set dynamics cell (clean != null, including 0).
 */
export function wouldLoseDynamicsOnCoarser(values, beats, fromSub, toSub) {
  fromSub = normalizeSubdiv(fromSub);
  toSub = normalizeSubdiv(toSub);
  beats = Math.max(2, beats);
  if (fromSub <= toSub) return false;
  const group = fromSub / toSub;
  if (!Number.isInteger(group) || group <= 1) return false;
  const src = Array.isArray(values) ? values : [];
  if (!src.length) return false;
  for (let b = 0; b < beats; b++) {
    for (let s = 0; s < fromSub; s++) {
      if (s % group === 0) continue;
      const idx = b * fromSub + s;
      if (cleanDynamicsValue(src[idx]) != null) return true;
    }
  }
  return false;
}

/** Patterns + dynamics rows: any loss on coarsening. */
export function wouldLoseMeterDataOnCoarser({ patterns = [], dynamicsRows = [], beats, fromSub, toSub }) {
  for (const p of patterns) {
    if (wouldLosePatternOnCoarser(p, beats, fromSub, toSub)) return true;
  }
  for (const row of dynamicsRows) {
    if (wouldLoseDynamicsOnCoarser(row, beats, fromSub, toSub)) return true;
  }
  return false;
}

export function cycleStep(step) {
  const i = CYCLE.indexOf(step);
  return CYCLE[(i + 1) % CYCLE.length];
}

export function isSounding(step) {
  const s = stripPair(step);
  return s === "D" || s === "U" || s === "M" || s === "m"
    || s === "~" || s === "W" || s === "w"
    || s === "V" || s === "v"
    || s === "H" || s === "h";
}

export function isPalmStep(step) {
  const s = stripPair(step);
  return s === "H" || s === "h";
}

/** Приглушение ладонью. Снимает чак, волну и пару. Повтор снимает ладонь. */
export function togglePalmStep(step) {
  const base = stripPair(step);
  if (base === "H") return "D";
  if (base === "h") return "U";
  if (base === "U" || base === "w" || base === "m" || base === "v") return "h";
  return "H";
}

/** Удар с глушением в том же направлении (пустое → вниз с глушением). Повтор — снять. */
export function toggleMuteStep(step) {
  const pair = isPairStep(step);
  const raw = stripPair(step);
  const base = raw === "H" ? "D" : raw === "h" ? "U" : raw;
  let next = "M";
  if (base === "M") next = "D";
  else if (base === "m") next = "U";
  else if (base === "V") next = "W";
  else if (base === "v") next = "w";
  else if (base === "W" || base === "~") next = "V";
  else if (base === "w") next = "v";
  else if (base === "U") next = "m";
  return withPair(next, pair);
}

/** Сменить направление удара; глушение, арпеджиато и пара сохраняются. */
export function flipStrokeDirection(step) {
  const pair = isPairStep(step);
  const base = stripPair(step);
  let next = base;
  if (base === "D") next = "U";
  else if (base === "U") next = "D";
  else if (base === "M") next = "m";
  else if (base === "m") next = "M";
  else if (base === "W" || base === "~") next = "w";
  else if (base === "w") next = "W";
  else if (base === "V") next = "v";
  else if (base === "v") next = "V";
  else if (base === "H") next = "h";
  else if (base === "h") next = "H";
  else return step;
  return withPair(next, pair);
}

export function isMutedStep(step) {
  const s = stripPair(step);
  return s === "M" || s === "m" || s === "V" || s === "v";
}

/** Арпеджиато — значок слева от стрелки, сама стрелка (и глушение) остаются. */
export function isArpeggioStep(step) {
  const s = stripPair(step);
  return s === "W" || s === "w" || s === "V" || s === "v" || s === "~";
}

export function meterLabel(beats) {
  const b = beats | 0;
  if (b === 6) return "6/8";
  if (b === 7) return "7/8";
  if (b === 9) return "9/8";
  if (b === 5) return "5/4";
  return `${b}/4`;
}

export function tempoLabel(bpm) {
  if (bpm < 40) return "largissimo";
  if (bpm < 60) return "largo";
  if (bpm < 76) return "adagio";
  if (bpm < 108) return "andante";
  if (bpm < 120) return "moderato";
  if (bpm < 168) return "allegro";
  if (bpm < 200) return "presto";
  return "prestissimo";
}
