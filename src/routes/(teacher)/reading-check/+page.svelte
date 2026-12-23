<script lang="ts">
  import { onDestroy, untrack } from "svelte";
  import ToolPage from "#components/teacher-tools/ToolPage.svelte";
  import ClassPicker from "#components/teacher-tools/ClassPicker.svelte";
  import SavedNotice from "#components/teacher-tools/SavedNotice.svelte";
  import { classes } from "$lib/teacher-tools/classes.svelte";
  import { clock, csvRow, passageWords, readingResult, type ReadingResult } from "$lib/teacher-tools/reading";
  import { errorText, saveFile } from "$lib/teacher-tools/files";

  type Passage = { id: string; title: string; text: string };
  type Saved = ReadingResult & { learner: string; className: string; passage: string; date: string };

  const PASSAGES_KEY = "gurohub.teacher.reading.passages.v1";
  const RESULTS_KEY = "gurohub.teacher.reading.results.v1";

  function load<T>(key: string, fallback: T): T {
    try {
      return (JSON.parse(localStorage.getItem(key) ?? "null") as T) ?? fallback;
    } catch {
      return fallback;
    }
  }

  const startPassages: Passage[] = load(PASSAGES_KEY, [
      {
        id: "p1",
        title: "Ang Bagong Bag ni Lito",
        text: "May bagong bag si Lito. Kulay asul ito at may larawan ng eroplano. Dinala niya ito sa paaralan. Ipinakita niya ito sa kanyang mga kaklase. Natuwa ang lahat. Inalagaan ni Lito ang kanyang bag araw-araw.",
      },
      {
        id: "p2",
        title: "The Little Garden",
        text: "Mia has a little garden behind her house. She plants tomatoes, eggplants and squash. Every morning she waters the plants. One day she saw a small yellow flower. Soon there was a little green squash. Mia was very happy. She gave the squash to her grandmother.",
      },
  ]);
  let passages = $state<Passage[]>(startPassages);
  let results = $state<Saved[]>(load(RESULTS_KEY, []));
  let passageId = $state(startPassages[0]?.id ?? "");
  let editing = $state(false);
  let editingId = $state<string | null>(null);
  let draftTitle = $state("");
  let draftText = $state("");
  let learner = $state("");
  let fontSize = $state(24);

  let errors = $state<number[]>([]);
  let lastWord = $state<number | null>(null);
  let markingLast = $state(false);
  let running = $state(false);
  let elapsed = $state(0);
  let done = $state(false);
  let savedPath = $state<string | null>(null);
  let error = $state("");

  let startedAt = 0;
  let base = 0;
  let timer: ReturnType<typeof setInterval> | null = null;

  let passage = $derived(passages.find((p) => p.id === passageId) ?? passages[0]);
  let words = $derived(passage ? passageWords(passage.text) : []);
  let wordsRead = $derived(lastWord === null ? words.length : lastWord + 1);
  let errorCount = $derived(errors.filter((i) => i < wordsRead).length);
  let result = $derived(readingResult(wordsRead, errorCount, elapsed / 1000));
  let students = $derived(classes.active.students);

  $effect(() => localStorage.setItem(PASSAGES_KEY, JSON.stringify(passages)));
  $effect(() => localStorage.setItem(RESULTS_KEY, JSON.stringify(results)));

  function resetRun() {
    stop();
    errors = [];
    lastWord = null;
    markingLast = false;
    elapsed = 0;
    done = false;
  }

  // Only a new passage resets the run. untrack keeps this from also reacting to
  // 'running' (which resetRun reads), or Start would switch itself straight off.
  $effect(() => {
    void passageId;
    untrack(resetRun);
  });

  function start() {
    done = false;
    startedAt = performance.now();
    base = elapsed;
    running = true;
    timer = setInterval(() => (elapsed = base + performance.now() - startedAt), 200);
  }

  function stop() {
    if (timer) clearInterval(timer);
    timer = null;
    if (running) elapsed = base + performance.now() - startedAt;
    running = false;
  }

  function finish() {
    stop();
    done = true;
  }

  onDestroy(stop);

  function clickWord(i: number) {
    if (markingLast) {
      lastWord = i;
      markingLast = false;
      return;
    }
    errors = errors.includes(i) ? errors.filter((x) => x !== i) : [...errors, i];
  }

  function saveResult() {
    if (!passage) return;
    results = [
      {
        ...result,
        learner: learner.trim() || "(no name)",
        className: classes.active.name,
        passage: passage.title,
        date: new Date().toISOString().slice(0, 10),
      },
      ...results,
    ];
    resetRun();
    learner = "";
  }

  function editPassage(p?: Passage) {
    editingId = p?.id ?? null;
    draftTitle = p?.title ?? "";
    draftText = p?.text ?? "";
    editing = true;
  }

  function savePassage(asNew: boolean) {
    if (!draftText.trim()) return;
    if (asNew || !editingId) {
      const id = `p${Date.now().toString(36)}`;
      passages = [...passages, { id, title: draftTitle.trim() || "Untitled passage", text: draftText.trim() }];
      passageId = id;
    } else {
      passages = passages.map((p) => (p.id === editingId ? { ...p, title: draftTitle.trim() || p.title, text: draftText.trim() } : p));
    }
    editing = false;
  }

  function deletePassage() {
    if (!passage || passages.length <= 1) return;
    if (!confirm(`Delete the passage "${passage.title}"?`)) return;
    passages = passages.filter((p) => p.id !== passage.id);
    passageId = passages[0].id;
  }

  async function exportCsv() {
    error = "";
    try {
      const head = csvRow(["Date", "Class", "Learner", "Passage", "Words read", "Errors", "Time", "Words per minute", "Words correct per minute", "Accuracy %", "Level"]);
      const rows = results.map((r) => csvRow([r.date, r.className, r.learner, r.passage, r.wordsRead, r.errors, clock(r.seconds), r.wpm, r.wcpm, r.accuracy, r.level]));
      savedPath = await saveFile("Reading check results", "csv", "\uFEFF" + [head, ...rows].join("\r\n"));
    } catch (e) {
      error = errorText(e);
    }
  }
</script>

<ToolPage title="Reading Check" subtitle="Time a learner reading a passage and click each word they miss. You get words per minute, accuracy and the Phil-IRI reading level." wide>
  {#snippet actions()}
    <ClassPicker compact />
  {/snippet}

  <section class="surface-card tool-card row">
    <label class="hint row">Passage
      <select class="input" bind:value={passageId} disabled={running}>
        {#each passages as p (p.id)}<option value={p.id}>{p.title}</option>{/each}
      </select>
    </label>
    <button type="button" class="btn btn-ghost btn-sm" onclick={() => editPassage(passage)} disabled={running}>Edit</button>
    <button type="button" class="btn btn-ghost btn-sm" onclick={() => editPassage()} disabled={running}>New passage</button>
    {#if passages.length > 1}<button type="button" class="btn btn-ghost btn-sm" onclick={deletePassage} disabled={running}>Delete</button>{/if}
    <span class="spacer"></span>
    <label class="hint row">Learner
      <input class="input" list="rc-learners" bind:value={learner} placeholder="Type or pick a name" />
      <datalist id="rc-learners">{#each students as s (s)}<option value={s}></option>{/each}</datalist>
    </label>
    <label class="hint row">Text size <input type="range" min="16" max="40" step="2" bind:value={fontSize} /></label>
  </section>

  {#if editing}
    <section class="surface-card tool-card stack">
      <label class="field"><span class="field-label">Title</span><input class="input" bind:value={draftTitle} /></label>
      <label class="field"><span class="field-label">Passage</span><textarea class="input area" rows="8" bind:value={draftText}></textarea>
        <span class="field-hint">{passageWords(draftText).length} words</span></label>
      <div class="row">
        <button type="button" class="btn btn-primary btn-sm" onclick={() => savePassage(false)}>Save</button>
        {#if editingId}<button type="button" class="btn btn-secondary btn-sm" onclick={() => savePassage(true)}>Save as a new passage</button>{/if}
        <button type="button" class="btn btn-ghost btn-sm" onclick={() => (editing = false)}>Cancel</button>
      </div>
    </section>
  {/if}

  <div class="rc-layout">
    <section class="surface-card tool-card">
      <div class="passage" style:font-size="{fontSize}px">
        {#each words as w, i (i)}
          <button
            type="button"
            class="word"
            class:miss={errors.includes(i)}
            class:after={lastWord !== null && i > lastWord}
            class:last={lastWord === i}
            onclick={() => clickWord(i)}
          >{w}</button>{" "}
        {/each}
      </div>
      <p class="hint">Click a word the learner misreads, skips or needs help with. Click it again to undo.</p>
    </section>

    <aside class="surface-card tool-card side">
      <div class="time" class:running>{clock(elapsed / 1000)}</div>
      <div class="row">
        {#if running}
          <button type="button" class="btn btn-primary" onclick={finish}>Stop</button>
        {:else if !done}
          <button type="button" class="btn btn-primary" onclick={start} disabled={!words.length}>{elapsed ? "Continue" : "Start"}</button>
        {/if}
        <button type="button" class="btn btn-secondary" onclick={resetRun}>Reset</button>
      </div>
      <button type="button" class="btn btn-ghost btn-sm" class:on={markingLast} onclick={() => (markingLast = !markingLast)}>
        {markingLast ? "Now click the last word read" : lastWord === null ? "Learner stopped early?" : "Change the last word read"}
      </button>

      <dl class="stats">
        <dt>Words read</dt><dd>{result.wordsRead} of {words.length}</dd>
        <dt>Errors</dt><dd>{result.errors}</dd>
        <dt>Words per minute</dt><dd>{elapsed ? result.wpm : "–"}</dd>
        <dt>Correct per minute</dt><dd>{elapsed ? result.wcpm : "–"}</dd>
        <dt>Accuracy</dt><dd>{result.accuracy}%</dd>
        <dt>Level</dt><dd class="level level-{result.level.toLowerCase()}">{result.level}</dd>
      </dl>
      <p class="hint">Levels: Independent 97–100%, Instructional 90–96%, Frustration 89% and below.</p>
      <button type="button" class="btn btn-primary" onclick={saveResult} disabled={!done || !elapsed}>Save result</button>
    </aside>
  </div>

  <section class="surface-card tool-card">
    <div class="row head">
      <h2>Saved results ({results.length})</h2>
      <span class="spacer"></span>
      <button type="button" class="btn btn-secondary btn-sm" onclick={exportCsv} disabled={!results.length}>Save as CSV (Excel)</button>
      {#if results.length}<button type="button" class="btn btn-ghost btn-sm" onclick={() => confirm("Delete all saved results?") && (results = [])}>Clear</button>{/if}
    </div>
    <SavedNotice path={savedPath} {error} />
    {#if results.length}
      <div class="table-wrap">
        <table class="results">
          <thead><tr><th>Date</th><th>Learner</th><th>Class</th><th>Passage</th><th>Time</th><th>WPM</th><th>WCPM</th><th>Accuracy</th><th>Level</th><th></th></tr></thead>
          <tbody>
            {#each results as r, i (i)}
              <tr>
                <td>{r.date}</td><td>{r.learner}</td><td>{r.className}</td><td>{r.passage}</td><td>{clock(r.seconds)}</td>
                <td>{r.wpm}</td><td>{r.wcpm}</td><td>{r.accuracy}%</td><td class="level level-{r.level.toLowerCase()}">{r.level}</td>
                <td><button type="button" class="btn btn-ghost btn-sm" onclick={() => (results = results.filter((_, j) => j !== i))} aria-label="Delete this result">✕</button></td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    {:else}
      <p class="hint">Results you save appear here. They stay on this computer.</p>
    {/if}
  </section>
</ToolPage>

<style>
  .spacer {
    flex: 1;
  }
  .stack {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
  }
  .area {
    height: auto;
    padding: var(--space-2);
    line-height: 1.5;
    resize: vertical;
  }
  .rc-layout {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 280px;
    gap: var(--space-4);
    align-items: start;
  }
  @media (max-width: 900px) {
    .rc-layout {
      grid-template-columns: 1fr;
    }
  }
  .passage {
    line-height: 1.9;
    margin-bottom: var(--space-3);
  }
  .word {
    display: inline;
    padding: 1px 3px;
    border: 0;
    border-radius: 6px;
    background: none;
    color: var(--text);
    font: inherit;
    cursor: pointer;
  }
  .word:hover {
    background: var(--fill-1, rgba(0, 0, 0, 0.05));
  }
  .word.miss {
    background: color-mix(in srgb, var(--danger, #dc2626) 22%, transparent);
    text-decoration: line-through;
    text-decoration-color: var(--danger, #dc2626);
  }
  .word.after {
    opacity: 0.35;
  }
  .word.last {
    box-shadow: inset 0 -3px 0 var(--brand-amber, #d97706);
  }
  .side {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
  }
  .time {
    font-family: var(--font-display);
    font-variant-numeric: tabular-nums;
    font-size: 56px;
    font-weight: 700;
    text-align: center;
    color: var(--text-dim);
  }
  .time.running {
    color: var(--accent-text);
  }
  .on {
    background: color-mix(in srgb, var(--brand-amber, #d97706) 20%, transparent);
  }
  .stats {
    display: grid;
    grid-template-columns: 1fr auto;
    gap: 6px var(--space-3);
    margin: 0;
  }
  .stats dt {
    color: var(--text-dim);
    font-size: var(--text-sm);
  }
  .stats dd {
    margin: 0;
    font-weight: 700;
    text-align: right;
  }
  .level-independent {
    color: #16a34a;
  }
  .level-instructional {
    color: var(--brand-amber, #d97706);
  }
  .level-frustration {
    color: var(--danger, #dc2626);
  }
  .head h2 {
    margin: 0;
    font-size: var(--text-lg);
  }
  .table-wrap {
    overflow: auto;
    margin-top: var(--space-3);
  }
  .results {
    width: 100%;
    border-collapse: collapse;
    font-size: var(--text-sm);
  }
  .results th,
  .results td {
    text-align: left;
    padding: 6px 8px;
    border-bottom: 1px solid var(--fill-2, rgba(0, 0, 0, 0.08));
  }
  .results th {
    color: var(--text-dim);
    font-weight: 600;
  }
</style>
