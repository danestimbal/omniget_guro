<script lang="ts">
  import ToolPage from "#components/teacher-tools/ToolPage.svelte";
  import Presenter from "#components/teacher-tools/Presenter.svelte";
  import QuestionSetPicker from "#components/teacher-tools/games/QuestionSetPicker.svelte";
  import TeamSetup from "#components/teacher-tools/games/TeamSetup.svelte";
  import Scoreboard from "#components/teacher-tools/games/Scoreboard.svelte";
  import QuestionCard from "#components/teacher-tools/games/QuestionCard.svelte";
  import { questionBank } from "$lib/teacher-tools/questions.svelte";
  import { answerText, categoriesOf, type Question } from "$lib/teacher-tools/questions";
  import { categoryColumns, defaultTeams, leaders, rowValue, type BoardColumn, type Team } from "$lib/teacher-tools/games";
  import { pickOne } from "$lib/teacher-tools/random";
  import { playWin } from "$lib/teacher-tools/sound";

  let teams = $state<Team[]>(defaultTeams(3));
  let step = $state(100);
  let seconds = $state(0);
  let wrongLoses = $state(false);
  let sound = $state(true);

  let playing = $state(false);
  let presenting = $state(false);
  let columns = $state<BoardColumn[]>([]);
  let used = $state<Record<string, "right" | "wrong">>({});
  let scores = $state<number[]>([]);
  let turn = $state(0);
  let open = $state<{ c: number; r: number } | null>(null);

  // Final round
  type FinalStep = "wager" | "question" | "mark";
  let finalStep = $state<FinalStep | null>(null);
  let finalQ = $state<Question | null>(null);
  let wagers = $state<number[]>([]);
  let finalRight = $state<boolean[]>([]);
  let gameOver = $state(false);

  let questions = $derived(questionBank.questions);
  let cats = $derived(categoriesOf(questions));
  let rows = $derived(Math.max(0, ...columns.map((c) => c.questions.length)));
  let openQ = $derived(open ? columns[open.c]?.questions[open.r] : null);
  let allUsed = $derived(playing && columns.every((col, c) => col.questions.every((_, r) => used[`${c}:${r}`])));
  let winners = $derived(gameOver ? leaders(scores) : []);

  function start() {
    columns = categoryColumns(questions);
    used = {};
    scores = teams.map(() => 0);
    turn = 0;
    open = null;
    finalStep = null;
    gameOver = false;
    playing = true;
  }

  function answered(correct: boolean) {
    if (!open) return;
    const value = rowValue(open.r, step);
    if (correct) {
      scores[turn] += value;
      if (sound) playWin();
    } else if (wrongLoses) {
      scores[turn] -= value;
    }
    used[`${open.c}:${open.r}`] = correct ? "right" : "wrong";
    open = null;
    turn = (turn + 1) % teams.length;
  }

  function startFinal() {
    const usedQs = new Set(columns.flatMap((col, c) => col.questions.filter((_, r) => used[`${c}:${r}`])));
    const fresh = questions.filter((q) => !usedQs.has(q));
    finalQ = pickOne(fresh.length ? fresh : questions) ?? null;
    if (!finalQ) return;
    wagers = teams.map(() => 0);
    finalRight = teams.map(() => false);
    finalStep = "wager";
  }

  function applyFinal() {
    scores = scores.map((s, i) => s + (finalRight[i] ? 1 : -1) * Math.max(0, Math.min(wagers[i] || 0, Math.max(s, 0))));
    finalStep = null;
    gameOver = true;
    if (sound) playWin();
  }

  function endGame() {
    if (!confirm("End this game? The scores are cleared.")) return;
    playing = false;
    presenting = false;
  }
</script>

{#snippet board(big: boolean)}
  <div class="game" class:big>
    <Scoreboard {teams} {scores} {turn} onpick={(i) => (turn = i)} onadjust={big ? undefined : (i, d) => (scores[i] += d * (step / 5))} {big} />
    <div class="board" style="--cols:{columns.length}">
      {#each columns as col, c (c)}
        <div class="cat">{col.name}</div>
      {/each}
      {#each Array.from({ length: rows }, (_, r) => r) as r (r)}
        {#each columns as col, c (c)}
          {#if col.questions[r]}
            {@const mark = used[`${c}:${r}`]}
            <button type="button" class="cell" class:done={!!mark} disabled={!!mark} onclick={() => (open = { c, r })}>
              {mark === "right" ? "✓" : mark === "wrong" ? "✗" : rowValue(r, step)}
            </button>
          {:else}
            <div class="cell empty"></div>
          {/if}
        {/each}
      {/each}
    </div>
    {#if gameOver}
      <div class="winner" role="status">
        <div class="trophy">🏆</div>
        <div class="winner-name">{winners.map((w) => teams[w].name).join(" and ")} {winners.length > 1 ? "tie!" : "wins!"}</div>
        <div class="final-scores">
          {#each teams.map((t, i) => ({ t, s: scores[i] })).sort((a, b) => b.s - a.s) as row (row.t.name)}
            <span class="final-chip" style="--team:{row.t.color}">{row.t.name} <strong>{row.s}</strong></span>
          {/each}
        </div>
      </div>
    {/if}
  </div>
{/snippet}

<ToolPage title="Category Board" subtitle="Pick a category and a value. Harder questions are worth more. End with a final round where teams bet their points." wide>
  {#snippet actions()}
    {#if playing}
      <button type="button" class="btn btn-primary btn-sm" onclick={() => (presenting = true)}>Show full screen</button>
      <button type="button" class="btn btn-secondary btn-sm" onclick={startFinal} disabled={gameOver}>Final round{allUsed ? " ✨" : ""}</button>
      <button type="button" class="btn btn-ghost btn-sm" onclick={endGame}>End game</button>
    {/if}
  {/snippet}

  {#if !playing}
    <div class="setup surface-card tool-card">
      <QuestionSetPicker note={cats.length ? `${cats.length} categories` : "no categories: the questions are split into columns"} />
      <TeamSetup bind:teams />
      <div class="row">
        <label class="row hint">Values
          <select class="input small" bind:value={step}>
            <option value={100}>100 to 500</option>
            <option value={10}>10 to 50</option>
            <option value={1}>1 to 5</option>
          </select>
        </label>
        <label class="row hint">Timer
          <select class="input small" bind:value={seconds}>
            <option value={0}>Off</option>
            {#each [10, 15, 20, 30, 45, 60] as n (n)}<option value={n}>{n} seconds</option>{/each}
          </select>
        </label>
        <label class="row hint"><input type="checkbox" bind:checked={wrongLoses} /> Wrong answers lose points</label>
        <label class="row hint"><input type="checkbox" bind:checked={sound} /> Sound</label>
      </div>
      <p class="hint">Up to 6 categories with 5 questions each. Write categories in the Question Bank with a line like <code># Science</code>. Put easier questions first in each category.</p>
      <div class="row">
        <button type="button" class="btn btn-primary btn-lg" onclick={start} disabled={!questions.length}>Start game</button>
      </div>
    </div>
  {:else}
    {@render board(false)}
    <p class="hint">Click a team's score to give it the turn. Press Enter to show the answer.</p>
  {/if}
</ToolPage>

<Presenter bind:open={presenting}>
  {@render board(true)}
</Presenter>

{#if open && openQ}
  <QuestionCard
    question={openQ}
    heading={`${columns[open.c].name} · ${rowValue(open.r, step)}`}
    teamName={teams[turn]?.name}
    teamColor={teams[turn]?.color}
    {seconds}
    {sound}
    onresult={answered}
    onclose={() => (open = null)}
  />
{/if}

{#if finalStep && finalQ}
  <div class="f-backdrop" role="dialog" aria-modal="true" aria-label="Final round">
    <div class="f-card">
      <div class="f-title">✨ Final round</div>
      {#if finalStep === "wager"}
        <p class="f-sub">Category: <strong>{finalQ.category || "Anything"}</strong>. Each team bets some of its points.</p>
        <div class="f-teams">
          {#each teams as t, i (i)}
            <label class="f-team" style="--team:{t.color}">
              <span>{t.name} <small>({scores[i]} points)</small></span>
              <input class="input" type="number" min="0" max={Math.max(0, scores[i])} bind:value={wagers[i]} />
            </label>
          {/each}
        </div>
        <div class="row center">
          <button type="button" class="btn btn-primary btn-lg" onclick={() => (finalStep = "question")}>Show the question</button>
          <button type="button" class="btn btn-ghost" onclick={() => (finalStep = null)}>Cancel</button>
        </div>
      {:else if finalStep === "question"}
        <div class="f-q">{finalQ.q}</div>
        {#if finalQ.choices.length > 1}
          <div class="f-choices">{#each finalQ.choices as c (c)}<span>{c}</span>{/each}</div>
        {/if}
        <div class="row center">
          <button type="button" class="btn btn-primary btn-lg" onclick={() => (finalStep = "mark")}>Show answer</button>
        </div>
      {:else}
        <div class="f-q">{finalQ.q}</div>
        <div class="f-answer">{answerText(finalQ)}</div>
        <p class="f-sub">Which teams got it right?</p>
        <div class="f-teams">
          {#each teams as t, i (i)}
            <button type="button" class="f-mark" class:on={finalRight[i]} style="--team:{t.color}" onclick={() => (finalRight[i] = !finalRight[i])}>
              {finalRight[i] ? "✓" : "✗"} {t.name} ({finalRight[i] ? "+" : "−"}{Math.max(0, Math.min(wagers[i] || 0, Math.max(scores[i], 0)))})
            </button>
          {/each}
        </div>
        <div class="row center">
          <button type="button" class="btn btn-primary btn-lg" onclick={applyFinal}>Show final scores</button>
        </div>
      {/if}
    </div>
  </div>
{/if}

<style>
  .setup {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
  }
  .small {
    width: auto;
  }
  .game {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
    width: 100%;
  }
  .game.big {
    height: 100%;
    max-width: 1700px;
  }
  .board {
    display: grid;
    grid-template-columns: repeat(var(--cols), 1fr);
    gap: 8px;
  }
  .big .board {
    flex: 1;
    grid-auto-rows: auto;
    grid-template-rows: auto;
    align-content: stretch;
  }
  .cat {
    display: grid;
    place-items: center;
    padding: 10px 6px;
    border-radius: 12px;
    background: #0f172a;
    color: #fbbf24;
    font-weight: 800;
    font-size: 17px;
    text-align: center;
    text-transform: uppercase;
    letter-spacing: 0.02em;
  }
  .cell {
    all: unset;
    box-sizing: border-box;
    min-height: 70px;
    display: grid;
    place-items: center;
    border-radius: 12px;
    background: linear-gradient(160deg, #2563eb, #1d4ed8);
    color: #fde68a;
    font-family: var(--font-display);
    font-weight: 800;
    font-size: 30px;
    cursor: pointer;
    box-shadow: 0 4px 0 #1e3a8a;
  }
  .cell:hover:not(:disabled) {
    transform: translateY(-2px);
  }
  .cell.done {
    background: var(--surface-2, #e2e8f0);
    color: var(--text-dim);
    box-shadow: none;
    cursor: default;
  }
  .cell.empty {
    background: transparent;
    box-shadow: none;
  }
  .big .cat {
    font-size: clamp(16px, 2.4vh, 28px);
  }
  .big .cell {
    min-height: 11vh;
    font-size: clamp(28px, 5vh, 60px);
  }
  .winner {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    background: rgba(255, 255, 255, 0.94);
    border-radius: 20px;
  }
  .final-scores {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: var(--space-2);
    margin-top: var(--space-3);
  }
  .final-chip {
    padding: 6px 16px;
    border-radius: 999px;
    background: var(--team);
    color: #fff;
    font-weight: 700;
    font-size: clamp(16px, 2.4vh, 26px);
  }
  .trophy {
    font-size: 96px;
  }
  .winner-name {
    font-family: var(--font-display);
    font-size: clamp(32px, 6vh, 72px);
    font-weight: 800;
    color: #1d4ed8;
    text-align: center;
  }
  .f-backdrop {
    position: fixed;
    inset: 0;
    z-index: 9500;
    display: grid;
    place-items: center;
    padding: 4vh 4vw;
    background: rgba(8, 15, 35, 0.78);
  }
  .f-card {
    width: min(1000px, 100%);
    max-height: 100%;
    overflow: auto;
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
    padding: 4vh 4vw;
    border-radius: 24px;
    background: var(--bg, #fff);
    color: var(--text, #0f172a);
    border-top: 10px solid #f59e0b;
    text-align: center;
  }
  .f-title {
    font-family: var(--font-display);
    font-size: 40px;
    font-weight: 800;
  }
  .f-sub {
    margin: 0;
    font-size: 20px;
  }
  .f-teams {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
    gap: var(--space-3);
  }
  .f-team {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    padding: var(--space-3);
    border-radius: 14px;
    border-left: 8px solid var(--team);
    background: var(--surface-2, #f1f5f9);
    font-weight: 700;
    text-align: left;
  }
  .f-q {
    font-family: var(--font-display);
    font-size: clamp(26px, 4.4vh, 48px);
    font-weight: 800;
  }
  .f-choices {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: var(--space-3);
    font-size: 24px;
  }
  .f-choices span {
    padding: 6px 16px;
    border-radius: 12px;
    background: var(--surface-2, #f1f5f9);
  }
  .f-answer {
    font-size: clamp(28px, 5vh, 56px);
    font-weight: 800;
    color: #16a34a;
  }
  .f-mark {
    all: unset;
    padding: var(--space-3);
    border-radius: 14px;
    border: 3px solid var(--team);
    font-weight: 800;
    font-size: 20px;
    cursor: pointer;
    color: var(--team);
  }
  .f-mark.on {
    background: var(--team);
    color: #fff;
  }
  .center {
    justify-content: center;
  }
</style>
