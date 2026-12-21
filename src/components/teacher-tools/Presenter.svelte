<script lang="ts">
  import type { Snippet } from "svelte";
  import { onDestroy } from "svelte";
  import { getCurrentWindow } from "@tauri-apps/api/window";

  /** Shows its content over the whole window (and the whole screen) for the class to see. */
  let { open = $bindable(false), children, dark = false }: { open?: boolean; children: Snippet; dark?: boolean } = $props();

  let fullscreenSet = false;

  async function setFullscreen(on: boolean) {
    try {
      await getCurrentWindow().setFullscreen(on);
      fullscreenSet = on;
    } catch {
      // Not in the desktop app (or not allowed): the overlay still covers the window.
    }
  }

  $effect(() => {
    if (open) void setFullscreen(true);
    else if (fullscreenSet) void setFullscreen(false);
  });

  onDestroy(() => {
    if (fullscreenSet) void setFullscreen(false);
  });

  function onKey(e: KeyboardEvent) {
    if (open && e.key === "Escape") {
      e.preventDefault();
      open = false;
    }
  }
</script>

<svelte:window onkeydown={onKey} />

{#if open}
  <div class="presenter" class:dark role="dialog" aria-modal="true" aria-label="Shown to the class">
    <button type="button" class="btn btn-secondary btn-sm presenter-close" onclick={() => (open = false)}>Exit (Esc)</button>
    <div class="presenter-body">{@render children()}</div>
  </div>
{/if}

<style>
  .presenter {
    position: fixed;
    inset: 0;
    z-index: 9000;
    display: flex;
    flex-direction: column;
    background: var(--bg, #fff);
    color: var(--text);
  }
  .presenter.dark {
    background: #0b1530;
    color: #fff;
  }
  .presenter-close {
    position: absolute;
    top: 16px;
    right: 16px;
    z-index: 1;
  }
  .presenter-body {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    padding: 48px;
  }
</style>
