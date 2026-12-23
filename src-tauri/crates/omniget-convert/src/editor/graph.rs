//! Turns an edit into FFmpeg input arguments and one filter graph.

use std::path::{Path, PathBuf};

use super::{ClipKind, EditClip, EditRequest};

pub const MIN_SPEED: f64 = 0.25;
pub const MAX_SPEED: f64 = 4.0;
const MIN_PART: f64 = 0.05;
const MAX_TOTAL: f64 = 4.0 * 3600.0;
const MAX_TRANSITION: f64 = 5.0;

/// The transitions the editor offers, by their FFmpeg xfade names.
pub const TRANSITIONS: &[&str] = &[
    "fade",
    "fadeblack",
    "fadewhite",
    "wipeleft",
    "wiperight",
    "slideleft",
    "slideright",
    "circleopen",
];

/// The files the job wrote for the app-drawn pictures.
#[derive(Debug, Clone)]
pub enum OverlayInput {
    Still(PathBuf),
    /// An image sequence (`title-0-%03d.png`) with `count` frames.
    Frames { pattern: PathBuf, count: usize },
}

#[derive(Debug, Clone, Default)]
pub struct Files {
    pub overlays: Vec<OverlayInput>,
    /// An ffconcat list of caption frames.
    pub captions: Option<PathBuf>,
}

#[derive(Debug, Clone)]
pub struct Graph {
    /// Arguments that open every input, in order (`-ss … -i file`, …).
    pub inputs: Vec<String>,
    pub filter: String,
    pub video_label: String,
    pub audio_label: String,
    pub total_secs: f64,
}

fn n(v: f64) -> String {
    let s = format!("{v:.3}");
    let s = s.trim_end_matches('0').trim_end_matches('.');
    if s.is_empty() || s == "-0" {
        "0".to_string()
    } else {
        s.to_string()
    }
}

/// How long a clip lasts on its own, in seconds.
pub fn clip_seconds(c: &EditClip) -> f64 {
    let len = (c.end - c.start).max(0.0);
    match c.kind {
        ClipKind::Image => len,
        ClipKind::Video => len / speed_of(c),
    }
}

fn speed_of(c: &EditClip) -> f64 {
    if c.speed.is_finite() {
        c.speed.clamp(MIN_SPEED, MAX_SPEED)
    } else {
        1.0
    }
}

/// How long each clip's incoming transition really is (0 for none and for the first
/// clip). It may take at most 45% of either clip, so a clip with transitions on both
/// ends still shows on its own for a moment. The app uses the same rule.
pub fn transition_lengths(clips: &[EditClip]) -> Vec<f64> {
    let lens: Vec<f64> = clips.iter().map(clip_seconds).collect();
    clips
        .iter()
        .enumerate()
        .map(|(i, c)| {
            let Some(t) = c.transition.as_ref().filter(|_| i > 0) else {
                return 0.0;
            };
            if !TRANSITIONS.contains(&t.kind.as_str()) || !(t.duration >= 0.1) {
                return 0.0;
            }
            let d = t.duration.min(MAX_TRANSITION).min(lens[i - 1] * 0.45).min(lens[i] * 0.45);
            if d >= 0.1 {
                (d * 1000.0).round() / 1000.0
            } else {
                0.0
            }
        })
        .collect()
}

/// Where each clip starts on the timeline, and the total length.
pub fn clip_starts(clips: &[EditClip]) -> (Vec<f64>, f64) {
    let trans = transition_lengths(clips);
    let mut starts = Vec::with_capacity(clips.len());
    let mut end = 0.0f64;
    for (i, c) in clips.iter().enumerate() {
        let start = (end - trans[i]).max(0.0);
        starts.push(start);
        end = start + clip_seconds(c);
    }
    (starts, end)
}

/// atempo takes 0.5–2.0 per step, so larger changes are chained.
pub fn atempo_chain(speed: f64) -> String {
    let mut left = speed;
    let mut parts = Vec::new();
    while left > 2.0 + 1e-9 {
        parts.push("atempo=2".to_string());
        left /= 2.0;
    }
    while left < 0.5 - 1e-9 {
        parts.push("atempo=0.5".to_string());
        left /= 0.5;
    }
    if (left - 1.0).abs() > 1e-6 {
        parts.push(format!("atempo={}", n(left)));
    }
    parts.join(",")
}

fn fades(d: f64, fade_in: f64, fade_out: f64, video: bool) -> String {
    let name = if video { "fade" } else { "afade" };
    let mut s = String::new();
    let fi = fade_in.max(0.0).min(d / 2.0);
    let fo = fade_out.max(0.0).min(d / 2.0);
    if fi >= 0.05 {
        s.push_str(&format!(",{name}=t=in:st=0:d={}", n(fi)));
    }
    if fo >= 0.05 {
        s.push_str(&format!(",{name}=t=out:st={}:d={}", n(d - fo), n(fo)));
    }
    s
}

/// "#00ff00" → "0x00FF00"
fn hex(color: &str) -> Option<String> {
    crate::studio::graph::valid_hex(color)
}

pub fn build(req: &EditRequest, files: &Files) -> Result<Graph, String> {
    if req.clips.is_empty() {
        return Err("Add at least one video or photo to the timeline.".into());
    }
    let (w, h) = (req.width.max(2) & !1, req.height.max(2) & !1);
    let fps = req.fps.clamp(10, 60);
    let mut inputs: Vec<String> = Vec::new();
    let mut parts: Vec<String> = Vec::new();
    let mut idx = 0usize;

    for (i, c) in req.clips.iter().enumerate() {
        if !Path::new(&c.path).is_file() {
            return Err(format!(
                "Clip {} is missing: {}. It may have been moved or deleted.",
                i + 1,
                c.path
            ));
        }
        let d = clip_seconds(c);
        if !(d.is_finite() && d >= MIN_PART) {
            return Err(format!("Clip {} is too short. Make it longer or delete it.", i + 1));
        }
    }
    let (starts, total) = clip_starts(&req.clips);
    let trans = transition_lengths(&req.clips);
    if total > MAX_TOTAL {
        return Err("The video is longer than 4 hours. Make it shorter.".into());
    }

    // ---- main track: each clip normalised to one size, rate and sound format
    for (i, c) in req.clips.iter().enumerate() {
        let d = clip_seconds(c);
        let len = (c.end - c.start).max(MIN_PART);
        match c.kind {
            ClipKind::Video => inputs.extend([
                "-ss".into(),
                n(c.start.max(0.0)),
                "-t".into(),
                n(len),
                "-i".into(),
                c.path.clone(),
            ]),
            ClipKind::Image => inputs.extend([
                "-loop".into(),
                "1".into(),
                "-framerate".into(),
                fps.to_string(),
                "-t".into(),
                n(len),
                "-i".into(),
                c.path.clone(),
            ]),
        }
        let speed = if c.kind == ClipKind::Video { speed_of(c) } else { 1.0 };
        let pts = if (speed - 1.0).abs() > 1e-6 {
            format!("(PTS-STARTPTS)/{}", n(speed))
        } else {
            "PTS-STARTPTS".to_string()
        };
        let mut look = String::new();
        let b = c.brightness.clamp(-1.0, 1.0);
        let ct = c.contrast.clamp(0.0, 2.0);
        let sat = c.saturation.clamp(0.0, 3.0);
        if b.abs() > 1e-3 || (ct - 1.0).abs() > 1e-3 || (sat - 1.0).abs() > 1e-3 {
            look = format!(",eq=brightness={}:contrast={}:saturation={}", n(b), n(ct), n(sat));
        }
        parts.push(format!(
            "[{idx}:v]setpts={pts},fps={fps},scale={w}:{h}:force_original_aspect_ratio=decrease,pad={w}:{h}:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1,format=yuv420p,trim=duration={d},setpts=PTS-STARTPTS{look}{fade}[v{i}]",
            d = n(d),
            fade = fades(d, c.fade_in, c.fade_out, true),
        ));
        let vol = if c.volume.is_finite() { c.volume.clamp(0.0, 4.0) } else { 1.0 };
        if c.kind == ClipKind::Video && c.has_audio && !c.muted && vol > 0.0 {
            let tempo = atempo_chain(speed);
            let tempo = if tempo.is_empty() { String::new() } else { format!(",{tempo}") };
            let volume = if (vol - 1.0).abs() > 1e-3 { format!(",volume={}", n(vol)) } else { String::new() };
            parts.push(format!(
                "[{idx}:a]asetpts=PTS-STARTPTS{tempo},aformat=sample_rates=48000:channel_layouts=stereo{volume},apad,atrim=duration={d},asetpts=PTS-STARTPTS{fade}[a{i}]",
                d = n(d),
                fade = fades(d, c.fade_in, c.fade_out, false),
            ));
        } else {
            parts.push(format!("anullsrc=r=48000:cl=stereo,atrim=duration={}[a{i}]", n(d)));
        }
        idx += 1;
    }

    // ---- join the clips, with a transition where one is set
    let (mut video, mut audio) = ("v0".to_string(), "a0".to_string());
    for (i, c) in req.clips.iter().enumerate().skip(1) {
        let (nv, na) = (format!("jv{i}"), format!("ja{i}"));
        if trans[i] > 0.0 {
            let kind = c.transition.as_ref().map(|t| t.kind.as_str()).unwrap_or("fade");
            parts.push(format!(
                "[{video}][v{i}]xfade=transition={kind}:duration={}:offset={}[{nv}]",
                n(trans[i]),
                n(starts[i])
            ));
            parts.push(format!("[{audio}][a{i}]acrossfade=d={}[{na}]", n(trans[i])));
        } else {
            parts.push(format!("[{video}][v{i}]concat=n=2:v=1:a=0[{nv}]"));
            parts.push(format!("[{audio}][a{i}]concat=n=2:v=0:a=1[{na}]"));
        }
        video = nv;
        audio = na;
    }

    // ---- layers: picture-in-picture, logos, green screen
    let mut mixed: Vec<String> = Vec::new();
    for (j, l) in req.layers.iter().enumerate() {
        if !Path::new(&l.path).is_file() {
            return Err(format!("An overlay file is missing: {}.", l.path));
        }
        let start = l.start.max(0.0);
        let len = l.length.min(total - start);
        if !(len.is_finite() && len >= MIN_PART) {
            continue;
        }
        match l.kind {
            ClipKind::Video => inputs.extend([
                "-ss".into(),
                n(l.offset.max(0.0)),
                "-t".into(),
                n(len),
                "-i".into(),
                l.path.clone(),
            ]),
            ClipKind::Image => inputs.extend([
                "-loop".into(),
                "1".into(),
                "-framerate".into(),
                fps.to_string(),
                "-t".into(),
                n(len),
                "-i".into(),
                l.path.clone(),
            ]),
        }
        let lw = ((l.scale.clamp(0.02, 1.0) * w as f64).round() as u32).max(2) & !1;
        let mut chain = format!("[{idx}:v]setpts=PTS-STARTPTS,fps={fps},scale={lw}:-2,format=rgba");
        if let Some(key) = l.key.as_deref().and_then(hex) {
            chain.push_str(&format!(
                ",colorkey={key}:{}:0.08",
                n(l.key_similarity.clamp(0.01, 0.8))
            ));
        }
        let op = l.opacity.clamp(0.0, 1.0);
        if op < 0.999 {
            chain.push_str(&format!(",colorchannelmixer=aa={}", n(op)));
        }
        let f = l.fade.max(0.0).min(len / 2.0);
        if f >= 0.05 {
            chain.push_str(&format!(
                ",fade=t=in:st=0:d={f}:alpha=1,fade=t=out:st={o}:d={f}:alpha=1",
                f = n(f),
                o = n(len - f)
            ));
        }
        chain.push_str(&format!(",setpts=PTS-STARTPTS+{}/TB[l{j}]", n(start)));
        parts.push(chain);
        let cx = (l.x.clamp(0.0, 1.0) * w as f64).round();
        let cy = (l.y.clamp(0.0, 1.0) * h as f64).round();
        parts.push(format!(
            "[{video}][l{j}]overlay=x={cx}-overlay_w/2:y={cy}-overlay_h/2:eof_action=pass:enable='between(t,{s},{e})'[lv{j}]",
            s = n(start),
            e = n(start + len)
        ));
        video = format!("lv{j}");
        let vol = l.volume.clamp(0.0, 4.0);
        if l.kind == ClipKind::Video && l.has_audio && !l.muted && vol > 0.0 {
            let delay = (start * 1000.0).round() as u64;
            parts.push(format!(
                "[{idx}:a]asetpts=PTS-STARTPTS,aformat=sample_rates=48000:channel_layouts=stereo,volume={}{fade},adelay={delay}:all=1[la{j}]",
                n(vol),
                fade = fades(len, l.fade, l.fade, false),
            ));
            mixed.push(format!("[la{j}]"));
        }
        idx += 1;
    }

    // ---- titles (app-drawn PNGs; animated ones as a short image sequence)
    for (j, (o, input)) in req.overlays.iter().zip(&files.overlays).enumerate() {
        let start = o.start.max(0.0);
        let end = o.end.min(total);
        if end - start < MIN_PART {
            continue;
        }
        let len = end - start;
        let f = o.fade.max(0.0).min(len / 2.0);
        let (source, fade_in) = match input {
            OverlayInput::Still(file) => {
                inputs.extend([
                    "-loop".into(),
                    "1".into(),
                    "-framerate".into(),
                    fps.to_string(),
                    "-t".into(),
                    n(len),
                    "-i".into(),
                    file.to_string_lossy().into_owned(),
                ]);
                (format!("[{idx}:v]format=rgba"), true)
            }
            OverlayInput::Frames { pattern, count } => {
                inputs.extend([
                    "-framerate".into(),
                    fps.to_string(),
                    "-i".into(),
                    pattern.to_string_lossy().into_owned(),
                ]);
                let hold = (len - *count as f64 / fps as f64).max(0.0);
                (
                    format!("[{idx}:v]format=rgba,tpad=stop_mode=clone:stop_duration={}", n(hold)),
                    false,
                )
            }
        };
        let mut fade = String::new();
        if f >= 0.05 {
            if fade_in {
                fade.push_str(&format!(",fade=t=in:st={}:d={}:alpha=1", n(start), n(f)));
            }
            fade.push_str(&format!(",fade=t=out:st={}:d={}:alpha=1", n(end - f), n(f)));
        }
        parts.push(format!(
            "{source},scale={w}:{h},setpts=PTS-STARTPTS+{s}/TB{fade}[o{j}]",
            s = n(start)
        ));
        parts.push(format!(
            "[{video}][o{j}]overlay=0:0:eof_action=pass:enable='between(t,{s},{e})'[w{j}]",
            s = n(start),
            e = n(end)
        ));
        video = format!("w{j}");
        idx += 1;
    }

    // ---- captions: one input that changes picture at each line
    if let Some(list) = &files.captions {
        inputs.extend([
            "-f".into(),
            "concat".into(),
            "-safe".into(),
            "0".into(),
            "-i".into(),
            list.to_string_lossy().into_owned(),
        ]);
        parts.push(format!("[{idx}:v]format=rgba,scale={w}:{h},fps={fps},setpts=PTS-STARTPTS[cap]"));
        parts.push(format!("[{video}][cap]overlay=0:0:eof_action=pass[capv]"));
        video = "capv".to_string();
        idx += 1;
    }

    // ---- music and voice-overs
    for (j, m) in req.music.iter().enumerate() {
        if !Path::new(&m.path).is_file() {
            return Err(format!("A sound file is missing: {}.", m.path));
        }
        let start = m.start.max(0.0);
        let len = m.length.min(total - start);
        if !(len.is_finite() && len >= MIN_PART) {
            continue;
        }
        inputs.extend([
            "-ss".into(),
            n(m.offset.max(0.0)),
            "-t".into(),
            n(len),
            "-i".into(),
            m.path.clone(),
        ]);
        let vol = if m.volume.is_finite() { m.volume.clamp(0.0, 4.0) } else { 1.0 };
        let delay = (start * 1000.0).round() as u64;
        let spans: Vec<String> = m
            .duck
            .iter()
            .filter(|[a, b]| b - a >= MIN_PART)
            .take(200)
            .map(|[a, b]| format!("between(t,{},{})", n(*a), n(*b)))
            .collect();
        let duck = if spans.is_empty() {
            String::new()
        } else {
            format!(
                ",volume={}:enable='{}'",
                n(m.duck_level.clamp(0.0, 1.0)),
                spans.join("+")
            )
        };
        parts.push(format!(
            "[{idx}:a]asetpts=PTS-STARTPTS,aformat=sample_rates=48000:channel_layouts=stereo,volume={}{fade},adelay={delay}:all=1{duck}[m{j}]",
            n(vol),
            fade = fades(len, m.fade_in, m.fade_out, false),
        ));
        mixed.push(format!("[m{j}]"));
        idx += 1;
    }
    if !mixed.is_empty() {
        parts.push(format!(
            "[{audio}]{}amix=inputs={}:duration=first:dropout_transition=0:normalize=0[amix]",
            mixed.join(""),
            mixed.len() + 1
        ));
        audio = "amix".to_string();
    }

    Ok(Graph {
        inputs,
        filter: parts.join(";"),
        video_label: format!("[{video}]"),
        audio_label: format!("[{audio}]"),
        total_secs: total,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::editor::{EditLayer, EditMusic, EditOverlay, Quality, Transition};

    pub(crate) fn clip(path: &str, kind: ClipKind, start: f64, end: f64) -> EditClip {
        EditClip {
            path: path.into(),
            kind,
            has_audio: kind == ClipKind::Video,
            start,
            end,
            speed: 1.0,
            volume: 1.0,
            muted: false,
            brightness: 0.0,
            contrast: 1.0,
            saturation: 1.0,
            fade_in: 0.0,
            fade_out: 0.0,
            transition: None,
        }
    }

    fn req(clips: Vec<EditClip>) -> EditRequest {
        EditRequest {
            output: "out.mp4".into(),
            width: 1280,
            height: 720,
            fps: 30,
            quality: Quality::Fast,
            clips,
            overlays: vec![],
            music: vec![],
            layers: vec![],
            captions: None,
        }
    }

    #[test]
    fn speed_changes_chain_atempo() {
        assert_eq!(atempo_chain(1.0), "");
        assert_eq!(atempo_chain(1.5), "atempo=1.5");
        assert_eq!(atempo_chain(4.0), "atempo=2,atempo=2");
        assert_eq!(atempo_chain(0.25), "atempo=0.5,atempo=0.5");
    }

    #[test]
    fn numbers_are_short() {
        assert_eq!(n(2.0), "2");
        assert_eq!(n(0.5), "0.5");
        assert_eq!(n(1.23456), "1.235");
        assert_eq!(n(-0.0), "0");
    }

    #[test]
    fn transitions_overlap_clips_and_are_capped() {
        let mut a = clip("a", ClipKind::Video, 0.0, 4.0);
        let mut b = clip("b", ClipKind::Image, 0.0, 2.0);
        b.transition = Some(Transition { kind: "fade".into(), duration: 1.5 });
        let mut c = clip("c", ClipKind::Video, 0.0, 10.0);
        c.transition = Some(Transition { kind: "wipeleft".into(), duration: 0.5 });
        a.transition = Some(Transition { kind: "fade".into(), duration: 1.0 });
        let mut d = clip("d", ClipKind::Video, 0.0, 3.0);
        d.transition = Some(Transition { kind: "explode".into(), duration: 1.0 });
        let clips = vec![a, b, c, d];
        // First clip never has one; b is capped to 45% of its 2 s; unknown kinds are ignored.
        assert_eq!(transition_lengths(&clips), vec![0.0, 0.9, 0.5, 0.0]);
        let (starts, total) = clip_starts(&clips);
        assert_eq!(starts, vec![0.0, 3.1, 4.6, 14.6]);
        assert!((total - 17.6).abs() < 1e-9);
    }

    #[test]
    fn builds_everything() {
        let dir = tempfile::tempdir().unwrap();
        let v = dir.path().join("a.mp4");
        let p = dir.path().join("b.jpg");
        let m = dir.path().join("c.mp3");
        let logo = dir.path().join("logo.png");
        for f in [&v, &p, &m, &logo] {
            std::fs::write(f, b"x").unwrap();
        }
        let mut fast = clip(v.to_str().unwrap(), ClipKind::Video, 2.0, 6.0);
        fast.speed = 2.0;
        fast.fade_in = 0.5;
        fast.brightness = 0.1;
        let mut photo = clip(p.to_str().unwrap(), ClipKind::Image, 0.0, 3.0);
        photo.transition = Some(Transition { kind: "slideleft".into(), duration: 0.5 });
        let mut r = req(vec![fast, photo]);
        r.overlays.push(EditOverlay { png_base64: String::new(), frames: vec![], start: 1.0, end: 4.0, fade: 0.3 });
        r.overlays.push(EditOverlay { png_base64: String::new(), frames: vec![], start: 0.0, end: 2.0, fade: 0.3 });
        r.layers.push(EditLayer {
            path: logo.to_string_lossy().into_owned(),
            kind: ClipKind::Image,
            has_audio: false,
            start: 0.0,
            offset: 0.0,
            length: 99.0,
            x: 0.9,
            y: 0.1,
            scale: 0.15,
            opacity: 0.8,
            key: Some("#00ff00".into()),
            key_similarity: 0.3,
            volume: 1.0,
            muted: false,
            fade: 0.0,
        });
        r.music.push(EditMusic {
            path: m.to_string_lossy().into_owned(),
            start: 0.5,
            offset: 10.0,
            length: 60.0,
            volume: 0.4,
            fade_in: 1.0,
            fade_out: 1.0,
            duck: vec![[1.0, 2.0], [3.0, 3.01]],
            duck_level: 0.25,
        });
        let files = Files {
            overlays: vec![
                OverlayInput::Still(dir.path().join("t0.png")),
                OverlayInput::Frames { pattern: dir.path().join("t1-%03d.png"), count: 15 },
            ],
            captions: Some(dir.path().join("captions.ffconcat")),
        };
        let g = build(&r, &files).unwrap();
        assert!((g.total_secs - 4.5).abs() < 1e-9, "2 s fast video + 3 s photo - 0.5 s overlap");
        assert_eq!(&g.inputs[0..4], &["-ss", "2", "-t", "4"]);
        assert!(g.filter.contains("setpts=(PTS-STARTPTS)/2"));
        assert!(g.filter.contains("atempo=2"));
        assert!(g.filter.contains("eq=brightness=0.1:contrast=1:saturation=1"));
        assert!(g.filter.contains("[v0][v1]xfade=transition=slideleft:duration=0.5:offset=1.5[jv1]"));
        assert!(g.filter.contains("[a0][a1]acrossfade=d=0.5[ja1]"));
        assert!(g.filter.contains("scale=192:-2,format=rgba,colorkey=0x00FF00:0.3:0.08,colorchannelmixer=aa=0.8"));
        assert!(g.filter.contains("overlay=x=1152-overlay_w/2:y=72-overlay_h/2"));
        assert!(g.filter.contains("enable='between(t,0,4.5)'"), "layer cut to the end");
        assert!(g.filter.contains("tpad=stop_mode=clone:stop_duration=1.5"));
        assert!(g.filter.contains("[w1][cap]overlay"));
        assert!(g.filter.contains("volume=0.25:enable='between(t,1,2)'"), "short spans are skipped");
        assert!(g.filter.contains("adelay=500:all=1"));
        let music_at = g.inputs.iter().position(|a| a.ends_with("c.mp3")).unwrap();
        assert_eq!(g.inputs[music_at - 2], "4", "music cut to the video's end");
        assert_eq!(g.video_label, "[capv]");
        assert_eq!(g.audio_label, "[amix]");
    }

    #[test]
    fn joins_without_transition_by_concat() {
        let dir = tempfile::tempdir().unwrap();
        let v = dir.path().join("a.mp4");
        std::fs::write(&v, b"x").unwrap();
        let path = v.to_str().unwrap();
        let g = build(&req(vec![clip(path, ClipKind::Video, 0.0, 2.0), clip(path, ClipKind::Video, 2.0, 4.0)]), &Files::default()).unwrap();
        assert!(g.filter.contains("[v0][v1]concat=n=2:v=1:a=0[jv1]"));
        assert_eq!(g.video_label, "[jv1]");
        assert_eq!(g.audio_label, "[ja1]");
    }

    #[test]
    fn refuses_missing_and_empty() {
        assert!(build(&req(vec![]), &Files::default()).is_err());
        let r = req(vec![clip("Z:/nope/missing.mp4", ClipKind::Video, 0.0, 2.0)]);
        assert!(build(&r, &Files::default()).unwrap_err().contains("missing"));
    }
}
