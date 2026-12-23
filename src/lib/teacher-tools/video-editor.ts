// Video Editor: the project model and the timeline maths. The page draws and plays
// the project; FFmpeg renders it (src-tauri/crates/omniget-convert/src/editor).

export type ClipKind = "video" | "image";

export type Clip = {
  id: string;
  kind: ClipKind;
  path: string;
  name: string;
  /** Length of the source file in seconds (0 for a photo). */
  source: number;
  width: number;
  height: number;
  hasAudio: boolean;
  /** Part of the file used, in seconds; for a photo, end - start is how long it shows. */
  start: number;
  end: number;
  speed: number;
  volume: number;
  muted: boolean;
  brightness: number;
  contrast: number;
  saturation: number;
  fadeIn: number;
  fadeOut: number;
  thumb?: string;
};

export type TitlePosition = "top" | "center" | "bottom";
export type TitleStyle = "shadow" | "box" | "outline";
export type TitleFont = "sans" | "serif" | "hand";

export type Title = {
  id: string;
  text: string;
  start: number;
  duration: number;
  position: TitlePosition;
  /** Text height as a percent of the video height. */
  size: number;
  color: string;
  style: TitleStyle;
  font: TitleFont;
  fade: boolean;
};

export type Music = {
  id: string;
  path: string;
  name: string;
  /** Length of the file in seconds. */
  source: number;
  start: number;
  offset: number;
  length: number;
  volume: number;
  fadeIn: number;
  fadeOut: number;
};

export type Aspect = "16:9" | "9:16" | "1:1" | "4:3";
export type Quality = "fast" | "balanced" | "high";

export type Project = {
  name: string;
  aspect: Aspect;
  resolution: 720 | 1080;
  clips: Clip[];
  titles: Title[];
  music: Music[];
};

export const PHOTO_SECONDS = 4;
export const MIN_LENGTH = 0.2;
export const SPEEDS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4];
export const VIDEO_EXTS = ["mp4", "mov", "m4v", "mkv", "webm", "avi", "mts", "m2ts", "wmv", "3gp", "mpg", "mpeg"];
export const IMAGE_EXTS = ["jpg", "jpeg", "png", "webp", "bmp", "gif"];
export const AUDIO_EXTS = ["mp3", "m4a", "aac", "wav", "ogg", "opus", "flac", "wma"];

export const newId = (prefix: string) => `${prefix}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export function emptyProject(): Project {
  return { name: "My video", aspect: "16:9", resolution: 1080, clips: [], titles: [], music: [] };
}

/** Output size in pixels (both even). */
export function outputSize(aspect: Aspect, resolution: 720 | 1080): { width: number; height: number } {
  const short = resolution;
  const [a, b] = aspect.split(":").map(Number);
  const even = (n: number) => Math.round(n / 2) * 2;
  return a >= b ? { width: even((short * a) / b), height: short } : { width: short, height: even((short * b) / a) };
}

/** How long a clip lasts on the timeline. */
export function clipLength(c: Clip): number {
  const len = Math.max(0, c.end - c.start);
  return c.kind === "image" ? len : len / (c.speed || 1);
}

export type Segment = { clip: Clip; index: number; from: number; to: number };

export function segments(clips: Clip[]): Segment[] {
  let t = 0;
  return clips.map((clip, index) => {
    const from = t;
    t += clipLength(clip);
    return { clip, index, from, to: t };
  });
}

export const totalLength = (clips: Clip[]) => clips.reduce((s, c) => s + clipLength(c), 0);

/** The clip playing at time t (the last one at the very end). */
export function segmentAt(segs: Segment[], t: number): Segment | null {
  if (!segs.length) return null;
  return segs.find((s) => t >= s.from && t < s.to) ?? (t >= segs[segs.length - 1].to ? segs[segs.length - 1] : segs[0]);
}

/** Position in the source file for timeline time t inside a segment. */
export function sourceTime(seg: Segment, t: number): number {
  const local = Math.min(Math.max(t - seg.from, 0), seg.to - seg.from);
  return seg.clip.kind === "image" ? 0 : seg.clip.start + local * (seg.clip.speed || 1);
}

/** Splits the clip under time t in two. Returns the new clip list, or null when t is too close to an edge. */
export function splitAt(clips: Clip[], t: number): Clip[] | null {
  const seg = segments(clips).find((s) => t > s.from + MIN_LENGTH && t < s.to - MIN_LENGTH);
  if (!seg) return null;
  const c = seg.clip;
  const cut = c.kind === "image" ? c.start + (t - seg.from) : sourceTime(seg, t);
  const first: Clip = { ...c, end: cut, fadeOut: 0 };
  const second: Clip = { ...c, id: newId("c"), start: cut, fadeIn: 0 };
  return [...clips.slice(0, seg.index), first, second, ...clips.slice(seg.index + 1)];
}

export function move<T>(list: T[], from: number, to: number): T[] {
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(Math.max(0, Math.min(to, next.length)), 0, item);
  return next;
}

/** Keeps a clip's start/end inside its file and at least MIN_LENGTH long. */
export function clampClip(c: Clip): Clip {
  if (c.kind === "image") {
    const len = Math.max(MIN_LENGTH, Math.min(600, c.end - c.start));
    return { ...c, start: 0, end: len };
  }
  const start = Math.max(0, Math.min(c.start, c.source - MIN_LENGTH));
  const end = Math.max(start + MIN_LENGTH, Math.min(c.end, c.source));
  return { ...c, start, end };
}

/** Fade multiplier (0–1) for a clip at timeline time t. */
export function fadeLevel(seg: Segment, t: number): number {
  const len = seg.to - seg.from;
  const local = t - seg.from;
  let level = 1;
  const fi = Math.min(seg.clip.fadeIn, len / 2);
  const fo = Math.min(seg.clip.fadeOut, len / 2);
  if (fi > 0 && local < fi) level = Math.min(level, local / fi);
  if (fo > 0 && local > len - fo) level = Math.min(level, (len - local) / fo);
  return Math.max(0, Math.min(1, level));
}

export const TITLE_FADE = 0.4;

/** Title opacity (0–1) at time t, or 0 when it isn't showing. */
export function titleLevel(title: Title, t: number): number {
  const local = t - title.start;
  if (local < 0 || local > title.duration) return 0;
  if (!title.fade) return 1;
  const f = Math.min(TITLE_FADE, title.duration / 2);
  return Math.max(0, Math.min(1, local / f, (title.duration - local) / f));
}

/** Music volume (0–1+) at time t, or 0 outside it. */
export function musicLevel(m: Music, t: number): number {
  const local = t - m.start;
  if (local < 0 || local > m.length) return 0;
  let level = 1;
  if (m.fadeIn > 0) level = Math.min(level, local / m.fadeIn);
  if (m.fadeOut > 0) level = Math.min(level, (m.length - local) / m.fadeOut);
  return Math.max(0, level) * m.volume;
}

export const FONTS: Record<TitleFont, { label: string; family: string }> = {
  sans: { label: "Clean", family: '"Segoe UI", "Helvetica Neue", Arial, sans-serif' },
  serif: { label: "Classic", family: 'Georgia, "Times New Roman", serif' },
  hand: { label: "Playful", family: '"Comic Sans MS", "Chalkboard SE", "Segoe Print", cursive' },
};

function wrap(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const out: string[] = [];
  for (const para of text.split("\n")) {
    const words = para.split(/\s+/).filter(Boolean);
    let line = "";
    for (const w of words) {
      const next = line ? `${line} ${w}` : w;
      if (ctx.measureText(next).width > maxWidth && line) {
        out.push(line);
        line = w;
      } else line = next;
    }
    out.push(line);
  }
  return out;
}

/** Draws a title onto a canvas of the given size. The same drawing is used for the
 *  preview and, at full size, for the rendered video, so they match. */
export function drawTitle(ctx: CanvasRenderingContext2D, title: Title, width: number, height: number, alpha = 1): void {
  if (!title.text.trim() || alpha <= 0) return;
  const px = Math.max(8, (title.size / 100) * height);
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.font = `bold ${px}px ${FONTS[title.font]?.family ?? FONTS.sans.family}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const lines = wrap(ctx, title.text.trim(), width * 0.86);
  const lineH = px * 1.22;
  const blockH = lines.length * lineH;
  const margin = height * 0.08;
  const top =
    title.position === "top" ? margin : title.position === "bottom" ? height - margin - blockH : (height - blockH) / 2;
  const cx = width / 2;
  if (title.style === "box") {
    const w = Math.max(...lines.map((l) => ctx.measureText(l).width)) + px * 1.2;
    const padY = px * 0.35;
    ctx.fillStyle = "rgba(0,0,0,0.6)";
    const r = px * 0.3;
    const x = cx - w / 2;
    const y = top - padY;
    const h = blockH + padY * 2;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
    ctx.fill();
  }
  lines.forEach((line, i) => {
    const y = top + lineH * i + lineH / 2;
    if (title.style === "outline") {
      ctx.lineJoin = "round";
      ctx.lineWidth = Math.max(2, px * 0.14);
      ctx.strokeStyle = "rgba(0,0,0,0.9)";
      ctx.strokeText(line, cx, y);
    } else if (title.style === "shadow") {
      ctx.shadowColor = "rgba(0,0,0,0.75)";
      ctx.shadowBlur = px * 0.18;
      ctx.shadowOffsetY = px * 0.06;
    }
    ctx.fillStyle = title.color;
    ctx.fillText(line, cx, y);
    ctx.shadowColor = "transparent";
  });
  ctx.restore();
}

/** Renders a title as a full-frame transparent PNG for FFmpeg. */
export function titlePng(title: Title, width: number, height: number): string {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (ctx) drawTitle(ctx, title, width, height, 1);
  return canvas.toDataURL("image/png");
}

/** CSS filter approximating FFmpeg's eq filter for the preview. */
export function cssFilter(c: Clip): string {
  const parts: string[] = [];
  if (Math.abs(c.brightness) > 0.001) parts.push(`brightness(${(1 + c.brightness * 1.6).toFixed(3)})`);
  if (Math.abs(c.contrast - 1) > 0.001) parts.push(`contrast(${c.contrast.toFixed(3)})`);
  if (Math.abs(c.saturation - 1) > 0.001) parts.push(`saturate(${c.saturation.toFixed(3)})`);
  return parts.join(" ") || "none";
}

export type RenderRequest = {
  output: string;
  width: number;
  height: number;
  fps: number;
  quality: Quality;
  clips: {
    path: string;
    kind: ClipKind;
    has_audio: boolean;
    start: number;
    end: number;
    speed: number;
    volume: number;
    muted: boolean;
    brightness: number;
    contrast: number;
    saturation: number;
    fade_in: number;
    fade_out: number;
  }[];
  overlays: { png_base64: string; start: number; end: number; fade: number }[];
  music: { path: string; start: number; offset: number; length: number; volume: number; fade_in: number; fade_out: number }[];
};

export function buildRequest(p: Project, output: string, quality: Quality, png: (t: Title, w: number, h: number) => string): RenderRequest {
  const { width, height } = outputSize(p.aspect, p.resolution);
  const total = totalLength(p.clips);
  return {
    output,
    width,
    height,
    fps: 30,
    quality,
    clips: p.clips.map((c) => ({
      path: c.path,
      kind: c.kind,
      has_audio: c.hasAudio,
      start: c.start,
      end: c.end,
      speed: c.speed,
      volume: c.volume,
      muted: c.muted,
      brightness: c.brightness,
      contrast: c.contrast,
      saturation: c.saturation,
      fade_in: c.fadeIn,
      fade_out: c.fadeOut,
    })),
    overlays: p.titles
      .filter((t) => t.text.trim() && t.start < total)
      .map((t) => ({ png_base64: png(t, width, height), start: t.start, end: Math.min(total, t.start + t.duration), fade: t.fade ? TITLE_FADE : 0 })),
    music: p.music
      .filter((m) => m.start < total)
      .map((m) => ({ path: m.path, start: m.start, offset: m.offset, length: m.length, volume: m.volume, fade_in: m.fadeIn, fade_out: m.fadeOut })),
  };
}

/** 75.4 → "1:15.4" */
export function timecode(seconds: number, tenths = true): string {
  const s = Math.max(0, seconds);
  const m = Math.floor(s / 60);
  const rest = s - m * 60;
  const sec = tenths ? rest.toFixed(1).padStart(4, "0") : String(Math.floor(rest)).padStart(2, "0");
  return `${m}:${sec}`;
}

/** Keeps a project in a usable shape after loading it from storage. */
export function upgradeProject(raw: unknown): Project {
  const p = { ...emptyProject(), ...(raw && typeof raw === "object" ? (raw as Partial<Project>) : {}) };
  return {
    ...p,
    clips: Array.isArray(p.clips) ? p.clips.filter((c) => c && typeof c.path === "string") : [],
    titles: Array.isArray(p.titles) ? p.titles : [],
    music: Array.isArray(p.music) ? p.music : [],
  };
}
