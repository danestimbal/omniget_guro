<script lang="ts">
  import ToolPage from "#components/teacher-tools/ToolPage.svelte";
  import PaperPicker from "#components/teacher-tools/PaperPicker.svelte";
  import SavedNotice from "#components/teacher-tools/SavedNotice.svelte";
  import { WORKSHEET_CSS, WORKSHEET_KINDS, worksheetPages, type WorksheetKind } from "$lib/teacher-tools/worksheet-html";
  import { pageSize, type PaperId } from "$lib/teacher-tools/pdf";
  import { CSS_DPI, htmlPagesToPdf } from "$lib/teacher-tools/render";
  import { errorText, saveFile } from "$lib/teacher-tools/files";

  let kind = $state<WorksheetKind>("wordsearch");
  let texts = $state<Record<WorksheetKind, string>>(Object.fromEntries(WORKSHEET_KINDS.map((k) => [k.id, k.sample])) as Record<WorksheetKind, string>);
  let titles = $state<Record<WorksheetKind, string>>({ wordsearch: "Fruits Word Search", crossword: "The Philippines", matching: "Parts of the Body", scramble: "School Words", tracing: "Let's Write" });
  let instructions = $state<Record<WorksheetKind, string>>(Object.fromEntries(WORKSHEET_KINDS.map((k) => [k.id, k.instructions])) as Record<WorksheetKind, string>);
  let answerKey = $state(true);
  let diagonal = $state(true);
  let paper = $state<PaperId>("a4");
  let version = $state(0);
  let previewPage = $state(0);
  let busy = $state("");
  let savedPath = $state<string | null>(null);
  let error = $state("");
  let previewBox: HTMLDivElement | undefined = $state();
  let boxWidth = $state(600);

  let info = $derived(WORKSHEET_KINDS.find((k) => k.id === kind)!);
  let built = $derived.by(() => {
    void version;
    return worksheetPages({ kind, title: titles[kind], instructions: instructions[kind], text: texts[kind], answerKey, diagonal });
  });
  let size = $derived(pageSize(paper, "portrait"));
  let pageW = $derived(Math.round(size.widthIn * CSS_DPI));
  let pageH = $derived(Math.round(size.heightIn * CSS_DPI));
  let scale = $derived(boxWidth / pageW);
  let shown = $derived(built.pages[Math.min(previewPage, built.pages.length - 1)] ?? "");

  $effect(() => {
    void kind;
    previewPage = 0;
  });

  $effect(() => {
    if (!previewBox) return;
    const ro = new ResizeObserver(() => (boxWidth = previewBox!.clientWidth));
    ro.observe(previewBox);
    return () => ro.disconnect();
  });

  async function savePdf() {
    error = "";
    savedPath = null;
    busy = "Making the PDF…";
    try {
      const bytes = await htmlPagesToPdf(built.pages, WORKSHEET_CSS, size);
      busy = "";
      savedPath = await saveFile(titles[kind] || info.label, "pdf", bytes);
    } catch (e) {
      error = errorText(e);
    } finally {
      busy = "";
    }
  }
</script>

<svelte:head>{@html `<style>${WORKSHEET_CSS}</style>`}</svelte:head>

<ToolPage title="Worksheet Maker" subtitle="Make printable word searches, crosswords, matching types, scrambled words and tracing sheets from your own words." wide>
  {#snippet actions()}
    <PaperPicker bind:paper showOrientation={false} />
    <button type="button" class="btn btn-primary" onclick={savePdf} disabled={!!busy || !built.pages.length}>Save as PDF</button>
  {/snippet}

  <SavedNotice path={savedPath} {error} {busy} />

  <div class="segmented kinds" role="tablist" aria-label="Kind of worksheet">
    {#each WORKSHEET_KINDS as k (k.id)}
      <button type="button" class="segmented-btn" role="tab" aria-selected={kind === k.id} onclick={() => (kind = k.id)}>{k.label}</button>
    {/each}
  </div>

  <div class="ws-layout">
    <section class="surface-card tool-card stack">
      <label class="field"><span class="field-label">Title</span><input class="input" bind:value={titles[kind]} /></label>
      <label class="field"><span class="field-label">Directions</span><textarea class="input area" rows="2" bind:value={instructions[kind]}></textarea></label>
      <label class="field">
        <span class="field-label">Words</span>
        <textarea class="input area words" rows="12" bind:value={texts[kind]}></textarea>
        <span class="field-hint">{info.help}</span>
      </label>
      {#if kind === "wordsearch"}<label class="hint row"><input type="checkbox" bind:checked={diagonal} /> Diagonal words too</label>{/if}
      {#if kind !== "tracing"}<label class="hint row"><input type="checkbox" bind:checked={answerKey} /> Add an answer key page</label>{/if}
      {#if kind !== "tracing"}<button type="button" class="btn btn-secondary btn-sm mix" onclick={() => version++}>Mix again</button>{/if}
      {#each built.notes as note (note)}<p class="hint warn">{note}</p>{/each}
    </section>

    <div class="preview-col">
      <div class="row">
        <span class="hint">Preview</span>
        {#if built.pages.length > 1}
          <button type="button" class="btn btn-ghost btn-sm" onclick={() => (previewPage = Math.max(0, previewPage - 1))} disabled={previewPage === 0}>◀</button>
          <span class="hint">Page {previewPage + 1} of {built.pages.length}</span>
          <button type="button" class="btn btn-ghost btn-sm" onclick={() => (previewPage = Math.min(built.pages.length - 1, previewPage + 1))} disabled={previewPage >= built.pages.length - 1}>▶</button>
        {/if}
      </div>
      <div class="preview-box" bind:this={previewBox} style:height="{pageH * scale}px">
        <div class="preview-page" style:width="{pageW}px" style:height="{pageH}px" style:transform="scale({scale})">
          {@html shown}
        </div>
      </div>
    </div>
  </div>
</ToolPage>

<style>
  .kinds {
    align-self: flex-start;
  }
  .ws-layout {
    display: grid;
    grid-template-columns: minmax(300px, 400px) minmax(0, 1fr);
    gap: var(--space-5);
    align-items: start;
  }
  @media (max-width: 1000px) {
    .ws-layout {
      grid-template-columns: 1fr;
    }
  }
  .stack {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
  }
  .area {
    height: auto;
    padding: var(--space-2);
    line-height: 1.5;
    resize: vertical;
  }
  .words {
    font-family: var(--font-mono, monospace);
  }
  .mix {
    align-self: flex-start;
  }
  .warn {
    color: var(--warning, #b45309);
  }
  .preview-col {
    position: sticky;
    top: var(--space-3);
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }
  .preview-box {
    position: relative;
    width: 100%;
    max-width: 720px;
    overflow: hidden;
    border-radius: var(--radius-sm);
    box-shadow: 0 6px 24px rgba(0, 0, 0, 0.18);
  }
  .preview-page {
    position: absolute;
    top: 0;
    left: 0;
    transform-origin: top left;
    background: #fff;
    overflow: hidden;
  }
</style>
