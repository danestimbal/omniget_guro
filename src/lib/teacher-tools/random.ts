/** A fair random whole number from 0 to max - 1, using the system's secure randomness. */
export function randomInt(max: number): number {
  if (!Number.isFinite(max) || max < 1) return 0;
  const limit = Math.floor(0x100000000 / max) * max;
  const buf = new Uint32Array(1);
  for (;;) {
    crypto.getRandomValues(buf);
    if (buf[0] < limit) return buf[0] % max;
  }
}

export type Rand = (max: number) => number;

/** A shuffled copy (Fisher–Yates). */
export function shuffle<T>(items: readonly T[], rand: Rand = randomInt): T[] {
  const out = items.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = rand(i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

export function pickOne<T>(items: readonly T[], rand: Rand = randomInt): T | undefined {
  return items.length ? items[rand(items.length)] : undefined;
}

export type GroupMode = "count" | "size";

/**
 * Splits names into groups as evenly as possible: either a number of groups,
 * or groups of about a given size (leftovers join the other groups).
 */
export function makeGroups<T>(items: readonly T[], mode: GroupMode, value: number, rand: Rand = randomInt): T[][] {
  const n = items.length;
  if (n === 0) return [];
  const v = Math.max(1, Math.floor(value) || 1);
  const count = mode === "count" ? Math.min(v, n) : Math.max(1, Math.floor(n / v));
  const groups: T[][] = Array.from({ length: count }, () => []);
  shuffle(items, rand).forEach((item, i) => groups[i % count].push(item));
  return groups;
}
