// Video Editor: the project model and the timeline maths. The page draws and plays
// the project; FFmpeg renders it (src-tauri/crates/omniget-convert/src/editor).

export type ClipKind = "video" | "image";

export type TransitionKind = "fade" | "fadeblack" | "fadewhite" | "wipeleft" | "wiperight" | "slideleft" | "slideright" | "circleopen";

export type Transition = { kind: TransitionKind; duration: number };

export const TRANSITIONS: { id: TransitionKind; label: string }[] = [
  { id: "fade", label: "Crossfade" },
  { id: "fadeblack", label: "Dip to black" },
  { id: "fadewhite", label: "Dip to white" },
  { id: "wipeleft", label: "Wipe left" },
  { id: "wiperight", label: "Wipe right" },
  { id: "slideleft", label: "Slide left" },
  { id: "slideright", label: "Slide right" },
  { id: "circleopen", label: "Circle open" },
];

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
  /** How this clip comes in from the one before it. */
  transition?: Transition | null;
  /** Pan and zoom keyframes (share of the clip, 0–1). */
  motion?: MotionKey[];
  look?: LookId | null;
  lut?: { path: string; name: string } | null;
  thumb?: string;
};

/** At share `f` (0–1) of the clip, show the frame zoomed by `zoom` around (x, y). */
export type MotionKey = { f: number; zoom: number; x: number; y: number };
/** At share `f` (0–1) of an overlay's time, its centre is at (x, y). */
export type PathKey = { f: number; x: number; y: number };

export type LookId = "warm" | "cool" | "vivid" | "faded" | "sepia" | "bw" | "night";

/** Colour looks as 3×3 RGB matrices (row: how much R, G, B make that channel). The
 *  preview uses them in an SVG colour matrix and FFmpeg in colorchannelmixer. */
export const LOOKS: { id: LookId; label: string; matrix: number[] }[] = [
  { id: "warm", label: "Warm", matrix: [1.1, 0.04, 0, 0, 1.02, 0, 0, 0, 0.85] },
  { id: "cool", label: "Cool", matrix: [0.88, 0, 0, 0, 1, 0.03, 0, 0.04, 1.12] },
  { id: "vivid", label: "Vivid", matrix: satMatrix(1.4) },
  { id: "faded", label: "Faded film", matrix: [0.8, 0.12, 0.08, 0.08, 0.78, 0.1, 0.1, 0.12, 0.7] },
  { id: "sepia", label: "Old photo (sepia)", matrix: [0.393, 0.769, 0.189, 0.349, 0.686, 0.168, 0.272, 0.534, 0.131] },
  { id: "bw", label: "Black and white", matrix: [0.299, 0.587, 0.114, 0.299, 0.587, 0.114, 0.299, 0.587, 0.114] },
  { id: "night", label: "Moonlight", matrix: [0.6, 0.1, 0.05, 0.05, 0.7, 0.1, 0.05, 0.15, 1.05] },
];

function satMatrix(sat: number): number[] {
  const [r, g, b] = [0.299, 0.587, 0.114];
  const k = 1 - sat;
  return [k * r + sat, k * g, k * b, k * r, k * g + sat, k * b, k * r, k * g, k * b + sat].map((v) => Math.round(v * 1000) / 1000);
}

/** SVG feColorMatrix values for a look (4×5, no offsets). */
export function svgMatrix(m: number[]): string {
  return [...m.slice(0, 3), 0, 0, ...m.slice(3, 6), 0, 0, ...m.slice(6, 9), 0, 0, 0, 0, 0, 1, 0].join(" ");
}

export type BlendMode = "normal" | "multiply" | "screen" | "overlay" | "darken" | "lighten" | "difference" | "addition";

export const BLENDS: { id: BlendMode; label: string; css: string }[] = [
  { id: "normal", label: "Normal", css: "normal" },
  { id: "multiply", label: "Multiply (darker)", css: "multiply" },
  { id: "screen", label: "Screen (lighter)", css: "screen" },
  { id: "overlay", label: "Overlay (more contrast)", css: "overlay" },
  { id: "darken", label: "Darken", css: "darken" },
  { id: "lighten", label: "Lighten", css: "lighten" },
  { id: "difference", label: "Difference", css: "difference" },
  { id: "addition", label: "Add (glow)", css: "plus-lighter" },
];

/** Ease between keyframes like the renderer: hold before the first and after the last,
 *  smoothstep in between. `keys` must be sorted by time. */
export function keyed(keys: [number, number][], t: number): number {
  if (!keys.length) return 0;
  if (t <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) {
    const [t1, v1] = keys[i];
    if (t < t1) {
      const [t0, v0] = keys[i - 1];
      const p = Math.min(1, Math.max(0, (t - t0) / Math.max(1e-3, t1 - t0)));
      return v0 + (v1 - v0) * p * p * (3 - 2 * p);
    }
  }
  return keys[keys.length - 1][1];
}

const byF = <T extends { f: number }>(keys: T[] | undefined) => [...(keys ?? [])].filter((k) => Number.isFinite(k.f)).sort((a, b) => a.f - b.f);

/** The pan and zoom of a clip at `local` seconds into it (`len` its length). The centre
 *  is kept where the zoomed view stays inside the frame, as FFmpeg's zoompan does. */
export function viewAt(motion: MotionKey[] | undefined, local: number, len: number): { zoom: number; x: number; y: number } {
  const keys = byF(motion);
  if (!keys.length) return { zoom: 1, x: 0.5, y: 0.5 };
  const at = (k: MotionKey) => Math.min(1, Math.max(0, k.f)) * len;
  const zoom = Math.min(4, Math.max(1, keyed(keys.map((k) => [at(k), k.zoom]), local)));
  const half = 0.5 / zoom;
  const x = Math.min(1 - half, Math.max(half, keyed(keys.map((k) => [at(k), k.x]), local)));
  const y = Math.min(1 - half, Math.max(half, keyed(keys.map((k) => [at(k), k.y]), local)));
  return { zoom, x, y };
}

/** CSS transform (origin top left) that shows a clip panned and zoomed. */
export function viewTransform(v: { zoom: number; x: number; y: number }): string {
  if (v.zoom === 1 && v.x === 0.5 && v.y === 0.5) return "";
  const tx = -(v.x - 0.5 / v.zoom) * 100;
  const ty = -(v.y - 0.5 / v.zoom) * 100;
  return `scale(${v.zoom.toFixed(4)}) translate(${tx.toFixed(3)}%, ${ty.toFixed(3)}%)`;
}

export const MOTIONS: { id: string; label: string; keys: MotionKey[] }[] = [
  { id: "in", label: "Zoom in", keys: [{ f: 0, zoom: 1, x: 0.5, y: 0.5 }, { f: 1, zoom: 1.35, x: 0.5, y: 0.5 }] },
  { id: "out", label: "Zoom out", keys: [{ f: 0, zoom: 1.35, x: 0.5, y: 0.5 }, { f: 1, zoom: 1, x: 0.5, y: 0.5 }] },
  { id: "right", label: "Pan right", keys: [{ f: 0, zoom: 1.3, x: 0.38, y: 0.5 }, { f: 1, zoom: 1.3, x: 0.62, y: 0.5 }] },
  { id: "left", label: "Pan left", keys: [{ f: 0, zoom: 1.3, x: 0.62, y: 0.5 }, { f: 1, zoom: 1.3, x: 0.38, y: 0.5 }] },
  { id: "down", label: "Pan down", keys: [{ f: 0, zoom: 1.3, x: 0.5, y: 0.38 }, { f: 1, zoom: 1.3, x: 0.5, y: 0.62 }] },
];

/** Puts a keyframe at share `f`, replacing one that is very close. Returns the list and the new key's index. */
export function setKey<T extends { f: number }>(keys: T[] | undefined, key: T): { keys: T[]; index: number } {
  const list = byF(keys).filter((k) => Math.abs(k.f - key.f) > 0.01);
  list.push(key);
  list.sort((a, b) => a.f - b.f);
  return { keys: list, index: list.indexOf(key) };
}

export type TitlePosition = "top" | "center" | "bottom";
export type TitleStyle = "shadow" | "box" | "outline";
export type TitleFont = "sans" | "serif" | "hand";
export type TitleAnim = "none" | "slide" | "pop" | "type";

export const ANIMS: { id: TitleAnim; label: string }[] = [
  { id: "none", label: "None" },
  { id: "slide", label: "Slide up" },
  { id: "pop", label: "Pop" },
  { id: "type", label: "Typewriter" },
];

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
  anim?: TitleAnim;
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
  /** A voice-over recorded in the editor. */
  voice?: boolean;
  /** Turned down while a voice-over plays. */
  duck?: boolean;
};

/** A picture or video over the main track: picture-in-picture, a logo or a green-screen clip. */
export type Layer = {
  id: string;
  kind: ClipKind;
  path: string;
  name: string;
  source: number;
  width: number;
  height: number;
  hasAudio: boolean;
  start: number;
  /** Seconds skipped at the start of a video. */
  offset: number;
  length: number;
  /** Centre of the layer, 0–1 across and down the frame. */
  x: number;
  y: number;
  /** Width as a share of the frame width. */
  scale: number;
  opacity: number;
  /** Colour made see-through (green screen), or null. */
  key: string | null;
  keyStrength: number;
  volume: number;
  muted: boolean;
  fade: boolean;
  /** Where it moves over its time (two or more keys), instead of staying at x, y. */
  motion?: PathKey[];
  blend?: BlendMode;
  thumb?: string;
};

/** How much of an overlay's time is on the timeline (it stops at the video's end). */
export const layerSpan = (l: Layer, total: number) => Math.max(0.001, Math.min(l.length, total - l.start));

/** The centre of an overlay at time t. */
export function layerPos(l: Layer, t: number, total: number): { x: number; y: number } {
  const keys = byF(l.motion);
  if (keys.length < 2) return { x: l.x, y: l.y };
  const len = layerSpan(l, total);
  const at = (k: PathKey) => l.start + Math.min(1, Math.max(0, k.f)) * len;
  return { x: keyed(keys.map((k) => [at(k), k.x]), t), y: keyed(keys.map((k) => [at(k), k.y]), t) };
}

export type Caption = { id: string; text: string; start: number; end: number };

export type CaptionStyle = { size: number; position: TitlePosition; color: string; style: TitleStyle; font: TitleFont };

export type Aspect = "16:9" | "9:16" | "1:1" | "4:3";
export type Quality = "fast" | "balanced" | "high";

export type Project = {
  name: string;
  aspect: Aspect;
  resolution: 720 | 1080;
  clips: Clip[];
  titles: Title[];
  music: Music[];
  layers: Layer[];
  captions: Caption[];
  captionStyle: CaptionStyle;
};

export const PHOTO_SECONDS = 4;
export const MIN_LENGTH = 0.2;
export const SPEEDS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4];
export const VIDEO_EXTS = ["mp4", "mov", "m4v", "mkv", "webm", "avi", "mts", "m2ts", "wmv", "3gp", "mpg", "mpeg"];
export const IMAGE_EXTS = ["jpg", "jpeg", "png", "webp", "bmp", "gif"];
export const AUDIO_EXTS = ["mp3", "m4a", "aac", "wav", "ogg", "opus", "flac", "wma"];
export const FPS = 30;
/** How loud ducked music plays under a voice-over. */
export const DUCK_LEVEL = 0.3;
export const LAYER_FADE = 0.5;
const MAX_TRANSITION = 5;

export const newId = (prefix: string) => `${prefix}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export const defaultCaptionStyle = (): CaptionStyle => ({ size: 6, position: "bottom", color: "#ffffff", style: "box", font: "sans" });

export function emptyProject(): Project {
  return {
    name: "My video",
    aspect: "16:9",
    resolution: 1080,
    clips: [],
    titles: [],
    music: [],
    layers: [],
    captions: [],
    captionStyle: defaultCaptionStyle(),
  };
}

/** Output size in pixels (both even). */
export function outputSize(aspect: Aspect, resolution: 720 | 1080): { width: number; height: number } {
  const short = resolution;
  const [a, b] = aspect.split(":").map(Number);
  const even = (n: number) => Math.round(n / 2) * 2;
  return a >= b ? { width: even((short * a) / b), height: short } : { width: short, height: even((short * b) / a) };
}

/** How long a clip lasts on its own. */
export function clipLength(c: Clip): number {
  const len = Math.max(0, c.end - c.start);
  return c.kind === "image" ? len : len / (c.speed || 1);
}

/** How long each clip's incoming transition really is: the same rule as the renderer. */
export function transitionLengths(clips: Clip[]): number[] {
  const lens = clips.map(clipLength);
  return clips.map((c, i) => {
    const t = c.transition;
    if (i === 0 || !t || !TRANSITIONS.some((x) => x.id === t.kind) || !(t.duration >= 0.1)) return 0;
    const d = Math.min(t.duration, MAX_TRANSITION, lens[i - 1] * 0.45, lens[i] * 0.45);
    return d >= 0.1 ? Math.round(d * 1000) / 1000 : 0;
  });
}

/** One clip on the timeline. `trans` is the length of its incoming transition, which
 *  overlaps the end of the clip before it. */
export type Segment = { clip: Clip; index: number; from: number; to: number; trans: number };

export function segments(clips: Clip[]): Segment[] {
  const trans = transitionLengths(clips);
  let end = 0;
  return clips.map((clip, index) => {
    const from = Math.max(0, end - trans[index]);
    end = from + clipLength(clip);
    return { clip, index, from, to: end, trans: trans[index] };
  });
}

export const totalLength = (clips: Clip[]) => segments(clips).at(-1)?.to ?? 0;

/** The clip playing at time t: during a transition, the one coming in. */
export function segmentAt(segs: Segment[], t: number): Segment | null {
  if (!segs.length) return null;
  for (let i = segs.length - 1; i >= 0; i--) if (t >= segs[i].from && t < segs[i].to) return segs[i];
  return t >= segs[segs.length - 1].to ? segs[segs.length - 1] : segs[0];
}

/** The transition running at time t, with its progress (0–1). */
export function transitionAt(segs: Segment[], t: number): { out: Segment; in: Segment; p: number } | null {
  for (let i = 1; i < segs.length; i++) {
    const s = segs[i];
    if (s.trans > 0 && t >= s.from && t < s.from + s.trans) return { out: segs[i - 1], in: s, p: (t - s.from) / s.trans };
  }
  return null;
}

/** Position in the source file for timeline time t inside a segment. */
export function sourceTime(seg: Segment, t: number): number {
  const local = Math.min(Math.max(t - seg.from, 0), seg.to - seg.from);
  return seg.clip.kind === "image" ? 0 : seg.clip.start + local * (seg.clip.speed || 1);
}

/** Splits the clip under time t in two. Returns the new clip list, or null when t is too close to an edge. */
export function splitAt(clips: Clip[], t: number): Clip[] | null {
  const seg = segments(clips).find((s) => t > s.from + Math.max(MIN_LENGTH, s.trans) && t < s.to - MIN_LENGTH);
  if (!seg) return null;
  const c = seg.clip;
  const cut = c.kind === "image" ? c.start + (t - seg.from) : sourceTime(seg, t);
  const first: Clip = { ...c, end: cut, fadeOut: 0 };
  const second: Clip = { ...c, id: newId("c"), start: cut, fadeIn: 0, transition: null };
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

/** How long a title's entrance animation lasts. */
export function introLength(title: Title): number {
  const anim = title.anim ?? "none";
  if (anim === "none") return 0;
  const len = anim === "type" ? Math.min(4, Math.max(0.6, title.text.trim().length * 0.06)) : anim === "pop" ? 0.45 : 0.6;
  return Math.min(len, title.duration * 0.6);
}

/** Title opacity (0–1) at time t, or 0 when it isn't showing. Animated titles come in
 *  by their animation, so only fade out. */
export function titleLevel(title: Title, t: number): number {
  const local = t - title.start;
  if (local < 0 || local > title.duration) return 0;
  if (!title.fade) return 1;
  const f = Math.min(TITLE_FADE, title.duration / 2);
  const out = (title.duration - local) / f;
  const inn = (title.anim ?? "none") === "none" ? local / f : 1;
  return Math.max(0, Math.min(1, inn, out));
}

/** The voice-over spans (timeline seconds) that a ducked track is lowered under. */
export function duckSpans(music: Music[], self?: Music): [number, number][] {
  return music.filter((m) => m.voice && m !== self && m.id !== self?.id).map((m) => [m.start, m.start + m.length] as [number, number]);
}

/** Music volume (0–1+) at time t, or 0 outside it. */
export function musicLevel(m: Music, t: number, spans: [number, number][] = []): number {
  const local = t - m.start;
  if (local < 0 || local > m.length) return 0;
  let level = 1;
  if (m.fadeIn > 0) level = Math.min(level, local / m.fadeIn);
  if (m.fadeOut > 0) level = Math.min(level, (m.length - local) / m.fadeOut);
  const ducked = m.duck && !m.voice && spans.some(([a, b]) => t >= a && t <= b);
  return Math.max(0, level) * m.volume * (ducked ? DUCK_LEVEL : 1);
}

/** Layer opacity (0–1) at time t, or 0 when it isn't showing. */
export function layerLevel(l: Layer, t: number, total = Infinity): number {
  const local = t - l.start;
  const len = Math.min(l.length, total - l.start);
  if (local < 0 || local > len) return 0;
  let level = 1;
  if (l.fade) {
    const f = Math.min(LAYER_FADE, len / 2);
    level = Math.min(1, local / f, (len - local) / f);
  }
  return Math.max(0, level) * l.opacity;
}

export function captionAt(captions: Caption[], t: number): Caption | undefined {
  return captions.find((c) => t >= c.start && t < c.end);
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

/** How a title is moved during its entrance. */
export type TitleFx = { dy: number; scale: number; chars: number };

const easeOut = (p: number) => 1 - Math.pow(1 - Math.min(1, Math.max(0, p)), 3);
const easeBack = (p: number) => {
  const x = Math.min(1, Math.max(0, p)) - 1;
  return 1 + 2.4 * x * x * x + 1.4 * x * x;
};

/** The entrance at `local` seconds into the title: alpha and movement. */
export function titleFx(title: Title, local: number): { alpha: number; fx: TitleFx } {
  const anim = title.anim ?? "none";
  const len = introLength(title);
  const p = len > 0 ? Math.min(1, Math.max(0, local / len)) : 1;
  if (anim === "slide") return { alpha: easeOut(p), fx: { dy: (1 - easeOut(p)) * 0.08, scale: 1, chars: Infinity } };
  if (anim === "pop") return { alpha: Math.min(1, p * 2.5), fx: { dy: 0, scale: 0.6 + 0.4 * easeBack(p), chars: Infinity } };
  if (anim === "type") return { alpha: 1, fx: { dy: 0, scale: 1, chars: Math.floor(title.text.trim().length * p) } };
  return { alpha: 1, fx: { dy: 0, scale: 1, chars: Infinity } };
}

/** Draws a title onto a canvas of the given size. The same drawing is used for the
 *  preview and, at full size, for the rendered video, so they match. `fx.dy` is a
 *  share of the height. */
export function drawTitle(
  ctx: CanvasRenderingContext2D,
  title: Pick<Title, "text" | "size" | "font" | "position" | "style" | "color">,
  width: number,
  height: number,
  alpha = 1,
  fx: TitleFx = { dy: 0, scale: 1, chars: Infinity },
): void {
  if (!title.text.trim() || alpha <= 0 || fx.chars <= 0) return;
  const px = Math.max(8, (title.size / 100) * height);
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.font = `bold ${px}px ${FONTS[title.font]?.family ?? FONTS.sans.family}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const all = wrap(ctx, title.text.trim(), width * 0.86);
  // Typewriter: same line breaks as the finished title, cut after `chars` letters.
  let left = fx.chars;
  const lines: string[] = [];
  for (const l of all) {
    if (left <= 0) break;
    lines.push(l.slice(0, left));
    left -= l.length + 1;
  }
  const lineH = px * 1.22;
  const blockH = all.length * lineH;
  const margin = height * 0.08;
  const top =
    (title.position === "top" ? margin : title.position === "bottom" ? height - margin - blockH : (height - blockH) / 2) + fx.dy * height;
  const cx = width / 2;
  if (fx.scale !== 1) {
    const cy = top + blockH / 2;
    ctx.translate(cx, cy);
    ctx.scale(fx.scale, fx.scale);
    ctx.translate(-cx, -cy);
  }
  if (title.style === "box") {
    const w = Math.max(...lines.map((l) => ctx.measureText(l).width)) + px * 1.2;
    const padY = px * 0.35;
    ctx.fillStyle = "rgba(0,0,0,0.6)";
    const r = px * 0.3;
    ctx.beginPath();
    ctx.roundRect(cx - w / 2, top - padY, w, lines.length * lineH + padY * 2, r);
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

/** Draws a title as it looks at timeline time t (entrance and fade included). */
export function drawTitleAt(ctx: CanvasRenderingContext2D, title: Title, width: number, height: number, t: number): void {
  const level = titleLevel(title, t);
  if (level <= 0) return;
  const { alpha, fx } = titleFx(title, t - title.start);
  drawTitle(ctx, title, width, height, level * alpha, fx);
}

/** A caption drawn with the project's caption style. */
export function drawCaption(ctx: CanvasRenderingContext2D, text: string, style: CaptionStyle, width: number, height: number): void {
  drawTitle(ctx, { ...style, text }, width, height, 1);
}

function canvasPng(width: number, height: number, paint: (ctx: CanvasRenderingContext2D) => void): string {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (ctx) paint(ctx);
  return canvas.toDataURL("image/png");
}

/** The pictures FFmpeg lays over the video, drawn in the page. */
export type Drawer = {
  title(t: Title, w: number, h: number): string;
  /** The entrance frames of an animated title (it then holds the last one). */
  frames(t: Title, w: number, h: number): string[];
  caption(text: string, style: CaptionStyle, w: number, h: number): string;
  blank(w: number, h: number): string;
};

export const canvasDrawer: Drawer = {
  title: (t, w, h) => canvasPng(w, h, (ctx) => drawTitle(ctx, t, w, h, 1)),
  frames: (t, w, h) => {
    const n = Math.max(1, Math.ceil(introLength(t) * FPS)) + 1;
    return Array.from({ length: n }, (_, k) =>
      canvasPng(w, h, (ctx) => {
        const { alpha, fx } = titleFx(t, k / FPS);
        drawTitle(ctx, t, w, h, alpha, fx);
      }),
    );
  },
  caption: (text, style, w, h) => canvasPng(w, h, (ctx) => drawCaption(ctx, text, style, w, h)),
  blank: (w, h) => canvasPng(w, h, () => {}),
};

/** CSS filter approximating FFmpeg's eq filter for the preview. */
export function cssFilter(c: Clip): string {
  const parts: string[] = [];
  if (Math.abs(c.brightness) > 0.001) parts.push(`brightness(${(1 + c.brightness * 1.6).toFixed(3)})`);
  if (Math.abs(c.contrast - 1) > 0.001) parts.push(`contrast(${c.contrast.toFixed(3)})`);
  if (Math.abs(c.saturation - 1) > 0.001) parts.push(`saturate(${c.saturation.toFixed(3)})`);
  return parts.join(" ") || "none";
}

/** Green-screen strength (0.05–0.6) → FFmpeg colorkey similarity. The preview uses
 *  the same number, so both cut out the same colours. */
export const keySimilarity = (strength: number) => Math.min(0.8, Math.max(0.01, strength));
export const KEY_BLEND = 0.08;

/** Makes pixels near `key` see-through, like FFmpeg's colorkey (similarity, blend). */
export function chromaKey(data: Uint8ClampedArray, key: string, similarity: number, blend = KEY_BLEND): void {
  const n = parseInt(key.replace("#", ""), 16);
  const kr = (n >> 16) & 255;
  const kg = (n >> 8) & 255;
  const kb = n & 255;
  const norm = 255 * 255 * 3;
  for (let i = 0; i < data.length; i += 4) {
    const dr = data[i] - kr;
    const dg = data[i + 1] - kg;
    const db = data[i + 2] - kb;
    const diff = Math.sqrt((dr * dr + dg * dg + db * db) / norm);
    if (diff < similarity) data[i + 3] = 0;
    else if (blend > 0 && diff < similarity + blend) data[i + 3] = Math.round((data[i + 3] * (diff - similarity)) / blend);
  }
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
    transition: Transition | null;
    motion: MotionKey[];
    look: number[] | null;
    lut: string | null;
  }[];
  overlays: { png_base64: string; frames: string[]; start: number; end: number; fade: number }[];
  music: {
    path: string;
    start: number;
    offset: number;
    length: number;
    volume: number;
    fade_in: number;
    fade_out: number;
    duck: [number, number][];
    duck_level: number;
  }[];
  layers: {
    path: string;
    kind: ClipKind;
    has_audio: boolean;
    start: number;
    offset: number;
    length: number;
    x: number;
    y: number;
    scale: number;
    opacity: number;
    key: string | null;
    key_similarity: number;
    volume: number;
    muted: boolean;
    fade: number;
    motion: PathKey[];
    blend: BlendMode | null;
  }[];
  captions: { blank_png: string; items: { png_base64: string; start: number; end: number }[] } | null;
};

export function buildRequest(p: Project, output: string, quality: Quality, draw: Drawer): RenderRequest {
  const { width, height } = outputSize(p.aspect, p.resolution);
  const total = totalLength(p.clips);
  const captions = p.captions.filter((c) => c.text.trim() && c.start < total && c.end > c.start);
  return {
    output,
    width,
    height,
    fps: FPS,
    quality,
    clips: p.clips.map((c, i) => ({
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
      transition: i > 0 && c.transition ? { kind: c.transition.kind, duration: c.transition.duration } : null,
      motion: byF(c.motion),
      look: LOOKS.find((l) => l.id === c.look)?.matrix ?? null,
      lut: c.lut?.path ?? null,
    })),
    overlays: p.titles
      .filter((t) => t.text.trim() && t.start < total)
      .map((t) => {
        const animated = (t.anim ?? "none") !== "none" && introLength(t) > 0;
        return {
          png_base64: animated ? "" : draw.title(t, width, height),
          frames: animated ? draw.frames(t, width, height) : [],
          start: t.start,
          end: Math.min(total, t.start + t.duration),
          fade: t.fade ? TITLE_FADE : 0,
        };
      }),
    music: p.music
      .filter((m) => m.start < total)
      .map((m) => ({
        path: m.path,
        start: m.start,
        offset: m.offset,
        length: m.length,
        volume: m.volume,
        fade_in: m.fadeIn,
        fade_out: m.fadeOut,
        duck: m.duck && !m.voice ? duckSpans(p.music, m) : [],
        duck_level: DUCK_LEVEL,
      })),
    layers: p.layers
      .filter((l) => l.start < total)
      .map((l) => ({
        path: l.path,
        kind: l.kind,
        has_audio: l.hasAudio,
        start: l.start,
        offset: l.offset,
        length: Math.min(l.length, total - l.start),
        x: l.x,
        y: l.y,
        scale: l.scale,
        opacity: l.opacity,
        key: l.key,
        key_similarity: keySimilarity(l.keyStrength),
        volume: l.volume,
        muted: l.muted,
        fade: l.fade ? LAYER_FADE : 0,
        motion: byF(l.motion).length >= 2 ? byF(l.motion) : [],
        blend: l.blend && l.blend !== "normal" ? l.blend : null,
      })),
    captions: captions.length
      ? {
          blank_png: draw.blank(width, height),
          items: captions.map((c) => ({ png_base64: draw.caption(c.text, p.captionStyle, width, height), start: c.start, end: Math.min(c.end, total) })),
        }
      : null,
  };
}

// ------------------------------------------------------------ colour LUTs

/** A 3D colour table from a .cube file: `data` holds R, G, B (0–1) with red changing fastest. */
export type Lut = { size: number; data: Float32Array; min: number[]; max: number[] };

export function parseCube(text: string): Lut {
  let size = 0;
  let min = [0, 0, 0];
  let max = [1, 1, 1];
  const values: number[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const parts = line.split(/\s+/);
    const head = parts[0].toUpperCase();
    if (head === "LUT_3D_SIZE") size = Number(parts[1]);
    else if (head === "DOMAIN_MIN") min = parts.slice(1, 4).map(Number);
    else if (head === "DOMAIN_MAX") max = parts.slice(1, 4).map(Number);
    else if (head === "TITLE" || head === "LUT_1D_SIZE" || /^[A-Z_]+$/.test(head)) {
      if (head === "LUT_1D_SIZE") throw new Error("1D LUTs are not supported; use a 3D .cube LUT.");
    } else if (parts.length >= 3) values.push(Number(parts[0]), Number(parts[1]), Number(parts[2]));
  }
  if (!(size >= 2 && size <= 128) || values.length !== size * size * size * 3 || values.some((v) => !Number.isFinite(v))) {
    throw new Error("This is not a 3D .cube LUT that GuroHub can read.");
  }
  return { size, data: Float32Array.from(values), min, max };
}

/** Applies a LUT to RGBA pixels (trilinear), as FFmpeg's lut3d does. */
export function applyLut(px: Uint8ClampedArray, lut: Lut): void {
  const { size, data, min, max } = lut;
  const n = size - 1;
  const s2 = size * size;
  const scale = [0, 1, 2].map((c) => n / (255 * (max[c] - min[c] || 1)));
  const off = [0, 1, 2].map((c) => min[c] * 255);
  for (let i = 0; i < px.length; i += 4) {
    const r = Math.min(n, Math.max(0, (px[i] - off[0]) * scale[0]));
    const g = Math.min(n, Math.max(0, (px[i + 1] - off[1]) * scale[1]));
    const b = Math.min(n, Math.max(0, (px[i + 2] - off[2]) * scale[2]));
    const r0 = Math.min(n - 1, r | 0);
    const g0 = Math.min(n - 1, g | 0);
    const b0 = Math.min(n - 1, b | 0);
    const fr = r - r0;
    const fg = g - g0;
    const fb = b - b0;
    for (let c = 0; c < 3; c++) {
      const at = (ri: number, gi: number, bi: number) => data[(ri + gi * size + bi * s2) * 3 + c];
      const c00 = at(r0, g0, b0) * (1 - fr) + at(r0 + 1, g0, b0) * fr;
      const c10 = at(r0, g0 + 1, b0) * (1 - fr) + at(r0 + 1, g0 + 1, b0) * fr;
      const c01 = at(r0, g0, b0 + 1) * (1 - fr) + at(r0 + 1, g0, b0 + 1) * fr;
      const c11 = at(r0, g0 + 1, b0 + 1) * (1 - fr) + at(r0 + 1, g0 + 1, b0 + 1) * fr;
      const v = (c00 * (1 - fg) + c10 * fg) * (1 - fb) + (c01 * (1 - fg) + c11 * fg) * fb;
      px[i + c] = v * 255;
    }
  }
}

// ------------------------------------------------------------ captions from speech

export type HeardSegment = { start_ms: number; end_ms: number; text: string; words?: { text: string; start_ms: number; end_ms: number }[] };

const MAX_CAPTION_CHARS = 64;

/** Breaks long recognised lines into caption-sized parts, using word times when there are some. */
export function captionParts(seg: HeardSegment): { text: string; start: number; end: number }[] {
  const text = seg.text.trim();
  if (!text) return [];
  const start = seg.start_ms / 1000;
  const end = seg.end_ms / 1000;
  if (text.length <= MAX_CAPTION_CHARS) return [{ text, start, end }];
  const words = seg.words?.filter((w) => w.text.trim()) ?? [];
  const out: { text: string; start: number; end: number }[] = [];
  if (words.length) {
    let cur: typeof words = [];
    const flush = () => {
      if (!cur.length) return;
      out.push({ text: cur.map((w) => w.text.trim()).join(" "), start: cur[0].start_ms / 1000, end: cur[cur.length - 1].end_ms / 1000 });
      cur = [];
    };
    for (const w of words) {
      const len = cur.reduce((s, x) => s + x.text.trim().length + 1, 0);
      if (cur.length && len + w.text.trim().length > MAX_CAPTION_CHARS) flush();
      cur.push(w);
    }
    flush();
    return out;
  }
  // No word times: split the words evenly over the segment's time.
  const all = text.split(/\s+/);
  const chunks: string[][] = [[]];
  for (const w of all) {
    const c = chunks[chunks.length - 1];
    if (c.length && c.join(" ").length + w.length + 1 > MAX_CAPTION_CHARS) chunks.push([w]);
    else c.push(w);
  }
  const per = (end - start) / all.length;
  let at = start;
  for (const c of chunks) {
    out.push({ text: c.join(" "), start: at, end: at + per * c.length });
    at += per * c.length;
  }
  return out;
}

/** Places what was heard in a file onto the timeline: `from` is where the used part
 *  of the file starts on the timeline, [a, b) the used part of the file (seconds),
 *  `speed` how fast it plays. Parts outside the used part are left out. */
export function placeCaptions(heard: HeardSegment[], from: number, a: number, b: number, speed: number, until: number): Caption[] {
  const out: Caption[] = [];
  for (const seg of heard) {
    for (const part of captionParts(seg)) {
      const s = Math.max(part.start, a);
      const e = Math.min(part.end, b);
      if (e - s < 0.25) continue;
      const start = from + (s - a) / speed;
      const end = Math.min(until, from + (e - a) / speed);
      if (end - start >= 0.25) out.push({ id: newId("cap"), text: part.text, start, end });
    }
  }
  return out;
}

/** Sorts captions and stops each one where the next begins. */
export function tidyCaptions(list: Caption[]): Caption[] {
  const sorted = [...list].sort((x, y) => x.start - y.start);
  return sorted
    .map((c, i) => ({ ...c, end: i + 1 < sorted.length ? Math.min(c.end, sorted[i + 1].start) : c.end }))
    .filter((c) => c.end - c.start >= 0.2);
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
  const list = <T>(v: unknown): T[] => (Array.isArray(v) ? (v.filter((x) => x && typeof x === "object") as T[]) : []);
  return {
    ...p,
    clips: list<Clip>(p.clips).filter((c) => typeof c.path === "string"),
    titles: list<Title>(p.titles),
    music: list<Music>(p.music),
    layers: list<Layer>(p.layers).filter((l) => typeof l.path === "string"),
    captions: list<Caption>(p.captions),
    captionStyle: { ...defaultCaptionStyle(), ...(p.captionStyle && typeof p.captionStyle === "object" ? p.captionStyle : {}) },
  };
}
