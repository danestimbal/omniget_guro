/** Talks to the Live Quiz page that runs on the classroom network (see live_quiz.rs). */

import { invoke } from "@tauri-apps/api/core";

export type LivePhase = "lobby" | "question" | "reveal" | "ended";

export type LivePlayer = {
  id: string;
  name: string;
  score: number;
  answered: boolean;
  last_points: number;
  last_correct: boolean | null;
};

export type LiveStatus = {
  running: boolean;
  port: number;
  urls: string[];
  phase: LivePhase;
  number: number;
  remaining_ms: number;
  answered: number;
  counts: number[];
  players: LivePlayer[];
};

export const liveQuiz = {
  start: (reset: boolean) => invoke<LiveStatus>("live_quiz_start", { reset }),
  status: () => invoke<LiveStatus>("live_quiz_status"),
  question: (number: number, total: number, text: string, choices: string[], limitSecs: number) =>
    invoke<LiveStatus>("live_quiz_question", { number, total, text, choices, limitSecs }),
  reveal: (correct: number, maxPoints: number) => invoke<LiveStatus>("live_quiz_reveal", { correct, maxPoints }),
  kick: (id: string) => invoke<LiveStatus>("live_quiz_kick", { id }),
  end: () => invoke<LiveStatus>("live_quiz_end"),
  stop: () => invoke<void>("live_quiz_stop"),
};

/** Players from the highest score down. */
export function ranked(players: readonly LivePlayer[]): LivePlayer[] {
  return players.slice().sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
}

/** Live Quiz uses multiple-choice questions with 2 to 4 answers. */
export const LIVE_MAX_CHOICES = 4;
