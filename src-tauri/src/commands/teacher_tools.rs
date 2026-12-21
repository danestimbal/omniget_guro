//! Backend for the GuroHub teacher tools: saving the files they make, opening
//! documents for Read Aloud, QR codes, and the Screen Pen overlay window.

use std::io::{Cursor, Read};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;

use base64::Engine as _;
use serde::Serialize;
use serde_json::json;
use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindowBuilder};
use tauri_plugin_dialog::DialogExt;

const MAX_SAVE_BYTES: usize = 96 * 1024 * 1024;
const MAX_OPEN_BYTES: u64 = 40 * 1024 * 1024;
const MAX_QR_CHARS: usize = 1800;

/// File kinds the teacher tools may save, with the label shown in the dialog.
pub fn save_kind(ext: &str) -> Option<(&'static str, &'static str)> {
    match ext.to_ascii_lowercase().as_str() {
        "pdf" => Some(("pdf", "PDF")),
        "png" => Some(("png", "PNG image")),
        "svg" => Some(("svg", "SVG image")),
        "csv" => Some(("csv", "CSV")),
        "txt" => Some(("txt", "Text")),
        _ => None,
    }
}

/// A file name that is safe on every system, without the extension.
pub fn safe_stem(name: &str) -> String {
    let cleaned: String = name
        .chars()
        .map(|c| {
            if c.is_alphanumeric() || matches!(c, ' ' | '-' | '_' | '(' | ')' | '.' | ',') {
                c
            } else {
                '-'
            }
        })
        .collect();
    let trimmed = cleaned.trim().trim_matches('.').trim();
    let short: String = trimmed.chars().take(80).collect();
    if short.trim().is_empty() {
        "GuroHub".to_string()
    } else {
        short.trim().to_string()
    }
}

fn with_ext(picked: PathBuf, ext: &str) -> PathBuf {
    let ok = picked
        .extension()
        .and_then(|e| e.to_str())
        .is_some_and(|e| e.eq_ignore_ascii_case(ext));
    if ok {
        return picked;
    }
    let mut name = picked.file_name().map(|n| n.to_os_string()).unwrap_or_default();
    name.push(format!(".{ext}"));
    picked.with_file_name(name)
}

fn decode_base64(raw: &str) -> Result<Vec<u8>, String> {
    let data = raw.split_once(',').map(|(_, d)| d).unwrap_or(raw);
    base64::engine::general_purpose::STANDARD
        .decode(data.trim())
        .map_err(|e| format!("The file data is damaged: {e}"))
}

/// Asks where to save, then writes the file. Returns the path, or None when
/// the teacher cancels the dialog.
#[tauri::command(root = "omniget_ipc")]
pub async fn teacher_save_file(
    app: AppHandle,
    file_name: String,
    ext: String,
    base64: String,
) -> Result<Option<String>, String> {
    let (ext, label) = save_kind(&ext).ok_or("This kind of file can't be saved here.")?;
    let bytes = decode_base64(&base64)?;
    if bytes.is_empty() || bytes.len() > MAX_SAVE_BYTES {
        return Err("The file is empty or too large.".into());
    }
    let suggested = format!("{}.{ext}", safe_stem(&file_name));
    let (tx, rx) = tokio::sync::oneshot::channel();
    let mut dialog = app.dialog().file().set_file_name(&suggested).add_filter(label, &[ext]);
    if let Some(dir) = dirs::download_dir() {
        dialog = dialog.set_directory(dir);
    }
    dialog.save_file(move |picked| {
        let _ = tx.send(picked.and_then(|p| p.into_path().ok()));
    });
    let Some(path) = rx.await.ok().flatten() else {
        return Ok(None);
    };
    let path = with_ext(path, ext);
    let out = path.clone();
    tokio::task::spawn_blocking(move || {
        let tmp = out.with_extension(format!("{ext}.part"));
        std::fs::write(&tmp, &bytes)?;
        std::fs::rename(&tmp, &out)
    })
    .await
    .map_err(|e| e.to_string())?
    .map_err(|e| format!("Could not save the file: {e}"))?;
    Ok(Some(path.to_string_lossy().into_owned()))
}

#[derive(Debug, Clone, Serialize)]
pub struct OpenedDoc {
    pub name: String,
    /// "text" (text is set) or "pdf" (base64 is set).
    pub kind: &'static str,
    pub text: Option<String>,
    pub base64: Option<String>,
}

const OPEN_KINDS: &[&str] = &["txt", "md", "csv", "docx", "pdf"];

/// Opens a document chosen by the teacher. Text and Word files come back as
/// text; PDFs come back as bytes for pdf.js.
#[tauri::command(root = "omniget_ipc")]
pub async fn teacher_open_document(
    app: AppHandle,
    kinds: Vec<String>,
) -> Result<Option<OpenedDoc>, String> {
    let wanted: Vec<&str> = OPEN_KINDS
        .iter()
        .copied()
        .filter(|k| kinds.iter().any(|w| w.eq_ignore_ascii_case(k)))
        .collect();
    if wanted.is_empty() {
        return Err("No file kinds were asked for.".into());
    }
    let (tx, rx) = tokio::sync::oneshot::channel();
    app.dialog()
        .file()
        .add_filter("Documents", &wanted)
        .pick_file(move |picked| {
            let _ = tx.send(picked.and_then(|p| p.into_path().ok()));
        });
    let Some(path) = rx.await.ok().flatten() else {
        return Ok(None);
    };
    tokio::task::spawn_blocking(move || read_document(&path, &wanted))
        .await
        .map_err(|e| e.to_string())?
        .map(Some)
}

fn read_document(path: &std::path::Path, wanted: &[&str]) -> Result<OpenedDoc, String> {
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_ascii_lowercase())
        .unwrap_or_default();
    if !wanted.contains(&ext.as_str()) {
        return Err("This kind of file can't be opened here.".into());
    }
    let size = std::fs::metadata(path).map_err(|e| e.to_string())?.len();
    if size > MAX_OPEN_BYTES {
        return Err("The file is too large (over 40 MB).".into());
    }
    let bytes = std::fs::read(path).map_err(|e| format!("Could not open the file: {e}"))?;
    let name = path
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_default();
    match ext.as_str() {
        "pdf" => Ok(OpenedDoc {
            name,
            kind: "pdf",
            text: None,
            base64: Some(base64::engine::general_purpose::STANDARD.encode(bytes)),
        }),
        "docx" => Ok(OpenedDoc {
            name,
            kind: "text",
            text: Some(docx_text(&bytes)?),
            base64: None,
        }),
        _ => {
            let text = String::from_utf8_lossy(&bytes);
            Ok(OpenedDoc {
                name,
                kind: "text",
                text: Some(text.trim_start_matches('\u{feff}').to_string()),
                base64: None,
            })
        }
    }
}

/// The plain text of a Word (.docx) file.
pub fn docx_text(bytes: &[u8]) -> Result<String, String> {
    let mut archive =
        zip::ZipArchive::new(Cursor::new(bytes)).map_err(|_| "This is not a Word (.docx) file.")?;
    let mut entry = archive
        .by_name("word/document.xml")
        .map_err(|_| "This Word file has no text.")?;
    if entry.size() > MAX_OPEN_BYTES {
        return Err("The Word file is too large.".into());
    }
    let mut xml = String::new();
    entry
        .read_to_string(&mut xml)
        .map_err(|e| format!("Could not read the Word file: {e}"))?;
    Ok(word_xml_text(&xml))
}

/// Text from WordprocessingML: runs of `w:t`, with tabs, breaks and one line
/// per paragraph.
pub fn word_xml_text(xml: &str) -> String {
    let mut out = String::new();
    let mut pos = 0;
    let mut in_text = false;
    while let Some(rel) = xml[pos..].find('<') {
        let start = pos + rel;
        if in_text {
            out.push_str(&unescape_xml(&xml[pos..start]));
        }
        let Some(end_rel) = xml[start..].find('>') else {
            break;
        };
        let tag = &xml[start + 1..start + end_rel];
        pos = start + end_rel + 1;
        let closing = tag.starts_with('/');
        let self_closing = tag.ends_with('/');
        let name = tag
            .trim_start_matches('/')
            .split(|c: char| c.is_whitespace() || c == '/')
            .next()
            .unwrap_or("");
        match name {
            "w:t" => in_text = !closing && !self_closing,
            "w:tab" if !closing => out.push('\t'),
            "w:br" | "w:cr" if !closing => out.push('\n'),
            "w:p" if closing || self_closing => out.push('\n'),
            _ => {}
        }
    }
    let mut tidy = String::with_capacity(out.len());
    let mut blank_run = 0;
    for line in out.lines() {
        let line = line.trim_end();
        if line.trim().is_empty() {
            blank_run += 1;
            if blank_run > 1 {
                continue;
            }
        } else {
            blank_run = 0;
        }
        tidy.push_str(line);
        tidy.push('\n');
    }
    tidy.trim().to_string()
}

fn unescape_xml(raw: &str) -> String {
    if !raw.contains('&') {
        return raw.to_string();
    }
    let mut out = String::with_capacity(raw.len());
    let mut rest = raw;
    while let Some(amp) = rest.find('&') {
        out.push_str(&rest[..amp]);
        let after = &rest[amp..];
        let Some(semi) = after.find(';').filter(|s| *s <= 10) else {
            out.push('&');
            rest = &after[1..];
            continue;
        };
        let entity = &after[1..semi];
        let ch = match entity {
            "lt" => Some('<'),
            "gt" => Some('>'),
            "amp" => Some('&'),
            "quot" => Some('"'),
            "apos" => Some('\''),
            e if e.starts_with("#x") || e.starts_with("#X") => {
                u32::from_str_radix(&e[2..], 16).ok().and_then(char::from_u32)
            }
            e if e.starts_with('#') => e[1..].parse::<u32>().ok().and_then(char::from_u32),
            _ => None,
        };
        match ch {
            Some(c) => {
                out.push(c);
                rest = &after[semi + 1..];
            }
            None => {
                out.push('&');
                rest = &after[1..];
            }
        }
    }
    out.push_str(rest);
    out
}

#[derive(Debug, Clone, Serialize)]
pub struct QrMatrix {
    pub size: usize,
    /// Row by row, true for a dark module.
    pub modules: Vec<bool>,
}

pub fn qr_matrix(text: &str, ecc: &str) -> Result<QrMatrix, String> {
    use qrcode::{Color, EcLevel, QrCode};
    if text.is_empty() {
        return Err("Type a link or some text first.".into());
    }
    if text.chars().count() > MAX_QR_CHARS {
        return Err(format!("That is too long for a QR code (over {MAX_QR_CHARS} characters)."));
    }
    let level = match ecc {
        "L" => EcLevel::L,
        "Q" => EcLevel::Q,
        "H" => EcLevel::H,
        _ => EcLevel::M,
    };
    let code = QrCode::with_error_correction_level(text.as_bytes(), level)
        .map_err(|_| "That is too long for a QR code at this strength.".to_string())?;
    Ok(QrMatrix {
        size: code.width(),
        modules: code.to_colors().into_iter().map(|c| c == Color::Dark).collect(),
    })
}

#[tauri::command(root = "omniget_ipc")]
pub fn teacher_qr(text: String, ecc: String) -> Result<QrMatrix, String> {
    qr_matrix(&text, &ecc)
}

// ---------------------------------------------------------------------------
// Screen Pen: a see-through window over the whole screen to draw on.

pub const PEN_LABEL: &str = "screen-pen";
pub const PEN_EVENT: &str = "screen-pen://state";

/// Global keys while Screen Pen is open, and what they do.
pub const PEN_KEYS: [(&str, &str); 3] = [
    ("ctrl+alt+p", "toggle"),
    ("ctrl+alt+c", "clear"),
    ("ctrl+alt+q", "close"),
];

static PEN_DRAWING: AtomicBool = AtomicBool::new(false);
static PEN_REGISTERED: Mutex<Vec<tauri_plugin_global_shortcut::Shortcut>> = Mutex::new(Vec::new());

fn pen_state(open: bool) -> serde_json::Value {
    json!({ "open": open, "drawing": open && PEN_DRAWING.load(Ordering::Relaxed) })
}

fn emit_pen(app: &AppHandle, extra: Option<&str>) {
    let open = app.get_webview_window(PEN_LABEL).is_some();
    let mut state = pen_state(open);
    if let Some(action) = extra {
        state["action"] = json!(action);
    }
    let _ = app.emit(PEN_EVENT, state);
}

fn set_drawing(app: &AppHandle, drawing: bool) -> Result<(), String> {
    let window = app
        .get_webview_window(PEN_LABEL)
        .ok_or("Screen Pen is not open.")?;
    window
        .set_ignore_cursor_events(!drawing)
        .map_err(|e| e.to_string())?;
    PEN_DRAWING.store(drawing, Ordering::Relaxed);
    if drawing {
        let _ = window.set_always_on_top(true);
        let _ = window.set_focus();
    }
    emit_pen(app, None);
    Ok(())
}

fn register_pen_keys(app: &AppHandle) {
    use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};
    let mut registered = PEN_REGISTERED.lock().unwrap_or_else(|e| e.into_inner());
    if !registered.is_empty() {
        return;
    }
    let gs = app.global_shortcut();
    for (keys, action) in PEN_KEYS {
        let Ok(shortcut) = keys.parse::<Shortcut>() else {
            continue;
        };
        if gs.is_registered(shortcut) {
            continue;
        }
        let res = gs.on_shortcut(shortcut, move |app, _, event| {
            if event.state != ShortcutState::Pressed {
                return;
            }
            let app = app.clone();
            match action {
                "toggle" => {
                    let next = !PEN_DRAWING.load(Ordering::Relaxed);
                    let _ = set_drawing(&app, next);
                }
                "clear" => emit_pen(&app, Some("clear")),
                _ => {
                    tauri::async_runtime::spawn(async move {
                        let _ = close_pen(&app);
                    });
                }
            }
        });
        match res {
            Ok(()) => registered.push(shortcut),
            Err(e) => tracing::warn!("[screen-pen] {keys} not registered: {e}"),
        }
    }
}

fn unregister_pen_keys(app: &AppHandle) {
    use tauri_plugin_global_shortcut::GlobalShortcutExt;
    let keys: Vec<_> = std::mem::take(&mut *PEN_REGISTERED.lock().unwrap_or_else(|e| e.into_inner()));
    for shortcut in keys {
        let _ = app.global_shortcut().unregister(shortcut);
    }
}

fn close_pen(app: &AppHandle) -> Result<(), String> {
    unregister_pen_keys(app);
    PEN_DRAWING.store(false, Ordering::Relaxed);
    if let Some(window) = app.get_webview_window(PEN_LABEL) {
        window.close().map_err(|e| e.to_string())?;
    }
    let _ = app.emit(PEN_EVENT, pen_state(false));
    Ok(())
}

#[tauri::command(root = "omniget_ipc")]
pub async fn screen_pen_open(app: AppHandle) -> Result<serde_json::Value, String> {
    if app.get_webview_window(PEN_LABEL).is_some() {
        register_pen_keys(&app);
        set_drawing(&app, true)?;
        return Ok(pen_state(true));
    }
    let monitor = app
        .get_webview_window("main")
        .and_then(|w| w.current_monitor().ok().flatten())
        .or_else(|| app.primary_monitor().ok().flatten())
        .ok_or("No screen was found.")?;
    let window = crate::core::portable::with_dev_webview_dir(WebviewWindowBuilder::new(
        &app,
        PEN_LABEL,
        WebviewUrl::App("/pen-overlay".into()),
    ))
    .title("Screen Pen")
    .decorations(false)
    .transparent(true)
    .shadow(false)
    .resizable(false)
    .always_on_top(true)
    .skip_taskbar(true)
    .focused(true)
    .visible(false)
    .build()
    .map_err(|e| format!("Screen Pen could not open: {e}"))?;
    let _ = window.set_position(*monitor.position());
    let _ = window.set_size(*monitor.size());
    let _ = window.show();
    let closing_app = app.clone();
    window.on_window_event(move |event| {
        if matches!(event, tauri::WindowEvent::Destroyed) {
            unregister_pen_keys(&closing_app);
            PEN_DRAWING.store(false, Ordering::Relaxed);
            let _ = closing_app.emit(PEN_EVENT, pen_state(false));
        }
    });
    register_pen_keys(&app);
    set_drawing(&app, true)?;
    Ok(pen_state(true))
}

#[tauri::command(root = "omniget_ipc")]
pub async fn screen_pen_set_drawing(
    app: AppHandle,
    drawing: bool,
) -> Result<serde_json::Value, String> {
    set_drawing(&app, drawing)?;
    Ok(pen_state(true))
}

#[tauri::command(root = "omniget_ipc")]
pub async fn screen_pen_close(app: AppHandle) -> Result<serde_json::Value, String> {
    close_pen(&app)?;
    Ok(pen_state(false))
}

#[tauri::command(root = "omniget_ipc")]
pub fn screen_pen_state(app: AppHandle) -> serde_json::Value {
    pen_state(app.get_webview_window(PEN_LABEL).is_some())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    #[test]
    fn only_known_kinds_can_be_saved() {
        assert_eq!(save_kind("PDF"), Some(("pdf", "PDF")));
        assert_eq!(save_kind("png").map(|k| k.0), Some("png"));
        assert_eq!(save_kind("exe"), None);
        assert_eq!(save_kind("html"), None);
    }

    #[test]
    fn file_names_are_made_safe() {
        assert_eq!(safe_stem("Grade 5 - Rizal: Certificates"), "Grade 5 - Rizal- Certificates");
        assert_eq!(safe_stem("../../evil"), "-..-evil");
        assert_eq!(safe_stem("   "), "GuroHub");
        assert_eq!(safe_stem(&"a".repeat(200)).len(), 80);
        assert_eq!(safe_stem("Seat plan ñ"), "Seat plan ñ");
    }

    #[test]
    fn the_extension_is_added_when_missing() {
        assert_eq!(with_ext(PathBuf::from("a/b"), "pdf"), PathBuf::from("a/b.pdf"));
        assert_eq!(with_ext(PathBuf::from("a/b.PDF"), "pdf"), PathBuf::from("a/b.PDF"));
    }

    #[test]
    fn word_text_keeps_paragraphs_tabs_and_entities() {
        let xml = r#"<w:document><w:body><w:p><w:r><w:t>Ang</w:t></w:r><w:r><w:t xml:space="preserve"> pagong &amp; matsing</w:t></w:r></w:p><w:p/><w:p/><w:p><w:r><w:t>Line</w:t><w:tab/><w:t>two</w:t><w:br/><w:t>&#241;o</w:t></w:r></w:p><w:tbl><w:tr><w:tc><w:p><w:r><w:t>cell</w:t></w:r></w:p></w:tc></w:tr></w:tbl></w:body></w:document>"#;
        assert_eq!(word_xml_text(xml), "Ang pagong & matsing\n\nLine\ttwo\nño\ncell");
    }

    #[test]
    fn docx_files_are_read_and_others_refused() {
        let mut buf = Cursor::new(Vec::new());
        {
            let mut zip = zip::ZipWriter::new(&mut buf);
            zip.start_file("word/document.xml", zip::write::SimpleFileOptions::default())
                .unwrap();
            zip.write_all(b"<w:p><w:r><w:t>Hello class</w:t></w:r></w:p>").unwrap();
            zip.finish().unwrap();
        }
        assert_eq!(docx_text(buf.get_ref()).unwrap(), "Hello class");
        assert!(docx_text(b"not a zip").is_err());
    }

    #[test]
    fn qr_codes_have_square_matrices() {
        let qr = qr_matrix("https://gurohub.com", "M").unwrap();
        assert!(qr.size >= 21);
        assert_eq!(qr.modules.len(), qr.size * qr.size);
        assert!(qr.modules[0], "finder pattern corner is dark");
        let high = qr_matrix("https://gurohub.com", "H").unwrap();
        assert!(high.size >= qr.size);
        assert!(qr_matrix("", "M").is_err());
        assert!(qr_matrix(&"x".repeat(MAX_QR_CHARS + 1), "M").is_err());
    }

    #[test]
    fn pen_keys_parse() {
        for (keys, _) in PEN_KEYS {
            assert!(keys.parse::<tauri_plugin_global_shortcut::Shortcut>().is_ok(), "{keys}");
        }
    }
}
