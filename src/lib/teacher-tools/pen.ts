export type PenTool = "pen" | "highlighter" | "line" | "arrow" | "rect" | "ellipse" | "eraser";
export type Point = { x: number; y: number };
export type Stroke = { tool: Exclude<PenTool, "eraser">; color: string; width: number; points: Point[] };

export const PEN_COLORS = ["#E11D48", "#1C4ED8", "#16A34A", "#F59E0B", "#111827", "#FFFFFF"];
export const PEN_SIZES = [3, 6, 12];

/** Shortest distance from p to the segment a–b. */
export function distToSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = dx * dx + dy * dy;
  const t = len ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len)) : 0;
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/** The outline points of a stroke, for hit testing by the eraser. */
function outline(s: Stroke): Point[] {
  if (s.tool === "pen" || s.tool === "highlighter") return s.points;
  const a = s.points[0];
  const b = s.points[s.points.length - 1] ?? a;
  if (!a) return [];
  if (s.tool === "line" || s.tool === "arrow") return [a, b];
  if (s.tool === "rect") return [a, { x: b.x, y: a.y }, b, { x: a.x, y: b.y }, a];
  const cx = (a.x + b.x) / 2;
  const cy = (a.y + b.y) / 2;
  const rx = Math.abs(b.x - a.x) / 2;
  const ry = Math.abs(b.y - a.y) / 2;
  return Array.from({ length: 33 }, (_, i) => {
    const t = (i / 32) * Math.PI * 2;
    return { x: cx + rx * Math.cos(t), y: cy + ry * Math.sin(t) };
  });
}

/** True if the eraser at p (radius r) touches the stroke. */
export function hits(stroke: Stroke, p: Point, r: number): boolean {
  const pts = outline(stroke);
  const reach = r + stroke.width / 2;
  if (pts.length === 1) return Math.hypot(p.x - pts[0].x, p.y - pts[0].y) <= reach;
  for (let i = 1; i < pts.length; i++) if (distToSegment(p, pts[i - 1], pts[i]) <= reach) return true;
  return false;
}

export function drawStroke(ctx: CanvasRenderingContext2D, s: Stroke) {
  const pts = s.points;
  if (!pts.length) return;
  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.strokeStyle = s.color;
  ctx.fillStyle = s.color;
  ctx.lineWidth = s.tool === "highlighter" ? s.width * 3 : s.width;
  ctx.globalAlpha = s.tool === "highlighter" ? 0.35 : 1;
  const a = pts[0];
  const b = pts[pts.length - 1];
  ctx.beginPath();
  if (s.tool === "pen" || s.tool === "highlighter") {
    if (pts.length === 1) {
      ctx.arc(a.x, a.y, ctx.lineWidth / 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      return;
    }
    ctx.moveTo(a.x, a.y);
    for (let i = 1; i < pts.length - 1; i++) {
      const mid = { x: (pts[i].x + pts[i + 1].x) / 2, y: (pts[i].y + pts[i + 1].y) / 2 };
      ctx.quadraticCurveTo(pts[i].x, pts[i].y, mid.x, mid.y);
    }
    ctx.lineTo(b.x, b.y);
  } else if (s.tool === "line" || s.tool === "arrow") {
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    if (s.tool === "arrow") {
      const angle = Math.atan2(b.y - a.y, b.x - a.x);
      const head = Math.max(14, s.width * 4);
      ctx.moveTo(b.x, b.y);
      ctx.lineTo(b.x - head * Math.cos(angle - 0.45), b.y - head * Math.sin(angle - 0.45));
      ctx.moveTo(b.x, b.y);
      ctx.lineTo(b.x - head * Math.cos(angle + 0.45), b.y - head * Math.sin(angle + 0.45));
    }
  } else if (s.tool === "rect") {
    ctx.rect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y));
  } else {
    ctx.ellipse((a.x + b.x) / 2, (a.y + b.y) / 2, Math.abs(b.x - a.x) / 2, Math.abs(b.y - a.y) / 2, 0, 0, Math.PI * 2);
  }
  ctx.stroke();
  ctx.restore();
}
