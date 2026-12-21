<script lang="ts">
  import { openFile, showInFolder } from "$lib/teacher-tools/files";

  let { path = null, error = "", busy = "" }: { path?: string | null; error?: string; busy?: string } = $props();

  let fileName = $derived(path ? path.split(/[\\/]/).pop() : "");
</script>

{#if busy}
  <p class="saved-note" role="status"><span class="spinner"></span>{busy}</p>
{:else if error}
  <p class="saved-note error" role="alert">{error}</p>
{:else if path}
  <p class="saved-note" role="status">
    Saved <strong>{fileName}</strong>
    <button type="button" class="btn btn-secondary btn-sm" onclick={() => openFile(path!)}>Open</button>
    <button type="button" class="btn btn-ghost btn-sm" onclick={() => showInFolder(path!)}>Show in folder</button>
  </p>
{/if}

<style>
  .saved-note {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
    margin: 0;
    font-size: var(--text-sm);
    color: var(--text-dim);
  }
  .saved-note strong {
    color: var(--text);
    font-weight: 600;
  }
  .saved-note.error {
    color: var(--danger, #c0392b);
  }
  .spinner {
    width: 14px;
    height: 14px;
  }
</style>
