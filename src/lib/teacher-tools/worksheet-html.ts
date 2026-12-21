import { esc } from "./render";
import { makeCrossword, makeMatching, makeWordSearch, parseEntries, puzzleWord, scramble } from "./worksheets";
import { shuffle } from "./random";

export type WorksheetKind = "wordsearch" | "crossword" | "matching" | "scramble" | "tracing";

export const WORKSHEET_KINDS: { id: WorksheetKind; label: string; help: string; sample: string; instructions: string }[] = [
  {
    id: "wordsearch",
    label: "Word search",
    help: "One word per line. Clues are not used.",
    sample: "MANGO\nPAPAYA\nBANANA\nGUAVA\nPINEAPPLE\nCOCONUT\nCALAMANSI\nSANTOL",
    instructions: "Find and encircle the words hidden in the box. Words may go across, down or diagonally.",
  },
  {
    id: "crossword",
    label: "Crossword",
    help: "One per line: WORD - clue",
    sample: "RIZAL - Our national hero\nMANILA - Capital of the Philippines\nLUZON - The biggest island group\nMINDANAO - The island group in the south\nVISAYAS - The island group in the middle\nISLAND - Land with water all around",
    instructions: "Read each clue. Write the answer in the boxes, one letter in each box.",
  },
  {
    id: "matching",
    label: "Matching type",
    help: "One per line: answer - description",
    sample: "Heart - Pumps blood around the body\nLungs - Help us breathe\nBrain - Controls the body\nStomach - Breaks down food\nSkin - Covers and protects the body",
    instructions: "Match column A with column B. Write the letter of the correct answer on the blank.",
  },
  {
    id: "scramble",
    label: "Scrambled words",
    help: "One per line: WORD, or WORD - hint",
    sample: "TEACHER - Helps you learn\nSCHOOL - Where you study\nPENCIL - You write with it\nNOTEBOOK - You write in it\nLIBRARY - A room full of books",
    instructions: "Arrange the letters to form the correct word. Use the hint to help you.",
  },
  {
    id: "tracing",
    label: "Tracing",
    help: "One word or short phrase per line.",
    sample: "Aa Bb Cc\nbola\nbahay\naso\nMahal kita, Inay",
    instructions: "Trace the letters, then write them on your own on the next line.",
  },
];

export type WorksheetInput = { kind: WorksheetKind; title: string; instructions: string; text: string; answerKey: boolean; diagonal: boolean };

function header(title: string, instructions: string): string {
  return `<div class="ws-top"><div class="ws-line"><span>Name: ____________________________</span><span>Date: ______________</span></div>
<div class="ws-line"><span>Grade &amp; Section: ____________________</span><span>Score: ________</span></div></div>
<div class="ws-title">${esc(title)}</div>
<div class="ws-inst"><b>Directions:</b> ${esc(instructions)}</div>`;
}

function page(body: string, key = false): string {
  return `<div class="ws${key ? " ws-key" : ""}">${body}</div>`;
}

/** Builds the worksheet pages (and an answer key page when asked). Returns notes about words left out. */
export function worksheetPages(input: WorksheetInput): { pages: string[]; notes: string[] } {
  const entries = parseEntries(input.text).slice(0, 40);
  const notes: string[] = [];
  const pages: string[] = [];
  const top = header(input.title, input.instructions);

  if (input.kind === "wordsearch") {
    const ws = makeWordSearch(entries.map((e) => e.word), { diagonal: input.diagonal, backwards: false });
    if (ws.skipped.length) notes.push(`Left out (did not fit): ${ws.skipped.join(", ")}`);
    const placedSet = new Set<string>();
    for (const p of ws.placed) for (let i = 0; i < p.word.length; i++) placedSet.add(`${p.row + p.dr * i},${p.col + p.dc * i}`);
    const grid = (key: boolean) =>
      `<table class="ws-grid" style="--n:${ws.size}">${ws.grid
        .map((row, r) => `<tr>${row.map((ch, c) => `<td class="${key && placedSet.has(`${r},${c}`) ? "ws-hit" : ""}">${ch}</td>`).join("")}</tr>`)
        .join("")}</table>`;
    const list = `<div class="ws-words">${ws.placed.map((p) => `<span>${esc(p.word)}</span>`).join("")}</div>`;
    pages.push(page(`${top}${grid(false)}${list}`));
    if (input.answerKey) pages.push(page(`<div class="ws-title">Answer Key — ${esc(input.title)}</div>${grid(true)}${list}`, true));
  } else if (input.kind === "crossword") {
    const withClues = entries.filter((e) => e.clue);
    if (withClues.length < entries.length) notes.push("Lines without a clue were left out.");
    const cw = makeCrossword(withClues);
    if (cw.skipped.length) notes.push(`Left out (no letter to cross): ${cw.skipped.join(", ")}`);
    const grid = (key: boolean) =>
      `<table class="ws-cw" style="--cols:${cw.cols}">${cw.cells
        .map(
          (row, r) =>
            `<tr>${row
              .map((ch, c) => {
                if (!ch) return `<td class="ws-block"></td>`;
                const n = cw.numbers[r][c];
                return `<td class="ws-cell">${n ? `<span class="ws-num">${n}</span>` : ""}${key ? `<span class="ws-ans">${ch}</span>` : ""}</td>`;
              })
              .join("")}</tr>`,
        )
        .join("")}</table>`;
    const clues = `<div class="ws-clues"><div><b>Across</b><ol>${cw.across.map((c) => `<li value="${c.number}">${esc(c.clue)}</li>`).join("")}</ol></div><div><b>Down</b><ol>${cw.down.map((c) => `<li value="${c.number}">${esc(c.clue)}</li>`).join("")}</ol></div></div>`;
    pages.push(page(`${top}${grid(false)}${clues}`));
    if (input.answerKey) pages.push(page(`<div class="ws-title">Answer Key — ${esc(input.title)}</div>${grid(true)}`, true));
  } else if (input.kind === "matching") {
    const m = makeMatching(entries);
    if (m.prompts.length < entries.length) notes.push("Lines without a description were left out.");
    const rows = m.prompts
      .map((p, i) => `<tr><td class="ws-blank">______</td><td>${i + 1}. ${esc(p)}</td><td>${m.choices[i] ? `${m.choices[i].letter}. ${esc(m.choices[i].text)}` : ""}</td></tr>`)
      .join("");
    pages.push(page(`${top}<table class="ws-match"><tr><th></th><th>A</th><th>B</th></tr>${rows}</table>`));
    if (input.answerKey)
      pages.push(page(`<div class="ws-title">Answer Key — ${esc(input.title)}</div><ol class="ws-keylist">${m.key.map((k, i) => `<li>${k} — ${esc(entries.filter((e) => e.clue)[i].word)}</li>`).join("")}</ol>`, true));
  } else if (input.kind === "scramble") {
    const items = shuffle(entries);
    const rows = items
      .map((e, i) => `<div class="ws-scr"><span class="ws-scr-n">${i + 1}.</span><span class="ws-scr-w">${esc(scramble(e.word).split("").join(" "))}</span><span class="ws-scr-a">______________________</span>${e.clue ? `<span class="ws-scr-h">Hint: ${esc(e.clue)}</span>` : ""}</div>`)
      .join("");
    pages.push(page(`${top}<div class="ws-scrs">${rows}</div>`));
    if (input.answerKey)
      pages.push(page(`<div class="ws-title">Answer Key — ${esc(input.title)}</div><ol class="ws-keylist">${items.map((e) => `<li>${esc(puzzleWord(e.word) || e.word.toUpperCase())}</li>`).join("")}</ol>`, true));
  } else {
    const lines = input.text
      .replace(/\r/g, "")
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean)
      .slice(0, 8);
    const rows = lines.map((l) => `<div class="ws-trace"><div class="ws-guide ws-faint">${esc(l)}</div><div class="ws-guide"></div></div>`).join("");
    pages.push(page(`${top}<div class="ws-traces">${rows}</div>`));
  }
  return { pages, notes };
}

export const WORKSHEET_CSS = `
.ws { position:absolute; inset:0; padding:44px 52px; display:flex; flex-direction:column; gap:14px; font-family:"Segoe UI",Arial,sans-serif; color:#111827; background:#fff; }
.ws-top { display:flex; flex-direction:column; gap:6px; font-size:14px; }
.ws-line { display:flex; justify-content:space-between; gap:20px; }
.ws-title { text-align:center; font-size:26px; font-weight:800; color:#1C4ED8; margin-top:6px; }
.ws-inst { font-size:15px; line-height:1.45; }
.ws-grid { border-collapse:collapse; margin:6px auto; }
.ws-grid td { width:calc(600px / var(--n)); height:calc(600px / var(--n)); text-align:center; font-size:calc(340px / var(--n)); font-weight:700; border:1px solid #cbd5e1; font-family:"Consolas","Segoe UI",monospace; }
.ws-hit { background:#FDE68A; }
.ws-words { display:flex; flex-wrap:wrap; justify-content:center; gap:8px 22px; font-size:16px; font-weight:600; padding:10px; border:2px solid #1C4ED8; border-radius:10px; }
.ws-cw { border-collapse:collapse; margin:4px auto; }
.ws-cw td { width:calc(min(600px, 34px * var(--cols)) / var(--cols)); height:calc(min(600px, 34px * var(--cols)) / var(--cols)); position:relative; }
.ws-cell { border:1.5px solid #111827; background:#fff; }
.ws-block { border:0; }
.ws-num { position:absolute; top:1px; left:2px; font-size:9px; font-weight:700; }
.ws-ans { display:block; text-align:center; font-weight:800; font-size:16px; color:#1C4ED8; }
.ws-clues { display:grid; grid-template-columns:1fr 1fr; gap:20px; font-size:14px; line-height:1.4; }
.ws-clues ol { margin:4px 0 0; padding-left:26px; }
.ws-match { width:100%; border-collapse:collapse; font-size:16px; }
.ws-match th { text-align:left; font-size:18px; color:#1C4ED8; padding:6px; }
.ws-match td { padding:10px 6px; vertical-align:top; border-bottom:1px solid #e5e7eb; }
.ws-blank { width:80px; }
.ws-scrs { display:flex; flex-direction:column; gap:16px; }
.ws-scr { display:grid; grid-template-columns:28px 1fr 1fr; gap:4px 12px; align-items:end; font-size:17px; }
.ws-scr-w { font-family:"Consolas",monospace; font-weight:700; font-size:20px; letter-spacing:.06em; color:#1C4ED8; }
.ws-scr-h { grid-column:2 / -1; font-size:13px; color:#4b5563; }
.ws-keylist { font-size:18px; line-height:1.8; }
.ws-traces { display:flex; flex-direction:column; gap:10px; }
.ws-guide { position:relative; height:64px; border-top:1.5px solid #64748b; border-bottom:1.5px solid #64748b; background:linear-gradient(#fff 0 48%, #94a3b8 48% 52%, #fff 52%); font-family:"Century Gothic","Segoe UI",Arial,sans-serif; font-size:50px; line-height:64px; padding-left:10px; white-space:nowrap; overflow:hidden; }
.ws-faint { color:#cbd5e1; letter-spacing:.06em; }
`;
