<script lang="ts" module>
  export const WHEEL_COLORS = ["#1C4ED8", "#F59E0B", "#0EA5E9", "#DC2626", "#16A34A", "#7C3AED", "#EA580C", "#0F766E"];

  export function sliceColor(i: number, n: number): string {
    const c = WHEEL_COLORS.length;
    // Keep the last slice from matching the first one next to it.
    if (i === n - 1 && n > 1 && (n - 1) % c === 0) return WHEEL_COLORS[2];
    return WHEEL_COLORS[i % c];
  }

  /** Which entry is under the pointer (at the top) for a rotation in radians. */
  export function indexAt(rotation: number, n: number): number {
    if (n <= 0) return -1;
    const seg = (Math.PI * 2) / n;
    const turn = (((-rotation) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
    return Math.min(n - 1, Math.floor(turn / seg));
  }
</script>

<script lang="ts">
  let {
    entries,
    rotation,
    size = 520,
    onclick,
  }: { entries: string[]; rotation: number; size?: number; onclick?: () => void } = $props();

  let canvas: HTMLCanvasElement | undefined = $state();

  function draw() {
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(size * dpr);
    canvas.height = Math.round(size * dpr);
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size, size);
    const r = size / 2 - 10;
    const cx = size / 2;
    const cy = size / 2;
    const n = entries.length;

    ctx.beginPath();
    ctx.arc(cx, cy, r + 6, 0, Math.PI * 2);
    ctx.fillStyle = "#0B1530";
    ctx.fill();

    if (n === 0) {
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fillStyle = "#E2E8F0";
      ctx.fill();
    }
    const seg = (Math.PI * 2) / Math.max(n, 1);
    const fontSize = Math.max(11, Math.min(30, (r * seg) / 1.6, 340 / Math.max(6, n)));
    for (let i = 0; i < n; i++) {
      const start = rotation + i * seg - Math.PI / 2;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, r, start, start + seg);
      ctx.closePath();
      ctx.fillStyle = sliceColor(i, n);
      ctx.fill();
      if (n > 1) {
        ctx.strokeStyle = "rgba(255,255,255,0.55)";
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
      ctx.save();
      ctx.translate(cx, cy);
      const mid = start + seg / 2;
      // Names on the left half are turned around so none reads upside down.
      const flip = Math.cos(mid) < 0;
      ctx.rotate(flip ? mid + Math.PI : mid);
      ctx.fillStyle = sliceColor(i, n) === "#F59E0B" ? "#1F1300" : "#FFFFFF";
      ctx.font = `600 ${fontSize}px "Segoe UI", system-ui, sans-serif`;
      ctx.textAlign = flip ? "left" : "right";
      ctx.textBaseline = "middle";
      const maxWidth = r * 0.72;
      let label = entries[i];
      while (label.length > 1 && ctx.measureText(label).width > maxWidth) label = label.slice(0, -1);
      if (label !== entries[i]) label = `${label.slice(0, -1)}…`;
      ctx.fillText(label, flip ? -(r - 16) : r - 16, 0);
      ctx.restore();
    }

    // Hub
    ctx.beginPath();
    ctx.arc(cx, cy, Math.max(22, r * 0.12), 0, Math.PI * 2);
    ctx.fillStyle = "#FFFFFF";
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = "#0B1530";
    ctx.stroke();

    // Pointer at the top
    ctx.beginPath();
    ctx.moveTo(cx - 18, 2);
    ctx.lineTo(cx + 18, 2);
    ctx.lineTo(cx, 38);
    ctx.closePath();
    ctx.fillStyle = "#FBBF24";
    ctx.strokeStyle = "#0B1530";
    ctx.lineWidth = 3;
    ctx.fill();
    ctx.stroke();
  }

  $effect(() => {
    void entries.length;
    void entries.join("\u0000");
    void rotation;
    void size;
    draw();
  });
</script>

<canvas
  bind:this={canvas}
  style:width="{size}px"
  class="wheel"
  aria-label="Name wheel with {entries.length} names"
  onclick={() => onclick?.()}
></canvas>

<style>
  .wheel {
    display: block;
    max-width: 100%;
    height: auto;
    aspect-ratio: 1;
    cursor: pointer;
    border-radius: 50%;
  }
</style>
