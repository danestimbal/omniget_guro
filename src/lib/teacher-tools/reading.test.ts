import { describe, expect, it } from "vitest";
import {
  classSummary,
  errorTotal,
  guessLanguage,
  hardWords,
  learnerHistory,
  miscueCounts,
  normalizeWord,
  passageWords,
  readingResult,
  suggestMiscues,
  upgradeRecord,
  type ReadingRecord,
} from "./reading";

const LITO = "May bagong bag si Lito. Kulay asul ito at may larawan ng eroplano. Inalagaan ni Lito ang kanyang bag araw-araw.";
const words = passageWords(LITO);

describe("reading results", () => {
  it("counts words per minute and the Phil-IRI level", () => {
    const r = readingResult(100, 5, 60);
    expect(r.wcpm).toBe(95);
    expect(r.accuracy).toBe(95);
    expect(r.level).toBe("Instructional");
  });
});

describe("miscue counts", () => {
  it("counts marks and insertions within the words read, but not self-corrections", () => {
    const counts = miscueCounts({ 1: "omission", 3: "self_correction", 9: "substitution" }, [{ after: 2, text: "na" }], 5);
    expect(counts.omission).toBe(1);
    expect(counts.self_correction).toBe(1);
    expect(counts.substitution).toBe(0); // word 9 was not read
    expect(counts.insertion).toBe(1);
    expect(errorTotal(counts)).toBe(2);
  });
});

describe("matching the recording to the passage", () => {
  it("finds nothing to mark in a perfect reading, whatever the punctuation", () => {
    const s = suggestMiscues(words, "May bagong bag si Lito kulay asul ito at may larawan ng eroplano inalagaan ni Lito ang kanyang bag araw araw");
    expect(s.matched).toBe(true);
    expect(s.marks).toEqual({});
    expect(s.insertions).toEqual([]);
    expect(s.lastWord).toBeNull();
  });

  it("forgives small spelling differences of the recognizer", () => {
    const s = suggestMiscues(words, "May bagong bag si Lito kulay asul ito at may larawan ng eroplano inalagaan ni Lito ang kaniyang bag araw-araw");
    expect(s.marks).toEqual({});
  });

  it("suggests omissions, mispronunciations, substitutions and insertions", () => {
    // skips "si", says "larawan" as "larawang", "asul" as "pula", adds "po".
    const s = suggestMiscues(words, "May bagong bag Lito kulay pula ito at may larawang ng eroplano po inalagaan ni Lito ang kanyang bag araw araw");
    expect(s.marks[3]).toEqual({ type: "omission" });
    expect(s.marks[6]).toEqual({ type: "substitution", heard: "pula" });
    expect(s.marks[10]).toEqual({ type: "mispronunciation", heard: "larawang", unsure: true });
    expect(s.insertions).toEqual([{ after: 12, text: "po" }]);
  });

  it("calls a word said twice a repetition", () => {
    const s = suggestMiscues(words, "May bagong bagong bag si Lito kulay asul ito at may larawan ng eroplano inalagaan ni Lito ang kanyang bag araw araw");
    expect(s.marks[1]).toEqual({ type: "repetition", heard: "bagong" });
    expect(s.insertions).toEqual([]);
  });

  it("notices where the learner stopped instead of marking the rest as skipped", () => {
    const s = suggestMiscues(words, "May bagong bag si Lito kulay asul ito");
    expect(s.lastWord).toBe(7);
    expect(Object.keys(s.marks)).toEqual([]);
  });

  it("says so when nothing matched", () => {
    const s = suggestMiscues(words, "");
    expect(s.matched).toBe(false);
  });
});

describe("progress", () => {
  const rec = (id: string, learner: string, date: string, wcpm: number, missed: string[] = []): ReadingRecord =>
    upgradeRecord({ ...readingResult(50, 2, 60), wcpm, id, learner, className: "Grade 3", passage: "Lito", date, missed }, 0);
  const all = [
    rec("a", "Ana", "2026-11-02", 40, ["larawan", "eroplano"]),
    rec("b", "Ana", "2026-12-01", 52, ["Eroplano.", "inalagaan"]),
    rec("c", "Ben", "2026-12-01", 30, ["eroplano"]),
  ];

  it("keeps a learner's readings in date order", () => {
    expect(learnerHistory(all, "Ana").map((r) => r.id)).toEqual(["a", "b"]);
  });

  it("summarizes the latest reading of each learner and the change", () => {
    const s = classSummary(all, "Grade 3");
    expect(s.map((x) => [x.learner, x.readings, x.latest.wcpm, x.wcpmChange])).toEqual([
      ["Ana", 2, 52, 12],
      ["Ben", 1, 30, null],
    ]);
  });

  it("lists the most-missed words, ignoring case and punctuation", () => {
    expect(hardWords(learnerHistory(all, "Ana"))[0]).toEqual({ word: "eroplano", count: 2 });
  });

  it("upgrades results saved before miscues", () => {
    const old = upgradeRecord({ ...readingResult(10, 1, 30), learner: "Ana", date: "2026-10-01" } as never, 3);
    expect(old.missed).toEqual([]);
    expect(old.miscues.omission).toBe(0);
    expect(old.hasAudio).toBe(false);
    expect(old.id).toContain("old-3");
  });
});

describe("language", () => {
  it("guesses Filipino or English", () => {
    expect(guessLanguage(LITO)).toBe("fil");
    expect(guessLanguage("Mia has a little garden behind her house. She waters the plants.")).toBe("en");
  });

  it("normalizes words", () => {
    expect(normalizeWord("Araw-araw.")).toBe("arawaraw");
    expect(normalizeWord("Niño!")).toBe("niño");
  });
});
