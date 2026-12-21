<script lang="ts">
  import ToolPage from "#components/teacher-tools/ToolPage.svelte";
  import ClassPicker from "#components/teacher-tools/ClassPicker.svelte";
  import PaperPicker from "#components/teacher-tools/PaperPicker.svelte";
  import SavedNotice from "#components/teacher-tools/SavedNotice.svelte";
  import { classes } from "$lib/teacher-tools/classes.svelte";
  import { cleanPlan, emptyPlan, fillPlan, resizePlan, seatPlanHtml, SEATPLAN_CSS, type SeatPlan } from "$lib/teacher-tools/seatplan";
  import { pageSize, type Orientation, type PaperId } from "$lib/teacher-tools/pdf";
  import { htmlPagesToPdf } from "$lib/teacher-tools/render";
  import { errorText, saveFile } from "$lib/teacher-tools/files";

  const KEY = "gurohub.teacher.seatplans.v1";

  function loadAll(): Record<string, SeatPlan> {
    try {
      return JSON.parse(localStorage.getItem(KEY) ?? "{}") as Record<string, SeatPlan>;
    } catch {
      return {};
    }
  }

  let all = $state<Record<string, SeatPlan>>(loadAll());
  let frontAtTop = $state(localStorage.getItem("gurohub.teacher.seatplan.front") !== "bottom");
  let selectedName = $state<string | null>(null);
  let selectedSeat = $state<number | null>(null);
  let paper = $state<PaperId>("a4");
  let orientation = $state<Orientation>("landscape");
  let busy = $state("");
  let savedPath = $state<string | null>(null);
  let error = $state("");

  let classId = $derived(classes.activeId);
  let students = $derived(classes.active.students);
  let plan = $derived(cleanPlan(all[classId] ?? emptyPlan(5, Math.min(8, Math.max(4, Math.ceil(students.length / 5)))), students));
  let seated = $derived(new Set(plan.seats.filter(Boolean)));
  let waiting = $derived(students.filter((s) => !seated.has(s)));
  let rowOrder = $derived.by(() => {
    const order = Array.from({ length: plan.rows }, (_, i) => i);
    return frontAtTop ? order : order.reverse();
  });

  function setPlan(next: SeatPlan) {
    all = { ...all, [classId]: next };
    localStorage.setItem(KEY, JSON.stringify(all));
    savedPath = null;
  }

  $effect(() => {
    localStorage.setItem("gurohub.teacher.seatplan.front", frontAtTop ? "top" : "bottom");
  });

  function clickSeat(i: number) {
    const seats = plan.seats.slice();
    if (selectedName) {
      seats[i] = selectedName;
      selectedName = null;
      setPlan({ ...plan, seats });
      return;
    }
    if (selectedSeat === null) {
      if (seats[i]) selectedSeat = i;
      return;
    }
    if (selectedSeat !== i) [seats[selectedSeat], seats[i]] = [seats[i], seats[selectedSeat]];
    selectedSeat = null;
    setPlan({ ...plan, seats });
  }

  function emptySeat(i: number) {
    const seats = plan.seats.slice();
    seats[i] = null;
    selectedSeat = null;
    setPlan({ ...plan, seats });
  }

  function onKey(e: KeyboardEvent) {
    if (e.key === "Escape") {
      selectedName = null;
      selectedSeat = null;
    }
    if ((e.key === "Delete" || e.key === "Backspace") && selectedSeat !== null && (e.target as HTMLElement)?.tagName !== "INPUT") {
      emptySeat(selectedSeat);
    }
  }

  async function savePdf() {
    error = "";
    savedPath = null;
    busy = "Making the PDF…";
    try {
      const date = new Date().toLocaleDateString("en-PH", { year: "numeric", month: "long", day: "numeric" });
      const bytes = await htmlPagesToPdf([seatPlanHtml(plan, classes.active.name, date, frontAtTop)], SEATPLAN_CSS, pageSize(paper, orientation));
      busy = "";
      savedPath = await saveFile(`Seat plan - ${classes.active.name}`, "pdf", bytes);
    } catch (e) {
      error = errorText(e);
    } finally {
      busy = "";
    }
  }
</script>

<svelte:window onkeydown={onKey} />

<ToolPage title="Seat Plan" subtitle="Arrange your learners' seats, then save the plan as a PDF to print or post." wide>
  {#snippet actions()}
    <ClassPicker compact />
  {/snippet}

  <section class="surface-card tool-card controls">
    <label class="hint row">Rows <input class="input num" type="number" min="1" max="15" value={plan.rows} onchange={(e) => setPlan(resizePlan(plan, +e.currentTarget.value, plan.cols))} /></label>
    <label class="hint row">Seats per row <input class="input num" type="number" min="1" max="15" value={plan.cols} onchange={(e) => setPlan(resizePlan(plan, plan.rows, +e.currentTarget.value))} /></label>
    <label class="hint row">Note <input class="input" bind:value={() => plan.title, (v) => setPlan({ ...plan, title: v })} placeholder="e.g. Quarter 3" /></label>
    <div class="segmented" role="radiogroup" aria-label="Where the front of the room is">
      <button type="button" class="segmented-btn" role="radio" aria-checked={frontAtTop} onclick={() => (frontAtTop = true)}>Front at top</button>
      <button type="button" class="segmented-btn" role="radio" aria-checked={!frontAtTop} onclick={() => (frontAtTop = false)}>Front at bottom</button>
    </div>
    <span class="spacer"></span>
    <button type="button" class="btn btn-secondary btn-sm" onclick={() => setPlan(fillPlan(plan, [...students].sort((a, b) => a.localeCompare(b)), false))} disabled={!waiting.length}>Fill A–Z</button>
    <button type="button" class="btn btn-secondary btn-sm" onclick={() => setPlan(fillPlan(plan, students, true))} disabled={!waiting.length}>Fill randomly</button>
    <button type="button" class="btn btn-ghost btn-sm" onclick={() => setPlan(fillPlan({ ...plan, seats: plan.seats.map(() => null) }, students, true))}>Shuffle everyone</button>
    <button type="button" class="btn btn-ghost btn-sm" onclick={() => setPlan({ ...plan, seats: plan.seats.map(() => null) })}>Empty all seats</button>
  </section>

  <div class="seat-layout">
    <aside class="surface-card tool-card waiting">
      <h2>Not seated ({waiting.length})</h2>
      <p class="hint">Click a name, then click a seat. Click two seats to swap them.</p>
      <div class="names">
        {#each waiting as n (n)}
          <button type="button" class="name-chip" class:on={selectedName === n} onclick={() => { selectedSeat = null; selectedName = selectedName === n ? null : n; }}>{n}</button>
        {:else}
          <p class="hint">Everyone has a seat.</p>
        {/each}
      </div>
    </aside>

    <div class="room">
      {#if frontAtTop}<div class="front">FRONT · Teacher's table · Board</div>{/if}
      <div class="grid" style:grid-template-columns="repeat({plan.cols}, minmax(0, 1fr))">
        {#each rowOrder as y (y)}
          {#each Array.from({ length: plan.cols }, (_, x) => y * plan.cols + x) as i (i)}
            {@const name = plan.seats[i]}
            <div class="seat-wrap">
              <button
                type="button"
                class="seat"
                class:filled={!!name}
                class:picked={selectedSeat === i}
                class:target={!!selectedName || selectedSeat !== null}
                onclick={() => clickSeat(i)}
                aria-label={name ? `Seat of ${name}` : `Empty seat, row ${y + 1}`}
              >{name ?? ""}</button>
              {#if name}<button type="button" class="seat-x" onclick={() => emptySeat(i)} aria-label="Empty this seat">✕</button>{/if}
            </div>
          {/each}
        {/each}
      </div>
      {#if !frontAtTop}<div class="front">FRONT · Teacher's table · Board</div>{/if}
    </div>
  </div>

  <section class="surface-card tool-card row">
    <PaperPicker bind:paper bind:orientation />
    <button type="button" class="btn btn-primary" onclick={savePdf} disabled={!!busy}>Save as PDF</button>
    <SavedNotice path={savedPath} {error} {busy} />
  </section>
</ToolPage>

<style>
  .controls {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2) var(--space-3);
    align-items: center;
  }
  .num {
    width: 64px;
  }
  .spacer {
    flex: 1;
  }
  .seat-layout {
    display: grid;
    grid-template-columns: 240px minmax(0, 1fr);
    gap: var(--space-4);
    align-items: start;
  }
  .waiting h2 {
    margin: 0 0 var(--space-1);
    font-size: var(--text-lg);
  }
  .names {
    display: flex;
    flex-direction: column;
    gap: 4px;
    margin-top: var(--space-2);
    max-height: 520px;
    overflow: auto;
  }
  .name-chip {
    text-align: left;
    padding: 6px 10px;
    border: 0;
    border-radius: var(--radius-sm);
    background: var(--fill-1, rgba(0, 0, 0, 0.04));
    color: var(--text);
    font: inherit;
    font-size: var(--text-sm);
    cursor: pointer;
  }
  .name-chip.on {
    background: var(--accent);
    color: var(--on-accent, #fff);
  }
  .room {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
  }
  .front {
    text-align: center;
    font-weight: 700;
    letter-spacing: 0.08em;
    padding: var(--space-2);
    border-radius: var(--radius-sm);
    background: color-mix(in srgb, var(--brand-amber, #d97706) 18%, transparent);
    color: var(--text);
  }
  .grid {
    display: grid;
    gap: var(--space-2);
  }
  .seat-wrap {
    position: relative;
  }
  .seat {
    width: 100%;
    min-height: 62px;
    padding: 6px;
    border-radius: var(--radius-sm);
    border: 2px dashed color-mix(in srgb, var(--text-dim) 50%, transparent);
    background: transparent;
    color: var(--text);
    font: inherit;
    font-size: var(--text-sm);
    font-weight: 600;
    line-height: 1.2;
    cursor: pointer;
    overflow-wrap: anywhere;
  }
  .seat.filled {
    border-style: solid;
    border-color: var(--accent);
    background: color-mix(in srgb, var(--accent) 10%, transparent);
  }
  .seat.target:hover {
    outline: 2px solid var(--brand-amber, #d97706);
  }
  .seat.picked {
    background: var(--accent);
    color: var(--on-accent, #fff);
  }
  .seat-x {
    position: absolute;
    top: 2px;
    right: 2px;
    width: 18px;
    height: 18px;
    padding: 0;
    border: 0;
    border-radius: 50%;
    font-size: 10px;
    background: var(--surface);
    color: var(--text-dim);
    cursor: pointer;
    opacity: 0;
  }
  .seat-wrap:hover .seat-x,
  .seat-x:focus-visible {
    opacity: 1;
  }
</style>
