<script lang="ts">
  import { onMount } from "svelte";
  import { invoke } from "@tauri-apps/api/core";
  import { listen } from "@tauri-apps/api/event";
  import { getCurrentWindow } from "@tauri-apps/api/window";
  import ToolPage from "#components/teacher-tools/ToolPage.svelte";
  import { errorText } from "$lib/teacher-tools/files";

  type PenState = { open: boolean; drawing: boolean };

  let pen = $state<PenState>({ open: false, drawing: false });
  let minimize = $state(localStorage.getItem("gurohub.teacher.pen.minimize") !== "0");
  let error = $state("");
  let busy = $state(false);

  $effect(() => {
    localStorage.setItem("gurohub.teacher.pen.minimize", minimize ? "1" : "0");
  });

  async function start() {
    error = "";
    busy = true;
    try {
      pen = await invoke<PenState>("screen_pen_open");
      if (minimize) await getCurrentWindow().minimize();
    } catch (e) {
      error = errorText(e);
    } finally {
      busy = false;
    }
  }

  async function setDrawing(drawing: boolean) {
    try {
      pen = await invoke<PenState>("screen_pen_set_drawing", { drawing });
    } catch (e) {
      error = errorText(e);
    }
  }

  async function close() {
    try {
      pen = await invoke<PenState>("screen_pen_close");
    } catch (e) {
      error = errorText(e);
    }
  }

  onMount(() => {
    let unlisten: (() => void) | undefined;
    void listen<PenState>("screen-pen://state", (e) => (pen = { open: e.payload.open, drawing: e.payload.drawing })).then((u) => (unlisten = u));
    void invoke<PenState>("screen_pen_state").then((s) => (pen = s)).catch(() => {});
    return () => unlisten?.();
  });

  const KEYS: [string, string][] = [
    ["Ctrl + Alt + P", "Switch between drawing and using the mouse"],
    ["Ctrl + Alt + C", "Clear the drawing"],
    ["Ctrl + Alt + Q", "Close Screen Pen"],
    ["Esc", "Use the mouse (while drawing)"],
    ["Ctrl + Z", "Undo"],
    ["P  H  L  A  B  O  E", "Pen, highlighter, line, arrow, box, circle, eraser"],
    ["1 – 6", "Colors"],
    ["W / K", "White board / black board behind your drawing"],
  ];
</script>

<ToolPage title="Screen Pen" subtitle="Draw, highlight and point on top of anything on your screen: slides, videos, PDFs or websites. Clear it when you're done.">
  <section class="surface-card tool-card pen-card">
    {#if pen.open}
      <p class="status"><span class="dot" class:on={pen.drawing}></span>Screen Pen is on — {pen.drawing ? "drawing" : "mouse mode"}.</p>
      <div class="row">
        {#if pen.drawing}
          <button type="button" class="btn btn-secondary" onclick={() => setDrawing(false)}>Use the mouse</button>
        {:else}
          <button type="button" class="btn btn-primary" onclick={() => setDrawing(true)}>Draw</button>
        {/if}
        <button type="button" class="btn btn-destructive" onclick={close}>Close Screen Pen</button>
      </div>
    {:else}
      <div class="row">
        <button type="button" class="btn btn-primary btn-lg" onclick={start} disabled={busy}>Start Screen Pen</button>
        <label class="row hint"><input type="checkbox" bind:checked={minimize} /> Minimize GuroHub when it starts</label>
      </div>
      <p class="hint">It opens on the screen GuroHub is on. Use it over a slideshow on the projector.</p>
    {/if}
    {#if error}<p class="error-text">{error}</p>{/if}
  </section>

  <section class="surface-card tool-card">
    <h2 class="keys-title">Keys</h2>
    <dl class="keys">
      {#each KEYS as [k, what] (k)}
        <dt><kbd class="kbd">{k}</kbd></dt>
        <dd>{what}</dd>
      {/each}
    </dl>
  </section>
</ToolPage>

<style>
  .pen-card {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
  }
  .status {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    margin: 0;
    font-weight: 600;
  }
  .dot {
    width: 10px;
    height: 10px;
    border-radius: 50%;
    background: var(--text-dim);
  }
  .dot.on {
    background: #16a34a;
  }
  .keys-title {
    margin: 0 0 var(--space-3);
    font-size: var(--text-lg);
  }
  .keys {
    display: grid;
    grid-template-columns: max-content 1fr;
    gap: var(--space-2) var(--space-4);
    margin: 0;
  }
  .keys dt {
    white-space: nowrap;
  }
  .keys dd {
    margin: 0;
    color: var(--text-dim);
  }
</style>
