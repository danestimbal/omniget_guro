<script lang="ts">
  import { onDestroy, untrack } from "svelte";
  import { goto } from "$app/navigation";
  import ToolPage from "#components/teacher-tools/ToolPage.svelte";
  import ClassPicker from "#components/teacher-tools/ClassPicker.svelte";
  import SavedNotice from "#components/teacher-tools/SavedNotice.svelte";
  import WcpmChart from "#components/teacher-tools/WcpmChart.svelte";
  import { classes } from "$lib/teacher-tools/classes.svelte";
  import {
    MISCUES,
    classSummary,
    clock,
    csvRow,
    errorTotal,
    guessLanguage,
    hardWords,
    learnerHistory,
    miscueCounts,
    miscueInfo,
    passageWords,
    readingResult,
    suggestMiscues,
    upgradeRecord,
    type Insertion,
    type Marks,
    type Miscue,
    type ReadingRecord,
    type Suggestion,
  } from "$lib/teacher-tools/reading";
  import {
    asrStatus,
    clearAudio,
    deleteAudio,
    installAsr,
    loadAudio,
    saveAudio,
    startRecording,
    transcribe,
    type AsrStatus,
    type Recorder,
  } from "$lib/teacher-tools/reading-audio";
  import { errorText, saveFile } from "$lib/teacher-tools/files";

  type Passage = { id: string; title: string; text: string; lang?: "fil" | "en" };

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
  let results = $state<ReadingRecord[]>(load<ReadingRecord[]>(RESULTS_KEY, []).map(upgradeRecord));
  let tab = $state<"check" | "progress">("check");
  let passageId = $state(startPassages[0]?.id ?? "");
  let editing = $state(false);
  let editingId = $state<string | null>(null);
  let draftTitle = $state("");
  let draftText = $state("");
  let learner = $state("");
  let fontSize = $state(24);

  // The reading being checked.
  let marks = $state<Marks>({});
  let insertions = $state<Insertion[]>([]);
  let lastWord = $state<number | null>(null);
  let markingLast = $state(false);
  let picker = $state<number | null>(null);
  let insertText = $state("");
  let running = $state(false);
  let elapsed = $state(0);
  let done = $state(false);
  let savedPath = $state<string | null>(null);
  let error = $state("");

  // Recording and speech recognition.
  let record = $state(true);
  let recorder: Recorder | null = null;
  let recording = $state(false);
  let audio = $state<Blob | null>(null);
  let audioUrl = $state("");
  let micNote = $state("");
  let asr = $state<AsrStatus | null>(null);
  let installing = $state<number | null>(null);
  let checking = $state(false);
  let suggestion = $state<Suggestion | null>(null);
  let asrNote = $state("");

  // Saved results playback and progress.
  let playingId = $state<string | null>(null);
  let playUrl = $state("");
  let progressLearner = $state("");

  let startedAt = 0;
  let base = 0;
  let timer: ReturnType<typeof setInterval> | null = null;

  let passage = $derived(passages.find((p) => p.id === passageId) ?? passages[0]);
  let lang = $derived<"fil" | "en">(passage?.lang ?? guessLanguage(passage?.text ?? ""));
  let words = $derived(passage ? passageWords(passage.text) : []);
  let wordsRead = $derived(lastWord === null ? words.length : lastWord + 1);
  let counts = $derived(miscueCounts(marks, insertions, wordsRead));
  let errorCount = $derived(errorTotal(counts));
  let result = $derived(readingResult(wordsRead, errorCount, elapsed / 1000));
  let students = $derived(classes.active.students);
  let pendingCount = $derived(
    suggestion ? Object.keys(suggestion.marks).length + suggestion.insertions.length + (suggestion.lastWord !== null ? 1 : 0) : 0,
  );

  // Progress.
  let className = $derived(classes.active.name);
  let summary = $derived(classSummary(results, className));
  let history = $derived(progressLearner ? learnerHistory(results, progressLearner, className) : []);
  let hard = $derived(hardWords(history));
  let totals = $derived(
    MISCUES.map((m) => ({ ...m, n: history.reduce((s, r) => s + (r.miscues[m.id] ?? 0), 0) })).filter((m) => m.n > 0),
  );

  $effect(() => localStorage.setItem(PASSAGES_KEY, JSON.stringify(passages)));
  $effect(() => localStorage.setItem(RESULTS_KEY, JSON.stringify(results)));
  $effect(() => {
    if (!summary.length) progressLearner = "";
    else if (!summary.some((s) => s.learner === progressLearner)) progressLearner = summary[0].learner;
  });

  function setAudio(blob: Blob | null) {
    if (audioUrl) URL.revokeObjectURL(audioUrl);
    audio = blob;
    audioUrl = blob ? URL.createObjectURL(blob) : "";
  }

  function resetRun() {
    stopTimer();
    recorder?.cancel();
    recorder = null;
    recording = false;
    setAudio(null);
    marks = {};
    insertions = [];
    lastWord = null;
    markingLast = false;
    picker = null;
    elapsed = 0;
    done = false;
    suggestion = null;
    asrNote = "";
    micNote = "";
  }

  // Only a new passage resets the run. untrack keeps this from also reacting to
  // 'running' (which resetRun reads), or Start would switch itself straight off.
  $effect(() => {
    void passageId;
    untrack(resetRun);
  });

  async function start() {
    done = false;
    micNote = "";
    // A recording covers one reading from start to stop; "Continue" keeps timing only.
    if (record && !recorder && !audio && !elapsed) {
      try {
        recorder = await startRecording();
        recording = true;
      } catch {
        recorder = null;
        micNote = "No microphone, or it is blocked. The timer runs without a recording.";
      }
    }
    startedAt = performance.now();
    base = elapsed;
    running = true;
    timer = setInterval(() => (elapsed = base + performance.now() - startedAt), 200);
  }

  function stopTimer() {
    if (timer) clearInterval(timer);
    timer = null;
    if (running) elapsed = base + performance.now() - startedAt;
    running = false;
  }

  async function finish() {
    stopTimer();
    done = true;
    if (recorder) {
      const r = recorder;
      recorder = null;
      recording = false;
      setAudio(await r.stop());
      void refreshAsr();
    }
  }

  onDestroy(() => {
    stopTimer();
    recorder?.cancel();
    if (audioUrl) URL.revokeObjectURL(audioUrl);
    if (playUrl) URL.revokeObjectURL(playUrl);
  });

  async function refreshAsr() {
    try {
      asr = await asrStatus();
    } catch {
      asr = null;
    }
  }

  async function checkWithAsr() {
    if (!audio || !asr) return;
    asrNote = "";
    try {
      if (!asr.ready) {
        installing = 0;
        await installAsr(asr.model, (f) => (installing = f));
        installing = null;
        await refreshAsr();
      }
      checking = true;
      const heard = await transcribe(audio, lang, elapsed);
      const s = suggestMiscues(words, heard);
      if (!s.matched) {
        asrNote = "The recording didn't match the passage. Check that the right passage is picked, or mark the words yourself.";
        suggestion = null;
      } else {
        // Skip suggestions the teacher already marked the same way.
        for (const [i, m] of Object.entries(s.marks)) if (marks[Number(i)] === m.type) delete s.marks[Number(i)];
        if (s.lastWord === lastWord) s.lastWord = null;
        suggestion = s;
        if (!Object.keys(s.marks).length && !s.insertions.length && s.lastWord === null) {
          asrNote = "No miscues found. Listen to the recording to be sure.";
        }
      }
    } catch (e) {
      const msg = errorText(e);
      asrNote = msg.includes("BUSY")
        ? "Speech recognition is already downloading. Try again in a moment."
        : `Speech recognition failed: ${msg}`;
    } finally {
      installing = null;
      checking = false;
    }
  }

  function acceptAll() {
    if (!suggestion) return;
    const next = { ...marks };
    for (const [i, m] of Object.entries(suggestion.marks)) next[Number(i)] = m.type;
    marks = next;
    insertions = [...insertions, ...suggestion.insertions];
    if (suggestion.lastWord !== null) lastWord = suggestion.lastWord;
    suggestion = null;
  }

  function dropSuggestion(i: number) {
    if (!suggestion) return;
    const rest = { ...suggestion.marks };
    delete rest[i];
    suggestion = { ...suggestion, marks: rest };
  }

  function useSuggestedLast() {
    if (!suggestion || suggestion.lastWord === null) return;
    lastWord = suggestion.lastWord;
    suggestion = { ...suggestion, lastWord: null };
  }

  function clickWord(i: number) {
    if (markingLast) {
      lastWord = i;
      markingLast = false;
      if (suggestion) suggestion = { ...suggestion, lastWord: null };
      return;
    }
    insertText = "";
    picker = picker === i ? null : i;
  }

  function setMark(i: number, type: Miscue | null) {
    const next = { ...marks };
    if (type) next[i] = type;
    else delete next[i];
    marks = next;
    dropSuggestion(i);
    picker = null;
  }

  function addInsertion(after: number) {
    const text = insertText.trim();
    if (!text) return;
    insertions = [...insertions, { after, text }];
    insertText = "";
    picker = null;
  }

  const insertionsAfter = (i: number) => insertions.filter((x) => x.after === i);
  const pendingAfter = (i: number) => suggestion?.insertions.filter((x) => x.after === i) ?? [];

  function removeInsertion(x: Insertion) {
    insertions = insertions.filter((y) => y !== x);
  }

  function acceptInsertion(x: Insertion) {
    if (!suggestion) return;
    insertions = [...insertions, x];
    suggestion = { ...suggestion, insertions: suggestion.insertions.filter((y) => y !== x) };
  }

  function dropPendingInsertion(x: Insertion) {
    if (!suggestion) return;
    suggestion = { ...suggestion, insertions: suggestion.insertions.filter((y) => y !== x) };
  }

  async function saveResult() {
    if (!passage) return;
    const id = `r${Date.now().toString(36)}`;
    const missed = Object.entries(marks)
      .filter(([i, type]) => Number(i) < wordsRead && miscueInfo(type).counts)
      .map(([i]) => words[Number(i)]);
    let hasAudio = false;
    if (audio) {
      try {
        await saveAudio(id, audio);
        hasAudio = true;
      } catch {
        // The result is still saved, without the recording.
      }
    }
    results = [
      {
        ...result,
        id,
        learner: learner.trim() || "(no name)",
        className: classes.active.name,
        passage: passage.title,
        date: new Date().toISOString().slice(0, 10),
        miscues: counts,
        missed,
        hasAudio,
      },
      ...results,
    ];
    resetRun();
    learner = "";
  }

  async function play(r: ReadingRecord) {
    if (playUrl) URL.revokeObjectURL(playUrl);
    playUrl = "";
    if (playingId === r.id) {
      playingId = null;
      return;
    }
    const blob = await loadAudio(r.id).catch(() => undefined);
    if (!blob) {
      error = "This recording is no longer on this computer.";
      playingId = null;
      return;
    }
    error = "";
    playingId = r.id;
    playUrl = URL.createObjectURL(blob);
  }

  function deleteResult(r: ReadingRecord) {
    results = results.filter((x) => x.id !== r.id);
    if (r.hasAudio) void deleteAudio(r.id).catch(() => {});
    if (playingId === r.id) playingId = null;
  }

  function clearResults() {
    if (!confirm("Delete all saved results and their recordings?")) return;
    results = [];
    playingId = null;
    void clearAudio().catch(() => {});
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
      passages = passages.map((p) =>
        p.id === editingId ? { ...p, title: draftTitle.trim() || p.title, text: draftText.trim() } : p,
      );
    }
    editing = false;
  }

  function setLang(value: "fil" | "en") {
    if (!passage) return;
    const id = passage.id;
    passages = passages.map((p) => (p.id === id ? { ...p, lang: value } : p));
  }

  function deletePassage() {
    if (!passage || passages.length <= 1) return;
    if (!confirm(`Delete the passage "${passage.title}"?`)) return;
    const id = passage.id;
    passages = passages.filter((p) => p.id !== id);
    passageId = passages[0].id;
  }

  const miscueText = (r: ReadingRecord) =>
    MISCUES.filter((m) => r.miscues[m.id])
      .map((m) => `${m.short} ${r.miscues[m.id]}`)
      .join(" · ");

  async function exportCsv() {
    error = "";
    try {
      const head = csvRow([
        "Date", "Class", "Learner", "Passage", "Words read", "Errors", "Time", "Words per minute",
        "Words correct per minute", "Accuracy %", "Level", ...MISCUES.map((m) => m.label), "Missed words",
      ]);
      const rows = results.map((r) =>
        csvRow([
          r.date, r.className, r.learner, r.passage, r.wordsRead, r.errors, clock(r.seconds), r.wpm, r.wcpm,
          r.accuracy, r.level, ...MISCUES.map((m) => r.miscues[m.id] ?? 0), r.missed.join(" "),
        ]),
      );
      savedPath = await saveFile("Reading check results", "csv", "\uFEFF" + [head, ...rows].join("\r\n"));
    } catch (e) {
      error = errorText(e);
    }
  }

  function practice() {
    const list = hard.map((h) => h.word);
    if (!list.length) return;
    const title = `Hard words: ${progressLearner}`;
    void goto(`/flash-cards?practice=${encodeURIComponent(list.join("\n"))}&title=${encodeURIComponent(title)}`);
  }

  const mb = (bytes: number) => Math.round(bytes / 1_000_000);
  const changeText = (n: number | null) => (n === null ? "–" : n > 0 ? `▲ ${n}` : n < 0 ? `▼ ${-n}` : "0");
</script>

<ToolPage
  title="Reading Check"
  subtitle="Record a learner reading a passage and mark each miscue. Speech recognition on this computer can suggest the marks; you check them. You get words correct per minute, accuracy, the Phil-IRI level and progress over time."
  wide
>
  {#snippet actions()}
    <ClassPicker compact />
  {/snippet}

  <div class="segmented tabs" role="tablist" aria-label="Reading Check">
    <button type="button" class="segmented-btn" class:active={tab === "check"} role="tab" aria-selected={tab === "check"} onclick={() => (tab = "check")}>Check a reading</button>
    <button type="button" class="segmented-btn" class:active={tab === "progress"} role="tab" aria-selected={tab === "progress"} onclick={() => (tab = "progress")}>Progress</button>
  </div>

  {#if tab === "check"}
    <section class="surface-card tool-card row">
      <label class="hint row">Passage
        <select class="input" bind:value={passageId} disabled={running}>
          {#each passages as p (p.id)}<option value={p.id}>{p.title}</option>{/each}
        </select>
      </label>
      <button type="button" class="btn btn-ghost btn-sm" onclick={() => editPassage(passage)} disabled={running}>Edit</button>
      <button type="button" class="btn btn-ghost btn-sm" onclick={() => editPassage()} disabled={running}>New passage</button>
      {#if passages.length > 1}<button type="button" class="btn btn-ghost btn-sm" onclick={deletePassage} disabled={running}>Delete</button>{/if}
      <label class="hint row">Language
        <select class="input" value={lang} onchange={(e) => setLang(e.currentTarget.value as "fil" | "en")} disabled={running}>
          <option value="fil">Filipino</option>
          <option value="en">English</option>
        </select>
      </label>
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
        {#if suggestion && pendingCount}
          <div class="suggest-bar">
            <span>Speech recognition suggests <strong>{pendingCount}</strong> {pendingCount === 1 ? "mark" : "marks"} (dashed outline). Listen, then accept them or click a word to change it.</span>
            <span class="spacer"></span>
            <button type="button" class="btn btn-primary btn-sm" onclick={acceptAll}>Accept all</button>
            <button type="button" class="btn btn-ghost btn-sm" onclick={() => (suggestion = null)}>Dismiss</button>
          </div>
        {/if}
        <div class="passage" style:font-size="{fontSize}px">
          {#snippet inserted(after: number)}
            {#each insertionsAfter(after) as x, k (k)}<button type="button" class="ins" title="Inserted word (click to remove)" onclick={() => removeInsertion(x)}>^{x.text}</button>{/each}
            {#each pendingAfter(after) as x, k (k)}<span class="ins pending">^{x.text}<button type="button" onclick={() => acceptInsertion(x)} title="Accept" aria-label="Accept inserted word">✓</button><button type="button" onclick={() => dropPendingInsertion(x)} title="Dismiss" aria-label="Dismiss inserted word">✕</button></span>{/each}
          {/snippet}
          {@render inserted(-1)}
          {#each words as w, i (i)}
            {@const mark = marks[i]}
            {@const sug = suggestion?.marks[i]}
            <span class="wrap">
              <button
                type="button"
                class="word mk-{mark ?? 'none'}"
                class:counted={!!mark && miscueInfo(mark).counts}
                class:sug={!!sug}
                class:unsure={sug?.unsure}
                class:after={lastWord !== null && i > lastWord}
                class:last={lastWord === i}
                class:sug-last={suggestion?.lastWord === i}
                onclick={() => clickWord(i)}
              >{w}{#if mark}<sup>{miscueInfo(mark).short}</sup>{:else if sug}<sup class="sug-tag">{miscueInfo(sug.type).short}?</sup>{/if}</button>
              {#if picker === i}
                <div class="picker" role="dialog" aria-label="Mark {w}">
                  {#if sug}
                    <div class="pick-sug">
                      <span>Suggested: <strong>{miscueInfo(sug.type).label}</strong>{#if sug.heard}{" "}(heard “{sug.heard}”){/if}</span>
                      <div class="row">
                        <button type="button" class="btn btn-primary btn-sm" onclick={() => setMark(i, sug.type)}>Accept</button>
                        <button type="button" class="btn btn-ghost btn-sm" onclick={() => { dropSuggestion(i); picker = null; }}>Not a miscue</button>
                      </div>
                    </div>
                  {/if}
                  <div class="pick-list">
                    {#each MISCUES.filter((m) => m.id !== "insertion") as m (m.id)}
                      <button type="button" class:on={mark === m.id} title={m.hint} onclick={() => setMark(i, m.id)}><b>{m.short}</b> {m.label}</button>
                    {/each}
                    {#if mark}<button type="button" onclick={() => setMark(i, null)}><b>✓</b> Read correctly</button>{/if}
                  </div>
                  <form class="row pick-ins" onsubmit={(e) => { e.preventDefault(); addInsertion(i); }}>
                    <input class="input" bind:value={insertText} placeholder="Word added after this" />
                    <button type="submit" class="btn btn-secondary btn-sm" disabled={!insertText.trim()}>Add</button>
                  </form>
                  <button type="button" class="btn btn-ghost btn-sm" onclick={() => (picker = null)}>Close</button>
                </div>
              {/if}
            </span>
            {@render inserted(i)}
          {/each}
        </div>
        <p class="hint">Click a word to mark a miscue or to add a word the learner inserted. Self-corrections are noted but not counted as errors.</p>
        {#if suggestion && suggestion.lastWord !== null}
          <p class="hint">The recording seems to stop at “{words[suggestion.lastWord]}” (blue underline). <button type="button" class="link" onclick={useSuggestedLast}>Use it as the last word read</button></p>
        {/if}
      </section>

      <aside class="surface-card tool-card side">
        <div class="time" class:running>{clock(elapsed / 1000)}</div>
        {#if recording}<div class="rec"><span class="rec-dot"></span> Recording</div>{/if}
        <div class="row center">
          {#if running}
            <button type="button" class="btn btn-primary" onclick={finish}>Stop</button>
          {:else if !done}
            <button type="button" class="btn btn-primary" onclick={start} disabled={!words.length}>{elapsed ? "Continue" : "Start"}</button>
          {/if}
          <button type="button" class="btn btn-secondary" onclick={resetRun}>Reset</button>
        </div>
        {#if !running && !done && !elapsed}
          <label class="hint row center"><input type="checkbox" bind:checked={record} /> Record the reading</label>
        {/if}
        {#if micNote}<p class="hint warn">{micNote}</p>{/if}
        <button type="button" class="btn btn-ghost btn-sm" class:on={markingLast} onclick={() => (markingLast = !markingLast)}>
          {markingLast ? "Now click the last word read" : lastWord === null ? "Learner stopped early?" : "Change the last word read"}
        </button>

        {#if done && audioUrl}
          <div class="listen">
            <audio controls src={audioUrl}></audio>
            {#if asr && !asr.available}
              <p class="hint">Speech recognition isn't available on this computer. Mark the words while you listen.</p>
            {:else if installing !== null}
              <div class="bar"><span style:width="{Math.round(installing * 100)}%"></span></div>
              <p class="hint">Downloading speech recognition… {Math.round(installing * 100)}% (once; after that it works offline)</p>
            {:else if checking}
              <p class="hint">Listening to the recording…</p>
            {:else}
              <button type="button" class="btn btn-secondary btn-sm" onclick={checkWithAsr} disabled={!asr}>
                {asr && !asr.ready ? `Suggest marks (downloads about ${mb(asr.model_bytes)} MB once)` : "Suggest marks with speech recognition"}
              </button>
            {/if}
            {#if asrNote}<p class="hint">{asrNote}</p>{/if}
          </div>
        {/if}

        <dl class="stats">
          <dt>Words read</dt><dd>{result.wordsRead} of {words.length}</dd>
          <dt>Errors</dt><dd>{result.errors}</dd>
          <dt>Words per minute</dt><dd>{elapsed ? result.wpm : "–"}</dd>
          <dt>Correct per minute</dt><dd>{elapsed ? result.wcpm : "–"}</dd>
          <dt>Accuracy</dt><dd>{result.accuracy}%</dd>
          <dt>Level</dt><dd class="level-{result.level.toLowerCase()}">{result.level}</dd>
        </dl>
        {#if MISCUES.some((m) => counts[m.id])}
          <div class="chips">
            {#each MISCUES.filter((m) => counts[m.id]) as m (m.id)}<span class="chip" title={m.label}>{m.short} {m.label} · {counts[m.id]}</span>{/each}
          </div>
        {/if}
        <p class="hint">Levels: Independent 97–100%, Instructional 90–96%, Frustration 89% and below.</p>
        <button type="button" class="btn btn-primary" onclick={saveResult} disabled={!done || !elapsed}>Save result</button>
      </aside>
    </div>

    <section class="surface-card tool-card">
      <div class="row head">
        <h2>Saved results ({results.length})</h2>
        <span class="spacer"></span>
        <button type="button" class="btn btn-secondary btn-sm" onclick={exportCsv} disabled={!results.length}>Save as CSV (Excel)</button>
        {#if results.length}<button type="button" class="btn btn-ghost btn-sm" onclick={clearResults}>Clear</button>{/if}
      </div>
      <SavedNotice path={savedPath} {error} />
      {#if playingId && playUrl}<audio class="player" controls autoplay src={playUrl}></audio>{/if}
      {#if results.length}
        <div class="table-wrap">
          <table class="results">
            <thead><tr><th>Date</th><th>Learner</th><th>Class</th><th>Passage</th><th>Time</th><th>WCPM</th><th>Accuracy</th><th>Level</th><th>Miscues</th><th></th></tr></thead>
            <tbody>
              {#each results as r (r.id)}
                <tr>
                  <td>{r.date}</td><td>{r.learner}</td><td>{r.className}</td><td>{r.passage}</td><td>{clock(r.seconds)}</td>
                  <td>{r.wcpm}</td><td>{r.accuracy}%</td><td class="level-{r.level.toLowerCase()}">{r.level}</td>
                  <td class="dim">{miscueText(r) || "–"}</td>
                  <td class="actions">
                    {#if r.hasAudio}<button type="button" class="btn btn-ghost btn-sm" onclick={() => play(r)}>{playingId === r.id ? "Stop" : "Listen"}</button>{/if}
                    <button type="button" class="btn btn-ghost btn-sm" onclick={() => deleteResult(r)} aria-label="Delete this result">✕</button>
                  </td>
                </tr>
              {/each}
            </tbody>
          </table>
        </div>
      {:else}
        <p class="hint">Results and recordings you save appear here. They stay on this computer.</p>
      {/if}
    </section>
  {:else if !summary.length}
    <section class="surface-card tool-card">
      <p class="hint">No saved readings for {className} yet. Check a reading and save it, and each learner's progress shows here.</p>
    </section>
  {:else}
    <section class="surface-card tool-card">
      <h2 class="h2">{className}: latest readings</h2>
      <div class="table-wrap">
        <table class="results">
          <thead><tr><th>Learner</th><th>Readings</th><th>Last</th><th>WCPM</th><th>Change</th><th>Accuracy</th><th>Level</th></tr></thead>
          <tbody>
            {#each summary as s (s.learner)}
              <tr class:sel={s.learner === progressLearner}>
                <td><button type="button" class="link" onclick={() => (progressLearner = s.learner)}>{s.learner}</button></td>
                <td>{s.readings}</td><td>{s.latest.date}</td><td>{s.latest.wcpm}</td>
                <td class:up={(s.wcpmChange ?? 0) > 0} class:down={(s.wcpmChange ?? 0) < 0}>{changeText(s.wcpmChange)}</td>
                <td>{s.latest.accuracy}%</td><td class="level-{s.latest.level.toLowerCase()}">{s.latest.level}</td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    </section>

    {#if progressLearner}
      <div class="progress-grid">
        <section class="surface-card tool-card">
          <div class="row head">
            <h2 class="h2">{progressLearner}</h2>
            <span class="spacer"></span>
            <select class="input" bind:value={progressLearner} aria-label="Learner">
              {#each summary as s (s.learner)}<option value={s.learner}>{s.learner}</option>{/each}
            </select>
          </div>
          <p class="hint">Words correct per minute, by reading</p>
          <WcpmChart points={history.map((r) => ({ date: r.date, wcpm: r.wcpm, accuracy: r.accuracy, level: r.level, passage: r.passage }))} />
          <div class="table-wrap">
            <table class="results">
              <thead><tr><th>Date</th><th>Passage</th><th>WCPM</th><th>Accuracy</th><th>Level</th><th>Miscues</th></tr></thead>
              <tbody>
                {#each [...history].reverse() as r (r.id)}
                  <tr><td>{r.date}</td><td>{r.passage}</td><td>{r.wcpm}</td><td>{r.accuracy}%</td><td class="level-{r.level.toLowerCase()}">{r.level}</td><td class="dim">{miscueText(r) || "–"}</td></tr>
                {/each}
              </tbody>
            </table>
          </div>
        </section>

        <aside class="surface-card tool-card side">
          <h2 class="h2">Words to practice</h2>
          {#if hard.length}
            <div class="chips">
              {#each hard as h (h.word)}<span class="chip">{h.word}{#if h.count > 1} ×{h.count}{/if}</span>{/each}
            </div>
            <button type="button" class="btn btn-primary btn-sm" onclick={practice}>Practice in Flash Card Drill</button>
          {:else}
            <p class="hint">No missed words yet. Words marked as miscues show here.</p>
          {/if}
          {#if totals.length}
            <h2 class="h2">Miscues so far</h2>
            <dl class="stats">
              {#each totals as m (m.id)}<dt>{m.label}</dt><dd>{m.n}</dd>{/each}
            </dl>
          {/if}
        </aside>
      </div>
    {/if}
  {/if}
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
  .tabs {
    align-self: flex-start;
  }
  .segmented-btn.active {
    background: var(--surface);
    color: var(--text);
    box-shadow: var(--elev-1);
  }
  .area {
    height: auto;
    padding: var(--space-2);
    line-height: 1.5;
    resize: vertical;
  }
  .rc-layout,
  .progress-grid {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 300px;
    gap: var(--space-4);
    align-items: start;
  }
  @media (max-width: 900px) {
    .rc-layout,
    .progress-grid {
      grid-template-columns: 1fr;
    }
  }
  .suggest-bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
    padding: var(--space-2) var(--space-3);
    margin-bottom: var(--space-3);
    border-radius: var(--radius-md);
    background: color-mix(in srgb, var(--accent, #1c4ed8) 10%, transparent);
    font-size: var(--text-sm);
  }
  .passage {
    line-height: 2.1;
    margin-bottom: var(--space-3);
  }
  .wrap {
    position: relative;
    display: inline;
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
  .word sup {
    font-size: 0.45em;
    font-weight: 700;
    margin-left: 2px;
    color: var(--danger, #dc2626);
  }
  .word.counted {
    background: color-mix(in srgb, var(--danger, #dc2626) 18%, transparent);
  }
  .word.mk-omission {
    text-decoration: line-through;
    text-decoration-color: var(--danger, #dc2626);
  }
  .word.mk-self_correction {
    background: color-mix(in srgb, #16a34a 16%, transparent);
  }
  .word.mk-self_correction sup {
    color: #16a34a;
  }
  .word.sug {
    outline: 2px dashed color-mix(in srgb, var(--accent, #1c4ed8) 70%, transparent);
    outline-offset: 1px;
  }
  .word.sug.unsure {
    outline-color: color-mix(in srgb, var(--brand-amber, #d97706) 80%, transparent);
  }
  .word sup.sug-tag {
    color: var(--accent-text, #1c4ed8);
  }
  .word.after {
    opacity: 0.35;
  }
  .word.last {
    box-shadow: inset 0 -3px 0 var(--brand-amber, #d97706);
  }
  .word.sug-last {
    box-shadow: inset 0 -3px 0 var(--accent, #1c4ed8);
  }
  .ins {
    display: inline;
    margin: 0 2px;
    padding: 0 4px;
    border: 0;
    border-radius: 6px;
    background: color-mix(in srgb, var(--danger, #dc2626) 14%, transparent);
    color: var(--danger, #dc2626);
    font: inherit;
    font-size: 0.7em;
    font-weight: 700;
    vertical-align: super;
    cursor: pointer;
  }
  .ins.pending {
    background: none;
    outline: 2px dashed color-mix(in srgb, var(--accent, #1c4ed8) 70%, transparent);
    color: var(--accent-text, #1c4ed8);
    cursor: default;
  }
  .ins.pending button {
    border: 0;
    background: none;
    color: inherit;
    font: inherit;
    cursor: pointer;
    padding: 0 2px;
  }
  .picker {
    position: absolute;
    top: calc(100% + 4px);
    left: 0;
    z-index: 20;
    width: 270px;
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    padding: var(--space-3);
    border-radius: var(--radius-lg);
    background: var(--popup-bg, var(--surface));
    border: 1px solid var(--content-border);
    box-shadow: var(--elev-2);
    font-size: var(--text-sm);
    line-height: 1.4;
  }
  .pick-sug {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    padding-bottom: var(--space-2);
    border-bottom: 1px solid var(--fill-2, rgba(0, 0, 0, 0.08));
  }
  .pick-list {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 4px;
  }
  .pick-list button {
    text-align: left;
    padding: 5px 7px;
    border: 1px solid var(--fill-2, rgba(0, 0, 0, 0.08));
    border-radius: 8px;
    background: var(--surface);
    color: var(--text);
    font: inherit;
    font-size: 12px;
    cursor: pointer;
  }
  .pick-list button:hover {
    background: var(--fill-1, rgba(0, 0, 0, 0.05));
  }
  .pick-list button.on {
    border-color: var(--accent, #1c4ed8);
    background: color-mix(in srgb, var(--accent, #1c4ed8) 12%, transparent);
  }
  .pick-list b {
    display: inline-block;
    min-width: 26px;
    color: var(--danger, #dc2626);
  }
  .pick-ins .input {
    flex: 1;
    min-width: 0;
  }
  .side {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
  }
  .center {
    justify-content: center;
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
  .rec {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    font-size: var(--text-sm);
    color: var(--danger, #dc2626);
    font-weight: 600;
  }
  .rec-dot {
    width: 10px;
    height: 10px;
    border-radius: 50%;
    background: var(--danger, #dc2626);
    animation: blink 1s infinite;
  }
  @keyframes blink {
    50% {
      opacity: 0.3;
    }
  }
  .warn {
    color: var(--brand-amber, #d97706);
  }
  .on {
    background: color-mix(in srgb, var(--brand-amber, #d97706) 20%, transparent);
  }
  .listen {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }
  .listen audio,
  .player {
    width: 100%;
  }
  .player {
    margin-top: var(--space-2);
  }
  .bar {
    height: 6px;
    border-radius: 3px;
    background: var(--fill-2, rgba(0, 0, 0, 0.08));
    overflow: hidden;
  }
  .bar span {
    display: block;
    height: 100%;
    background: var(--accent, #1c4ed8);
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
  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .chip {
    padding: 2px 8px;
    border-radius: 999px;
    background: var(--fill-1, rgba(0, 0, 0, 0.05));
    font-size: var(--text-sm);
    font-weight: 600;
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
  .head h2,
  .h2 {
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
  .results .dim {
    color: var(--text-dim);
  }
  .results .actions {
    white-space: nowrap;
    text-align: right;
  }
  .results tr.sel td {
    background: color-mix(in srgb, var(--accent, #1c4ed8) 8%, transparent);
  }
  .up {
    color: #16a34a;
    font-weight: 600;
  }
  .down {
    color: var(--danger, #dc2626);
    font-weight: 600;
  }
  .link {
    border: 0;
    background: none;
    padding: 0;
    color: var(--accent-text, #1c4ed8);
    font: inherit;
    cursor: pointer;
    text-decoration: underline;
  }
</style>
