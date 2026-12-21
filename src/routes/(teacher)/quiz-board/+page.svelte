<script lang="ts">
  import ToolPage from "#components/teacher-tools/ToolPage.svelte";
  import Presenter from "#components/teacher-tools/Presenter.svelte";
  import QuestionSetPicker from "#components/teacher-tools/games/QuestionSetPicker.svelte";
  import TeamSetup from "#components/teacher-tools/games/TeamSetup.svelte";
  import Scoreboard from "#components/teacher-tools/games/Scoreboard.svelte";
  import QuestionCard from "#components/teacher-tools/games/QuestionCard.svelte";
  import { questionBank } from "$lib/teacher-tools/questions.svelte";
  import { applySurprise, defaultTeams, leaders, makeTiles, SURPRISES, type Team, type Tile } from "$lib/teacher-tools/games";
  import { playAlarm, playWin } from "$lib/teacher-tools/sound";

  type Result = "right" | "wrong" | "surprise";

  let teams = $state<Team[]>(defaultTeams(2));
  let tileCount = $state(20);
  let surprises = $state(true);
  let seconds = $state(0);
  let sound = $state(true);

  let playing = $state(false);
  let presenting = $state(false);
  let tiles = $state<Tile[]>([]);
  let results = $state<(Result | null)[]>([]);
  let scores = $state<number[]>([]);
  let turn = $state(0);
  let openIndex = $state(-1);

  let questions = $derived(questionBank.questions);
  let open = $derived(openIndex >= 0 ? tiles[openIndex] : null);
  let finished = $derived(playing && results.length > 0 && results.every((r) => r !== null));
  let winners = $derived(finished ? leaders(scores) : []);

  function start() {
    if (!questions.length) return;
    tiles = makeTiles(questions, tileCount, surprises);
    results = tiles.map(() => null);
    scores = teams.map(() => 0);
    turn = 0;
    openIndex = -1;
    playing = true;
  }

  function nextTurn() {
    turn = (turn + 1) % teams.length;
  }

  function finishTile(result: Result) {
    results[openIndex] = result;
    openIndex = -1;
    nextTurn();
    if (results.every((r) => r !== null) && sound) playWin();
  }

  function answered(correct: boolean) {
    const tile = open;
    if (tile?.kind !== "question") return;
    if (correct) {
      scores[turn] += tile.points;
      if (sound) playWin();
    }
    finishTile(correct ? "right" : "wrong");
  }

  function surprise(target = -1) {
    const tile = open;
    if (tile?.kind !== "surprise") return;
    scores = applySurprise(scores, turn, tile.surprise, tile.amount, target);
    if (sound) (tile.surprise === "lose" ? playAlarm : playWin)();
    finishTile("surprise");
  }

  function adjust(i: number, delta: number) {
    scores[i] += delta;
  }

  function endGame() {
    if (!confirm("End this game? The scores are cleared.")) return;
    playing = false;
    presenting = false;
  }
</script>

{#snippet board(big: boolean)}
  <div class="game" class:big>
    <Scoreboard {teams} {scores} {turn} onpick={(i) => (turn = i)} onadjust={big ? undefined : adjust} {big} />
    <div class="tiles" style="--cols:{Math.ceil(Math.sqrt(tiles.length * 1.6))}">
      {#each tiles as tile, i (i)}
        {@const r = results[i]}
        <button type="button" class="tile" class:done={r !== null} onclick={() => (openIndex = i)} disabled={r !== null}
          aria-label={r === null ? `Tile ${i + 1}` : `Tile ${i + 1}, used`}>
          {#if r === null}{i + 1}{:else if r === "right"}✓{:else if r === "wrong"}✗{:else}{tile.kind === "surprise" ? SURPRISES[tile.surprise].emoji : ""}{/if}
        </button>
      {/each}
    </div>
    {#if finished}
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

<ToolPage title="Quiz Board" subtitle="Teams take turns picking a tile and answering. Watch out for surprise tiles!" wide>
  {#snippet actions()}
    {#if playing}
      <button type="button" class="btn btn-primary btn-sm" onclick={() => (presenting = true)}>Show full screen</button>
      <button type="button" class="btn btn-secondary btn-sm" onclick={start}>New board</button>
      <button type="button" class="btn btn-ghost btn-sm" onclick={endGame}>End game</button>
    {/if}
  {/snippet}

  {#if !playing}
    <div class="setup surface-card tool-card">
      <QuestionSetPicker />
      <TeamSetup bind:teams />
      <div class="row">
        <label class="row hint">Tiles
          <select class="input small" bind:value={tileCount}>
            {#each [10, 16, 20, 24, 30, 40] as n (n)}<option value={n}>{n}</option>{/each}
          </select>
        </label>
        <label class="row hint">Timer
          <select class="input small" bind:value={seconds}>
            <option value={0}>Off</option>
            {#each [10, 15, 20, 30, 45, 60] as n (n)}<option value={n}>{n} seconds</option>{/each}
          </select>
        </label>
        <label class="row hint"><input type="checkbox" bind:checked={surprises} /> Surprise tiles</label>
        <label class="row hint"><input type="checkbox" bind:checked={sound} /> Sound</label>
      </div>
      {#if surprises}
        <p class="hint">Surprise tiles: {Object.values(SURPRISES).map((s) => `${s.emoji} ${s.title.replace("!", "")}`).join(", ")}.</p>
      {/if}
      <div class="row">
        <button type="button" class="btn btn-primary btn-lg" onclick={start} disabled={!questions.length}>Start game</button>
        {#if !questions.length}<p class="hint">This set has no questions yet. Add some in the Question Bank.</p>{/if}
      </div>
    </div>
  {:else}
    {@render board(false)}
    <p class="hint">Click a team's score to give it the turn. Use −5 and +5 to fix a score. Press Enter to show the answer.</p>
  {/if}
</ToolPage>

<Presenter bind:open={presenting}>
  {@render board(true)}
</Presenter>

{#if open?.kind === "question"}
  <QuestionCard
    question={open.question}
    heading={`${open.points} points`}
    teamName={teams[turn]?.name}
    teamColor={teams[turn]?.color}
    {seconds}
    {sound}
    onresult={answered}
    onclose={() => (openIndex = -1)}
  />
{:else if open?.kind === "surprise"}
  {@const info = SURPRISES[open.surprise]}
  <div class="s-backdrop" role="dialog" aria-modal="true" aria-label="Surprise tile">
    <div class="s-card" style="--team:{teams[turn]?.color}">
      <div class="s-emoji">{info.emoji}</div>
      <div class="s-title">{info.title}</div>
      <div class="s-text"><strong>{teams[turn]?.name}:</strong> {info.text(open.amount)}</div>
      {#if info.needsTarget && teams.length > 1}
        <div class="s-targets">
          {#each teams as t, i (i)}
            {#if i !== turn}
              <button type="button" class="btn btn-lg s-target" style="--team:{t.color}" onclick={() => surprise(i)}>{t.name}</button>
            {/if}
          {/each}
        </div>
      {:else}
        <button type="button" class="btn btn-primary btn-lg" onclick={() => surprise()}>OK</button>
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
    max-width: 1600px;
  }
  .tiles {
    display: grid;
    grid-template-columns: repeat(var(--cols), 1fr);
    gap: 10px;
  }
  .big .tiles {
    flex: 1;
    gap: 1.4vh;
    grid-auto-rows: 1fr;
  }
  .tile {
    all: unset;
    box-sizing: border-box;
    min-height: 74px;
    display: grid;
    place-items: center;
    border-radius: 16px;
    background: linear-gradient(160deg, #2563eb, #1d4ed8);
    color: #fff;
    font-family: var(--font-display);
    font-weight: 800;
    font-size: 30px;
    cursor: pointer;
    box-shadow: 0 4px 0 #1e3a8a;
    transition: transform 0.1s ease;
  }
  .tile:nth-child(even) {
    background: linear-gradient(160deg, #f59e0b, #d97706);
    box-shadow: 0 4px 0 #92400e;
  }
  .tile:hover:not(:disabled) {
    transform: translateY(-2px) scale(1.03);
  }
  .tile.done {
    background: var(--surface-2, #e2e8f0);
    color: var(--text-dim);
    box-shadow: none;
    cursor: default;
    font-size: 24px;
  }
  .big .tile {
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
    animation: pop 0.3s ease-out;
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
  .s-backdrop {
    position: fixed;
    inset: 0;
    z-index: 9500;
    display: grid;
    place-items: center;
    background: rgba(8, 15, 35, 0.72);
  }
  .s-card {
    width: min(760px, 92vw);
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-4);
    padding: 5vh 4vw;
    border-radius: 24px;
    background: var(--bg, #fff);
    color: var(--text, #0f172a);
    border-top: 10px solid var(--team);
    text-align: center;
    animation: pop 0.25s ease-out;
  }
  .s-emoji {
    font-size: 96px;
    line-height: 1;
  }
  .s-title {
    font-family: var(--font-display);
    font-size: 48px;
    font-weight: 800;
  }
  .s-text {
    font-size: 26px;
  }
  .s-targets {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: var(--space-3);
  }
  .s-target {
    background: var(--team);
    color: #fff;
  }
  @keyframes pop {
    from {
      transform: scale(0.9);
      opacity: 0;
    }
  }
</style>
