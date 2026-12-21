/**
 * The Question Bank: sets of questions written as plain text, one question
 * per line, used by the Quiz Board, Category Board, Team Race and Live Quiz.
 *
 *   # Science                                  ← a category for the lines below
 *   What planet is red? | *Mars | Venus | Earth ← choices; * marks the right one
 *   What is 7 × 8? | 56                        ← one answer: say it, then show it
 *
 * When no choice has a *, the first one is right. Columns pasted from Excel
 * (tabs) work the same as "|".
 */

import { shuffle, type Rand, randomInt } from "./random";

export type Question = {
  q: string;
  /** One item: an open question with that answer. Two to six: multiple choice. */
  choices: string[];
  /** Index of the right choice. */
  answer: number;
  category: string;
};

export type QuestionSet = { id: string; title: string; text: string };

export type ParseResult = { questions: Question[]; problems: string[] };

export const QUESTIONS_KEY = "gurohub.teacher.questions.v1";
export const MAX_CHOICES = 6;

const NUMBERING = /^\s*(?:\d{1,3}|[a-zA-Z])[.)]\s+/;

export function parseQuestions(text: string): ParseResult {
  const questions: Question[] = [];
  const problems: string[] = [];
  let category = "";
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  lines.forEach((raw, i) => {
    const line = raw.trim();
    if (!line) return;
    if (line.startsWith("#")) {
      category = line.replace(/^#+/, "").trim();
      return;
    }
    const parts = line
      .split(/\t|\|/)
      .map((p) => p.trim())
      .filter((p, idx) => p.length > 0 || idx === 0);
    const q = parts[0].replace(NUMBERING, "").trim();
    const rest = parts.slice(1).filter(Boolean);
    if (!q || rest.length === 0) {
      problems.push(`Line ${i + 1}: put "|" between the question and its answer.`);
      return;
    }
    let answer = rest.findIndex((c) => c.startsWith("*"));
    const choices = rest.slice(0, MAX_CHOICES).map((c) => c.replace(/^\*\s*/, "").trim());
    if (rest.length > MAX_CHOICES) problems.push(`Line ${i + 1}: only the first ${MAX_CHOICES} answers are used.`);
    if (answer < 0 || answer >= choices.length) answer = 0;
    questions.push({ q, choices, answer, category });
  });
  return { questions, problems };
}

/** Writes questions back in the text format (right answer first, marked with *). */
export function questionsToText(questions: readonly Question[]): string {
  const out: string[] = [];
  let category = "";
  for (const q of questions) {
    if (q.category !== category) {
      category = q.category;
      if (category) out.push(`# ${category}`);
    }
    const choices = q.choices.map((c, i) => (q.choices.length > 1 && i === q.answer ? `*${c}` : c));
    out.push([q.q, ...choices].join(" | "));
  }
  return out.join("\n");
}

export function isMultipleChoice(q: Question): boolean {
  return q.choices.length > 1;
}

/** The right answer's text. */
export function answerText(q: Question): string {
  return q.choices[q.answer] ?? "";
}

/** The choices in a new order, with the index of the right one. */
export function mixChoices(q: Question, rand: Rand = randomInt): { choices: string[]; answer: number } {
  if (q.choices.length < 2) return { choices: q.choices.slice(), answer: 0 };
  const order = shuffle(
    q.choices.map((_, i) => i),
    rand,
  );
  return { choices: order.map((i) => q.choices[i]), answer: order.indexOf(q.answer) };
}

export function categoriesOf(questions: readonly Question[]): string[] {
  const seen: string[] = [];
  for (const q of questions) if (q.category && !seen.includes(q.category)) seen.push(q.category);
  return seen;
}

export const SAMPLE_SET_TEXT = `# Science
What planet is known as the Red Planet? | *Mars | Venus | Jupiter | Mercury
What gas do plants take in from the air to make food? | *Carbon dioxide | Oxygen | Nitrogen | Helium
At what temperature does water boil at sea level? | *100 °C | 50 °C | 90 °C | 120 °C
Which part of a plant takes in water from the soil? | *Roots | Leaves | Flowers | Fruit
What do you call an animal that eats only plants? | *Herbivore | Carnivore | Omnivore | Predator
# Math
What is 7 × 8? | *56 | 54 | 48 | 64
What is half of 150? | *75 | 70 | 65 | 80
How many sides does a hexagon have? | *6 | 5 | 7 | 8
What is 0.25 as a fraction? | *1/4 | 1/2 | 2/5 | 1/25
How many centimeters are in 1 meter? | *100 | 10 | 1,000 | 50
# English
What is the plural of "child"? | *children | childs | childes | child's
Which word is a verb? | *run | happy | table | blue
What is the opposite of "ancient"? | *modern | old | broken | huge
Which punctuation mark ends a question? | *? | . | ! | ,
What is the past tense of "go"? | *went | goed | gone | going
# Araling Panlipunan
What is the capital of the Philippines? | *Manila | Cebu City | Davao City | Baguio
Who wrote "Noli Me Tangere"? | *José Rizal | Andrés Bonifacio | Apolinario Mabini | Emilio Jacinto
Which is the largest island group of the Philippines? | *Luzon | Visayas | Mindanao | Sulu
When is Philippine Independence Day? | *June 12 | August 21 | December 30 | November 30
In which province is Mayon Volcano? | *Albay | Batangas | Bohol | Cebu
# Filipino
Ano ang kasingkahulugan ng "masaya"? | *maligaya | malungkot | galit | pagod
Ano ang kasalungat ng "mataas"? | *mababa | malaki | mahaba | malawak
Alin ang pangngalan? | *aklat | tumakbo | maganda | mabilis
Ilan ang patinig sa alpabetong Filipino? | *5 | 6 | 20 | 28
Ano ang tawag sa salitang naglalarawan? | *pang-uri | pandiwa | pangngalan | panghalip`;

export type SavedQuestions = { version: 1; sets: QuestionSet[]; activeId: string };

export function sampleSet(id: string): QuestionSet {
  return { id, title: "Sample: Grade 5 review", text: SAMPLE_SET_TEXT };
}

export function loadQuestionSets(raw: string | null, makeId: () => string): SavedQuestions {
  try {
    const data = raw ? JSON.parse(raw) : null;
    if (data && Array.isArray(data.sets)) {
      const sets = (data.sets as unknown[])
        .filter((s): s is QuestionSet => !!s && typeof s === "object" && typeof (s as QuestionSet).id === "string")
        .map((s) => ({ id: s.id, title: String(s.title ?? "Questions"), text: String(s.text ?? "") }));
      if (sets.length) {
        const activeId = sets.some((s) => s.id === data.activeId) ? data.activeId : sets[0].id;
        return { version: 1, sets, activeId };
      }
    }
  } catch {
    // A damaged save starts over with the sample.
  }
  const first = sampleSet(makeId());
  return { version: 1, sets: [first], activeId: first.id };
}
