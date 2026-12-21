import { invoke } from "@tauri-apps/api/core";

export type SaveExt = "pdf" | "png" | "svg" | "csv" | "txt";

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    binary += String.fromCharCode(...bytes.subarray(i, i + step));
  }
  return btoa(binary);
}

export function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

/** Asks where to save (Downloads first). Returns the path, or null if cancelled. */
export async function saveFile(fileName: string, ext: SaveExt, data: Uint8Array | string): Promise<string | null> {
  const bytes = typeof data === "string" ? new TextEncoder().encode(data) : data;
  return invoke<string | null>("teacher_save_file", { fileName, ext, base64: bytesToBase64(bytes) });
}

export function openFile(path: string): Promise<void> {
  return invoke("open_path_default", { path });
}

export function showInFolder(path: string): Promise<void> {
  return invoke("reveal_file", { path });
}

export type OpenedDoc = { name: string; kind: "text" | "pdf"; text: string | null; base64: string | null };

export function openDocument(kinds: ("txt" | "md" | "csv" | "docx" | "pdf")[]): Promise<OpenedDoc | null> {
  return invoke<OpenedDoc | null>("teacher_open_document", { kinds });
}

export function errorText(e: unknown): string {
  if (typeof e === "string") return e;
  if (e instanceof Error) return e.message;
  return "Something went wrong.";
}
