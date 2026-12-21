<script lang="ts">
  import { onDestroy } from "svelte";
  import ToolPage from "#components/teacher-tools/ToolPage.svelte";
  import ClassPicker from "#components/teacher-tools/ClassPicker.svelte";
  import Presenter from "#components/teacher-tools/Presenter.svelte";
  import WheelCanvas, { indexAt } from "#components/teacher-tools/WheelCanvas.svelte";
  import { classes } from "$lib/teacher-tools/classes.svelte";
  import { displayName, parseNames } from "$lib/teacher-tools/names";
  import { randomInt, shuffle } from "$lib/teacher-tools/random";
  import { playTick, playWin } from "$lib/teacher-tools/sound";

  const CUSTOM_KEY = "gurohub.teacher.wheel.custom";

  type Source = "class" | "custom";
  let source = $state<Source>("class");
  let customText = $state(localStorage.getItem(CUSTOM_KEY) ?? "Recitation\nQuiz bee\nSing a song\nShare a story\nDraw on the board\nFree pass");
  let removed = $state<string[]>([]);
  let order = $state<string[] | null>(null);
  let rotation = $state(0);
  let spinning = $state(false);
  let winner = $state<string | null>(null);
  let seconds = $state(5);
  let sound = $state(true);
  let presenting = $state(false);
  let showNames = $state(true);

  let baseEntries = $derived(source === "class" ? classes.active.students.map(displayName) : parseNames(customText));
  let entries = $derived.by(() => {
    const kept = order ? [...order.filter((e) => baseEntries.includes(e)), ...baseEntries.filter((e) => !order!.includes(e))] : baseEntries;
    return kept.filter((e) => !removed.includes(e));
  });

  $effect(() => {
    localStorage.setItem(CUSTOM_KEY, customText);
  });

  // A new list starts with everyone back on the wheel.
  let listKey = "";
  $effect(() => {
    const key = `${source}|${baseEntries.join("|")}`;
    if (key !== listKey) {
      listKey = key;
      removed = [];
      order = null;
      winner = null;
    }
  });

  let frame = 0;
  onDestroy(() => cancelAnimationFrame(frame));

  function spin() {
    if (spinning || entries.length < 2) return;
    winner = null;
    const n = entries.length;
    const seg = (Math.PI * 2) / n;
    const pick = randomInt(n);
    const jitter = (randomInt(1000) / 1000 - 0.5) * seg * 0.7;
    const target = -((pick + 0.5) * seg) + jitter;
    const now = rotation % (Math.PI * 2);
    const delta = (((target - now) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
    const turns = Math.max(3, Math.round(seconds * 1.2));
    const from = rotation;
    const to = rotation + delta + turns * Math.PI * 2;
    const duration = Math.max(1, seconds) * 1000;
    const startTime = performance.now();
    let lastIndex = indexAt(from, n);
    spinning = true;
    const step = (t: number) => {
      const p = Math.min(1, (t - startTime) / duration);
      const eased = 1 - Math.pow(1 - p, 4);
      rotation = from + (to - from) * eased;
      const idx = indexAt(rotation, n);
      if (idx !== lastIndex) {
        lastIndex = idx;
        if (sound) playTick();
      }
      if (p < 1) {
        frame = requestAnimationFrame(step);
      } else {
        spinning = false;
        winner = entries[indexAt(rotation, n)];
        if (sound) playWin();
      }
    };
    frame = requestAnimationFrame(step);
  }

  function removeWinner() {
    if (winner) removed = [...removed, winner];
    winner = null;
  }

  function onKey(e: KeyboardEvent) {
    const tag = (e.target as HTMLElement)?.tagName;
    if (e.code === "Space" && tag !== "INPUT" && tag !== "TEXTAREA" && tag !== "SELECT" && tag !== "BUTTON") {
      e.preventDefault();
      spin();
    }
  }
</script>

<svelte:window onkeydown={onKey} />

{#snippet result(big: boolean)}
  {#if winner}
    <div class="winner" class:big role="status">
      <div class="winner-label">The wheel picked</div>
      <div class="winner-name">{winner}</div>
      <div class="row center">
        <button type="button" class="btn btn-primary" onclick={removeWinner}>Remove from wheel</button>
        <button type="button" class="btn btn-secondary" onclick={() => (winner = null)}>Keep</button>
      </div>
    </div>
  {/if}
{/snippet}

<ToolPage title="Name Wheel" subtitle="Spin a wheel of names or topics. Click the wheel or press the space bar to spin." wide>
  {#snippet actions()}
    <button type="button" class="btn btn-secondary btn-sm" onclick={() => (presenting = true)}>Show full screen</button>
  {/snippet}

  <div class="wheel-layout">
    <div class="wheel-stage">
      <WheelCanvas {entries} {rotation} size={560} onclick={spin} />
      <button type="button" class="btn btn-primary btn-lg" onclick={spin} disabled={spinning || entries.length < 2}>
        {spinning ? "Spinning…" : "Spin"}
      </button>
      {#if entries.length < 2}<p class="hint">Put at least two names on the wheel.</p>{/if}
      {@render result(false)}
    </div>

    <aside class="wheel-side surface-card tool-card">
      <div class="segmented" role="radiogroup" aria-label="What is on the wheel">
        <button type="button" class="segmented-btn" role="radio" aria-checked={source === "class"} onclick={() => (source = "class")}>Class list</button>
        <button type="button" class="segmented-btn" role="radio" aria-checked={source === "custom"} onclick={() => (source = "custom")}>My own list</button>
      </div>

      {#if source === "class"}
        <ClassPicker compact />
      {:else}
        <label class="field">
          <span class="field-label">Entries, one per line</span>
          <textarea class="input entries" rows="8" bind:value={customText}></textarea>
        </label>
      {/if}

      <div class="row">
        <button type="button" class="btn btn-secondary btn-sm" onclick={() => (order = shuffle(entries))} disabled={spinning}>Shuffle</button>
        <button type="button" class="btn btn-secondary btn-sm" onclick={() => (order = [...baseEntries].sort((a, b) => a.localeCompare(b)))} disabled={spinning}>Sort A–Z</button>
        {#if removed.length}
          <button type="button" class="btn btn-ghost btn-sm" onclick={() => (removed = [])}>Put everyone back ({removed.length})</button>
        {/if}
      </div>

      <label class="row hint">Spin time
        <input type="range" min="2" max="12" bind:value={seconds} /> {seconds} s
      </label>
      <label class="row hint"><input type="checkbox" bind:checked={sound} /> Sound</label>

      <button type="button" class="link-btn hint" onclick={() => (showNames = !showNames)}>
        {showNames ? "Hide" : "Show"} the {entries.length} on the wheel
      </button>
      {#if showNames}
        <ol class="on-wheel">
          {#each entries as e (e)}<li>{e}</li>{/each}
        </ol>
      {/if}
      {#if removed.length}
        <p class="hint">Already picked: {removed.join(", ")}</p>
      {/if}
    </aside>
  </div>
</ToolPage>

<Presenter bind:open={presenting}>
  <div class="present-wheel">
    <WheelCanvas {entries} {rotation} size={Math.min(window.innerHeight - 160, window.innerWidth - 120)} onclick={spin} />
    {@render result(true)}
  </div>
</Presenter>

<style>
  .wheel-layout {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 320px;
    gap: var(--space-5);
    align-items: start;
  }
  @media (max-width: 980px) {
    .wheel-layout {
      grid-template-columns: 1fr;
    }
  }
  .wheel-stage {
    position: relative;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-3);
  }
  .wheel-side {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
  }
  .entries {
    height: auto;
    min-height: 160px;
    padding: var(--space-2);
    line-height: 1.5;
    resize: vertical;
  }
  .on-wheel {
    margin: 0;
    padding-left: 1.4em;
    max-height: 260px;
    overflow: auto;
    font-size: var(--text-sm);
    line-height: 1.6;
  }
  .link-btn {
    align-self: flex-start;
    background: none;
    border: 0;
    padding: 0;
    cursor: pointer;
    text-decoration: underline;
  }
  .winner {
    position: absolute;
    top: 38%;
    left: 50%;
    transform: translate(-50%, -50%);
    min-width: 300px;
    max-width: 90%;
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    align-items: center;
    padding: var(--space-5);
    border-radius: var(--radius-xl, 20px);
    background: var(--popup-bg, var(--surface));
    box-shadow: 0 20px 60px rgba(0, 0, 0, 0.3);
    text-align: center;
    animation: pop 0.25s var(--ease-out, ease-out);
  }
  .winner.big {
    top: 50%;
    min-width: 40vw;
    color: var(--text);
  }
  .winner-label {
    font-size: var(--text-sm);
    color: var(--text-dim);
  }
  .winner-name {
    font-family: var(--font-display);
    font-weight: 800;
    font-size: clamp(32px, 5vw, 64px);
    color: var(--accent-text);
    line-height: 1.1;
  }
  .winner.big .winner-name {
    font-size: 9vh;
  }
  .center {
    justify-content: center;
  }
  .present-wheel {
    position: relative;
    display: flex;
    justify-content: center;
    width: 100%;
  }
  @keyframes pop {
    from {
      transform: translate(-50%, -50%) scale(0.8);
      opacity: 0;
    }
  }
</style>
