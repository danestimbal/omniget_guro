<script lang="ts">
  import { onDestroy } from "svelte";
  import ToolPage from "#components/teacher-tools/ToolPage.svelte";
  import Presenter from "#components/teacher-tools/Presenter.svelte";
  import { DICE_SIDES, flipCoins, pickNumber, PIPS, rollDice, type CoinSide } from "$lib/teacher-tools/engage";
  import { randomInt } from "$lib/teacher-tools/random";
  import { playTick, playWin } from "$lib/teacher-tools/sound";

  type Mode = "dice" | "coin" | "number";
  const ROLL_MS = 700;

  let mode = $state<Mode>("dice");
  let presenting = $state(false);
  let sound = $state(true);
  let rolling = $state(false);
  let anim: ReturnType<typeof setInterval> | null = null;

  // Dice
  let diceCount = $state(2);
  let sides = $state(6);
  let dice = $state<number[]>([1, 1]);
  let diceHistory = $state<number[][]>([]);

  // Coin
  let coinCount = $state(1);
  let coins = $state<CoinSide[]>(["heads"]);
  let heads = $state(0);
  let tails = $state(0);

  // Number
  let min = $state(1);
  let max = $state(40);
  let noRepeat = $state(true);
  let picked = $state<number | null>(null);
  let drawn = $state<number[]>([]);
  let allUsed = $state(false);

  let total = $derived(dice.reduce((a, b) => a + b, 0));

  onDestroy(() => {
    if (anim) clearInterval(anim);
  });

  /** Shows quick random values, then the real result. */
  function spin(tick: () => void, finish: () => void) {
    if (rolling) return;
    rolling = true;
    const start = Date.now();
    anim = setInterval(() => {
      if (Date.now() - start >= ROLL_MS) {
        if (anim) clearInterval(anim);
        anim = null;
        finish();
        rolling = false;
        return;
      }
      tick();
      if (sound) playTick();
    }, 90);
  }

  function rollNow() {
    const result = rollDice(diceCount, sides);
    spin(
      () => (dice = rollDice(diceCount, sides)),
      () => {
        dice = result;
        diceHistory = [result, ...diceHistory].slice(0, 12);
      },
    );
  }

  function flipNow() {
    const result = flipCoins(coinCount);
    spin(
      () => (coins = flipCoins(coinCount)),
      () => {
        coins = result;
        heads += result.filter((c) => c === "heads").length;
        tails += result.filter((c) => c === "tails").length;
      },
    );
  }

  function pickNow() {
    const lo = Math.min(min, max);
    const hi = Math.max(min, max);
    const result = pickNumber(lo, hi, drawn, noRepeat);
    if (result === null) {
      allUsed = true;
      return;
    }
    allUsed = false;
    spin(
      () => (picked = lo + randomInt(hi - lo + 1)),
      () => {
        picked = result;
        drawn = [result, ...drawn];
        if (sound) playWin();
      },
    );
  }

  function go() {
    if (mode === "dice") rollNow();
    else if (mode === "coin") flipNow();
    else pickNow();
  }

  function setDiceCount(n: number) {
    diceCount = n;
    dice = Array.from({ length: n }, (_, i) => dice[i] ?? 1);
  }

  function setCoinCount(n: number) {
    coinCount = n;
    coins = Array.from({ length: n }, (_, i) => coins[i] ?? "heads");
  }

  function onKey(e: KeyboardEvent) {
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || tag === "BUTTON") return;
    if (e.key === " " || e.key === "Enter") {
      e.preventDefault();
      go();
    }
  }

  let goLabel = $derived(mode === "dice" ? (diceCount > 1 ? "Roll the dice" : "Roll the die") : mode === "coin" ? (coinCount > 1 ? "Flip the coins" : "Flip the coin") : "Pick a number");
</script>

<svelte:window onkeydown={onKey} />

{#snippet stage(big: boolean)}
  <div class="stage" class:big>
    {#if mode === "dice"}
      <div class="dice" class:rolling>
        {#each dice as d, i (i)}
          {#if sides === 6}
            <div class="die six" aria-label={`Die: ${d}`}>
              {#each Array.from({ length: 9 }, (_, k) => k) as k (k)}
                <span class="pip" class:on={PIPS[d]?.includes(k)}></span>
              {/each}
            </div>
          {:else}
            <div class="die poly" aria-label={`Die: ${d}`}>
              <span class="dnum">{d}</span>
              <span class="dside">d{sides}</span>
            </div>
          {/if}
        {/each}
      </div>
      {#if dice.length > 1}<div class="total">Total: <strong>{total}</strong></div>{/if}
    {:else if mode === "coin"}
      <div class="coins" class:rolling>
        {#each coins as c, i (i)}
          <div class="coin" class:tails={c === "tails"}>
            <span class="coin-face">{c === "heads" ? "H" : "T"}</span>
            <span class="coin-word">{c === "heads" ? "Heads" : "Tails"}</span>
          </div>
        {/each}
      </div>
      {#if heads + tails > 0}<div class="total">Heads <strong>{heads}</strong> · Tails <strong>{tails}</strong></div>{/if}
    {:else}
      <div class="number" class:rolling>{picked ?? "?"}</div>
      <div class="total">{Math.min(min, max)} to {Math.max(min, max)}{noRepeat ? ` · ${drawn.length} picked` : ""}</div>
      {#if allUsed}<div class="total warn">Every number has been picked. Clear the list to start again.</div>{/if}
    {/if}
    <div class="row center">
      <button type="button" class="btn btn-primary btn-lg go" onclick={go} disabled={rolling}>{goLabel}</button>
    </div>
  </div>
{/snippet}

<ToolPage title="Dice & Coin" subtitle="Big dice, coin flips and a number picker for math games and taking turns." wide>
  {#snippet actions()}
    <button type="button" class="btn btn-primary btn-sm" onclick={() => (presenting = true)}>Show full screen</button>
  {/snippet}

  <div class="surface-card tool-card stack">
    <div class="row">
      <div class="seg" role="tablist" aria-label="Tool">
        {#each [["dice", "🎲 Dice"], ["coin", "🪙 Coin"], ["number", "🔢 Number"]] as [id, label] (id)}
          <button type="button" role="tab" aria-selected={mode === id} class:on={mode === id} onclick={() => (mode = id as Mode)}>{label}</button>
        {/each}
      </div>
      <span class="spacer"></span>
      <label class="row hint"><input type="checkbox" bind:checked={sound} /> Sound</label>
    </div>

    {#if mode === "dice"}
      <div class="row">
        <span class="hint">How many</span>
        <div class="seg small-seg">
          {#each [1, 2, 3, 4, 5, 6] as n (n)}<button type="button" class:on={diceCount === n} onclick={() => setDiceCount(n)}>{n}</button>{/each}
        </div>
        <span class="hint">Sides</span>
        <div class="seg small-seg">
          {#each DICE_SIDES as s (s)}<button type="button" class:on={sides === s} onclick={() => { sides = s; dice = dice.map((d) => Math.min(d, s)); }}>d{s}</button>{/each}
        </div>
      </div>
    {:else if mode === "coin"}
      <div class="row">
        <span class="hint">How many</span>
        <div class="seg small-seg">
          {#each [1, 2, 3, 4, 5, 10] as n (n)}<button type="button" class:on={coinCount === n} onclick={() => setCoinCount(n)}>{n}</button>{/each}
        </div>
        {#if heads + tails > 0}<button type="button" class="btn btn-ghost btn-sm" onclick={() => { heads = 0; tails = 0; }}>Reset the count</button>{/if}
      </div>
    {:else}
      <div class="row">
        <label class="row hint">From <input class="input num" type="number" bind:value={min} /></label>
        <label class="row hint">to <input class="input num" type="number" bind:value={max} /></label>
        <label class="row hint"><input type="checkbox" bind:checked={noRepeat} /> No repeats</label>
        {#if drawn.length}<button type="button" class="btn btn-ghost btn-sm" onclick={() => { drawn = []; picked = null; allUsed = false; }}>Clear the list</button>{/if}
      </div>
    {/if}

    {@render stage(false)}

    {#if mode === "dice" && diceHistory.length}
      <div class="history"><span class="hint">Last rolls:</span>{#each diceHistory as h, i (i)}<span>{h.join(" + ")}{h.length > 1 ? ` = ${h.reduce((a, b) => a + b, 0)}` : ""}</span>{/each}</div>
    {:else if mode === "number" && drawn.length}
      <div class="history"><span class="hint">Picked:</span>{#each drawn as n, i (i)}<span>{n}</span>{/each}</div>
    {/if}
    <p class="hint">Press <kbd>Space</kbd> to {mode === "dice" ? "roll" : mode === "coin" ? "flip" : "pick"}.</p>
  </div>
</ToolPage>

<Presenter bind:open={presenting}>
  {@render stage(true)}
</Presenter>

<style>
  .stack {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
  }
  .spacer {
    flex: 1;
  }
  .center {
    justify-content: center;
  }
  .num {
    width: 6em;
  }
  .seg {
    display: inline-flex;
    border-radius: 10px;
    overflow: hidden;
    border: 1px solid var(--border, #cbd5e1);
  }
  .seg button {
    all: unset;
    cursor: pointer;
    padding: 6px 14px;
    font-weight: 600;
  }
  .small-seg button {
    padding: 4px 12px;
  }
  .seg button.on {
    background: var(--accent, #1d4ed8);
    color: #fff;
  }
  .stage {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-4);
    padding: var(--space-5) 0;
    width: 100%;
    --u: min(16vh, 130px);
  }
  .stage.big {
    height: 100%;
    justify-content: center;
    --u: min(26vh, 30vw);
  }
  .dice,
  .coins {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: calc(var(--u) * 0.25);
  }
  .die {
    width: var(--u);
    height: var(--u);
    border-radius: calc(var(--u) * 0.18);
    background: #fff;
    border: 4px solid #0f172a;
    box-shadow: 0 6px 0 #0f172a;
  }
  .die.six {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    grid-template-rows: repeat(3, 1fr);
    padding: calc(var(--u) * 0.12);
  }
  .pip {
    margin: auto;
    width: calc(var(--u) * 0.17);
    height: calc(var(--u) * 0.17);
    border-radius: 50%;
  }
  .pip.on {
    background: #0f172a;
  }
  .die.poly {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    background: #1d4ed8;
    color: #fff;
    border-color: #1e3a8a;
    box-shadow: 0 6px 0 #1e3a8a;
  }
  .dnum {
    font-family: var(--font-display);
    font-weight: 800;
    font-size: calc(var(--u) * 0.5);
    line-height: 1;
  }
  .dside {
    font-size: calc(var(--u) * 0.13);
    opacity: 0.8;
    font-weight: 700;
  }
  .rolling .die,
  .rolling .coin {
    animation: shake 0.18s linear infinite;
  }
  .coin {
    width: var(--u);
    height: var(--u);
    border-radius: 50%;
    background: radial-gradient(circle at 35% 30%, #fde68a, #f59e0b 70%);
    border: 4px solid #b45309;
    box-shadow: 0 6px 0 #b45309;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    color: #78350f;
  }
  .coin.tails {
    background: radial-gradient(circle at 35% 30%, #e2e8f0, #94a3b8 70%);
    border-color: #475569;
    box-shadow: 0 6px 0 #475569;
    color: #1e293b;
  }
  .coin-face {
    font-family: var(--font-display);
    font-weight: 800;
    font-size: calc(var(--u) * 0.42);
    line-height: 1;
  }
  .coin-word {
    font-weight: 800;
    font-size: calc(var(--u) * 0.13);
    text-transform: uppercase;
  }
  .rolling .coin {
    animation: spinY 0.25s linear infinite;
  }
  .number {
    font-family: var(--font-display);
    font-weight: 800;
    font-size: calc(var(--u) * 1.4);
    line-height: 1;
    color: #1d4ed8;
    min-width: 2ch;
    text-align: center;
    font-variant-numeric: tabular-nums;
  }
  .number.rolling {
    color: #94a3b8;
  }
  .total {
    font-size: clamp(18px, 3vh, 40px);
    font-weight: 700;
    color: var(--text-dim);
  }
  .total strong {
    color: var(--text);
  }
  .warn {
    color: #b91c1c;
  }
  .go {
    min-width: 240px;
  }
  .big .go {
    font-size: 28px;
    padding: 16px 40px;
    min-height: 72px;
    min-width: 340px;
  }
  .history {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
  }
  .history span:not(.hint) {
    padding: 2px 10px;
    border-radius: 8px;
    background: var(--surface-2, #f1f5f9);
    font-variant-numeric: tabular-nums;
  }
  kbd {
    font-size: 0.85em;
    padding: 1px 6px;
    border-radius: 6px;
    border: 1px solid currentColor;
  }
  @keyframes shake {
    0% {
      transform: rotate(-8deg) translateY(-4px);
    }
    50% {
      transform: rotate(8deg) translateY(4px);
    }
    100% {
      transform: rotate(-8deg) translateY(-4px);
    }
  }
  @keyframes spinY {
    from {
      transform: rotateY(0);
    }
    to {
      transform: rotateY(360deg);
    }
  }
</style>
