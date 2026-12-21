<script lang="ts">
  import { classes } from "$lib/teacher-tools/classes.svelte";
  import { parseNames } from "$lib/teacher-tools/names";
  import { errorText, openDocument } from "$lib/teacher-tools/files";

  let { compact = false }: { compact?: boolean } = $props();

  let editing = $state(false);
  let draftName = $state("");
  let draftText = $state("");
  let message = $state("");

  let active = $derived(classes.active);
  let draftCount = $derived(parseNames(draftText).length);

  function startEdit() {
    draftName = active.name;
    draftText = active.students.join("\n");
    message = "";
    editing = true;
  }

  function save() {
    classes.update(active.id, { name: draftName, students: parseNames(draftText) });
    editing = false;
  }

  function newClass() {
    classes.add("New class");
    draftName = "New class";
    draftText = "";
    message = "";
    editing = true;
  }

  function removeClass() {
    if (classes.lists.length <= 1) return;
    if (!confirm(`Delete the class "${active.name}"? Its names are removed from this computer.`)) return;
    classes.remove(active.id);
    editing = false;
  }

  async function importFile() {
    message = "";
    try {
      const doc = await openDocument(["txt", "csv", "docx"]);
      if (!doc?.text) return;
      const names = parseNames(doc.text);
      draftText = [...draftText.split("\n").filter((l) => l.trim()), ...names].join("\n");
      message = `Added ${names.length} names from ${doc.name}. Check them, then save.`;
    } catch (e) {
      message = errorText(e);
    }
  }
</script>

<div class="class-picker" class:compact>
  <label class="picker-row">
    <span class="picker-label">Class</span>
    <select class="input" value={classes.activeId} onchange={(e) => classes.select(e.currentTarget.value)} disabled={editing}>
      {#each classes.lists as list (list.id)}
        <option value={list.id}>{list.name} ({list.students.length})</option>
      {/each}
    </select>
  </label>
  {#if !editing}
    <button type="button" class="btn btn-secondary btn-sm" onclick={startEdit}>Edit names</button>
    <button type="button" class="btn btn-ghost btn-sm" onclick={newClass}>New class</button>
  {/if}
</div>

{#if editing}
  <div class="class-editor surface-card">
    <label class="field">
      <span class="field-label">Class name</span>
      <input class="input" bind:value={draftName} placeholder="Grade 5 – Rizal" maxlength="60" />
    </label>
    <label class="field">
      <span class="field-label">Learners ({draftCount})</span>
      <textarea class="input names" bind:value={draftText} rows="10" placeholder={"One name per line, for example:\nDela Cruz, Juan\nSantos, Maria"}></textarea>
      <span class="field-hint">Paste from Excel or your class record. Numbers like "1." are removed, and repeated names are kept once.</span>
    </label>
    {#if message}<p class="field-hint" role="status">{message}</p>{/if}
    <div class="editor-actions">
      <button type="button" class="btn btn-primary btn-sm" onclick={save}>Save</button>
      <button type="button" class="btn btn-secondary btn-sm" onclick={() => (editing = false)}>Cancel</button>
      <button type="button" class="btn btn-ghost btn-sm" onclick={importFile}>Add from a file…</button>
      <span class="spacer"></span>
      {#if classes.lists.length > 1}
        <button type="button" class="btn btn-destructive btn-sm" onclick={removeClass}>Delete class</button>
      {/if}
    </div>
  </div>
{/if}

<style>
  .class-picker {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
  }
  .picker-row {
    display: flex;
    align-items: center;
    gap: var(--space-2);
  }
  .picker-label {
    font-size: var(--text-sm);
    color: var(--text-dim);
  }
  .picker-row select {
    min-width: 200px;
  }
  .compact .picker-row select {
    min-width: 150px;
  }
  .class-editor {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    padding: var(--space-4);
    margin-top: var(--space-3);
  }
  .names {
    height: auto;
    min-height: 180px;
    padding: var(--space-2);
    line-height: 1.5;
    resize: vertical;
  }
  .editor-actions {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
    align-items: center;
  }
  .spacer {
    flex: 1;
  }
</style>
