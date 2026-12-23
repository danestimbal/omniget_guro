//! Runs FFmpeg for one edit, reporting progress and stopping when cancelled.

use std::path::{Path, PathBuf};
use std::process::Stdio;

use base64::Engine as _;
use tokio::io::{AsyncBufReadExt, AsyncReadExt, BufReader};
use tokio_util::sync::CancellationToken;

use super::graph;
use super::{EditOutcome, EditRequest};
use crate::studio::graph::quality_args;
use crate::studio::job::{parse_time_us, CANCELLED};

/// A title PNG is at most this big (a full 4K frame of text is far smaller).
const MAX_OVERLAY_BYTES: usize = 24 * 1024 * 1024;

struct WorkDir(PathBuf);

impl Drop for WorkDir {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

fn stamp() -> u128 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0)
}

fn tail(text: &str) -> String {
    let lines: Vec<&str> = text.lines().map(str::trim).filter(|l| !l.is_empty()).collect();
    let joined = lines[lines.len().saturating_sub(3)..].join(" ");
    if joined.is_empty() {
        "no details were reported".into()
    } else {
        joined.chars().take(400).collect()
    }
}

/// The most frames an animated title may have (8 s at 30 fps).
const MAX_FRAMES: usize = 240;

fn write_png(path: &Path, data: &str, what: &str) -> Result<(), String> {
    let b64 = data.split_once(',').map(|(_, b)| b).unwrap_or(data);
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(b64.trim())
        .map_err(|_| format!("{what} could not be read."))?;
    if bytes.len() > MAX_OVERLAY_BYTES || !bytes.starts_with(b"\x89PNG") {
        return Err(format!("{what} could not be read."));
    }
    std::fs::write(path, bytes).map_err(|e| format!("The editor could not write {what}: {e}."))
}

/// Writes each caption picture and an ffconcat list that shows them at their times,
/// with an empty frame in between.
pub fn write_captions(dir: &Path, c: &super::EditCaptions, total: f64) -> Result<PathBuf, String> {
    write_png(&dir.join("blank.png"), &c.blank_png, "A caption")?;
    let mut items: Vec<&super::CaptionFrame> = c
        .items
        .iter()
        .filter(|i| i.end > i.start && i.start < total)
        .collect();
    items.sort_by(|a, b| a.start.total_cmp(&b.start));
    let mut list = String::from("ffconcat version 1.0\n");
    let mut at = 0.0f64;
    let push = |name: &str, secs: f64, list: &mut String| {
        if secs >= 0.001 {
            list.push_str(&format!("file '{name}'\nduration {secs:.3}\n"));
        }
    };
    for (k, item) in items.iter().enumerate().take(2000) {
        let start = item.start.max(at);
        let end = item.end.min(total);
        if end - start < 0.001 {
            continue;
        }
        let name = format!("cap-{k}.png");
        write_png(&dir.join(&name), &item.png_base64, "A caption")?;
        push("blank.png", start - at, &mut list);
        push(&name, end - start, &mut list);
        at = end;
    }
    push("blank.png", (total - at).max(0.1), &mut list);
    // The concat demuxer uses the last entry's duration only if it is listed again.
    list.push_str("file 'blank.png'\n");
    let path = dir.join("captions.ffconcat");
    std::fs::write(&path, list).map_err(|e| format!("The editor could not write the captions: {e}."))?;
    Ok(path)
}

/// Saves a microphone recording (WebM/Opus from the page) as an M4A file, which
/// every player and FFmpeg can read with its length.
pub async fn store_recording(data: &[u8], folder: &Path) -> Result<PathBuf, String> {
    if data.len() < 64 {
        return Err("The recording is empty.".into());
    }
    std::fs::create_dir_all(folder).map_err(|e| format!("The editor could not create its recordings folder: {e}."))?;
    let stamp = stamp();
    let raw = folder.join(format!(".voice-{stamp}.webm"));
    let out = folder.join(format!("Voice-over {stamp}.m4a"));
    std::fs::write(&raw, data).map_err(|e| format!("The editor could not save the recording: {e}."))?;
    let status = omniget_core::core::process::command("ffmpeg")
        .args(["-hide_banner", "-nostdin", "-v", "error", "-y", "-i"])
        .arg(&raw)
        .args(["-vn", "-ac", "1", "-c:a", "aac", "-b:a", "128k"])
        .arg(&out)
        .stdin(Stdio::null())
        .status()
        .await;
    let _ = std::fs::remove_file(&raw);
    match status {
        Ok(s) if s.success() => Ok(out),
        _ => {
            let _ = std::fs::remove_file(&out);
            Err("The recording could not be saved. Check that FFmpeg is installed in Settings > Dependencies.".into())
        }
    }
}

/// A .cube LUT is at most this big (a 65³ table is about 7 MB).
const MAX_LUT_BYTES: u64 = 32 * 1024 * 1024;

fn copy_lut(from: &Path, to: &Path, clip: usize) -> Result<(), String> {
    let what = format!("The colour LUT for clip {}", clip + 1);
    let is_cube = from.extension().and_then(|e| e.to_str()).is_some_and(|e| e.eq_ignore_ascii_case("cube"));
    let meta = std::fs::metadata(from).map_err(|_| format!("{what} is missing: {}.", from.display()))?;
    if !is_cube || !meta.is_file() || meta.len() > MAX_LUT_BYTES {
        return Err(format!("{what} must be a .cube file under 32 MB."));
    }
    std::fs::copy(from, to).map(|_| ()).map_err(|e| format!("{what} could not be read: {e}."))
}

/// Checks the save location and returns it with a .mp4 ending.
pub fn output_path(output: &str) -> Result<PathBuf, String> {
    let out = PathBuf::from(output.trim());
    if out.as_os_str().is_empty() {
        return Err("Choose where to save the video.".into());
    }
    let out = match out.extension().and_then(|e| e.to_str()) {
        Some(e) if e.eq_ignore_ascii_case("mp4") => out,
        _ => out.with_extension("mp4"),
    };
    match out.parent() {
        Some(p) if p.as_os_str().is_empty() || p.is_dir() => Ok(out),
        _ => Err("The folder for the video no longer exists. Choose another place to save it.".into()),
    }
}

fn partial_for(out: &Path) -> PathBuf {
    let name = out
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| "video.mp4".into());
    out.with_file_name(format!(".{name}.{}-{}.part", std::process::id(), stamp()))
}

pub async fn render(
    req: &EditRequest,
    cancel: &CancellationToken,
    progress: &(dyn Fn(f64, &'static str) + Send + Sync),
) -> Result<EditOutcome, String> {
    progress(0.0, "preparing");
    let out = output_path(&req.output)?;

    let dir = WorkDir(omniget_core::core::tools::temp_dir().join(format!(
        "editor-{}-{}",
        std::process::id(),
        stamp()
    )));
    std::fs::create_dir_all(&dir.0)
        .map_err(|e| format!("The editor could not create its work folder: {e}."))?;
    let mut files = graph::Files::default();
    for (i, o) in req.overlays.iter().enumerate() {
        let what = format!("Title {}", i + 1);
        if o.frames.is_empty() {
            let p = dir.0.join(format!("title-{i}.png"));
            write_png(&p, &o.png_base64, &what)?;
            files.overlays.push(graph::OverlayInput::Still(p));
        } else {
            let frames = &o.frames[..o.frames.len().min(MAX_FRAMES)];
            for (k, frame) in frames.iter().enumerate() {
                write_png(&dir.0.join(format!("title-{i}-{k:03}.png")), frame, &what)?;
            }
            files.overlays.push(graph::OverlayInput::Frames {
                pattern: dir.0.join(format!("title-{i}-%03d.png")),
                count: frames.len(),
            });
        }
    }
    if let Some(c) = req.captions.as_ref().filter(|c| !c.items.is_empty()) {
        let total = graph::clip_starts(&req.clips).1;
        files.captions = Some(write_captions(&dir.0, c, total)?);
    }

    for (i, c) in req.clips.iter().enumerate() {
        if let Some(lut) = &c.lut {
            copy_lut(Path::new(lut), &dir.0.join(format!("lut-{i}.cube")), i)?;
        }
    }

    let g = graph::build(req, &files)?;
    let partial = partial_for(&out);

    let mut cmd = omniget_core::core::process::command("ffmpeg");
    cmd.args(["-hide_banner", "-nostdin", "-v", "error", "-y"])
        .args(&g.inputs)
        .arg("-filter_complex")
        .arg(&g.filter)
        .args(["-map", &g.video_label, "-map", &g.audio_label])
        .args(["-t", &format!("{:.3}", g.total_secs)])
        .args(["-c:v", "libx264"])
        .args(quality_args(req.quality))
        .args(["-pix_fmt", "yuv420p", "-r", &req.fps.clamp(10, 60).to_string()])
        .args(["-c:a", "aac", "-b:a", "192k"])
        .args(["-movflags", "+faststart", "-progress", "pipe:1", "-nostats", "-f", "mp4"])
        .arg(&partial)
        // LUTs are named relative to the job folder, so their paths need no escaping.
        .current_dir(&dir.0)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true);

    if cancel.is_cancelled() {
        return Err(CANCELLED.into());
    }
    let mut child = cmd
        .spawn()
        .map_err(|e| format!("Could not start FFmpeg: {e}. Install FFmpeg in Settings > Dependencies."))?;
    progress(0.0, "rendering");
    let stdout = child.stdout.take();
    let mut stderr = child.stderr.take();
    let err_reader = tokio::spawn(async move {
        let mut buf = Vec::new();
        if let Some(s) = stderr.as_mut() {
            let _ = s.read_to_end(&mut buf).await;
        }
        buf
    });
    let total_us = (g.total_secs * 1_000_000.0) as u64;
    let watch = async {
        if let Some(o) = stdout {
            let mut lines = BufReader::new(o).lines();
            while let Ok(Some(line)) = lines.next_line().await {
                if let Some(us) = parse_time_us(&line) {
                    if total_us > 0 {
                        progress((us as f64 / total_us as f64).min(0.99), "rendering");
                    }
                }
            }
        }
    };
    let status = tokio::select! {
        (s, _) = async { tokio::join!(child.wait(), watch) } => s.map_err(|e| format!("FFmpeg failed: {e}."))?,
        _ = cancel.cancelled() => {
            let _ = child.kill().await;
            let _ = std::fs::remove_file(&partial);
            return Err(CANCELLED.into());
        }
    };
    let err = err_reader.await.unwrap_or_default();
    drop(dir);
    if !status.success() {
        let _ = std::fs::remove_file(&partial);
        return Err(format!(
            "FFmpeg stopped before the video was finished: {}",
            tail(&String::from_utf8_lossy(&err))
        ));
    }
    // The save window already asked before replacing a file.
    if out.exists() {
        let _ = std::fs::remove_file(&out);
    }
    if let Err(e) = std::fs::rename(&partial, &out) {
        let _ = std::fs::remove_file(&partial);
        return Err(format!("The editor could not save the video: {e}."));
    }
    progress(1.0, "done");
    Ok(EditOutcome {
        size_bytes: std::fs::metadata(&out).map(|m| m.len()).unwrap_or(0),
        output: out.to_string_lossy().into_owned(),
        duration_ms: (g.total_secs * 1000.0).round() as u64,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::editor::{ClipKind, EditClip, EditMusic, EditOverlay, Quality};

    #[test]
    fn output_gets_mp4_and_needs_a_folder() {
        let dir = tempfile::tempdir().unwrap();
        let p = output_path(&dir.path().join("lesson").to_string_lossy()).unwrap();
        assert!(p.to_string_lossy().ends_with("lesson.mp4"));
        assert!(output_path("Z:/no/such/folder/x.mp4").is_err());
        assert!(output_path("  ").is_err());
    }

    fn ffmpeg_ok() -> bool {
        omniget_core::core::process::std_command("ffmpeg")
            .arg("-version")
            .output()
            .map(|o| o.status.success())
            .unwrap_or(false)
    }

    /// A 1×1 transparent PNG.
    const PNG: &str = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";

    #[test]
    fn smoke_render_clips_photo_title_and_music() {
        let env = omniget_core::core::test_env::exclusive();
        let data = tempfile::tempdir().unwrap();
        env.set_data_dir(data.path());
        if !ffmpeg_ok() {
            eprintln!("SKIPPED: no ffmpeg");
            return;
        }
        let dir = tempfile::tempdir().unwrap();
        let video = dir.path().join("clip [1].mp4");
        let photo = dir.path().join("photo.png");
        let song = dir.path().join("song.m4a");
        let run = |args: &[&str], out: &Path| {
            assert!(omniget_core::core::process::std_command("ffmpeg")
                .args(["-y", "-v", "error"])
                .args(args)
                .arg(out)
                .status()
                .unwrap()
                .success());
        };
        run(&["-f", "lavfi", "-i", "testsrc=size=320x240:rate=25:duration=3", "-f", "lavfi", "-i", "sine=frequency=440:duration=3", "-shortest", "-pix_fmt", "yuv420p"], &video);
        run(&["-f", "lavfi", "-i", "color=c=red:size=200x300", "-frames:v", "1"], &photo);
        run(&["-f", "lavfi", "-i", "sine=frequency=220:duration=5", "-c:a", "aac"], &song);
        let lut = dir.path().join("warm look.cube");
        std::fs::write(&lut, "TITLE \"warm\"\nLUT_3D_SIZE 2\n0 0 0\n1 0.1 0\n0 0.9 0\n1 1 0\n0 0 0.8\n1 0.1 0.8\n0 0.9 0.8\n1 1 0.8\n").unwrap();
        let clip = |path: &Path, kind, start, end, speed| EditClip {
            path: path.to_string_lossy().into_owned(),
            kind,
            has_audio: kind == ClipKind::Video,
            start,
            end,
            speed,
            volume: 1.0,
            muted: false,
            brightness: 0.05,
            contrast: 1.1,
            saturation: 1.2,
            fade_in: 0.3,
            fade_out: 0.3,
            transition: None,
            motion: vec![crate::editor::MotionKey { f: 0.0, zoom: 1.0, x: 0.5, y: 0.5 }, crate::editor::MotionKey { f: 1.0, zoom: 1.4, x: 0.4, y: 0.6 }],
            look: Some(vec![1.08, 0.02, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.88]),
            lut: Some(lut.to_string_lossy().into_owned()),
        };
        let mut second = clip(&photo, ClipKind::Image, 0.0, 1.0, 1.0);
        second.transition = Some(crate::editor::Transition { kind: "wipeleft".into(), duration: 0.4 });
        let png = format!("data:image/png;base64,{PNG}");
        let req = EditRequest {
            output: dir.path().join("lesson").to_string_lossy().into_owned(),
            width: 320,
            height: 180,
            fps: 25,
            quality: Quality::Fast,
            clips: vec![clip(&video, ClipKind::Video, 0.5, 2.5, 2.0), second],
            overlays: vec![
                EditOverlay { png_base64: png.clone(), frames: vec![], start: 0.2, end: 1.5, fade: 0.2 },
                EditOverlay { png_base64: String::new(), frames: vec![png.clone(), png.clone(), png.clone()], start: 0.5, end: 2.0, fade: 0.2 },
            ],
            layers: vec![crate::editor::EditLayer {
                path: video.to_string_lossy().into_owned(),
                kind: ClipKind::Video,
                has_audio: true,
                start: 0.3,
                offset: 0.5,
                length: 1.5,
                x: 0.8,
                y: 0.2,
                scale: 0.3,
                opacity: 0.9,
                key: Some("#00ff00".into()),
                key_similarity: 0.3,
                volume: 0.5,
                muted: false,
                fade: 0.2,
                motion: vec![crate::editor::PathKey { f: 0.0, x: 0.2, y: 0.3 }, crate::editor::PathKey { f: 1.0, x: 0.8, y: 0.7 }],
                blend: Some("screen".into()),
            }],
            captions: Some(crate::editor::EditCaptions {
                blank_png: png.clone(),
                items: vec![
                    crate::editor::CaptionFrame { png_base64: png.clone(), start: 0.1, end: 1.0 },
                    crate::editor::CaptionFrame { png_base64: png.clone(), start: 1.2, end: 2.4 },
                ],
            }),
            music: vec![EditMusic {
                path: song.to_string_lossy().into_owned(),
                start: 0.0,
                offset: 1.0,
                length: 4.0,
                volume: 0.5,
                fade_in: 0.2,
                fade_out: 0.5,
                duck: vec![[0.5, 1.5]],
                duck_level: 0.3,
            }],
        };
        let rt = tokio::runtime::Builder::new_current_thread().enable_all().build().unwrap();
        let out = rt
            .block_on(render(&req, &CancellationToken::new(), &|_, _| {}))
            .unwrap();
        assert!(out.output.ends_with("lesson.mp4"));
        assert!(out.size_bytes > 0);
        // 1 s of fast video + 1 s photo - 0.4 s wipe.
        assert_eq!(out.duration_ms, 1600);
        let info = rt.block_on(crate::editor::probe(Path::new(&out.output))).unwrap();
        assert!(info.has_audio);
        assert!((info.duration_ms as i64 - 1600).abs() < 150, "got {} ms", info.duration_ms);
        assert_eq!((info.width, info.height), (320, 180));
        let parts = std::fs::read_dir(dir.path())
            .unwrap()
            .filter_map(Result::ok)
            .filter(|e| e.file_name().to_string_lossy().ends_with(".part"))
            .count();
        assert_eq!(parts, 0);
    }
}
