<script lang="ts">
  import { onDestroy } from "svelte";
  import Presenter from "../Presenter.svelte";
  import { playAlarm } from "$lib/teacher-tools/sound";

  type Mode = "countdown" | "stopwatch";
  const PRESETS = [1, 2, 3, 5, 10, 15, 20, 30];

  let mode = $state<Mode>("countdown");
  let minutes = $state(5);
  let seconds = $state(0);
  let total = $state(300_000);
  let elapsed = $state(0);
  let running = $state(false);
  let finished = $state(false);
  let sound = $state(true);
  let presenting = $state(false);

  let startedAt = 0;
  let base = 0;
  let timer: ReturnType<typeof setInterval> | null = null;

  let remaining = $derived(Math.max(0, total - elapsed));
  let shown = $derived(mode === "countdown" ? remaining : elapsed);
  let fraction = $derived(mode === "countdown" && total > 0 ? remaining / total : 0);
  let display = $derived(format(shown, mode === "countdown"));
  let warning = $derived(mode === "countdown" && running && remaining <= 10_000);

  function format(ms: number, roundUp: boolean): string {
    const s = roundUp ? Math.ceil(ms / 1000) : Math.floor(ms / 1000);
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const sec = String(s % 60).padStart(2, "0");
    return h ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
  }

  function tick() {
    elapsed = base + (performance.now() - startedAt);
    if (mode === "countdown" && elapsed >= total) {
      elapsed = total;
      stop();
      finished = true;
      if (sound) playAlarm();
    }
  }

  function start() {
    if (mode === "countdown" && remaining <= 0) reset();
    finished = false;
    startedAt = performance.now();
    base = elapsed;
    running = true;
    timer = setInterval(tick, 100);
  }

  function stop() {
    if (timer) clearInterval(timer);
    timer = null;
    if (running) elapsed = base + (performance.now() - startedAt);
    running = false;
  }

  function reset() {
    stop();
    elapsed = 0;
    finished = false;
    total = (Math.max(0, minutes) * 60 + Math.max(0, seconds)) * 1000;
  }

  function preset(min: number) {
    mode = "countdown";
    minutes = min;
    seconds = 0;
    reset();
  }

  function setMode(next: Mode) {
    mode = next;
    reset();
  }

  function addMinute() {
    total += 60_000;
    finished = false;
  }

  onDestroy(stop);

  function onKey(e: KeyboardEvent) {
    const tag = (e.target as HTMLElement)?.tagName;
    if (e.code === "Space" && tag !== "INPUT" && tag !== "TEXTAREA" && tag !== "BUTTON") {
      e.preventDefault();
      if (running) stop();
      else start();
    }
  }
</script>

<svelte:window onkeydown={onKey} />

{#snippet face(big: boolean)}
  <div class="face" class:big class:warning class:finished>
    {#if mode === "countdown"}
      <div class="bar"><div class="bar-fill" style:width="{fraction * 100}%"></div></div>
    {/if}
    <div class="digits" aria-live="off">{display}</div>
    {#if finished}<div class="done">Time's up!</div>{/if}
  </div>
{/snippet}

{#snippet controls()}
  <div class="row controls">
    {#if running}
      <button type="button" class="btn btn-primary btn-lg" onclick={stop}>Pause</button>
    {:else}
      <button type="button" class="btn btn-primary btn-lg" onclick={start}>{elapsed > 0 && !finished ? "Resume" : "Start"}</button>
    {/if}
    <button type="button" class="btn btn-secondary btn-lg" onclick={reset}>Reset</button>
    {#if mode === "countdown"}<button type="button" class="btn btn-ghost btn-lg" onclick={addMinute}>+1 min</button>{/if}
  </div>
{/snippet}

<div class="timer-tool">
  <div class="row">
    <div class="segmented" role="radiogroup" aria-label="Timer kind">
      <button type="button" class="segmented-btn" role="radio" aria-checked={mode === "countdown"} onclick={() => setMode("countdown")}>Countdown</button>
      <button type="button" class="segmented-btn" role="radio" aria-checked={mode === "stopwatch"} onclick={() => setMode("stopwatch")}>Stopwatch</button>
    </div>
    <label class="row hint"><input type="checkbox" bind:checked={sound} /> Ring when time is up</label>
    <button type="button" class="btn btn-secondary btn-sm" onclick={() => (presenting = true)}>Show full screen</button>
  </div>

  {#if mode === "countdown"}
    <div class="row">
      {#each PRESETS as p (p)}
        <button type="button" class="btn btn-tinted btn-sm" onclick={() => preset(p)}>{p} min</button>
      {/each}
      <span class="custom">
        <input class="input num" type="number" min="0" max="180" bind:value={minutes} onchange={reset} aria-label="Minutes" /> min
        <input class="input num" type="number" min="0" max="59" bind:value={seconds} onchange={reset} aria-label="Seconds" /> sec
      </span>
    </div>
  {/if}

  {@render face(false)}
  {@render controls()}
  <p class="hint">Press the space bar to start or pause.</p>
</div>

<Presenter bind:open={presenting}>
  {@render face(true)}
  {@render controls()}
</Presenter>

<style>
  .timer-tool {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
  }
  .custom {
    display: inline-flex;
    align-items: center;
    gap: var(--space-1);
    margin-left: var(--space-2);
    font-size: var(--text-sm);
    color: var(--text-dim);
  }
  .num {
    width: 70px;
  }
  .face {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-3);
    padding: var(--space-5) 0;
  }
  .digits {
    font-family: var(--font-display);
    font-variant-numeric: tabular-nums;
    font-weight: 700;
    font-size: clamp(64px, 12vw, 160px);
    line-height: 1;
    color: var(--accent-text);
  }
  .face.big .digits {
    font-size: min(28vw, 50vh);
  }
  .face.warning .digits {
    color: var(--brand-amber, #d97706);
  }
  .face.finished .digits {
    color: var(--danger, #c0392b);
    animation: blink 1s steps(2, start) 4;
  }
  .done {
    font-size: var(--text-2xl);
    font-weight: 700;
    color: var(--danger, #c0392b);
  }
  .face.big .done {
    font-size: 6vh;
  }
  .bar {
    width: min(720px, 90%);
    height: 12px;
    border-radius: 999px;
    background: var(--fill-2, rgba(0, 0, 0, 0.08));
    overflow: hidden;
  }
  .face.big .bar {
    width: 80vw;
    height: 20px;
  }
  .bar-fill {
    height: 100%;
    background: linear-gradient(90deg, var(--accent), var(--brand-amber, #d97706));
    transition: width 0.1s linear;
  }
  .controls {
    justify-content: center;
  }
  @keyframes blink {
    to {
      visibility: hidden;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .face.finished .digits {
      animation: none;
    }
  }
</style>
