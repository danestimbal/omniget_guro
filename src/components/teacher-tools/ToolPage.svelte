<script lang="ts">
  import type { Snippet } from "svelte";

  let {
    title,
    subtitle = "",
    actions,
    children,
    wide = false,
  }: { title: string; subtitle?: string; actions?: Snippet; children: Snippet; wide?: boolean } = $props();
</script>

<div class="tool-page" class:wide>
  <header class="tool-head">
    <div class="tool-titles">
      <h1>{title}</h1>
      {#if subtitle}<p>{subtitle}</p>{/if}
    </div>
    {#if actions}<div class="tool-actions">{@render actions()}</div>{/if}
  </header>
  {@render children()}
</div>

<style>
  .tool-page {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
    width: 100%;
    box-sizing: border-box;
    max-width: 1080px;
    margin: 0 auto;
    padding: var(--space-5) var(--space-5) var(--space-8);
    color: var(--text);
  }
  .tool-page.wide {
    max-width: 1400px;
  }
  .tool-head {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    justify-content: space-between;
    gap: var(--space-3);
  }
  .tool-titles h1 {
    margin: 0;
    font-family: var(--font-display);
    font-size: var(--text-2xl);
    font-weight: var(--display-weight, 700);
    letter-spacing: var(--track-tight, -0.01em);
  }
  .tool-titles p {
    margin: var(--space-1) 0 0;
    color: var(--text-dim);
    font-size: var(--text-base);
    max-width: 70ch;
  }
  .tool-actions {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
    align-items: center;
  }
  :global(.tool-page .tool-card) {
    padding: var(--space-4);
  }
  :global(.tool-page .row),
  :global(.presenter-body .row) {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
    align-items: center;
  }
  :global(.tool-page .hint),
  :global(.presenter-body .hint) {
    font-size: var(--text-sm);
    color: var(--text-dim);
    margin: 0;
  }
  :global(.tool-page .error-text) {
    font-size: var(--text-sm);
    color: var(--danger, #c0392b);
    margin: 0;
  }
</style>
