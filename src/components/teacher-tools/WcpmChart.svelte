<script lang="ts">
  // One learner's words correct per minute across readings: a single-series line
  // with a hover tooltip. The readings table beside it is the text view.
  type Point = { date: string; wcpm: number; accuracy: number; level: string; passage: string };
  let { points }: { points: Point[] } = $props();

  const W = 640;
  const H = 220;
  const PAD = { top: 16, right: 20, bottom: 30, left: 40 };
  let hover = $state<number | null>(null);

  let max = $derived(Math.max(20, ...points.map((p) => p.wcpm)));
  let top = $derived(Math.ceil((max * 1.15) / 10) * 10);
  let ticks = $derived([0, 0.25, 0.5, 0.75, 1].map((f) => Math.round(top * f)));
  const plotW = W - PAD.left - PAD.right;
  const plotH = H - PAD.top - PAD.bottom;
  let xs = $derived(points.map((_, i) => PAD.left + (points.length === 1 ? plotW / 2 : (i / (points.length - 1)) * plotW)));
  const y = (v: number, t: number) => PAD.top + plotH - (v / t) * plotH;
  let path = $derived(points.map((p, i) => `${i ? "L" : "M"}${xs[i].toFixed(1)},${y(p.wcpm, top).toFixed(1)}`).join(" "));
  // Label at most ~6 dates so they never collide.
  let every = $derived(Math.max(1, Math.ceil(points.length / 6)));
  const short = (d: string) => {
    const [, m, day] = d.split("-");
    return m && day ? `${Number(m)}/${Number(day)}` : d;
  };
</script>

<div class="chart">
  <svg viewBox="0 0 {W} {H}" role="img" aria-label="Words correct per minute over time">
    {#each ticks as t (t)}
      <line class="grid" x1={PAD.left} x2={W - PAD.right} y1={y(t, top)} y2={y(t, top)} />
      <text class="axis" x={PAD.left - 8} y={y(t, top) + 4} text-anchor="end">{t}</text>
    {/each}
    {#each points as p, i (i)}
      {#if i % every === 0 || i === points.length - 1}
        <text class="axis" x={xs[i]} y={H - 8} text-anchor="middle">{short(p.date)}</text>
      {/if}
    {/each}
    {#if points.length > 1}<path class="line" d={path} />{/if}
    {#each points as p, i (i)}
      <circle class="dot" class:on={hover === i} cx={xs[i]} cy={y(p.wcpm, top)} r={hover === i ? 6 : 4.5} />
      <!-- A wider invisible target than the dot. -->
      <rect
        class="hit"
        x={xs[i] - Math.max(12, plotW / Math.max(points.length, 1) / 2)}
        y={PAD.top}
        width={Math.max(24, plotW / Math.max(points.length, 1))}
        height={plotH}
        role="presentation"
        onmouseenter={() => (hover = i)}
        onmouseleave={() => (hover = null)}
      />
    {/each}
    {#if points.length}
      {@const last = points.length - 1}
      <text class="value" x={xs[last] + (points.length === 1 ? 10 : -4)} y={y(points[last].wcpm, top) - 10} text-anchor={points.length === 1 ? "start" : "end"}>{points[last].wcpm}</text>
    {/if}
  </svg>
  {#if hover !== null}
    {@const p = points[hover]}
    <div class="tip" style:left="{(xs[hover] / W) * 100}%" style:top="{(y(p.wcpm, top) / H) * 100}%">
      <strong>{p.wcpm} words correct / min</strong>
      <span>{p.date} · {p.passage}</span>
      <span>{p.accuracy}% · {p.level}</span>
    </div>
  {/if}
</div>

<style>
  .chart {
    position: relative;
    width: 100%;
  }
  svg {
    display: block;
    width: 100%;
    height: auto;
  }
  .grid {
    stroke: var(--fill-2, rgba(0, 0, 0, 0.08));
    stroke-width: 1;
  }
  .axis {
    fill: var(--text-dim);
    font-size: 11px;
  }
  .value {
    fill: var(--text);
    font-size: 12px;
    font-weight: 700;
  }
  .line {
    fill: none;
    stroke: var(--accent, #1c4ed8);
    stroke-width: 2;
    stroke-linejoin: round;
    stroke-linecap: round;
  }
  .dot {
    fill: var(--accent, #1c4ed8);
    stroke: var(--surface, #fff);
    stroke-width: 2;
  }
  .hit {
    pointer-events: all;
    fill: transparent;
    cursor: default;
  }
  .tip {
    position: absolute;
    transform: translate(-50%, calc(-100% - 12px));
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 6px 10px;
    border-radius: 8px;
    background: var(--popup-bg, var(--surface));
    border: 1px solid var(--content-border);
    box-shadow: var(--elev-2);
    font-size: 12px;
    color: var(--text-dim);
    white-space: nowrap;
    pointer-events: none;
  }
  .tip strong {
    color: var(--text);
  }
</style>
