/** The words of a passage, as the learner reads them. */
export function passageWords(text: string): string[] {
  return text.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w));
}

export type ReadingLevel = "Independent" | "Instructional" | "Frustration";

/** Word-reading levels as used in the Phil-IRI. */
export function readingLevel(accuracy: number): ReadingLevel {
  if (accuracy >= 97) return "Independent";
  if (accuracy >= 90) return "Instructional";
  return "Frustration";
}

export type ReadingResult = {
  wordsRead: number;
  errors: number;
  seconds: number;
  /** Words per minute, errors included. */
  wpm: number;
  /** Words correct per minute. */
  wcpm: number;
  /** Percent of words read correctly, one decimal. */
  accuracy: number;
  level: ReadingLevel;
};

export function readingResult(wordsRead: number, errors: number, seconds: number): ReadingResult {
  const words = Math.max(0, Math.floor(wordsRead));
  const errs = Math.min(words, Math.max(0, Math.floor(errors)));
  const minutes = Math.max(seconds, 1) / 60;
  const accuracy = words ? Math.round(((words - errs) / words) * 1000) / 10 : 0;
  return {
    wordsRead: words,
    errors: errs,
    seconds: Math.round(seconds),
    wpm: Math.round(words / minutes),
    wcpm: Math.round((words - errs) / minutes),
    accuracy,
    level: readingLevel(accuracy),
  };
}

export function clock(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** One CSV line, quoting where needed. */
export function csvRow(values: (string | number)[]): string {
  return values
    .map((v) => {
      const s = String(v);
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    })
    .join(",");
}

// ---------------------------------------------------------------------------
// Miscues (Phil-IRI oral reading). Self-corrections are noted but not counted.

export type Miscue =
  | "mispronunciation"
  | "omission"
  | "substitution"
  | "insertion"
  | "repetition"
  | "transposition"
  | "reversal"
  | "self_correction";

export const MISCUES: { id: Miscue; label: string; short: string; counts: boolean; hint: string }[] = [
  { id: "mispronunciation", label: "Mispronunciation", short: "Mis", counts: true, hint: "Says the word wrongly" },
  { id: "omission", label: "Omission", short: "Om", counts: true, hint: "Skips the word" },
  { id: "substitution", label: "Substitution", short: "Sub", counts: true, hint: "Says a different word" },
  { id: "insertion", label: "Insertion", short: "Ins", counts: true, hint: "Adds a word that isn't there" },
  { id: "repetition", label: "Repetition", short: "Rep", counts: true, hint: "Says the word again" },
  { id: "transposition", label: "Transposition", short: "Tr", counts: true, hint: "Swaps the order of words" },
  { id: "reversal", label: "Reversal", short: "Rev", counts: true, hint: "Reverses letters (was → saw)" },
  { id: "self_correction", label: "Self-correction", short: "SC", counts: false, hint: "Fixes the word alone; not an error" },
];

export const miscueInfo = (id: Miscue) => MISCUES.find((m) => m.id === id) ?? MISCUES[0];

/** A word the learner added, placed after passage word `after` (-1 = before the first word). */
export type Insertion = { after: number; text: string };

export type Marks = Record<number, Miscue>;

export function emptyMiscueCounts(): Record<Miscue, number> {
  return Object.fromEntries(MISCUES.map((m) => [m.id, 0])) as Record<Miscue, number>;
}

/** Miscues per type within the words read (insertions included). */
export function miscueCounts(marks: Marks, insertions: Insertion[], wordsRead: number): Record<Miscue, number> {
  const out = emptyMiscueCounts();
  for (const [i, type] of Object.entries(marks)) if (Number(i) < wordsRead) out[type] += 1;
  for (const ins of insertions) if (ins.after < wordsRead) out.insertion += 1;
  return out;
}

/** Miscues that count as errors (everything but self-corrections). */
export function errorTotal(counts: Record<Miscue, number>): number {
  return MISCUES.filter((m) => m.counts).reduce((sum, m) => sum + (counts[m.id] ?? 0), 0);
}

// ---------------------------------------------------------------------------
// Matching what the speech recognizer heard to the passage.

/** Lowercase, no punctuation or hyphens: "Araw-araw." → "arawaraw". */
export function normalizeWord(word: string): string {
  return word
    .toLowerCase()
    .normalize("NFC")
    .replace(/[^\p{L}\p{N}]+/gu, "");
}

export function heardWords(text: string): string[] {
  return text.split(/\s+/).map(normalizeWord).filter(Boolean);
}

function editDistance(a: string, b: string): number {
  const prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0];
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const up = prev[j];
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = up;
    }
  }
  return prev[b.length];
}

/** 1 = the same word, 0 = nothing alike. */
export function similarity(a: string, b: string): number {
  if (!a && !b) return 1;
  return 1 - editDistance(a, b) / Math.max(a.length, b.length);
}

// Filipino words with two accepted spellings; the recognizer may write either.
const SAME_WORDS: string[][] = [
  ["din", "rin"],
  ["daw", "raw"],
  ["dito", "rito"],
  ["doon", "roon"],
  ["diyan", "riyan"],
  ["kanya", "kaniya"],
  ["kanyang", "kaniyang"],
  ["nya", "niya"],
  ["siya", "sya"],
];
const CANON = new Map(SAME_WORDS.flatMap((group) => group.map((w) => [w, group[0]] as const)));
const canon = (w: string) => CANON.get(w) ?? w;

function sameWord(a: string, b: string): boolean {
  return canon(a) === canon(b);
}

/** Close enough that the recognizer may just have spelled it differently: the teacher checks. */
function nearWord(a: string, b: string): boolean {
  return Math.min(a.length, b.length) >= 4 && similarity(a, b) >= 0.8;
}

export type Suggestion = {
  /** unsure: close to the right word; listen before accepting. */
  marks: Record<number, { type: Miscue; heard?: string; unsure?: boolean }>;
  insertions: Insertion[];
  /** Index of the last word read when the learner stopped early, else null. */
  lastWord: number | null;
  /** False when nothing in the recording matched the passage. */
  matched: boolean;
};

type Op = { kind: "match" | "sub" | "del" | "ins" | "merge"; p: number; h: number };

/**
 * Lines the heard words up with the passage words (fewest changes) and turns the
 * differences into suggested miscues. The teacher confirms every one.
 */
export function suggestMiscues(passage: string[], heardText: string): Suggestion {
  const P = passage.map(normalizeWord);
  const H = heardWords(heardText);
  const n = P.length;
  const m = H.length;
  const INF = 1e9;
  const cost = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(INF));
  const back: (Op["kind"] | null)[][] = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(null));
  cost[0][0] = 0;
  for (let i = 0; i <= n; i++) {
    for (let j = 0; j <= m; j++) {
      const c = cost[i][j];
      if (c >= INF) continue;
      const relax = (ni: number, nj: number, add: number, kind: Op["kind"]) => {
        if (c + add < cost[ni][nj]) {
          cost[ni][nj] = c + add;
          back[ni][nj] = kind;
        }
      };
      if (i < n && j < m) {
        const same = sameWord(P[i], H[j]);
        // A near miss costs a little, so it lines up before a real substitution does.
        relax(i + 1, j + 1, same ? 0 : nearWord(P[i], H[j]) ? 0.5 : 1, same ? "match" : "sub");
      }
      if (i < n && j + 1 < m && P[i] === H[j] + H[j + 1]) relax(i + 1, j + 2, 0, "merge");
      if (i < n) relax(i + 1, j, 1, "del");
      if (j < m) relax(i, j + 1, 1, "ins");
    }
  }
  const ops: Op[] = [];
  let i = n;
  let j = m;
  while (i > 0 || j > 0) {
    const kind = back[i][j];
    if (!kind) break;
    if (kind === "match" || kind === "sub") ops.push({ kind, p: --i, h: --j });
    else if (kind === "merge") {
      i -= 1;
      j -= 2;
      ops.push({ kind, p: i, h: j });
    } else if (kind === "del") ops.push({ kind, p: --i, h: j });
    else ops.push({ kind, p: i, h: --j });
  }
  ops.reverse();

  const out: Suggestion = { marks: {}, insertions: [], lastWord: null, matched: false };
  const readOps = ops.filter((o) => o.kind !== "ins" && o.kind !== "del");
  out.matched = ops.some((o) => o.kind === "match" || o.kind === "merge");
  if (!out.matched) return out;
  // Passage words after the last one heard: the learner stopped there.
  const lastRead = Math.max(...readOps.map((o) => o.p));
  if (lastRead < n - 1) out.lastWord = lastRead;

  for (const o of ops) {
    if (o.p > lastRead && o.kind !== "ins") continue;
    if (o.kind === "del") out.marks[o.p] = { type: "omission" };
    else if (o.kind === "sub") {
      const near = nearWord(P[o.p], H[o.h]);
      out.marks[o.p] = {
        type: near || similarity(P[o.p], H[o.h]) >= 0.5 ? "mispronunciation" : "substitution",
        heard: H[o.h],
        ...(near ? { unsure: true } : {}),
      };
    } else if (o.kind === "ins") {
      const before = o.p - 1;
      const word = H[o.h];
      // Saying the previous (or the coming) word again is a repetition, not an insertion.
      if (before >= 0 && word === P[before]) {
        if (!out.marks[before]) out.marks[before] = { type: "repetition", heard: word };
      } else if (o.p < n && word === P[o.p]) {
        if (!out.marks[o.p]) out.marks[o.p] = { type: "repetition", heard: word };
      } else if (o.p <= lastRead + 1) {
        out.insertions.push({ after: before, text: word });
      }
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Progress over time.

export type ReadingRecord = ReadingResult & {
  id: string;
  learner: string;
  className: string;
  passage: string;
  date: string;
  miscues: Record<Miscue, number>;
  /** Passage words the learner missed (counted miscues only), as written. */
  missed: string[];
  hasAudio: boolean;
};

/** Older saved results (before miscues) get the new fields. */
export function upgradeRecord(r: Partial<ReadingRecord> & ReadingResult, index: number): ReadingRecord {
  return {
    ...r,
    id: r.id ?? `old-${index}-${r.date ?? ""}`,
    learner: r.learner ?? "(no name)",
    className: r.className ?? "",
    passage: r.passage ?? "",
    date: r.date ?? "",
    miscues: { ...emptyMiscueCounts(), ...(r.miscues ?? {}) },
    missed: r.missed ?? [],
    hasAudio: r.hasAudio ?? false,
  };
}

/** One learner's readings, oldest first. */
export function learnerHistory(records: ReadingRecord[], learner: string, className?: string): ReadingRecord[] {
  return records
    .filter((r) => r.learner === learner && (className === undefined || r.className === className))
    .sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
}

export type LearnerSummary = {
  learner: string;
  readings: number;
  latest: ReadingRecord;
  /** Change in words correct per minute since the reading before, or null. */
  wcpmChange: number | null;
};

/** The latest reading of every learner in a class, with the change since the one before. */
export function classSummary(records: ReadingRecord[], className: string): LearnerSummary[] {
  const names = [...new Set(records.filter((r) => r.className === className).map((r) => r.learner))];
  return names
    .map((learner) => {
      const h = learnerHistory(records, learner, className);
      const latest = h[h.length - 1];
      const before = h[h.length - 2];
      return { learner, readings: h.length, latest, wcpmChange: before ? latest.wcpm - before.wcpm : null };
    })
    .sort((a, b) => a.learner.localeCompare(b.learner));
}

/** The words a learner misses most, most-missed first. */
export function hardWords(history: ReadingRecord[], limit = 15): { word: string; count: number }[] {
  const counts = new Map<string, { word: string; count: number }>();
  for (const r of history) {
    for (const w of r.missed) {
      const key = normalizeWord(w);
      if (!key) continue;
      const clean = w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
      const hit = counts.get(key) ?? { word: clean, count: 0 };
      hit.count += 1;
      counts.set(key, hit);
    }
  }
  return [...counts.values()].sort((a, b) => b.count - a.count || a.word.localeCompare(b.word)).slice(0, limit);
}

/** Guess a passage's language for the speech recognizer. */
export function guessLanguage(text: string): "fil" | "en" {
  const words = heardWords(text);
  const fil = new Set(["ang", "ng", "mga", "sa", "si", "ni", "na", "at", "ay", "ito", "niya", "kanyang", "may", "siya", "nila", "ko", "mo"]);
  const en = new Set(["the", "a", "and", "is", "was", "to", "of", "in", "she", "he", "it", "her", "his", "they", "on", "with"]);
  let f = 0;
  let e = 0;
  for (const w of words) {
    if (fil.has(w)) f++;
    if (en.has(w)) e++;
  }
  return f > e ? "fil" : "en";
}
