<script lang="ts">
  import { onMount } from "svelte";
  import { invoke } from "@tauri-apps/api/core";
  import { listen } from "@tauri-apps/api/event";
  import { drawStroke, hits, PEN_COLORS, PEN_SIZES, type PenTool, type Point, type Stroke } from "$lib/teacher-tools/pen";

  type Board = "none" | "white" | "black";
  const TOOLS: { id: PenTool; label: string; key: string }[] = [
    { id: "pen", label: "Pen", key: "P" },
    { id: "highlighter", label: "Highlighter", key: "H" },
    { id: "line", label: "Line", key: "L" },
    { id: "arrow", label: "Arrow", key: "A" },
    { id: "rect", label: "Box", key: "B" },
    { id: "ellipse", label: "Circle", key: "O" },
    { id: "eraser", label: "Eraser", key: "E" },
  ];

  let canvas: HTMLCanvasElement | undefined = $state();
  let strokes = $state.raw<Stroke[]>([]);
  let undone = $state.raw<Stroke[]>([]);
  let tool = $state<PenTool>("pen");
  let color = $state(PEN_COLORS[0]);
  let size = $state(PEN_SIZES[1]);
  let board = $state<Board>("none");
  let drawing = $state(true);
  let barAtBottom = $state(false);
  let current: Stroke | null = null;
  let erasing = false;

  function redraw() {
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const dpr = window.devicePixelRatio || 1;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    for (const s of strokes) drawStroke(ctx, s);
    if (current) drawStroke(ctx, current);
  }

  function resize() {
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(window.innerWidth * dpr);
    canvas.height = Math.round(window.innerHeight * dpr);
    redraw();
  }

  function pos(e: PointerEvent): Point {
    return { x: e.clientX, y: e.clientY };
  }

  function eraseAt(p: Point) {
    const next = strokes.filter((s) => !hits(s, p, size * 2 + 6));
    if (next.length !== strokes.length) {
      undone = [];
      strokes = next;
      redraw();
    }
  }

  function down(e: PointerEvent) {
    if (e.button !== 0 || !drawing) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    if (tool === "eraser") {
      erasing = true;
      eraseAt(pos(e));
      return;
    }
    current = { tool, color, width: size, points: [pos(e)] };
    redraw();
  }

  function move(e: PointerEvent) {
    if (erasing) {
      eraseAt(pos(e));
      return;
    }
    if (!current) return;
    if (current.tool === "pen" || current.tool === "highlighter") current.points.push(pos(e));
    else current.points = [current.points[0], pos(e)];
    redraw();
  }

  function up() {
    erasing = false;
    if (!current) return;
    strokes = [...strokes, current];
    undone = [];
    current = null;
    redraw();
  }

  function undo() {
    if (!strokes.length) return;
    undone = [...undone, strokes[strokes.length - 1]];
    strokes = strokes.slice(0, -1);
    redraw();
  }

  function redo() {
    if (!undone.length) return;
    strokes = [...strokes, undone[undone.length - 1]];
    undone = undone.slice(0, -1);
    redraw();
  }

  function clearAll() {
    strokes = [];
    undone = [];
    current = null;
    redraw();
  }

  function setDrawing(on: boolean) {
    void invoke("screen_pen_set_drawing", { drawing: on }).catch(() => {});
  }

  function close() {
    void invoke("screen_pen_close").catch(() => {});
  }

  function onKey(e: KeyboardEvent) {
    const k = e.key.toLowerCase();
    if ((e.ctrlKey || e.metaKey) && k === "z") {
      e.preventDefault();
      if (e.shiftKey) redo();
      else undo();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && k === "y") {
      e.preventDefault();
      redo();
      return;
    }
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    if (e.key === "Escape") return setDrawing(false);
    if (e.key === "Delete") return clearAll();
    const t = TOOLS.find((x) => x.key.toLowerCase() === k);
    if (t) tool = t.id;
    const n = Number(e.key);
    if (n >= 1 && n <= PEN_COLORS.length) color = PEN_COLORS[n - 1];
    if (k === "w") board = board === "white" ? "none" : "white";
    if (k === "k") board = board === "black" ? "none" : "black";
  }

  onMount(() => {
    const root = document.documentElement;
    const prev = [root.style.background, document.body.style.background];
    root.style.background = "transparent";
    document.body.style.background = "transparent";
    resize();
    let unlisten: (() => void) | undefined;
    void listen<{ open: boolean; drawing: boolean; action?: string }>("screen-pen://state", (ev) => {
      drawing = ev.payload.drawing;
      if (ev.payload.action === "clear") clearAll();
    }).then((u) => (unlisten = u));
    void invoke<{ drawing: boolean }>("screen_pen_state").then((s) => (drawing = s.drawing)).catch(() => {});
    return () => {
      unlisten?.();
      root.style.background = prev[0];
      document.body.style.background = prev[1];
    };
  });
</script>

<svelte:window onresize={resize} onkeydown={onKey} />

<div class="overlay board-{board}" class:drawing class:eraser={tool === "eraser"}>
  <canvas
    bind:this={canvas}
    onpointerdown={down}
    onpointermove={move}
    onpointerup={up}
    onpointercancel={up}
  ></canvas>

  <div class="bar" class:bottom={barAtBottom} class:asleep={!drawing}>
    {#if drawing}
      <div class="pen-group">
        {#each TOOLS as t (t.id)}
          <button type="button" class:on={tool === t.id} title="{t.label} ({t.key})" onclick={() => (tool = t.id)}>{t.label}</button>
        {/each}
      </div>
      <div class="pen-group">
        {#each PEN_COLORS as c, i (c)}
          <button type="button" class="swatch" class:on={color === c} style:background={c} title="Color {i + 1}" aria-label="Color {i + 1}" onclick={() => { color = c; if (tool === "eraser") tool = "pen"; }}></button>
        {/each}
      </div>
      <div class="pen-group">
        {#each PEN_SIZES as s (s)}
          <button type="button" class="size" class:on={size === s} title="Thickness {s}" aria-label="Thickness {s}" onclick={() => (size = s)}><span style:width="{s + 2}px" style:height="{s + 2}px"></span></button>
        {/each}
      </div>
      <div class="pen-group">
        <button type="button" onclick={undo} disabled={!strokes.length} title="Undo (Ctrl+Z)">Undo</button>
        <button type="button" onclick={clearAll} title="Clear (Delete or Ctrl+Alt+C)">Clear</button>
        <button type="button" class:on={board === "white"} onclick={() => (board = board === "white" ? "none" : "white")} title="White board (W)">White</button>
        <button type="button" class:on={board === "black"} onclick={() => (board = board === "black" ? "none" : "black")} title="Black board (K)">Black</button>
      </div>
      <div class="pen-group">
        <button type="button" onclick={() => setDrawing(false)} title="Use the mouse (Esc). Ctrl+Alt+P to draw again.">Mouse</button>
        <button type="button" onclick={() => (barAtBottom = !barAtBottom)} title="Move this bar">{barAtBottom ? "▲" : "▼"}</button>
        <button type="button" class="close" onclick={close} title="Close Screen Pen (Ctrl+Alt+Q)">Close</button>
      </div>
    {:else}
      <span class="sleep-note">Mouse mode · <b>Ctrl+Alt+P</b> to draw · <b>Ctrl+Alt+Q</b> to close</span>
    {/if}
  </div>
</div>

<style>
  :global(html),
  :global(body) {
    background: transparent !important;
    margin: 0;
    overflow: hidden;
  }
  .overlay {
    position: fixed;
    inset: 0;
    cursor: default;
  }
  .overlay.drawing {
    /* Almost invisible, so the window keeps getting the mouse while drawing. */
    background: rgba(255, 255, 255, 0.004);
    cursor: crosshair;
  }
  .overlay.drawing.eraser {
    cursor: cell;
  }
  .overlay.board-white {
    background: #ffffff;
  }
  .overlay.board-black {
    background: #14261c;
  }
  canvas {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    touch-action: none;
  }
  .bar {
    position: fixed;
    top: 12px;
    left: 50%;
    transform: translateX(-50%);
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    align-items: center;
    padding: 6px 8px;
    border-radius: 14px;
    background: rgba(11, 21, 48, 0.92);
    color: #fff;
    font: 13px/1 "Segoe UI", system-ui, sans-serif;
    box-shadow: 0 8px 30px rgba(0, 0, 0, 0.35);
    user-select: none;
  }
  .bar.bottom {
    top: auto;
    bottom: 12px;
  }
  .bar.asleep {
    opacity: 0.75;
    pointer-events: none;
  }
  .pen-group {
    display: flex;
    gap: 3px;
    padding-right: 6px;
    border-right: 1px solid rgba(255, 255, 255, 0.15);
  }
  .pen-group:last-child {
    border-right: 0;
    padding-right: 0;
  }
  .bar button {
    min-width: 30px;
    height: 30px;
    padding: 0 9px;
    border: 0;
    border-radius: 8px;
    background: transparent;
    color: #fff;
    font: inherit;
    cursor: pointer;
  }
  .bar button:hover:not(:disabled) {
    background: rgba(255, 255, 255, 0.12);
  }
  .bar button.on {
    background: #1c4ed8;
  }
  .bar button:disabled {
    opacity: 0.4;
    cursor: default;
  }
  .bar .swatch {
    width: 26px;
    min-width: 26px;
    height: 26px;
    padding: 0;
    border-radius: 50%;
    box-shadow: inset 0 0 0 2px rgba(255, 255, 255, 0.35);
  }
  .bar .swatch.on {
    box-shadow: 0 0 0 3px #fbbf24;
    background-clip: padding-box;
  }
  .bar .size {
    display: grid;
    place-items: center;
  }
  .bar .size span {
    display: block;
    border-radius: 50%;
    background: #fff;
  }
  .bar .close {
    background: rgba(220, 38, 38, 0.85);
  }
  .sleep-note {
    padding: 6px 8px;
  }
</style>
