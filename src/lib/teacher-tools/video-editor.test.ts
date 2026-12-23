import { describe, expect, it } from "vitest";
import {
  buildRequest,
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
    const r = buildRequest(p, "C:/out.mp4", "fast", () => "data:image/png;base64,AAA");
    expect(r.width).toBe(1920);
    expect(r.overlays).toEqual([{ png_base64: "data:image/png;base64,AAA", start: 4, end: 6, fade: 0.4 }]);
    expect(r.clips[0]).toMatchObject({ has_audio: true, fade_in: 0 });
  });

  it("formats time and loads old projects", () => {
    expect(timecode(75.44)).toBe("1:15.4");
    expect(timecode(5, false)).toBe("0:05");
    expect(upgradeProject(null).clips).toEqual([]);
    expect(upgradeProject({ clips: [null, clip()] }).clips).toHaveLength(1);
  });
});
