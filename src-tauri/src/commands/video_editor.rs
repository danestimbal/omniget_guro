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
