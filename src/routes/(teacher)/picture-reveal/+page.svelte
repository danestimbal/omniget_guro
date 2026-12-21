<script lang="ts">
  import ToolPage from "#components/teacher-tools/ToolPage.svelte";
  import Presenter from "#components/teacher-tools/Presenter.svelte";
  import { fileToDataUrl } from "$lib/teacher-tools/render";
  import { randomInt } from "$lib/teacher-tools/random";
  import { playTick, playWin } from "$lib/teacher-tools/sound";

  type Pic = { url: string; answer: string };

  let pics = $state<Pic[]>([]);
  let index = $state(0);
  let size = $state(4);
  let revealed = $state<boolean[]>([]);
  let showAnswer = $state(false);
  let sound = $state(true);
  let presenting = $state(false);
  let error = $state("");
  let fileInput: HTMLInputElement | undefined = $state();

  let pic = $derived(pics[index] ?? null);
  let hidden = $derived(revealed.filter((r) => !r).length);

  function cover() {
    revealed = Array.from({ length: size * size }, () => false);
    showAnswer = false;
  }

  /** "carabao_2.jpg" → "carabao 2" */
  function nameToAnswer(name: string): string {
    return name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").trim();
  }

  async function addPictures(files: FileList | null) {
    error = "";
    if (!files?.length) return;
    try {
      const added: Pic[] = [];
      for (const f of Array.from(files)) {
        if (!f.type.startsWith("image/")) continue;
        if (f.size > 25 * 1024 * 1024) {
          error = `${f.name} is too big (over 25 MB).`;
          continue;
        }
        added.push({ url: await fileToDataUrl(f), answer: nameToAnswer(f.name) });
      }
      const first = pics.length;
      pics = [...pics, ...added];
      if (!pic || first === 0) {
        index = first;
        cover();
      }
    } catch {
      error = "That picture could not be opened.";
    }
    if (fileInput) fileInput.value = "";
  }

  function go(i: number) {
    if (i < 0 || i >= pics.length) return;
    index = i;
    cover();
  }

  function removePic(i: number) {
    pics = pics.filter((_, k) => k !== i);
    if (index >= pics.length) index = Math.max(0, pics.length - 1);
    cover();
  }

  function reveal(i: number) {
    if (revealed[i]) return;
    revealed[i] = true;
    if (sound) playTick();
  }

  function revealRandom() {
    const left = revealed.flatMap((r, i) => (r ? [] : [i]));
    if (left.length) reveal(left[randomInt(left.length)]);
  }

  function revealAll() {
    revealed = revealed.map(() => true);
    showAnswer = true;
    if (sound) playWin();
  }

  $effect(() => {
    // A new grid size covers the picture again.
    void size;
    cover();
  });
</script>

{#snippet stage(big: boolean)}
  <div class="stage" class:big>
    {#if pic}
      <div class="frame" style="--n:{size}">
        <img src={pic.url} alt="Hidden under the tiles" />
        <div class="cover">
          {#each revealed as r, i (i)}
            <button type="button" class="piece" class:open={r} onclick={() => reveal(i)} disabled={r} aria-label={`Tile ${i + 1}`}>
              {#if !r}{i + 1}{/if}
            </button>
          {/each}
        </div>
      </div>
      <div class="controls">
        <button type="button" class="btn btn-primary" onclick={revealRandom} disabled={!hidden}>Open a random tile</button>
        <button type="button" class="btn btn-secondary" onclick={revealAll}>Show all</button>
        {#if pic.answer}
          <button type="button" class="btn btn-secondary" onclick={() => (showAnswer = !showAnswer)}>{showAnswer ? "Hide answer" : "Show answer"}</button>
        {/if}
        {#if pics.length > 1}
          <button type="button" class="btn btn-ghost" onclick={() => go(index - 1)} disabled={index === 0}>◀ Back</button>
          <span class="hint">{index + 1} of {pics.length}</span>
          <button type="button" class="btn btn-ghost" onclick={() => go(index + 1)} disabled={index >= pics.length - 1}>Next ▶</button>
        {/if}
      </div>
      {#if showAnswer && pic.answer}
        <div class="answer" role="status">{pic.answer}</div>
      {/if}
    {:else}
      <div class="empty">
        <div class="empty-emoji">🖼️</div>
        <p>Pick one or more pictures to start.</p>
        <button type="button" class="btn btn-primary" onclick={() => fileInput?.click()}>Choose pictures…</button>
      </div>
    {/if}
  </div>
{/snippet}

<ToolPage title="Picture Reveal" subtitle="Hide a picture under numbered tiles. Open them one by one until the class guesses what it is." wide>
  {#snippet actions()}
    <button type="button" class="btn btn-secondary btn-sm" onclick={() => fileInput?.click()}>Add pictures…</button>
    {#if pic}<button type="button" class="btn btn-primary btn-sm" onclick={() => (presenting = true)}>Show full screen</button>{/if}
  {/snippet}

  <input bind:this={fileInput} type="file" accept="image/*" multiple hidden onchange={(e) => addPictures(e.currentTarget.files)} />

  <div class="layout">
    {@render stage(false)}
    <aside class="side surface-card tool-card">
      <label class="row hint">Tiles
        <select class="input small" bind:value={size}>
          {#each [3, 4, 5, 6, 8] as n (n)}<option value={n}>{n} × {n}</option>{/each}
        </select>
      </label>
      <label class="row hint"><input type="checkbox" bind:checked={sound} /> Sound</label>
      {#if pics.length}
        <p class="hint">Answers (taken from the file name — change them if needed):</p>
        <ol class="pic-list">
          {#each pics as p, i (i)}
            <li class:current={i === index}>
              <button type="button" class="thumb" onclick={() => go(i)} aria-label={`Show picture ${i + 1}`}><img src={p.url} alt="" /></button>
              <input class="input" bind:value={pics[i].answer} placeholder="Answer" aria-label={`Answer for picture ${i + 1}`} />
              <button type="button" class="btn btn-ghost btn-sm" onclick={() => removePic(i)} aria-label={`Remove picture ${i + 1}`}>✕</button>
            </li>
          {/each}
        </ol>
        <p class="hint">The pictures stay only while this page is open.</p>
      {/if}
      {#if error}<p class="error-text">{error}</p>{/if}
    </aside>
  </div>
</ToolPage>

<Presenter bind:open={presenting}>
  {@render stage(true)}
</Presenter>

<style>
  .layout {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 300px;
    gap: var(--space-5);
    align-items: start;
  }
  @media (max-width: 980px) {
    .layout {
      grid-template-columns: 1fr;
    }
  }
  .side {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
  }
  .small {
    width: auto;
  }
  .stage {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-3);
  }
  .stage.big {
    height: 100%;
    width: 100%;
    justify-content: center;
  }
  .frame {
    position: relative;
    max-width: 100%;
    line-height: 0;
    border-radius: 16px;
    overflow: hidden;
    box-shadow: 0 10px 30px rgba(0, 0, 0, 0.2);
  }
  .frame img {
    display: block;
    max-width: 100%;
    max-height: 62vh;
    min-width: 320px;
    min-height: 240px;
    object-fit: contain;
    background: #0f172a;
  }
  .big .frame img {
    max-height: calc(100vh - 220px);
    max-width: calc(100vw - 120px);
  }
  .cover {
    position: absolute;
    inset: 0;
    display: grid;
    grid-template-columns: repeat(var(--n), 1fr);
    grid-template-rows: repeat(var(--n), 1fr);
  }
  .piece {
    all: unset;
    display: grid;
    place-items: center;
    background: #1d4ed8;
    color: #fff;
    font-family: var(--font-display);
    font-weight: 800;
    font-size: clamp(16px, 3vh, 40px);
    line-height: 1;
    border: 2px solid #1e3a8a;
    cursor: pointer;
    transition: opacity 0.4s ease, transform 0.4s ease;
  }
  .piece:nth-child(odd) {
    background: #d97706;
    border-color: #92400e;
  }
  .piece:hover:not(.open) {
    filter: brightness(1.12);
  }
  .piece.open {
    opacity: 0;
    transform: scale(0.6) rotate(8deg);
    cursor: default;
  }
  .controls {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: center;
    gap: var(--space-2);
  }
  .answer {
    font-family: var(--font-display);
    font-weight: 800;
    font-size: clamp(28px, 6vh, 72px);
    color: #15803d;
    text-transform: capitalize;
  }
  .empty {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-3);
    padding: var(--space-8);
    border: 2px dashed var(--border, #cbd5e1);
    border-radius: 20px;
    width: 100%;
    color: var(--text-dim);
  }
  .empty-emoji {
    font-size: 64px;
  }
  .pic-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    max-height: 420px;
    overflow: auto;
  }
  .pic-list li {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    padding: 4px;
    border-radius: 10px;
  }
  .pic-list li.current {
    background: var(--accent-soft, rgba(29, 78, 216, 0.12));
  }
  .thumb {
    all: unset;
    flex: none;
    width: 48px;
    height: 36px;
    border-radius: 6px;
    overflow: hidden;
    cursor: pointer;
  }
  .thumb img {
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
</style>
