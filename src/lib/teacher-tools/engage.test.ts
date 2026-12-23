import { describe, expect, it } from "vitest";
import {
  afterCard,
  drillPages,
  flipCoins,
  loadPrompts,
  mathFacts,
  parseCards,
  percents,
  pickNumber,
  pollCsv,
  promptReady,
  rollDice,
  SIGHT_WORDS,
  wordCloud,
  wordKey,
} from "./engage";

/** A fake random source that returns the given values in turn. */
const seq = (...vals: number[]) => {
  let i = 0;
  return (max: number) => vals[i++ % vals.length] % max;
};

describe("Live Poll", () => {
  it("checks a prompt can be opened", () => {
    expect(promptReady({ kind: "words", text: "One word", choices: [] })).toBe(true);
    expect(promptReady({ kind: "words", text: "  ", choices: [] })).toBe(false);
    expect(promptReady({ kind: "poll", text: "Pick", choices: ["A", " "] })).toBe(false);
    expect(promptReady({ kind: "poll", text: "Pick", choices: ["A", "B"] })).toBe(true);
    expect(promptReady({ kind: "poll", text: "Pick", choices: ["1", "2", "3", "4", "5", "6", "7"] })).toBe(false);
  });

  it("loads only valid saved prompts", () => {
    let n = 0;
    const id = () => `id${++n}`;
    expect(loadPrompts(null, id)).toEqual([]);
    expect(loadPrompts("not json", id)).toEqual([]);
    const got = loadPrompts(JSON.stringify([{ kind: "poll", text: "Q", choices: ["a", 2, "b"], seconds: 9999 }, { kind: "bad", text: "x" }, { kind: "words", text: "W", id: "keep" }]), id);
    expect(got).toEqual([
      { id: "id1", kind: "poll", text: "Q", choices: ["a", "b"], seconds: 600 },
      { id: "keep", kind: "words", text: "W", choices: [], seconds: 0 },
    ]);
  });

  it("works out percentages", () => {
    expect(percents([1, 1, 2])).toEqual([25, 25, 50]);
    expect(percents([0, 0])).toEqual([0, 0]);
  });

  it("groups the same word however it is typed", () => {
    expect(wordKey("  Fun! ")).toBe("fun");
    expect(wordKey("FUN")).toBe("fun");
    expect(wordKey("math  class.")).toBe("math class");
    expect(wordKey("!!!")).toBe("");
  });

  it("builds a word cloud with the most common word biggest and in the middle", () => {
    const cloud = wordCloud(["fun", "Fun!", "hard", "FUN", "hard", "boring", "...", "secret"], new Set(["secret"]));
    expect(cloud.map((w) => w.key)).toEqual(["hard", "fun", "boring"]);
    const fun = cloud.find((w) => w.key === "fun")!;
    expect(fun.count).toBe(3);
    expect(fun.text).toBe("fun");
    expect(fun.size).toBe(84);
    expect(cloud.find((w) => w.key === "boring")!.size).toBe(18);
    expect(wordCloud([], new Set())).toEqual([]);
    expect(wordCloud(["a", "b"], new Set())[0].size).toBe(84);
  });

  it("saves results as CSV", () => {
    expect(pollCsv([{ prompt: 'Say "hi", please', answer: "Yes", count: 3 }])).toBe('Prompt,Answer,Count\r\n"Say ""hi"", please",Yes,3\r\n');
  });
});

describe("Dice & Coin", () => {
  it("rolls dice within their sides", () => {
    expect(rollDice(3, 6, seq(0, 5, 2))).toEqual([1, 6, 3]);
    expect(rollDice(99, 20, seq(19))).toHaveLength(10);
    expect(rollDice(2, 20, seq(19))).toEqual([20, 20]);
  });

  it("flips coins", () => {
    expect(flipCoins(3, seq(0, 1, 1))).toEqual(["heads", "tails", "tails"]);
  });

  it("picks numbers, without repeats when asked", () => {
    expect(pickNumber(1, 10, [], false, seq(4))).toBe(5);
    expect(pickNumber(10, 1, [], false, seq(0))).toBe(1);
    expect(pickNumber(1, 3, [1, 2], true, seq(0))).toBe(3);
    expect(pickNumber(1, 2, [1, 2], true, seq(0))).toBeNull();
  });
});

describe("Flash Card Drill", () => {
  it("makes math facts with no negative or uneven answers", () => {
    expect(mathFacts("+", 0, 2)).toHaveLength(9);
    expect(mathFacts("×", 1, 3).find((c) => c.front === "3 × 2")?.back).toBe("6");
    const minus = mathFacts("−", 0, 5);
    expect(minus.every((c) => Number(c.back) >= 0)).toBe(true);
    const div = mathFacts("÷", 0, 4);
    expect(div.some((c) => / ÷ 0$/.test(c.front))).toBe(false);
    expect(div.every((c) => {
      const [a, b] = c.front.split(" ÷ ").map(Number);
      return a / b === Number(c.back);
    })).toBe(true);
  });

  it("reads cards from text", () => {
    expect(parseCards("cat | pusa\n\n dog\taso \nthe\n")).toEqual([
      { front: "cat", back: "pusa" },
      { front: "dog", back: "aso" },
      { front: "the", back: "" },
    ]);
  });

  it("has the full Dolch lists", () => {
    expect(SIGHT_WORDS.map((s) => s.words.length)).toEqual([40, 52]);
  });

  it("brings a missed card back three cards later", () => {
    expect(afterCard(["a", "b", "c", "d", "e"], false)).toEqual(["b", "c", "d", "a", "e"]);
    expect(afterCard(["a", "b"], false)).toEqual(["b", "a"]);
    expect(afterCard(["a", "b"], true)).toEqual(["b"]);
    expect(afterCard([], true)).toEqual([]);
  });

  it("prints drill sheets with an answer key", () => {
    const pages = drillPages(mathFacts("+", 0, 6), "Addition <drill>", 30);
    expect(pages).toHaveLength(3);
    expect(pages[0]).toContain("Addition &lt;drill&gt;");
    expect(pages[2]).toContain("Answer key");
    expect(drillPages([{ front: "the", back: "" }], "Words")).toHaveLength(1);
  });
});
