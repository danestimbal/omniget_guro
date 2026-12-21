<script lang="ts">
  import ToolPage from "#components/teacher-tools/ToolPage.svelte";
  import PaperPicker from "#components/teacher-tools/PaperPicker.svelte";
  import SavedNotice from "#components/teacher-tools/SavedNotice.svelte";
  import { makeQr, parseQrLines, qrCanvas, qrSheetPages, qrSvg, QR_SHEET_CSS, type QrMatrix, type QrStrength } from "$lib/teacher-tools/qr";
  import { pageSize, type PaperId } from "$lib/teacher-tools/pdf";
  import { canvasBytes, htmlPagesToPdf } from "$lib/teacher-tools/render";
  import { errorText, saveFile } from "$lib/teacher-tools/files";

  const STRENGTHS: { id: QrStrength; label: string }[] = [
    { id: "L", label: "Low" },
    { id: "M", label: "Medium" },
    { id: "Q", label: "High" },
    { id: "H", label: "Highest" },
  ];

  let mode = $state<"one" | "sheet">("one");
  let text = $state("https://gurohub.com");
  let caption = $state("");
  let strength = $state<QrStrength>("M");
  let dark = $state("#0B1530");
  let px = $state(800);
  let qr = $state<QrMatrix | null>(null);
  let qrError = $state("");

  let sheetText = $state("Lesson video | https://youtu.be/\nQuiz | https://forms.gle/\nReading | https://gurohub.com");
  let perPage = $state(6);
  let paper = $state<PaperId>("a4");

  let busy = $state("");
  let savedPath = $state<string | null>(null);
  let error = $state("");

  let svg = $derived(qr ? qrSvg(qr, { dark }) : "");
  let sheetItems = $derived(parseQrLines(sheetText));

  let seq = 0;
  $effect(() => {
    const value = text;
    const level = strength;
    const my = ++seq;
    if (!value.trim()) {
      qr = null;
      qrError = "";
      return;
    }
    const t = setTimeout(() => {
      makeQr(value, level)
        .then((m) => {
          if (my === seq) {
            qr = m;
            qrError = "";
          }
        })
        .catch((e) => {
          if (my === seq) {
            qr = null;
            qrError = errorText(e);
          }
        });
    }, 150);
    return () => clearTimeout(t);
  });

  function stem() {
    return caption.trim() || "QR code";
  }

  async function savePng() {
    if (!qr) return;
    error = "";
    try {
      const bytes = await canvasBytes(qrCanvas(qr, { px, dark, caption: caption.trim() }), "image/png");
      savedPath = await saveFile(stem(), "png", bytes);
    } catch (e) {
      error = errorText(e);
    }
  }

  async function saveSvg() {
    if (!qr) return;
    error = "";
    try {
      savedPath = await saveFile(stem(), "svg", qrSvg(qr, { dark, px }));
    } catch (e) {
      error = errorText(e);
    }
  }

  async function saveSheet() {
    error = "";
    savedPath = null;
    try {
      busy = "Making the codes…";
      const cards = [];
      for (const item of sheetItems) cards.push({ label: item.label, svg: qrSvg(await makeQr(item.value, strength), { dark }) });
      busy = "Making the PDF…";
      const bytes = await htmlPagesToPdf(qrSheetPages(cards, perPage), QR_SHEET_CSS, pageSize(paper, "portrait"));
      busy = "";
      savedPath = await saveFile("QR codes", "pdf", bytes);
    } catch (e) {
      error = errorText(e);
    } finally {
      busy = "";
    }
  }
</script>

<ToolPage title="QR Maker" subtitle="Turn a link or a short text into a QR code for handouts, worksheets or the classroom door. Made on this computer.">
  <div class="segmented tabs" role="tablist" aria-label="What to make">
    <button type="button" class="segmented-btn" role="tab" aria-selected={mode === "one"} onclick={() => (mode = "one")}>One code</button>
    <button type="button" class="segmented-btn" role="tab" aria-selected={mode === "sheet"} onclick={() => (mode = "sheet")}>A sheet of codes</button>
  </div>

  {#if mode === "one"}
    <div class="qr-layout">
      <section class="surface-card tool-card stack">
        <label class="field">
          <span class="field-label">Link or text</span>
          <textarea class="input area" rows="3" bind:value={text} placeholder="https://…"></textarea>
        </label>
        <label class="field">
          <span class="field-label">Words under the code (optional)</span>
          <input class="input" bind:value={caption} placeholder="e.g. Scan for the lesson video" maxlength="60" />
        </label>
        <div class="row">
          <span class="hint">Strength</span>
          <div class="segmented" role="radiogroup" aria-label="Strength">
            {#each STRENGTHS as s (s.id)}
              <button type="button" class="segmented-btn" role="radio" aria-checked={strength === s.id} onclick={() => (strength = s.id)}>{s.label}</button>
            {/each}
          </div>
        </div>
        <p class="hint">Higher strength still scans when the paper is folded or smudged, but makes a busier code.</p>
        <div class="row">
          <label class="hint row">Color <input type="color" bind:value={dark} /></label>
          <label class="hint row">PNG size
            <select class="input" bind:value={px}>
              <option value={400}>Small (400 px)</option>
              <option value={800}>Medium (800 px)</option>
              <option value={1600}>Large (1600 px)</option>
            </select>
          </label>
        </div>
        <div class="row">
          <button type="button" class="btn btn-primary" onclick={savePng} disabled={!qr}>Save PNG</button>
          <button type="button" class="btn btn-secondary" onclick={saveSvg} disabled={!qr}>Save SVG</button>
        </div>
        <SavedNotice path={savedPath} {error} {busy} />
      </section>
      <section class="surface-card tool-card preview">
        {#if qr}
          <div class="code">{@html svg}</div>
          {#if caption.trim()}<div class="caption">{caption}</div>{/if}
          <p class="hint">Test it with your phone camera before printing.</p>
        {:else if qrError}
          <p class="error-text">{qrError}</p>
        {:else}
          <p class="hint">Type a link to see the code.</p>
        {/if}
      </section>
    </div>
  {:else}
    <section class="surface-card tool-card stack">
      <label class="field">
        <span class="field-label">One code per line: <em>Label | link</em></span>
        <textarea class="input area" rows="8" bind:value={sheetText}></textarea>
        <span class="field-hint">{sheetItems.length} codes. The label is printed under each code.</span>
      </label>
      <div class="row">
        <label class="hint row">Per page
          <select class="input" bind:value={perPage}>
            <option value={4}>4 (big)</option>
            <option value={6}>6</option>
            <option value={12}>12</option>
            <option value={20}>20 (small)</option>
          </select>
        </label>
        <PaperPicker bind:paper showOrientation={false} />
        <button type="button" class="btn btn-primary" onclick={saveSheet} disabled={!sheetItems.length || !!busy}>Save as PDF</button>
      </div>
      <SavedNotice path={savedPath} {error} {busy} />
    </section>
  {/if}
</ToolPage>

<style>
  .tabs {
    align-self: flex-start;
  }
  .qr-layout {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 360px;
    gap: var(--space-4);
    align-items: start;
  }
  @media (max-width: 900px) {
    .qr-layout {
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
  .preview {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-2);
  }
  .code {
    width: 300px;
    max-width: 100%;
    background: #fff;
    border-radius: var(--radius-sm);
  }
  .code :global(svg) {
    display: block;
    width: 100%;
    height: auto;
  }
  .caption {
    font-weight: 600;
    text-align: center;
  }
</style>
