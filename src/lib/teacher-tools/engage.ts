/** Logic for Live Poll, Flash Card Drill and Dice & Coin (no Svelte, so it can be tested). */

import { randomInt, type Rand } from "./random";

/* ------------------------------------------------------------------ */
/* Live Poll                                                           */
/* ------------------------------------------------------------------ */

export type PollKind = "poll" | "words";

export type PollPrompt = {
  id: string;
  kind: PollKind;
  text: string;
  /** Poll choices (2 to 6). Empty for a word cloud. */
  choices: string[];
  /** 0 means no time limit. */
  seconds: number;
};

export const POLL_KEY = "gurohub.teacher.livepoll.v1";
export const POLL_MAX_CHOICES = 6;

/** Ready-made prompts the teacher can add with one click. */
export const POLL_TEMPLATES: Omit<PollPrompt, "id">[] = [
  { kind: "poll", text: "How are you feeling today?", choices: ["😀 Great", "🙂 Good", "😐 Okay", "🙁 Not so good"], seconds: 0 },
  { kind: "words", text: "In one word, what did you learn today?", choices: [], seconds: 0 },
  { kind: "poll", text: "How well do you understand today's lesson?", choices: ["I can teach it to others", "I understand it", "I need more practice", "I'm still confused"], seconds: 0 },
  { kind: "words", text: "What word comes to mind when you hear …?", choices: [], seconds: 0 },
  { kind: "poll", text: "Do you agree?", choices: ["Agree", "Not sure", "Disagree"], seconds: 0 },
  { kind: "poll", text: "Rate today's activity", choices: ["⭐", "⭐⭐", "⭐⭐⭐", "⭐⭐⭐⭐", "⭐⭐⭐⭐⭐"], seconds: 0 },
];

/** A prompt can be opened: it has text, and a poll has 2 to 6 non-empty choices. */
export function promptReady(p: Pick<PollPrompt, "kind" | "text" | "choices">): boolean {
  if (!p.text.trim()) return false;
  if (p.kind === "words") return true;
  const n = p.choices.filter((c) => c.trim()).length;
  return n >= 2 && n <= POLL_MAX_CHOICES;
}

/** Reads saved prompts, dropping anything that is not a valid prompt. */
export function loadPrompts(raw: string | null, makeId: () => string): PollPrompt[] {
  if (!raw) return [];
  try {
    const data = JSON.parse(raw);
    if (!Array.isArray(data)) return [];
    return data
      .filter((p) => p && typeof p.text === "string" && (p.kind === "poll" || p.kind === "words"))
      .map((p) => ({
        id: typeof p.id === "string" && p.id ? p.id : makeId(),
        kind: p.kind as PollKind,
        text: p.text,
        choices: Array.isArray(p.choices) ? p.choices.filter((c: unknown) => typeof c === "string").slice(0, POLL_MAX_CHOICES) : [],
        seconds: Number.isFinite(p.seconds) && p.seconds > 0 ? Math.min(600, Math.round(p.seconds)) : 0,
      }));
  } catch {
    return [];
  }
}

/** Whole-number percentages of the total (0 when nobody answered). */
export function percents(counts: readonly number[]): number[] {
  const total = counts.reduce((a, b) => a + b, 0);
  return counts.map((c) => (total ? Math.round((c / total) * 100) : 0));
}

/** The key two answers share when they are the same word: case, spaces and outer punctuation ignored. */
export function wordKey(text: string): string {
  return text
    .toLocaleLowerCase()
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^[\p{P}\p{S}\s]+|[\p{P}\p{S}\s]+$/gu, "");
}

export type CloudWord = { key: string; text: string; count: number; size: number; color: string };

export const CLOUD_COLORS = ["#1d4ed8", "#d97706", "#0f766e", "#be185d", "#7c3aed", "#15803d", "#b45309", "#0369a1"];

/**
 * Words for a word cloud: answers counted by {@link wordKey}, hidden keys left
 * out, sized from `minSize` to `maxSize` by how often they were given, and set
 * in cloud order (the most common in the middle).
 */
export function wordCloud(
  texts: readonly string[],
  hidden: ReadonlySet<string>,
  opts: { max?: number; minSize?: number; maxSize?: number } = {},
): CloudWord[] {
  const { max = 60, minSize = 18, maxSize = 84 } = opts;
  const groups = new Map<string, { text: string; count: number; first: number }>();
  texts.forEach((raw, i) => {
    const key = wordKey(raw);
    if (!key || hidden.has(key)) return;
    const g = groups.get(key);
    if (g) g.count++;
    else groups.set(key, { text: raw.trim(), count: 1, first: i });
  });
  const sorted = [...groups.entries()]
    .sort((a, b) => b[1].count - a[1].count || a[1].first - b[1].first)
    .slice(0, max);
  if (!sorted.length) return [];
  const top = sorted[0][1].count;
  const low = sorted[sorted.length - 1][1].count;
  const words = sorted.map(([key, g], i): CloudWord => {
    const t = top === low ? 1 : (g.count - low) / (top - low);
    return { key, text: g.text, count: g.count, size: Math.round(minSize + Math.sqrt(t) * (maxSize - minSize)), color: CLOUD_COLORS[i % CLOUD_COLORS.length] };
  });
  // Largest in the middle: place each next word on alternating sides.
  const out: CloudWord[] = [];
  words.forEach((w, i) => (i % 2 ? out.unshift(w) : out.push(w)));
  return out;
}

/** Results as CSV lines: prompt, answer, count. */
export function pollCsv(rows: { prompt: string; answer: string; count: number }[]): string {
  const cell = (v: string | number) => {
    const s = String(v);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return ["Prompt,Answer,Count", ...rows.map((r) => [r.prompt, r.answer, r.count].map(cell).join(","))].join("\r\n") + "\r\n";
}

/* ------------------------------------------------------------------ */
/* Dice & Coin                                                         */
/* ------------------------------------------------------------------ */

export const DICE_SIDES = [4, 6, 8, 10, 12, 20] as const;

/** `count` dice with `sides` sides each (values from 1). */
export function rollDice(count: number, sides: number, rand: Rand = randomInt): number[] {
  const n = Math.max(1, Math.min(10, Math.round(count)));
  const s = Math.max(2, Math.round(sides));
  return Array.from({ length: n }, () => rand(s) + 1);
}

export type CoinSide = "heads" | "tails";

export function flipCoins(count: number, rand: Rand = randomInt): CoinSide[] {
  const n = Math.max(1, Math.min(20, Math.round(count)));
  return Array.from({ length: n }, () => (rand(2) === 0 ? "heads" : "tails"));
}

/**
 * A number from `min` to `max`. With `noRepeat`, numbers in `used` are skipped;
 * null when every number has been used.
 */
export function pickNumber(min: number, max: number, used: readonly number[] = [], noRepeat = false, rand: Rand = randomInt): number | null {
  const lo = Math.round(Math.min(min, max));
  const hi = Math.round(Math.max(min, max));
  if (!noRepeat) return lo + rand(hi - lo + 1);
  const taken = new Set(used);
  const free: number[] = [];
  for (let v = lo; v <= hi && free.length <= 100_000; v++) if (!taken.has(v)) free.push(v);
  return free.length ? free[rand(free.length)] : null;
}

/** Where the pips sit on a six-sided die face, on a 3 × 3 grid (0 to 8). */
export const PIPS: Record<number, number[]> = {
  1: [4],
  2: [0, 8],
  3: [0, 4, 8],
  4: [0, 2, 6, 8],
  5: [0, 2, 4, 6, 8],
  6: [0, 2, 3, 5, 6, 8],
};

/* ------------------------------------------------------------------ */
/* Flash Card Drill                                                    */
/* ------------------------------------------------------------------ */

export type FlashCard = { front: string; back: string };

export type MathOp = "+" | "−" | "×" | "÷";
export const MATH_OPS: MathOp[] = ["+", "−", "×", "÷"];

/**
 * Every math fact with numbers from `from` to `to`: sums, differences that are
 * not negative, products, and divisions that come out even (no dividing by 0).
 */
export function mathFacts(op: MathOp, from: number, to: number): FlashCard[] {
  const lo = Math.max(0, Math.round(Math.min(from, to)));
  const hi = Math.min(100, Math.round(Math.max(from, to)));
  const cards: FlashCard[] = [];
  for (let a = lo; a <= hi; a++) {
    for (let b = lo; b <= hi; b++) {
      if (op === "+") cards.push({ front: `${a} + ${b}`, back: String(a + b) });
      else if (op === "−") cards.push({ front: `${a + b} − ${b}`, back: String(a) });
      else if (op === "×") cards.push({ front: `${a} × ${b}`, back: String(a * b) });
      else if (b > 0) cards.push({ front: `${a * b} ÷ ${b}`, back: String(a) });
    }
  }
  return cards;
}

/**
 * Cards from text, one per line: "front | back" (or a tab between them).
 * A line without a separator becomes a card with no back, like a sight word.
 */
export function parseCards(text: string): FlashCard[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const m = line.split(/\s*\|\s*|\t+/);
      const front = (m[0] ?? "").trim();
      const back = m.slice(1).join(" | ").trim();
      return { front, back };
    })
    .filter((c) => c.front);
}

export const SIGHT_WORDS: { id: string; label: string; words: string[] }[] = [
  {
    id: "dolch-preprimer",
    label: "Dolch sight words: Pre-primer (40)",
    words: "a and away big blue can come down find for funny go help here I in is it jump little look make me my not one play red run said see the three to two up we where yellow you".split(" "),
  },
  {
    id: "dolch-primer",
    label: "Dolch sight words: Primer (52)",
    words: "all am are at ate be black brown but came did do eat four get good have he into like must new no now on our out please pretty ran ride saw say she so soon that there they this too under want was well went what white who will with yes".split(" "),
  },
];

/**
 * The drill queue after a card: known cards leave the queue; a missed card
 * comes back three cards later (or at the end of a short queue).
 */
export function afterCard<T>(queue: readonly T[], knew: boolean): T[] {
  const [card, ...rest] = queue;
  if (card === undefined) return [];
  if (knew) return rest;
  const at = Math.min(3, rest.length);
  return [...rest.slice(0, at), card, ...rest.slice(at)];
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Printable drill sheets: numbered items with a blank, and an answer key page. */
export function drillPages(cards: readonly FlashCard[], title: string, perPage = 30): string[] {
  const pages: string[] = [];
  const total = Math.max(1, Math.ceil(cards.length / perPage));
  for (let p = 0; p < total; p++) {
    const items = cards
      .slice(p * perPage, (p + 1) * perPage)
      .map((c, i) => `<li><span class="n">${p * perPage + i + 1}.</span> ${esc(c.front)} ${c.back ? "= <span class=\"blank\"></span>" : ""}</li>`)
      .join("");
    pages.push(`<div class="drill-page"><div class="drill-head"><div class="drill-title">${esc(title)}</div><div class="drill-name">Name: <span class="line"></span> Score: <span class="short"></span></div></div><ol class="drill-list">${items}</ol></div>`);
  }
  if (cards.some((c) => c.back)) {
    const key = cards.map((c, i) => `<li><span class="n">${i + 1}.</span> ${esc(c.front)} = <b>${esc(c.back)}</b></li>`).join("");
    pages.push(`<div class="drill-page"><div class="drill-head"><div class="drill-title">${esc(title)} — Answer key</div></div><ol class="drill-list key">${key}</ol></div>`);
  }
  return pages;
}

export const DRILL_CSS = `
* { box-sizing: border-box; }
.drill-page { width: 100%; height: 100%; padding: 48px 56px; font-family: "Segoe UI", Arial, sans-serif; color: #0f172a; display: flex; flex-direction: column; gap: 18px; }
.drill-head { display: flex; flex-direction: column; gap: 10px; border-bottom: 3px solid #1d4ed8; padding-bottom: 10px; }
.drill-title { font-size: 28px; font-weight: 800; color: #1d4ed8; }
.drill-name { font-size: 18px; }
.line { display: inline-block; width: 320px; border-bottom: 1.5px solid #0f172a; margin-right: 18px; }
.short { display: inline-block; width: 90px; border-bottom: 1.5px solid #0f172a; }
.drill-list { list-style: none; margin: 0; padding: 0; columns: 2; column-gap: 48px; font-size: 24px; flex: 1; }
.drill-list li { break-inside: avoid; padding: 9px 0; }
.drill-list.key { columns: 3; font-size: 16px; }
.drill-list.key li { padding: 3px 0; }
.n { display: inline-block; min-width: 2.2em; color: #64748b; font-size: .8em; }
.blank { display: inline-block; width: 90px; border-bottom: 1.5px solid #0f172a; }
`;
