/** The teacher's question sets, kept on this computer and shared by the game tools. */

import { newId } from "./classes";
import { loadQuestionSets, parseQuestions, QUESTIONS_KEY, type QuestionSet, type SavedQuestions } from "./questions";

function storage(): Storage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

class QuestionBank {
  sets = $state<QuestionSet[]>([]);
  activeId = $state("");

  constructor() {
    const saved = loadQuestionSets(storage()?.getItem(QUESTIONS_KEY) ?? null, newId);
    this.sets = saved.sets;
    this.activeId = saved.activeId;
  }

  get active(): QuestionSet {
    return this.sets.find((s) => s.id === this.activeId) ?? this.sets[0];
  }

  /** The questions of the chosen set. */
  get questions() {
    return parseQuestions(this.active?.text ?? "").questions;
  }

  private save() {
    const data: SavedQuestions = { version: 1, sets: $state.snapshot(this.sets), activeId: this.activeId };
    storage()?.setItem(QUESTIONS_KEY, JSON.stringify(data));
  }

  select(id: string) {
    if (this.sets.some((s) => s.id === id)) {
      this.activeId = id;
      this.save();
    }
  }

  add(title: string, text = ""): string {
    const id = newId();
    this.sets.push({ id, title: title.trim() || "New questions", text });
    this.activeId = id;
    this.save();
    return id;
  }

  update(id: string, patch: Partial<Omit<QuestionSet, "id">>) {
    const set = this.sets.find((s) => s.id === id);
    if (!set) return;
    if (patch.title !== undefined) set.title = patch.title.trim() || set.title;
    if (patch.text !== undefined) set.text = patch.text;
    this.save();
  }

  remove(id: string) {
    if (this.sets.length <= 1) return;
    this.sets = this.sets.filter((s) => s.id !== id);
    if (this.activeId === id) this.activeId = this.sets[0].id;
    this.save();
  }
}

export const questionBank = new QuestionBank();
