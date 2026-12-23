import { emit } from "@tauri-apps/api/event";

type Args = Record<string, unknown>;

// Video Editor stand-ins for the browser preview: a short video, a photo and a song.
const MEDIA = ["/preview/Videos/class trip.mp4", "/preview/Videos/science demo.mp4", "/preview/Pictures/school photo.png"];
const SONG = "/preview/Music/happy song.m4a";
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const onEditor = () => location.pathname.startsWith("/video-editor");
let cancelled = new Set<string>();

function probe({ path }: Args) {
  const p = String(path ?? "");
  const name = p.split(/[\\/]/).pop() ?? p;
  const ext = name.split(".").pop()?.toLowerCase() ?? "";
  if (["png", "jpg", "jpeg", "webp"].includes(ext)) return { path: p, name, kind: "image", duration_ms: 0, width: 1200, height: 900, has_audio: false };
  if (["mp3", "m4a", "wav", "ogg"].includes(ext)) return { path: p, name, kind: "audio", duration_ms: 12_000, width: 0, height: 0, has_audio: true };
  if (p.includes("missing")) throw "The file could not be opened. It may have been moved or deleted.";
  return { path: p, name, kind: "video", duration_ms: 3_000, width: 320, height: 240, has_audio: true };
}

async function render({ jobId, request }: Args) {
  const id = String(jobId);
  const req = request as { output: string; clips: unknown[] };
  await emit("editor-render-progress", { job_id: id, percent: 0, stage: "preparing" });
  for (let p = 10; p <= 100; p += 15) {
    await sleep(250);
    if (cancelled.has(id)) {
      cancelled.delete(id);
      throw "Cancelled.";
    }
    await emit("editor-render-progress", { job_id: id, percent: Math.min(p, 99), stage: "rendering" });
  }
  return { output: req.output, size_bytes: 4_200_000, duration_ms: 9_000 };
}

export const editorFixtures: Record<string, (args: Args) => unknown> = {
  editor_probe: probe,
  editor_render: render,
  editor_save_recording: ({ audioB64 }) => {
    const bytes = Math.floor((String(audioB64 ?? "").length * 3) / 4);
    if (bytes < 64) throw "The recording is empty.";
    return { path: "/preview/Music/happy song.m4a", name: "Voice-over.m4a", kind: "audio", duration_ms: 3_000, width: 0, height: 0, has_audio: true };
  },
  // A warm look: red up, blue down.
  editor_read_lut: () => "TITLE \"Warm\"\nLUT_3D_SIZE 2\n0 0 0\n1 0.05 0\n0.05 0.95 0\n1 1 0\n0 0 0.75\n1 0.05 0.75\n0.05 0.95 0.75\n1 1 0.75\n",
  editor_cancel: ({ jobId }) => {
    cancelled = new Set([...cancelled, String(jobId)]);
    return null;
  },
};

export function editorDialog(options: Record<string, unknown> | undefined): unknown {
  if (!onEditor()) return undefined;
  const filters = (options?.filters as { extensions?: string[] }[] | undefined) ?? [];
  if (filters.length === 1 && filters[0].extensions?.includes("cube")) return "/preview/Looks/Warm.cube";
  const musicOnly = filters.length === 1 && filters[0].extensions?.includes("m4a");
  if (filters.length === 1 && /overlay/i.test(String((filters[0] as { name?: string }).name ?? ""))) return [MEDIA[2]];
  return musicOnly ? [SONG] : MEDIA;
}

export function editorSaveDialog(options: Record<string, unknown> | undefined): unknown {
  if (!onEditor()) return undefined;
  return `/preview/Videos/${typeof options?.defaultPath === "string" ? options.defaultPath : "My video.mp4"}`;
}
