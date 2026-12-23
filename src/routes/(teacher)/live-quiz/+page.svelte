<script lang="ts">
  import { onDestroy, onMount } from "svelte";
  import ToolPage from "#components/teacher-tools/ToolPage.svelte";
  import Presenter from "#components/teacher-tools/Presenter.svelte";
  import QuestionSetPicker from "#components/teacher-tools/games/QuestionSetPicker.svelte";
  import { questionBank } from "$lib/teacher-tools/questions.svelte";
  import { mixChoices } from "$lib/teacher-tools/questions";
  import { liveGame as g, type LiveQuestion } from "$lib/teacher-tools/live-game.svelte";
  import { pollRoom } from "$lib/teacher-tools/live-poll.svelte";
  import { LIVE_MAX_CHOICES, liveQuiz, ranked, type LiveStatus } from "$lib/teacher-tools/live-quiz";
  import { makeQr, qrSvg } from "$lib/teacher-tools/qr";
  import { shuffle } from "$lib/teacher-tools/random";
  import { errorText } from "$lib/teacher-tools/files";
  import { playAlarm, playTick, playWin } from "$lib/teacher-tools/sound";

  const LETTERS = ["A", "B", "C", "D"];
  const CHOICE_COLORS = ["#1d4ed8", "#d97706", "#0f766e", "#be185d"];

  let mixQuestions = $state(true);
  let limit = $state(0);
  let presenting = $state(false);
  let error = $state("");
  let busy = $state(false);
  let qrMarkup = $state("");
  let sound = $state(true);

  let usable = $derived(questionBank.questions.filter((q) => q.choices.length >= 2 && q.choices.length <= LIVE_MAX_CHOICES));
  let skipped = $derived(questionBank.questions.length - usable.length);
  let st = $derived(g.status);
  let players = $derived(st ? ranked(st.players) : []);
  let q = $derived(g.current);
  let timeLeft = $derived(Math.ceil((st?.remaining_ms ?? 0) / 1000));

  let poller: ReturnType<typeof setInterval> | null = null;
  let polling = false;
  let lastPlayers = 0;

  async function refresh() {
    if (polling) return;
    polling = true;
    try {
      const s = await liveQuiz.status();
      apply(s);
    } catch {
      // Keep the last view; the next poll tries again.
    } finally {
      polling = false;
    }
  }

  function apply(s: LiveStatus) {
    if (sound && g.step === "lobby" && s.players.length > lastPlayers) playTick();
    lastPlayers = s.players.length;
    g.status = s;
    if (!s.running && g.step !== "setup") g.reset();
    // Show the answer when time runs out or everyone has answered.
    if (g.step === "question" && s.phase === "question" && (s.remaining_ms <= 0 || (s.players.length > 0 && s.answered >= s.players.length))) {
      void reveal();
    }
  }

  onMount(() => {
    void refresh();
    poller = setInterval(refresh, 700);
  });
  onDestroy(() => {
    if (poller) clearInterval(poller);
  });

  // The QR code for the join address.
  $effect(() => {
    const url = g.url;
    if (!url) {
      qrMarkup = "";
      return;
    }
    makeQr(url, "M")
      .then((m) => (qrMarkup = qrSvg(m, { margin: 2 })))
      .catch(() => (qrMarkup = ""));
  });

  async function openRoom() {
    if (pollRoom.step !== "setup" && !confirm("A Live Poll room is open. Opening the quiz room ends that poll. Continue?")) return;
    pollRoom.reset();
    error = "";
    busy = true;
    try {
      const pool = mixQuestions ? shuffle(usable) : usable.slice();
      const chosen = (limit > 0 ? pool.slice(0, limit) : pool).map((x): LiveQuestion => {
        const m = mixChoices(x);
        return { q: x.q, choices: m.choices, answer: m.answer };
      });
      const s = await liveQuiz.start(true);
      g.questions = chosen;
      g.title = questionBank.active.title;
      g.index = 0;
      g.url = s.urls[0] ?? "";
      lastPlayers = 0;
      g.status = s;
      g.step = "lobby";
    } catch (e) {
      error = errorText(e);
    } finally {
      busy = false;
    }
  }

  async function ask(i: number) {
    const item = g.questions[i];
    if (!item) return;
    error = "";
    try {
      g.index = i;
      g.status = await liveQuiz.question(i + 1, g.questions.length, item.q, item.choices, g.seconds);
      g.step = "question";
    } catch (e) {
      error = errorText(e);
    }
  }

  let revealing = false;
  async function reveal() {
    if (revealing || !q) return;
    revealing = true;
    try {
      g.status = await liveQuiz.reveal(q.answer, g.maxPoints);
      g.step = "reveal";
      if (sound) playAlarm();
    } catch (e) {
      error = errorText(e);
    } finally {
      revealing = false;
    }
  }

  async function next() {
    if (g.index + 1 < g.questions.length) await ask(g.index + 1);
    else await finish();
  }

  async function finish() {
    g.status = await liveQuiz.end();
    g.step = "ended";
    if (sound) playWin();
  }

  async function closeRoom() {
    if (!confirm("Close the quiz room? Everyone's scores are cleared.")) return;
    await liveQuiz.stop();
    presenting = false;
    g.reset();
  }

  async function kick(id: string, name: string) {
    if (!confirm(`Remove ${name} from the quiz?`)) return;
    g.status = await liveQuiz.kick(id);
  }

  function shortUrl(u: string): string {
    return u.replace(/^http:\/\//, "").replace(/\/$/, "");
  }
</script>

{#snippet screen(big: boolean)}
  <div class="live" class:big>
    {#if g.step === "lobby"}
      <div class="lobby">
        <div class="join">
          <div class="join-steps">
            <div class="join-title">Join the quiz!</div>
            <ol>
              <li>Connect your phone to the <strong>same Wi-Fi</strong> as this laptop.</li>
              <li>Scan the code, or open:</li>
            </ol>
            <div class="join-url">{g.url ? shortUrl(g.url) : "No Wi-Fi address found"}</div>
          </div>
          {#if qrMarkup}<div class="qr">{@html qrMarkup}</div>{/if}
        </div>
        <div class="who">
          <div class="who-count">{players.length} {players.length === 1 ? "player" : "players"}</div>
          <div class="chips">
            {#each players as p (p.id)}
              {#if big}<span class="chip">{p.name}</span>{:else}<button type="button" class="chip kick" title="Remove" onclick={() => kick(p.id, p.name)}>{p.name} ✕</button>{/if}
            {/each}
          </div>
        </div>
      </div>
      <div class="row center">
        <button type="button" class="btn btn-primary btn-lg" onclick={() => ask(0)} disabled={!players.length || !g.questions.length}>Start the quiz ({g.questions.length} questions)</button>
      </div>
    {:else if (g.step === "question" || g.step === "reveal") && q}
      <div class="qhead">
        <span>Question {g.index + 1} of {g.questions.length}</span>
        {#if g.step === "question"}
          <span class="answered">{st?.answered ?? 0} of {players.length} answered</span>
          <span class="timer" class:low={timeLeft <= 5}>{timeLeft}</span>
        {/if}
      </div>
      <div class="qtext">{q.q}</div>
      <div class="choices">
        {#each q.choices as c, i (i)}
          {@const n = st?.counts[i] ?? 0}
          <div class="choice" style="--c:{CHOICE_COLORS[i]}" class:right={g.step === "reveal" && i === q.answer} class:dim={g.step === "reveal" && i !== q.answer}>
            <span class="letter">{LETTERS[i]}</span>
            <span class="ctext">{c}</span>
            {#if g.step === "reveal"}
              <span class="count">{n}</span>
              <span class="bar" style="width:{players.length ? (n / players.length) * 100 : 0}%"></span>
            {/if}
          </div>
        {/each}
      </div>
      <div class="row center">
        {#if g.step === "question"}
          <button type="button" class="btn btn-secondary btn-lg" onclick={reveal}>Show answer now</button>
        {:else}
          <button type="button" class="btn btn-secondary btn-lg" onclick={() => (g.step = "leaders")}>Leaderboard</button>
          <button type="button" class="btn btn-primary btn-lg" onclick={next}>{g.index + 1 < g.questions.length ? "Next question" : "Final results"}</button>
        {/if}
      </div>
    {:else if g.step === "leaders"}
      <div class="board-title">Top players</div>
      <ol class="leaders">
        {#each players.slice(0, 5) as p, i (p.id)}
          <li>
            <span class="place">{i + 1}</span>
            <span class="pname">{p.name}</span>
            {#if p.last_correct}<span class="gain">+{p.last_points}</span>{/if}
            <span class="pscore">{p.score}</span>
          </li>
        {/each}
      </ol>
      <div class="row center">
        <button type="button" class="btn btn-primary btn-lg" onclick={next}>{g.index + 1 < g.questions.length ? "Next question" : "Final results"}</button>
      </div>
    {:else if g.step === "ended"}
      <div class="board-title">🏆 Final results</div>
      <div class="podium">
        {#each [1, 0, 2] as place (place)}
          {#if players[place]}
            <div class="pod p{place}">
              <div class="pod-name">{players[place].name}</div>
              <div class="pod-score">{players[place].score}</div>
              <div class="pod-block">{["🥇", "🥈", "🥉"][place]}</div>
            </div>
          {/if}
        {/each}
      </div>
      {#if players.length > 3}
        <ol class="rest" start="4">
          {#each players.slice(3, 15) as p (p.id)}<li>{p.name} <span>{p.score}</span></li>{/each}
        </ol>
      {/if}
    {/if}
  </div>
{/snippet}

<ToolPage title="Live Quiz" subtitle="Learners answer on their phones over the classroom Wi-Fi, with a timer and a leaderboard. No internet needed." wide>
  {#snippet actions()}
    {#if g.step !== "setup"}
      <button type="button" class="btn btn-primary btn-sm" onclick={() => (presenting = true)}>Show full screen</button>
      <button type="button" class="btn btn-ghost btn-sm" onclick={closeRoom}>Close the quiz room</button>
    {/if}
  {/snippet}

  {#if g.step === "setup"}
    <div class="setup surface-card tool-card">
      <QuestionSetPicker note={skipped ? `${usable.length} can be used (Live Quiz needs 2 to 4 answers)` : ""} />
      <div class="row">
        <label class="row hint">Time for each question
          <select class="input small" bind:value={g.seconds}>
            {#each [10, 15, 20, 30, 45, 60, 90] as n (n)}<option value={n}>{n} seconds</option>{/each}
          </select>
        </label>
        <label class="row hint">Questions
          <select class="input small" bind:value={limit}>
            <option value={0}>All ({usable.length})</option>
            {#each [5, 10, 15, 20].filter((n) => n < usable.length) as n (n)}<option value={n}>{n}</option>{/each}
          </select>
        </label>
        <label class="row hint"><input type="checkbox" bind:checked={mixQuestions} /> Mix the order</label>
        <label class="row hint"><input type="checkbox" bind:checked={sound} /> Sound</label>
      </div>
      <div class="note">
        <strong>Before you start</strong>
        <ul>
          <li>The laptop and the learners' phones must be on the <strong>same Wi-Fi</strong>. No Wi-Fi? Turn on your phone's hotspot and connect the laptop and the learners' phones to it. On Windows you can also turn on <em>Mobile hotspot</em> in Settings.</li>
          <li>If Windows or macOS asks whether GuroHub may accept network connections, choose <strong>Allow</strong>.</li>
          <li>Some school Wi-Fi keeps devices apart. If phones can't open the page, use the laptop's hotspot.</li>
          <li>Faster right answers get more points (up to {g.maxPoints}).</li>
        </ul>
      </div>
      <div class="row">
        <button type="button" class="btn btn-primary btn-lg" onclick={openRoom} disabled={!usable.length || busy}>{busy ? "Opening…" : "Open the quiz room"}</button>
        {#if !usable.length}<p class="hint">This set has no multiple-choice questions with 2 to 4 answers.</p>{/if}
      </div>
      {#if error}<p class="error-text">{error}</p>{/if}
    </div>
  {:else}
    {@render screen(false)}
    {#if error}<p class="error-text">{error}</p>{/if}
    {#if g.step === "lobby" && st && st.urls.length > 1}
      <p class="hint">Phones can't open it? Try another address of this laptop:
        {#each st.urls as u (u)}
          <button type="button" class="btn btn-ghost btn-sm" onclick={() => (g.url = u)} aria-pressed={g.url === u}>{shortUrl(u)}</button>
        {/each}
      </p>
    {/if}
    {#if g.step === "lobby" && st && !st.urls.length}
      <p class="error-text">This laptop isn't on a Wi-Fi or local network. Connect to Wi-Fi or turn on Mobile hotspot, then close and open the quiz room again.</p>
    {/if}
    <p class="hint">"{g.title}" · {players.length} players{g.step === "lobby" ? " · click a name to remove it" : ""}</p>
  {/if}
</ToolPage>

<Presenter bind:open={presenting}>
  {@render screen(true)}
</Presenter>

<style>
  .setup {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
  }
  .small {
    width: auto;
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
  .center {
    justify-content: center;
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
  .chip {
    padding: 6px 14px;
    border-radius: 999px;
    background: var(--surface-2, #e0e7ff);
    font-weight: 700;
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
  .big .join-title {
    font-size: 5vh;
  }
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
  .qtext {
    font-family: var(--font-display);
    font-weight: 800;
    font-size: clamp(26px, 4.6vh, 56px);
    text-align: center;
    line-height: 1.2;
  }
  .choices {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 14px;
  }
  .choice {
    position: relative;
    overflow: hidden;
    display: flex;
    align-items: center;
    gap: 16px;
    padding: 18px 20px;
    border-radius: 18px;
    background: var(--c);
    color: #fff;
    font-size: clamp(20px, 3.2vh, 38px);
    font-weight: 800;
    min-height: 90px;
    transition: opacity 0.25s;
  }
  .letter {
    flex: none;
    width: 1.6em;
    height: 1.6em;
    border-radius: 12px;
    display: grid;
    place-items: center;
    background: rgba(255, 255, 255, 0.25);
  }
  .ctext {
    flex: 1;
    z-index: 1;
  }
  .count {
    z-index: 1;
    font-variant-numeric: tabular-nums;
  }
  .bar {
    position: absolute;
    left: 0;
    bottom: 0;
    height: 8px;
    background: rgba(255, 255, 255, 0.7);
    transition: width 0.6s ease-out;
  }
  .choice.right {
    outline: 6px solid #22c55e;
    outline-offset: -6px;
  }
  .choice.dim {
    opacity: 0.4;
  }
  .board-title {
    font-family: var(--font-display);
    font-size: clamp(32px, 6vh, 64px);
    font-weight: 800;
    text-align: center;
  }
  .leaders {
    list-style: none;
    margin: 0 auto;
    padding: 0;
    width: min(900px, 100%);
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .leaders li {
    display: flex;
    align-items: center;
    gap: 18px;
    padding: 12px 22px;
    border-radius: 16px;
    background: var(--surface-2, #eef2ff);
    font-size: clamp(20px, 3.4vh, 36px);
    font-weight: 700;
    animation: slide 0.35s ease-out both;
  }
  .leaders li:nth-child(2) {
    animation-delay: 0.05s;
  }
  .leaders li:nth-child(3) {
    animation-delay: 0.1s;
  }
  .place {
    width: 1.6em;
    color: #1d4ed8;
    font-weight: 800;
  }
  .pname {
    flex: 1;
  }
  .gain {
    color: #15803d;
    font-size: 0.7em;
  }
  .pscore {
    font-family: var(--font-display);
    font-weight: 800;
    font-variant-numeric: tabular-nums;
  }
  .podium {
    display: flex;
    align-items: flex-end;
    justify-content: center;
    gap: 2vw;
  }
  .pod {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
    width: min(260px, 28vw);
    animation: rise 0.6s ease-out both;
  }
  .pod-name {
    font-size: clamp(20px, 3.4vh, 40px);
    font-weight: 800;
    text-align: center;
  }
  .pod-score {
    color: var(--text-dim);
    font-weight: 700;
    font-size: clamp(16px, 2.4vh, 28px);
  }
  .pod-block {
    width: 100%;
    display: grid;
    place-items: center;
    border-radius: 16px 16px 0 0;
    font-size: clamp(40px, 7vh, 80px);
  }
  .p0 .pod-block {
    height: 28vh;
    background: #fde68a;
  }
  .p1 .pod-block {
    height: 20vh;
    background: #e2e8f0;
    animation-delay: 0.2s;
  }
  .p2 .pod-block {
    height: 14vh;
    background: #fed7aa;
  }
  .p1 {
    animation-delay: 0.3s;
  }
  .p2 {
    animation-delay: 0.6s;
  }
  .rest {
    columns: 3;
    margin: 0 auto;
    font-size: 18px;
  }
  .rest span {
    color: var(--text-dim);
  }
  @media (max-width: 900px) {
    .lobby {
      grid-template-columns: 1fr;
    }
  }
  @keyframes pop {
    from {
      transform: scale(0.6);
      opacity: 0;
    }
  }
  @keyframes slide {
    from {
      transform: translateX(-30px);
      opacity: 0;
    }
  }
  @keyframes rise {
    from {
      transform: translateY(40px);
      opacity: 0;
    }
  }
</style>
