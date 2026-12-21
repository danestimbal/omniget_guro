<script lang="ts">
  import ToolPage from "#components/teacher-tools/ToolPage.svelte";
  import Presenter from "#components/teacher-tools/Presenter.svelte";
  import ClassPicker from "#components/teacher-tools/ClassPicker.svelte";
  import PaperPicker from "#components/teacher-tools/PaperPicker.svelte";
  import SavedNotice from "#components/teacher-tools/SavedNotice.svelte";
  import { classes } from "$lib/teacher-tools/classes.svelte";
  import { questionBank } from "$lib/teacher-tools/questions.svelte";
  import { answerText } from "$lib/teacher-tools/questions";
  import { displayName, parseNames } from "$lib/teacher-tools/names";
  import { BINGO_CSS, bingoCard, bingoPages, callItems, callLabel, cellsNeeded, classicColumns, completeLines, FREE, type BingoOptions } from "$lib/teacher-tools/bingo";
  import { pageSize, type PaperId } from "$lib/teacher-tools/pdf";
  import { htmlPagesToPdf } from "$lib/teacher-tools/render";
  import { errorText, saveFile } from "$lib/teacher-tools/files";
  import { randomInt } from "$lib/teacher-tools/random";
  import { playTick } from "$lib/teacher-tools/sound";

  const KEY = "gurohub.teacher.bingo.v1";
  type Saved = { opts: BingoOptions; title: string; setNo: number; names: string[]; count: number; called: string[] };

  function load(): Saved | null {
    try {
      const d = JSON.parse(localStorage.getItem(KEY) ?? "null");
      return d && d.opts && Array.isArray(d.called) ? d : null;
    } catch {
      return null;
    }
  }
  const saved = load();

  let mode = $state<BingoOptions["mode"]>(saved?.opts.mode ?? "numbers");
  let size = $state<BingoOptions["size"]>(saved?.opts.size ?? 5);
  let free = $state(saved?.opts.free ?? true);
  let maxNumber = $state(saved?.opts.maxNumber ?? 75);
  let wordsText = $state((saved?.opts.words ?? []).join("\n"));
  let title = $state(saved?.title ?? "BINGO");
  let who = $state<"class" | "count">("class");
  let count = $state(saved?.count ?? 30);
  let paper = $state<PaperId>("a4");

  // The printed batch the caller checks against.
  let setNo = $state(saved?.setNo ?? 0);
  let batchNames = $state<string[]>(saved?.names ?? []);
  let batchCount = $state(saved?.count ?? 0);
  let batchOpts = $state<BingoOptions | null>(saved?.opts ?? null);
  let called = $state<string[]>(saved?.called ?? []);
  let last = $state("");
  let checkNo = $state<number | null>(null);
  let presenting = $state(false);

  let busy = $state("");
  let error = $state("");
  let savedPath = $state<string | null>(null);

  let opts = $derived<BingoOptions>({ mode, size, free, maxNumber, words: parseNames(wordsText) });
  let pool = $derived(callItems(opts));
  let needed = $derived(cellsNeeded(opts));
  let enough = $derived(classicColumns(opts) || pool.length >= needed);
  let names = $derived(who === "class" ? classes.active.students.map(displayName) : []);
  let cardCount = $derived(who === "class" ? names.length : Math.max(1, Math.min(200, count)));

  let callPool = $derived(batchOpts ? callItems(batchOpts) : []);
  let remaining = $derived(callPool.filter((i) => !called.includes(i)));
  let calledSet = $derived(new Set(called));
  let checkCard = $derived(batchOpts && checkNo && checkNo >= 1 && checkNo <= batchCount ? bingoCard(setNo, checkNo - 1, batchOpts) : null);
  let checkLines = $derived(checkCard && batchOpts ? completeLines(checkCard, batchOpts.size, calledSet) : []);

  function persist() {
    if (!batchOpts) return;
    const data: Saved = { opts: batchOpts, title, setNo, names: batchNames, count: batchCount, called };
    localStorage.setItem(KEY, JSON.stringify(data));
  }

  function useAnswers() {
    const answers = [...new Set(questionBank.questions.map(answerText).filter(Boolean))];
    wordsText = answers.join("\n");
  }

  async function makeCards() {
    error = "";
    savedPath = null;
    if (!enough) return;
    if (batchOpts && called.length && !confirm("Make new cards? The numbers called for the old cards are cleared.")) return;
    const no = 1000 + randomInt(9000);
    const o: BingoOptions = $state.snapshot(opts);
    const list = who === "class" ? names.slice() : [];
    const total = cardCount;
    const cards = Array.from({ length: total }, (_, i) => ({
      card: bingoCard(no, i, o),
      label: `${list[i] ? `${list[i]} · ` : ""}Card ${i + 1} · Set ${no}`,
    }));
    try {
      busy = "Making the cards…";
      const pages = bingoPages(cards, o, title);
      const bytes = await htmlPagesToPdf(pages, BINGO_CSS, pageSize(paper, "portrait"), {
        onProgress: (done, n) => (busy = done < n ? `Making page ${done + 1} of ${n}…` : "Saving…"),
      });
      busy = "";
      const path = await saveFile(`${title || "Bingo"} cards - set ${no}`, "pdf", bytes);
      if (!path) return;
      savedPath = path;
      setNo = no;
      batchOpts = o;
      batchNames = list;
      batchCount = total;
      called = [];
      last = "";
      checkNo = null;
      persist();
    } catch (e) {
      busy = "";
      error = errorText(e);
    }
  }

  function callNext() {
    if (!remaining.length) return;
    const item = remaining[randomInt(remaining.length)];
    called = [...called, item];
    last = item;
    playTick();
    persist();
  }

  function undoCall() {
    called = called.slice(0, -1);
    last = called[called.length - 1] ?? "";
    persist();
  }

  function restartCalls() {
    if (!confirm("Start calling again from the beginning? The same cards are used.")) return;
    called = [];
    last = "";
    persist();
  }
</script>

{#snippet caller(big: boolean)}
  <div class="caller" class:big>
    {#key last}
      <div class="ball" class:empty={!last}>{last && batchOpts ? callLabel(last, batchOpts) : "—"}</div>
    {/key}
    <div class="row center">
      <button type="button" class="btn btn-primary btn-lg" onclick={callNext} disabled={!remaining.length}>{called.length ? "Call next" : "Call the first one"}</button>
      {#if !big && called.length}<button type="button" class="btn btn-ghost" onclick={undoCall}>Undo</button>{/if}
    </div>
    <p class="hint center-text">{called.length} called · {remaining.length} left</p>
    <div class="called" class:words={batchOpts?.mode === "words"}>
      {#each callPool as item (item)}
        <span class:on={calledSet.has(item)} class:last={item === last}>{item}</span>
      {/each}
    </div>
  </div>
{/snippet}

<ToolPage title="Bingo Maker" subtitle="Print a different bingo card for every learner, then call the numbers or words on the projector." wide>
  {#snippet actions()}
    {#if batchOpts}<button type="button" class="btn btn-primary btn-sm" onclick={() => (presenting = true)}>Show caller full screen</button>{/if}
  {/snippet}

  <div class="layout">
    <section class="surface-card tool-card stack">
      <strong>1. Make the cards</strong>
      <div class="segmented" role="radiogroup" aria-label="Bingo with">
        <button type="button" class="segmented-btn" role="radio" aria-checked={mode === "numbers"} onclick={() => (mode = "numbers")}>Numbers</button>
        <button type="button" class="segmented-btn" role="radio" aria-checked={mode === "words"} onclick={() => (mode = "words")}>Words or answers</button>
      </div>
      {#if mode === "numbers"}
        <label class="row hint">Numbers from 1 to <input class="input small" type="number" min="10" max="200" bind:value={maxNumber} /></label>
        {#if classicColumns(opts)}<p class="hint">Classic B-I-N-G-O columns (B 1–15, I 16–30, N 31–45, G 46–60, O 61–75).</p>{/if}
      {:else}
        <label class="field">
          <span class="field-label">Words, one per line ({pool.length})</span>
          <textarea class="input words-box" rows="8" bind:value={wordsText} placeholder={"photosynthesis\nevaporation\ncondensation\n…"}></textarea>
        </label>
        <div class="row">
          <button type="button" class="btn btn-ghost btn-sm" onclick={useAnswers}>Use the answers from "{questionBank.active.title}"</button>
        </div>
        <p class="hint">Tip: call the question or the meaning, and learners find the answer on their card.</p>
      {/if}
      <div class="row">
        <label class="row hint">Card size
          <select class="input small" bind:value={size}>
            <option value={3}>3 × 3</option>
            <option value={4}>4 × 4</option>
            <option value={5}>5 × 5</option>
          </select>
        </label>
        {#if size % 2 === 1}<label class="row hint"><input type="checkbox" bind:checked={free} /> Free space in the middle</label>{/if}
      </div>
      {#if !enough}<p class="error-text">A {size} × {size} card needs at least {needed} different {mode === "words" ? "words" : "numbers"}. You have {pool.length}.</p>{/if}
      <label class="field">
        <span class="field-label">Title on the cards</span>
        <input class="input" bind:value={title} maxlength="40" />
      </label>
      <div class="segmented" role="radiogroup" aria-label="Cards for">
        <button type="button" class="segmented-btn" role="radio" aria-checked={who === "class"} onclick={() => (who = "class")}>One per learner</button>
        <button type="button" class="segmented-btn" role="radio" aria-checked={who === "count"} onclick={() => (who = "count")}>A number of cards</button>
      </div>
      {#if who === "class"}
        <ClassPicker compact />
      {:else}
        <label class="row hint">Cards <input class="input small" type="number" min="1" max="200" bind:value={count} /></label>
      {/if}
      <PaperPicker bind:paper showOrientation={false} />
      <div class="row">
        <button type="button" class="btn btn-primary" onclick={makeCards} disabled={!enough || !cardCount || !!busy}>Save {cardCount} cards as PDF</button>
        <span class="hint">Two cards on each page.</span>
      </div>
      <SavedNotice path={savedPath} {error} {busy} />
    </section>

    <section class="surface-card tool-card stack">
      <strong>2. Call {batchOpts ? `(set ${setNo}, ${batchCount} cards)` : ""}</strong>
      {#if batchOpts}
        {@render caller(false)}
        <div class="row">
          <button type="button" class="btn btn-ghost btn-sm" onclick={restartCalls} disabled={!called.length}>Start calling again</button>
        </div>
        <div class="check">
          <label class="row hint">Someone says "Bingo!" Check card number
            <input class="input small" type="number" min="1" max={batchCount} bind:value={checkNo} />
          </label>
          {#if checkCard && batchOpts}
            {@const winLines = new Set(checkLines.flat())}
            <div class="check-card" style="--n:{batchOpts.size}">
              {#each checkCard as cell, i (i)}
                <span class:on={cell === FREE || calledSet.has(cell)} class:win={winLines.has(i)}>{cell === FREE ? "★" : cell}</span>
              {/each}
            </div>
            <p class={checkLines.length ? "win-text" : "hint"}>
              {checkLines.length ? `✓ Bingo! ${checkLines.length > 1 ? `${checkLines.length} lines.` : ""}` : "Not yet: no full line."}
              {batchNames[checkNo! - 1] ? ` (${batchNames[checkNo! - 1]})` : ""}
            </p>
          {/if}
        </div>
      {:else}
        <p class="hint">Make the cards first. The caller remembers this set, so you can print today and play tomorrow.</p>
      {/if}
    </section>
  </div>
</ToolPage>

<Presenter bind:open={presenting}>
  {@render caller(true)}
</Presenter>

<style>
  .layout {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    gap: var(--space-4);
    align-items: start;
  }
  @media (max-width: 1000px) {
    .layout {
      grid-template-columns: 1fr;
    }
  }
  .stack {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    align-items: flex-start;
  }
  .stack > .field {
    align-self: stretch;
  }
  .small {
    width: 90px;
  }
  .words-box {
    height: auto;
    min-height: 150px;
    padding: var(--space-2);
    line-height: 1.5;
    resize: vertical;
  }
  .caller {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-3);
    width: 100%;
  }
  .caller.big {
    height: 100%;
    justify-content: center;
    max-width: 1500px;
  }
  .ball {
    min-width: 200px;
    min-height: 200px;
    padding: 20px 36px;
    border-radius: 999px;
    display: grid;
    place-items: center;
    background: radial-gradient(circle at 35% 30%, #fde68a, #f59e0b 60%, #b45309);
    color: #0f172a;
    font-family: var(--font-display);
    font-weight: 800;
    font-size: 64px;
    text-align: center;
    box-shadow: 0 14px 30px rgba(180, 83, 9, 0.35);
    animation: drop 0.35s ease-out;
  }
  .ball.empty {
    background: var(--surface-2, #e2e8f0);
    box-shadow: none;
    color: var(--text-dim);
  }
  .big .ball {
    min-width: 34vh;
    min-height: 34vh;
    font-size: 12vh;
  }
  .center {
    justify-content: center;
  }
  .center-text {
    text-align: center;
  }
  .called {
    display: grid;
    grid-template-columns: repeat(15, 1fr);
    gap: 4px;
    width: 100%;
  }
  .called.words {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
  }
  .called span {
    padding: 4px 6px;
    border-radius: 6px;
    text-align: center;
    font-size: 13px;
    font-variant-numeric: tabular-nums;
    color: var(--text-dim);
    background: var(--surface-2, #f1f5f9);
  }
  .called span.on {
    background: #1d4ed8;
    color: #fff;
    font-weight: 700;
  }
  .called span.last {
    background: #f59e0b;
    color: #0f172a;
  }
  .big .called span {
    font-size: 2.2vh;
    padding: 0.6vh 0.6vw;
  }
  .check {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    width: 100%;
    border-top: 1px solid var(--border, #e2e8f0);
    padding-top: var(--space-3);
  }
  .check-card {
    display: grid;
    grid-template-columns: repeat(var(--n), minmax(0, 1fr));
    gap: 3px;
    max-width: 380px;
  }
  .check-card span {
    padding: 8px 4px;
    text-align: center;
    border-radius: 6px;
    background: var(--surface-2, #f1f5f9);
    font-size: 13px;
    word-break: break-word;
  }
  .check-card span.on {
    background: #bfdbfe;
    font-weight: 700;
  }
  .check-card span.win {
    background: #16a34a;
    color: #fff;
  }
  .win-text {
    margin: 0;
    font-weight: 800;
    color: #15803d;
  }
  @keyframes drop {
    from {
      transform: translateY(-20px) scale(0.85);
      opacity: 0;
    }
  }
</style>
