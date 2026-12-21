<script lang="ts">
  import { resizeTeams, type Team } from "$lib/teacher-tools/games";

  /** Number of teams and their names. */
  let { teams = $bindable(), min = 2, max = 6 }: { teams: Team[]; min?: number; max?: number } = $props();

  function setCount(n: number) {
    teams = resizeTeams(teams, Math.max(min, Math.min(max, n)));
  }
</script>

<div class="team-setup">
  <div class="row">
    <span class="hint">Teams</span>
    <div class="segmented" role="radiogroup" aria-label="Number of teams">
      {#each Array.from({ length: max - min + 1 }, (_, i) => i + min) as n (n)}
        <button type="button" class="segmented-btn" role="radio" aria-checked={teams.length === n} onclick={() => setCount(n)}>{n}</button>
      {/each}
    </div>
  </div>
  <div class="team-names">
    {#each teams as team, i (i)}
      <label class="team-name" style="--team:{team.color}">
        <span class="dot" aria-hidden="true"></span>
        <input class="input" bind:value={teams[i].name} maxlength="24" aria-label={`Name of team ${i + 1}`} />
      </label>
    {/each}
  </div>
</div>

<style>
  .team-setup {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }
  .team-names {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(170px, 1fr));
    gap: var(--space-2);
  }
  .team-name {
    display: flex;
    align-items: center;
    gap: var(--space-2);
  }
  .dot {
    flex: none;
    width: 14px;
    height: 14px;
    border-radius: 50%;
    background: var(--team);
  }
</style>
