/**
 * The Live Quiz the teacher is running. Kept outside the page so the quiz
 * keeps going if the teacher opens another page and comes back.
 */

import type { LiveStatus } from "./live-quiz";

export type LiveQuestion = { q: string; choices: string[]; answer: number };
export type LiveStep = "setup" | "lobby" | "question" | "reveal" | "leaders" | "ended";

class LiveGame {
  step = $state<LiveStep>("setup");
  title = $state("");
  questions = $state<LiveQuestion[]>([]);
  index = $state(0);
  seconds = $state(20);
  maxPoints = $state(1000);
  url = $state("");
  status = $state<LiveStatus | null>(null);

  get current(): LiveQuestion | null {
    return this.questions[this.index] ?? null;
  }

  reset() {
    this.step = "setup";
    this.questions = [];
    this.index = 0;
    this.url = "";
    this.status = null;
  }
}

export const liveGame = new LiveGame();
