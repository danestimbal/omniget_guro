<script lang="ts">
  import { onDestroy, untrack } from "svelte";
  import ToolPage from "#components/teacher-tools/ToolPage.svelte";
  import SavedNotice from "#components/teacher-tools/SavedNotice.svelte";
  import { questionBank } from "$lib/teacher-tools/questions.svelte";
  import { categoriesOf, parseQuestions, SAMPLE_SET_TEXT } from "$lib/teacher-tools/questions";
  import { errorText, openDocument, saveFile } from "$lib/teacher-tools/files";

  let active = $derived(questionBank.active);
  let title = $state("");
  let text = $state("");
  let loadedId = $state("");
  let savedPath = $state<string | null>(null);
  let error = $state("");
  let message = $state("");
  let showHelp = $state(false);

  // Load the chosen set into the editor.
  $effect(() => {
    const set = active;
    if (set && set.id !== loadedId) {
      untrack(() => {
        flush();
        loadedId = set.id;
        title = set.title;
        text = set.text;
        savedPath = null;
        message = "";
      });
    }
  });

  // Save while typing (a moment after the last key).
  let timer: ReturnType<typeof setTimeout> | null = null;
  function flush() {
    if (timer) clearTimeout(timer);
    timer = null;
    if (loadedId) questionBank.update(loadedId, { title, text });
  }
  function changed() {
    if (timer) clearTimeout(timer);
    timer = setTimeout(flush, 400);
  }
  onDestroy(flush);

  let parsed = $derived(parseQuestions(text));
  let cats = $derived(categoriesOf(parsed.questions));
  let mcCount = $derived(parsed.questions.filter((q) => q.choices.length > 1).length);

  function newSet() {
    flush();
    questionBank.add("New questions", "");
  }

  function duplicate() {
    flush();
    questionBank.add(`${title} (copy)`, text);
  }

  function removeSet() {
    if (questionBank.sets.length <= 1) return;
    if (!confirm(`Delete "${title}"? Its questions are removed from this computer.`)) return;
    loadedId = "";
    questionBank.remove(active.id);
  }

  async function addFromFile() {
    message = "";
    error = "";
    try {
      const doc = await openDocument(["txt", "csv", "docx"]);
      if (!doc?.text) return;
      const before = parsed.questions.length;
      text = [text.trimEnd(), doc.text.trim()].filter(Boolean).join("\n");
      changed();
      const added = parseQuestions(text).questions.length - before;
      message = `Added ${added} questions from ${doc.name}.`;
    } catch (e) {
      error = errorText(e);
    }
  }

  async function saveText() {
    error = "";
    try {
      savedPath = await saveFile(title || "Questions", "txt", text);
    } catch (e) {
      error = errorText(e);
    }
  }
</script>

<ToolPage title="Question Bank" subtitle="Write your questions once and play them in the Quiz Board, Category Board, Team Race and Live Quiz." wide>
  {#snippet actions()}
    <a class="btn btn-secondary btn-sm" href="/quiz-board">Play Quiz Board</a>
    <a class="btn btn-secondary btn-sm" href="/category-board">Category Board</a>
    <a class="btn btn-secondary btn-sm" href="/live-quiz">Live Quiz</a>
  {/snippet}

  <div class="bank-layout">
    <aside class="sets surface-card tool-card">
      <div class="sets-head">
        <strong>Question sets</strong>
        <button type="button" class="btn btn-primary btn-sm" onclick={newSet}>New set</button>
      </div>
      <ul class="set-list">
        {#each questionBank.sets as set (set.id)}
          <li>
            <button type="button" class="set-item" class:active={set.id === questionBank.activeId} onclick={() => questionBank.select(set.id)}>
              <span class="set-title">{set.id === loadedId ? title || "Untitled" : set.title}</span>
              <span class="set-count">{parseQuestions(set.id === loadedId ? text : set.text).questions.length}</span>
            </button>
          </li>
        {/each}
      </ul>
    </aside>

    <section class="editor surface-card tool-card">
      <div class="row">
        <label class="field grow">
          <span class="field-label">Title</span>
          <input class="input" bind:value={title} oninput={changed} maxlength="80" placeholder="Grade 5 Science – Matter" />
        </label>
      </div>

      <label class="field">
        <span class="field-label">Questions, one per line</span>
        <textarea class="input questions" bind:value={text} oninput={changed} rows="18" spellcheck="false"
          placeholder={"# Science\nWhat planet is known as the Red Planet? | *Mars | Venus | Jupiter | Mercury\nWhat is 7 × 8? | 56"}></textarea>
      </label>

      <div class="row">
        <button type="button" class="btn btn-secondary btn-sm" onclick={addFromFile}>Add from a file…</button>
        <button type="button" class="btn btn-secondary btn-sm" onclick={saveText} disabled={!text.trim()}>Save as text file</button>
        <button type="button" class="btn btn-ghost btn-sm" onclick={duplicate}>Duplicate</button>
        <button type="button" class="btn btn-ghost btn-sm" onclick={() => (showHelp = !showHelp)}>{showHelp ? "Hide" : "How to write questions"}</button>
        <span class="spacer"></span>
        {#if questionBank.sets.length > 1}
          <button type="button" class="btn btn-destructive btn-sm" onclick={removeSet}>Delete set</button>
        {/if}
      </div>
      {#if message}<p class="hint" role="status">{message}</p>{/if}
      <SavedNotice path={savedPath} {error} />

      {#if showHelp}
        <div class="help">
          <p><strong>Multiple choice:</strong> the question, then the answers, with <code>|</code> between them. Put <code>*</code> before the right answer. Without a <code>*</code>, the first answer is the right one. The games mix the answers up.</p>
          <pre>Which planet is known as the Red Planet? | *Mars | Venus | Jupiter | Mercury</pre>
          <p><strong>Say the answer:</strong> the question and one answer. The class answers out loud, then you show it.</p>
          <pre>What is 7 × 8? | 56</pre>
          <p><strong>Categories</strong> (for the Category Board): a line starting with <code>#</code> names the category for the questions under it.</p>
          <pre># Science</pre>
          <p>Columns pasted from Excel (question in the first column, answers after it) work too. Live Quiz uses only multiple-choice questions with 2 to 4 answers.</p>
          {#if !text.trim()}
            <button type="button" class="btn btn-secondary btn-sm" onclick={() => { text = SAMPLE_SET_TEXT; changed(); }}>Start from the sample questions</button>
          {/if}
        </div>
      {/if}
    </section>

    <aside class="preview surface-card tool-card">
      <strong>{parsed.questions.length} questions</strong>
      <p class="hint">
        {mcCount} multiple choice, {parsed.questions.length - mcCount} say-the-answer{cats.length ? ` · ${cats.length} categories` : ""}
      </p>
      {#if parsed.problems.length}
        <ul class="problems">
          {#each parsed.problems.slice(0, 8) as p (p)}<li class="error-text">{p}</li>{/each}
        </ul>
      {/if}
      <ol class="q-list">
        {#each parsed.questions.slice(0, 60) as q, i (i)}
          <li>
            {#if q.category && (i === 0 || parsed.questions[i - 1].category !== q.category)}
              <div class="q-cat">{q.category}</div>
            {/if}
            <div class="q-q"><span class="q-n">{i + 1}.</span> {q.q}</div>
            <div class="q-a">
              {#each q.choices as c, ci (ci)}
                <span class:right={ci === q.answer}>{c}</span>
              {/each}
            </div>
          </li>
        {/each}
      </ol>
      {#if parsed.questions.length > 60}<p class="hint">…and {parsed.questions.length - 60} more.</p>{/if}
    </aside>
  </div>
</ToolPage>

<style>
  .bank-layout {
    display: grid;
    grid-template-columns: 240px minmax(0, 1fr) 320px;
    gap: var(--space-4);
    align-items: start;
  }
  @media (max-width: 1100px) {
    .bank-layout {
      grid-template-columns: 1fr;
    }
  }
  .sets,
  .editor,
  .preview {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
  }
  .sets-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2);
  }
  .set-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .set-item {
    all: unset;
    box-sizing: border-box;
    width: 100%;
    display: flex;
    justify-content: space-between;
    gap: var(--space-2);
    padding: var(--space-2);
    border-radius: var(--radius-md, 8px);
    cursor: pointer;
    font-size: var(--text-sm);
  }
  .set-item:hover {
    background: var(--hover, rgba(0, 0, 0, 0.05));
  }
  .set-item.active {
    background: var(--accent-soft, rgba(29, 78, 216, 0.12));
    color: var(--accent-text);
    font-weight: 600;
  }
  .set-title {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .set-count {
    color: var(--text-dim);
    font-variant-numeric: tabular-nums;
  }
  .grow {
    flex: 1;
  }
  .questions {
    height: auto;
    min-height: 380px;
    padding: var(--space-2);
    line-height: 1.6;
    font-family: var(--font-mono, ui-monospace, Consolas, monospace);
    font-size: 13px;
    resize: vertical;
    white-space: pre-wrap;
  }
  .spacer {
    flex: 1;
  }
  .help {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    padding: var(--space-3);
    border-radius: var(--radius-md, 8px);
    background: var(--surface-2, rgba(0, 0, 0, 0.04));
    font-size: var(--text-sm);
  }
  .help p {
    margin: 0;
  }
  .help pre {
    margin: 0;
    padding: var(--space-2);
    border-radius: 6px;
    background: var(--bg, #fff);
    white-space: pre-wrap;
    font-size: 12px;
  }
  .problems {
    margin: 0;
    padding-left: 1.2em;
  }
  .q-list {
    list-style: none;
    margin: 0;
    padding: 0;
    max-height: 620px;
    overflow: auto;
    font-size: var(--text-sm);
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }
  .q-cat {
    font-weight: 700;
    color: var(--accent-text);
    margin-top: var(--space-1);
  }
  .q-q {
    font-weight: 600;
  }
  .q-n {
    color: var(--text-dim);
    font-variant-numeric: tabular-nums;
  }
  .q-a {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 10px;
    color: var(--text-dim);
  }
  .q-a .right {
    color: #15803d;
    font-weight: 700;
  }
</style>
