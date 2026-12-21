<script lang="ts">
  import { onDestroy, onMount, tick } from "svelte";
  import ToolPage from "#components/teacher-tools/ToolPage.svelte";
  import Presenter from "#components/teacher-tools/Presenter.svelte";
  import { base64ToBytes, errorText, openDocument } from "$lib/teacher-tools/files";
  import { pdfText } from "$lib/teacher-tools/pdftext";
  import { preferredVoice, sentences, sortVoices } from "$lib/teacher-tools/speech";

  const PREFS_KEY = "gurohub.teacher.readaloud";
  const prefs = (() => {
    try {
      return JSON.parse(localStorage.getItem(PREFS_KEY) ?? "{}") as { voice?: string; rate?: number; pitch?: number; size?: number };
    } catch {
      return {};
    }
  })();

  let text = $state(
    "Ang pagong at ang matsing ay magkaibigan. One day, they found a banana tree by the river.\n\nPaste a story, a lesson or instructions here, or open a Word, PDF or text file. Then press Read aloud. Click any sentence to start reading from there.",
  );
  let fileName = $state("");
  let voices = $state<SpeechSynthesisVoice[]>([]);
  let voiceName = $state(prefs.voice ?? "");
  let rate = $state(prefs.rate ?? 0.9);
  let pitch = $state(prefs.pitch ?? 1);
  let fontSize = $state(prefs.size ?? 22);
  let mode = $state<"edit" | "read">("edit");
  let playing = $state(false);
  let index = $state(0);
  let error = $state("");
  let loading = $state("");
  let presenting = $state(false);

  let parts = $derived(sentences(text));
  let voice = $derived(voices.find((v) => v.name === voiceName) ?? null);
  let supported = typeof speechSynthesis !== "undefined";

  $effect(() => {
    localStorage.setItem(PREFS_KEY, JSON.stringify({ voice: voiceName, rate, pitch, size: fontSize }));
  });

  function loadVoices() {
    if (!supported) return;
    voices = sortVoices(speechSynthesis.getVoices());
    if (!voices.some((v) => v.name === voiceName)) voiceName = preferredVoice(voices)?.name ?? "";
  }

  onMount(() => {
    loadVoices();
    if (supported) speechSynthesis.addEventListener("voiceschanged", loadVoices);
    return () => {
      if (supported) speechSynthesis.removeEventListener("voiceschanged", loadVoices);
    };
  });

  onDestroy(() => {
    if (supported) speechSynthesis.cancel();
  });

  let session = 0;

  function speakFrom(i: number) {
    if (!supported || !parts.length) return;
    const my = ++session;
    speechSynthesis.cancel();
    index = Math.max(0, Math.min(i, parts.length - 1));
    playing = true;
    mode = "read";
    const say = () => {
      if (my !== session) return;
      if (index >= parts.length) {
        playing = false;
        index = 0;
        return;
      }
      const u = new SpeechSynthesisUtterance(parts[index]);
      if (voice) {
        u.voice = voice;
        u.lang = voice.lang;
      }
      u.rate = rate;
      u.pitch = pitch;
      u.onend = () => {
        if (my !== session) return;
        index++;
        say();
      };
      u.onerror = (e) => {
        if (my !== session || e.error === "interrupted" || e.error === "canceled") return;
        error = `The voice stopped: ${e.error}.`;
        playing = false;
      };
      speechSynthesis.speak(u);
      void tick().then(() => document.getElementById(`ra-s-${index}`)?.scrollIntoView({ block: "center", behavior: "smooth" }));
    };
    say();
  }

  function stop() {
    session++;
    if (supported) speechSynthesis.cancel();
    playing = false;
  }

  async function openFile() {
    error = "";
    try {
      const doc = await openDocument(["txt", "md", "docx", "pdf"]);
      if (!doc) return;
      stop();
      loading = `Opening ${doc.name}…`;
      const body = doc.kind === "pdf" && doc.base64 ? await pdfText(base64ToBytes(doc.base64)) : (doc.text ?? "");
      if (!body.trim()) {
        error = doc.kind === "pdf" ? "This PDF has no text to read (it may be scanned pictures)." : "This file has no text.";
        return;
      }
      text = body;
      fileName = doc.name;
      index = 0;
      mode = "read";
    } catch (e) {
      error = errorText(e);
    } finally {
      loading = "";
    }
  }
</script>

{#snippet reading(big: boolean)}
  <div class="reading" class:big style:font-size="{big ? fontSize * 1.6 : fontSize}px">
    {#each parts as s, i (i)}
      <!-- svelte-ignore a11y_click_events_have_key_events -->
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <span id={big ? undefined : `ra-s-${i}`} class="sentence" class:now={playing && i === index} onclick={() => speakFrom(i)}>{s}</span>{" "}
    {/each}
  </div>
{/snippet}

{#snippet player()}
  <div class="row">
    {#if playing}
      <button type="button" class="btn btn-primary" onclick={stop}>Stop</button>
    {:else}
      <button type="button" class="btn btn-primary" onclick={() => speakFrom(index)} disabled={!parts.length || !supported}>
        {index > 0 ? "Continue" : "Read aloud"}
      </button>
      {#if index > 0}<button type="button" class="btn btn-secondary" onclick={() => speakFrom(0)}>From the start</button>{/if}
    {/if}
    <button type="button" class="btn btn-ghost" onclick={() => speakFrom(index - 1)} disabled={!parts.length}>◀ Back</button>
    <button type="button" class="btn btn-ghost" onclick={() => speakFrom(index + 1)} disabled={!parts.length}>Next ▶</button>
  </div>
{/snippet}

<ToolPage title="Read Aloud" subtitle="Reads stories, lessons and instructions aloud, sentence by sentence, with the sentence highlighted.">
  {#snippet actions()}
    <button type="button" class="btn btn-secondary btn-sm" onclick={openFile}>Open a file…</button>
    <button type="button" class="btn btn-secondary btn-sm" onclick={() => (presenting = true)} disabled={!parts.length}>Show full screen</button>
  {/snippet}

  {#if !supported}
    <p class="error-text">Reading aloud is not available on this computer.</p>
  {/if}

  <section class="surface-card tool-card settings">
    <label class="field voice">
      <span class="field-label">Voice</span>
      <select class="input" bind:value={voiceName}>
        {#each voices as v (v.name)}<option value={v.name}>{v.name} ({v.lang})</option>{/each}
      </select>
    </label>
    <label class="field">
      <span class="field-label">Speed {rate.toFixed(1)}×</span>
      <input type="range" min="0.5" max="1.6" step="0.1" bind:value={rate} />
    </label>
    <label class="field">
      <span class="field-label">Pitch {pitch.toFixed(1)}</span>
      <input type="range" min="0.6" max="1.4" step="0.1" bind:value={pitch} />
    </label>
    <label class="field">
      <span class="field-label">Text size {fontSize}</span>
      <input type="range" min="14" max="44" step="2" bind:value={fontSize} />
    </label>
    <p class="hint wide">The voices are the ones installed in Windows. To add Filipino or other voices: Windows Settings → Time & language → Speech → Add voices.</p>
  </section>

  <section class="surface-card tool-card">
    <div class="row head">
      <div class="segmented" role="tablist" aria-label="View">
        <button type="button" class="segmented-btn" role="tab" aria-selected={mode === "edit"} onclick={() => { stop(); mode = "edit"; }}>Edit text</button>
        <button type="button" class="segmented-btn" role="tab" aria-selected={mode === "read"} onclick={() => (mode = "read")}>Reading view</button>
      </div>
      {#if fileName}<span class="hint">From {fileName}</span>{/if}
      <span class="hint">{parts.length} sentences</span>
    </div>
    {#if loading}<p class="hint">{loading}</p>{/if}
    {#if error}<p class="error-text">{error}</p>{/if}
    {#if mode === "edit"}
      <textarea class="input text" bind:value={text} oninput={() => (index = 0)} aria-label="Text to read" style:font-size="{Math.min(fontSize, 20)}px"></textarea>
    {:else}
      {@render reading(false)}
    {/if}
    {@render player()}
  </section>
</ToolPage>

<Presenter bind:open={presenting}>
  <div class="present-read">
    {@render reading(true)}
  </div>
  {@render player()}
</Presenter>

<style>
  .settings {
    display: grid;
    grid-template-columns: 2fr 1fr 1fr 1fr;
    gap: var(--space-3) var(--space-4);
    align-items: end;
  }
  .settings .wide {
    grid-column: 1 / -1;
  }
  @media (max-width: 900px) {
    .settings {
      grid-template-columns: 1fr 1fr;
    }
  }
  .head {
    justify-content: flex-start;
    margin-bottom: var(--space-3);
  }
  .text {
    width: 100%;
    height: auto;
    min-height: 320px;
    padding: var(--space-3);
    line-height: 1.6;
    resize: vertical;
    margin-bottom: var(--space-3);
  }
  .reading {
    max-height: 480px;
    overflow: auto;
    padding: var(--space-3);
    margin-bottom: var(--space-3);
    line-height: 1.7;
    white-space: pre-wrap;
  }
  .reading.big {
    max-height: none;
    max-width: 1200px;
    margin: 0 auto;
  }
  .present-read {
    flex: 1;
    width: 100%;
    overflow: auto;
    margin-bottom: 24px;
  }
  .sentence {
    border-radius: 6px;
    cursor: pointer;
    padding: 1px 2px;
  }
  .sentence:hover {
    background: var(--fill-1, rgba(0, 0, 0, 0.05));
  }
  .sentence.now {
    background: color-mix(in srgb, var(--brand-amber, #d97706) 35%, transparent);
  }
</style>
