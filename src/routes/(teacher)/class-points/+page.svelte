<script lang="ts">
  import ToolPage from "#components/teacher-tools/ToolPage.svelte";
  import Presenter from "#components/teacher-tools/Presenter.svelte";
  import ClassPicker from "#components/teacher-tools/ClassPicker.svelte";
  import SavedNotice from "#components/teacher-tools/SavedNotice.svelte";
  import { classes } from "$lib/teacher-tools/classes.svelte";
  import { displayName } from "$lib/teacher-tools/names";
  import { addPoints, leaderboard, loadPoints, POINTS_KEY, pointsCsv, REASONS, resetClass, scoreOf, type PointsBook } from "$lib/teacher-tools/points";
  import { errorText, saveFile } from "$lib/teacher-tools/files";
  import { playShush, playTick, playWin } from "$lib/teacher-tools/sound";

  const COLORS = ["#1d4ed8", "#d97706", "#0f766e", "#be185d", "#7c3aed", "#b91c1c", "#0369a1", "#4d7c0f"];

  let book = $state<PointsBook>(loadPoints(localStorage.getItem(POINTS_KEY)));
  let reason = $state(REASONS[0].label);
  let selecting = $state(false);
  let selected = $state<string[]>([]);
  let sound = $state(true);
  let presenting = $state(false);
  let pops = $state<Record<string, { text: string; n: number }>>({});
  let error = $state("");
  let savedPath = $state<string | null>(null);

  let cls = $derived(classes.active);
  let names = $derived(cls.students);
  let board = $derived(leaderboard(book, cls.id, names));
  let total = $derived(board.reduce((s, r) => s + r.points, 0));
  let top = $derived(board.filter((r) => r.points > 0).slice(0, 10));

  function save(next: PointsBook) {
    book = next;
    localStorage.setItem(POINTS_KEY, JSON.stringify(next));
  }

  function give(list: string[], delta: number, why = reason) {
    if (!list.length) return;
    save(addPoints(book, cls.id, list, delta, delta < 0 ? "Needs work" : why, Date.now()));
    for (const n of list) pops[n] = { text: delta > 0 ? `+${delta}` : String(delta), n: (pops[n]?.n ?? 0) + 1 };
    if (sound) (delta > 0 ? (list.length > 1 ? playWin : playTick) : playShush)();
  }

  function clickLearner(name: string) {
    if (selecting) {
      selected = selected.includes(name) ? selected.filter((s) => s !== name) : [...selected, name];
    } else {
      give([name], 1);
    }
  }

  function giveSelected(delta: number) {
    give(selected, delta);
    selected = [];
    selecting = false;
  }

  function reset() {
    if (!confirm(`Set every learner in ${cls.name} back to 0 points? The history stays in the CSV.`)) return;
    save(resetClass(book, cls.id, Date.now()));
  }

  async function exportCsv() {
    error = "";
    try {
      const fmt = (t: number) => new Date(t).toLocaleString();
      savedPath = await saveFile(`Class Points - ${cls.name}`, "csv", pointsCsv(book, cls.id, cls.name, names, fmt));
    } catch (e) {
      error = errorText(e);
    }
  }

  function initials(name: string): string {
    return displayName(name)
      .split(/\s+/)
      .filter(Boolean)
      .map((p) => p[0])
      .slice(0, 2)
      .join("")
      .toUpperCase();
  }
</script>

<ToolPage title="Class Points" subtitle="Give points for participation, good work and kindness. Points are kept for each class on this computer." wide>
  {#snippet actions()}
    <button type="button" class="btn btn-primary btn-sm" onclick={() => (presenting = true)}>Show leaderboard</button>
    <button type="button" class="btn btn-secondary btn-sm" onclick={exportCsv}>Save as CSV</button>
    <button type="button" class="btn btn-ghost btn-sm" onclick={reset}>Reset points</button>
  {/snippet}

  <div class="top-row">
    <ClassPicker />
    <label class="row hint"><input type="checkbox" bind:checked={sound} /> Sound</label>
  </div>
  <SavedNotice path={savedPath} {error} />

  <div class="reasons" role="radiogroup" aria-label="Reason">
    {#each REASONS as r (r.label)}
      <button type="button" class="reason" role="radio" aria-checked={reason === r.label} onclick={() => (reason = r.label)}>{r.emoji} {r.label}</button>
    {/each}
  </div>

  <div class="row">
    {#if !selecting}
      <button type="button" class="btn btn-secondary btn-sm" onclick={() => (selecting = true)}>Select several</button>
      <button type="button" class="btn btn-secondary btn-sm" onclick={() => give(names.slice(), 1)} disabled={!names.length}>Whole class +1</button>
      <span class="hint">Click a learner to give +1 for "{reason}". Use − to take a point away.</span>
    {:else}
      <button type="button" class="btn btn-primary btn-sm" onclick={() => giveSelected(1)} disabled={!selected.length}>Give +1 to {selected.length}</button>
      <button type="button" class="btn btn-secondary btn-sm" onclick={() => giveSelected(-1)} disabled={!selected.length}>−1</button>
      <button type="button" class="btn btn-ghost btn-sm" onclick={() => (selected = names.slice())}>Select all</button>
      <button type="button" class="btn btn-ghost btn-sm" onclick={() => { selecting = false; selected = []; }}>Cancel</button>
    {/if}
    <span class="spacer"></span>
    <span class="hint">Class total: <strong>{total}</strong></span>
  </div>

  {#if !names.length}
    <p class="hint">This class has no learners yet. Use "Edit names" to add them.</p>
  {:else}
    <div class="grid">
      {#each names as name, i (name)}
        {@const pts = scoreOf(book, cls.id, name)}
        <div class="learner" class:picked={selected.includes(name)} style="--c:{COLORS[i % COLORS.length]}">
          <button type="button" class="learner-main" onclick={() => clickLearner(name)} aria-label={`${displayName(name)}, ${pts} points`}>
            <span class="avatar">{initials(name)}</span>
            <span class="lname">{displayName(name)}</span>
            <span class="pts">{pts}</span>
            {#if pops[name]}
              {#key pops[name].n}<span class="pop" class:minus={pops[name].text.startsWith("-")}>{pops[name].text}</span>{/key}
            {/if}
          </button>
          {#if !selecting}
            <button type="button" class="minus-btn" onclick={() => give([name], -1)} aria-label={`Take a point from ${displayName(name)}`}>−</button>
          {/if}
        </div>
      {/each}
    </div>
  {/if}
</ToolPage>

<Presenter bind:open={presenting}>
  <div class="leader">
    <div class="leader-title">🏆 {cls.name}</div>
    {#if top.length}
      <ol class="leader-list">
        {#each top as r, i (r.name)}
          <li class:gold={i === 0} class:silver={i === 1} class:bronze={i === 2}>
            <span class="place">{i + 1}</span>
            <span class="lname">{displayName(r.name)}</span>
            <span class="lpts">{r.points}</span>
          </li>
        {/each}
      </ol>
    {:else}
      <p class="leader-empty">No points yet. Let's earn some!</p>
    {/if}
    <div class="leader-total">Whole class: {total} points</div>
  </div>
</Presenter>

<style>
  .top-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
  }
  .reasons {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
  }
  .reason {
    all: unset;
    padding: 6px 14px;
    border-radius: 999px;
    border: 1.5px solid var(--border, #cbd5e1);
    cursor: pointer;
    font-size: var(--text-sm);
    font-weight: 600;
  }
  .reason[aria-checked="true"] {
    background: var(--accent, #1d4ed8);
    border-color: var(--accent, #1d4ed8);
    color: #fff;
  }
  .spacer {
    flex: 1;
  }
  .grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
    gap: var(--space-3);
  }
  .learner {
    position: relative;
    border-radius: 16px;
    background: var(--surface, #fff);
    border: 2px solid var(--border, #e2e8f0);
    transition: transform 0.12s ease, border-color 0.12s ease;
  }
  .learner:hover {
    transform: translateY(-2px);
    border-color: var(--c);
  }
  .learner.picked {
    border-color: var(--c);
    background: color-mix(in srgb, var(--c) 12%, var(--surface, #fff));
  }
  .learner-main {
    all: unset;
    box-sizing: border-box;
    width: 100%;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 4px;
    padding: var(--space-3) var(--space-2);
    cursor: pointer;
    position: relative;
  }
  .avatar {
    width: 48px;
    height: 48px;
    border-radius: 50%;
    display: grid;
    place-items: center;
    background: var(--c);
    color: #fff;
    font-weight: 800;
  }
  .lname {
    font-size: var(--text-sm);
    font-weight: 600;
    text-align: center;
    line-height: 1.2;
  }
  .pts {
    font-family: var(--font-display);
    font-size: 26px;
    font-weight: 800;
    color: var(--c);
    font-variant-numeric: tabular-nums;
  }
  .pop {
    position: absolute;
    top: 6px;
    right: 10px;
    font-weight: 800;
    font-size: 22px;
    color: #16a34a;
    pointer-events: none;
    animation: float 0.9s ease-out forwards;
  }
  .pop.minus {
    color: #b91c1c;
  }
  .minus-btn {
    all: unset;
    position: absolute;
    top: 6px;
    left: 8px;
    width: 22px;
    height: 22px;
    border-radius: 50%;
    display: grid;
    place-items: center;
    font-weight: 800;
    color: var(--text-dim);
    cursor: pointer;
    opacity: 0;
  }
  .learner:hover .minus-btn,
  .minus-btn:focus-visible {
    opacity: 1;
    background: var(--surface-2, #f1f5f9);
  }
  @keyframes float {
    from {
      transform: translateY(6px) scale(0.8);
      opacity: 0;
    }
    30% {
      opacity: 1;
      transform: translateY(0) scale(1.2);
    }
    to {
      transform: translateY(-26px);
      opacity: 0;
    }
  }
  .leader {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 2.5vh;
    width: min(1100px, 100%);
  }
  .leader-title {
    font-family: var(--font-display);
    font-size: 6vh;
    font-weight: 800;
  }
  .leader-list {
    list-style: none;
    margin: 0;
    padding: 0;
    width: 100%;
    display: flex;
    flex-direction: column;
    gap: 1vh;
  }
  .leader-list li {
    display: flex;
    align-items: center;
    gap: 2vw;
    padding: 1.2vh 2vw;
    border-radius: 16px;
    background: var(--surface-2, #f1f5f9);
    font-size: 3.4vh;
    font-weight: 700;
  }
  .leader-list li.gold {
    background: #fde68a;
  }
  .leader-list li.silver {
    background: #e2e8f0;
  }
  .leader-list li.bronze {
    background: #fed7aa;
  }
  .place {
    width: 2em;
    font-weight: 800;
    color: #1d4ed8;
  }
  .leader-list .lname {
    flex: 1;
    font-size: inherit;
    text-align: left;
  }
  .lpts {
    font-family: var(--font-display);
    font-weight: 800;
  }
  .leader-empty,
  .leader-total {
    font-size: 3vh;
    color: var(--text-dim);
  }
</style>
