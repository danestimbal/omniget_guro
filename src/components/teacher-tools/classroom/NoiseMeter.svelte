<script lang="ts">
  import { onDestroy } from "svelte";
  import Presenter from "../Presenter.svelte";
  import { playShush } from "$lib/teacher-tools/sound";

  let running = $state(false);
  let level = $state(0);
  let limit = $state(65);
  let sound = $state(true);
  let tooLoud = $state(false);
  let error = $state("");
  let presenting = $state(false);

  let stream: MediaStream | null = null;
  let ac: AudioContext | null = null;
  let frame = 0;
  let loudSince = 0;
  let lastShush = 0;

  let status = $derived(level >= limit ? "Too loud!" : level >= limit * 0.75 ? "Getting loud" : "Nice and quiet");

  async function start() {
    error = "";
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
    } catch {
      error = "The microphone could not be used. Check that one is connected and that Windows lets apps use it (Settings → Privacy → Microphone).";
      return;
    }
    ac = new AudioContext();
    const analyser = ac.createAnalyser();
    analyser.fftSize = 2048;
    ac.createMediaStreamSource(stream).connect(analyser);
    const data = new Float32Array(analyser.fftSize);
    running = true;
    const loop = () => {
      analyser.getFloatTimeDomainData(data);
      let sum = 0;
      for (const v of data) sum += v * v;
      const rms = Math.sqrt(sum / data.length);
      // About 0 for silence and 100 for shouting near the microphone.
      const db = 20 * Math.log10(Math.max(rms, 1e-5));
      const target = Math.min(100, Math.max(0, (db + 60) * (100 / 55)));
      level = level * 0.85 + target * 0.15;
      const now = performance.now();
      if (level >= limit) {
        loudSince ||= now;
        tooLoud = now - loudSince > 800;
        if (tooLoud && sound && now - lastShush > 4000) {
          lastShush = now;
          playShush();
        }
      } else {
        loudSince = 0;
        tooLoud = false;
      }
      frame = requestAnimationFrame(loop);
    };
    loop();
  }

  function stop() {
    cancelAnimationFrame(frame);
    stream?.getTracks().forEach((t) => t.stop());
    stream = null;
    void ac?.close();
    ac = null;
    running = false;
    level = 0;
    tooLoud = false;
  }

  onDestroy(stop);
</script>

{#snippet meter(big: boolean)}
  <div class="meter-wrap" class:big class:alarm={tooLoud}>
    <div class="status">{running ? status : "Microphone off"}</div>
    <div class="meter" role="meter" aria-valuemin="0" aria-valuemax="100" aria-valuenow={Math.round(level)} aria-label="Noise level">
      <div class="meter-fill" style:width="{level}%"></div>
      <div class="meter-limit" style:left="{limit}%" title="Limit"></div>
    </div>
  </div>
{/snippet}

<div class="noise-tool">
  <div class="row">
    {#if running}
      <button type="button" class="btn btn-secondary" onclick={stop}>Stop</button>
    {:else}
      <button type="button" class="btn btn-primary" onclick={start}>Start listening</button>
    {/if}
    <label class="row hint">Limit <input type="range" min="20" max="95" bind:value={limit} /> </label>
    <label class="row hint"><input type="checkbox" bind:checked={sound} /> Chime when too loud</label>
    <button type="button" class="btn btn-secondary btn-sm" onclick={() => (presenting = true)}>Show full screen</button>
  </div>
  {#if error}<p class="error-text">{error}</p>{/if}
  {@render meter(false)}
  <p class="hint">Only the loudness is measured. Nothing is recorded or saved.</p>
</div>

<Presenter bind:open={presenting}>
  {@render meter(true)}
</Presenter>

<style>
  .noise-tool {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
  }
  .meter-wrap {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-3);
    padding: var(--space-5);
    border-radius: var(--radius-lg);
    transition: background 0.2s;
  }
  .meter-wrap.big {
    width: 90vw;
  }
  .meter-wrap.alarm {
    background: color-mix(in srgb, var(--danger, #c0392b) 18%, transparent);
  }
  .status {
    font-family: var(--font-display);
    font-weight: 700;
    font-size: clamp(28px, 4vw, 48px);
  }
  .big .status {
    font-size: 10vh;
  }
  .alarm .status {
    color: var(--danger, #c0392b);
  }
  .meter {
    position: relative;
    width: 100%;
    max-width: 900px;
    height: 36px;
    border-radius: 999px;
    background: var(--fill-2, rgba(0, 0, 0, 0.08));
    overflow: hidden;
  }
  .big .meter {
    max-width: none;
    height: 72px;
  }
  .meter-fill {
    height: 100%;
    background: linear-gradient(90deg, #16a34a 0%, #16a34a 45%, #f59e0b 70%, #dc2626 100%);
    background-size: 900px 100%;
    transition: width 0.08s linear;
  }
  .big .meter-fill {
    background-size: 90vw 100%;
  }
  .meter-limit {
    position: absolute;
    top: 0;
    bottom: 0;
    width: 3px;
    background: var(--text);
    opacity: 0.6;
  }
</style>
