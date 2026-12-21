<script lang="ts">
  import { leaders, type Team } from "$lib/teacher-tools/games";

  /** Team scores. Clicking a team makes it the team whose turn it is. */
  let {
    teams,
    scores,
    turn = -1,
    onpick,
    onadjust,
    big = false,
  }: {
    teams: Team[];
    scores: number[];
    turn?: number;
    onpick?: (i: number) => void;
    onadjust?: (i: number, delta: number) => void;
    big?: boolean;
  } = $props();

  let top = $derived(scores.some((s) => s !== 0) ? leaders(scores) : []);
</script>

<div class="scoreboard" class:big>
  {#each teams as team, i (i)}
    <div class="team" class:turn={turn === i} style="--team:{team.color}">
      <button type="button" class="team-main" onclick={() => onpick?.(i)} disabled={!onpick} aria-pressed={turn === i}>
        <span class="team-name">{top.includes(i) ? "👑 " : ""}{team.name}</span>
        <span class="team-score">{scores[i] ?? 0}</span>
        {#if turn === i}<span class="turn-tag">Turn</span>{/if}
      </button>
      {#if onadjust}
        <div class="adjust">
          <button type="button" aria-label={`Take 5 points from ${team.name}`} onclick={() => onadjust(i, -5)}>−5</button>
          <button type="button" aria-label={`Give 5 points to ${team.name}`} onclick={() => onadjust(i, 5)}>+5</button>
        </div>
      {/if}
    </div>
  {/each}
</div>

<style>
  .scoreboard {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(130px, 1fr));
    gap: var(--space-2);
    width: 100%;
  }
  .team {
    border-radius: var(--radius-lg, 14px);
    background: var(--team);
    color: #fff;
    overflow: hidden;
    box-shadow: 0 3px 0 rgba(0, 0, 0, 0.18);
    transition: transform 0.15s ease;
  }
  .team.turn {
    outline: 4px solid #fbbf24;
    outline-offset: 2px;
    transform: translateY(-2px);
  }
  .team-main {
    all: unset;
    box-sizing: border-box;
    width: 100%;
    display: flex;
    flex-direction: column;
    align-items: center;
    padding: var(--space-2) var(--space-3);
    cursor: pointer;
    position: relative;
  }
  .team-main:disabled {
    cursor: default;
  }
  .team-name {
    font-weight: 700;
    font-size: var(--text-sm);
    text-align: center;
  }
  .team-score {
    font-family: var(--font-display);
    font-weight: 800;
    font-size: 30px;
    line-height: 1.1;
    font-variant-numeric: tabular-nums;
  }
  .turn-tag {
    position: absolute;
    top: 4px;
    right: 6px;
    font-size: 10px;
    font-weight: 800;
    text-transform: uppercase;
    background: #fbbf24;
    color: #0f172a;
    border-radius: 999px;
    padding: 1px 6px;
  }
  .adjust {
    display: flex;
    border-top: 1px solid rgba(255, 255, 255, 0.25);
  }
  .adjust button {
    all: unset;
    flex: 1;
    text-align: center;
    padding: 3px 0;
    font-size: var(--text-sm);
    font-weight: 700;
    cursor: pointer;
  }
  .adjust button:hover {
    background: rgba(255, 255, 255, 0.15);
  }
  .big .team-name {
    font-size: 20px;
  }
  .big .team-score {
    font-size: 48px;
  }
</style>
