import { esc } from "./render";
import { shuffle, type Rand, randomInt } from "./random";

export type SeatPlan = { rows: number; cols: number; seats: (string | null)[]; title: string };

export function emptyPlan(rows = 5, cols = 8, title = ""): SeatPlan {
  return { rows, cols, seats: Array(rows * cols).fill(null), title };
}

/** Changes the size, keeping each learner in the same row and column where it still fits. */
export function resizePlan(plan: SeatPlan, rows: number, cols: number): SeatPlan {
  const r = Math.max(1, Math.min(15, Math.floor(rows) || 1));
  const c = Math.max(1, Math.min(15, Math.floor(cols) || 1));
  const seats: (string | null)[] = Array(r * c).fill(null);
  for (let y = 0; y < Math.min(r, plan.rows); y++)
    for (let x = 0; x < Math.min(c, plan.cols); x++) seats[y * c + x] = plan.seats[y * plan.cols + x] ?? null;
  return { ...plan, rows: r, cols: c, seats };
}

/** Drops learners who are no longer in the class and seats nobody twice. */
export function cleanPlan(plan: SeatPlan, students: readonly string[]): SeatPlan {
  const seen = new Set<string>();
  const seats = plan.seats.map((s) => {
    if (!s || !students.includes(s) || seen.has(s)) return null;
    seen.add(s);
    return s;
  });
  return { ...plan, seats };
}

/** Fills empty seats row by row with the learners not seated yet. */
export function fillPlan(plan: SeatPlan, students: readonly string[], mix: boolean, rand: Rand = randomInt): SeatPlan {
  const seated = new Set(plan.seats.filter(Boolean));
  const waiting = students.filter((s) => !seated.has(s));
  const queue = mix ? shuffle(waiting, rand) : waiting.slice();
  return { ...plan, seats: plan.seats.map((s) => s ?? queue.shift() ?? null) };
}

export function seatPlanHtml(plan: SeatPlan, className: string, date: string, frontAtTop: boolean): string {
  const rows: string[] = [];
  for (let y = 0; y < plan.rows; y++) {
    const cells: string[] = [];
    for (let x = 0; x < plan.cols; x++) {
      const name = plan.seats[y * plan.cols + x];
      cells.push(`<td class="sp-seat${name ? "" : " sp-empty"}">${name ? esc(name) : ""}</td>`);
    }
    rows.push(`<tr>${cells.join("")}</tr>`);
  }
  // Row 0 is the front row, next to the board.
  if (!frontAtTop) rows.reverse();
  const front = `<div class="sp-front">FRONT · Teacher's table · Board</div>`;
  return `<div class="sp">
  <div class="sp-head"><div class="sp-title">Seat Plan</div><div class="sp-sub">${esc(className)}${plan.title ? ` · ${esc(plan.title)}` : ""}</div><div class="sp-date">${esc(date)}</div></div>
  ${frontAtTop ? front : ""}
  <table class="sp-grid">${rows.join("")}</table>
  ${frontAtTop ? "" : front}
</div>`;
}

export const SEATPLAN_CSS = `
.sp { position:absolute; inset:0; padding:36px 40px; display:flex; flex-direction:column; gap:14px; font-family:"Segoe UI",Arial,sans-serif; color:#111827; background:#fff; }
.sp-head { display:flex; align-items:baseline; gap:16px; border-bottom:3px solid #1C4ED8; padding-bottom:8px; }
.sp-title { font-size:28px; font-weight:800; color:#1C4ED8; }
.sp-sub { font-size:18px; font-weight:600; flex:1; }
.sp-date { font-size:14px; color:#4b5563; }
.sp-front { text-align:center; font-weight:700; letter-spacing:.08em; padding:8px; background:#FEF3C7; border:2px solid #D97706; border-radius:8px; color:#92400E; }
.sp-grid { flex:1; width:100%; border-collapse:separate; border-spacing:8px; table-layout:fixed; }
.sp-seat { border:2px solid #1C4ED8; border-radius:8px; text-align:center; vertical-align:middle; font-size:14px; font-weight:600; padding:6px; word-wrap:break-word; background:#EFF6FF; }
.sp-empty { border-style:dashed; border-color:#94a3b8; background:#fff; }
`;
