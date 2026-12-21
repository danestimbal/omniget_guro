import { randomInt, shuffle, type Rand } from "./random";

/** Upper-case letters only (keeps Ñ), for puzzles. */
export function puzzleWord(raw: string): string {
  return raw
    .normalize("NFC")
    .toLocaleUpperCase("fil")
    .replace(/[^A-ZÑ]/g, "");
}

/** "WORD - clue" or "WORD: clue" lines → entries. A line without a clue keeps an empty clue. */
export function parseEntries(text: string): { word: string; clue: string }[] {
  const seen = new Set<string>();
  const out: { word: string; clue: string }[] = [];
  for (const line of text.replace(/\r/g, "").split("\n")) {
    // "WORD - clue", "WORD – clue", "WORD: clue" or "WORD = clue"; "Lapu-Lapu" stays one word.
    const m = /^(.*?)\s*(?::|=|\s[-–]\s)\s*(.*)$/.exec(line) ?? [line, line, ""];
    const word = m[1].trim();
    const key = puzzleWord(word);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push({ word, clue: (m[2] ?? "").trim() });
  }
  return out;
}

// ---------------------------------------------------------------- word search

export type Placement = { word: string; row: number; col: number; dr: number; dc: number };
export type WordSearch = { size: number; grid: string[][]; placed: Placement[]; skipped: string[] };

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";

export function makeWordSearch(
  rawWords: string[],
  opts: { size?: number; diagonal?: boolean; backwards?: boolean; rand?: Rand } = {},
): WordSearch {
  const rand = opts.rand ?? randomInt;
  const words = [...new Set(rawWords.map(puzzleWord).filter((w) => w.length >= 2))].sort((a, b) => b.length - a.length);
  const letters = words.reduce((n, w) => n + w.length, 0);
  const longest = words[0]?.length ?? 0;
  const size = Math.min(22, Math.max(opts.size ?? 0, longest, Math.ceil(Math.sqrt(letters * 2.2)), 8));
  const dirs: [number, number][] = [
    [0, 1],
    [1, 0],
  ];
  if (opts.diagonal) dirs.push([1, 1], [-1, 1]);
  if (opts.backwards) for (const [dr, dc] of dirs.slice()) dirs.push([-dr, -dc]);

  const grid: string[][] = Array.from({ length: size }, () => Array(size).fill(""));
  const placed: Placement[] = [];
  const skipped: string[] = [];
  const fits = (word: string, row: number, col: number, dr: number, dc: number) => {
    const endR = row + dr * (word.length - 1);
    const endC = col + dc * (word.length - 1);
    if (endR < 0 || endR >= size || endC < 0 || endC >= size) return false;
    for (let i = 0; i < word.length; i++) {
      const cell = grid[row + dr * i][col + dc * i];
      if (cell && cell !== word[i]) return false;
    }
    return true;
  };
  for (const word of words) {
    // Every spot where the word fits, then one picked at random.
    const spots: Placement[] = [];
    for (const [dr, dc] of dirs)
      for (let row = 0; row < size; row++)
        for (let col = 0; col < size; col++) if (fits(word, row, col, dr, dc)) spots.push({ word, row, col, dr, dc });
    if (!spots.length) {
      skipped.push(word);
      continue;
    }
    const spot = spots[rand(spots.length)];
    for (let i = 0; i < word.length; i++) grid[spot.row + spot.dr * i][spot.col + spot.dc * i] = word[i];
    placed.push(spot);
  }
  for (const row of grid) for (let c = 0; c < size; c++) if (!row[c]) row[c] = ALPHABET[rand(ALPHABET.length)];
  return { size, grid, placed, skipped };
}

// ---------------------------------------------------------------- crossword

export type CrosswordClue = { number: number; word: string; clue: string; row: number; col: number; across: boolean };
export type Crossword = {
  rows: number;
  cols: number;
  /** null for a blocked square. */
  cells: (string | null)[][];
  numbers: (number | null)[][];
  across: CrosswordClue[];
  down: CrosswordClue[];
  skipped: string[];
};

type Placed = { word: string; clue: string; row: number; col: number; across: boolean };

/**
 * Builds a crossword. Several word orders are tried (longest word first each
 * time) and the layout that fits the most words, then the smallest, is kept.
 */
export function makeCrossword(entries: { word: string; clue: string }[], rand: Rand = randomInt, tries = 40): Crossword {
  const items = entries
    .map((e) => ({ word: puzzleWord(e.word), clue: e.clue }))
    .filter((e) => e.word.length >= 2)
    .sort((a, b) => b.word.length - a.word.length);
  let best = buildCrossword(items);
  for (let t = 1; t < tries && best.skipped.length; t++) {
    const order = [items[0], ...shuffle(items.slice(1), rand)].filter(Boolean);
    const next = buildCrossword(order);
    if (next.skipped.length < best.skipped.length || (next.skipped.length === best.skipped.length && next.rows * next.cols < best.rows * best.cols)) best = next;
  }
  return best;
}

function buildCrossword(items: { word: string; clue: string }[]): Crossword {
  const cells = new Map<string, { ch: string; across: boolean; down: boolean }>();
  const key = (r: number, c: number) => `${r},${c}`;
  const placed: Placed[] = [];
  const skipped: string[] = [];

  const canPlace = (word: string, row: number, col: number, across: boolean): number => {
    const dr = across ? 0 : 1;
    const dc = across ? 1 : 0;
    const before = cells.get(key(row - dr, col - dc));
    const after = cells.get(key(row + dr * word.length, col + dc * word.length));
    if (before || after) return -1;
    let crossings = 0;
    for (let i = 0; i < word.length; i++) {
      const r = row + dr * i;
      const c = col + dc * i;
      const cell = cells.get(key(r, c));
      if (cell) {
        if (cell.ch !== word[i] || (across ? cell.across : cell.down)) return -1;
        crossings++;
      } else {
        const sideA = cells.get(key(r + dc, c + dr));
        const sideB = cells.get(key(r - dc, c - dr));
        if (sideA || sideB) return -1;
      }
    }
    return crossings;
  };

  const put = (item: { word: string; clue: string }, row: number, col: number, across: boolean) => {
    for (let i = 0; i < item.word.length; i++) {
      const r = row + (across ? 0 : i);
      const c = col + (across ? i : 0);
      const cell = cells.get(key(r, c)) ?? { ch: item.word[i], across: false, down: false };
      if (across) cell.across = true;
      else cell.down = true;
      cells.set(key(r, c), cell);
    }
    placed.push({ ...item, row, col, across });
  };

  const pending = items.slice();
  if (pending.length) put(pending.shift()!, 0, 0, true);
  // Keep trying words that did not fit yet, while each pass places something.
  let progress = true;
  while (pending.length && progress) {
    progress = false;
    for (let idx = 0; idx < pending.length; idx++) {
      const item = pending[idx];
      let best: { row: number; col: number; across: boolean; score: number } | null = null;
      for (const p of placed) {
        for (let i = 0; i < p.word.length; i++) {
          for (let j = 0; j < item.word.length; j++) {
            if (p.word[i] !== item.word[j]) continue;
            const across = !p.across;
            const crossR = p.row + (p.across ? 0 : i);
            const crossC = p.col + (p.across ? i : 0);
            const row = across ? crossR : crossR - j;
            const col = across ? crossC - j : crossC;
            const score = canPlace(item.word, row, col, across);
            if (score > 0 && (!best || score > best.score)) best = { row, col, across, score };
          }
        }
      }
      if (best) {
        put(item, best.row, best.col, best.across);
        pending.splice(idx, 1);
        idx--;
        progress = true;
      }
    }
  }
  skipped.push(...pending.map((p) => p.word));

  let minR = Infinity, minC = Infinity, maxR = -Infinity, maxC = -Infinity;
  for (const k of cells.keys()) {
    const [r, c] = k.split(",").map(Number);
    minR = Math.min(minR, r); maxR = Math.max(maxR, r);
    minC = Math.min(minC, c); maxC = Math.max(maxC, c);
  }
  if (!cells.size) return { rows: 0, cols: 0, cells: [], numbers: [], across: [], down: [], skipped };
  const rows = maxR - minR + 1;
  const cols = maxC - minC + 1;
  const grid: (string | null)[][] = Array.from({ length: rows }, () => Array(cols).fill(null));
  const numbers: (number | null)[][] = Array.from({ length: rows }, () => Array(cols).fill(null));
  for (const [k, v] of cells) {
    const [r, c] = k.split(",").map(Number);
    grid[r - minR][c - minC] = v.ch;
  }
  const starts = placed
    .map((p) => ({ ...p, row: p.row - minR, col: p.col - minC }))
    .sort((a, b) => a.row - b.row || a.col - b.col);
  let n = 0;
  const across: CrosswordClue[] = [];
  const down: CrosswordClue[] = [];
  for (const p of starts) {
    let num = numbers[p.row][p.col];
    if (num == null) {
      num = ++n;
      numbers[p.row][p.col] = num;
    }
    (p.across ? across : down).push({ number: num, word: p.word, clue: p.clue, row: p.row, col: p.col, across: p.across });
  }
  across.sort((a, b) => a.number - b.number);
  down.sort((a, b) => a.number - b.number);
  return { rows, cols, cells: grid, numbers, across, down, skipped };
}

// ---------------------------------------------------------------- others

/** Mixes the letters of a word so it never comes out the same as the word. */
export function scramble(word: string, rand: Rand = randomInt): string {
  const letters = [...word.toLocaleUpperCase("fil").replace(/\s+/g, "")];
  if (new Set(letters).size < 2) return letters.join("");
  for (let i = 0; i < 20; i++) {
    const mixed = shuffle(letters, rand).join("");
    if (mixed !== letters.join("")) return mixed;
  }
  return letters.slice().reverse().join("");
}

/** Matching type: the answers shuffled and lettered, plus the key. */
export function makeMatching(entries: { word: string; clue: string }[], rand: Rand = randomInt) {
  const items = entries.filter((e) => e.clue);
  const order = shuffle(items.map((_, i) => i), rand);
  const choices = order.map((i, pos) => ({ letter: String.fromCharCode(65 + pos), text: items[i].word }));
  const key = items.map((_, i) => String.fromCharCode(65 + order.indexOf(i)));
  return { prompts: items.map((e) => e.clue), choices, key };
}
