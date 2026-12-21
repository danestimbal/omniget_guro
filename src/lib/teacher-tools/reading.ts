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
