<script lang="ts">
  import ToolPage from "#components/teacher-tools/ToolPage.svelte";
  import Presenter from "#components/teacher-tools/Presenter.svelte";
  import QuestionSetPicker from "#components/teacher-tools/games/QuestionSetPicker.svelte";
  import TeamSetup from "#components/teacher-tools/games/TeamSetup.svelte";
  import { questionBank } from "$lib/teacher-tools/questions.svelte";
  import { answerText, mixChoices, type Question } from "$lib/teacher-tools/questions";
  import { defaultTeams, raceWinner, tug, type Team } from "$lib/teacher-tools/games";
  import { shuffle } from "$lib/teacher-tools/random";
  import { playTick, playWin } from "$lib/teacher-tools/sound";

  type Mode = "race" | "tug";
  const RUNNERS = ["🚗", "🚲", "🐎", "🚀", "🛵", "🐢"];

  let mode = $state<Mode>("race");
  let teams = $state<Team[]>(defaultTeams(3));
  let finish = $state(10);
  let tugLimit = $state(5);
  let useQuestions = $state(true);
  let sound = $state(true);

  let playing = $state(false);
  let presenting = $state(false);
  let steps = $state<number[]>([]);
  let rope = $state(0);
  let deck = $state<Question[]>([]);
  let current = $state<{ q: Question; choices: string[]; answer: number } | null>(null);
  let shown = $state(false);

  let tugTeams = $derived(teams.slice(0, 2));
  let raceTeams = $derived(teams);
  let winner = $derived(
    !playing ? -1 : mode === "race" ? raceWinner(steps, finish) : rope <= -tugLimit ? 0 : rope >= tugLimit ? 1 : -1,
  );

  function start() {
    steps = teams.map(() => 0);
    rope = 0;
    deck = shuffle(questionBank.questions);
    current = null;
    shown = false;
    playing = true;
  }

  function nextQuestion() {
    if (!deck.length) deck = shuffle(questionBank.questions);
    const [q, ...rest] = deck;
    deck = rest;
    if (!q) return;
    const m = mixChoices(q);
    current = { q, choices: m.choices, answer: m.answer };
    shown = false;
  }

  function move(i: number, delta: number) {
    if (winner >= 0 && delta > 0) return;
    if (mode === "race") {
      steps[i] = Math.max(0, Math.min(finish, steps[i] + delta));
    } else {
      rope = tug(rope, i as 0 | 1, tugLimit);
    }
    if (sound) (winner >= 0 ? playWin : playTick)();
  }

  function endGame() {
    if (!confirm("End this game?")) return;
    playing = false;
    presenting = false;
  }

  function onKey(e: KeyboardEvent) {
    if (!playing) return;
    const tag = (e.target as HTMLElement)?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
    const n = Number(e.key);
    const count = mode === "race" ? raceTeams.length : 2;
    if (n >= 1 && n <= count) {
      e.preventDefault();
      move(n - 1, 1);
    }
  }
</script>

<svelte:window onkeydown={onKey} />

{#snippet questionPanel()}
  {#if useQuestions}
    <div class="qpanel">
      {#if current}
        <div class="qtext">{current.q.q}</div>
        {#if current.choices.length > 1}
          <div class="qchoices">
            {#each current.choices as c, i (i)}
              <span class:right={shown && i === current.answer} class:dim={shown && i !== current.answer}>{["A", "B", "C", "D", "E", "F"][i]}. {c}</span>
            {/each}
          </div>
        {:else if shown}
          <div class="qanswer">{answerText(current.q)}</div>
        {/if}
      {/if}
      <div class="row center">
        {#if current && !shown}
          <button type="button" class="btn btn-primary" onclick={() => (shown = true)}>Show answer</button>
        {/if}
        <button type="button" class="btn btn-secondary" onclick={nextQuestion} disabled={!questionBank.questions.length}>{current ? "Next question" : "First question"}</button>
      </div>
    </div>
  {/if}
{/snippet}

{#snippet track(big: boolean)}
  <div class="game" class:big>
    {@render questionPanel()}
    {#if mode === "race"}
      <div class="lanes">
        {#each raceTeams as t, i (i)}
          <div class="lane" style="--team:{t.color}">
            <div class="lane-name">{t.name}</div>
            <div class="lane-track">
              <div class="flag">🏁</div>
              <div class="runner" style="left: calc({(steps[i] / finish) * 100}% * 0.92)">{RUNNERS[i]}</div>
            </div>
            <div class="lane-btns">
              <button type="button" class="btn btn-sm step" onclick={() => move(i, 1)} aria-label={`Move ${t.name} forward`}>+1</button>
              {#if !big}<button type="button" class="btn btn-ghost btn-sm" onclick={() => move(i, -1)} aria-label={`Move ${t.name} back`}>−1</button>{/if}
            </div>
          </div>
        {/each}
      </div>
    {:else}
      <div class="tug">
        <div class="tug-teams">
          {#each tugTeams as t, i (i)}
            <button type="button" class="tug-btn" style="--team:{t.color}" onclick={() => move(i, 1)}>💪 {t.name} pulls!</button>
          {/each}
        </div>
        <div class="rope-area">
          <div class="zone left" style="--team:{tugTeams[0].color}"></div>
          <div class="zone right" style="--team:{tugTeams[1].color}"></div>
          <div class="rope" style="transform: translateX({(rope / tugLimit) * 28}%)">
            <span class="puller">🧍</span><span class="line"></span><span class="knot">🎀</span><span class="line"></span><span class="puller">🧍</span>
          </div>
        </div>
      </div>
    {/if}
    {#if winner >= 0}
      <div class="winner" role="status">
        <div class="trophy">🏆</div>
        <div class="winner-name">{(mode === "race" ? raceTeams : tugTeams)[winner].name} wins!</div>
        <button type="button" class="btn btn-primary" onclick={start}>Play again</button>
      </div>
    {/if}
  </div>
{/snippet}

<ToolPage title="Team Race" subtitle="Each right answer moves a team forward. First to the finish wins. Or play Tug of War with two teams." wide>
  {#snippet actions()}
    {#if playing}
      <button type="button" class="btn btn-primary btn-sm" onclick={() => (presenting = true)}>Show full screen</button>
      <button type="button" class="btn btn-secondary btn-sm" onclick={start}>Restart</button>
      <button type="button" class="btn btn-ghost btn-sm" onclick={endGame}>End game</button>
    {/if}
  {/snippet}

  {#if !playing}
    <div class="setup surface-card tool-card">
      <div class="segmented" role="radiogroup" aria-label="Game">
        <button type="button" class="segmented-btn" role="radio" aria-checked={mode === "race"} onclick={() => (mode = "race")}>Race</button>
        <button type="button" class="segmented-btn" role="radio" aria-checked={mode === "tug"} onclick={() => { mode = "tug"; teams = teams.slice(0, 2); }}>Tug of War</button>
      </div>
      {#if mode === "race"}
        <TeamSetup bind:teams />
        <label class="row hint">Steps to the finish <input type="range" min="5" max="20" bind:value={finish} /> {finish}</label>
      {:else}
        <TeamSetup bind:teams min={2} max={2} />
        <label class="row hint">Pulls to win <input type="range" min="3" max="10" bind:value={tugLimit} /> {tugLimit}</label>
      {/if}
      <label class="row hint"><input type="checkbox" bind:checked={useQuestions} /> Show questions from the Question Bank</label>
      {#if useQuestions}<QuestionSetPicker />{/if}
      <label class="row hint"><input type="checkbox" bind:checked={sound} /> Sound</label>
      <div class="row">
        <button type="button" class="btn btn-primary btn-lg" onclick={() => { if (mode === "tug") teams = teams.slice(0, 2); start(); }}>Start</button>
      </div>
    </div>
  {:else}
    {@render track(false)}
    <p class="hint">Click a team's button when it answers right, or press its number key (1, 2, 3…).</p>
  {/if}
</ToolPage>

<Presenter bind:open={presenting}>
  {@render track(true)}
</Presenter>

<style>
  .setup {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
    align-items: flex-start;
  }
  .game {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
    width: 100%;
  }
  .game.big {
    max-width: 1600px;
    height: 100%;
    justify-content: center;
  }
  .qpanel {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    padding: var(--space-4);
    border-radius: 18px;
    background: var(--surface-2, #eef2ff);
    text-align: center;
  }
  .qtext {
    font-family: var(--font-display);
    font-weight: 800;
    font-size: clamp(22px, 3.4vh, 42px);
  }
  .qchoices {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: var(--space-2) var(--space-4);
    font-size: clamp(18px, 2.6vh, 30px);
    font-weight: 600;
  }
  .qchoices .right {
    color: #15803d;
    font-weight: 800;
  }
  .qchoices .dim {
    opacity: 0.4;
  }
  .qanswer {
    font-size: clamp(24px, 4vh, 48px);
    font-weight: 800;
    color: #15803d;
  }
  .center {
    justify-content: center;
  }
  .lanes {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
  }
  .lane {
    display: grid;
    grid-template-columns: 140px 1fr auto;
    gap: var(--space-3);
    align-items: center;
  }
  .lane-name {
    font-weight: 800;
    color: var(--team);
    font-size: 18px;
  }
  .lane-track {
    position: relative;
    height: 64px;
    border-radius: 999px;
    background: repeating-linear-gradient(90deg, color-mix(in srgb, var(--team) 14%, transparent) 0 40px, color-mix(in srgb, var(--team) 24%, transparent) 40px 80px);
    border: 3px solid var(--team);
  }
  .flag {
    position: absolute;
    right: 10px;
    top: 50%;
    transform: translateY(-50%);
    font-size: 34px;
  }
  .runner {
    position: absolute;
    top: 50%;
    transform: translateY(-50%) scaleX(-1);
    font-size: 44px;
    transition: left 0.5s cubic-bezier(0.34, 1.56, 0.64, 1);
  }
  .lane-btns {
    display: flex;
    gap: var(--space-1);
  }
  .step {
    background: var(--team);
    color: #fff;
    font-weight: 800;
  }
  .big .lane {
    grid-template-columns: 220px 1fr auto;
  }
  .big .lane-name {
    font-size: 28px;
  }
  .big .lane-track {
    height: 10vh;
  }
  .big .runner {
    font-size: 8vh;
  }
  .big .step {
    font-size: 24px;
    padding: 10px 22px;
  }
  .tug {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
  }
  .tug-teams {
    display: flex;
    justify-content: space-between;
    gap: var(--space-3);
  }
  .tug-btn {
    all: unset;
    padding: 14px 26px;
    border-radius: 16px;
    background: var(--team);
    color: #fff;
    font-weight: 800;
    font-size: 24px;
    cursor: pointer;
    box-shadow: 0 4px 0 rgba(0, 0, 0, 0.2);
  }
  .tug-btn:active {
    transform: translateY(2px);
  }
  .rope-area {
    position: relative;
    height: 200px;
    border-radius: 20px;
    overflow: hidden;
    display: flex;
    align-items: center;
  }
  .zone {
    position: absolute;
    top: 0;
    bottom: 0;
    width: 50%;
    background: color-mix(in srgb, var(--team) 18%, transparent);
  }
  .zone.left {
    left: 0;
  }
  .zone.right {
    right: 0;
  }
  .rope {
    position: relative;
    width: 64%;
    margin: 0 auto;
    display: flex;
    align-items: center;
    transition: transform 0.5s cubic-bezier(0.34, 1.56, 0.64, 1);
  }
  .rope .line {
    flex: 1;
    height: 12px;
    background: repeating-linear-gradient(45deg, #a16207 0 10px, #ca8a04 10px 20px);
    border-radius: 6px;
  }
  .puller {
    font-size: 64px;
  }
  .knot {
    font-size: 54px;
    margin: 0 -8px;
    z-index: 1;
  }
  .big .rope-area {
    height: 40vh;
  }
  .big .puller {
    font-size: 14vh;
  }
  .winner {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    align-items: center;
    justify-content: center;
    background: rgba(255, 255, 255, 0.88);
    border-radius: 20px;
  }
  .trophy {
    font-size: 96px;
  }
  .winner-name {
    font-family: var(--font-display);
    font-size: clamp(32px, 6vh, 72px);
    font-weight: 800;
    color: #1d4ed8;
  }
</style>
