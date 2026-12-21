type PdfJs = typeof import("pdfjs-dist");

const ASSETS = "/vendor/pdfjs/";
let lib: Promise<PdfJs> | null = null;

function pdfjs(): Promise<PdfJs> {
  lib ??= import("pdfjs-dist/legacy/build/pdf.min.mjs").then(() => {
    const loaded = (globalThis as unknown as { pdfjsLib: PdfJs }).pdfjsLib;
    const worker = loaded.GlobalWorkerOptions.workerSrc;
    if (!worker || worker === "./pdf.worker.mjs") loaded.GlobalWorkerOptions.workerSrc = `${ASSETS}pdf.worker.min.mjs`;
    return loaded;
  });
  return lib;
}

/** The text of a PDF, one paragraph per line where the PDF marks line ends. */
export async function pdfText(data: Uint8Array, maxPages = 200): Promise<string> {
  const task = (await pdfjs()).getDocument({
    data,
    cMapUrl: `${ASSETS}cmaps/`,
    cMapPacked: true,
    standardFontDataUrl: `${ASSETS}standard_fonts/`,
    wasmUrl: `${ASSETS}wasm/`,
  });
  const pdf = await task.promise;
  const pages: string[] = [];
  for (let n = 1; n <= Math.min(pdf.numPages, maxPages); n++) {
    const content = await (await pdf.getPage(n)).getTextContent();
    let text = "";
    for (const item of content.items) {
      if (!("str" in item)) continue;
      text += item.str;
      if (item.hasEOL) text += "\n";
      else if (item.str && !item.str.endsWith(" ")) text += " ";
    }
    pages.push(text.replace(/[ \t]+\n/g, "\n").replace(/ {2,}/g, " ").trim());
  }
  await task.destroy();
  return pages.filter(Boolean).join("\n\n");
}
