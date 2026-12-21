import { describe, expect, it } from "vitest";
import { makeGroups, pickOne, randomInt, shuffle } from "./random";
import { displayName, parseNames } from "./names";
import { loadSaved } from "./classes";
import { buildImagePdf, pageSize } from "./pdf";
import { makeCrossword, makeMatching, makeWordSearch, parseEntries, puzzleWord, scramble } from "./worksheets";
import { clock, csvRow, passageWords, readingLevel, readingResult } from "./reading";
import { base64ToBytes, bytesToBase64 } from "./files";
import { esc } from "./render";
import { WORKSHEET_KINDS } from "./worksheet-html";

/** A predictable stand-in for randomness. */
function seeded(seed = 7) {
  let s = seed;
  return (max: number) => {
    s = (s * 1103515245 + 12345) % 2147483648;
    return Math.floor((s / 2147483648) * max);
  };
}

describe("random", () => {
  it("stays in range", () => {
    for (let i = 0; i < 200; i++) {
      const n = randomInt(7);
      expect(n).toBeGreaterThanOrEqual(0);
      expect(n).toBeLessThan(7);
    }
    expect(randomInt(0)).toBe(0);
  });

  it("shuffles without losing anyone", () => {
    const names = ["a", "b", "c", "d", "e"];
    expect(shuffle(names, seeded()).sort()).toEqual(names);
    expect(pickOne([], seeded())).toBeUndefined();
  });

  it("makes even groups by count or by size", () => {
    const names = Array.from({ length: 23 }, (_, i) => `n${i}`);
    const byCount = makeGroups(names, "count", 5, seeded());
    expect(byCount).toHaveLength(5);
    expect(byCount.map((g) => g.length).sort()).toEqual([4, 4, 5, 5, 5]);
    const bySize = makeGroups(names, "size", 4, seeded());
    expect(bySize).toHaveLength(5);
    expect(bySize.flat().sort()).toEqual(names.slice().sort());
    expect(makeGroups(["x"], "count", 4, seeded())).toEqual([["x"]]);
    expect(makeGroups([], "count", 4)).toEqual([]);
  });
});

describe("names", () => {
  it("reads lists, numbering, commas and repeats", () => {
    expect(parseNames("1. Juan\n2) Maria\n\n- Pedro\njuan\n")).toEqual(["Juan", "Maria", "Pedro"]);
    expect(parseNames("Ana, Ben; Carla")).toEqual(["Ana", "Ben", "Carla"]);
    expect(parseNames("DELA CRUZ, Juan\nSANTOS, Ana")).toEqual(["DELA CRUZ, Juan", "SANTOS, Ana"]);
    expect(parseNames("Ana\t95\nBen\t90")).toEqual(["Ana", "Ben"]);
  });

  it("turns surname-first names around", () => {
    expect(displayName("DELA CRUZ, Juan P.")).toBe("Juan P. Dela Cruz");
    expect(displayName("Santos, Ana")).toBe("Ana Santos");
    expect(displayName("Ana Santos")).toBe("Ana Santos");
  });
});

describe("class lists", () => {
  it("starts with a sample and survives damaged data", () => {
    expect(loadSaved(null).lists[0].students.length).toBeGreaterThan(5);
    expect(loadSaved("{bad").lists).toHaveLength(1);
    const saved = loadSaved(JSON.stringify({ version: 1, lists: [{ id: "a", name: "G5", students: ["X", 3] }], activeId: "zzz" }));
    expect(saved.lists[0].students).toEqual(["X"]);
    expect(saved.activeId).toBe("a");
  });
});

describe("pdf", () => {
  it("writes a well-formed PDF with one page per image", () => {
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
    const bytes = buildImagePdf(
      [
        { jpeg, widthPx: 10, heightPx: 20 },
        { jpeg, widthPx: 10, heightPx: 20 },
      ],
      pageSize("a4", "portrait"),
    );
    const text = new TextDecoder("latin1").decode(bytes);
    expect(text.startsWith("%PDF-1.4")).toBe(true);
    expect(text.trimEnd().endsWith("%%EOF")).toBe(true);
    expect(text).toContain("/Count 2");
    expect(text).toContain("/MediaBox [0 0 595.44 841.68]");
    const startxref = Number(/startxref\n(\d+)/.exec(text)![1]);
    expect(text.slice(startxref, startxref + 4)).toBe("xref");
    // Every object offset in the table points at "N 0 obj".
    const offsets = [...text.slice(startxref).matchAll(/^(\d{10}) 00000 n $/gm)].map((m) => Number(m[1]));
    offsets.forEach((off, i) => expect(text.slice(off, off + 12)).toMatch(new RegExp(`^${i + 1} 0 obj`)));
    expect(() => buildImagePdf([], pageSize("a4", "portrait"))).toThrow();
  });

  it("swaps the sides for landscape", () => {
    expect(pageSize("legal", "landscape")).toEqual({ widthIn: 13, heightIn: 8.5 });
  });
});

describe("worksheets", () => {
  it("cleans puzzle words and reads clue lines", () => {
    expect(puzzleWord("Niño 2!")).toBe("NIÑO");
    expect(parseEntries("Rizal - national hero\nLapu-Lapu: chief of Mactan\nmango\nRizal - again")).toEqual([
      { word: "Rizal", clue: "national hero" },
      { word: "Lapu-Lapu", clue: "chief of Mactan" },
      { word: "mango", clue: "" },
    ]);
  });

  it("hides every word it reports as placed", () => {
    const ws = makeWordSearch(["mango", "papaya", "banana", "guava", "atis"], { diagonal: true, backwards: true, rand: seeded(3) });
    expect(ws.skipped).toEqual([]);
    for (const p of ws.placed) {
      const read = [...p.word].map((_, i) => ws.grid[p.row + p.dr * i][p.col + p.dc * i]).join("");
      expect(read).toBe(p.word);
    }
    expect(ws.grid.every((row) => row.length === ws.size && row.every((c) => /^[A-ZÑ]$/.test(c)))).toBe(true);
  });

  it("builds a connected crossword whose answers match the grid", () => {
    const cw = makeCrossword(parseEntries("PHILIPPINES - our country\nMANILA - capital\nLUZON - big island\nRIZAL - hero\nISLAND - land in water"), seeded(5));
    expect(cw.across.length + cw.down.length + cw.skipped.length).toBe(5);
    expect(cw.across.length + cw.down.length).toBeGreaterThanOrEqual(4);
    for (const clue of [...cw.across, ...cw.down]) {
      const read = [...clue.word].map((_, i) => cw.cells[clue.row + (clue.across ? 0 : i)][clue.col + (clue.across ? i : 0)]).join("");
      expect(read).toBe(clue.word);
      expect(cw.numbers[clue.row][clue.col]).toBe(clue.number);
    }
  });

  it("fits every word of the built-in crossword sample", () => {
    const sample = WORKSHEET_KINDS.find((k) => k.id === "crossword")!.sample;
    for (const seed of [1, 2, 3, 4, 5]) expect(makeCrossword(parseEntries(sample), seeded(seed)).skipped).toEqual([]);
  });

  it("scrambles and makes matching keys", () => {
    const s = scramble("bahay", seeded());
    expect(s).not.toBe("BAHAY");
    expect([...s].sort().join("")).toBe("AABHY");
    const m = makeMatching(parseEntries("aso - dog\npusa - cat\nibon - bird"), seeded());
    m.key.forEach((letter, i) => {
      const choice = m.choices.find((c) => c.letter === letter)!;
      expect(parseEntries("aso - dog\npusa - cat\nibon - bird")[i].word).toBe(choice.text);
    });
  });
});

describe("reading check", () => {
  it("counts words and works out levels", () => {
    expect(passageWords("Si Ana ay  may aso. — ")).toEqual(["Si", "Ana", "ay", "may", "aso."]);
    const r = readingResult(100, 4, 60);
    expect(r).toMatchObject({ wpm: 100, wcpm: 96, accuracy: 96, level: "Instructional" });
    expect(readingLevel(97)).toBe("Independent");
    expect(readingLevel(89.9)).toBe("Frustration");
    expect(readingResult(10, 50, 0).errors).toBe(10);
    expect(clock(125)).toBe("2:05");
    expect(csvRow(['Dela Cruz, "Jun"', 5])).toBe('"Dela Cruz, ""Jun""",5');
  });
});

describe("files and html", () => {
  it("round-trips base64 and escapes text", () => {
    const bytes = new Uint8Array(70000).map((_, i) => i % 256);
    expect(base64ToBytes(bytesToBase64(bytes))).toEqual(bytes);
    expect(esc(`<b>"Tom & Jerry's"</b>`)).toBe("&lt;b&gt;&quot;Tom &amp; Jerry&#39;s&quot;&lt;/b&gt;");
  });
});
