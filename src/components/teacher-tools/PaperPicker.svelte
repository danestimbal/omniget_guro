<script lang="ts">
  import { PAPERS, type Orientation, type PaperId } from "$lib/teacher-tools/pdf";

  let {
    paper = $bindable<PaperId>("a4"),
    orientation = $bindable<Orientation>("portrait"),
    showOrientation = true,
  }: { paper?: PaperId; orientation?: Orientation; showOrientation?: boolean } = $props();
</script>

<div class="paper-picker">
  <label class="paper-field">
    <span>Paper</span>
    <select class="input" bind:value={paper}>
      {#each PAPERS as p (p.id)}<option value={p.id}>{p.label}</option>{/each}
    </select>
  </label>
  {#if showOrientation}
    <div class="segmented" role="radiogroup" aria-label="Orientation">
      <button type="button" class="segmented-btn" role="radio" aria-checked={orientation === "portrait"} onclick={() => (orientation = "portrait")}>Portrait</button>
      <button type="button" class="segmented-btn" role="radio" aria-checked={orientation === "landscape"} onclick={() => (orientation = "landscape")}>Landscape</button>
    </div>
  {/if}
</div>

<style>
  .paper-picker {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
    align-items: center;
  }
  .paper-field {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    font-size: var(--text-sm);
    color: var(--text-dim);
  }
</style>
