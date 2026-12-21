<script lang="ts">
  import { onDestroy, untrack } from "svelte";
  import { answerText, mixChoices, type Question } from "$lib/teacher-tools/questions";
  import { playAlarm } from "$lib/teacher-tools/sound";

  /**
   * A question shown big for the class: read it, show the answer, then mark
   * the team right or wrong.
   */
  let {
    question,
    heading = "",
    teamName = "",
    teamColor = "#1d4ed8",
    seconds = 0,
    sound = true,
    onresult,
    onclose,
  }: {
    question: Question;
    heading?: string;
    teamName?: string;
    teamColor?: string;
    seconds?: number;
    sound?: boolean;
    onresult: (correct: boolean) => void;
    onclose?: () => void;
  } = $props();

  const LETTERS = ["A", "B", "C", "D", "E", "F"];
  // Mixed once, when the card opens.
  const mixed = untrack(() => mixChoices(question));
  const startSeconds = untrack(() => seconds);
  let shown = $state(false);
  let left = $state(startSeconds);
  let timer: ReturnType<typeof setInterval> | null = null;

  if (startSeconds > 0) {
    timer = setInterval(() => {
      left -= 1;
      if (left <= 0) {
        stopTimer();
        if (sound) playAlarm();
      }
    }, 1000);
  }

  function stopTimer() {
    if (timer) clearInterval(timer);
    timer = null;
  }
  onDestroy(stopTimer);

  function reveal() {
    stopTimer();
    shown = true;
  }

  function onKey(e: KeyboardEvent) {
    if (e.key === "Escape" && onclose) {
      e.preventDefault();
      e.stopPropagation();
      onclose();
    } else if (e.key === "Enter" && !shown) {
      e.preventDefault();
      reveal();
    }
  }
</script>

<svelte:window onkeydowncapture={onKey} />

<div class="q-backdrop" role="dialog" aria-modal="true" aria-label="Question">
  <div class="q-card" style="--team:{teamColor}">
    <div class="q-top">
      {#if teamName}<span class="q-team">{teamName}</span>{/if}
      {#if heading}<span class="q-heading">{heading}</span>{/if}
      {#if seconds > 0 && !shown}<span class="q-timer" class:out={left <= 0}>{Math.max(0, left)}</span>{/if}
    </div>
    <div class="q-text">{question.q}</div>
    {#if mixed.choices.length > 1}
      <div class="q-choices">
        {#each mixed.choices as c, i (i)}
          <div class="q-choice" class:right={shown && i === mixed.answer} class:dim={shown && i !== mixed.answer}>
            <span class="q-letter">{LETTERS[i]}</span><span>{c}</span>
          </div>
        {/each}
      </div>
    {:else if shown}
      <div class="q-answer">{answerText(question)}</div>
    {/if}
    <div class="q-actions">
      {#if !shown}
        <button type="button" class="btn btn-primary btn-lg" onclick={reveal}>Show answer</button>
      {:else}
        <button type="button" class="btn btn-lg good" onclick={() => onresult(true)}>✓ Correct</button>
        <button type="button" class="btn btn-lg bad" onclick={() => onresult(false)}>✗ Wrong</button>
      {/if}
      {#if onclose}<button type="button" class="btn btn-ghost" onclick={onclose}>Close</button>{/if}
    </div>
  </div>
</div>

<style>
  .q-backdrop {
    position: fixed;
    inset: 0;
    z-index: 9500;
    display: grid;
    place-items: center;
    padding: 4vh 4vw;
    background: rgba(8, 15, 35, 0.72);
    animation: fade 0.15s ease-out;
  }
  .q-card {
    width: min(1100px, 100%);
    max-height: 100%;
    overflow: auto;
    display: flex;
    flex-direction: column;
    gap: 2.5vh;
    padding: 4vh 4vw;
    border-radius: 24px;
    background: var(--bg, #fff);
    color: var(--text, #0f172a);
    border-top: 10px solid var(--team);
    box-shadow: 0 30px 80px rgba(0, 0, 0, 0.4);
    animation: pop 0.2s ease-out;
  }
  .q-top {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    font-weight: 700;
  }
  .q-team {
    background: var(--team);
    color: #fff;
    padding: 4px 14px;
    border-radius: 999px;
  }
  .q-heading {
    color: var(--text-dim);
  }
  .q-timer {
    margin-left: auto;
    min-width: 64px;
    text-align: center;
    font-size: 28px;
    font-variant-numeric: tabular-nums;
    background: #0f172a;
    color: #fff;
    border-radius: 999px;
    padding: 2px 14px;
  }
  .q-timer.out {
    background: #b91c1c;
  }
  .q-text {
    font-family: var(--font-display);
    font-weight: 800;
    font-size: clamp(26px, 4.4vh, 52px);
    line-height: 1.2;
    text-align: center;
    white-space: pre-wrap;
  }
  .q-choices {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 1.6vh 1.6vw;
  }
  .q-choice {
    display: flex;
    align-items: center;
    gap: 14px;
    padding: 1.8vh 1.4vw;
    border-radius: 16px;
    background: var(--surface-2, #eef2ff);
    font-size: clamp(20px, 3.2vh, 36px);
    font-weight: 700;
    transition: opacity 0.2s;
  }
  .q-letter {
    flex: none;
    width: 1.6em;
    height: 1.6em;
    border-radius: 10px;
    display: grid;
    place-items: center;
    background: var(--team);
    color: #fff;
    font-size: 0.8em;
  }
  .q-choice.right {
    background: #16a34a;
    color: #fff;
  }
  .q-choice.right .q-letter {
    background: rgba(255, 255, 255, 0.3);
  }
  .q-choice.dim {
    opacity: 0.35;
  }
  .q-answer {
    text-align: center;
    font-size: clamp(28px, 5vh, 60px);
    font-weight: 800;
    color: #16a34a;
  }
  .q-actions {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: var(--space-3);
  }
  .good {
    background: #16a34a;
    color: #fff;
  }
  .bad {
    background: #b91c1c;
    color: #fff;
  }
  @keyframes fade {
    from {
      opacity: 0;
    }
  }
  @keyframes pop {
    from {
      transform: scale(0.92);
      opacity: 0;
    }
  }
</style>
