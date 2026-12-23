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
/// A value that moves smoothly between keyframes `(time, value)` as an FFmpeg
/// expression of `var`: it holds the first value before the first key and the last
/// after the last, and eases in and out between them (smoothstep). The app's preview
/// uses the same curve.
pub fn keyframed(keys: &[(f64, f64)], var: &str) -> String {
    let Some(&(_, last)) = keys.last() else {
        return "0".into();
    };
    let mut expr = n(last);
    for w in keys.windows(2).rev() {
        let ((t0, v0), (t1, v1)) = (w[0], w[1]);
        let p = format!("clip(({var}-{})/{},0,1)", n(t0), n((t1 - t0).max(1e-3)));
        let seg = format!("{}+({})*{p}*{p}*(3-2*{p})", n(v0), n(v1 - v0));
        expr = format!("if(lt({var},{}),{seg},{expr})", n(t1));
    }
    expr
}

/// Keyframes cleaned up: finite, inside 0–1, in time order, at most 50.
fn clean_keys<T: Copy>(keys: &[T], f: impl Fn(&T) -> f64) -> Vec<T> {
    let mut out: Vec<T> = keys.iter().copied().filter(|k| f(k).is_finite()).take(50).collect();
    out.sort_by(|a, b| f(a).total_cmp(&f(b)));
    out
}

/// CSS blend mode → FFmpeg blend mode and the colour that leaves the picture unchanged.
/// CSS "overlay" tests the picture below; FFmpeg's "overlay" tests the top, so its
/// "hardlight" (which tests the bottom) is the match.
pub fn blend_mode(css: &str) -> Option<(&'static str, &'static str)> {
    Some(match css {
        "multiply" => ("multiply", "white"),
        "screen" => ("screen", "black"),
        "overlay" => ("hardlight", "0x808080"),
        "darken" => ("darken", "white"),
        "lighten" => ("lighten", "black"),
        "difference" => ("difference", "black"),
        "addition" => ("addition", "black"),
        _ => return None,
    })
}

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
        // A colour look: a 3×3 matrix applied in RGB, like the preview's SVG colour matrix.
        if let Some(m) = c.look.as_ref().filter(|m| m.len() == 9 && m.iter().all(|v| v.is_finite())) {
            let v: Vec<String> = m.iter().map(|x| n(x.clamp(-2.0, 2.0))).collect();
            look.push_str(&format!(
                ",colorchannelmixer=rr={}:rg={}:rb={}:gr={}:gg={}:gb={}:br={}:bg={}:bb={}",
                v[0], v[1], v[2], v[3], v[4], v[5], v[6], v[7], v[8]
            ));
        }
        // A .cube LUT, copied next to the job as lut-<clip>.cube by the runner.
        let lut = if c.lut.is_some() { format!(",lut3d=file=lut-{i}.cube") } else { String::new() };
        // Pan and zoom: zoompan on a frame twice the size, for smoother movement.
        let keys = clean_keys(&c.motion, |k| k.f);
        let moving = keys.iter().any(|k| (k.zoom - 1.0).abs() > 1e-3 || (k.x - 0.5).abs() > 1e-3 || (k.y - 0.5).abs() > 1e-3);
        let motion = if moving {
            let at = |f: f64| f.clamp(0.0, 1.0) * d;
            let z = keyframed(&keys.iter().map(|k| (at(k.f), k.zoom.clamp(1.0, 4.0))).collect::<Vec<_>>(), "it");
            let x = keyframed(&keys.iter().map(|k| (at(k.f), k.x.clamp(0.0, 1.0))).collect::<Vec<_>>(), "it");
            let y = keyframed(&keys.iter().map(|k| (at(k.f), k.y.clamp(0.0, 1.0))).collect::<Vec<_>>(), "it");
            format!(
                ",scale={}:{},zoompan=z='{z}':x='({x})*iw-iw/zoom/2':y='({y})*ih-ih/zoom/2':d=1:s={w}x{h}:fps={fps}",
                w * 2,
                h * 2
            )
        } else {
            String::new()
        };
        parts.push(format!(
            "[{idx}:v]setpts={pts},fps={fps}{lut},scale={w}:{h}:force_original_aspect_ratio=decrease,pad={w}:{h}:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1,format=yuv420p,trim=duration={d},setpts=PTS-STARTPTS{look}{motion}{fade},format=yuv420p[v{i}]",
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
        // Position: fixed, or moving along keyframes over the overlay's time.
        let path = clean_keys(&l.motion, |k| k.f);
        let (px, py) = if path.len() >= 2 {
            let at = |f: f64| start + f.clamp(0.0, 1.0) * len;
            let x = keyframed(&path.iter().map(|k| (at(k.f), k.x.clamp(0.0, 1.0))).collect::<Vec<_>>(), "t");
            let y = keyframed(&path.iter().map(|k| (at(k.f), k.y.clamp(0.0, 1.0))).collect::<Vec<_>>(), "t");
            (format!("'({x})*W-overlay_w/2'"), format!("'({y})*H-overlay_h/2'"))
        } else {
            let cx = (l.x.clamp(0.0, 1.0) * w as f64).round();
            let cy = (l.y.clamp(0.0, 1.0) * h as f64).round();
            (format!("{cx}-overlay_w/2"), format!("{cy}-overlay_h/2"))
        };
        let enable = format!("enable='between(t,{},{})'", n(start), n(start + len));
        if let Some((mode, neutral)) = l.blend.as_deref().and_then(blend_mode) {
            // Lay the overlay on a plain colour that changes nothing, then blend that
            // whole frame with the picture in RGB.
            parts.push(format!("color=c={neutral}:s={w}x{h}:r={fps}:d={},format=rgba[bg{j}]", n(total + 1.0)));
            parts.push(format!("[bg{j}][l{j}]overlay=x={px}:y={py}:eof_action=pass:{enable},format=gbrp[tt{j}]"));
            parts.push(format!("[{video}]format=gbrp[bb{j}]"));
            parts.push(format!("[tt{j}][bb{j}]blend=all_mode={mode}:shortest=1,format=yuv420p[lv{j}]"));
        } else {
            parts.push(format!("[{video}][l{j}]overlay=x={px}:y={py}:eof_action=pass:{enable}[lv{j}]"));
        }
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
            motion: vec![],
            look: None,
            lut: None,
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
            motion: vec![],
            blend: None,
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
    fn keyframes_ease_between_values() {
        assert_eq!(keyframed(&[(0.0, 1.0)], "it"), "1");
        let e = keyframed(&[(0.0, 1.0), (2.0, 1.5), (4.0, 1.5)], "it");
        assert_eq!(
            e,
            "if(lt(it,2),1+(0.5)*clip((it-0)/2,0,1)*clip((it-0)/2,0,1)*(3-2*clip((it-0)/2,0,1)),if(lt(it,4),1.5+(0)*clip((it-2)/2,0,1)*clip((it-2)/2,0,1)*(3-2*clip((it-2)/2,0,1)),1.5))"
        );
    }

    #[test]
    fn pans_zooms_grades_and_blends() {
        use crate::editor::{MotionKey, PathKey};
        let dir = tempfile::tempdir().unwrap();
        let v = dir.path().join("a.mp4");
        std::fs::write(&v, b"x").unwrap();
        let mut c = clip(v.to_str().unwrap(), ClipKind::Video, 0.0, 4.0);
        c.motion = vec![
            MotionKey { f: 1.0, zoom: 1.5, x: 0.6, y: 0.5 },
            MotionKey { f: 0.0, zoom: 1.0, x: 0.5, y: 0.5 },
        ];
        c.look = Some(vec![0.393, 0.769, 0.189, 0.349, 0.686, 0.168, 0.272, 0.534, 0.131]);
        c.lut = Some("C:/looks/film.cube".into());
        let mut still = clip(v.to_str().unwrap(), ClipKind::Video, 0.0, 2.0);
        still.motion = vec![MotionKey { f: 0.0, zoom: 1.0, x: 0.5, y: 0.5 }];
        let mut r = req(vec![c, still]);
        r.layers.push(EditLayer {
            path: v.to_string_lossy().into_owned(),
            kind: ClipKind::Video,
            has_audio: false,
            start: 1.0,
            offset: 0.0,
            length: 2.0,
            x: 0.5,
            y: 0.5,
            scale: 0.5,
            opacity: 1.0,
            key: None,
            key_similarity: 0.3,
            volume: 1.0,
            muted: true,
            fade: 0.0,
            motion: vec![PathKey { f: 0.0, x: 0.2, y: 0.5 }, PathKey { f: 1.0, x: 0.8, y: 0.5 }],
            blend: Some("overlay".into()),
        });
        let g = build(&r, &Files::default()).unwrap();
        assert!(g.filter.contains("fps=30,lut3d=file=lut-0.cube,scale=1280:720"));
        assert!(g.filter.contains("colorchannelmixer=rr=0.393:rg=0.769:rb=0.189:gr=0.349"));
        assert!(g.filter.contains(",scale=2560:1440,zoompan=z='if(lt(it,4),1+(0.5)*"), "keys sorted, times in seconds");
        assert!(g.filter.contains(":d=1:s=1280x720:fps=30,format=yuv420p[v0]"));
        assert!(!g.filter.contains("zoompan=z='1'"), "a clip that never moves gets no zoompan");
        assert!(g.filter.contains("color=c=0x808080:s=1280x720"));
        assert!(g.filter.contains("overlay=x='(if(lt(t,3),0.2+(0.6)*clip((t-1)/2,0,1)"));
        assert!(g.filter.contains("[tt0][bb0]blend=all_mode=hardlight:shortest=1,format=yuv420p[lv0]"));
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
