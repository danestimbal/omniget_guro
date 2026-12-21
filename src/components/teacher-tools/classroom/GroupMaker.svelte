<script lang="ts">
  import { writeText } from "@tauri-apps/plugin-clipboard-manager";
  import Presenter from "../Presenter.svelte";
  import { classes } from "$lib/teacher-tools/classes.svelte";
  import { displayName } from "$lib/teacher-tools/names";
  import { makeGroups, type GroupMode } from "$lib/teacher-tools/random";

  let mode = $state<GroupMode>("count");
  let value = $state(4);
  let groups = $state<string[][]>([]);
  let copied = $state(false);
  let presenting = $state(false);

  let students = $derived(classes.active.students);

  function make() {
    groups = makeGroups(students, mode, value);
    copied = false;
  }

  async function copy() {
    const text = groups.map((g, i) => `Group ${i + 1}\n${g.map((n) => `- ${displayName(n)}`).join("\n")}`).join("\n\n");
    try {
      await writeText(text);
      copied = true;
    } catch {
      copied = false;
    }
  }
</script>

{#snippet grid(big: boolean)}
  <div class="groups" class:big>
    {#each groups as group, i (i)}
      <div class="group-card surface-card">
        <h3>Group {i + 1} <span class="hint">({group.length})</span></h3>
        <ul>
          {#each group as name (name)}<li>{displayName(name)}</li>{/each}
        </ul>
      </div>
    {/each}
  </div>
{/snippet}

<div class="group-tool">
  <div class="row">
    <div class="segmented" role="radiogroup" aria-label="How to split">
      <button type="button" class="segmented-btn" role="radio" aria-checked={mode === "count"} onclick={() => (mode = "count")}>Number of groups</button>
      <button type="button" class="segmented-btn" role="radio" aria-checked={mode === "size"} onclick={() => (mode = "size")}>Learners per group</button>
    </div>
    <input class="input num" type="number" min="1" max="60" bind:value aria-label={mode === "count" ? "Number of groups" : "Learners per group"} />
    <button type="button" class="btn btn-primary" onclick={make} disabled={students.length === 0}>{groups.length ? "Mix again" : "Make groups"}</button>
    {#if groups.length}
      <button type="button" class="btn btn-secondary btn-sm" onclick={copy}>{copied ? "Copied" : "Copy as text"}</button>
      <button type="button" class="btn btn-secondary btn-sm" onclick={() => (presenting = true)}>Show full screen</button>
    {/if}
  </div>
  <p class="hint">{students.length} learners in {classes.active.name}. Groups are as even as possible.</p>
  {@render grid(false)}
</div>

<Presenter bind:open={presenting}>
  {@render grid(true)}
</Presenter>

<style>
  .group-tool {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
  }
  .num {
    width: 80px;
  }
  .groups {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(180px, 1fr));
    gap: var(--space-3);
  }
  .groups.big {
    width: 100%;
    grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
    font-size: 1.3em;
  }
  .group-card {
    padding: var(--space-3) var(--space-4);
  }
  .group-card h3 {
    margin: 0 0 var(--space-2);
    font-size: 1.05em;
    color: var(--accent-text);
  }
  .group-card ul {
    margin: 0;
    padding-left: 1.1em;
    line-height: 1.6;
  }
</style>
