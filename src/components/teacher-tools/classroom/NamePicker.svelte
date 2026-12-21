<script lang="ts">
  import Presenter from "../Presenter.svelte";
  import { classes } from "$lib/teacher-tools/classes.svelte";
  import { displayName } from "$lib/teacher-tools/names";
  import { pickOne, randomInt } from "$lib/teacher-tools/random";
  import { playTick, playWin } from "$lib/teacher-tools/sound";

  let noRepeat = $state(true);
  let sound = $state(true);
  let picked = $state<string[]>([]);
  let current = $state("");
  let rolling = $state(false);
  let presenting = $state(false);
  let listKey = $state("");

  let students = $derived(classes.active.students);
  let pool = $derived(noRepeat ? students.filter((s) => !picked.includes(s)) : students);

  // A different class (or edited names) starts a fresh round.
  $effect(() => {
    const key = `${classes.activeId}|${students.join("|")}`;
    if (key !== listKey) {
      listKey = key;
      picked = [];
      current = "";
    }
  });

  function pick() {
    if (rolling || students.length === 0) return;
    if (pool.length === 0) picked = [];
    const choices = pool.length ? pool : students;
    const winner = pickOne(choices)!;
    rolling = true;
    let step = 0;
    const steps = 14;
    const roll = () => {
      if (step < steps) {
        current = students[randomInt(students.length)];
        if (sound) playTick();
        step++;
        setTimeout(roll, 40 + step * 12);
      } else {
        current = winner;
        picked = [...picked, winner];
        rolling = false;
        if (sound) playWin();
      }
    };
    roll();
  }

  function onKey(e: KeyboardEvent) {
    const tag = (e.target as HTMLElement)?.tagName;
    if (presenting && (e.code === "Space" || e.code === "Enter") && tag !== "INPUT") {
      e.preventDefault();
      pick();
    }
  }
</script>

<svelte:window onkeydown={onKey} />

{#snippet stage(big: boolean)}
  <div class="stage" class:big class:rolling>
    <div class="name">{current ? displayName(current) : students.length ? "Ready?" : "Add names first"}</div>
    {#if !big}<div class="hint">{pool.length} of {students.length} not picked yet</div>{/if}
  </div>
  <div class="row center">
    <button type="button" class="btn btn-primary btn-lg" onclick={pick} disabled={rolling || students.length === 0}>Pick a name</button>
  </div>
{/snippet}

<div class="picker-tool">
  <div class="row">
    <label class="row hint"><input type="checkbox" bind:checked={noRepeat} /> Don't pick the same learner twice</label>
    <label class="row hint"><input type="checkbox" bind:checked={sound} /> Sound</label>
    <button type="button" class="btn btn-secondary btn-sm" onclick={() => (presenting = true)}>Show full screen</button>
    <button type="button" class="btn btn-ghost btn-sm" onclick={() => { picked = []; current = ""; }}>Start over</button>
  </div>

  {@render stage(false)}

  {#if picked.length}
    <div class="history">
      <span class="hint">Picked so far:</span>
      {#each picked as name, i (i)}<span class="tag">{displayName(name)}</span>{/each}
    </div>
  {/if}
</div>

<Presenter bind:open={presenting}>
  {@render stage(true)}
  <p class="hint">Press the space bar to pick.</p>
</Presenter>

<style>
  .picker-tool {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
  }
  .stage {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-2);
    padding: var(--space-6) var(--space-3);
    border-radius: var(--radius-lg);
    background: color-mix(in srgb, var(--accent) 8%, transparent);
  }
  .stage.big {
    background: none;
    padding: 0 0 48px;
  }
  .name {
    font-family: var(--font-display);
    font-weight: 700;
    font-size: clamp(36px, 6vw, 72px);
    color: var(--accent-text);
    text-align: center;
    line-height: 1.1;
  }
  .stage.big .name {
    font-size: min(12vw, 18vh);
  }
  .stage.rolling .name {
    color: var(--text-dim);
  }
  .center {
    justify-content: center;
  }
  .history {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-1);
    align-items: center;
  }
</style>
