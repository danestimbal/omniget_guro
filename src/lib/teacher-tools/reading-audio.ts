// Reading Check audio: records the learner with the computer's microphone, keeps
// each recording on this computer (in the app's own storage) and asks the offline
// speech recognizer what it heard.

import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { bytesToBase64 } from "./files";

// ---------------------------------------------------------------- recording

export type Recorder = {
  /** Stops recording and returns the audio. */
  stop(): Promise<Blob>;
  /** Stops and throws the audio away. */
  cancel(): void;
};

function pickType(): string {
  for (const t of ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus", "audio/mp4"]) {
    if (typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(t)) return t;
  }
  return "";
}

/** Starts recording; throws when there is no microphone or it is blocked. */
export async function startRecording(): Promise<Recorder> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
  const type = pickType();
  const rec = new MediaRecorder(stream, { ...(type ? { mimeType: type } : {}), audioBitsPerSecond: 48_000 });
  const chunks: Blob[] = [];
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  const release = () => stream.getTracks().forEach((t) => t.stop());
  rec.start(1000);
  return {
    stop: () =>
      new Promise<Blob>((resolve) => {
        rec.onstop = () => {
          release();
          resolve(new Blob(chunks, { type: rec.mimeType || type || "audio/webm" }));
        };
        if (rec.state === "inactive") rec.onstop(new Event("stop"));
        else rec.stop();
      }),
    cancel: () => {
      rec.onstop = null;
      if (rec.state !== "inactive") rec.stop();
      release();
    },
  };
}

// ---------------------------------------------------------------- storage

const DB = "gurohub-reading";
const STORE = "audio";

function db(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const d = await db();
  try {
    return await new Promise<T>((resolve, reject) => {
      const req = fn(d.transaction(STORE, mode).objectStore(STORE));
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  } finally {
    d.close();
  }
}

export const saveAudio = (id: string, blob: Blob) => run("readwrite", (s) => s.put(blob, id)).then(() => undefined);
export const loadAudio = (id: string) => run<Blob | undefined>("readonly", (s) => s.get(id));
export const deleteAudio = (id: string) => run("readwrite", (s) => s.delete(id)).then(() => undefined);
export const clearAudio = () => run("readwrite", (s) => s.clear()).then(() => undefined);

// ---------------------------------------------------------------- speech recognition

export type AsrStatus = { ready: boolean; model: string; model_bytes: number; runtime_installed: boolean; available: boolean };

export const asrStatus = () => invoke<AsrStatus>("reading_asr_status");

/** Downloads the speech model once (and the engine, if missing). onProgress gets 0–1. */
export async function installAsr(model: string, onProgress: (fraction: number, stage: string) => void): Promise<void> {
  const stop = await listen<{ model: string; stage: string; fraction: number }>("dictation-model-progress", (e) => {
    if (e.payload.model === model) onProgress(e.payload.fraction, e.payload.stage);
  });
  try {
    await invoke("dictation_install_model", { model });
  } finally {
    stop();
  }
}

/** What the recognizer heard in the recording. lang: "fil" or "en". */
export async function transcribe(blob: Blob, lang: "fil" | "en", durationMs: number): Promise<string> {
  const audioB64 = bytesToBase64(new Uint8Array(await blob.arrayBuffer()));
  const out = await invoke<{ text: string }>("reading_transcribe", { audioB64, lang, durationMs: Math.round(durationMs) });
  return out.text;
}
