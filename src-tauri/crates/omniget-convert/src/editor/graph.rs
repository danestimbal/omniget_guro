//! Turns an edit into FFmpeg input arguments and one filter graph.

use std::path::{Path, PathBuf};

use super::{ClipKind, EditClip, EditRequest};

pub const MIN_SPEED: f64 = 0.25;
pub const MAX_SPEED: f64 = 4.0;
const MIN_PART: f64 = 0.05;
const MAX_TOTAL: f64 = 4.0 * 3600.0;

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

/// How long a clip lasts on the timeline, in seconds.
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

pub fn build(req: &EditRequest, overlay_files: &[PathBuf]) -> Result<Graph, String> {
    if req.clips.is_empty() {
        return Err("Add at least one video or photo to the timeline.".into());
    }
    let (w, h) = (req.width.max(2) & !1, req.height.max(2) & !1);
    let fps = req.fps.clamp(10, 60);
    let mut inputs: Vec<String> = Vec::new();
    let mut parts: Vec<String> = Vec::new();
    let mut idx = 0usize;
    let mut total = 0.0f64;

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
        total += d;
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
    if total > MAX_TOTAL {
        return Err("The video is longer than 4 hours. Make it shorter.".into());
    }

    let mut concat_in = String::new();
    for i in 0..req.clips.len() {
        concat_in.push_str(&format!("[v{i}][a{i}]"));
    }
    parts.push(format!("{concat_in}concat=n={}:v=1:a=1[vcat][acat]", req.clips.len()));

    let mut video = "vcat".to_string();
    for (j, (o, file)) in req.overlays.iter().zip(overlay_files).enumerate() {
        let start = o.start.max(0.0);
        let end = o.end.min(total);
        if end - start < MIN_PART {
            continue;
        }
        let len = end - start;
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
        let f = o.fade.max(0.0).min(len / 2.0);
        let fade = if f >= 0.05 {
            format!(
                ",fade=t=in:st={s}:d={f}:alpha=1,fade=t=out:st={o}:d={f}:alpha=1",
                s = n(start),
                f = n(f),
                o = n(end - f)
            )
        } else {
            String::new()
        };
        parts.push(format!(
            "[{idx}:v]format=rgba,scale={w}:{h},setpts=PTS-STARTPTS+{s}/TB{fade}[o{j}]",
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

    let mut audio = "acat".to_string();
    let mut mixed = Vec::new();
    for (j, m) in req.music.iter().enumerate() {
        if !Path::new(&m.path).is_file() {
            return Err(format!("A music file is missing: {}.", m.path));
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
        parts.push(format!(
            "[{idx}:a]asetpts=PTS-STARTPTS,aformat=sample_rates=48000:channel_layouts=stereo,volume={}{fade},adelay={delay}:all=1[m{j}]",
            n(vol),
            fade = fades(len, m.fade_in, m.fade_out, false),
        ));
        mixed.push(format!("[m{j}]"));
        idx += 1;
    }
    if !mixed.is_empty() {
        parts.push(format!(
            "[acat]{}amix=inputs={}:duration=first:dropout_transition=0:normalize=0[amix]",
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
    use crate::editor::{EditMusic, EditOverlay, Quality};

    fn clip(path: &str, kind: ClipKind, start: f64, end: f64) -> EditClip {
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
    fn builds_clips_titles_and_music() {
        let dir = tempfile::tempdir().unwrap();
        let v = dir.path().join("a.mp4");
        let p = dir.path().join("b.jpg");
        let m = dir.path().join("c.mp3");
        for f in [&v, &p, &m] {
            std::fs::write(f, b"x").unwrap();
        }
        let mut fast = clip(v.to_str().unwrap(), ClipKind::Video, 2.0, 6.0);
        fast.speed = 2.0;
        fast.fade_in = 0.5;
        fast.brightness = 0.1;
        let photo = clip(p.to_str().unwrap(), ClipKind::Image, 0.0, 3.0);
        let mut r = req(vec![fast, photo]);
        r.overlays.push(EditOverlay { png_base64: String::new(), start: 1.0, end: 4.0, fade: 0.3 });
        r.music.push(EditMusic {
            path: m.to_string_lossy().into_owned(),
            start: 0.5,
            offset: 10.0,
            length: 60.0,
            volume: 0.4,
            fade_in: 1.0,
            fade_out: 1.0,
        });
        let g = build(&r, &[dir.path().join("t0.png")]).unwrap();
        assert!((g.total_secs - 5.0).abs() < 1e-9, "2 s of fast video + 3 s photo");
        assert_eq!(&g.inputs[0..4], &["-ss", "2", "-t", "4"]);
        assert!(g.inputs.contains(&"-loop".to_string()));
        assert!(g.filter.contains("setpts=(PTS-STARTPTS)/2"));
        assert!(g.filter.contains("atempo=2"));
        assert!(g.filter.contains("eq=brightness=0.1:contrast=1:saturation=1"));
        assert!(g.filter.contains("fade=t=in:st=0:d=0.5"));
        assert!(g.filter.contains("anullsrc=r=48000:cl=stereo,atrim=duration=3[a1]"));
        assert!(g.filter.contains("concat=n=2:v=1:a=1[vcat][acat]"));
        assert!(g.filter.contains("enable='between(t,1,4)'"));
        assert!(g.filter.contains("adelay=500:all=1"));
        // Music is cut to the end of the video (5 s total, starting at 0.5 s).
        let music_at = g.inputs.iter().position(|a| a.ends_with("c.mp3")).unwrap();
        assert_eq!(g.inputs[music_at - 2], "4.5");
        assert_eq!(g.video_label, "[w0]");
        assert_eq!(g.audio_label, "[amix]");
    }

    #[test]
    fn refuses_missing_and_empty() {
        assert!(build(&req(vec![]), &[]).is_err());
        let r = req(vec![clip("Z:/nope/missing.mp4", ClipKind::Video, 0.0, 2.0)]);
        assert!(build(&r, &[]).unwrap_err().contains("missing"));
    }
}
