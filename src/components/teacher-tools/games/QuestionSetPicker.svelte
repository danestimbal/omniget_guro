<script lang="ts">
  import { questionBank } from "$lib/teacher-tools/questions.svelte";

  /** Picks the question set a game uses; the sets are edited in the Question Bank. */
  let { note = "" }: { note?: string } = $props();
</script>

<div class="set-picker">
  <label class="set-row">
    <span class="set-label">Questions</span>
    <select class="input" value={questionBank.activeId} onchange={(e) => questionBank.select(e.currentTarget.value)}>
      {#each questionBank.sets as set (set.id)}
        <option value={set.id}>{set.title}</option>
      {/each}
    </select>
  </label>
  <span class="hint">{questionBank.questions.length} questions{note ? ` · ${note}` : ""}</span>
  <a class="btn btn-ghost btn-sm" href="/question-bank">Edit questions</a>
</div>

<style>
  .set-picker {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
  }
  .set-row {
    display: flex;
    align-items: center;
    gap: var(--space-2);
  }
  .set-label {
    font-size: var(--text-sm);
    color: var(--text-dim);
  }
  .set-row select {
    min-width: 220px;
  }
</style>
