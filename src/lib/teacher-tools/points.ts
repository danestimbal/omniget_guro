/** Class Points: points for learners, kept per class list on this computer. */

export type PointsEntry = { t: number; classId: string; name: string; delta: number; reason: string };
export type PointsBook = { version: 1; scores: Record<string, Record<string, number>>; log: PointsEntry[] };

export const POINTS_KEY = "gurohub.teacher.points.v1";
export const MAX_LOG = 3000;

export const REASONS = [
  { label: "Participation", emoji: "🙋" },
  { label: "Great work", emoji: "⭐" },
  { label: "Helping others", emoji: "🤝" },
  { label: "Teamwork", emoji: "👥" },
  { label: "On task", emoji: "🎯" },
  { label: "Kindness", emoji: "💛" },
];

export function emptyBook(): PointsBook {
  return { version: 1, scores: {}, log: [] };
}

export function loadPoints(raw: string | null): PointsBook {
  try {
    const data = raw ? JSON.parse(raw) : null;
    if (data && typeof data.scores === "object" && data.scores && Array.isArray(data.log)) {
      return { version: 1, scores: data.scores, log: data.log.slice(-MAX_LOG) };
    }
  } catch {
    // Start over.
  }
  return emptyBook();
}

export function scoreOf(book: PointsBook, classId: string, name: string): number {
  return book.scores[classId]?.[name] ?? 0;
}

/** Gives `delta` points to each of `names` (a new book; the old one is unchanged). */
export function addPoints(book: PointsBook, classId: string, names: readonly string[], delta: number, reason: string, now: number): PointsBook {
  const scores = { ...book.scores, [classId]: { ...(book.scores[classId] ?? {}) } };
  const log = book.log.slice();
  for (const name of names) {
    scores[classId][name] = (scores[classId][name] ?? 0) + delta;
    log.push({ t: now, classId, name, delta, reason });
  }
  return { version: 1, scores, log: log.slice(-MAX_LOG) };
}

/** Clears one class's points (its history stays for the CSV). */
export function resetClass(book: PointsBook, classId: string, now: number): PointsBook {
  const scores = { ...book.scores, [classId]: {} };
  const log = [...book.log, { t: now, classId, name: "", delta: 0, reason: "Points reset" }].slice(-MAX_LOG);
  return { version: 1, scores, log };
}

/** Learners from the most points to the least (ties keep the list order). */
export function leaderboard(book: PointsBook, classId: string, names: readonly string[]): { name: string; points: number }[] {
  return names
    .map((name, i) => ({ name, points: scoreOf(book, classId, name), i }))
    .sort((a, b) => b.points - a.points || a.i - b.i)
    .map(({ name, points }) => ({ name, points }));
}

function csvCell(v: string | number): string {
  const s = String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Totals, then the history, for Excel. */
export function pointsCsv(book: PointsBook, classId: string, className: string, names: readonly string[], fmt: (t: number) => string): string {
  const rows: (string | number)[][] = [[`Class Points - ${className}`], [], ["Learner", "Points"]];
  for (const r of leaderboard(book, classId, names)) rows.push([r.name, r.points]);
  rows.push([], ["Date and time", "Learner", "Points", "Reason"]);
  for (const e of book.log.filter((e) => e.classId === classId)) rows.push([fmt(e.t), e.name, e.delta, e.reason]);
  return "\uFEFF" + rows.map((r) => r.map(csvCell).join(",")).join("\r\n");
}
