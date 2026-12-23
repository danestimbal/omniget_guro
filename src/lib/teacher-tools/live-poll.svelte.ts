/**
 * The Live Poll room the teacher is running. Kept outside the page so the
 * room stays open if the teacher opens another page and comes back.
 */

import type { LiveStatus } from "./live-quiz";
import { loadPrompts, POLL_KEY, type PollPrompt } from "./engage";

export type PollStep = "setup" | "lobby" | "open" | "closed";

const newId = () => (globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`).slice(0, 12);

class LivePollRoom {
  step = $state<PollStep>("setup");
  prompts = $state<PollPrompt[]>([]);
  /** The prompt shown now, by id. */
  currentId = $state("");
  /** How many prompts were opened this session (the number sent to the phones). */
  asked = $state(0);
  url = $state("");
  status = $state<LiveStatus | null>(null);
  /** Word-cloud words the teacher hid, per prompt id. */
  hidden = $state<Record<string, string[]>>({});
  /** Results kept after each prompt closes, for saving as CSV. */
  results = $state<Record<string, { counts: number[]; texts: string[] }>>({});
  showLive = $state(true);
  private loaded = false;

  get current(): PollPrompt | null {
    return this.prompts.find((p) => p.id === this.currentId) ?? null;
  }

  load() {
    if (this.loaded) return;
    this.loaded = true;
    try {
      this.prompts = loadPrompts(localStorage.getItem(POLL_KEY), newId);
    } catch {
      this.prompts = [];
    }
  }

  save() {
    try {
      localStorage.setItem(POLL_KEY, JSON.stringify($state.snapshot(this.prompts)));
    } catch {
      // Storage full or blocked: the prompts still work for this session.
    }
  }

  add(p: Omit<PollPrompt, "id">): PollPrompt {
    const item = { ...p, choices: p.choices.slice(), id: newId() };
    this.prompts.push(item);
    this.save();
    return item;
  }

  remove(id: string) {
    this.prompts = this.prompts.filter((p) => p.id !== id);
    this.save();
  }

  move(id: string, by: number) {
    const i = this.prompts.findIndex((p) => p.id === id);
    const j = i + by;
    if (i < 0 || j < 0 || j >= this.prompts.length) return;
    const list = this.prompts.slice();
    [list[i], list[j]] = [list[j], list[i]];
    this.prompts = list;
    this.save();
  }

  reset() {
    this.step = "setup";
    this.currentId = "";
    this.asked = 0;
    this.url = "";
    this.status = null;
    this.hidden = {};
    this.results = {};
  }
}

export const pollRoom = new LivePollRoom();
