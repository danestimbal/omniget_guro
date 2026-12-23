import { describe, expect, it } from "vitest";
import {
  LOOKS,
  applyLut,
  keyed,
  layerPos,
  parseCube,
  setKey,
  svgMatrix,
  viewAt,
  viewTransform,
  buildRequest,
  captionParts,
  chromaKey,
  duckSpans,
  introLength,
  layerLevel,
  placeCaptions,
  tidyCaptions,
  titleFx,
  transitionAt,
  transitionLengths,
  type Drawer,
  type Layer,
  type Music,
  clampClip,
  clipLength,
  emptyProject,
  fadeLevel,
  move,
  musicLevel,
  outputSize,
  segmentAt,
  segments,
  sourceTime,
  splitAt,
  timecode,
  titleLevel,
  totalLength,
  upgradeProject,
  type Clip,
  type Title,
} from "./video-editor";

const clip = (over: Partial<Clip> = {}): Clip => ({
  id: "c1",
  kind: "video",
  path: "C:/v.mp4",
  name: "v.mp4",
  source: 20,
  width: 1920,
  height: 1080,
  hasAudio: true,
  start: 0,
  end: 10,
  speed: 1,
  volume: 1,
  muted: false,
  brightness: 0,
  contrast: 1,
  saturation: 1,
  fadeIn: 0,
  fadeOut: 0,
  ...over,
});

const draw: Drawer = {
  title: () => "PNG",
  frames: () => ["F0", "F1"],
  caption: (text) => `CAP ${text}`,
  blank: () => "BLANK",
};

describe("video editor timeline", () => {
  it("sizes the output by aspect", () => {
    expect(outputSize("16:9", 1080)).toEqual({ width: 1920, height: 1080 });
    expect(outputSize("9:16", 1080)).toEqual({ width: 1080, height: 1920 });
    expect(outputSize("1:1", 720)).toEqual({ width: 720, height: 720 });
    expect(outputSize("4:3", 720)).toEqual({ width: 960, height: 720 });
  });

  it("counts speed in clip length", () => {
    expect(clipLength(clip({ speed: 2 }))).toBe(5);
    expect(clipLength(clip({ kind: "image", start: 0, end: 4, speed: 2 }))).toBe(4);
    expect(totalLength([clip(), clip({ id: "c2", start: 2, end: 6 })])).toBe(14);
  });

  it("finds the clip and source time under the playhead", () => {
    const segs = segments([clip(), clip({ id: "c2", start: 5, end: 9, speed: 2 })]);
    const s = segmentAt(segs, 11)!;
    expect(s.clip.id).toBe("c2");
    expect(sourceTime(s, 11)).toBe(7);
    expect(segmentAt(segs, 99)!.clip.id).toBe("c2");
  });

  it("splits a clip at the playhead", () => {
    const out = splitAt([clip({ fadeIn: 1, fadeOut: 1 })], 4)!;
    expect(out).toHaveLength(2);
    expect(out[0]).toMatchObject({ start: 0, end: 4, fadeIn: 1, fadeOut: 0 });
    expect(out[1]).toMatchObject({ start: 4, end: 10, fadeIn: 0, fadeOut: 1 });
    expect(out[1].id).not.toBe(out[0].id);
    expect(splitAt([clip()], 0.1)).toBeNull();
    const fast = splitAt([clip({ speed: 2 })], 2)!;
    expect(fast[0].end).toBe(4);
  });

  it("keeps trims inside the file", () => {
    expect(clampClip(clip({ start: -3, end: 50 }))).toMatchObject({ start: 0, end: 20 });
    expect(clampClip(clip({ start: 8, end: 8 })).end).toBeCloseTo(8.2);
    expect(clampClip(clip({ kind: "image", start: 3, end: 2 }))).toMatchObject({ start: 0, end: 0.2 });
  });

  it("reorders", () => {
    expect(move(["a", "b", "c"], 0, 2)).toEqual(["b", "c", "a"]);
    expect(move(["a", "b", "c"], 2, 0)).toEqual(["c", "a", "b"]);
  });

  it("fades clips, titles and music", () => {
    const seg = segments([clip({ fadeIn: 2, fadeOut: 2 })])[0];
    expect(fadeLevel(seg, 1)).toBe(0.5);
    expect(fadeLevel(seg, 5)).toBe(1);
    expect(fadeLevel(seg, 9)).toBe(0.5);
    const title = { start: 2, duration: 3, fade: true } as Title;
    expect(titleLevel(title, 1)).toBe(0);
    expect(titleLevel(title, 2.2)).toBeCloseTo(0.5);
    expect(titleLevel(title, 3.5)).toBe(1);
    const m = { start: 1, length: 10, volume: 0.5, fadeIn: 2, fadeOut: 0, offset: 0 } as never;
    expect(musicLevel(m, 2)).toBe(0.25);
    expect(musicLevel(m, 20)).toBe(0);
  });

  it("builds the render request with titles cut to the video", () => {
    const p = emptyProject();
    p.clips = [clip({ end: 6 })];
    p.titles = [
      { id: "t", text: "Hello", start: 4, duration: 5, position: "center", size: 8, color: "#fff", style: "shadow", font: "sans", fade: true },
      { id: "u", text: "  ", start: 0, duration: 2, position: "top", size: 8, color: "#fff", style: "shadow", font: "sans", fade: false },
      { id: "v", text: "Late", start: 7, duration: 2, position: "top", size: 8, color: "#fff", style: "shadow", font: "sans", fade: false },
    ];
    const r = buildRequest(p, "C:/out.mp4", "fast", draw);
    expect(r.width).toBe(1920);
    expect(r.overlays).toEqual([{ png_base64: "PNG", frames: [], start: 4, end: 6, fade: 0.4 }]);
    expect(r.clips[0]).toMatchObject({ has_audio: true, fade_in: 0, transition: null });
    expect(r.captions).toBeNull();
  });

  it("overlaps clips by their transitions, like the renderer", () => {
    const clips = [
      clip({ end: 4, transition: { kind: "fade", duration: 1 } }),
      clip({ id: "c2", kind: "image", start: 0, end: 2, transition: { kind: "fade", duration: 1.5 } }),
      clip({ id: "c3", end: 10, transition: { kind: "wipeleft", duration: 0.5 } }),
    ];
    expect(transitionLengths(clips)).toEqual([0, 0.9, 0.5]);
    const segs = segments(clips);
    expect(segs.map((x) => x.from)).toEqual([0, 3.1, 4.6]);
    expect(totalLength(clips)).toBeCloseTo(14.6);
    expect(segmentAt(segs, 3.5)?.index).toBe(1);
    const tr = transitionAt(segs, 3.55);
    expect(tr?.out.index).toBe(0);
    expect(tr?.p).toBeCloseTo(0.5);
    expect(transitionAt(segs, 4.2)).toBeNull();
    // Splitting keeps the transition on the first part only.
    const split = splitAt(clips, 8)!;
    expect(split[2].transition?.kind).toBe("wipeleft");
    expect(split[3].transition).toBeNull();
  });

  it("animates titles in and fades only their end", () => {
    const t = { text: "Hello class", start: 1, duration: 4, fade: true, anim: "slide" } as Title;
    expect(introLength(t)).toBe(0.6);
    expect(titleLevel(t, 1.01)).toBe(1);
    expect(titleFx(t, 0).alpha).toBe(0);
    expect(titleFx(t, 0.6).fx.dy).toBe(0);
    const typed = { ...t, anim: "type" } as Title;
    expect(titleFx(typed, introLength(typed) / 2).fx.chars).toBe(5);
    const p = emptyProject();
    p.clips = [clip()];
    p.titles = [{ ...t, id: "t", position: "center", size: 8, color: "#fff", style: "shadow", font: "sans" }];
    const r = buildRequest(p, "C:/o.mp4", "fast", draw);
    expect(r.overlays[0]).toMatchObject({ png_base64: "", frames: ["F0", "F1"] });
  });

  it("lowers music under voice-overs", () => {
    const song = { id: "m", start: 0, length: 20, volume: 1, fadeIn: 0, fadeOut: 0, offset: 0, duck: true } as Music;
    const voice = { id: "v", start: 5, length: 3, volume: 1, fadeIn: 0, fadeOut: 0, offset: 0, voice: true } as Music;
    const spans = duckSpans([song, voice], song);
    expect(spans).toEqual([[5, 8]]);
    expect(musicLevel(song, 6, spans)).toBe(0.3);
    expect(musicLevel(song, 9, spans)).toBe(1);
    expect(musicLevel(voice, 6, duckSpans([song, voice], voice))).toBe(1);
    const p = emptyProject();
    p.clips = [clip()];
    p.music = [song, voice];
    const r = buildRequest(p, "C:/o.mp4", "fast", draw);
    expect(r.music[0].duck).toEqual([[5, 8]]);
    expect(r.music[1].duck).toEqual([]);
  });

  it("shows layers with fades and sends them cut to the video", () => {
    const l = { id: "l", start: 2, length: 20, opacity: 0.8, fade: true, keyStrength: 0.3, key: "#00ff00" } as Layer;
    expect(layerLevel(l, 1)).toBe(0);
    expect(layerLevel(l, 2.25)).toBeCloseTo(0.4);
    expect(layerLevel(l, 5)).toBeCloseTo(0.8);
    expect(layerLevel(l, 11.9, 12)).toBeCloseTo(0.16);
    const p = emptyProject();
    p.clips = [clip()];
    p.layers = [{ ...l, kind: "image", path: "C:/logo.png", x: 0.9, y: 0.1, scale: 0.2, volume: 1, muted: false, hasAudio: false, offset: 0 } as Layer];
    const r = buildRequest(p, "C:/o.mp4", "fast", draw);
    expect(r.layers[0]).toMatchObject({ length: 8, key: "#00ff00", key_similarity: 0.3, fade: 0.5 });
  });

  it("keys out a colour like FFmpeg's colorkey", () => {
    const px = new Uint8ClampedArray([0, 255, 0, 255, 255, 0, 0, 255, 40, 220, 40, 255]);
    chromaKey(px, "#00ff00", 0.2);
    expect(px[3]).toBe(0);
    expect(px[7]).toBe(255);
    expect(px[11]).toBe(0);
  });

  it("turns speech into captions on the timeline", () => {
    const heard = [
      { start_ms: 0, end_ms: 2000, text: "Good morning class." },
      { start_ms: 3000, end_ms: 9000, text: "Today we will learn about the water cycle and why rain falls from the clouds above us." },
    ];
    expect(captionParts(heard[1]).length).toBe(2);
    // The file's 1–7 s part plays at 2× from 10 s on the timeline.
    const caps = placeCaptions(heard, 10, 1, 7, 2, 13);
    expect(caps[0]).toMatchObject({ text: "Good morning class.", start: 10, end: 10.5 });
    expect(caps.every((c) => c.end <= 13)).toBe(true);
    const tidy = tidyCaptions([
      { id: "b", text: "b", start: 2, end: 5 },
      { id: "a", text: "a", start: 0, end: 3 },
    ]);
    expect(tidy.map((c) => [c.start, c.end])).toEqual([
      [0, 2],
      [2, 5],
    ]);
    const p = emptyProject();
    p.clips = [clip()];
    p.captions = tidy;
    const r = buildRequest(p, "C:/o.mp4", "fast", draw);
    expect(r.captions).toEqual({ blank_png: "BLANK", items: [{ png_base64: "CAP a", start: 0, end: 2 }, { png_base64: "CAP b", start: 2, end: 5 }] });
  });

  it("eases between keyframes like the renderer", () => {
    const keys: [number, number][] = [
      [0, 1],
      [2, 1.5],
    ];
    expect(keyed(keys, -1)).toBe(1);
    expect(keyed(keys, 1)).toBe(1.25);
    expect(keyed(keys, 0.5)).toBeCloseTo(1 + 0.5 * 0.15625);
    expect(keyed(keys, 9)).toBe(1.5);
    // Pan and zoom: shares of the clip, centre kept inside the frame.
    const motion = [
      { f: 1, zoom: 2, x: 0.9, y: 0.5 },
      { f: 0, zoom: 1, x: 0.5, y: 0.5 },
    ];
    expect(viewAt(motion, 0, 4)).toEqual({ zoom: 1, x: 0.5, y: 0.5 });
    expect(viewAt(motion, 4, 4)).toEqual({ zoom: 2, x: 0.75, y: 0.5 });
    expect(viewTransform({ zoom: 2, x: 0.75, y: 0.5 })).toBe("scale(2.0000) translate(-50.000%, -25.000%)");
    expect(viewTransform({ zoom: 1, x: 0.5, y: 0.5 })).toBe("");
    const put = setKey(motion, { f: 0.995, zoom: 3, x: 0.5, y: 0.5 });
    expect(put.keys.map((k) => k.f)).toEqual([0, 0.995]);
    expect(put.index).toBe(1);
  });

  it("moves overlays along a path and sends looks, LUTs and blends", () => {
    const l = { start: 2, length: 4, x: 0.1, y: 0.1, motion: [{ f: 0, x: 0.2, y: 0.5 }, { f: 1, x: 0.8, y: 0.5 }] } as Layer;
    expect(layerPos(l, 1, 10)).toEqual({ x: 0.2, y: 0.5 });
    expect(layerPos(l, 4, 10).x).toBeCloseTo(0.5);
    // The overlay is cut at the video's end, so the path is too.
    expect(layerPos(l, 4, 4).x).toBeCloseTo(0.8);
    expect(layerPos({ ...l, motion: [l.motion![0]] }, 4, 10)).toEqual({ x: 0.1, y: 0.1 });
    const p = emptyProject();
    p.clips = [clip({ look: "sepia", lut: { path: "C:/film.cube", name: "film" }, motion: [{ f: 1, zoom: 1.2, x: 0.5, y: 0.5 }, { f: 0, zoom: 1, x: 0.5, y: 0.5 }] })];
    p.layers = [{ ...l, id: "l", kind: "image", path: "C:/logo.png", scale: 0.2, opacity: 1, key: null, keyStrength: 0.3, volume: 1, muted: true, fade: false, hasAudio: false, offset: 0, blend: "screen" } as Layer];
    const r = buildRequest(p, "C:/o.mp4", "fast", draw);
    expect(r.clips[0].look).toEqual(LOOKS.find((x) => x.id === "sepia")!.matrix);
    expect(r.clips[0].lut).toBe("C:/film.cube");
    expect(r.clips[0].motion.map((k) => k.f)).toEqual([0, 1]);
    expect(r.layers[0]).toMatchObject({ blend: "screen" });
    expect(r.layers[0].motion).toHaveLength(2);
    expect(svgMatrix([1, 2, 3, 4, 5, 6, 7, 8, 9])).toBe("1 2 3 0 0 4 5 6 0 0 7 8 9 0 0 0 0 0 1 0");
  });

  it("reads and applies a .cube LUT", () => {
    const cube = "TITLE \"invert\"\nLUT_3D_SIZE 2\n1 1 1\n0 1 1\n1 0 1\n0 0 1\n1 1 0\n0 1 0\n1 0 0\n0 0 0\n";
    const lut = parseCube(cube);
    expect(lut.size).toBe(2);
    const px = new Uint8ClampedArray([255, 0, 128, 255]);
    applyLut(px, lut);
    expect([px[0], px[1], px[2], px[3]]).toEqual([0, 255, 127, 255]);
    expect(() => parseCube("LUT_1D_SIZE 4\n0 0 0")).toThrow();
    expect(() => parseCube("LUT_3D_SIZE 2\n0 0 0")).toThrow();
  });

  it("formats time and loads old projects", () => {
    expect(timecode(75.44)).toBe("1:15.4");
    expect(timecode(5, false)).toBe("0:05");
    expect(upgradeProject(null).clips).toEqual([]);
    expect(upgradeProject({ clips: [null, clip()] }).clips).toHaveLength(1);
    const old = upgradeProject({ clips: [clip()], titles: [], music: [] });
    expect(old.layers).toEqual([]);
    expect(old.captionStyle.position).toBe("bottom");
  });
});
