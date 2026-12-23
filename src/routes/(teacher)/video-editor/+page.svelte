<script lang="ts">
  import { onDestroy, onMount, tick } from "svelte";
  import { convertFileSrc, invoke } from "@tauri-apps/api/core";
  import { listen } from "@tauri-apps/api/event";
  import { getCurrentWebview } from "@tauri-apps/api/webview";
  import { open as openDialog, save as saveDialog } from "@tauri-apps/plugin-dialog";
  import ToolPage from "#components/teacher-tools/ToolPage.svelte";
  import { errorText } from "$lib/teacher-tools/files";
  import {
    AUDIO_EXTS,
    FONTS,
    IMAGE_EXTS,
    PHOTO_SECONDS,
    SPEEDS,
    VIDEO_EXTS,
    buildRequest,
    clampClip,
    clipLength,
    cssFilter,
    drawTitle,
    emptyProject,
    fadeLevel,
    move,
    musicLevel,
    newId,
    outputSize,
    segmentAt,
    segments,
    sourceTime,
    splitAt,
    timecode,
    titleLevel,
    titlePng,
    totalLength,
    upgradeProject,
    type Aspect,
    type Clip,
    type Music,
    type Project,
    type Quality,
    type Segment,
    type Title,
    type TitleFont,
    type TitlePosition,
    type TitleStyle,
  } from "$lib/teacher-tools/video-editor";

  type MediaInfo = { path: string; name: string; kind: "video" | "image" | "audio"; duration_ms: number; width: number; height: number; has_audio: boolean };
  type Selection = { kind: "clip" | "title" | "music"; id: string } | null;
  type Outcome = { output: string; size_bytes: number; duration_ms: number };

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

  let videoEl = $state<HTMLVideoElement>();
  let canvasEl = $state<HTMLCanvasElement>();
  let stageEl = $state<HTMLDivElement>();
  let timelineEl = $state<HTMLDivElement>();
  const audios = new Map<string, HTMLAudioElement>();
  let loadedPath = "";
  let raf = 0;
  let last = 0;
  let shownSegId = "";

  let segs = $derived(segments(project.clips));
  let total = $derived(totalLength(project.clips));
  let current = $derived(segmentAt(segs, time));
  let size = $derived(outputSize(project.aspect, project.resolution));
  let selClip = $derived(selected?.kind === "clip" ? project.clips.find((c) => c.id === selected?.id) : undefined);
  let selTitle = $derived(selected?.kind === "title" ? project.titles.find((t) => t.id === selected?.id) : undefined);
  let selMusic = $derived(selected?.kind === "music" ? project.music.find((m) => m.id === selected?.id) : undefined);
  let fade = $derived(current ? 1 - fadeLevel(current, time) : 0);
  let span = $derived(Math.max(total, 10));
  let ticks = $derived.by(() => {
    const step = [1, 2, 5, 10, 15, 30, 60, 120, 300].find((s) => s * pps >= 70) ?? 600;
    const out: number[] = [];
    for (let t = 0; t <= span + step; t += step) out.push(t);
    return out;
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

  function findSelected() {
    if (!selected) return undefined;
    const list = selected.kind === "clip" ? project.clips : selected.kind === "title" ? project.titles : project.music;
    return (list as { id: string }[]).find((x) => x.id === selected?.id);
  }

  // ------------------------------------------------------------ adding media

  const ext = (p: string) => p.split(".").pop()?.toLowerCase() ?? "";

  async function pickMedia() {
    const picked = await openDialog({
      multiple: true,
      directory: false,
      filters: [
        { name: "Videos and photos", extensions: [...VIDEO_EXTS, ...IMAGE_EXTS] },
        { name: "Music and sounds", extensions: AUDIO_EXTS },
      ],
    }).catch(() => null);
    const list = Array.isArray(picked) ? picked : picked ? [picked] : [];
    await addFiles(list.filter((p): p is string => typeof p === "string"));
  }

  async function pickMusic() {
    const picked = await openDialog({ multiple: true, directory: false, filters: [{ name: "Music and sounds", extensions: AUDIO_EXTS }] }).catch(() => null);
    const list = Array.isArray(picked) ? picked : picked ? [picked] : [];
    await addFiles(list.filter((p): p is string => typeof p === "string"), true);
  }

  async function addFiles(paths: string[], asMusic = false) {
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
        if (info.kind === "audio" || (asMusic && AUDIO_EXTS.includes(ext(path)))) {
          const start = project.music.length ? Math.max(...project.music.map((m) => m.start + m.length)) : 0;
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
          });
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
          };
          const at = selClip ? project.clips.findIndex((x) => x.id === selClip?.id) + 1 : project.clips.length;
          project.clips.splice(at, 0, c);
          selected = { kind: "clip", id: c.id };
          if (c.kind === "video") void makeThumb(c.id, path);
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
  async function makeThumb(id: string, path: string) {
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
      project.clips.filter((c) => c.path === path || c.id === id).forEach((c) => (c.thumb = url));
    } catch {
      // No picture; the clip shows its name only.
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
      };
      project.titles.push(t);
      selected = { kind: "title", id: t.id };
    });
  }

  // ------------------------------------------------------------ editing

  function split() {
    const next = splitAt(project.clips, time);
    if (!next) {
      notice = { kind: "info", text: "Move the playhead inside a clip (not at its very edge) to split it." };
      return;
    }
    change(() => (project.clips = next));
  }

  function removeSelected() {
    if (!selected) return;
    const id = selected.id;
    change(() => {
      if (selected?.kind === "clip") project.clips = project.clips.filter((c) => c.id !== id);
      else if (selected?.kind === "title") project.titles = project.titles.filter((t) => t.id !== id);
      else project.music = project.music.filter((m) => m.id !== id);
      selected = null;
    });
    time = Math.min(time, total);
  }

  function duplicateSelected() {
    if (selClip) {
      const i = project.clips.indexOf(selClip);
      change(() => {
        const copy = { ...JSON.parse(JSON.stringify(selClip)), id: newId("c") };
        project.clips.splice(i + 1, 0, copy);
        selected = { kind: "clip", id: copy.id };
      });
    } else if (selTitle) {
      change(() => {
        const copy = { ...JSON.parse(JSON.stringify(selTitle)), id: newId("t"), start: (selTitle?.start ?? 0) + (selTitle?.duration ?? 0) };
        project.titles.push(copy);
        selected = { kind: "title", id: copy.id };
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

  // ------------------------------------------------------------ preview

  function urlOf(path: string) {
    return convertFileSrc(path);
  }

  async function showClip(seg: Segment | null, t: number) {
    shownSegId = seg ? `${seg.clip.id}:${seg.index}` : "";
    if (!seg || !videoEl) return;
    const c = seg.clip;
    if (c.kind !== "video") {
      videoEl.pause();
      return;
    }
    if (loadedPath !== c.path) {
      loadedPath = c.path;
      videoEl.src = urlOf(c.path);
      await new Promise<void>((resolve) => {
        const done = () => resolve();
        videoEl?.addEventListener("loadedmetadata", done, { once: true });
        videoEl?.addEventListener("error", done, { once: true });
        setTimeout(done, 4000);
      });
    }
    if (!videoEl) return;
    const target = sourceTime(seg, t);
    if (Math.abs(videoEl.currentTime - target) > 0.08) videoEl.currentTime = target;
    videoEl.playbackRate = c.speed || 1;
    applyVolume(seg, t);
    if (playing) void videoEl.play().catch(() => {});
    else videoEl.pause();
  }

  function applyVolume(seg: Segment, t: number) {
    if (!videoEl) return;
    const c = seg.clip;
    videoEl.muted = c.muted || !c.hasAudio;
    videoEl.volume = Math.max(0, Math.min(1, c.volume * fadeLevel(seg, t)));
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
      if (local >= 0 && local < m.length && playing) {
        const target = m.offset + local;
        if (Math.abs(a.currentTime - target) > 0.35) a.currentTime = target;
        a.volume = Math.max(0, Math.min(1, musicLevel(m, t)));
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
    for (const t of project.titles) drawTitle(ctx, t, w, h, titleLevel(t, time));
  }

  /** Redraws the preview for the current time after an edit or a seek. */
  function refresh() {
    if (time > total) time = total;
    void showClip(segmentAt(segs, time), time);
    drawOverlay();
    syncMusic(time);
  }

  function seek(t: number) {
    time = Math.max(0, Math.min(t, total));
    if (playing) {
      void showClip(segmentAt(segs, time), time);
      for (const a of audios.values()) a.currentTime = 0;
    }
    refresh();
  }

  function frame(now: number) {
    if (!playing) return;
    const dt = Math.min(0.25, (now - last) / 1000);
    last = now;
    const seg = segmentAt(segs, time);
    if (!seg) {
      pause();
      return;
    }
    if (seg.clip.kind === "video" && videoEl && loadedPath === seg.clip.path && videoEl.readyState >= 2) {
      const at = seg.from + (videoEl.currentTime - seg.clip.start) / (seg.clip.speed || 1);
      time = videoEl.ended || videoEl.currentTime >= seg.clip.end - 0.02 ? seg.to + 0.001 : Math.max(time, at);
    } else if (seg.clip.kind === "image") {
      time += dt;
    }
    if (time >= total) {
      time = total;
      pause();
      return;
    }
    const now2 = segmentAt(segs, time);
    if (now2 && `${now2.clip.id}:${now2.index}` !== shownSegId) void showClip(now2, time);
    else if (now2) applyVolume(now2, time);
    drawOverlay();
    syncMusic(time);
    raf = requestAnimationFrame(frame);
  }

  function play() {
    if (!project.clips.length) return;
    if (time >= total - 0.05) time = 0;
    playing = true;
    last = performance.now();
    void showClip(segmentAt(segs, time), time);
    raf = requestAnimationFrame(frame);
  }

  function pause() {
    playing = false;
    cancelAnimationFrame(raf);
    videoEl?.pause();
    for (const a of audios.values()) a.pause();
  }

  // ------------------------------------------------------------ timeline dragging

  type Drag = {
    kind: "clip" | "title" | "music";
    id: string;
    mode: "move" | "left" | "right";
    x: number;
    orig: Clip | Title | Music;
    moved: boolean;
    from?: number;
  };
  let drag = $state<Drag | null>(null);
  let dragDx = $state(0);
  let dropIndex = $state<number | null>(null);
  let dropAt = $state(0);

  function startDrag(e: PointerEvent, kind: Drag["kind"], id: string, mode: Drag["mode"]) {
    if (e.button !== 0) return;
    e.stopPropagation();
    const list = kind === "clip" ? project.clips : kind === "title" ? project.titles : project.music;
    const item = (list as { id: string }[]).find((x) => x.id === id) as Clip | Title | Music | undefined;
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
    } else {
      const m = project.music.find((x) => x.id === d.id);
      const o = d.orig as Music;
      if (!m) return;
      if (d.mode === "move") m.start = Math.max(0, o.start + dx);
      else if (d.mode === "right") m.length = Math.max(0.5, Math.min(o.length + dx, m.source - m.offset));
      else {
        const shift = Math.max(-o.offset, Math.min(dx, o.length - 0.5));
        m.offset = o.offset + shift;
        m.start = Math.max(0, o.start + shift);
        m.length = o.length - shift;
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
    dropIndex = null;
    if (!d.moved) {
      // A click: also move the playhead there for clips.
      return;
    }
    refresh();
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
      const request = buildRequest(project, path, quality, titlePng);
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
    if (render) return;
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
    } else if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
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
    const paths = [...new Set([...project.clips.map((c) => c.path), ...project.music.map((m) => m.path)])];
    void Promise.all(
      paths.map((path) =>
        invoke("editor_probe", { path })
          .then(() => null)
          .catch(() => path),
      ),
    ).then((gone) => {
      missing = gone.filter((g): g is string => !!g);
      refresh();
      project.clips.filter((c) => c.kind === "video" && !c.thumb && !missing.includes(c.path)).forEach((c) => void makeThumb(c.id, c.path));
    });
    void tick().then(() => {
      if (project.clips.length) fitZoom();
      drawOverlay();
    });
    const ro = new ResizeObserver(() => drawOverlay());
    if (stageEl) ro.observe(stageEl);
    cleanups.push(() => ro.disconnect());
  });

  onDestroy(() => {
    pause();
    cleanups.forEach((fn) => fn());
    for (const a of audios.values()) {
      a.pause();
      a.removeAttribute("src");
    }
    audios.clear();
    if (render) void invoke("editor_cancel", { jobId: render.job }).catch(() => {});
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
</script>

<ToolPage title="Video Editor" subtitle="Put videos and photos in order, trim and split them, add titles and music, then save one MP4. Everything stays on this computer." wide>
  {#snippet actions()}
    <button type="button" class="btn btn-ghost btn-sm" onclick={newProject} disabled={!!render}>New video</button>
  {/snippet}

  <div class="ve" class:dragging>
    <div class="top">
      <section class="surface-card preview-card">
        <div class="stage-wrap">
          <div class="stage" bind:this={stageEl} style:aspect-ratio="{size.width} / {size.height}">
            <!-- svelte-ignore a11y_media_has_caption -->
            <video
              bind:this={videoEl}
              class:hidden={current?.clip.kind !== "video"}
              style:filter={current ? cssFilter(current.clip) : "none"}
              playsinline
              preload="auto"
            ></video>
            {#if current?.clip.kind === "image"}
              <img src={urlOf(current.clip.path)} alt="" style:filter={cssFilter(current.clip)} />
            {/if}
            <div class="fade" style:opacity={fade}></div>
            <canvas bind:this={canvasEl}></canvas>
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
          <span class="hint">{size.width} × {size.height}</span>
        </div>
      </section>

      <aside class="surface-card inspector">
        {#if selClip}
          {@const c = selClip}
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
            <button type="button" class="btn btn-secondary btn-sm" onclick={() => moveClip(-1)} disabled={project.clips[0]?.id === c.id}>◀ Earlier</button>
            <button type="button" class="btn btn-secondary btn-sm" onclick={() => moveClip(1)} disabled={project.clips.at(-1)?.id === c.id}>Later ▶</button>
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
          <label class="hint row"><input type="checkbox" checked={t.fade} onchange={(e) => change(() => (t.fade = e.currentTarget.checked))} /> Fade in and out</label>
          <div class="row wrap">
            <button type="button" class="btn btn-ghost btn-sm" onclick={duplicateSelected}>Duplicate</button>
            <button type="button" class="btn btn-ghost btn-sm danger" onclick={removeSelected}>Delete</button>
          </div>
        {:else if selMusic}
          {@const m = selMusic}
          <h2>Music</h2>
          <p class="name" title={m.path}>{m.name}{#if missing.includes(m.path)} <span class="bad">(missing)</span>{/if}</p>
          <label class="field"><span class="field-label">Volume {pct(m.volume)}%</span>
            <input type="range" min="0" max="1.5" step="0.05" value={m.volume} onchange={(e) => setNum(m, "volume", Number(e.currentTarget.value))} /></label>
          <div class="grid2">
            <label class="field"><span class="field-label">Starts at (s)</span>
              <input class="input" type="number" step="0.1" min="0" value={m.start.toFixed(1)} onchange={(e) => setNum(m, "start", Math.max(0, Number(e.currentTarget.value)))} /></label>
            <label class="field"><span class="field-label">Plays for (s)</span>
              <input class="input" type="number" step="0.5" min="0.5" value={m.length.toFixed(1)} onchange={(e) => setNum(m, "length", Math.max(0.5, Math.min(Number(e.currentTarget.value), m.source - m.offset)))} /></label>
          </div>
          <label class="field"><span class="field-label">Skip the first (s) of the song</span>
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
          <p class="hint">Music stops at the end of the video. Use music you are allowed to use in class.</p>
          <button type="button" class="btn btn-ghost btn-sm danger" onclick={removeSelected}>Delete</button>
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
          <p class="hint">Click a clip, title or music on the timeline to change it.</p>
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
        <button type="button" class="btn btn-primary btn-sm" onclick={pickMedia} disabled={!!render}>+ Add videos &amp; photos</button>
        <button type="button" class="btn btn-secondary btn-sm" onclick={pickMusic} disabled={!!render}>+ Add music</button>
        <button type="button" class="btn btn-secondary btn-sm" onclick={addTitle} disabled={!!render || !project.clips.length}>+ Add title</button>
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
        <span class="lab">Titles</span>
        <span class="lab">Music</span>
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
                <span class="handle left" role="presentation" onpointerdown={(e) => startDrag(e, "clip", c.id, "left")} onpointermove={onDrag} onpointerup={endDrag}></span>
                <span class="item-name">{c.name}{#if c.speed !== 1 && c.kind === "video"} · {c.speed}×{/if}</span>
                <span class="handle right" role="presentation" onpointerdown={(e) => startDrag(e, "clip", c.id, "right")} onpointermove={onDrag} onpointerup={endDrag}></span>
              </div>
            {/each}
            {#if dropIndex !== null && drag?.kind === "clip"}
              <span class="drop" style:left="{dropAt * pps}px" title="The clip will go here"></span>
            {/if}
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
            {#each project.music as m (m.id)}
              <div class="item music" class:sel={selected?.id === m.id} class:miss={missing.includes(m.path)} style:left="{m.start * pps}px" style:width="{Math.max(6, m.length * pps)}px"
                role="button" tabindex="0" title={m.name}
                onpointerdown={(e) => startDrag(e, "music", m.id, "move")} onpointermove={onDrag} onpointerup={endDrag} onpointercancel={endDrag}
                onkeydown={(e) => e.key === "Enter" && (selected = { kind: "music", id: m.id })}>
                <span class="handle left" role="presentation" onpointerdown={(e) => startDrag(e, "music", m.id, "left")} onpointermove={onDrag} onpointerup={endDrag}></span>
                <span class="item-name">♪ {m.name}</span>
                <span class="handle right" role="presentation" onpointerdown={(e) => startDrag(e, "music", m.id, "right")} onpointermove={onDrag} onpointerup={endDrag}></span>
              </div>
            {/each}
            {#if total > 0}<span class="end" style:left="{total * pps}px" title="End of the video"></span>{/if}
          </div>

          <span class="playhead" style:left="{time * pps}px"></span>
        </div>
      </div>
      </div>
      {#if project.clips.length}
        <p class="hint">Drag a clip to move it, or drag its edges to trim. Titles and music can be moved and stretched the same way.</p>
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
      <button type="button" class="btn btn-primary" onclick={exportVideo} disabled={!project.clips.length || !!render}>Save video (MP4)</button>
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
</ToolPage>

<style>
  .ve {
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
    height: min(52vh, 480px);
    overflow: hidden;
  }
  .stage {
    position: relative;
    height: 100%;
    max-width: 100%;
    background: #000;
    overflow: hidden;
  }
  .stage video,
  .stage img,
  .stage canvas,
  .stage .fade {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
  }
  .stage video,
  .stage img {
    object-fit: contain;
  }
  .stage video.hidden {
    visibility: hidden;
  }
  .stage .fade {
    background: #000;
    pointer-events: none;
  }
  .stage canvas {
    pointer-events: none;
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
    max-height: calc(min(52vh, 480px) + 60px);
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
  .music .item-name {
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
    top: -110px;
    height: 150px;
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
