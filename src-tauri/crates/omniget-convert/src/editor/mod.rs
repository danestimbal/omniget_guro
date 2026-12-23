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
    /// How this clip comes in from the one before it.
    #[serde(default)]
    pub transition: Option<Transition>,
    /// Pan and zoom over the clip (empty: none).
    #[serde(default)]
    pub motion: Vec<MotionKey>,
    /// A colour look as a 3×3 RGB matrix, row by row.
    #[serde(default)]
    pub look: Option<Vec<f64>>,
    /// A .cube colour LUT file.
    #[serde(default)]
    pub lut: Option<String>,
}

/// One pan-and-zoom keyframe: at share `f` (0–1) of the clip, show the frame zoomed
/// by `zoom` around the point (`x`, `y`) (0–1 across and down).
#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
pub struct MotionKey {
    pub f: f64,
    pub zoom: f64,
    pub x: f64,
    pub y: f64,
}

/// One overlay position keyframe: at share `f` (0–1) of the overlay's time, its centre.
#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
pub struct PathKey {
    pub f: f64,
    pub x: f64,
    pub y: f64,
}

/// An FFmpeg xfade transition ("fade", "fadeblack", "wipeleft", …) and its length.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Transition {
    pub kind: String,
    pub duration: f64,
}

/// A picture or video laid over the main track: picture-in-picture, a logo, or a
/// green-screen clip. `x`/`y` place its centre (0–1 of the frame); `scale` is its
/// width as a share of the frame width.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EditLayer {
    pub path: String,
    pub kind: ClipKind,
    #[serde(default)]
    pub has_audio: bool,
    pub start: f64,
    #[serde(default)]
    pub offset: f64,
    pub length: f64,
    pub x: f64,
    pub y: f64,
    pub scale: f64,
    #[serde(default = "one")]
    pub opacity: f64,
    /// Colour to make see-through (green screen), as "#rrggbb".
    #[serde(default)]
    pub key: Option<String>,
    #[serde(default = "key_similarity")]
    pub key_similarity: f64,
    #[serde(default = "one")]
    pub volume: f64,
    #[serde(default)]
    pub muted: bool,
    #[serde(default)]
    pub fade: f64,
    /// Where the overlay moves over time (empty: it stays at `x`, `y`).
    #[serde(default)]
    pub motion: Vec<PathKey>,
    /// How it mixes with the picture below: "multiply", "screen", "overlay", …
    #[serde(default)]
    pub blend: Option<String>,
}

/// Captions drawn by the app: one full-frame transparent PNG per line, plus an
/// empty frame for the gaps between them.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EditCaptions {
    pub blank_png: String,
    pub items: Vec<CaptionFrame>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CaptionFrame {
    pub png_base64: String,
    pub start: f64,
    pub end: f64,
}

/// A full-frame transparent PNG (a title) shown from `start` to `end` on the timeline.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EditOverlay {
    #[serde(default)]
    pub png_base64: String,
    /// For an animated title: the frames of its entrance, then it holds the last one.
    #[serde(default)]
    pub frames: Vec<String>,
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
    /// Timeline spans (seconds) where this track is turned down, e.g. under a voice-over.
    #[serde(default)]
    pub duck: Vec<[f64; 2]>,
    #[serde(default = "duck_level")]
    pub duck_level: f64,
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
    #[serde(default)]
    pub layers: Vec<EditLayer>,
    #[serde(default)]
    pub captions: Option<EditCaptions>,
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

fn key_similarity() -> f64 {
    0.3
}

fn duck_level() -> f64 {
    0.3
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
