/**
 * A small PDF writer: one JPEG image per page, filling the page. Enough for
 * certificates, seat plans and worksheets drawn on a canvas.
 */

export type PaperId = "a4" | "letter" | "legal";
export type Orientation = "portrait" | "landscape";

export const PAPERS: { id: PaperId; label: string; widthIn: number; heightIn: number }[] = [
  { id: "a4", label: "A4", widthIn: 8.27, heightIn: 11.69 },
  { id: "letter", label: "Short (8.5 × 11 in)", widthIn: 8.5, heightIn: 11 },
  { id: "legal", label: "Long (8.5 × 13 in)", widthIn: 8.5, heightIn: 13 },
];

export type PageSize = { widthIn: number; heightIn: number };

export function pageSize(paper: PaperId, orientation: Orientation): PageSize {
  const p = PAPERS.find((x) => x.id === paper) ?? PAPERS[0];
  return orientation === "landscape" ? { widthIn: p.heightIn, heightIn: p.widthIn } : { widthIn: p.widthIn, heightIn: p.heightIn };
}

export type JpegPage = { jpeg: Uint8Array; widthPx: number; heightPx: number };

const enc = new TextEncoder();

/** Builds a PDF whose pages are the given JPEG images, each `size` big. */
export function buildImagePdf(pages: JpegPage[], size: PageSize): Uint8Array {
  if (pages.length === 0) throw new Error("A PDF needs at least one page.");
  const w = +(size.widthIn * 72).toFixed(2);
  const h = +(size.heightIn * 72).toFixed(2);
  const chunks: Uint8Array[] = [];
  const offsets: number[] = [];
  let length = 0;
  const push = (part: string | Uint8Array) => {
    const bytes = typeof part === "string" ? enc.encode(part) : part;
    chunks.push(bytes);
    length += bytes.length;
  };
  const object = (id: number, body: () => void) => {
    offsets[id] = length;
    push(`${id} 0 obj\n`);
    body();
    push("\nendobj\n");
  };

  // Objects: 1 catalog, 2 page tree, then per page: page, content, image.
  const pageIds = pages.map((_, i) => 3 + i * 3);
  push("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n");
  object(1, () => push("<< /Type /Catalog /Pages 2 0 R >>"));
  object(2, () => push(`<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pages.length} >>`));
  pages.forEach((page, i) => {
    const pageId = pageIds[i];
    const contentId = pageId + 1;
    const imageId = pageId + 2;
    const draw = `q ${w} 0 0 ${h} 0 0 cm /Im0 Do Q`;
    object(pageId, () =>
      push(
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Resources << /XObject << /Im0 ${imageId} 0 R >> >> /Contents ${contentId} 0 R >>`,
      ),
    );
    object(contentId, () => push(`<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`));
    object(imageId, () => {
      push(
        `<< /Type /XObject /Subtype /Image /Width ${page.widthPx} /Height ${page.heightPx} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${page.jpeg.length} >>\nstream\n`,
      );
      push(page.jpeg);
      push("\nendstream");
    });
  });
  const total = 3 + pages.length * 3;
  const xref = length;
  let table = `xref\n0 ${total}\n0000000000 65535 f \n`;
  for (let id = 1; id < total; id++) table += `${String(offsets[id]).padStart(10, "0")} 00000 n \n`;
  push(table);
  push(`trailer\n<< /Size ${total} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);

  const out = new Uint8Array(length);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}
