//! Video Editor commands: read a file's details, render the edit, cancel a render.

use std::collections::HashMap;
use std::path::Path;
use std::sync::Mutex;

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};
use tokio_util::sync::CancellationToken;

use omniget_convert::editor::{self, job, EditOutcome, EditRequest, MediaInfo};

static JOBS: Mutex<Option<HashMap<String, CancellationToken>>> = Mutex::new(None);

#[derive(Debug, Clone, Serialize)]
struct Progress<'a> {
    job_id: &'a str,
    percent: f64,
    stage: &'static str,
}

/// Reads a video, photo or sound file and lets the page preview it.
#[tauri::command(root = "omniget_ipc")]
pub async fn editor_probe(app: AppHandle, path: String) -> Result<MediaInfo, String> {
    let info = editor::probe(Path::new(&path)).await?;
    let _ = app.asset_protocol_scope().allow_file(&path);
    Ok(info)
}

/// Renders the edit into one MP4 and reports progress on "editor-render-progress".
#[tauri::command(root = "omniget_ipc")]
pub async fn editor_render(app: AppHandle, job_id: String, request: EditRequest) -> Result<EditOutcome, String> {
    let token = CancellationToken::new();
    if let Ok(mut map) = JOBS.lock() {
        map.get_or_insert_with(HashMap::new).insert(job_id.clone(), token.clone());
    }
    let last = Mutex::new(-1.0f64);
    let report = |fraction: f64, stage: &'static str| {
        let percent = (fraction * 100.0).clamp(0.0, 100.0).floor();
        let changed = last
            .lock()
            .map(|mut l| {
                let c = percent > *l || stage != "rendering";
                if c {
                    *l = percent;
                }
                c
            })
            .unwrap_or(false);
        if changed {
            let _ = app.emit("editor-render-progress", Progress { job_id: &job_id, percent, stage });
        }
    };
    let result = job::render(&request, &token, &report).await;
    if let Ok(mut map) = JOBS.lock() {
        if let Some(m) = map.as_mut() {
            m.remove(&job_id);
        }
    }
    if let Ok(out) = &result {
        let _ = app.asset_protocol_scope().allow_file(&out.output);
    }
    result
}

#[tauri::command(root = "omniget_ipc")]
pub fn editor_cancel(job_id: String) {
    if let Ok(map) = JOBS.lock() {
        if let Some(t) = map.as_ref().and_then(|m| m.get(&job_id)) {
            t.cancel();
        }
    }
}

/// The largest voice-over the page may send (about 50 minutes of speech).
const MAX_RECORDING_BYTES: usize = 40 * 1024 * 1024;

/// Saves a voice-over recorded in the editor as an M4A file in the app's data
/// folder, lets the page play it, and returns its details.
#[tauri::command(root = "omniget_ipc")]
pub async fn editor_save_recording(app: AppHandle, audio_b64: String) -> Result<MediaInfo, String> {
    use base64::Engine as _;
    if audio_b64.len() > MAX_RECORDING_BYTES * 4 / 3 + 8 {
        return Err("The recording is too long. Record it in shorter parts.".into());
    }
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(audio_b64.trim())
        .map_err(|_| "The recording could not be read.".to_string())?;
    let folder = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("The editor could not find its data folder: {e}"))?
        .join("editor-recordings");
    let path = job::store_recording(&bytes, &folder).await?;
    let path = path.to_string_lossy().into_owned();
    let info = editor::probe(Path::new(&path)).await?;
    let _ = app.asset_protocol_scope().allow_file(&path);
    Ok(info)
}

/// Reads a .cube colour LUT for the preview (the render reads the file itself).
#[tauri::command(root = "omniget_ipc")]
pub async fn editor_read_lut(path: String) -> Result<String, String> {
    let p = Path::new(&path);
    let is_cube = p.extension().and_then(|e| e.to_str()).is_some_and(|e| e.eq_ignore_ascii_case("cube"));
    if !is_cube {
        return Err("Pick a .cube LUT file.".into());
    }
    let meta = tokio::fs::metadata(p).await.map_err(|_| "The LUT file could not be found.".to_string())?;
    if meta.len() > 32 * 1024 * 1024 {
        return Err("The LUT file is too big (over 32 MB).".into());
    }
    tokio::fs::read_to_string(p).await.map_err(|_| "The LUT file could not be read as text.".to_string())
}
