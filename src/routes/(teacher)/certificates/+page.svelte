<script lang="ts">
  import ToolPage from "#components/teacher-tools/ToolPage.svelte";
  import ClassPicker from "#components/teacher-tools/ClassPicker.svelte";
  import PaperPicker from "#components/teacher-tools/PaperPicker.svelte";
  import SavedNotice from "#components/teacher-tools/SavedNotice.svelte";
  import { classes } from "$lib/teacher-tools/classes.svelte";
  import { displayName, parseNames } from "$lib/teacher-tools/names";
  import { CERT_CSS, DEFAULT_CERT, NAME_FONTS, certificateHtml, type CertData } from "$lib/teacher-tools/certificate";
  import { pageSize, type Orientation, type PaperId } from "$lib/teacher-tools/pdf";
  import { CSS_DPI, fileToDataUrl, htmlPagesToPdf } from "$lib/teacher-tools/render";
  import { errorText, saveFile } from "$lib/teacher-tools/files";

  const KEY = "gurohub.teacher.certificate.v1";

  function load(): { data: CertData; paper: PaperId; orientation: Orientation } {
    try {
      const raw = JSON.parse(localStorage.getItem(KEY) ?? "null");
      if (raw?.data) return { data: { ...DEFAULT_CERT, ...raw.data }, paper: raw.paper ?? "a4", orientation: raw.orientation ?? "landscape" };
    } catch {
      // Start over with the defaults.
    }
    return { data: structuredClone(DEFAULT_CERT), paper: "a4", orientation: "landscape" };
  }

  const saved = load();
  let data = $state<CertData>(saved.data);
  let paper = $state<PaperId>(saved.paper);
  let orientation = $state<Orientation>(saved.orientation);
  let source = $state<"class" | "typed">("class");
  let typed = $state("");
  let flipNames = $state(true);
  let skip = $state<string[]>([]);
  let previewIndex = $state(0);
  let busy = $state("");
  let savedPath = $state<string | null>(null);
  let error = $state("");
  let previewBox: HTMLDivElement | undefined = $state();
  let boxWidth = $state(720);

  $effect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify({ data: $state.snapshot(data), paper, orientation }));
    } catch {
      // Logos may be too big to remember; everything else still works.
    }
  });

  let rawNames = $derived(source === "class" ? classes.active.students : parseNames(typed));
  let names = $derived(rawNames.filter((n) => !skip.includes(n)).map((n) => (flipNames ? displayName(n) : n)));
  let size = $derived(pageSize(paper, orientation));
  let pageW = $derived(Math.round(size.widthIn * CSS_DPI));
  let pageH = $derived(Math.round(size.heightIn * CSS_DPI));
  let scale = $derived(boxWidth / pageW);
  let previewName = $derived(names[Math.min(previewIndex, Math.max(0, names.length - 1))] ?? "Juan Dela Cruz");
  let previewHtml = $derived(certificateHtml(data, previewName).replace('class="cert ', `class="cert cert-${orientation} `));

  $effect(() => {
    if (!previewBox) return;
    const ro = new ResizeObserver(() => (boxWidth = previewBox!.clientWidth));
    ro.observe(previewBox);
    return () => ro.disconnect();
  });

  async function pickLogo(side: "logoLeft" | "logoRight", e: Event) {
    const file = (e.currentTarget as HTMLInputElement).files?.[0];
    if (!file) return;
    if (file.size > 1_500_000) {
      error = "That picture is too big. Use a logo under 1.5 MB.";
      return;
    }
    data[side] = await fileToDataUrl(file);
  }

  function toggleSkip(name: string) {
    skip = skip.includes(name) ? skip.filter((n) => n !== name) : [...skip, name];
  }

  async function makePdf() {
    if (!names.length) return;
    error = "";
    savedPath = null;
    try {
      busy = `Making certificate 1 of ${names.length}…`;
      const pages = names.map((n) => certificateHtml(data, n).replace('class="cert ', `class="cert cert-${orientation} `));
      const bytes = await htmlPagesToPdf(pages, CERT_CSS, size, {
        onProgress: (done, total) => (busy = done < total ? `Making certificate ${done + 1} of ${total}…` : "Saving…"),
      });
      busy = "";
      savedPath = await saveFile(`${data.title} - ${source === "class" ? classes.active.name : "certificates"}`, "pdf", bytes);
    } catch (e) {
      error = errorText(e);
    } finally {
      busy = "";
    }
  }

  function addSignatory() {
    if (data.signatories.length < 4) data.signatories.push({ name: "", position: "" });
  }
</script>

<svelte:head>{@html `<style>${CERT_CSS}</style>`}</svelte:head>

<ToolPage title="Certificate Maker" subtitle="Make one certificate for each learner and save them all in one PDF, ready to print." wide>
  {#snippet actions()}
    <button type="button" class="btn btn-primary" onclick={makePdf} disabled={!names.length || !!busy}>Save {names.length} as PDF</button>
  {/snippet}

  <SavedNotice path={savedPath} {error} {busy} />

  <div class="cert-layout">
    <div class="form">
      <section class="surface-card tool-card stack">
        <h2>Who gets one</h2>
        <div class="segmented" role="radiogroup" aria-label="Names from">
          <button type="button" class="segmented-btn" role="radio" aria-checked={source === "class"} onclick={() => (source = "class")}>Class list</button>
          <button type="button" class="segmented-btn" role="radio" aria-checked={source === "typed"} onclick={() => (source = "typed")}>Type names</button>
        </div>
        {#if source === "class"}
          <ClassPicker compact />
          <details>
            <summary class="hint">Leave some learners out ({skip.filter((s) => rawNames.includes(s)).length} left out)</summary>
            <div class="skip-list">
              {#each rawNames as n (n)}
                <label class="hint"><input type="checkbox" checked={!skip.includes(n)} onchange={() => toggleSkip(n)} /> {n}</label>
              {/each}
            </div>
          </details>
        {:else}
          <textarea class="input area" rows="6" bind:value={typed} placeholder="One name per line"></textarea>
        {/if}
        <label class="hint row"><input type="checkbox" bind:checked={flipNames} /> Write "Dela Cruz, Juan" as "Juan Dela Cruz"</label>
        <label class="hint row"><input type="checkbox" bind:checked={data.upperName} /> Names in CAPITAL letters</label>
      </section>

      <section class="surface-card tool-card stack">
        <h2>Design</h2>
        <div class="segmented" role="radiogroup" aria-label="Design">
          {#each [["classic", "Classic"], ["modern", "Modern"], ["simple", "Simple"]] as [id, label] (id)}
            <button type="button" class="segmented-btn" role="radio" aria-checked={data.design === id} onclick={() => (data.design = id as CertData["design"])}>{label}</button>
          {/each}
        </div>
        <div class="row">
          <label class="hint row">Name style
            <select class="input" bind:value={data.nameFont}>
              {#each NAME_FONTS as f (f.id)}<option value={f.id}>{f.label}</option>{/each}
            </select>
          </label>
          <label class="hint row">Color <input type="color" bind:value={data.accent} /></label>
        </div>
        <PaperPicker bind:paper bind:orientation />
        <div class="row">
          <label class="btn btn-secondary btn-sm file-btn">Left logo<input type="file" accept="image/png,image/jpeg,image/webp" onchange={(e) => pickLogo("logoLeft", e)} /></label>
          {#if data.logoLeft}<button type="button" class="btn btn-ghost btn-sm" onclick={() => (data.logoLeft = "")}>Remove</button>{/if}
          <label class="btn btn-secondary btn-sm file-btn">Right logo<input type="file" accept="image/png,image/jpeg,image/webp" onchange={(e) => pickLogo("logoRight", e)} /></label>
          {#if data.logoRight}<button type="button" class="btn btn-ghost btn-sm" onclick={() => (data.logoRight = "")}>Remove</button>{/if}
        </div>
      </section>

      <section class="surface-card tool-card stack">
        <h2>Wording</h2>
        <label class="field"><span class="field-label">Heading (one line each)</span><textarea class="input area" rows="5" bind:value={data.header}></textarea></label>
        <label class="field"><span class="field-label">Title</span><input class="input" bind:value={data.title} /></label>
        <label class="field"><span class="field-label">Before the name</span><input class="input" bind:value={data.preface} /></label>
        <label class="field"><span class="field-label">After the name</span><textarea class="input area" rows="3" bind:value={data.body}></textarea>
          <span class="field-hint">Type {"{name}"} to put the learner's name in the sentence.</span></label>
        <label class="field"><span class="field-label">Date and place</span><input class="input" bind:value={data.given} /></label>
      </section>

      <section class="surface-card tool-card stack">
        <h2>Signatures</h2>
        {#each data.signatories as s, i (i)}
          <div class="sign-row">
            <input class="input" bind:value={s.name} placeholder="Name" aria-label="Signatory {i + 1} name" />
            <input class="input" bind:value={s.position} placeholder="Position" aria-label="Signatory {i + 1} position" />
            <button type="button" class="btn btn-ghost btn-sm" onclick={() => data.signatories.splice(i, 1)} aria-label="Remove signatory {i + 1}">✕</button>
          </div>
        {/each}
        {#if data.signatories.length < 4}<button type="button" class="btn btn-secondary btn-sm add" onclick={addSignatory}>Add a signature</button>{/if}
        <button type="button" class="btn btn-ghost btn-sm add" onclick={() => (data = structuredClone(DEFAULT_CERT))}>Reset everything</button>
      </section>
    </div>

    <div class="preview-col">
      <div class="row">
        <span class="hint">Preview</span>
        <button type="button" class="btn btn-ghost btn-sm" onclick={() => (previewIndex = Math.max(0, previewIndex - 1))} disabled={previewIndex === 0}>◀</button>
        <span class="hint">{names.length ? `${Math.min(previewIndex, names.length - 1) + 1} of ${names.length}` : "sample"}</span>
        <button type="button" class="btn btn-ghost btn-sm" onclick={() => (previewIndex = Math.min(names.length - 1, previewIndex + 1))} disabled={previewIndex >= names.length - 1}>▶</button>
      </div>
      <div class="preview-box" bind:this={previewBox} style:height="{pageH * scale}px">
        <div class="preview-page" style:width="{pageW}px" style:height="{pageH}px" style:transform="scale({scale})">
          {@html previewHtml}
        </div>
      </div>
      <p class="hint">Fonts come from this computer. The saved PDF looks like this preview.</p>
    </div>
  </div>
</ToolPage>

<style>
  .cert-layout {
    display: grid;
    grid-template-columns: minmax(320px, 420px) minmax(0, 1fr);
    gap: var(--space-5);
    align-items: start;
  }
  @media (max-width: 1000px) {
    .cert-layout {
      grid-template-columns: 1fr;
    }
  }
  .form {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
  }
  .stack {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
  }
  .stack h2 {
    margin: 0;
    font-size: var(--text-lg);
  }
  .area {
    height: auto;
    padding: var(--space-2);
    line-height: 1.5;
    resize: vertical;
  }
  .skip-list {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 4px var(--space-3);
    max-height: 220px;
    overflow: auto;
    margin-top: var(--space-2);
  }
  .sign-row {
    display: grid;
    grid-template-columns: 1fr 1fr auto;
    gap: var(--space-2);
  }
  .add {
    align-self: flex-start;
  }
  .file-btn {
    position: relative;
    overflow: hidden;
  }
  .file-btn input {
    position: absolute;
    inset: 0;
    opacity: 0;
    cursor: pointer;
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
