<script lang="ts">
  import { onDestroy, onMount, tick } from "svelte";
  import { convertFileSrc, invoke } from "@tauri-apps/api/core";
  import { listen } from "@tauri-apps/api/event";
  import { getCurrentWebview } from "@tauri-apps/api/webview";
  import { open as openDialog, save as saveDialog } from "@tauri-apps/plugin-dialog";
  import ToolPage from "#components/teacher-tools/ToolPage.svelte";
  import { bytesToBase64, errorText } from "$lib/teacher-tools/files";
  import { startRecording, type Recorder } from "$lib/teacher-tools/reading-audio";
  import {
    BLENDS,
    LOOKS,
    MOTIONS,
    applyLut,
    layerPos,
    layerSpan,
    parseCube,
    setKey,
    svgMatrix,
    viewAt,
    viewTransform,
    type BlendMode,
    type LookId,
    type Lut,
    ANIMS,
    AUDIO_EXTS,
    FONTS,
    IMAGE_EXTS,
    PHOTO_SECONDS,
    SPEEDS,
    TRANSITIONS,
    VIDEO_EXTS,
    buildRequest,
    canvasDrawer,
    captionAt,
    chromaKey,
    clampClip,
    clipLength,
    cssFilter,
    drawCaption,
    drawTitleAt,
    duckSpans,
    emptyProject,
    fadeLevel,
    keySimilarity,
    layerLevel,
    move,
    musicLevel,
    newId,
    outputSize,
    placeCaptions,
    segmentAt,
    segments,
    sourceTime,
    splitAt,
    tidyCaptions,
    timecode,
    totalLength,
    transitionAt,
    upgradeProject,
    type Aspect,
    type Caption,
    type Clip,
    type HeardSegment,
    type Layer,
    type Music,
    type Project,
    type Quality,
    type Segment,
    type Title,
    type TitleAnim,
    type TitleFont,
    type TitlePosition,
    type TitleStyle,
    type TransitionKind,
  } from "$lib/teacher-tools/video-editor";

  type MediaInfo = { path: string; name: string; kind: "video" | "image" | "audio"; duration_ms: number; width: number; height: number; has_audio: boolean };
  type Kind = "clip" | "title" | "music" | "layer" | "caption";
  type Selection = { kind: Kind; id: string } | null;
  type Outcome = { output: string; size_bytes: number; duration_ms: number };
  type AsrStatus = { ready: boolean; default_model: string; models: { id: string; bytes: number; downloaded: boolean }[] };
  type SlotView = { seg: Segment; opacity: number; transform: string; clip: string; z: number; audio: number; kb: string };

  const KEY = "gurohub.teacher.videoEditor.v1";
  const HISTORY = 80;

  function load(): Project {
    try {
      return upgradeProject(JSON.parse(localStorage.getItem(KEY) ?? "null"));
    } catch {
      return emptyProject();
    }
  }

  let project = $state<Project>(load());
  let selected = $state<Selection>(null);
  let time = $state(0);
  let playing = $state(false);
  let pps = $state(40);
  let quality = $state<Quality>("balanced");
  let past = $state<string[]>([]);
  let future = $state<string[]>([]);
  let missing = $state<string[]>([]);
  let adding = $state(0);
  let dragging = $state(false);
  let notice = $state<{ kind: "error" | "info" | "success"; text: string; path?: string } | null>(null);
  let render = $state<{ job: string; percent: number; stage: string } | null>(null);
  let recording = $state<{ startAt: number; rec: Recorder } | null>(null);
  let savingVoice = $state(false);
  let captionLang = $state<"auto" | "en" | "tl">("auto");
  let captionJob = $state<{ job: string; stage: "download" | "listen"; percent: number; label: string } | null>(null);
  let captionCancelled = false;
  /** The keyframe being edited (of the selected clip or overlay). */
  let selKey = $state<number | null>(null);
  let lastSel = "";
  $effect(() => {
    const id = selected?.id ?? "";
    if (id !== lastSel) {
      lastSel = id;
      selKey = null;
    }
  });
  const luts = new Map<string, Lut>();
  let lutVersion = $state(0);
  const lutCanvases = $state<(HTMLCanvasElement | undefined)[]>([undefined, undefined]);
  const slotImgs = $state<(HTMLImageElement | undefined)[]>([undefined, undefined]);

  const slotVideos = $state<(HTMLVideoElement | undefined)[]>([undefined, undefined]);
  const slotPath = ["", ""];
  let canvasEl = $state<HTMLCanvasElement>();
  let stageEl = $state<HTMLDivElement>();
  let timelineEl = $state<HTMLDivElement>();
  const audios = new Map<string, HTMLAudioElement>();
  const layerEls = new Map<string, HTMLVideoElement | HTMLImageElement>();
  const keyCanvases = new Map<string, HTMLCanvasElement>();
  let raf = 0;
  let last = 0;
  let waitingSince = 0;

  let segs = $derived(segments(project.clips));
  let total = $derived(totalLength(project.clips));
  let current = $derived(segmentAt(segs, time));
  let size = $derived(outputSize(project.aspect, project.resolution));
  let selClip = $derived(selected?.kind === "clip" ? project.clips.find((c) => c.id === selected?.id) : undefined);
  let selTitle = $derived(selected?.kind === "title" ? project.titles.find((t) => t.id === selected?.id) : undefined);
  let selMusic = $derived(selected?.kind === "music" ? project.music.find((m) => m.id === selected?.id) : undefined);
  let selLayer = $derived(selected?.kind === "layer" ? project.layers.find((l) => l.id === selected?.id) : undefined);
  let selCaption = $derived(selected?.kind === "caption" ? project.captions.find((c) => c.id === selected?.id) : undefined);
  let selSeg = $derived(selClip ? segs.find((s) => s.clip.id === selClip?.id) : undefined);
  let span = $derived(Math.max(total, 10));
  let ticks = $derived.by(() => {
    const step = [1, 2, 5, 10, 15, 30, 60, 120, 300].find((s) => s * pps >= 70) ?? 600;
    const out: number[] = [];
    for (let t = 0; t <= span + step; t += step) out.push(t);
    return out;
  });
  let voices = $derived(project.music.filter((m) => m.voice).length);

  /** What each of the two preview slots shows now, with transition effects. */
  let view = $derived.by((): (SlotView | null)[] => {
    const out: (SlotView | null)[] = [null, null];
    const cur = segmentAt(segs, time);
    if (!cur) return out;
    const tr = transitionAt(segs, time);
    const base = (seg: Segment, z: number): SlotView => ({
      seg,
      opacity: fadeLevel(seg, time),
      transform: "",
      clip: "",
      z,
      audio: 1,
      kb: viewTransform(viewAt(seg.clip.motion, time - seg.from, seg.to - seg.from)),
    });
    if (!tr) {
      out[cur.index % 2] = base(cur, 1);
      return out;
    }
    const a = base(tr.out, 1);
    const b = base(tr.in, 2);
    const p = tr.p;
    a.audio = 1 - p;
    b.audio = p;
    switch (tr.in.clip.transition?.kind) {
      case "fadeblack":
      case "fadewhite":
        if (p < 0.5) b.opacity = 0;
        else a.opacity = 0;
        break;
      case "wipeleft":
        b.clip = `inset(0 0 0 ${((1 - p) * 100).toFixed(2)}%)`;
        break;
      case "wiperight":
        b.clip = `inset(0 ${((1 - p) * 100).toFixed(2)}% 0 0)`;
        break;
      case "slideleft":
        b.transform = `translateX(${((1 - p) * 100).toFixed(2)}%)`;
        a.transform = `translateX(${(-p * 100).toFixed(2)}%)`;
        break;
      case "slideright":
        b.transform = `translateX(${(-(1 - p) * 100).toFixed(2)}%)`;
        a.transform = `translateX(${(p * 100).toFixed(2)}%)`;
        break;
      case "circleopen":
        b.clip = `circle(${(p * 71).toFixed(2)}% at 50% 50%)`;
        break;
      default:
        b.opacity *= p;
    }
    out[tr.out.index % 2] = a;
    out[tr.in.index % 2] = b;
    return out;
  });
  let dip = $derived.by(() => {
    const tr = transitionAt(segs, time);
    const kind = tr?.in.clip.transition?.kind;
    if (!tr || (kind !== "fadeblack" && kind !== "fadewhite")) return null;
    return { color: kind === "fadewhite" ? "#fff" : "#000", opacity: 1 - Math.abs(2 * tr.p - 1) };
  });

  $effect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(project));
    } catch {
      // Storage full: the project still works for this visit.
    }
  });

  // ------------------------------------------------------------ history

  function snapshot() {
    past = [...past.slice(-(HISTORY - 1)), JSON.stringify(project)];
    future = [];
  }

  function change(fn: () => void) {
    snapshot();
    fn();
    refresh();
  }

  function undo() {
    const prev = past.at(-1);
    if (!prev) return;
    future = [...future, JSON.stringify(project)];
    past = past.slice(0, -1);
    project = upgradeProject(JSON.parse(prev));
    afterRestore();
  }

  function redo() {
    const next = future.at(-1);
    if (!next) return;
    past = [...past, JSON.stringify(project)];
    future = future.slice(0, -1);
    project = upgradeProject(JSON.parse(next));
    afterRestore();
  }

  function afterRestore() {
    if (selected && !findSelected()) selected = null;
    time = Math.min(time, total);
    refresh();
  }

  function listOf(kind: Kind): { id: string }[] {
    return kind === "clip"
      ? project.clips
      : kind === "title"
        ? project.titles
        : kind === "music"
          ? project.music
          : kind === "layer"
            ? project.layers
            : project.captions;
  }

  function findSelected() {
    if (!selected) return undefined;
    return listOf(selected.kind).find((x) => x.id === selected?.id);
  }

  // ------------------------------------------------------------ adding media

  const ext = (p: string) => p.split(".").pop()?.toLowerCase() ?? "";
  const pickList = (picked: unknown) => (Array.isArray(picked) ? picked : picked ? [picked] : []).filter((p): p is string => typeof p === "string");

  async function pickMedia() {
    const picked = await openDialog({
      multiple: true,
      directory: false,
      filters: [
        { name: "Videos and photos", extensions: [...VIDEO_EXTS, ...IMAGE_EXTS] },
        { name: "Music and sounds", extensions: AUDIO_EXTS },
      ],
    }).catch(() => null);
    await addFiles(pickList(picked));
  }

  async function pickMusic() {
    const picked = await openDialog({ multiple: true, directory: false, filters: [{ name: "Music and sounds", extensions: AUDIO_EXTS }] }).catch(() => null);
    await addFiles(pickList(picked), "music");
  }

  async function pickLayer() {
    const picked = await openDialog({
      multiple: true,
      directory: false,
      filters: [{ name: "Overlay: logo, picture or video", extensions: [...IMAGE_EXTS, ...VIDEO_EXTS] }],
    }).catch(() => null);
    await addFiles(pickList(picked), "layer");
  }

  async function addFiles(paths: string[], as: "auto" | "music" | "layer" = "auto") {
    if (!paths.length) return;
    const wasEmpty = !project.clips.length;
    notice = null;
    adding += paths.length;
    const failed: string[] = [];
    let first = true;
    for (const path of paths) {
      try {
        const info = await invoke<MediaInfo>("editor_probe", { path });
        const seconds = info.duration_ms / 1000;
        if (first) {
          snapshot();
          first = false;
        }
        if (info.kind === "audio" || (as === "music" && AUDIO_EXTS.includes(ext(path)))) {
          const songs = project.music.filter((m) => !m.voice);
          const start = songs.length ? Math.max(...songs.map((m) => m.start + m.length)) : 0;
          const room = total > start ? total - start : seconds;
          project.music.push({
            id: newId("m"),
            path,
            name: info.name,
            source: seconds,
            start: total > start ? start : 0,
            offset: 0,
            length: Math.max(0.5, Math.min(seconds, room || seconds)),
            volume: 0.6,
            fadeIn: 1,
            fadeOut: 2,
            duck: true,
          });
        } else if (as === "layer") {
          const image = info.kind === "image";
          const start = Math.min(time, Math.max(0, total - 0.5));
          const l: Layer = {
            id: newId("l"),
            kind: image ? "image" : "video",
            path,
            name: info.name,
            source: image ? 0 : seconds,
            width: info.width,
            height: info.height,
            hasAudio: info.has_audio,
            start,
            offset: 0,
            length: image ? Math.max(1, total - start || PHOTO_SECONDS) : Math.max(0.5, Math.min(seconds, total - start || seconds)),
            x: image ? 0.86 : 0.75,
            y: image ? 0.14 : 0.25,
            scale: image ? 0.18 : 0.35,
            opacity: 1,
            key: null,
            keyStrength: 0.3,
            volume: 1,
            muted: true,
            fade: false,
          };
          project.layers.push(l);
          selected = { kind: "layer", id: l.id };
          if (l.kind === "video") void makeThumb(path);
        } else {
          const c: Clip = {
            id: newId("c"),
            kind: info.kind === "image" ? "image" : "video",
            path,
            name: info.name,
            source: info.kind === "image" ? 0 : seconds,
            width: info.width,
            height: info.height,
            hasAudio: info.has_audio,
            start: 0,
            end: info.kind === "image" ? PHOTO_SECONDS : seconds,
            speed: 1,
            volume: 1,
            muted: false,
            brightness: 0,
            contrast: 1,
            saturation: 1,
            fadeIn: 0,
            fadeOut: 0,
            transition: null,
          };
          const at = selClip ? project.clips.findIndex((x) => x.id === selClip?.id) + 1 : project.clips.length;
          project.clips.splice(at, 0, c);
          selected = { kind: "clip", id: c.id };
          if (c.kind === "video") void makeThumb(path);
        }
        missing = missing.filter((m) => m !== path);
      } catch (e) {
        failed.push(`${path.split(/[\\/]/).pop()}: ${errorText(e)}`);
      } finally {
        adding -= 1;
      }
    }
    if (failed.length) notice = { kind: "error", text: `Some files could not be added. ${failed.join(" ")}` };
    refresh();
    if (wasEmpty && project.clips.length) void tick().then(fitZoom);
  }

  /** A small picture of a video for the timeline. */
  async function makeThumb(path: string) {
    const v = document.createElement("video");
    v.muted = true;
    v.preload = "auto";
    v.crossOrigin = "anonymous";
    v.src = convertFileSrc(path);
    try {
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error("timeout")), 6000);
        v.onloadedmetadata = () => {
          v.currentTime = Math.min(1, (v.duration || 2) / 3);
        };
        v.onseeked = () => {
          clearTimeout(timer);
          resolve();
        };
        v.onerror = () => {
          clearTimeout(timer);
          reject(new Error("load"));
        };
      });
      const canvas = document.createElement("canvas");
      canvas.height = 72;
      canvas.width = Math.round((72 * (v.videoWidth || 16)) / (v.videoHeight || 9));
      canvas.getContext("2d")?.drawImage(v, 0, 0, canvas.width, canvas.height);
      const url = canvas.toDataURL("image/jpeg", 0.7);
      project.clips.filter((c) => c.path === path).forEach((c) => (c.thumb = url));
      project.layers.filter((l) => l.path === path).forEach((l) => (l.thumb = url));
    } catch {
      // No picture; the item shows its name only.
    } finally {
      v.removeAttribute("src");
      v.load();
    }
  }

  function addTitle() {
    change(() => {
      const t: Title = {
        id: newId("t"),
        text: "Your title",
        start: Math.min(time, Math.max(0, total - 1)),
        duration: 4,
        position: "center",
        size: 9,
        color: "#ffffff",
        style: "shadow",
        font: "sans",
        fade: true,
        anim: "slide",
      };
      project.titles.push(t);
      selected = { kind: "title", id: t.id };
    });
  }

  // ------------------------------------------------------------ editing

  function split() {
    const next = splitAt(project.clips, time);
    if (!next) {
      notice = { kind: "info", text: "Move the playhead inside a clip (not at its very edge or in a transition) to split it." };
      return;
    }
    change(() => (project.clips = next));
  }

  function removeSelected() {
    if (!selected) return;
    const { kind, id } = selected;
    change(() => {
      if (kind === "clip") project.clips = project.clips.filter((c) => c.id !== id);
      else if (kind === "title") project.titles = project.titles.filter((t) => t.id !== id);
      else if (kind === "music") project.music = project.music.filter((m) => m.id !== id);
      else if (kind === "layer") project.layers = project.layers.filter((l) => l.id !== id);
      else project.captions = project.captions.filter((c) => c.id !== id);
      selected = null;
    });
    time = Math.min(time, total);
  }

  function duplicateSelected() {
    const copyOf = <T extends { id: string }>(x: T, prefix: string, over: Partial<T> = {}): T => ({ ...JSON.parse(JSON.stringify(x)), id: newId(prefix), ...over });
    if (selClip) {
      const i = project.clips.indexOf(selClip);
      const c = selClip;
      change(() => {
        const copy = copyOf(c, "c");
        project.clips.splice(i + 1, 0, copy);
        selected = { kind: "clip", id: copy.id };
      });
    } else if (selTitle) {
      const t = selTitle;
      change(() => {
        const copy = copyOf(t, "t", { start: t.start + t.duration });
        project.titles.push(copy);
        selected = { kind: "title", id: copy.id };
      });
    } else if (selLayer) {
      const l = selLayer;
      change(() => {
        const copy = copyOf(l, "l", { x: Math.min(1, l.x + 0.05), y: Math.min(1, l.y + 0.05) });
        project.layers.push(copy);
        selected = { kind: "layer", id: copy.id };
      });
    }
  }

  function moveClip(dir: -1 | 1) {
    if (!selClip) return;
    const i = project.clips.indexOf(selClip);
    const j = i + dir;
    if (j < 0 || j >= project.clips.length) return;
    change(() => (project.clips = move(project.clips, i, j)));
  }

  function newProject() {
    if (project.clips.length && !confirm("Start a new video? The current one will be cleared (you can still Undo).")) return;
    change(() => {
      project = emptyProject();
      selected = null;
    });
    time = 0;
  }

  /** Number fields: commit one history step per edit. */
  function setNum<T extends object>(target: T | undefined, key: keyof T, value: number, fix?: (t: T) => void) {
    if (!target || !Number.isFinite(value)) return;
    change(() => {
      (target as Record<string, unknown>)[key as string] = value;
      fix?.(target);
    });
  }

  function fixClip(c: Clip) {
    const fixed = clampClip(c);
    c.start = fixed.start;
    c.end = fixed.end;
  }

  function setTransition(c: Clip, kind: TransitionKind | "", duration?: number) {
    change(() => {
      c.transition = kind ? { kind, duration: duration ?? c.transition?.duration ?? 1 } : null;
    });
  }

  function transitionAll(c: Clip) {
    const t = c.transition;
    change(() => {
      project.clips.forEach((x, i) => (x.transition = i > 0 && t ? { ...t } : null));
    });
    notice = { kind: "info", text: t ? "Every clip now uses this transition." : "Transitions removed from every clip." };
  }

  /** Puts a layer in a corner (a little in from the edges), the middle, or full screen. */
  function placeLayer(l: Layer, where: string) {
    change(() => {
      if (where === "full") l.scale = 1;
      // Half the layer's size, as a share of the frame, plus a small margin.
      const halfW = l.scale / 2 + 0.03;
      const aspect = (l.height || 9) / (l.width || 16);
      const halfH = (l.scale * aspect * size.width) / size.height / 2 + 0.04;
      putLayer(l, where.endsWith("l") && where !== "full" ? halfW : where.endsWith("r") ? 1 - halfW : 0.5, where.startsWith("t") ? halfH : where.startsWith("b") ? 1 - halfH : 0.5);
    });
  }

  // ------------------------------------------------------------ preview

  const urlOf = (path: string) => convertFileSrc(path);
  const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

  /** Loads, seeks, plays or pauses the two clip players to match the timeline. */
  function syncSlots(t: number) {
    const v = view;
    const used = new Set<number>();
    for (let k = 0; k < 2; k++) {
      const el = slotVideos[k];
      const sv = v[k];
      if (!el) continue;
      if (!sv || sv.seg.clip.kind !== "video") {
        if (!el.paused) el.pause();
        continue;
      }
      used.add(k);
      const c = sv.seg.clip;
      const want = c.lut ? `${c.path}#lut` : c.path;
      if (slotPath[k] !== want) {
        slotPath[k] = want;
        // A LUT preview reads the video's pixels, which needs a CORS-enabled load.
        el.crossOrigin = c.lut ? "anonymous" : null;
        el.src = urlOf(c.path);
      }
      const target = sourceTime(sv.seg, t);
      if (Math.abs(el.currentTime - target) > (playing ? 0.3 : 0.04)) el.currentTime = target;
      el.playbackRate = c.speed || 1;
      el.muted = !!recording || c.muted || !c.hasAudio;
      el.volume = clamp01(c.volume * fadeLevel(sv.seg, t) * sv.audio);
      if (playing && el.paused) void el.play().catch(() => {});
      else if (!playing && !el.paused) el.pause();
    }
    // Get the next clip ready in the free player, so cuts and transitions are smooth.
    const cur = segmentAt(segs, t);
    const next = cur ? segs[cur.index + 1] : undefined;
    if (next && next.clip.kind === "video" && next.from - t < 2) {
      const k = next.index % 2;
      const el = slotVideos[k];
      if (el && !used.has(k)) {
        const want = next.clip.lut ? `${next.clip.path}#lut` : next.clip.path;
        if (slotPath[k] !== want) {
          slotPath[k] = want;
          el.crossOrigin = next.clip.lut ? "anonymous" : null;
          el.src = urlOf(next.clip.path);
        }
        if (Math.abs(el.currentTime - next.clip.start) > 0.05) el.currentTime = next.clip.start;
      }
    }
  }

  function syncMusic(t: number) {
    for (const m of project.music) {
      let a = audios.get(m.id);
      if (!a) {
        a = new Audio(urlOf(m.path));
        a.preload = "auto";
        audios.set(m.id, a);
      }
      const local = t - m.start;
      if (local >= 0 && local < m.length && playing && !recording) {
        const target = m.offset + local;
        if (Math.abs(a.currentTime - target) > 0.35) a.currentTime = target;
        a.volume = clamp01(musicLevel(m, t, duckSpans(project.music, m)));
        if (a.paused) void a.play().catch(() => {});
      } else if (!a.paused) a.pause();
    }
    for (const [id, a] of audios) {
      if (!project.music.some((m) => m.id === id)) {
        a.pause();
        audios.delete(id);
      }
    }
  }

  function syncLayers(t: number) {
    for (const l of project.layers) {
      const el = layerEls.get(l.id);
      if (!(el instanceof HTMLVideoElement)) continue;
      const shown = layerLevel(l, t, total) > 0;
      if (!shown) {
        if (!el.paused) el.pause();
        continue;
      }
      const target = l.offset + (t - l.start);
      if (Math.abs(el.currentTime - target) > (playing ? 0.3 : 0.04)) el.currentTime = target;
      el.muted = !!recording || l.muted || !l.hasAudio;
      el.volume = clamp01(l.volume * layerLevel({ ...l, opacity: 1 }, t, total));
      if (playing && el.paused) void el.play().catch(() => {});
      else if (!playing && !el.paused) el.pause();
      if (l.key && playing) drawKeyed(l);
    }
  }

  /** Green screen in the preview: the same cut-out as FFmpeg's colorkey. */
  function drawKeyed(l: Layer) {
    const src = layerEls.get(l.id);
    const cv = keyCanvases.get(l.id);
    if (!src || !cv || !l.key) return;
    const nw = src instanceof HTMLVideoElement ? src.videoWidth : src.naturalWidth;
    const nh = src instanceof HTMLVideoElement ? src.videoHeight : src.naturalHeight;
    if (!nw || !nh) return;
    const w = Math.min(nw, 640);
    const h = Math.max(1, Math.round((nh * w) / nw));
    if (cv.width !== w) cv.width = w;
    if (cv.height !== h) cv.height = h;
    const ctx = cv.getContext("2d", { willReadFrequently: true });
    if (!ctx) return;
    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(src, 0, 0, w, h);
    try {
      const img = ctx.getImageData(0, 0, w, h);
      chromaKey(img.data, l.key, keySimilarity(l.keyStrength));
      ctx.putImageData(img, 0, 0);
    } catch {
      // The picture can't be read here; it shows without the cut-out.
    }
  }

  function drawOverlay() {
    const canvas = canvasEl;
    const stage = stageEl;
    if (!canvas || !stage) return;
    const dpr = window.devicePixelRatio || 1;
    const w = Math.round(stage.clientWidth * dpr);
    const h = Math.round(stage.clientHeight * dpr);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, w, h);
    for (const t of project.titles) drawTitleAt(ctx, t, w, h, time);
    const cap = captionAt(project.captions, time);
    if (cap) drawCaption(ctx, cap.text, project.captionStyle, w, h);
  }

  /** LUT preview: each clip player with a LUT is drawn through it on a small canvas. */
  function drawLuts() {
    for (let k = 0; k < 2; k++) {
      const sv = view[k];
      const cv = lutCanvases[k];
      const lut = sv?.seg.clip.lut ? luts.get(sv.seg.clip.lut.path) : undefined;
      if (!sv || !cv || !lut) continue;
      const src = sv.seg.clip.kind === "video" ? slotVideos[k] : slotImgs[k];
      if (!src) continue;
      const nw = src instanceof HTMLVideoElement ? src.videoWidth : src.naturalWidth;
      const nh = src instanceof HTMLVideoElement ? src.videoHeight : src.naturalHeight;
      if (!nw || !nh) continue;
      const w = Math.min(nw, 480);
      const h = Math.max(1, Math.round((nh * w) / nw));
      if (cv.width !== w) cv.width = w;
      if (cv.height !== h) cv.height = h;
      const ctx = cv.getContext("2d", { willReadFrequently: true });
      if (!ctx) continue;
      ctx.drawImage(src, 0, 0, w, h);
      try {
        const img = ctx.getImageData(0, 0, w, h);
        applyLut(img.data, lut);
        ctx.putImageData(img, 0, 0);
      } catch {
        // The picture can't be read here; the LUT shows only in the saved video.
      }
    }
  }

  async function loadLut(path: string): Promise<boolean> {
    if (luts.has(path)) return true;
    try {
      luts.set(path, parseCube(await invoke<string>("editor_read_lut", { path })));
      lutVersion++;
      return true;
    } catch (e) {
      notice = { kind: "error", text: `The colour LUT could not be used: ${errorText(e)}` };
      return false;
    }
  }

  async function pickLut(c: Clip) {
    const picked = await openDialog({ multiple: false, directory: false, filters: [{ name: "Colour LUT (.cube)", extensions: ["cube"] }] }).catch(() => null);
    const path = pickList(picked)[0];
    if (!path || !(await loadLut(path))) return;
    change(() => (c.lut = { path, name: path.split(/[\\/]/).pop() ?? path }));
    void tick().then(drawLuts);
  }

  function filterOf(c: Clip): string {
    const base = cssFilter(c);
    const look = c.look ? `url(#ve-look-${c.look})` : "";
    return [base === "none" ? "" : base, look].filter(Boolean).join(" ") || "none";
  }

  // ------------------------------------------------------------ keyframes

  function applyMotion(c: Clip, id: string) {
    const preset = MOTIONS.find((m) => m.id === id);
    change(() => (c.motion = preset ? preset.keys.map((k) => ({ ...k })) : []));
    selKey = null;
  }

  function addMotionKey(c: Clip) {
    const seg = segs.find((x) => x.clip.id === c.id);
    if (!seg) return;
    const len = seg.to - seg.from;
    if (time < seg.from || time > seg.to) seek(seg.from);
    const local = Math.min(len, Math.max(0, time - seg.from));
    const v = viewAt(c.motion, local, len);
    change(() => {
      const put = setKey(c.motion, { f: local / len, zoom: v.zoom, x: v.x, y: v.y });
      c.motion = put.keys;
      selKey = put.index;
    });
  }

  function goToClipKey(c: Clip, i: number) {
    const seg = segs.find((x) => x.clip.id === c.id);
    const k = c.motion?.[i];
    if (!seg || !k) return;
    selKey = i;
    seek(seg.from + k.f * (seg.to - seg.from));
  }

  function setPath(l: Layer, on: boolean) {
    change(() => {
      l.motion = on ? [{ f: 0, x: l.x, y: l.y }, { f: 1, x: l.x, y: l.y }] : [];
    });
    selKey = null;
  }

  /** Moves an overlay to (x, y): with a path, at a keyframe at the playhead. */
  function putLayer(l: Layer, x: number, y: number) {
    if ((l.motion?.length ?? 0) >= 2) {
      const f = Math.min(1, Math.max(0, (time - l.start) / layerSpan(l, total)));
      const put = setKey(l.motion, { f, x, y });
      l.motion = put.keys;
      selKey = put.index;
    } else {
      l.x = x;
      l.y = y;
    }
  }

  /** Redraws the preview for the current time after an edit or a seek. */
  function refresh() {
    if (time > total) time = total;
    syncSlots(time);
    syncLayers(time);
    drawLuts();
    for (const l of project.layers) if (l.key) drawKeyed(l);
    drawOverlay();
    syncMusic(time);
  }

  function seek(t: number) {
    time = Math.max(0, Math.min(t, total));
    refresh();
  }

  function frame(now: number) {
    if (!playing) return;
    const dt = Math.min(0.25, (now - last) / 1000);
    last = now;
    const cur = segmentAt(segs, time);
    if (!cur) {
      pause();
      return;
    }
    // Follow the playing video's own clock; photos (and stalls longer than 3 s) use the wall clock.
    const el = cur.clip.kind === "video" ? slotVideos[cur.index % 2] : undefined;
    if (el && slotPath[cur.index % 2]?.split("#")[0] === cur.clip.path && !el.error) {
      const ready = el.readyState >= 3 && !el.seeking;
      if (!ready) {
        waitingSince ||= now;
        if (now - waitingSince > 3000) time += dt;
      } else {
        waitingSince = 0;
        const at = cur.from + (el.currentTime - cur.clip.start) / (cur.clip.speed || 1);
        time = el.ended || el.currentTime >= cur.clip.end - 0.02 ? time + dt : at > time && at - time < 0.5 ? at : time + dt;
      }
    } else {
      waitingSince = 0;
      time += dt;
    }
    if (time >= total) {
      time = total;
      pause();
      return;
    }
    syncSlots(time);
    syncLayers(time);
    drawLuts();
    drawOverlay();
    syncMusic(time);
    raf = requestAnimationFrame(frame);
  }

  function play() {
    if (!project.clips.length) return;
    if (time >= total - 0.05) time = 0;
    playing = true;
    last = performance.now();
    waitingSince = 0;
    refresh();
    raf = requestAnimationFrame(frame);
  }

  function pause() {
    playing = false;
    cancelAnimationFrame(raf);
    for (const el of slotVideos) el?.pause();
    for (const el of layerEls.values()) if (el instanceof HTMLVideoElement) el.pause();
    for (const a of audios.values()) a.pause();
    if (recording) void stopVoice();
  }

  // ------------------------------------------------------------ voice-over

  async function recordVoice() {
    if (recording) {
      await stopVoice();
      return;
    }
    if (!project.clips.length || savingVoice) return;
    notice = null;
    let rec: Recorder;
    try {
      rec = await startRecording();
    } catch {
      notice = { kind: "error", text: "GuroHub couldn't use the microphone. Check that one is plugged in, and allow GuroHub to use it in Windows Settings > Privacy > Microphone." };
      return;
    }
    if (time >= total - 0.5) time = 0;
    recording = { startAt: time, rec };
    play();
  }

  async function stopVoice() {
    const r = recording;
    if (!r) return;
    recording = null;
    if (playing) pause();
    const length = time - r.startAt;
    const blob = await r.rec.stop();
    if (length < 0.5) {
      notice = { kind: "info", text: "The recording was too short. Press Record, speak while the video plays, then press Stop." };
      return;
    }
    savingVoice = true;
    try {
      const audioB64 = bytesToBase64(new Uint8Array(await blob.arrayBuffer()));
      const info = await invoke<MediaInfo>("editor_save_recording", { audioB64 });
      const seconds = info.duration_ms / 1000 || length;
      change(() => {
        const m: Music = {
          id: newId("v"),
          path: info.path,
          name: `Voice-over ${voices + 1}`,
          source: seconds,
          start: r.startAt,
          offset: 0,
          length: Math.max(0.5, Math.min(seconds, total - r.startAt)),
          volume: 1,
          fadeIn: 0,
          fadeOut: 0,
          voice: true,
        };
        project.music.push(m);
        selected = { kind: "music", id: m.id };
      });
      const ducked = project.music.some((m) => !m.voice && m.duck);
      notice = { kind: "success", text: `Voice-over added.${ducked ? " Music is turned down while you speak." : ""}` };
    } catch (e) {
      notice = { kind: "error", text: `The voice-over could not be saved: ${errorText(e)}` };
    } finally {
      savingVoice = false;
    }
  }

  // ------------------------------------------------------------ captions

  async function makeCaptions() {
    if (captionJob || render) return;
    type Part = { path: string; from: number; a: number; b: number; speed: number; until: number; duration: number };
    const parts: Part[] = [];
    for (const s of segs) {
      const c = s.clip;
      if (c.kind === "video" && c.hasAudio && !c.muted && c.volume > 0 && !missing.includes(c.path)) {
        parts.push({ path: c.path, from: s.from, a: c.start, b: c.end, speed: c.speed || 1, until: s.to, duration: c.source });
      }
    }
    for (const m of project.music) {
      if (m.voice && m.start < total && !missing.includes(m.path)) {
        parts.push({ path: m.path, from: m.start, a: m.offset, b: m.offset + m.length, speed: 1, until: Math.min(total, m.start + m.length), duration: m.source });
      }
    }
    if (!parts.length) {
      notice = { kind: "info", text: "There is no talking to caption yet: add a video with sound, or record a voice-over." };
      return;
    }
    if (project.captions.length && !confirm("Make new captions? The captions you have now will be replaced (you can still Undo).")) return;
    notice = null;
    pause();
    captionCancelled = false;
    const unlisten: (() => void)[] = [];
    try {
      let status = await invoke<AsrStatus>("studio_asr_status");
      if (!status.ready) {
        const model = status.models.find((m) => m.id === status.default_model);
        const mb = model ? Math.round(model.bytes / 1_000_000) : 0;
        if (!confirm(`Captions use GuroHub's offline speech recognizer. It needs a one-time download${mb ? ` of about ${mb} MB` : ""}. Download it now?`)) return;
        captionJob = { job: "", stage: "download", percent: 0, label: "Downloading the speech recognizer (one time only)…" };
        unlisten.push(
          await listen<{ done: number; total: number | null }>("studio-asr-progress", (e) => {
            if (captionJob?.stage === "download" && e.payload.total) captionJob.percent = Math.min(99, Math.round((e.payload.done / e.payload.total) * 100));
          }),
        );
        status = await invoke<AsrStatus>("studio_asr_install", { model: null });
      }
      const paths = [...new Set(parts.map((p) => p.path))];
      const heard = new Map<string, HeardSegment[]>();
      for (const [i, path] of paths.entries()) {
        if (captionCancelled) return;
        const job = newId("cap");
        const name = path.split(/[\\/]/).pop() ?? path;
        captionJob = { job, stage: "listen", percent: Math.round((i / paths.length) * 100), label: `Listening to ${name} (${i + 1} of ${paths.length})…` };
        const stop = await listen<{ job_id: string; percent: number }>("studio-transcribe-progress", (e) => {
          if (captionJob && e.payload.job_id === job) captionJob.percent = Math.round(((i + e.payload.percent / 100) / paths.length) * 100);
        });
        try {
          const duration = Math.round((parts.find((p) => p.path === path)?.duration ?? 0) * 1000);
          const out = await invoke<{ segments: HeardSegment[] }>("studio_transcribe", {
            jobId: job,
            path,
            lang: captionLang === "auto" ? null : captionLang,
            model: null,
            durationMs: duration,
          });
          heard.set(path, out.segments);
        } finally {
          stop();
        }
      }
      if (captionCancelled) return;
      const all: Caption[] = parts.flatMap((p) => placeCaptions(heard.get(p.path) ?? [], p.from, p.a, p.b, p.speed, p.until));
      const tidy = tidyCaptions(all);
      if (!tidy.length) {
        notice = { kind: "info", text: "No speech was heard. Check that the clips have talking, or pick the language and try again." };
        return;
      }
      change(() => (project.captions = tidy));
      selected = { kind: "caption", id: tidy[0].id };
      notice = { kind: "success", text: `Made ${tidy.length} captions. Click one on the Captions track to fix a word. Speech recognition makes mistakes, so check them before you share.` };
    } catch (e) {
      const msg = errorText(e);
      if (!captionCancelled && !/cancel/i.test(msg)) notice = { kind: "error", text: `Captions could not be made: ${msg}` };
    } finally {
      unlisten.forEach((u) => u());
      captionJob = null;
    }
  }

  function cancelCaptions() {
    captionCancelled = true;
    if (captionJob?.job) void invoke("studio_cancel", { jobId: captionJob.job }).catch(() => {});
  }

  function addCaption() {
    change(() => {
      const start = Math.min(time, Math.max(0, total - 1));
      const c: Caption = { id: newId("cap"), text: "New caption", start, end: Math.min(total, start + 3) };
      project.captions = tidyCaptions([...project.captions.filter((x) => x.end <= start || x.start >= c.end), c]);
      selected = { kind: "caption", id: c.id };
    });
  }

  // ------------------------------------------------------------ layers in the preview

  function reg(node: HTMLVideoElement | HTMLImageElement, id: string) {
    layerEls.set(id, node);
    return {
      destroy() {
        if (layerEls.get(id) === node) layerEls.delete(id);
      },
    };
  }

  function regCanvas(node: HTMLCanvasElement, id: string) {
    keyCanvases.set(id, node);
    // The canvas appears after green screen is turned on: draw the cut-out now.
    requestAnimationFrame(() => {
      const l = project.layers.find((x) => x.id === id);
      if (l) drawKeyed(l);
    });
    return {
      destroy() {
        if (keyCanvases.get(id) === node) keyCanvases.delete(id);
      },
    };
  }

  let layerDrag: { id: string; x: number; y: number; ox: number; oy: number; moved: boolean } | null = null;

  function layerDown(e: PointerEvent, l: Layer) {
    if (e.button !== 0 || render) return;
    e.stopPropagation();
    if (playing) pause();
    selected = { kind: "layer", id: l.id };
    const at = layerPos(l, time, total);
    layerDrag = { id: l.id, x: e.clientX, y: e.clientY, ox: at.x, oy: at.y, moved: false };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  }

  function layerMove(e: PointerEvent) {
    const d = layerDrag;
    const rect = stageEl?.getBoundingClientRect();
    if (!d || !rect) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (!d.moved && Math.hypot(dx, dy) < 3) return;
    if (!d.moved) {
      snapshot();
      d.moved = true;
    }
    const l = project.layers.find((x) => x.id === d.id);
    if (!l) return;
    putLayer(l, clamp01(d.ox + dx / rect.width), clamp01(d.oy + dy / rect.height));
  }

  function layerUp() {
    layerDrag = null;
  }

  // ------------------------------------------------------------ timeline dragging

  type Drag = {
    kind: Kind;
    id: string;
    mode: "move" | "left" | "right";
    x: number;
    orig: Clip | Title | Music | Layer | Caption;
    moved: boolean;
  };
  let drag = $state<Drag | null>(null);
  let dragDx = $state(0);
  let dropIndex = $state<number | null>(null);
  let dropAt = $state(0);

  function startDrag(e: PointerEvent, kind: Kind, id: string, mode: Drag["mode"]) {
    if (e.button !== 0 || render) return;
    e.stopPropagation();
    const item = listOf(kind).find((x) => x.id === id) as Drag["orig"] | undefined;
    if (!item) return;
    if (playing) pause();
    selected = { kind, id };
    drag = { kind, id, mode, x: e.clientX, orig: JSON.parse(JSON.stringify(item)), moved: false };
    dragDx = 0;
    dropIndex = null;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  }

  function onDrag(e: PointerEvent) {
    const d = drag;
    if (!d) return;
    const px = e.clientX - d.x;
    if (!d.moved && Math.abs(px) < 3) return;
    if (!d.moved) {
      snapshot();
      d.moved = true;
    }
    const dx = px / pps;
    dragDx = px;
    if (d.kind === "clip") {
      const c = project.clips.find((x) => x.id === d.id);
      const o = d.orig as Clip;
      if (!c) return;
      if (d.mode === "move") {
        const seg = segs.find((s) => s.clip.id === d.id);
        if (!seg) return;
        // Where the clip would land among the others, laid out without it.
        const centre = seg.from + clipLength(c) / 2 + dx;
        const others = project.clips.filter((x) => x.id !== d.id);
        let at = 0;
        let idx = others.length;
        for (let k = 0; k < others.length; k++) {
          const len = clipLength(others[k]);
          if (centre < at + len / 2) {
            idx = k;
            break;
          }
          at += len;
        }
        dropIndex = idx;
        dropAt = at;
        return;
      }
      if (c.kind === "image") {
        c.end = Math.max(0.2, Math.min(600, o.end + (d.mode === "right" ? dx : -dx)));
      } else if (d.mode === "left") {
        c.start = Math.max(0, Math.min(o.start + dx * c.speed, c.end - 0.2));
      } else {
        c.end = Math.min(c.source, Math.max(o.end + dx * c.speed, c.start + 0.2));
      }
    } else if (d.kind === "title") {
      const t = project.titles.find((x) => x.id === d.id);
      const o = d.orig as Title;
      if (!t) return;
      if (d.mode === "move") t.start = Math.max(0, o.start + dx);
      else if (d.mode === "right") t.duration = Math.max(0.5, o.duration + dx);
      else {
        const start = Math.max(0, Math.min(o.start + dx, o.start + o.duration - 0.5));
        t.duration = o.duration - (start - o.start);
        t.start = start;
      }
    } else if (d.kind === "caption") {
      const c = project.captions.find((x) => x.id === d.id);
      const o = d.orig as Caption;
      if (!c) return;
      if (d.mode === "move") {
        const shift = Math.max(-o.start, dx);
        c.start = o.start + shift;
        c.end = o.end + shift;
      } else if (d.mode === "right") c.end = Math.max(o.start + 0.3, o.end + dx);
      else c.start = Math.max(0, Math.min(o.start + dx, o.end - 0.3));
    } else {
      // Music, voice-overs and overlays: move, stretch, or trim the start of the file.
      const isLayer = d.kind === "layer";
      const item = (isLayer ? project.layers : project.music).find((x) => x.id === d.id) as Music | Layer | undefined;
      const o = d.orig as Music | Layer;
      if (!item) return;
      const image = isLayer && (item as Layer).kind === "image";
      const max = image ? 600 : item.source - item.offset;
      if (d.mode === "move") item.start = Math.max(0, o.start + dx);
      else if (d.mode === "right") item.length = Math.max(0.5, Math.min(o.length + dx, max));
      else if (image) {
        const start = Math.max(0, Math.min(o.start + dx, o.start + o.length - 0.5));
        item.length = o.length - (start - o.start);
        item.start = start;
      } else {
        const shift = Math.max(-o.offset, -o.start, Math.min(dx, o.length - 0.5));
        item.offset = o.offset + shift;
        item.start = o.start + shift;
        item.length = o.length - shift;
      }
    }
    drawOverlay();
  }

  function endDrag() {
    const d = drag;
    drag = null;
    dragDx = 0;
    if (!d) return;
    if (d.kind === "clip" && d.mode === "move" && d.moved && dropIndex !== null) {
      const from = project.clips.findIndex((c) => c.id === d.id);
      if (from >= 0 && dropIndex !== from) project.clips = move(project.clips, from, dropIndex);
    }
    if (d.kind === "caption" && d.moved) project.captions = tidyCaptions(project.captions);
    dropIndex = null;
    if (d.moved) refresh();
  }

  let scrubbing = false;
  function rulerDown(e: PointerEvent) {
    if (e.button !== 0) return;
    scrubbing = true;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    rulerMove(e);
  }
  function rulerMove(e: PointerEvent) {
    if (!scrubbing || !timelineEl) return;
    const rect = timelineEl.getBoundingClientRect();
    const x = e.clientX - rect.left + timelineEl.scrollLeft - 8;
    seek(x / pps);
  }
  function rulerUp() {
    scrubbing = false;
  }

  function fitZoom() {
    const w = timelineEl?.clientWidth ?? 900;
    pps = Math.max(4, Math.min(200, (w - 40) / Math.max(10, total)));
  }

  // ------------------------------------------------------------ saving the video

  async function exportVideo() {
    if (!project.clips.length || render) return;
    if (missing.length) {
      notice = { kind: "error", text: "Some files are missing (shown in red). Remove them or put them back, then try again." };
      return;
    }
    const safe = (project.name || "My video").replace(/[\\/:*?"<>|]+/g, " ").trim() || "My video";
    const path = await saveDialog({ defaultPath: `${safe}.mp4`, filters: [{ name: "MP4 video", extensions: ["mp4"] }] }).catch(() => null);
    if (typeof path !== "string") return;
    pause();
    notice = null;
    const job = newId("r");
    render = { job, percent: 0, stage: "preparing" };
    try {
      await document.fonts?.ready;
      const request = buildRequest(project, path, quality, canvasDrawer);
      const out = await invoke<Outcome>("editor_render", { jobId: job, request });
      notice = { kind: "success", text: `Saved ${out.output.split(/[\\/]/).pop()} (${(out.size_bytes / 1_000_000).toFixed(1)} MB, ${timecode(out.duration_ms / 1000, false)}).`, path: out.output };
    } catch (e) {
      const msg = errorText(e);
      if (!/cancelled/i.test(msg)) notice = { kind: "error", text: msg };
    } finally {
      render = null;
    }
  }

  function cancelRender() {
    if (render) void invoke("editor_cancel", { jobId: render.job }).catch(() => {});
  }

  // ------------------------------------------------------------ keys, drop, start-up

  function onKey(e: KeyboardEvent) {
    const el = e.target as HTMLElement | null;
    if (el && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName))) return;
    if (render || captionJob) return;
    const mod = e.ctrlKey || e.metaKey;
    if (e.key === " ") {
      e.preventDefault();
      if (playing) pause();
      else play();
    } else if (mod && e.key.toLowerCase() === "z") {
      e.preventDefault();
      if (e.shiftKey) redo();
      else undo();
    } else if (mod && e.key.toLowerCase() === "y") {
      e.preventDefault();
      redo();
    } else if (!mod && e.key.toLowerCase() === "s") {
      e.preventDefault();
      split();
    } else if (e.key === "Delete" || e.key === "Backspace") {
      if (selected) {
        e.preventDefault();
        removeSelected();
      }
    } else if (e.key === "Escape") selected = null;
    else if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      e.preventDefault();
      const step = e.shiftKey ? 1 : 1 / 30;
      seek(time + (e.key === "ArrowLeft" ? -step : step));
    } else if (e.key === "Home") seek(0);
    else if (e.key === "End") seek(total);
  }

  const cleanups: (() => void)[] = [];
  onMount(() => {
    window.addEventListener("keydown", onKey);
    cleanups.push(() => window.removeEventListener("keydown", onKey));
    void listen<{ job_id: string; percent: number; stage: string }>("editor-render-progress", (e) => {
      if (render && e.payload.job_id === render.job) render = { ...render, percent: e.payload.percent, stage: e.payload.stage };
    })
      .then((un) => cleanups.push(un))
      .catch(() => {});
    try {
      void getCurrentWebview()
        .onDragDropEvent((event) => {
          const p = event.payload as { type: string; paths?: string[] };
          if (p.type === "enter" || p.type === "over") dragging = !render;
          else if (p.type === "leave") dragging = false;
          else if (p.type === "drop") {
            dragging = false;
            if (!render) void addFiles(p.paths ?? []);
          }
        })
        .then((un) => cleanups.push(un))
        .catch(() => {});
    } catch {
      dragging = false;
    }
    // Files from an earlier visit must be allowed again for the preview, and some
    // may have been moved since.
    const paths = [...new Set([...project.clips.map((c) => c.path), ...project.music.map((m) => m.path), ...project.layers.map((l) => l.path)])];
    void Promise.all(
      paths.map((path) =>
        invoke("editor_probe", { path })
          .then(() => null)
          .catch(() => path),
      ),
    ).then((gone) => {
      missing = gone.filter((g): g is string => !!g);
      refresh();
      const thumbs = new Set([
        ...project.clips.filter((c) => c.kind === "video" && !c.thumb).map((c) => c.path),
        ...project.layers.filter((l) => l.kind === "video" && !l.thumb).map((l) => l.path),
      ]);
      thumbs.forEach((p) => !missing.includes(p) && void makeThumb(p));
    });
    const lutPaths = [...new Set(project.clips.map((c) => c.lut?.path).filter((p): p is string => !!p))];
    void Promise.all(lutPaths.map((p) => loadLut(p))).then(() => refresh());
    void tick().then(() => {
      if (project.clips.length) fitZoom();
      drawOverlay();
    });
    const ro = new ResizeObserver(() => drawOverlay());
    if (stageEl) ro.observe(stageEl);
    cleanups.push(() => ro.disconnect());
  });

  onDestroy(() => {
    recording?.rec.cancel();
    recording = null;
    pause();
    cleanups.forEach((fn) => fn());
    for (const a of audios.values()) {
      a.pause();
      a.removeAttribute("src");
    }
    audios.clear();
    if (render) void invoke("editor_cancel", { jobId: render.job }).catch(() => {});
    if (captionJob) cancelCaptions();
  });

  const pct = (v: number) => Math.round(v * 100);
  const SIZES: { id: TitlePosition; label: string }[] = [
    { id: "top", label: "Top" },
    { id: "center", label: "Middle" },
    { id: "bottom", label: "Bottom" },
  ];
  const STYLES: { id: TitleStyle; label: string }[] = [
    { id: "shadow", label: "Shadow" },
    { id: "box", label: "Dark box" },
    { id: "outline", label: "Outline" },
  ];
  const SWATCHES = ["#ffffff", "#000000", "#facc15", "#f97316", "#ef4444", "#22c55e", "#3b82f6", "#a855f7"];
  const KEYS = [
    { color: "#00ff00", label: "Green" },
    { color: "#0000ff", label: "Blue" },
  ];
  const PLACES = [
    { id: "tl", label: "↖" },
    { id: "tr", label: "↗" },
    { id: "c", label: "Centre" },
    { id: "bl", label: "↙" },
    { id: "br", label: "↘" },
    { id: "full", label: "Full screen" },
  ];
</script>

<ToolPage title="Video Editor" subtitle="Put videos and photos in order, add transitions, overlays, titles, music, voice-over and captions, then save one MP4. Everything stays on this computer." wide>
  {#snippet actions()}
    <button type="button" class="btn btn-ghost btn-sm" onclick={newProject} disabled={!!render || !!recording}>New video</button>
  {/snippet}

  <div class="ve" class:dragging>
    <div class="top">
      <section class="surface-card preview-card">
        <div class="stage-wrap">
          <div class="stage" bind:this={stageEl} style:aspect-ratio="{size.width} / {size.height}">
            {#each [0, 1] as k (k)}
              {@const sv = view[k]}
              <div
                class="slot"
                style:opacity={sv ? sv.opacity : 0}
                style:transform={sv?.transform || null}
                style:clip-path={sv?.clip || null}
                style:z-index={sv?.z ?? 0}
                style:filter={sv ? filterOf(sv.seg.clip) : null}
              >
                <div class="kb" style:transform={sv?.kb || null}>
                  <!-- svelte-ignore a11y_media_has_caption -->
                  <video bind:this={slotVideos[k]} class:hidden={!sv || sv.seg.clip.kind !== "video"} playsinline preload="auto"
                    onseeked={drawLuts} onloadeddata={drawLuts}></video>
                  {#if sv?.seg.clip.kind === "image"}
                    {#key `${sv.seg.clip.path}${sv.seg.clip.lut ? "#lut" : ""}`}
                      <img bind:this={slotImgs[k]} src={urlOf(sv.seg.clip.path)} alt="" crossorigin={sv.seg.clip.lut ? "anonymous" : undefined} onload={drawLuts} />
                    {/key}
                  {/if}
                  {#if sv?.seg.clip.lut && lutVersion >= 0 && luts.has(sv.seg.clip.lut.path)}
                    <canvas class="lutc" bind:this={lutCanvases[k]}></canvas>
                  {/if}
                </div>
              </div>
            {/each}
            <svg class="defs" aria-hidden="true" width="0" height="0">
              <defs>
                {#each LOOKS as look (look.id)}
                  <filter id="ve-look-{look.id}" color-interpolation-filters="sRGB"><feColorMatrix type="matrix" values={svgMatrix(look.matrix)} /></filter>
                {/each}
              </defs>
            </svg>
            {#if dip}<div class="dip" style:background={dip.color} style:opacity={dip.opacity}></div>{/if}
            {#each project.layers as l (l.id)}
              {@const lv = layerLevel(l, time, total)}
              {@const lp = layerPos(l, time, total)}
              <div
                class="layer"
                class:sel={selected?.id === l.id}
                class:off={lv <= 0}
                style:left="{lp.x * 100}%"
                style:top="{lp.y * 100}%"
                style:mix-blend-mode={BLENDS.find((b) => b.id === l.blend)?.css ?? null}
                style:width="{l.scale * 100}%"
                style:opacity={lv}
                role="button"
                tabindex="-1"
                aria-label="Overlay {l.name}"
                onpointerdown={(e) => layerDown(e, l)}
                onpointermove={layerMove}
                onpointerup={layerUp}
                onpointercancel={layerUp}
              >
                {#if l.kind === "image"}
                  <img use:reg={l.id} src={urlOf(l.path)} alt="" crossorigin="anonymous" class:src-hidden={!!l.key} draggable="false" onload={() => l.key && drawKeyed(l)} />
                {:else}
                  <!-- svelte-ignore a11y_media_has_caption -->
                  <video use:reg={l.id} src={urlOf(l.path)} crossorigin="anonymous" class:src-hidden={!!l.key} playsinline preload="auto" muted
                    onseeked={() => l.key && drawKeyed(l)} onloadeddata={() => l.key && drawKeyed(l)}></video>
                {/if}
                {#if l.key}<canvas use:regCanvas={l.id}></canvas>{/if}
              </div>
            {/each}
            <canvas class="text-layer" bind:this={canvasEl}></canvas>
            {#if recording}
              <div class="rec-badge"><span class="dot"></span> Recording {timecode(time - recording.startAt, false)}</div>
            {/if}
            {#if !project.clips.length}
              <div class="empty">
                <p><strong>Add videos and photos to start.</strong></p>
                <p>Click <em>Add videos &amp; photos</em>, or drag files here.</p>
              </div>
            {/if}
          </div>
        </div>
        <div class="transport">
          <button type="button" class="btn btn-primary btn-sm play" onclick={() => (playing ? pause() : play())} disabled={!project.clips.length} aria-label={playing ? "Pause" : "Play"}>
            {playing ? "❚❚ Pause" : "▶ Play"}
          </button>
          <span class="tc">{timecode(time)} / {timecode(total)}</span>
          <span class="spacer"></span>
          {#if project.layers.length}<span class="hint">Drag an overlay in the picture to move it.</span>{/if}
          <span class="hint">{size.width} × {size.height}</span>
        </div>
      </section>

      <aside class="surface-card inspector">
        {#if selClip}
          {@const c = selClip}
          {@const idx = project.clips.indexOf(c)}
          <h2>{c.kind === "image" ? "Photo" : "Video clip"}</h2>
          <p class="name" title={c.path}>{c.name}{#if missing.includes(c.path)} <span class="bad">(missing)</span>{/if}</p>
          {#if c.kind === "video"}
            <div class="grid2">
              <label class="field"><span class="field-label">Start at (s)</span>
                <input class="input" type="number" step="0.1" min="0" value={c.start.toFixed(1)} onchange={(e) => setNum(c, "start", Number(e.currentTarget.value), fixClip)} /></label>
              <label class="field"><span class="field-label">End at (s)</span>
                <input class="input" type="number" step="0.1" min="0" value={c.end.toFixed(1)} onchange={(e) => setNum(c, "end", Number(e.currentTarget.value), fixClip)} /></label>
            </div>
            <p class="hint">Uses {timecode(c.end - c.start)} of {timecode(c.source)}. Drag the clip's edges on the timeline to trim.</p>
            <label class="field"><span class="field-label">Speed</span>
              <select class="input" value={c.speed} onchange={(e) => setNum(c, "speed", Number(e.currentTarget.value))}>
                {#each SPEEDS as s (s)}<option value={s}>{s}×{s === 1 ? " (normal)" : s < 1 ? " slow motion" : " faster"}</option>{/each}
              </select></label>
            {#if c.hasAudio}
              <label class="field"><span class="field-label">Clip sound {c.muted ? "(muted)" : `${pct(c.volume)}%`}</span>
                <div class="row">
                  <input type="range" min="0" max="2" step="0.05" value={c.volume} disabled={c.muted} onchange={(e) => setNum(c, "volume", Number(e.currentTarget.value))} />
                  <label class="hint row"><input type="checkbox" checked={c.muted} onchange={(e) => change(() => (c.muted = e.currentTarget.checked))} /> Mute</label>
                </div></label>
            {:else}
              <p class="hint">This clip has no sound.</p>
            {/if}
          {:else}
            <label class="field"><span class="field-label">Show for (seconds)</span>
              <input class="input" type="number" step="0.5" min="0.2" max="600" value={(c.end - c.start).toFixed(1)} onchange={(e) => setNum(c, "end", Number(e.currentTarget.value), fixClip)} /></label>
          {/if}
          {#if idx > 0}
            <h3>Transition in</h3>
            <div class="grid2">
              <label class="field"><span class="field-label">From the clip before</span>
                <select class="input" value={c.transition?.kind ?? ""} onchange={(e) => setTransition(c, e.currentTarget.value as TransitionKind | "")}>
                  <option value="">None (cut)</option>
                  {#each TRANSITIONS as t (t.id)}<option value={t.id}>{t.label}</option>{/each}
                </select></label>
              {#if c.transition}
                {@const tr = c.transition}
                <label class="field"><span class="field-label">Length</span>
                  <select class="input" value={tr.duration} onchange={(e) => setTransition(c, tr.kind, Number(e.currentTarget.value))}>
                    {#each [0.5, 1, 1.5, 2] as d (d)}<option value={d}>{d} s</option>{/each}
                  </select></label>
              {/if}
            </div>
            {#if c.transition && selSeg && selSeg.trans < c.transition.duration - 0.01}
              <p class="hint">{selSeg.trans > 0 ? `Shortened to ${selSeg.trans.toFixed(1)} s because a clip is short.` : "These clips are too short for a transition."}</p>
            {/if}
            <button type="button" class="btn btn-ghost btn-sm" onclick={() => transitionAll(c)}>{c.transition ? "Use this transition on every clip" : "Remove transitions from every clip"}</button>
          {/if}
          <h3>Look</h3>
          <label class="field"><span class="field-label">Brightness {Math.round(c.brightness * 200)}</span>
            <input type="range" min="-0.25" max="0.25" step="0.01" value={c.brightness} onchange={(e) => setNum(c, "brightness", Number(e.currentTarget.value))} /></label>
          <label class="field"><span class="field-label">Contrast {pct(c.contrast)}%</span>
            <input type="range" min="0.5" max="1.6" step="0.05" value={c.contrast} onchange={(e) => setNum(c, "contrast", Number(e.currentTarget.value))} /></label>
          <label class="field"><span class="field-label">Colour {pct(c.saturation)}%</span>
            <input type="range" min="0" max="2" step="0.05" value={c.saturation} onchange={(e) => setNum(c, "saturation", Number(e.currentTarget.value))} /></label>
          {#if c.brightness || c.contrast !== 1 || c.saturation !== 1}
            <button type="button" class="btn btn-ghost btn-sm" onclick={() => change(() => { c.brightness = 0; c.contrast = 1; c.saturation = 1; })}>Reset look</button>
          {/if}
          <label class="field"><span class="field-label">Colour look</span>
            <select class="input" value={c.look ?? ""} onchange={(e) => change(() => (c.look = (e.currentTarget.value || null) as LookId | null))}>
              <option value="">None</option>
              {#each LOOKS as look (look.id)}<option value={look.id}>{look.label}</option>{/each}
            </select></label>
          <div class="field"><span class="field-label">Colour LUT (.cube)</span>
            {#if c.lut}
              <div class="row wrap">
                <span class="name" title={c.lut.path}>{c.lut.name}</span>
                <button type="button" class="btn btn-ghost btn-sm" onclick={() => pickLut(c)}>Change</button>
                <button type="button" class="btn btn-ghost btn-sm danger" onclick={() => change(() => (c.lut = null))}>Remove</button>
              </div>
            {:else}
              <div class="row"><button type="button" class="btn btn-secondary btn-sm" onclick={() => pickLut(c)}>Load a LUT…</button></div>
            {/if}
          </div>
          {#if c.lut && idx >= 0}
            <button type="button" class="btn btn-ghost btn-sm" onclick={() => change(() => project.clips.forEach((x) => (x.lut = c.lut ? { ...c.lut } : null)))}>Use this LUT on every clip</button>
          {/if}
          <h3>Pan &amp; zoom</h3>
          {@const seg = selSeg}
          {@const len = seg ? seg.to - seg.from : 1}
          <div class="row wrap">
            {#each MOTIONS as m (m.id)}<button type="button" class="btn btn-secondary btn-sm" onclick={() => applyMotion(c, m.id)}>{m.label}</button>{/each}
          </div>
          <div class="row wrap">
            <button type="button" class="btn btn-ghost btn-sm" onclick={() => addMotionKey(c)}>◆ Keyframe at playhead</button>
            {#if c.motion?.length}<button type="button" class="btn btn-ghost btn-sm danger" onclick={() => applyMotion(c, "")}>Remove</button>{/if}
          </div>
          {#if c.motion?.length}
            <div class="row wrap">
              {#each c.motion as k, i (i)}
                <button type="button" class="kchip" class:on={selKey === i} onclick={() => goToClipKey(c, i)}>◆ {timecode(k.f * len)}</button>
              {/each}
            </div>
            {#if selKey !== null && c.motion[selKey]}
              {@const k = c.motion[selKey]}
              <label class="field"><span class="field-label">Zoom {Math.round(k.zoom * 100)}%</span>
                <input type="range" min="1" max="3" step="0.05" value={k.zoom} onchange={(e) => setNum(k, "zoom", Number(e.currentTarget.value))} /></label>
              <label class="field"><span class="field-label">Look across (left – right)</span>
                <input type="range" min="0" max="1" step="0.01" value={k.x} onchange={(e) => setNum(k, "x", Number(e.currentTarget.value))} /></label>
              <label class="field"><span class="field-label">Look down (top – bottom)</span>
                <input type="range" min="0" max="1" step="0.01" value={k.y} onchange={(e) => setNum(k, "y", Number(e.currentTarget.value))} /></label>
              <button type="button" class="btn btn-ghost btn-sm danger" onclick={() => { const i = selKey ?? -1; change(() => (c.motion = (c.motion ?? []).filter((_, j) => j !== i))); selKey = null; }}>Delete this keyframe</button>
            {:else}
              <p class="hint">Click a keyframe to change its zoom and where it looks. The picture moves smoothly from one keyframe to the next.</p>
            {/if}
          {/if}
          <h3>Fade</h3>
          <div class="grid2">
            <label class="field"><span class="field-label">Fade in</span>
              <select class="input" value={c.fadeIn} onchange={(e) => setNum(c, "fadeIn", Number(e.currentTarget.value))}>
                {#each [0, 0.5, 1, 2] as f (f)}<option value={f}>{f ? `${f} s` : "None"}</option>{/each}
              </select></label>
            <label class="field"><span class="field-label">Fade out</span>
              <select class="input" value={c.fadeOut} onchange={(e) => setNum(c, "fadeOut", Number(e.currentTarget.value))}>
                {#each [0, 0.5, 1, 2] as f (f)}<option value={f}>{f ? `${f} s` : "None"}</option>{/each}
              </select></label>
          </div>
          <div class="row wrap">
            <button type="button" class="btn btn-secondary btn-sm" onclick={() => moveClip(-1)} disabled={idx === 0}>◀ Earlier</button>
            <button type="button" class="btn btn-secondary btn-sm" onclick={() => moveClip(1)} disabled={idx === project.clips.length - 1}>Later ▶</button>
            <button type="button" class="btn btn-ghost btn-sm" onclick={duplicateSelected}>Duplicate</button>
            <button type="button" class="btn btn-ghost btn-sm danger" onclick={removeSelected}>Delete</button>
          </div>
        {:else if selTitle}
          {@const t = selTitle}
          <h2>Title</h2>
          <label class="field"><span class="field-label">Text</span>
            <textarea class="input area" rows="3" value={t.text} onchange={(e) => change(() => (t.text = e.currentTarget.value))}></textarea></label>
          <div class="grid2">
            <label class="field"><span class="field-label">Starts at (s)</span>
              <input class="input" type="number" step="0.1" min="0" value={t.start.toFixed(1)} onchange={(e) => setNum(t, "start", Math.max(0, Number(e.currentTarget.value)))} /></label>
            <label class="field"><span class="field-label">Shows for (s)</span>
              <input class="input" type="number" step="0.5" min="0.5" value={t.duration.toFixed(1)} onchange={(e) => setNum(t, "duration", Math.max(0.5, Number(e.currentTarget.value)))} /></label>
          </div>
          <label class="field"><span class="field-label">Entrance</span>
            <select class="input" value={t.anim ?? "none"} onchange={(e) => change(() => (t.anim = e.currentTarget.value as TitleAnim))}>
              {#each ANIMS as a (a.id)}<option value={a.id}>{a.label}</option>{/each}
            </select></label>
          <div class="field"><span class="field-label">Place</span>
            <div class="segmented">
              {#each SIZES as p (p.id)}<button type="button" class="segmented-btn" class:active={t.position === p.id} onclick={() => change(() => (t.position = p.id))}>{p.label}</button>{/each}
            </div></div>
          <label class="field"><span class="field-label">Size</span>
            <input type="range" min="4" max="20" step="0.5" value={t.size} onchange={(e) => setNum(t, "size", Number(e.currentTarget.value))} /></label>
          <div class="field"><span class="field-label">Colour</span>
            <div class="row wrap">
              {#each SWATCHES as s (s)}<button type="button" class="swatch" class:on={t.color === s} style:background={s} aria-label="Colour {s}" onclick={() => change(() => (t.color = s))}></button>{/each}
              <input type="color" value={t.color} onchange={(e) => change(() => (t.color = e.currentTarget.value))} aria-label="Other colour" />
            </div></div>
          <div class="grid2">
            <label class="field"><span class="field-label">Style</span>
              <select class="input" value={t.style} onchange={(e) => change(() => (t.style = e.currentTarget.value as TitleStyle))}>
                {#each STYLES as s (s.id)}<option value={s.id}>{s.label}</option>{/each}
              </select></label>
            <label class="field"><span class="field-label">Font</span>
              <select class="input" value={t.font} onchange={(e) => change(() => (t.font = e.currentTarget.value as TitleFont))}>
                {#each Object.entries(FONTS) as [id, f] (id)}<option value={id}>{f.label}</option>{/each}
              </select></label>
          </div>
          <label class="hint row"><input type="checkbox" checked={t.fade} onchange={(e) => change(() => (t.fade = e.currentTarget.checked))} /> {(t.anim ?? "none") === "none" ? "Fade in and out" : "Fade out at the end"}</label>
          <div class="row wrap">
            <button type="button" class="btn btn-ghost btn-sm" onclick={duplicateSelected}>Duplicate</button>
            <button type="button" class="btn btn-ghost btn-sm danger" onclick={removeSelected}>Delete</button>
          </div>
        {:else if selLayer}
          {@const l = selLayer}
          <h2>Overlay</h2>
          <p class="name" title={l.path}>{l.name}{#if missing.includes(l.path)} <span class="bad">(missing)</span>{/if}</p>
          <div class="grid2">
            <label class="field"><span class="field-label">Starts at (s)</span>
              <input class="input" type="number" step="0.1" min="0" value={l.start.toFixed(1)} onchange={(e) => setNum(l, "start", Math.max(0, Number(e.currentTarget.value)))} /></label>
            <label class="field"><span class="field-label">Shows for (s)</span>
              <input class="input" type="number" step="0.5" min="0.5" value={l.length.toFixed(1)}
                onchange={(e) => setNum(l, "length", Math.max(0.5, Math.min(Number(e.currentTarget.value), l.kind === "image" ? 600 : l.source - l.offset)))} /></label>
          </div>
          <div class="field"><span class="field-label">Place</span>
            <div class="row wrap">
              {#each PLACES as p (p.id)}<button type="button" class="btn btn-secondary btn-sm" onclick={() => placeLayer(l, p.id)}>{p.label}</button>{/each}
            </div></div>
          <label class="field"><span class="field-label">Size {pct(l.scale)}% of the width</span>
            <input type="range" min="0.05" max="1" step="0.01" value={l.scale} onchange={(e) => setNum(l, "scale", Number(e.currentTarget.value))} /></label>
          <label class="field"><span class="field-label">See-through {100 - pct(l.opacity)}%</span>
            <input type="range" min="0" max="0.9" step="0.05" value={1 - l.opacity} onchange={(e) => setNum(l, "opacity", 1 - Number(e.currentTarget.value))} /></label>
          <h3>Green screen</h3>
          <label class="hint row"><input type="checkbox" checked={!!l.key} onchange={(e) => change(() => (l.key = e.currentTarget.checked ? "#00ff00" : null))} /> Remove a background colour</label>
          {#if l.key}
            <div class="row wrap">
              {#each KEYS as k (k.color)}<button type="button" class="swatch" class:on={l.key === k.color} style:background={k.color} aria-label="{k.label} screen" onclick={() => change(() => (l.key = k.color))}></button>{/each}
              <input type="color" value={l.key} onchange={(e) => change(() => (l.key = e.currentTarget.value))} aria-label="Other background colour" />
            </div>
            <label class="field"><span class="field-label">Strength {pct(l.keyStrength)}</span>
              <input type="range" min="0.05" max="0.6" step="0.01" value={l.keyStrength} onchange={(e) => setNum(l, "keyStrength", Number(e.currentTarget.value))} /></label>
            <p class="hint">Raise the strength if some background is left; lower it if the person starts to disappear.</p>
          {/if}
          {#if l.kind === "video"}
            <label class="field"><span class="field-label">Skip the first (s)</span>
              <input class="input" type="number" step="0.5" min="0" value={l.offset.toFixed(1)}
                onchange={(e) => setNum(l, "offset", Math.max(0, Math.min(Number(e.currentTarget.value), l.source - 0.5)), (x) => (x.length = Math.min(x.length, x.source - x.offset)))} /></label>
            {#if l.hasAudio}
              <label class="field"><span class="field-label">Overlay sound {l.muted ? "(muted)" : `${pct(l.volume)}%`}</span>
                <div class="row">
                  <input type="range" min="0" max="2" step="0.05" value={l.volume} disabled={l.muted} onchange={(e) => setNum(l, "volume", Number(e.currentTarget.value))} />
                  <label class="hint row"><input type="checkbox" checked={l.muted} onchange={(e) => change(() => (l.muted = e.currentTarget.checked))} /> Mute</label>
                </div></label>
            {/if}
          {/if}
          <label class="hint row"><input type="checkbox" checked={l.fade} onchange={(e) => change(() => (l.fade = e.currentTarget.checked))} /> Fade in and out</label>
          <label class="field"><span class="field-label">Blend with the video</span>
            <select class="input" value={l.blend ?? "normal"} onchange={(e) => change(() => (l.blend = e.currentTarget.value as BlendMode))}>
              {#each BLENDS as b (b.id)}<option value={b.id}>{b.label}</option>{/each}
            </select></label>
          <h3>Move along a path</h3>
          {@const path = (l.motion?.length ?? 0) >= 2}
          {@const span = layerSpan(l, total)}
          <label class="hint row"><input type="checkbox" checked={path} onchange={(e) => setPath(l, e.currentTarget.checked)} /> Move the overlay over time</label>
          {#if path && l.motion}
            <p class="hint">Move the playhead, then drag the overlay in the picture. Each drag adds or changes a point.</p>
            <div class="row wrap">
              {#each l.motion as k, i (i)}
                <button type="button" class="kchip" class:on={selKey === i} onclick={() => { selKey = i; seek(l.start + k.f * span); }}>◆ {timecode(l.start + k.f * span)}</button>
              {/each}
            </div>
            {#if selKey !== null && l.motion[selKey] && l.motion.length > 2}
              <button type="button" class="btn btn-ghost btn-sm danger" onclick={() => { const i = selKey ?? -1; change(() => (l.motion = (l.motion ?? []).filter((_, j) => j !== i))); selKey = null; }}>Delete this point</button>
            {/if}
          {/if}
          <div class="row wrap">
            <button type="button" class="btn btn-ghost btn-sm" onclick={duplicateSelected}>Duplicate</button>
            <button type="button" class="btn btn-ghost btn-sm danger" onclick={removeSelected}>Delete</button>
          </div>
        {:else if selMusic}
          {@const m = selMusic}
          <h2>{m.voice ? "Voice-over" : "Music"}</h2>
          <p class="name" title={m.path}>{m.name}{#if missing.includes(m.path)} <span class="bad">(missing)</span>{/if}</p>
          <label class="field"><span class="field-label">Volume {pct(m.volume)}%</span>
            <input type="range" min="0" max={m.voice ? 2 : 1.5} step="0.05" value={m.volume} onchange={(e) => setNum(m, "volume", Number(e.currentTarget.value))} /></label>
          <div class="grid2">
            <label class="field"><span class="field-label">Starts at (s)</span>
              <input class="input" type="number" step="0.1" min="0" value={m.start.toFixed(1)} onchange={(e) => setNum(m, "start", Math.max(0, Number(e.currentTarget.value)))} /></label>
            <label class="field"><span class="field-label">Plays for (s)</span>
              <input class="input" type="number" step="0.5" min="0.5" value={m.length.toFixed(1)} onchange={(e) => setNum(m, "length", Math.max(0.5, Math.min(Number(e.currentTarget.value), m.source - m.offset)))} /></label>
          </div>
          <label class="field"><span class="field-label">Skip the first (s)</span>
            <input class="input" type="number" step="0.5" min="0" value={m.offset.toFixed(1)} onchange={(e) => setNum(m, "offset", Math.max(0, Math.min(Number(e.currentTarget.value), m.source - 0.5)), (x) => (x.length = Math.min(x.length, x.source - x.offset)))} /></label>
          <div class="grid2">
            <label class="field"><span class="field-label">Fade in</span>
              <select class="input" value={m.fadeIn} onchange={(e) => setNum(m, "fadeIn", Number(e.currentTarget.value))}>
                {#each [0, 1, 2, 3, 5] as f (f)}<option value={f}>{f ? `${f} s` : "None"}</option>{/each}
              </select></label>
            <label class="field"><span class="field-label">Fade out</span>
              <select class="input" value={m.fadeOut} onchange={(e) => setNum(m, "fadeOut", Number(e.currentTarget.value))}>
                {#each [0, 1, 2, 3, 5] as f (f)}<option value={f}>{f ? `${f} s` : "None"}</option>{/each}
              </select></label>
          </div>
          {#if m.voice}
            <p class="hint">Recorded in the editor. Drag it on the Sound track to line it up.</p>
          {:else}
            <label class="hint row"><input type="checkbox" checked={!!m.duck} onchange={(e) => change(() => (m.duck = e.currentTarget.checked))} /> Turn down while a voice-over plays</label>
            <p class="hint">Music stops at the end of the video. Use music you are allowed to use in class.</p>
          {/if}
          <button type="button" class="btn btn-ghost btn-sm danger" onclick={removeSelected}>Delete</button>
        {:else if selCaption}
          {@const c = selCaption}
          {@const st = project.captionStyle}
          <h2>Caption</h2>
          <label class="field"><span class="field-label">Text</span>
            <textarea class="input area" rows="2" value={c.text} onchange={(e) => change(() => (c.text = e.currentTarget.value))}></textarea></label>
          <div class="grid2">
            <label class="field"><span class="field-label">From (s)</span>
              <input class="input" type="number" step="0.1" min="0" value={c.start.toFixed(1)} onchange={(e) => setNum(c, "start", Math.max(0, Math.min(Number(e.currentTarget.value), c.end - 0.3)))} /></label>
            <label class="field"><span class="field-label">To (s)</span>
              <input class="input" type="number" step="0.1" min="0" value={c.end.toFixed(1)} onchange={(e) => setNum(c, "end", Math.max(c.start + 0.3, Number(e.currentTarget.value)))} /></label>
          </div>
          <div class="row wrap">
            <button type="button" class="btn btn-ghost btn-sm" onclick={() => seek(c.start)}>Go to it</button>
            <button type="button" class="btn btn-ghost btn-sm danger" onclick={removeSelected}>Delete</button>
          </div>
          <h3>Look of all captions</h3>
          <div class="field"><span class="field-label">Place</span>
            <div class="segmented">
              {#each SIZES as p (p.id)}<button type="button" class="segmented-btn" class:active={st.position === p.id} onclick={() => change(() => (st.position = p.id))}>{p.label}</button>{/each}
            </div></div>
          <label class="field"><span class="field-label">Size</span>
            <input type="range" min="3" max="12" step="0.5" value={st.size} onchange={(e) => setNum(st, "size", Number(e.currentTarget.value))} /></label>
          <div class="field"><span class="field-label">Colour</span>
            <div class="row wrap">
              {#each SWATCHES as s (s)}<button type="button" class="swatch" class:on={st.color === s} style:background={s} aria-label="Colour {s}" onclick={() => change(() => (st.color = s))}></button>{/each}
            </div></div>
          <div class="grid2">
            <label class="field"><span class="field-label">Style</span>
              <select class="input" value={st.style} onchange={(e) => change(() => (st.style = e.currentTarget.value as TitleStyle))}>
                {#each STYLES as s (s.id)}<option value={s.id}>{s.label}</option>{/each}
              </select></label>
            <label class="field"><span class="field-label">Font</span>
              <select class="input" value={st.font} onchange={(e) => change(() => (st.font = e.currentTarget.value as TitleFont))}>
                {#each Object.entries(FONTS) as [id, f] (id)}<option value={id}>{f.label}</option>{/each}
              </select></label>
          </div>
          <button type="button" class="btn btn-ghost btn-sm danger" onclick={() => change(() => { project.captions = []; selected = null; })}>Delete all captions</button>
        {:else}
          <h2>Video settings</h2>
          <label class="field"><span class="field-label">Name</span>
            <input class="input" value={project.name} onchange={(e) => change(() => (project.name = e.currentTarget.value))} /></label>
          <div class="field"><span class="field-label">Shape</span>
            <div class="segmented">
              {#each [["16:9", "Wide 16:9"], ["9:16", "Tall 9:16"], ["1:1", "Square"], ["4:3", "4:3"]] as [id, label] (id)}
                <button type="button" class="segmented-btn" class:active={project.aspect === id} onclick={() => change(() => (project.aspect = id as Aspect))}>{label}</button>
              {/each}
            </div></div>
          <div class="field"><span class="field-label">Size</span>
            <div class="segmented">
              <button type="button" class="segmented-btn" class:active={project.resolution === 720} onclick={() => change(() => (project.resolution = 720))}>720p (smaller file)</button>
              <button type="button" class="segmented-btn" class:active={project.resolution === 1080} onclick={() => change(() => (project.resolution = 1080))}>1080p (sharper)</button>
            </div></div>
          <p class="hint">Click anything on the timeline to change it.</p>
          <ul class="keys hint">
            <li><kbd>Space</kbd> play or pause</li>
            <li><kbd>S</kbd> split at the playhead</li>
            <li><kbd>Delete</kbd> remove what's selected</li>
            <li><kbd>Ctrl</kbd>+<kbd>Z</kbd> undo, <kbd>Ctrl</kbd>+<kbd>Y</kbd> redo</li>
            <li><kbd>←</kbd> <kbd>→</kbd> one frame (with <kbd>Shift</kbd>: one second)</li>
          </ul>
        {/if}
      </aside>
    </div>

    <section class="surface-card tl-card">
      <div class="toolbar">
        <button type="button" class="btn btn-primary btn-sm" onclick={pickMedia} disabled={!!render || !!recording}>+ Add videos &amp; photos</button>
        <button type="button" class="btn btn-secondary btn-sm" onclick={pickLayer} disabled={!!render || !!recording || !project.clips.length} title="A logo, a picture-in-picture video or a green-screen clip">+ Add overlay</button>
        <button type="button" class="btn btn-secondary btn-sm" onclick={addTitle} disabled={!!render || !!recording || !project.clips.length}>+ Add title</button>
        <button type="button" class="btn btn-secondary btn-sm" onclick={pickMusic} disabled={!!render || !!recording}>+ Add music</button>
        <button type="button" class="btn btn-sm" class:btn-secondary={!recording} class:btn-danger={!!recording} onclick={recordVoice} disabled={!!render || savingVoice || !project.clips.length}
          title="Speak into the microphone while the video plays">
          {recording ? "■ Stop recording" : savingVoice ? "Saving voice…" : "🎤 Record voice-over"}
        </button>
        <span class="caption-tools">
          <button type="button" class="btn btn-secondary btn-sm" onclick={makeCaptions} disabled={!!render || !!recording || !!captionJob || !project.clips.length}
            title="Write captions from the talking in your clips and voice-overs, on this computer">CC Make captions</button>
          <select class="input lang" bind:value={captionLang} aria-label="Language spoken">
            <option value="auto">Any language</option>
            <option value="en">English</option>
            <option value="tl">Filipino</option>
          </select>
        </span>
        <span class="sep"></span>
        <button type="button" class="btn btn-ghost btn-sm" onclick={split} disabled={!project.clips.length} title="Split at the playhead (S)">✂ Split</button>
        <button type="button" class="btn btn-ghost btn-sm" onclick={removeSelected} disabled={!selected} title="Delete (Del)">Delete</button>
        <button type="button" class="btn btn-ghost btn-sm" onclick={undo} disabled={!past.length} title="Undo (Ctrl+Z)">↶ Undo</button>
        <button type="button" class="btn btn-ghost btn-sm" onclick={redo} disabled={!future.length} title="Redo (Ctrl+Y)">↷ Redo</button>
        {#if adding}<span class="hint">Adding {adding} {adding === 1 ? "file" : "files"}…</span>{/if}
        <span class="spacer"></span>
        <label class="hint row">Zoom <input type="range" min="4" max="200" step="1" bind:value={pps} /></label>
        <button type="button" class="btn btn-ghost btn-sm" onclick={fitZoom}>Fit</button>
      </div>

      <div class="tl-grid">
        <div class="tl-labels" aria-hidden="true">
          <span class="lab-ruler"></span>
          <span class="lab lab-video">Video</span>
          <span class="lab">Overlays</span>
          <span class="lab">Titles</span>
          <span class="lab">Captions</span>
          <span class="lab">Music</span>
          <span class="lab">Voice</span>
        </div>
        <div class="timeline" bind:this={timelineEl}>
          <div class="tl-inner" style:width="{span * pps + 120}px">
            <div class="ruler" role="slider" tabindex="-1" aria-label="Playhead" aria-valuemin={0} aria-valuemax={total} aria-valuenow={time}
              onpointerdown={rulerDown} onpointermove={rulerMove} onpointerup={rulerUp} onpointercancel={rulerUp}>
              {#each ticks as t (t)}
                <span class="tick" style:left="{t * pps}px">{timecode(t, false)}</span>
              {/each}
            </div>

            <div class="track video-track">
              {#each segs as s (s.clip.id)}
                {@const c = s.clip}
                <div
                  class="item clip"
                  class:image={c.kind === "image"}
                  class:sel={selected?.id === c.id}
                  class:miss={missing.includes(c.path)}
                  class:lifting={drag?.id === c.id && drag.mode === "move" && drag.moved}
                  style:left="{s.from * pps}px"
                  style:width="{Math.max(6, (s.to - s.from) * pps)}px"
                  style:transform={drag?.id === c.id && drag.mode === "move" && drag.moved ? `translateX(${dragDx}px)` : ""}
                  style:background-image={c.kind === "image" ? `url("${urlOf(c.path)}")` : c.thumb ? `url("${c.thumb}")` : ""}
                  role="button"
                  tabindex="0"
                  title={c.name}
                  onpointerdown={(e) => startDrag(e, "clip", c.id, "move")}
                  onpointermove={onDrag}
                  onpointerup={endDrag}
                  onpointercancel={endDrag}
                  onkeydown={(e) => e.key === "Enter" && (selected = { kind: "clip", id: c.id })}
                >
                  {#if s.trans > 0}
                    <span class="trans" style:width="{s.trans * pps}px" title="{TRANSITIONS.find((x) => x.id === c.transition?.kind)?.label ?? 'Transition'}, {s.trans.toFixed(1)} s">⇄</span>
                  {/if}
                  <span class="handle left" role="presentation" onpointerdown={(e) => startDrag(e, "clip", c.id, "left")} onpointermove={onDrag} onpointerup={endDrag}></span>
                  {#each c.motion ?? [] as k, i (i)}<span class="kf" style:left="{k.f * 100}%"></span>{/each}
                  <span class="item-name">{c.name}{#if c.speed !== 1 && c.kind === "video"} · {c.speed}×{/if}</span>
                  <span class="handle right" role="presentation" onpointerdown={(e) => startDrag(e, "clip", c.id, "right")} onpointermove={onDrag} onpointerup={endDrag}></span>
                </div>
              {/each}
              {#if dropIndex !== null && drag?.kind === "clip"}
                <span class="drop" style:left="{dropAt * pps}px" title="The clip will go here"></span>
              {/if}
            </div>

            <div class="track">
              {#each project.layers as l (l.id)}
                <div class="item layer-item" class:sel={selected?.id === l.id} class:miss={missing.includes(l.path)} style:left="{l.start * pps}px" style:width="{Math.max(6, l.length * pps)}px"
                  style:background-image={l.kind === "image" ? `url("${urlOf(l.path)}")` : l.thumb ? `url("${l.thumb}")` : ""}
                  role="button" tabindex="0" title={l.name}
                  onpointerdown={(e) => startDrag(e, "layer", l.id, "move")} onpointermove={onDrag} onpointerup={endDrag} onpointercancel={endDrag}
                  onkeydown={(e) => e.key === "Enter" && (selected = { kind: "layer", id: l.id })}>
                  <span class="handle left" role="presentation" onpointerdown={(e) => startDrag(e, "layer", l.id, "left")} onpointermove={onDrag} onpointerup={endDrag}></span>
                  {#if (l.motion?.length ?? 0) >= 2}{#each l.motion ?? [] as k, i (i)}<span class="kf" style:left="{k.f * Math.min(100, (layerSpan(l, total) / l.length) * 100)}%"></span>{/each}{/if}
                  <span class="item-name">{l.key ? "▣ " : ""}{l.name}</span>
                  <span class="handle right" role="presentation" onpointerdown={(e) => startDrag(e, "layer", l.id, "right")} onpointermove={onDrag} onpointerup={endDrag}></span>
                </div>
              {/each}
            </div>

            <div class="track">
              {#each project.titles as t (t.id)}
                <div class="item title" class:sel={selected?.id === t.id} style:left="{t.start * pps}px" style:width="{Math.max(6, t.duration * pps)}px"
                  role="button" tabindex="0" title={t.text}
                  onpointerdown={(e) => startDrag(e, "title", t.id, "move")} onpointermove={onDrag} onpointerup={endDrag} onpointercancel={endDrag}
                  onkeydown={(e) => e.key === "Enter" && (selected = { kind: "title", id: t.id })}>
                  <span class="handle left" role="presentation" onpointerdown={(e) => startDrag(e, "title", t.id, "left")} onpointermove={onDrag} onpointerup={endDrag}></span>
                  <span class="item-name">T {t.text}</span>
                  <span class="handle right" role="presentation" onpointerdown={(e) => startDrag(e, "title", t.id, "right")} onpointermove={onDrag} onpointerup={endDrag}></span>
                </div>
              {/each}
            </div>

            <div class="track">
              {#each project.captions as c (c.id)}
                <div class="item caption" class:sel={selected?.id === c.id} style:left="{c.start * pps}px" style:width="{Math.max(6, (c.end - c.start) * pps)}px"
                  role="button" tabindex="0" title={c.text}
                  onpointerdown={(e) => startDrag(e, "caption", c.id, "move")} onpointermove={onDrag} onpointerup={endDrag} onpointercancel={endDrag}
                  onkeydown={(e) => e.key === "Enter" && (selected = { kind: "caption", id: c.id })}>
                  <span class="handle left" role="presentation" onpointerdown={(e) => startDrag(e, "caption", c.id, "left")} onpointermove={onDrag} onpointerup={endDrag}></span>
                  <span class="item-name">{c.text}</span>
                  <span class="handle right" role="presentation" onpointerdown={(e) => startDrag(e, "caption", c.id, "right")} onpointermove={onDrag} onpointerup={endDrag}></span>
                </div>
              {/each}
              {#if project.clips.length}
                <button type="button" class="add-cap" style:left="{(total + 0.3) * pps}px" onclick={addCaption} title="Add a caption at the playhead">+ caption</button>
              {/if}
            </div>

            {#snippet soundItem(m: Music)}
              <div class="item music" class:voice={m.voice} class:sel={selected?.id === m.id} class:miss={missing.includes(m.path)} style:left="{m.start * pps}px" style:width="{Math.max(6, m.length * pps)}px"
                role="button" tabindex="0" title={m.name}
                onpointerdown={(e) => startDrag(e, "music", m.id, "move")} onpointermove={onDrag} onpointerup={endDrag} onpointercancel={endDrag}
                onkeydown={(e) => e.key === "Enter" && (selected = { kind: "music", id: m.id })}>
                <span class="handle left" role="presentation" onpointerdown={(e) => startDrag(e, "music", m.id, "left")} onpointermove={onDrag} onpointerup={endDrag}></span>
                <span class="item-name">{m.voice ? "🎤" : "♪"} {m.name}</span>
                <span class="handle right" role="presentation" onpointerdown={(e) => startDrag(e, "music", m.id, "right")} onpointermove={onDrag} onpointerup={endDrag}></span>
              </div>
            {/snippet}
            <div class="track">
              {#each project.music.filter((x) => !x.voice) as m (m.id)}{@render soundItem(m)}{/each}
            </div>
            <div class="track">
              {#each project.music.filter((x) => x.voice) as m (m.id)}{@render soundItem(m)}{/each}
              {#if recording}
                <div class="item recording" style:left="{recording.startAt * pps}px" style:width="{Math.max(6, (time - recording.startAt) * pps)}px"><span class="item-name">● Recording</span></div>
              {/if}
            </div>

            {#if total > 0}<span class="end" style:left="{total * pps}px" title="End of the video"></span>{/if}
            <span class="playhead" style:left="{time * pps}px"></span>
          </div>
        </div>
      </div>
      {#if project.clips.length}
        <p class="hint">Drag a clip to move it, or drag its edges to trim. Everything else can be moved and stretched the same way. Pick a clip to give it a transition.</p>
      {/if}
    </section>

    {#if notice}
      <div class="notice notice-{notice.kind}" role="status">
        <span>{notice.text}</span>
        <span class="spacer"></span>
        {#if notice.path}
          <button type="button" class="btn btn-secondary btn-sm" onclick={() => invoke("open_path_default", { path: notice?.path }).catch(() => {})}>Play</button>
          <button type="button" class="btn btn-ghost btn-sm" onclick={() => invoke("reveal_file", { path: notice?.path }).catch(() => {})}>Show in folder</button>
        {/if}
        <button type="button" class="btn btn-ghost btn-sm" onclick={() => (notice = null)} aria-label="Dismiss">✕</button>
      </div>
    {/if}

    <section class="surface-card export">
      <label class="hint row">Quality
        <select class="input" bind:value={quality}>
          <option value="fast">Fast (quick to save)</option>
          <option value="balanced">Balanced</option>
          <option value="high">High (slow, best picture)</option>
        </select>
      </label>
      <span class="hint">{project.clips.length} {project.clips.length === 1 ? "clip" : "clips"} · {timecode(total, false)} · {size.width} × {size.height}</span>
      <span class="spacer"></span>
      <button type="button" class="btn btn-primary" onclick={exportVideo} disabled={!project.clips.length || !!render || !!recording || !!captionJob}>Save video (MP4)</button>
    </section>
  </div>

  {#if render}
    <div class="overlay" role="dialog" aria-modal="true" aria-label="Saving the video">
      <div class="surface-card box">
        <h2>Saving your video…</h2>
        <div class="bar"><span style:width="{render.percent}%"></span></div>
        <p class="hint">{render.stage === "preparing" ? "Getting ready…" : `${render.percent}%`} You can keep this window open; it may take a few minutes.</p>
        <button type="button" class="btn btn-secondary" onclick={cancelRender}>Cancel</button>
      </div>
    </div>
  {/if}
  {#if captionJob}
    <div class="overlay" role="dialog" aria-modal="true" aria-label="Making captions">
      <div class="surface-card box">
        <h2>Making captions…</h2>
        <div class="bar"><span style:width="{captionJob.percent}%"></span></div>
        <p class="hint">{captionJob.label} {captionJob.percent}%. This runs on this computer and can take a while for long videos.</p>
        <button type="button" class="btn btn-secondary" onclick={cancelCaptions}>Cancel</button>
      </div>
    </div>
  {/if}
</ToolPage>

<style>
  .ve {
    /* Preview height: whatever the window leaves after the timeline, so the
       whole editor fits without scrolling on a laptop screen. */
    --ve-stage-h: clamp(180px, calc(100vh - var(--ve-chrome, 664px)), 480px);
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    position: relative;
  }
  .ve.dragging::after {
    content: "Drop videos, photos or music to add them";
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    border: 3px dashed var(--accent, #1c4ed8);
    border-radius: var(--radius-lg);
    background: color-mix(in srgb, var(--accent, #1c4ed8) 10%, transparent);
    font-weight: 700;
    font-size: var(--text-lg);
    z-index: 30;
    pointer-events: none;
  }
  .spacer {
    flex: 1;
  }
  .top {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 320px;
    gap: var(--space-3);
    align-items: start;
  }
  @media (max-width: 1000px) {
    .top {
      grid-template-columns: 1fr;
    }
  }
  .preview-card {
    padding: var(--space-3);
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }
  .stage-wrap {
    display: grid;
    place-items: center;
    background: #0b0b0f;
    border-radius: var(--radius-md);
    height: var(--ve-stage-h);
    overflow: hidden;
  }
  .stage {
    position: relative;
    height: 100%;
    max-width: 100%;
    background: #000;
    overflow: hidden;
    isolation: isolate;
  }
  .slot {
    overflow: hidden;
  }
  .kb {
    position: absolute;
    inset: 0;
    transform-origin: 0 0;
  }
  .kb .lutc {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: contain;
  }
  .defs {
    position: absolute;
    width: 0;
    height: 0;
    overflow: hidden;
  }
  .kf {
    position: absolute;
    top: 3px;
    z-index: 3;
    width: 9px;
    height: 9px;
    margin-left: -4px;
    background: var(--brand-amber, #f59e0b);
    border: 1px solid #fff;
    transform: rotate(45deg);
    pointer-events: none;
  }
  .kchip {
    border: 1px solid var(--content-border, rgba(0, 0, 0, 0.15));
    background: var(--fill-1, rgba(0, 0, 0, 0.04));
    color: var(--text);
    border-radius: 999px;
    padding: 2px 10px;
    font-size: 12px;
    font-variant-numeric: tabular-nums;
    cursor: pointer;
  }
  .kchip.on {
    border-color: var(--brand-amber, #f59e0b);
    background: color-mix(in srgb, var(--brand-amber, #f59e0b) 18%, transparent);
  }
  .slot,
  .dip,
  .text-layer {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    pointer-events: none;
  }
  .slot video,
  .slot img {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: contain;
  }
  .slot video.hidden {
    visibility: hidden;
  }
  .dip {
    z-index: 3;
  }
  .text-layer {
    z-index: 20;
  }
  .layer {
    position: absolute;
    z-index: 10;
    transform: translate(-50%, -50%);
    cursor: move;
    touch-action: none;
    line-height: 0;
  }
  .layer.off {
    visibility: hidden;
  }
  .layer.sel {
    outline: 2px dashed var(--brand-amber, #f59e0b);
    outline-offset: 2px;
  }
  .layer img,
  .layer video,
  .layer canvas {
    display: block;
    width: 100%;
    height: auto;
    pointer-events: none;
    user-select: none;
  }
  .layer .src-hidden {
    position: absolute;
    width: 1px;
    height: 1px;
    opacity: 0;
  }
  .rec-badge {
    position: absolute;
    top: 10px;
    left: 10px;
    z-index: 25;
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 4px 10px;
    border-radius: 999px;
    background: rgba(0, 0, 0, 0.65);
    color: #fff;
    font-size: var(--text-sm);
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }
  .rec-badge .dot {
    width: 10px;
    height: 10px;
    border-radius: 50%;
    background: #ef4444;
    animation: blink 1s steps(2, start) infinite;
  }
  @keyframes blink {
    to {
      visibility: hidden;
    }
  }
  .empty {
    position: absolute;
    inset: 0;
    display: grid;
    place-content: center;
    text-align: center;
    color: #cbd5e1;
    padding: var(--space-4);
  }
  .empty p {
    margin: 4px 0;
  }
  .transport {
    display: flex;
    align-items: center;
    gap: var(--space-3);
  }
  .tc {
    font-variant-numeric: tabular-nums;
    font-weight: 600;
  }
  .inspector {
    padding: var(--space-3) var(--space-4);
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    max-height: calc(var(--ve-stage-h) + 60px);
    overflow: auto;
  }
  .inspector h2 {
    margin: 0;
    font-size: var(--text-lg);
  }
  .inspector h3 {
    margin: var(--space-1) 0 0;
    font-size: var(--text-sm);
    color: var(--text-dim);
    text-transform: uppercase;
    letter-spacing: 0.04em;
  }
  .name {
    margin: 0;
    font-size: var(--text-sm);
    color: var(--text-dim);
    overflow-wrap: anywhere;
  }
  .bad {
    color: var(--danger, #dc2626);
    font-weight: 600;
  }
  .grid2 {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: var(--space-2);
  }
  .wrap {
    flex-wrap: wrap;
  }
  .area {
    height: auto;
    padding: var(--space-2);
    resize: vertical;
    line-height: 1.4;
  }
  .segmented {
    flex-wrap: wrap;
    height: auto;
  }
  .segmented-btn.active {
    background: var(--surface);
    color: var(--text);
    box-shadow: var(--elev-1);
  }
  .swatch {
    width: 22px;
    height: 22px;
    border-radius: 50%;
    border: 2px solid var(--content-border, rgba(0, 0, 0, 0.15));
    cursor: pointer;
    padding: 0;
  }
  .swatch.on {
    outline: 2px solid var(--accent, #1c4ed8);
    outline-offset: 2px;
  }
  input[type="color"] {
    width: 30px;
    height: 24px;
    padding: 0;
    border: 0;
    background: none;
  }
  .danger {
    color: var(--danger, #dc2626);
  }
  .keys {
    margin: 0;
    padding-left: 18px;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  kbd {
    font: inherit;
    font-size: 11px;
    padding: 1px 5px;
    border-radius: 4px;
    border: 1px solid var(--content-border, rgba(0, 0, 0, 0.15));
    background: var(--fill-1, rgba(0, 0, 0, 0.04));
  }
  .tl-card {
    padding: var(--space-3);
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }
  .toolbar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
  }
  .sep {
    width: 1px;
    height: 20px;
    background: var(--fill-2, rgba(0, 0, 0, 0.1));
  }
  .timeline {
    overflow-x: auto;
    overflow-y: hidden;
    border-radius: var(--radius-md);
    background: var(--fill-1, rgba(0, 0, 0, 0.04));
    padding: 0 8px 8px;
    user-select: none;
  }
  .tl-inner {
    position: relative;
    min-width: 100%;
    padding-left: 0;
  }
  .ruler {
    position: relative;
    height: 24px;
    cursor: ew-resize;
    border-bottom: 1px solid var(--fill-2, rgba(0, 0, 0, 0.1));
  }
  .tick {
    position: absolute;
    top: 4px;
    font-size: 11px;
    color: var(--text-dim);
    padding-left: 3px;
    border-left: 1px solid var(--fill-3, rgba(0, 0, 0, 0.2));
    line-height: 16px;
    font-variant-numeric: tabular-nums;
  }
  .track {
    position: relative;
    height: 40px;
    margin-top: 6px;
  }
  .video-track {
    height: 60px;
  }
  .tl-grid {
    display: grid;
    grid-template-columns: 56px minmax(0, 1fr);
    gap: 6px;
  }
  .tl-labels {
    display: flex;
    flex-direction: column;
    padding-bottom: 8px;
  }
  .lab-ruler {
    height: 25px;
  }
  .lab {
    height: 40px;
    margin-top: 6px;
    display: flex;
    align-items: center;
    justify-content: flex-end;
    font-size: 11px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: var(--text-dim);
  }
  .lab-video {
    height: 60px;
  }
  .item {
    position: absolute;
    top: 0;
    height: 100%;
    box-sizing: border-box;
    border-radius: 6px;
    border: 2px solid transparent;
    overflow: hidden;
    cursor: grab;
    display: flex;
    align-items: flex-end;
    touch-action: none;
  }
  .item.sel {
    border-color: var(--brand-amber, #f59e0b);
    z-index: 2;
  }
  .item.lifting {
    opacity: 0.8;
    z-index: 4;
    cursor: grabbing;
    box-shadow: var(--elev-2);
  }
  .clip {
    background-color: #1e3a8a;
    background-size: auto 100%;
    background-repeat: repeat-x;
    border-right: 2px solid var(--surface);
  }
  .clip.image {
    background-color: #0f766e;
    background-size: auto 100%;
  }
  .clip.miss,
  .music.miss {
    background: repeating-linear-gradient(45deg, #7f1d1d, #7f1d1d 6px, #991b1b 6px, #991b1b 12px) !important;
  }
  .title {
    background: #7c3aed;
  }
  .music {
    background: #b45309;
  }
  .music.voice {
    background: #15803d;
  }
  .layer-item {
    background-color: #be185d;
    background-size: auto 100%;
    background-repeat: repeat-x;
  }
  .caption {
    background: #475569;
  }
  .recording {
    background: repeating-linear-gradient(45deg, #b91c1c, #b91c1c 8px, #dc2626 8px, #dc2626 16px);
    cursor: default;
  }
  .trans {
    position: absolute;
    left: 0;
    top: 0;
    bottom: 0;
    z-index: 1;
    display: grid;
    place-items: center;
    color: #fff;
    font-weight: 700;
    background: repeating-linear-gradient(135deg, rgba(255, 255, 255, 0.35), rgba(255, 255, 255, 0.35) 4px, rgba(255, 255, 255, 0.12) 4px, rgba(255, 255, 255, 0.12) 8px);
    border-right: 1px solid rgba(255, 255, 255, 0.6);
    pointer-events: none;
  }
  .add-cap {
    position: absolute;
    top: 8px;
    height: 24px;
    padding: 0 8px;
    border-radius: 6px;
    border: 1px dashed var(--text-dim);
    background: transparent;
    color: var(--text-dim);
    font-size: 11px;
    cursor: pointer;
    white-space: nowrap;
  }
  .caption-tools {
    display: inline-flex;
    gap: 4px;
    align-items: center;
  }
  .lang {
    width: auto;
    height: 30px;
    padding: 0 6px;
    font-size: var(--text-sm);
  }
  .btn-danger {
    background: var(--danger, #dc2626);
    color: #fff;
  }
  .item-name {
    position: relative;
    z-index: 1;
    max-width: 100%;
    padding: 2px 8px;
    font-size: 11px;
    font-weight: 600;
    color: #fff;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    background: linear-gradient(transparent, rgba(0, 0, 0, 0.55));
    width: 100%;
    box-sizing: border-box;
  }
  .title .item-name,
  .music .item-name,
  .caption .item-name,
  .recording .item-name {
    background: none;
    align-self: center;
  }
  .handle {
    position: absolute;
    top: 0;
    bottom: 0;
    width: 8px;
    z-index: 2;
    cursor: ew-resize;
    background: rgba(255, 255, 255, 0);
  }
  .item:hover .handle,
  .item.sel .handle {
    background: rgba(255, 255, 255, 0.45);
  }
  .handle.left {
    left: 0;
  }
  .handle.right {
    right: 0;
  }
  .drop {
    position: absolute;
    top: -2px;
    bottom: -2px;
    width: 3px;
    margin-left: -1px;
    background: var(--brand-amber, #f59e0b);
    z-index: 5;
    border-radius: 2px;
  }
  .end {
    position: absolute;
    top: 24px;
    bottom: 0;
    border-left: 2px dashed var(--text-dim);
    opacity: 0.4;
    pointer-events: none;
  }
  .playhead {
    position: absolute;
    top: 0;
    bottom: 0;
    width: 2px;
    margin-left: -1px;
    background: var(--danger, #dc2626);
    pointer-events: none;
    z-index: 6;
  }
  .playhead::before {
    content: "";
    position: absolute;
    top: 0;
    left: -5px;
    border: 6px solid transparent;
    border-top-color: var(--danger, #dc2626);
  }
  .notice {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
    padding: var(--space-2) var(--space-3);
    border-radius: var(--radius-md);
    font-size: var(--text-sm);
  }
  .notice-error {
    background: color-mix(in srgb, var(--danger, #dc2626) 12%, transparent);
  }
  .notice-info {
    background: var(--fill-1, rgba(0, 0, 0, 0.05));
  }
  .notice-success {
    background: color-mix(in srgb, #16a34a 14%, transparent);
  }
  .export {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-3);
    padding: var(--space-3) var(--space-4);
  }
  .overlay {
    position: fixed;
    inset: 0;
    z-index: 100;
    display: grid;
    place-items: center;
    background: rgba(0, 0, 0, 0.45);
  }
  .box {
    width: min(440px, 90vw);
    padding: var(--space-5);
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
  }
  .box h2 {
    margin: 0;
  }
  .bar {
    height: 10px;
    border-radius: 5px;
    background: var(--fill-2, rgba(0, 0, 0, 0.1));
    overflow: hidden;
  }
  .bar span {
    display: block;
    height: 100%;
    background: var(--accent, #1c4ed8);
    transition: width 0.3s;
  }
</style>
