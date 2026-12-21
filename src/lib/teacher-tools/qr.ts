import { invoke } from "@tauri-apps/api/core";
import { esc } from "./render";

export type QrMatrix = { size: number; modules: boolean[] };
export type QrStrength = "L" | "M" | "Q" | "H";

export function makeQr(text: string, strength: QrStrength): Promise<QrMatrix> {
  return invoke<QrMatrix>("teacher_qr", { text, ecc: strength });
}

/** An SVG of the code, with a quiet border of `margin` modules. */
export function qrSvg(qr: QrMatrix, opts: { dark?: string; light?: string; margin?: number; px?: number } = {}): string {
  const margin = opts.margin ?? 4;
  const dark = /^#[0-9a-f]{3,8}$/i.test(opts.dark ?? "") ? opts.dark! : "#000000";
  const light = /^#[0-9a-f]{3,8}$/i.test(opts.light ?? "") ? opts.light! : "#ffffff";
  const total = qr.size + margin * 2;
  let path = "";
  for (let y = 0; y < qr.size; y++) {
    for (let x = 0; x < qr.size; x++) {
      if (!qr.modules[y * qr.size + x]) continue;
      // Join dark modules in a row into one rectangle.
      let run = 1;
      while (x + run < qr.size && qr.modules[y * qr.size + x + run]) run++;
      path += `M${x + margin} ${y + margin}h${run}v1h-${run}z`;
      x += run - 1;
    }
  }
  const px = opts.px ? ` width="${opts.px}" height="${opts.px}"` : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}"${px} shape-rendering="crispEdges"><rect width="${total}" height="${total}" fill="${light}"/><path d="${path}" fill="${dark}"/></svg>`;
}

/** Draws the code (and a caption under it) on a canvas, for saving as PNG. */
export function qrCanvas(qr: QrMatrix, opts: { px: number; dark: string; caption?: string }): HTMLCanvasElement {
  const margin = 4;
  const total = qr.size + margin * 2;
  const cell = Math.max(1, Math.floor(opts.px / total));
  const side = cell * total;
  const captionH = opts.caption ? Math.round(side * 0.14) : 0;
  const canvas = document.createElement("canvas");
  canvas.width = side;
  canvas.height = side + captionH;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = opts.dark;
  for (let y = 0; y < qr.size; y++)
    for (let x = 0; x < qr.size; x++) if (qr.modules[y * qr.size + x]) ctx.fillRect((x + margin) * cell, (y + margin) * cell, cell, cell);
  if (opts.caption) {
    ctx.fillStyle = "#111827";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    let size = Math.round(captionH * 0.55);
    ctx.font = `600 ${size}px "Segoe UI", Arial, sans-serif`;
    while (size > 8 && ctx.measureText(opts.caption).width > side * 0.92) {
      size--;
      ctx.font = `600 ${size}px "Segoe UI", Arial, sans-serif`;
    }
    ctx.fillText(opts.caption, side / 2, side + captionH / 2 - cell);
  }
  return canvas;
}

/** "Label | link" lines (or just links) for a printed sheet of codes. */
export function parseQrLines(text: string): { label: string; value: string }[] {
  return text
    .replace(/\r/g, "")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const bar = line.indexOf("|");
      if (bar < 0) return { label: "", value: line };
      return { label: line.slice(0, bar).trim(), value: line.slice(bar + 1).trim() };
    })
    .filter((x) => x.value);
}

export function qrSheetPages(cards: { label: string; svg: string }[], perPage: number): string[] {
  const pages: string[] = [];
  for (let i = 0; i < cards.length; i += perPage) {
    const items = cards
      .slice(i, i + perPage)
      .map((c) => `<div class="qs-card"><div class="qs-code">${c.svg}</div>${c.label ? `<div class="qs-label">${esc(c.label)}</div>` : ""}</div>`)
      .join("");
    pages.push(`<div class="qs qs-${perPage}">${items}</div>`);
  }
  return pages;
}

export const QR_SHEET_CSS = `
.qs { position:absolute; inset:0; padding:36px; display:grid; gap:18px; font-family:"Segoe UI",Arial,sans-serif; background:#fff; }
.qs-4 { grid-template-columns:repeat(2,1fr); grid-template-rows:repeat(2,1fr); }
.qs-6 { grid-template-columns:repeat(2,1fr); grid-template-rows:repeat(3,1fr); }
.qs-12 { grid-template-columns:repeat(3,1fr); grid-template-rows:repeat(4,1fr); }
.qs-20 { grid-template-columns:repeat(4,1fr); grid-template-rows:repeat(5,1fr); }
.qs-card { border:1.5px dashed #94a3b8; border-radius:10px; display:flex; flex-direction:column; align-items:center; justify-content:center; gap:6px; padding:10px; min-height:0; }
.qs-code { flex:1; min-height:0; width:100%; display:flex; justify-content:center; }
.qs-code svg { height:100%; width:auto; max-width:100%; }
.qs-label { font-size:15px; font-weight:600; text-align:center; color:#111827; }
`;
