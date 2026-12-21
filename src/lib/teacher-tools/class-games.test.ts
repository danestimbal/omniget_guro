import { describe, expect, it } from "vitest";
import { answerText, categoriesOf, loadQuestionSets, mixChoices, parseQuestions, questionsToText, SAMPLE_SET_TEXT } from "./questions";
import { applySurprise, categoryColumns, defaultTeams, leaders, makeTiles, raceWinner, resizeTeams, rowValue, tug } from "./games";
import { bingoCard, bingoPages, callItems, callLabel, cellsNeeded, completeLines, FREE, seededRand, type BingoOptions } from "./bingo";
import { addPoints, emptyBook, leaderboard, loadPoints, pointsCsv, resetClass, scoreOf } from "./points";
import { ranked } from "./live-quiz";

describe("question bank", () => {
  it("reads choices, the marked answer, categories and numbering", () => {
    const { questions, problems } = parseQuestions(
      "# Science\n1. What planet is red? | Venus | *Mars | Earth\n2) 7 × 8? | 56\n\n# Math\nhalf of 10\tfive\nno answer here\nempty | a | | c",
    );
    expect(questions).toHaveLength(4);
    expect(questions[0]).toEqual({ q: "What planet is red?", choices: ["Venus", "Mars", "Earth"], answer: 1, category: "Science" });
    expect(questions[1]).toMatchObject({ q: "7 × 8?", choices: ["56"], answer: 0, category: "Science" });
    expect(questions[2]).toMatchObject({ q: "half of 10", choices: ["five"], category: "Math" });
    expect(questions[3]).toMatchObject({ q: "empty", choices: ["a", "c"] });
    expect(problems).toHaveLength(1);
    expect(answerText(questions[0])).toBe("Mars");
  });

  it("keeps the first answer right when none is marked, and writes text back", () => {
    const [q] = parseQuestions("Capital? | Manila | Cebu").questions;
    expect(q.answer).toBe(0);
    const again = parseQuestions(questionsToText(parseQuestions(SAMPLE_SET_TEXT).questions)).questions;
    expect(again).toEqual(parseQuestions(SAMPLE_SET_TEXT).questions);
  });

  it("the sample set has 5 categories of 5 questions, each with one right answer", () => {
    const { questions, problems } = parseQuestions(SAMPLE_SET_TEXT);
    expect(problems).toEqual([]);
    expect(questions).toHaveLength(25);
    expect(categoriesOf(questions)).toHaveLength(5);
    for (const q of questions) expect(q.choices.filter((c) => c === answerText(q))).toHaveLength(1);
  });

  it("mixing the answers keeps track of the right one", () => {
    const q = parseQuestions("Q | a | b | *c | d").questions[0];
    for (let s = 1; s < 20; s++) {
      const m = mixChoices(q, seededRand(s));
      expect(m.choices.slice().sort()).toEqual(["a", "b", "c", "d"]);
      expect(m.choices[m.answer]).toBe("c");
    }
  });

  it("loads saved sets and falls back to the sample", () => {
    let n = 0;
    const id = () => `id${++n}`;
    expect(loadQuestionSets(null, id).sets[0].title).toMatch(/Sample/);
    expect(loadQuestionSets("{broken", id).sets).toHaveLength(1);
    const ok = loadQuestionSets(JSON.stringify({ sets: [{ id: "a", title: "T", text: "x | y" }], activeId: "zz" }), id);
    expect(ok.activeId).toBe("a");
  });
});

describe("team games", () => {
  const qs = parseQuestions(SAMPLE_SET_TEXT).questions;

  it("makes a board of tiles with about one surprise in five", () => {
    const tiles = makeTiles(qs, 20, true, seededRand(3));
    expect(tiles).toHaveLength(20);
    expect(tiles.filter((t) => t.kind === "surprise")).toHaveLength(4);
    expect(makeTiles(qs, 20, false, seededRand(3)).every((t) => t.kind === "question")).toBe(true);
    expect(makeTiles(qs.slice(0, 3), 20, false, seededRand(1))).toHaveLength(3);
  });

  it("applies surprises", () => {
    expect(applySurprise([10, 20], 0, "bonus", 5)).toEqual([15, 20]);
    expect(applySurprise([10, 20], 0, "lose", 15)).toEqual([-5, 20]);
    expect(applySurprise([10, 20], 0, "steal", 10, 1)).toEqual([20, 10]);
    expect(applySurprise([10, 20], 0, "give", 5, 1)).toEqual([5, 25]);
    expect(applySurprise([10, 20], 0, "swap", 0, 1)).toEqual([20, 10]);
    expect(applySurprise([10, 20], 0, "double", 0)).toEqual([20, 20]);
    expect(applySurprise([-4, 20], 0, "double", 0)).toEqual([-4, 20]);
    expect(applySurprise([10, 20], 0, "steal", 10, 0)).toEqual([10, 20]);
    expect(leaders([5, 9, 9])).toEqual([1, 2]);
  });

  it("builds category columns, or splits a set without categories", () => {
    const cols = categoryColumns(qs);
    expect(cols.map((c) => c.name)).toEqual(["Science", "Math", "English", "Araling Panlipunan", "Filipino"]);
    expect(cols.every((c) => c.questions.length === 5)).toBe(true);
    const plain = categoryColumns(qs.map((q) => ({ ...q, category: "" })).slice(0, 12));
    expect(plain.map((c) => c.questions.length).reduce((a, b) => a + b, 0)).toBe(12);
    expect(rowValue(2)).toBe(300);
  });

  it("moves the race and the rope", () => {
    expect(raceWinner([3, 10, 4], 10)).toBe(1);
    expect(raceWinner([3, 4], 10)).toBe(-1);
    expect(tug(0, 0, 3)).toBe(-1);
    expect(tug(3, 1, 3)).toBe(3);
    expect(resizeTeams(defaultTeams(2).map((t) => ({ ...t, name: "X" })), 3).map((t) => t.name)).toEqual(["X", "X", "Team 3"]);
  });
});

describe("bingo", () => {
  const classic: BingoOptions = { mode: "numbers", size: 5, free: true, words: [], maxNumber: 75 };

  it("makes classic cards with B-I-N-G-O columns and the same card again from its number", () => {
    const card = bingoCard(4821, 6, classic);
    expect(card).toEqual(bingoCard(4821, 6, classic));
    expect(card).not.toEqual(bingoCard(4821, 7, classic));
    expect(card[12]).toBe(FREE);
    for (let i = 0; i < 25; i++) {
      if (i === 12) continue;
      const col = i % 5;
      const n = Number(card[i]);
      expect(n).toBeGreaterThan(col * 15);
      expect(n).toBeLessThanOrEqual(col * 15 + 15);
    }
    expect(new Set(card).size).toBe(25);
    expect(callLabel("62", classic)).toBe("O 62");
  });

  it("makes word cards without repeats", () => {
    const words = "a b c d e f g h i j".split(" ");
    const o: BingoOptions = { mode: "words", size: 3, free: false, words, maxNumber: 0 };
    expect(cellsNeeded(o)).toBe(9);
    const card = bingoCard(1, 0, o);
    expect(new Set(card).size).toBe(9);
    expect(card.every((c) => words.includes(c))).toBe(true);
    expect(callItems({ ...o, words: ["x", "x ", "y", ""] })).toEqual(["x", "y"]);
  });

  it("finds complete lines", () => {
    const card = bingoCard(9, 0, classic);
    const row = new Set([card[10], card[11], card[13], card[14]]);
    expect(completeLines(card, 5, row)).toHaveLength(1);
    expect(completeLines(card, 5, new Set())).toHaveLength(0);
    expect(bingoPages([{ card, label: "Card 1" }, { card, label: "Card 2" }, { card, label: "Card 3" }], classic, "BINGO")).toHaveLength(2);
  });
});

describe("class points", () => {
  it("adds points, ranks learners and keeps a history", () => {
    let book = emptyBook();
    book = addPoints(book, "c1", ["Ana", "Ben"], 1, "Participation", 1000);
    book = addPoints(book, "c1", ["Ben"], 2, "Great work", 2000);
    book = addPoints(book, "c2", ["Ana"], 5, "Kindness", 3000);
    expect(scoreOf(book, "c1", "Ben")).toBe(3);
    expect(scoreOf(book, "c2", "Ana")).toBe(5);
    expect(leaderboard(book, "c1", ["Ana", "Ben", "Cy"]).map((r) => r.name)).toEqual(["Ben", "Ana", "Cy"]);
    const csv = pointsCsv(book, "c1", "Grade 5", ["Ana", "Ben"], (t) => String(t));
    expect(csv).toContain("Ben,3");
    expect(csv).toContain("2000,Ben,2,Great work");
    expect(csv).not.toContain("Kindness");
    const cleared = resetClass(book, "c1", 4000);
    expect(scoreOf(cleared, "c1", "Ben")).toBe(0);
    expect(scoreOf(cleared, "c2", "Ana")).toBe(5);
    expect(loadPoints(JSON.stringify(cleared)).log).toHaveLength(cleared.log.length);
    expect(loadPoints("nope")).toEqual(emptyBook());
  });
});

describe("live quiz", () => {
  it("ranks players by score", () => {
    const p = (name: string, score: number) => ({ id: name, name, score, answered: false, last_points: 0, last_correct: null });
    expect(ranked([p("b", 5), p("a", 5), p("c", 9)]).map((x) => x.name)).toEqual(["c", "a", "b"]);
  });
});
