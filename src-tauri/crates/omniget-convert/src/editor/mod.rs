//! Video Editor: joins video clips and photos in order, trims and speeds them up or
//! down, adjusts their colour, lays titles (drawn by the app as transparent PNGs) and
//! music over them, and renders one MP4 with FFmpeg.

pub mod graph;
pub mod job;

use std::path::Path;

use serde::{Deserialize, Serialize};

pub use crate::studio::Quality;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ClipKind {
    Video,
    Image,
}

/// One piece of the main track. For a video, `start`..`end` is the part of the file
/// that is used; for a photo, `end - start` is how long it shows.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EditClip {
    pub path: String,
    pub kind: ClipKind,
    #[serde(default)]
    pub has_audio: bool,
    pub start: f64,
    pub end: f64,
    #[serde(default = "one")]
    pub speed: f64,
    #[serde(default = "one")]
    pub volume: f64,
    #[serde(default)]
    pub muted: bool,
    /// -1..1, 0 = unchanged.
    #[serde(default)]
    pub brightness: f64,
    /// 0..2, 1 = unchanged.
    #[serde(default = "one")]
    pub contrast: f64,
    /// 0..3, 1 = unchanged.
    #[serde(default = "one")]
    pub saturation: f64,
    #[serde(default)]
    pub fade_in: f64,
    #[serde(default)]
    pub fade_out: f64,
}

/// A full-frame transparent PNG (a title) shown from `start` to `end` on the timeline.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EditOverlay {
    pub png_base64: String,
    pub start: f64,
    pub end: f64,
    #[serde(default)]
    pub fade: f64,
}

/// Background music: `length` seconds of the file from `offset`, starting at `start`
/// on the timeline.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EditMusic {
    pub path: String,
    pub start: f64,
    #[serde(default)]
    pub offset: f64,
    pub length: f64,
    #[serde(default = "one")]
    pub volume: f64,
    #[serde(default)]
    pub fade_in: f64,
    #[serde(default)]
    pub fade_out: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EditRequest {
    /// Where to save the MP4.
    pub output: String,
    pub width: u32,
    pub height: u32,
    #[serde(default = "thirty")]
    pub fps: u32,
    pub quality: Quality,
    pub clips: Vec<EditClip>,
    #[serde(default)]
    pub overlays: Vec<EditOverlay>,
    #[serde(default)]
    pub music: Vec<EditMusic>,
}

#[derive(Debug, Clone, Serialize)]
pub struct EditOutcome {
    pub output: String,
    pub size_bytes: u64,
    pub duration_ms: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum MediaKind {
    Video,
    Image,
    Audio,
}

#[derive(Debug, Clone, Serialize)]
pub struct MediaInfo {
    pub path: String,
    pub name: String,
    pub kind: MediaKind,
    pub duration_ms: u64,
    pub width: u32,
    pub height: u32,
    pub has_audio: bool,
}

fn one() -> f64 {
    1.0
}

fn thirty() -> u32 {
    30
}

const IMAGE_EXTS: &[&str] = &["jpg", "jpeg", "png", "webp", "bmp", "gif", "tif", "tiff"];

const AUDIO_EXTS: &[&str] = &["mp3", "m4a", "aac", "flac", "ogg", "opus", "wav", "wma"];

pub fn is_audio_path(path: &Path) -> bool {
    path.extension()
        .and_then(|e| e.to_str())
        .map(|e| AUDIO_EXTS.contains(&e.to_ascii_lowercase().as_str()))
        .unwrap_or(false)
}

pub fn is_image_path(path: &Path) -> bool {
    path.extension()
        .and_then(|e| e.to_str())
        .map(|e| IMAGE_EXTS.contains(&e.to_ascii_lowercase().as_str()))
        .unwrap_or(false)
}

/// Reads what a file is (video, photo or audio), how long it is and its size.
pub async fn probe(path: &Path) -> Result<MediaInfo, String> {
    let meta = std::fs::metadata(path)
        .map_err(|_| "The file could not be opened. It may have been moved or deleted.".to_string())?;
    if !meta.is_file() || meta.len() == 0 {
        return Err("This file is empty or is a folder.".to_string());
    }
    let info = omniget_core::core::ffmpeg::probe(path).await.map_err(|e| {
        if e.to_string().contains("Failed to run ffprobe") {
            "FFmpeg is not installed, so the editor cannot read files. Install FFmpeg in Settings > Dependencies.".to_string()
        } else {
            "FFmpeg could not read this file. It may be damaged, or it is not a video, photo or sound file.".to_string()
        }
    })?;
    let video = info
        .streams
        .iter()
        .find(|s| s.codec_type == "video" && s.width.unwrap_or(0) > 0);
    let has_audio = info.streams.iter().any(|s| s.codec_type == "audio");
    let name = path
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_default();
    let duration = if info.duration_seconds > 0.0 {
        info.duration_seconds
    } else {
        video.and_then(|v| v.duration_seconds).unwrap_or(0.0)
    };
    let (kind, width, height) = match video {
        Some(v) if is_image_path(path) || duration <= 0.05 => {
            (MediaKind::Image, v.width.unwrap_or(0), v.height.unwrap_or(0))
        }
        Some(v) => {
            let (mut w, mut h) = (v.width.unwrap_or(0), v.height.unwrap_or(0));
            if crate::studio::rotation_degrees(path).await.rem_euclid(180) == 90 {
                std::mem::swap(&mut w, &mut h);
            }
            // Cover art in a music file is a still "video" stream with sound.
            let cover_art = matches!(v.codec_name.as_str(), "mjpeg" | "png") && is_audio_path(path);
            if cover_art {
                (MediaKind::Audio, 0, 0)
            } else {
                (MediaKind::Video, w, h)
            }
        }
        None if has_audio => (MediaKind::Audio, 0, 0),
        None => return Err("This file has no picture or sound the editor can use.".to_string()),
    };
    Ok(MediaInfo {
        path: path.to_string_lossy().into_owned(),
        name,
        kind,
        duration_ms: (duration * 1000.0).round().max(0.0) as u64,
        width,
        height,
        has_audio,
    })
}
