<script lang="ts">
  import { onDestroy, onMount } from "svelte";
  import { page } from "$app/state";
  import ToolPage from "#components/teacher-tools/ToolPage.svelte";
  import Presenter from "#components/teacher-tools/Presenter.svelte";
  import PaperPicker from "#components/teacher-tools/PaperPicker.svelte";
  import SavedNotice from "#components/teacher-tools/SavedNotice.svelte";
  import QuestionSetPicker from "#components/teacher-tools/games/QuestionSetPicker.svelte";
  import { questionBank } from "$lib/teacher-tools/questions.svelte";
  import { answerText } from "$lib/teacher-tools/questions";
  import { afterCard, DRILL_CSS, drillPages, MATH_OPS, mathFacts, parseCards, SIGHT_WORDS, type FlashCard, type MathOp } from "$lib/teacher-tools/engage";
  import { shuffle } from "$lib/teacher-tools/random";
  import { pageSize, type PaperId } from "$lib/teacher-tools/pdf";
  import { htmlPagesToPdf } from "$lib/teacher-tools/render";
  import { errorText, saveFile } from "$lib/teacher-tools/files";
  import { playTick, playWin } from "$lib/teacher-tools/sound";

  const KEY = "gurohub.teacher.flash.v1";
  type Source = "math" | "words" | "bank" | "mine" | "practice";
  type Item = FlashCard & { id: number };

  // Reading Check sends a learner's missed words here as a separate "Hard words"
  // deck, so the teacher's own saved cards are left alone.
  const practiceWords = (page.url.searchParams.get("practice") ?? "")
    .split("\n")
    .map((w) => w.trim())
    .filter(Boolean);
  const practiceTitle = page.url.searchParams.get("title") || "Hard words";
  let source = $state<Source>(practiceWords.length ? "practice" : "math");
  let op = $state<MathOp>("+");
  let from = $state(0);
  let to = $state(10);
  let focus = $state(-1);
  let wordList = $state(SIGHT_WORDS[0].id);
  let mine = $state("");
  let mix = $state(true);
  let limit = $state(20);
  let seconds = $state(0);
  let sound = $state(true);
  let paper = $state<PaperId>("a4");
  let busy = $state("");
  let error = $state("");
  let savedPath = $state("");
  let presenting = $state(false);

  // The drill.
  let step = $state<"setup" | "drill" | "done">("setup");
  let queue = $state<Item[]>([]);
  let total = $state(0);
  let flipped = $state(false);
  let firstTry = $state<Set<number>>(new Set());
  let missed = $state<Item[]>([]);
  let deckTitle = $state("");
  let left = $state(0);
  let timer: ReturnType<typeof setInterval> | null = null;

  onMount(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(KEY) || "null");
      if (saved && typeof saved.mine === "string") mine = saved.mine;
    } catch {
      // Nothing saved yet.
    }
  });
  onDestroy(stopTimer);

  $effect(() => {
    const text = mine;
    try {
      localStorage.setItem(KEY, JSON.stringify({ mine: text }));
    } catch {
      // Storage full or blocked.
    }
  });

  /** The last number in a fact ("7 × 8" → 8), used to drill one times table. */
  const lastNumber = (front: string) => Number(front.trim().split(" ").pop());

  let deck = $derived.by((): FlashCard[] => {
    if (source === "math") {
      const all = mathFacts(op, from, to);
      return focus >= 0 ? all.filter((c) => lastNumber(c.front) === focus) : all;
    }
    if (source === "words") return (SIGHT_WORDS.find((w) => w.id === wordList)?.words ?? []).map((w) => ({ front: w, back: "" }));
    if (source === "bank") return questionBank.questions.map((q) => ({ front: q.q, back: answerText(q) }));
    if (source === "practice") return practiceWords.map((w) => ({ front: w, back: "" }));
    return parseCards(mine);
  });
  let title = $derived(
    source === "math"
      ? `Math facts (${op})${focus >= 0 ? ` with ${focus}` : ` ${Math.min(from, to)}–${Math.max(from, to)}`}`
      : source === "words"
        ? (SIGHT_WORDS.find((w) => w.id === wordList)?.label ?? "Sight words")
        : source === "bank"
          ? questionBank.active.title
          : source === "practice"
            ? practiceTitle
            : "My cards",
  );
  let card = $derived(queue[0] ?? null);
  /** The card count to show in the list: All when the deck is not bigger than the choice. */
  let shownLimit = $derived(limit > 0 && limit < deck.length ? limit : 0);
  let known = $derived(total - queue.length);

  function stopTimer() {
    if (timer) clearInterval(timer);
    timer = null;
  }

  function startTimer() {
    stopTimer();
    if (!seconds || !card) return;
    left = seconds;
    timer = setInterval(() => {
      left -= 1;
      if (left <= 0) {
        stopTimer();
        flipped = true;
      }
    }, 1000);
  }

  function begin(cards: FlashCard[], name: string) {
    const ordered = mix ? shuffle(cards) : cards.slice();
    const picked = (limit > 0 ? ordered.slice(0, limit) : ordered).map((c, i) => ({ ...c, id: i }));
    if (!picked.length) return;
    queue = picked;
    total = picked.length;
    firstTry = new Set();
    missed = [];
    deckTitle = name;
    flipped = false;
    step = "drill";
    startTimer();
  }

  function flip() {
    if (step !== "drill" || !card) return;
    flipped = !flipped;
    if (flipped) stopTimer();
  }

  function mark(knew: boolean) {
    const c = card;
    if (!c) return;
    if (knew && !missed.some((m) => m.id === c.id)) firstTry = new Set(firstTry).add(c.id);
    if (!knew && !missed.some((m) => m.id === c.id)) missed = [...missed, c];
    if (sound && knew) playTick();
    queue = afterCard(queue, knew);
    flipped = false;
    if (!queue.length) {
      stopTimer();
      step = "done";
      if (sound) playWin();
      return;
    }
    startTimer();
  }

  function onKey(e: KeyboardEvent) {
    if (step !== "drill") return;
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
    if (e.key === " " || e.key === "Enter") {
      e.preventDefault();
      flip();
    } else if (e.key === "ArrowRight" || e.key === "2") {
      e.preventDefault();
      mark(true);
    } else if (e.key === "ArrowLeft" || e.key === "1") {
      e.preventDefault();
      mark(false);
    }
  }

  async function printSheet() {
    error = "";
    savedPath = "";
    try {
      const cards = mix ? shuffle(deck) : deck.slice();
      const picked = limit > 0 ? cards.slice(0, limit) : cards;
      busy = "Making the sheet…";
      const bytes = await htmlPagesToPdf(drillPages(picked, title), DRILL_CSS, pageSize(paper, "portrait"), {
        onProgress: (done, n) => (busy = done < n ? `Making page ${done + 1} of ${n}…` : "Saving…"),
      });
      busy = "";
      const path = await saveFile(`${title} drill sheet`, "pdf", bytes);
      if (path) savedPath = path;
    } catch (e) {
      error = errorText(e);
    } finally {
      busy = "";
    }
  }
</script>

<svelte:window onkeydown={onKey} />

{#snippet drill(big: boolean)}
  <div class="drill" class:big>
    {#if step === "drill" && card}
      <div class="dhead">
        <span>{deckTitle}</span>
        <span class="count">{known} of {total} done{missed.length ? ` · ${missed.length} to review` : ""}</span>
        {#if seconds && !flipped}<span class="timer" class:low={left <= 2}>{left}</span>{/if}
      </div>
      <button type="button" class="card" class:flipped onclick={flip} aria-label={flipped ? "Show the front" : "Show the answer"}>
        {#key card.id + (flipped ? "b" : "f")}
          <span class="face">
            {#if flipped && card.back}
              <span class="front-small">{card.front}</span>
              <span class="back">{card.back}</span>
            {:else}
              <span class="front">{card.front}</span>
            {/if}
          </span>
        {/key}
      </button>
      <div class="row center">
        <button type="button" class="btn btn-secondary btn-lg again" onclick={() => mark(false)}>↻ Again <kbd>1</kbd></button>
        {#if card.back && !flipped}
          <button type="button" class="btn btn-ghost btn-lg" onclick={flip}>Show answer <kbd>Space</kbd></button>
        {/if}
        <button type="button" class="btn btn-primary btn-lg got" onclick={() => mark(true)}>✓ Got it <kbd>2</kbd></button>
      </div>
    {:else if step === "done"}
      <div class="done">
        <div class="done-big">🎉</div>
        <div class="done-title">All {total} cards done!</div>
        <p class="done-line">Right on the first try: <strong>{firstTry.size} of {total}</strong></p>
        {#if missed.length}
          <p class="done-line">Practice these again:</p>
          <div class="missed">
            {#each missed as m (m.id)}<span>{m.front}{m.back ? ` = ${m.back}` : ""}</span>{/each}
          </div>
        {/if}
        <div class="row center">
          {#if missed.length}<button type="button" class="btn btn-primary btn-lg" onclick={() => begin(missed, `${deckTitle} (review)`)}>Drill the missed ones</button>{/if}
          <button type="button" class="btn btn-secondary btn-lg" onclick={() => begin(deck, title)}>Start over</button>
          {#if !big}<button type="button" class="btn btn-ghost btn-lg" onclick={() => (step = "setup")}>Change the cards</button>{/if}
        </div>
      </div>
    {/if}
  </div>
{/snippet}

<ToolPage title="Flash Card Drill" subtitle="Big cards for math facts, sight words and vocabulary. Mark what the class knows; missed cards come back." wide>
  {#snippet actions()}
    {#if step !== "setup"}
      <button type="button" class="btn btn-primary btn-sm" onclick={() => (presenting = true)}>Show full screen</button>
      <button type="button" class="btn btn-ghost btn-sm" onclick={() => { stopTimer(); step = "setup"; }}>Stop the drill</button>
    {/if}
  {/snippet}

  {#if step === "setup"}
    <div class="surface-card tool-card stack">
      <div class="seg" role="tablist" aria-label="Cards">
        {#each [["math", "Math facts"], ["words", "Sight words"], ["bank", "Question Bank"], ["mine", "My cards"], ...(practiceWords.length ? [["practice", "Hard words"]] : [])] as [id, label] (id)}
          <button type="button" role="tab" aria-selected={source === id} class:on={source === id} onclick={() => (source = id as Source)}>{label}</button>
        {/each}
      </div>

      {#if source === "math"}
        <div class="row">
          <div class="ops" role="radiogroup" aria-label="Operation">
            {#each MATH_OPS as o (o)}<button type="button" role="radio" aria-checked={op === o} class:on={op === o} onclick={() => (op = o)}>{o}</button>{/each}
          </div>
          <label class="row hint">Numbers from <input class="input num" type="number" min="0" max="100" bind:value={from} /> to <input class="input num" type="number" min="0" max="100" bind:value={to} /></label>
          <label class="row hint">Only with
            <select class="input small" bind:value={focus}>
              <option value={-1}>any number</option>
              {#each Array.from({ length: 13 }, (_, i) => i) as n (n)}<option value={n}>{n}</option>{/each}
            </select>
          </label>
        </div>
      {:else if source === "words"}
        <label class="row hint">List
          <select class="input small" bind:value={wordList}>
            {#each SIGHT_WORDS as w (w.id)}<option value={w.id}>{w.label}</option>{/each}
          </select>
        </label>
        <p class="hint">For your own word list (Filipino words, spelling words, vocabulary), use <em>My cards</em>.</p>
      {:else if source === "bank"}
        <QuestionSetPicker note="The question is the front of the card; the right answer is the back." />
      {:else if source === "practice"}
        <p class="hint">{practiceTitle}: {practiceWords.length} {practiceWords.length === 1 ? "word" : "words"} from Reading Check. {practiceWords.join(", ")}</p>
      {:else}
        <label class="field">One card per line. Put the answer after a <kbd>|</kbd> (or leave it out for word cards).
          <textarea class="input" rows="8" bind:value={mine} placeholder={"bahay | house\naso | dog\nThe capital of the Philippines | Manila\nthe\nand"}></textarea>
        </label>
      {/if}

      <div class="row">
        <label class="row hint">Cards
          <select class="input small" value={shownLimit} onchange={(e) => (limit = Number(e.currentTarget.value))}>
            <option value={0}>All ({deck.length})</option>
            {#each [10, 20, 30, 50].filter((n) => n < deck.length) as n (n)}<option value={n}>{n}</option>{/each}
          </select>
        </label>
        <label class="row hint">Time per card
          <select class="input small" bind:value={seconds}>
            {#each [0, 3, 5, 10, 15] as n (n)}<option value={n}>{n ? `${n} seconds` : "No timer"}</option>{/each}
          </select>
        </label>
        <label class="row hint"><input type="checkbox" bind:checked={mix} /> Shuffle</label>
        <label class="row hint"><input type="checkbox" bind:checked={sound} /> Sound</label>
      </div>
      <div class="preview">
        {#each deck.slice(0, 12) as c, i (i)}<span>{c.front}{c.back ? ` → ${c.back}` : ""}</span>{/each}
        {#if deck.length > 12}<span class="more">+{deck.length - 12} more</span>{/if}
        {#if !deck.length}<span class="more">No cards yet.</span>{/if}
      </div>
      <div class="row">
        <button type="button" class="btn btn-primary btn-lg" onclick={() => begin(deck, title)} disabled={!deck.length}>Start the drill</button>
        <span class="spacer"></span>
        <PaperPicker bind:paper showOrientation={false} />
        <button type="button" class="btn btn-secondary" onclick={printSheet} disabled={!deck.length || !!busy}>Print a drill sheet (PDF)</button>
      </div>
      <SavedNotice path={savedPath || null} {error} {busy} />
    </div>
  {:else}
    <div class="surface-card tool-card">
      {@render drill(false)}
    </div>
    <p class="hint">Click the card or press <kbd>Space</kbd> to show the answer · <kbd>2</kbd> or <kbd>→</kbd> Got it · <kbd>1</kbd> or <kbd>←</kbd> Again</p>
  {/if}
</ToolPage>

<Presenter bind:open={presenting}>
  {@render drill(true)}
</Presenter>

<style>
  .stack {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
  }
  .field {
    display: flex;
    flex-direction: column;
    gap: 4px;
    font-weight: 600;
    font-size: var(--text-sm);
  }
  .small {
    width: auto;
  }
  .num {
    width: 5em;
  }
  .center {
    justify-content: center;
  }
  .spacer {
    flex: 1;
  }
  .seg,
  .ops {
    display: inline-flex;
    border-radius: 10px;
    overflow: hidden;
    border: 1px solid var(--border, #cbd5e1);
    align-self: flex-start;
  }
  .seg button,
  .ops button {
    all: unset;
    cursor: pointer;
    padding: 6px 14px;
    font-weight: 600;
  }
  .ops button {
    font-size: 20px;
    padding: 4px 14px;
  }
  .seg button.on,
  .ops button.on {
    background: var(--accent, #1d4ed8);
    color: #fff;
  }
  .preview {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .preview span {
    padding: 4px 10px;
    border-radius: 8px;
    background: var(--surface-2, #f1f5f9);
    font-size: var(--text-sm);
  }
  .preview .more {
    background: none;
    color: var(--text-dim);
  }
  .drill {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
    width: 100%;
  }
  .drill.big {
    max-width: 1500px;
    height: 100%;
    justify-content: center;
  }
  .dhead {
    display: flex;
    align-items: center;
    gap: var(--space-4);
    font-weight: 700;
    color: var(--text-dim);
    font-size: 18px;
  }
  .count {
    margin-left: auto;
  }
  .timer {
    min-width: 60px;
    text-align: center;
    background: #0f172a;
    color: #fff;
    border-radius: 999px;
    padding: 4px 14px;
    font-size: 26px;
    font-variant-numeric: tabular-nums;
  }
  .timer.low {
    background: #b91c1c;
  }
  .card {
    all: unset;
    cursor: pointer;
    display: grid;
    place-items: center;
    min-height: 46vh;
    padding: var(--space-5);
    border-radius: 28px;
    background: #fff;
    color: #0f172a;
    border: 4px solid #1d4ed8;
    box-shadow: 0 10px 0 #1d4ed8;
    text-align: center;
    transition: border-color 0.2s, box-shadow 0.2s;
  }
  .card.flipped {
    border-color: #d97706;
    box-shadow: 0 10px 0 #d97706;
    background: #fffbeb;
  }
  .face {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 12px;
    animation: flip 0.25s ease-out;
  }
  .front {
    font-family: var(--font-display);
    font-weight: 800;
    font-size: clamp(40px, 11vh, 160px);
    line-height: 1.1;
    word-break: break-word;
  }
  .front-small {
    font-size: clamp(20px, 4vh, 48px);
    color: #64748b;
    font-weight: 700;
  }
  .back {
    font-family: var(--font-display);
    font-weight: 800;
    font-size: clamp(40px, 12vh, 180px);
    line-height: 1.1;
    color: #b45309;
    word-break: break-word;
  }
  .big .card {
    min-height: 62vh;
  }
  .again {
    min-width: 180px;
  }
  .got {
    min-width: 180px;
  }
  kbd {
    font-size: 0.75em;
    padding: 1px 6px;
    border-radius: 6px;
    border: 1px solid currentColor;
    opacity: 0.7;
    margin-left: 6px;
  }
  .done {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-3);
    text-align: center;
    padding: var(--space-4) 0;
  }
  .done-big {
    font-size: clamp(48px, 10vh, 120px);
  }
  .done-title {
    font-family: var(--font-display);
    font-size: clamp(28px, 5vh, 60px);
    font-weight: 800;
  }
  .done-line {
    margin: 0;
    font-size: clamp(18px, 2.6vh, 30px);
  }
  .missed {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 8px;
    max-width: 1000px;
  }
  .missed span {
    padding: 6px 14px;
    border-radius: 10px;
    background: #fee2e2;
    font-weight: 700;
    font-size: clamp(16px, 2.4vh, 26px);
  }
  @keyframes flip {
    from {
      transform: rotateX(70deg);
      opacity: 0;
    }
  }
</style>
