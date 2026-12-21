/**
 * Bingo Maker. Every card comes from a set number and its card number, so the
 * caller screen can rebuild any card to check a learner's "Bingo!".
 */

import { esc } from "./render";
import { shuffle, type Rand } from "./random";

export type BingoMode = "numbers" | "words";
export type BingoOptions = { mode: BingoMode; size: 3 | 4 | 5; free: boolean; words: string[]; maxNumber: number };

export const FREE = "FREE";
const LETTERS = ["B", "I", "N", "G", "O"];

/** A small, repeatable random generator (mulberry32). */
export function seededRand(seed: number): Rand {
  let a = seed >>> 0;
  return (max: number) => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    const r = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    return Math.floor(r * Math.max(1, max));
  };
}

export function hasFree(o: Pick<BingoOptions, "size" | "free">): boolean {
  return o.free && o.size % 2 === 1;
}

/** Classic B-I-N-G-O columns: 5 × 5 cards with numbers 1 to 75. */
export function classicColumns(o: BingoOptions): boolean {
  return o.mode === "numbers" && o.size === 5 && o.maxNumber === 75;
}

/** Everything the caller can call. */
export function callItems(o: BingoOptions): string[] {
  if (o.mode === "words") return [...new Set(o.words.map((w) => w.trim()).filter(Boolean))];
  return Array.from({ length: Math.max(1, o.maxNumber) }, (_, i) => String(i + 1));
}

/** How a called item is shown: "B 7" for classic numbers. */
export function callLabel(item: string, o: BingoOptions): string {
  if (!classicColumns(o)) return item;
  const n = Number(item);
  return `${LETTERS[Math.min(4, Math.floor((n - 1) / 15))]} ${n}`;
}

export function cellsNeeded(o: Pick<BingoOptions, "size" | "free">): number {
  return o.size * o.size - (hasFree(o) ? 1 : 0);
}

/** Card `index` of set `setNo`: size × size cells, row by row. */
export function bingoCard(setNo: number, index: number, o: BingoOptions): string[] {
  const rand = seededRand(setNo * 10007 + index * 7919 + o.size);
  const n = o.size;
  const centre = hasFree(o) ? Math.floor((n * n) / 2) : -1;
  const cells: string[] = new Array(n * n).fill("");
  if (classicColumns(o)) {
    for (let c = 0; c < 5; c++) {
      const pool = Array.from({ length: 15 }, (_, i) => String(c * 15 + i + 1));
      const picked = shuffle(pool, rand).slice(0, 5);
      picked.sort((a, b) => Number(a) - Number(b));
      for (let r = 0; r < 5; r++) cells[r * 5 + c] = picked[r];
    }
  } else {
    const picked = shuffle(callItems(o), rand).slice(0, cellsNeeded(o));
    let k = 0;
    for (let i = 0; i < n * n; i++) if (i !== centre) cells[i] = picked[k++] ?? "";
  }
  if (centre >= 0) cells[centre] = FREE;
  return cells;
}

/** The lines (rows, columns, diagonals) that are complete. */
export function completeLines(card: readonly string[], size: number, called: ReadonlySet<string>): number[][] {
  const marked = (i: number) => card[i] === FREE || called.has(card[i]);
  const lines: number[][] = [];
  for (let r = 0; r < size; r++) lines.push(Array.from({ length: size }, (_, c) => r * size + c));
  for (let c = 0; c < size; c++) lines.push(Array.from({ length: size }, (_, r) => r * size + c));
  lines.push(Array.from({ length: size }, (_, i) => i * size + i));
  lines.push(Array.from({ length: size }, (_, i) => i * size + (size - 1 - i)));
  return lines.filter((line) => line.every(marked));
}

export function cardHtml(card: readonly string[], o: BingoOptions, label: string, title: string): string {
  const n = o.size;
  const head = classicColumns(o) ? `<div class="bingo-head">${LETTERS.map((l) => `<div>${l}</div>`).join("")}</div>` : "";
  const cells = card
    .map((c) => (c === FREE ? `<div class="cell free">★<small>FREE</small></div>` : `<div class="cell"><span>${esc(c)}</span></div>`))
    .join("");
  return `<div class="bingo-card" style="--n:${n}">
    <div class="bingo-title">${esc(title || "BINGO")}</div>
    ${head}
    <div class="bingo-grid">${cells}</div>
    <div class="bingo-label">${esc(label)}</div>
  </div>`;
}

/** Two cards on each page. */
export function bingoPages(cards: { card: string[]; label: string }[], o: BingoOptions, title: string): string[] {
  const pages: string[] = [];
  for (let i = 0; i < cards.length; i += 2) {
    const pair = cards.slice(i, i + 2).map((c) => cardHtml(c.card, o, c.label, title));
    pages.push(`<div class="bingo-page">${pair.join('<div class="cut"></div>')}</div>`);
  }
  return pages;
}

export const BINGO_CSS = `
* { box-sizing: border-box; }
.bingo-page { width: 100%; height: 100%; padding: 36px 56px; display: flex; flex-direction: column; justify-content: space-between; font-family: "Segoe UI", Arial, sans-serif; color: #0f172a; }
.cut { border-top: 2px dashed #94a3b8; }
.bingo-card { height: calc(50% - 30px); display: flex; flex-direction: column; align-items: center; gap: 6px; }
.bingo-title { font-size: 30px; font-weight: 800; letter-spacing: .06em; color: #1d4ed8; }
.bingo-head, .bingo-grid { display: grid; grid-template-columns: repeat(var(--n), 1fr); width: 400px; }
.bingo-grid { width: 400px; flex: 1; grid-auto-rows: 1fr; border: 3px solid #0f172a; }
.bingo-head div { text-align: center; font-size: 30px; font-weight: 800; color: #fff; background: #1d4ed8; padding: 2px 0; }
.bingo-head div:nth-child(even) { background: #d97706; }
.cell { border: 1.5px solid #0f172a; display: flex; align-items: center; justify-content: center; text-align: center; padding: 4px; font-size: calc(100px / var(--n)); font-weight: 700; line-height: 1.1; overflow: hidden; word-break: break-word; }
.cell span { display: block; }
.free { background: #fde68a; flex-direction: column; font-size: 30px; }
.free small { font-size: 12px; letter-spacing: .1em; }
.bingo-label { font-size: 13px; color: #475569; }
`;
