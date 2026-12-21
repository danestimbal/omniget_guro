import { buildImagePdf, type JpegPage, type PageSize } from "./pdf";

/** CSS pixels per inch: pages are laid out at this size, then drawn sharper. */
export const CSS_DPI = 96;

/**
 * Draws an HTML fragment onto a canvas through an SVG image. Only system
 * fonts and data: images show; anything fetched from the network does not.
 */
export async function renderHtml(html: string, css: string, widthCss: number, heightCss: number, scale = 1): Promise<HTMLCanvasElement> {
  const host = document.createElement("div");
  host.setAttribute("style", `width:${widthCss}px;height:${heightCss}px;overflow:hidden;position:relative;background:#fff`);
  host.innerHTML = html;
  const body = new XMLSerializer().serializeToString(host);
  const style = new XMLSerializer().serializeToString(Object.assign(document.createElement("style"), { textContent: css }));
  const w = Math.round(widthCss * scale);
  const h = Math.round(heightCss * scale);
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${widthCss} ${heightCss}">` +
    `<foreignObject x="0" y="0" width="${widthCss}" height="${heightCss}">` +
    `<div xmlns="http://www.w3.org/1999/xhtml">${style}${body}</div>` +
    `</foreignObject></svg>`;
  const img = new Image();
  img.decoding = "sync";
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  await img.decode();
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Drawing is not available.");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);
  return canvas;
}

export async function canvasBytes(canvas: HTMLCanvasElement, type: "image/jpeg" | "image/png", quality = 0.9): Promise<Uint8Array> {
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));
  if (!blob) throw new Error("The picture could not be made.");
  return new Uint8Array(await blob.arrayBuffer());
}

/** Lays out each HTML page at the paper size and joins them into one PDF. */
export async function htmlPagesToPdf(
  pages: string[],
  css: string,
  size: PageSize,
  opts: { dpi?: number; onProgress?: (done: number, total: number) => void } = {},
): Promise<Uint8Array> {
  const dpi = opts.dpi ?? 150;
  const widthCss = Math.round(size.widthIn * CSS_DPI);
  const heightCss = Math.round(size.heightIn * CSS_DPI);
  const out: JpegPage[] = [];
  for (let i = 0; i < pages.length; i++) {
    const canvas = await renderHtml(pages[i], css, widthCss, heightCss, dpi / CSS_DPI);
    out.push({ jpeg: await canvasBytes(canvas, "image/jpeg", 0.9), widthPx: canvas.width, heightPx: canvas.height });
    opts.onProgress?.(i + 1, pages.length);
  }
  return buildImagePdf(out, size);
}

/** Escapes text for use inside generated HTML. */
export function esc(text: string): string {
  return text.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

/** Reads a picture the teacher picked as a data: URL (for logos and signatures). */
export function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}
