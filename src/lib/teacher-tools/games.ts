/** Team games for the projector: Quiz Board, Category Board and Team Race. */

import type { Question } from "./questions";
import { categoriesOf } from "./questions";
import { randomInt, shuffle, type Rand } from "./random";

export type Team = { name: string; color: string };

export const TEAM_COLORS = ["#1d4ed8", "#d97706", "#0f766e", "#be185d", "#7c3aed", "#b91c1c"];

export function defaultTeams(count: number): Team[] {
  return Array.from({ length: Math.max(1, Math.min(TEAM_COLORS.length, count)) }, (_, i) => ({
    name: `Team ${i + 1}`,
    color: TEAM_COLORS[i],
  }));
}

/** Adds or removes teams, keeping the names already typed. */
export function resizeTeams(teams: readonly Team[], count: number): Team[] {
  const fresh = defaultTeams(count);
  return fresh.map((t, i) => teams[i] ?? t);
}

// ---------- Quiz Board ----------

export type Surprise = "bonus" | "lose" | "steal" | "give" | "swap" | "double";

export const SURPRISES: Record<Surprise, { title: string; emoji: string; needsTarget: boolean; text: (n: number) => string }> = {
  bonus: { title: "Bonus!", emoji: "🎁", needsTarget: false, text: (n) => `Your team gets ${n} free points.` },
  lose: { title: "Oops!", emoji: "💥", needsTarget: false, text: (n) => `Your team loses ${n} points.` },
  steal: { title: "Steal!", emoji: "🦊", needsTarget: true, text: (n) => `Take ${n} points from another team.` },
  give: { title: "Be kind!", emoji: "🤝", needsTarget: true, text: (n) => `Give ${n} of your points to another team.` },
  swap: { title: "Swap!", emoji: "🔄", needsTarget: true, text: () => "Swap your score with another team." },
  double: { title: "Double!", emoji: "✨", needsTarget: false, text: () => "Your team's score is doubled." },
};

export type Tile =
  | { kind: "question"; question: Question; points: number }
  | { kind: "surprise"; surprise: Surprise; amount: number };

const POINT_STEPS = [5, 10, 15, 20, 25];

/**
 * The board: `count` tiles in random order. With surprises on, about one tile
 * in five is a surprise instead of a question.
 */
export function makeTiles(questions: readonly Question[], count: number, surprises: boolean, rand: Rand = randomInt): Tile[] {
  const total = Math.max(0, Math.min(count, surprises ? Math.ceil(questions.length * 1.25) : questions.length));
  const surpriseCount = surprises ? Math.round(total / 5) : 0;
  const questionCount = Math.min(questions.length, total - surpriseCount);
  const picked = shuffle(questions, rand).slice(0, questionCount);
  const kinds = Object.keys(SURPRISES) as Surprise[];
  const tiles: Tile[] = picked.map((question) => ({ kind: "question", question, points: POINT_STEPS[rand(POINT_STEPS.length)] }));
  for (let i = 0; i < surpriseCount; i++) {
    tiles.push({ kind: "surprise", surprise: kinds[rand(kinds.length)], amount: POINT_STEPS[1 + rand(POINT_STEPS.length - 1)] });
  }
  return shuffle(tiles, rand);
}

/** New scores after a surprise for team `me` (and `target` when it needs one). */
export function applySurprise(scores: readonly number[], me: number, s: Surprise, amount: number, target = -1): number[] {
  const out = scores.slice();
  const hasTarget = target >= 0 && target < out.length && target !== me;
  switch (s) {
    case "bonus":
      out[me] += amount;
      break;
    case "lose":
      out[me] -= amount;
      break;
    case "double":
      out[me] = out[me] > 0 ? out[me] * 2 : out[me];
      break;
    case "steal":
      if (hasTarget) {
        out[target] -= amount;
        out[me] += amount;
      }
      break;
    case "give":
      if (hasTarget) {
        out[me] -= amount;
        out[target] += amount;
      }
      break;
    case "swap":
      if (hasTarget) [out[me], out[target]] = [out[target], out[me]];
      break;
  }
  return out;
}

/** Indexes of the teams with the top score (more than one on a tie). */
export function leaders(scores: readonly number[]): number[] {
  if (!scores.length) return [];
  const best = Math.max(...scores);
  return scores.flatMap((s, i) => (s === best ? [i] : []));
}

// ---------- Category Board ----------

export type BoardColumn = { name: string; questions: Question[] };

/**
 * Columns for the Category Board: the set's categories (up to `maxColumns`,
 * up to `perColumn` questions each). A set without categories is split into
 * columns named "Set 1", "Set 2"…
 */
export function categoryColumns(questions: readonly Question[], maxColumns = 6, perColumn = 5): BoardColumn[] {
  const cats = categoriesOf(questions);
  if (cats.length) {
    return cats.slice(0, maxColumns).map((name) => ({
      name,
      questions: questions.filter((q) => q.category === name).slice(0, perColumn),
    }));
  }
  const columns = Math.max(1, Math.min(maxColumns, Math.ceil(questions.length / perColumn)));
  const per = Math.min(perColumn, Math.ceil(questions.length / columns));
  return Array.from({ length: columns }, (_, i) => ({
    name: `Set ${i + 1}`,
    questions: questions.slice(i * per, i * per + per),
  })).filter((c) => c.questions.length);
}

export function rowValue(row: number, step = 100): number {
  return (row + 1) * step;
}

// ---------- Team Race / Tug of War ----------

/** Where the rope is: -limit (team 1 wins) to +limit (team 2 wins). */
export function tug(position: number, winner: 0 | 1, limit: number): number {
  return Math.max(-limit, Math.min(limit, position + (winner === 0 ? -1 : 1)));
}

export function raceWinner(steps: readonly number[], finish: number): number {
  return steps.findIndex((s) => s >= finish);
}
