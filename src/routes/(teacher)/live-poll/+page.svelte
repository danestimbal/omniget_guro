<script lang="ts">
  import { onDestroy, onMount } from "svelte";
  import ToolPage from "#components/teacher-tools/ToolPage.svelte";
  import Presenter from "#components/teacher-tools/Presenter.svelte";
  import SavedNotice from "#components/teacher-tools/SavedNotice.svelte";
  import { pollRoom as r } from "$lib/teacher-tools/live-poll.svelte";
  import { liveGame } from "$lib/teacher-tools/live-game.svelte";
  import { livePoll, liveQuiz, type LiveStatus } from "$lib/teacher-tools/live-quiz";
  import { percents, pollCsv, POLL_MAX_CHOICES, POLL_TEMPLATES, promptReady, wordCloud, type PollKind, type PollPrompt } from "$lib/teacher-tools/engage";
  import { makeQr, qrSvg } from "$lib/teacher-tools/qr";
  import { errorText, saveFile } from "$lib/teacher-tools/files";
  import { playAlarm, playTick } from "$lib/teacher-tools/sound";

  const LETTERS = ["A", "B", "C", "D", "E", "F"];
  const COLORS = ["#1d4ed8", "#d97706", "#0f766e", "#be185d", "#7c3aed", "#15803d"];
  const LIMITS = [0, 15, 30, 60, 120];

  let presenting = $state(false);
  let error = $state("");
  let busy = $state(false);
  let qrMarkup = $state("");
  let sound = $state(true);
  let savedPath = $state("");

  // The prompt form.
  let editingId = $state("");
  let fKind = $state<PollKind>("poll");
  let fText = $state("");
  let fChoices = $state("");
  let fSeconds = $state(0);

  let formChoices = $derived(fChoices.split(/\r?\n/).map((c) => c.trim()).filter(Boolean));
  let formReady = $derived(promptReady({ kind: fKind, text: fText, choices: formChoices }));
  let ready = $derived(r.prompts.filter(promptReady));
  let st = $derived(r.status);
  let players = $derived(st ? st.players.slice().sort((a, b) => a.name.localeCompare(b.name)) : []);
  let cur = $derived(r.current);
  let curIndex = $derived(cur ? ready.findIndex((p) => p.id === cur.id) : -1);
  let timeLeft = $derived(Math.ceil((st?.remaining_ms ?? 0) / 1000));
  let hiddenSet = $derived(new Set(cur ? (r.hidden[cur.id] ?? []) : []));
  let cloud = $derived(cur?.kind === "words" && st ? wordCloud(st.texts, hiddenSet) : []);
  let pcts = $derived(percents(st?.counts ?? []));
  let showResults = $derived(r.step === "closed" || r.showLive);
  let anyResults = $derived(Object.keys(r.results).length > 0);

  let poller: ReturnType<typeof setInterval> | null = null;
  let polling = false;
  let lastPlayers = 0;

  async function refresh() {
    if (polling || r.step === "setup") return;
    polling = true;
    try {
      apply(await liveQuiz.status());
    } catch {
      // Keep the last view; the next poll tries again.
    } finally {
      polling = false;
    }
  }

  function apply(s: LiveStatus) {
    if (sound && r.step === "lobby" && s.players.length > lastPlayers) playTick();
    lastPlayers = s.players.length;
    r.status = s;
    if (!s.running) {
      r.reset();
      return;
    }
    if (r.step === "open" && s.phase === "question" && s.timed && s.remaining_ms <= 0) void closePrompt();
  }

  onMount(() => {
    r.load();
    void refresh();
    poller = setInterval(refresh, 700);
  });
  onDestroy(() => {
    if (poller) clearInterval(poller);
  });

  $effect(() => {
    const url = r.url;
    if (!url) {
      qrMarkup = "";
      return;
    }
    makeQr(url, "M")
      .then((m) => (qrMarkup = qrSvg(m, { margin: 2 })))
      .catch(() => (qrMarkup = ""));
  });

  function clearForm() {
    editingId = "";
    fKind = "poll";
    fText = "";
    fChoices = "";
    fSeconds = 0;
  }

  function submitForm() {
    if (!formReady) return;
    const data = { kind: fKind, text: fText.trim(), choices: fKind === "poll" ? formChoices : [], seconds: fSeconds };
    if (editingId) {
      const i = r.prompts.findIndex((p) => p.id === editingId);
      if (i >= 0) r.prompts[i] = { ...data, id: editingId };
      r.save();
    } else {
      r.add(data);
    }
    clearForm();
  }

  function edit(p: PollPrompt) {
    editingId = p.id;
    fKind = p.kind;
    fText = p.text;
    fChoices = p.choices.join("\n");
    fSeconds = p.seconds;
  }

  function useTemplate(t: Omit<PollPrompt, "id">) {
    editingId = "";
    fKind = t.kind;
    fText = t.text;
    fChoices = t.choices.join("\n");
    fSeconds = t.seconds;
  }

  async function openRoom() {
    if (liveGame.step !== "setup" && !confirm("A Live Quiz room is open. Opening the poll room ends that quiz. Continue?")) return;
    error = "";
    busy = true;
    try {
      const s = await liveQuiz.start(true);
      liveGame.reset();
      r.url = s.urls[0] ?? "";
      r.status = s;
      r.asked = 0;
      r.results = {};
      r.hidden = {};
      r.currentId = ready[0]?.id ?? "";
      lastPlayers = 0;
      r.step = "lobby";
    } catch (e) {
      error = errorText(e);
    } finally {
      busy = false;
    }
  }

  async function openPrompt(p: PollPrompt | undefined) {
    if (!p) return;
    error = "";
    try {
      r.asked += 1;
      r.currentId = p.id;
      r.status = await livePoll.open(r.asked, p.text, p.kind, p.kind === "poll" ? p.choices.filter((c) => c.trim()) : [], p.seconds);
      r.step = "open";
    } catch (e) {
      error = errorText(e);
    }
  }

  let closing = false;
  async function closePrompt() {
    if (closing || !cur) return;
    closing = true;
    try {
      const s = await livePoll.close();
      r.status = s;
      r.results[cur.id] = { counts: s.counts.slice(), texts: s.texts.slice() };
      r.step = "closed";
      if (sound) playAlarm();
    } catch (e) {
      error = errorText(e);
    } finally {
      closing = false;
    }
  }

  function hideWord(key: string) {
    if (!cur) return;
    r.hidden[cur.id] = [...(r.hidden[cur.id] ?? []), key];
  }

  function showAllWords() {
    if (cur) r.hidden[cur.id] = [];
  }

  async function closeRoom() {
    if (!confirm("Close the poll room? The phones are disconnected.")) return;
    await liveQuiz.stop();
    presenting = false;
    r.reset();
  }

  async function kick(id: string, name: string) {
    if (!confirm(`Remove ${name}?`)) return;
    r.status = await liveQuiz.kick(id);
  }

  async function saveResults() {
    const rows: { prompt: string; answer: string; count: number }[] = [];
    for (const p of r.prompts) {
      const res = r.results[p.id];
      if (!res) continue;
      if (p.kind === "poll") p.choices.filter((c) => c.trim()).forEach((c, i) => rows.push({ prompt: p.text, answer: c, count: res.counts[i] ?? 0 }));
      else for (const w of wordCloud(res.texts, new Set(r.hidden[p.id] ?? []), { max: 1000 })) rows.push({ prompt: p.text, answer: w.text, count: w.count });
    }
    try {
      const path = await saveFile("Live Poll results", "csv", pollCsv(rows));
      if (path) savedPath = path;
    } catch (e) {
      error = errorText(e);
    }
  }

  function shortUrl(u: string): string {
    return u.replace(/^http:\/\//, "").replace(/\/$/, "");
  }
</script>

{#snippet screen(big: boolean)}
  <div class="live" class:big>
    {#if r.step === "lobby"}
      <div class="lobby">
        <div class="join">
          <div class="join-steps">
            <div class="join-title">Join the poll!</div>
            <ol>
              <li>Connect your phone to the <strong>same Wi-Fi</strong> as this laptop.</li>
              <li>Scan the code, or open:</li>
            </ol>
            <div class="join-url">{r.url ? shortUrl(r.url) : "No Wi-Fi address found"}</div>
          </div>
          {#if qrMarkup}<div class="qr">{@html qrMarkup}</div>{/if}
        </div>
        <div class="who">
          <div class="who-count">{players.length} joined</div>
          <div class="chips">
            {#each players as p (p.id)}
              {#if big}<span class="chip">{p.name}</span>{:else}<button type="button" class="chip kick" title="Remove" onclick={() => kick(p.id, p.name)}>{p.name} ✕</button>{/if}
            {/each}
          </div>
        </div>
      </div>
      <div class="row center">
        <button type="button" class="btn btn-primary btn-lg" onclick={() => openPrompt(ready[0])} disabled={!ready.length}>Show the first question</button>
      </div>
    {:else if (r.step === "open" || r.step === "closed") && cur}
      <div class="qhead">
        <span>{cur.kind === "words" ? "Word cloud" : "Poll"}{curIndex >= 0 ? ` · ${curIndex + 1} of ${ready.length}` : ""}</span>
        <span class="answered">{st?.answered ?? 0} of {players.length} answered</span>
        {#if r.step === "open" && st?.timed}<span class="timer" class:low={timeLeft <= 5}>{timeLeft}</span>{/if}
        {#if r.step === "closed"}<span class="closed-tag">Closed</span>{/if}
      </div>
      <div class="qtext">{cur.text}</div>
      {#if !showResults}
        <div class="waiting">Answers are coming in… <strong>{st?.answered ?? 0}</strong></div>
      {:else if cur.kind === "poll"}
        <div class="bars">
          {#each cur.choices.filter((c) => c.trim()) as c, i (i)}
            {@const n = st?.counts[i] ?? 0}
            <div class="bar-row">
              <span class="letter" style="background:{COLORS[i]}">{LETTERS[i]}</span>
              <div class="bar-track">
                <div class="bar-fill" style="width:{pcts[i] ?? 0}%;background:{COLORS[i]}"></div>
                <span class="bar-label">{c}</span>
              </div>
              <span class="bar-num">{n}<small> · {pcts[i] ?? 0}%</small></span>
            </div>
          {/each}
        </div>
      {:else}
        <div class="cloud" aria-label="Word cloud">
          {#each cloud as w (w.key)}
            <button type="button" class="word" style="font-size:{big ? w.size * 1.25 : w.size}px;color:{w.color}" title={`${w.text}: ${w.count} · click to hide`} onclick={() => hideWord(w.key)}>{w.text}</button>
          {:else}
            <div class="waiting">No answers yet.</div>
          {/each}
        </div>
      {/if}
      <div class="row center">
        {#if r.step === "open"}
          <button type="button" class="btn btn-primary btn-lg" onclick={closePrompt}>Close and show the results</button>
        {:else}
          {#if curIndex >= 0 && curIndex + 1 < ready.length}
            <button type="button" class="btn btn-primary btn-lg" onclick={() => openPrompt(ready[curIndex + 1])}>Next question</button>
          {/if}
          <button type="button" class="btn btn-secondary btn-lg" onclick={() => openPrompt(cur)}>Ask again</button>
        {/if}
      </div>
    {/if}
  </div>
{/snippet}

<ToolPage title="Live Poll" subtitle="Quick polls, exit tickets and word clouds. Learners answer on their phones over the classroom Wi-Fi, no internet needed." wide>
  {#snippet actions()}
    {#if r.step !== "setup"}
      <button type="button" class="btn btn-primary btn-sm" onclick={() => (presenting = true)}>Show full screen</button>
      {#if anyResults}<button type="button" class="btn btn-secondary btn-sm" onclick={saveResults}>Save results (CSV)</button>{/if}
      <button type="button" class="btn btn-ghost btn-sm" onclick={closeRoom}>Close the poll room</button>
    {/if}
  {/snippet}

  {#if r.step === "setup"}
    <div class="setup-grid">
      <div class="surface-card tool-card stack">
        <h2 class="h">Your questions</h2>
        {#if !r.prompts.length}
          <p class="hint">No questions yet. Write one, or start from a ready-made one below.</p>
        {/if}
        <ol class="prompts">
          {#each r.prompts as p, i (p.id)}
            <li class:bad={!promptReady(p)}>
              <span class="kind" class:words={p.kind === "words"}>{p.kind === "words" ? "Word cloud" : "Poll"}</span>
              <span class="ptext">{p.text}{#if p.kind === "poll"}<small> · {p.choices.length} choices</small>{/if}{#if p.seconds}<small> · {p.seconds}s</small>{/if}</span>
              <button type="button" class="btn btn-ghost btn-sm" onclick={() => r.move(p.id, -1)} disabled={i === 0} aria-label="Move up">↑</button>
              <button type="button" class="btn btn-ghost btn-sm" onclick={() => r.move(p.id, 1)} disabled={i === r.prompts.length - 1} aria-label="Move down">↓</button>
              <button type="button" class="btn btn-ghost btn-sm" onclick={() => edit(p)}>Edit</button>
              <button type="button" class="btn btn-ghost btn-sm" onclick={() => r.remove(p.id)} aria-label="Delete">✕</button>
            </li>
          {/each}
        </ol>
        <div class="templates">
          <span class="hint">Ready-made:</span>
          {#each POLL_TEMPLATES as t (t.text)}
            <button type="button" class="btn btn-ghost btn-sm tpl" onclick={() => useTemplate(t)}>{t.text}</button>
          {/each}
        </div>
      </div>

      <div class="surface-card tool-card stack">
        <h2 class="h">{editingId ? "Edit the question" : "Add a question"}</h2>
        <div class="seg" role="radiogroup" aria-label="Kind">
          <button type="button" role="radio" aria-checked={fKind === "poll"} class:on={fKind === "poll"} onclick={() => (fKind = "poll")}>Poll (choices)</button>
          <button type="button" role="radio" aria-checked={fKind === "words"} class:on={fKind === "words"} onclick={() => (fKind = "words")}>Word cloud (typed)</button>
        </div>
        <label class="field">Question
          <input class="input" bind:value={fText} maxlength="600" placeholder={fKind === "poll" ? "Which topic should we review?" : "In one word, how was today's lesson?"} />
        </label>
        {#if fKind === "poll"}
          <label class="field">Choices, one per line (2 to {POLL_MAX_CHOICES})
            <textarea class="input" rows="5" bind:value={fChoices} placeholder={"Fractions\nDecimals\nPercent"}></textarea>
          </label>
          {#if formChoices.length > POLL_MAX_CHOICES}<p class="error-text">Use at most {POLL_MAX_CHOICES} choices.</p>{/if}
        {:else}
          <p class="hint">Learners type up to 40 characters. Same answers grow bigger in the cloud. Click a word on the board to hide it.</p>
        {/if}
        <label class="row hint">Time limit
          <select class="input small" bind:value={fSeconds}>
            {#each LIMITS as n (n)}<option value={n}>{n ? `${n} seconds` : "No limit"}</option>{/each}
          </select>
        </label>
        <div class="row">
          <button type="button" class="btn btn-primary" onclick={submitForm} disabled={!formReady}>{editingId ? "Save changes" : "Add question"}</button>
          {#if editingId || fText || fChoices}<button type="button" class="btn btn-ghost" onclick={clearForm}>Cancel</button>{/if}
        </div>
      </div>
    </div>

    <div class="surface-card tool-card stack">
      <div class="note">
        <strong>Before you start</strong>
        <ul>
          <li>The laptop and the learners' phones must be on the <strong>same Wi-Fi</strong>. No Wi-Fi? Turn on your phone's hotspot and connect the laptop and the learners' phones to it. On Windows you can also turn on <em>Mobile hotspot</em> in Settings.</li>
          <li>If Windows or macOS asks whether GuroHub may accept network connections, choose <strong>Allow</strong>.</li>
          <li>Answers are anonymous on the board. Names are only used to count who answered.</li>
        </ul>
      </div>
      <div class="row">
        <label class="row hint"><input type="checkbox" bind:checked={r.showLive} /> Show results while answers come in</label>
        <label class="row hint"><input type="checkbox" bind:checked={sound} /> Sound</label>
      </div>
      <div class="row">
        <button type="button" class="btn btn-primary btn-lg" onclick={openRoom} disabled={!ready.length || busy}>{busy ? "Opening…" : `Open the poll room (${ready.length} ${ready.length === 1 ? "question" : "questions"})`}</button>
      </div>
      {#if error}<p class="error-text">{error}</p>{/if}
    </div>
  {:else}
    {@render screen(false)}
    {#if error}<p class="error-text">{error}</p>{/if}
    {#if savedPath}<SavedNotice path={savedPath} />{/if}
    {#if r.step === "lobby" && st && st.urls.length > 1}
      <p class="hint">Phones can't open it? Try another address of this laptop:
        {#each st.urls as u (u)}
          <button type="button" class="btn btn-ghost btn-sm" onclick={() => (r.url = u)} aria-pressed={r.url === u}>{shortUrl(u)}</button>
        {/each}
      </p>
    {/if}
    {#if r.step === "lobby" && st && !st.urls.length}
      <p class="error-text">This laptop isn't on a Wi-Fi or local network. Connect to Wi-Fi or a hotspot, then close and open the poll room again.</p>
    {/if}
    {#if (r.step === "open" || r.step === "closed") && cur?.kind === "words" && hiddenSet.size}
      <p class="hint">{hiddenSet.size} hidden {hiddenSet.size === 1 ? "word" : "words"} · <button type="button" class="btn btn-ghost btn-sm" onclick={showAllWords}>Show all</button></p>
    {/if}
    {#if r.step === "open" || r.step === "closed"}
      <div class="surface-card tool-card stack">
        <div class="row between">
          <strong>Questions</strong>
          <label class="row hint"><input type="checkbox" bind:checked={r.showLive} /> Show results while answers come in</label>
        </div>
        <ol class="prompts">
          {#each ready as p (p.id)}
            <li class:now={p.id === r.currentId}>
              <span class="kind" class:words={p.kind === "words"}>{p.kind === "words" ? "Word cloud" : "Poll"}</span>
              <span class="ptext">{p.text}{#if r.results[p.id]}<small> · done</small>{/if}</span>
              <button type="button" class="btn btn-ghost btn-sm" onclick={() => openPrompt(p)} disabled={r.step === "open" && p.id === r.currentId}>Show</button>
            </li>
          {/each}
        </ol>
      </div>
    {/if}
  {/if}
</ToolPage>

<Presenter bind:open={presenting}>
  {@render screen(true)}
</Presenter>

<style>
  .setup-grid {
    display: grid;
    grid-template-columns: minmax(0, 1.2fr) minmax(0, 1fr);
    gap: var(--space-4);
  }
  .stack {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
  }
  .h {
    margin: 0;
    font-size: var(--text-lg, 18px);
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
  .between {
    justify-content: space-between;
  }
  .center {
    justify-content: center;
  }
  .seg {
    display: inline-flex;
    border-radius: 10px;
    overflow: hidden;
    border: 1px solid var(--border, #cbd5e1);
    align-self: flex-start;
  }
  .seg button {
    all: unset;
    cursor: pointer;
    padding: 6px 14px;
    font-weight: 600;
    font-size: var(--text-sm);
  }
  .seg button.on {
    background: var(--accent, #1d4ed8);
    color: #fff;
  }
  .prompts {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .prompts li {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 6px 8px;
    border-radius: 10px;
    background: var(--surface-2, #f1f5f9);
  }
  .prompts li.now {
    outline: 2px solid var(--accent, #1d4ed8);
  }
  .prompts li.bad {
    opacity: 0.6;
  }
  .kind {
    flex: none;
    font-size: 11px;
    font-weight: 800;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    padding: 2px 8px;
    border-radius: 999px;
    background: #dbeafe;
    color: #1d4ed8;
  }
  .kind.words {
    background: #fef3c7;
    color: #b45309;
  }
  .ptext {
    flex: 1;
    min-width: 0;
  }
  .ptext small {
    color: var(--text-dim);
  }
  .templates {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
  }
  .tpl {
    border: 1px dashed var(--border, #cbd5e1);
  }
  .note {
    padding: var(--space-3) var(--space-4);
    border-radius: 12px;
    background: var(--surface-2, #f1f5f9);
    font-size: var(--text-sm);
  }
  .note ul {
    margin: var(--space-2) 0 0;
    padding-left: 1.2em;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .live {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
    width: 100%;
  }
  .live.big {
    max-width: 1500px;
    height: 100%;
    justify-content: center;
  }
  .lobby {
    display: grid;
    grid-template-columns: minmax(0, 1.2fr) minmax(0, 1fr);
    gap: var(--space-5);
  }
  .join {
    display: flex;
    align-items: center;
    gap: var(--space-5);
    padding: var(--space-5);
    border-radius: 20px;
    background: #1d4ed8;
    color: #fff;
  }
  .join-title {
    font-family: var(--font-display);
    font-size: 34px;
    font-weight: 800;
    color: #fde68a;
  }
  .join ol {
    margin: var(--space-2) 0;
    padding-left: 1.2em;
    font-size: 17px;
    line-height: 1.5;
  }
  .join-url {
    font-family: var(--font-mono, Consolas, monospace);
    font-size: 30px;
    font-weight: 800;
    background: #fff;
    color: #0f172a;
    padding: 6px 14px;
    border-radius: 12px;
    display: inline-block;
  }
  .qr {
    flex: none;
    width: 220px;
    height: 220px;
    background: #fff;
    padding: 8px;
    border-radius: 14px;
  }
  .qr :global(svg) {
    width: 100%;
    height: 100%;
    display: block;
  }
  .who {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
  }
  .who-count {
    font-family: var(--font-display);
    font-size: 30px;
    font-weight: 800;
  }
  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    max-height: 340px;
    overflow: auto;
  }
  .chip,
  .kick {
    padding: 6px 14px;
    border-radius: 999px;
    background: var(--surface-2, #e0e7ff);
    font-weight: 700;
  }
  .chip {
    animation: pop 0.25s ease-out;
  }
  .kick {
    all: unset;
    padding: 6px 14px;
    border-radius: 999px;
    background: var(--surface-2, #e0e7ff);
    font-weight: 700;
    cursor: pointer;
  }
  .kick:hover {
    background: #fecaca;
  }
  .big .join-title,
  .big .join-url {
    font-size: 5vh;
  }
  .big .qr {
    width: 36vh;
    height: 36vh;
  }
  .big .chip {
    font-size: 2.6vh;
  }
  .big .lobby {
    grid-template-columns: 1fr;
  }
  .qhead {
    display: flex;
    align-items: center;
    gap: var(--space-4);
    font-weight: 700;
    color: var(--text-dim);
    font-size: 18px;
  }
  .answered {
    margin-left: auto;
  }
  .timer {
    min-width: 72px;
    text-align: center;
    background: #0f172a;
    color: #fff;
    border-radius: 999px;
    padding: 4px 16px;
    font-size: 30px;
    font-variant-numeric: tabular-nums;
  }
  .timer.low {
    background: #b91c1c;
  }
  .closed-tag {
    background: #e2e8f0;
    color: #0f172a;
    border-radius: 999px;
    padding: 4px 14px;
  }
  .qtext {
    font-family: var(--font-display);
    font-weight: 800;
    font-size: clamp(26px, 4.6vh, 56px);
    text-align: center;
    line-height: 1.2;
  }
  .waiting {
    text-align: center;
    font-size: clamp(20px, 3vh, 34px);
    color: var(--text-dim);
    padding: var(--space-5) 0;
  }
  .bars {
    display: flex;
    flex-direction: column;
    gap: 12px;
    width: min(1100px, 100%);
    margin: 0 auto;
  }
  .bar-row {
    display: flex;
    align-items: center;
    gap: 14px;
    font-size: clamp(18px, 3vh, 34px);
    font-weight: 800;
  }
  .letter {
    flex: none;
    width: 1.8em;
    height: 1.8em;
    border-radius: 12px;
    display: grid;
    place-items: center;
    color: #fff;
  }
  .bar-track {
    position: relative;
    flex: 1;
    min-height: 2.2em;
    border-radius: 14px;
    background: var(--surface-2, #eef2ff);
    overflow: hidden;
    display: flex;
    align-items: center;
  }
  .bar-fill {
    position: absolute;
    inset: 0 auto 0 0;
    opacity: 0.25;
    transition: width 0.6s ease-out;
  }
  .bar-label {
    position: relative;
    padding: 0 16px;
  }
  .bar-num {
    min-width: 4.5em;
    text-align: right;
    font-variant-numeric: tabular-nums;
  }
  .bar-num small {
    color: var(--text-dim);
    font-size: 0.6em;
  }
  .cloud {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    align-items: center;
    gap: 6px 22px;
    min-height: 30vh;
    padding: var(--space-4);
    border-radius: 20px;
    background: var(--surface-2, #f8fafc);
  }
  .word {
    all: unset;
    cursor: pointer;
    font-family: var(--font-display);
    font-weight: 800;
    line-height: 1.1;
    animation: pop 0.3s ease-out;
  }
  .word:hover {
    text-decoration: line-through;
    opacity: 0.6;
  }
  @media (max-width: 900px) {
    .lobby,
    .setup-grid {
      grid-template-columns: 1fr;
    }
  }
  @keyframes pop {
    from {
      transform: scale(0.6);
      opacity: 0;
    }
  }
</style>
