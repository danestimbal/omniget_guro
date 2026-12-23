//! Reading Check: turns a learner's recorded reading into text with the offline
//! Whisper model, so the page can suggest miscues for the teacher to confirm.
//! The audio is written to a temporary file only while it is transcribed.

use base64::Engine as _;
use omniget_audio::asr;
use serde::Serialize;

/// Good enough for Filipino and English children's reading; about 250 MB, once.
pub const READING_MODEL: &str = "whisper-small";
/// A few minutes of compressed speech is well under this.
const MAX_AUDIO_BYTES: usize = 40 * 1024 * 1024;

#[derive(Serialize)]
pub struct ReadingAsrStatus {
    pub ready: bool,
    pub model: &'static str,
    pub model_bytes: u64,
    pub runtime_installed: bool,
    pub available: bool,
}

#[tauri::command(root = "omniget_ipc")]
pub fn reading_asr_status() -> ReadingAsrStatus {
    let st = asr::status();
    ReadingAsrStatus {
        ready: asr::is_ready(Some(READING_MODEL)),
        model: READING_MODEL,
        model_bytes: asr::models::find(READING_MODEL)
            .map(asr::models::total_bytes)
            .unwrap_or(0),
        runtime_installed: st.runtime_installed,
        available: st.runtime_installed || st.runtime_downloadable,
    }
}

#[derive(Serialize)]
pub struct ReadingTranscript {
    pub text: String,
    pub lang: String,
}

fn language(lang: Option<&str>) -> Option<&'static str> {
    match lang.map(|l| l.trim().to_ascii_lowercase()).as_deref() {
        Some("fil") | Some("tl") => Some("tl"),
        Some("en") => Some("en"),
        _ => None,
    }
}

fn decode(audio_b64: &str) -> Result<Vec<u8>, String> {
    if audio_b64.len() > MAX_AUDIO_BYTES / 3 * 4 + 4 {
        return Err("READING_TOO_LONG: the recording is too long".into());
    }
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(audio_b64.trim())
        .map_err(|_| "READING_BAD_AUDIO: the recording could not be read".to_string())?;
    if bytes.is_empty() {
        return Err("READING_BAD_AUDIO: the recording is empty".into());
    }
    Ok(bytes)
}

#[tauri::command(root = "omniget_ipc")]
pub async fn reading_transcribe(
    audio_b64: String,
    lang: Option<String>,
    duration_ms: Option<u64>,
) -> Result<ReadingTranscript, String> {
    if !asr::is_ready(Some(READING_MODEL)) {
        return Err("READING_NO_MODEL: download speech recognition first".into());
    }
    let bytes = decode(&audio_b64)?;
    let file = tempfile::Builder::new()
        .prefix("gurohub-reading-")
        .suffix(".webm")
        .tempfile()
        .map_err(|e| format!("READING_TEMP: {e}"))?;
    std::fs::write(file.path(), &bytes).map_err(|e| format!("READING_TEMP: {e}"))?;
    let transcript = asr::transcribe_input(
        file.path().as_os_str(),
        duration_ms,
        language(lang.as_deref()),
        Some(READING_MODEL),
        |_| {},
    )
    .await
    .map_err(|e| format!("READING_TRANSCRIBE: {e}"))?;
    Ok(ReadingTranscript {
        text: transcript.text,
        lang: transcript.lang,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn languages_map_to_whisper_codes() {
        assert_eq!(language(Some("fil")), Some("tl"));
        assert_eq!(language(Some("TL")), Some("tl"));
        assert_eq!(language(Some("en")), Some("en"));
        assert_eq!(language(Some("auto")), None);
        assert_eq!(language(None), None);
    }

    #[test]
    fn audio_is_decoded_and_checked() {
        assert_eq!(decode("aGVsbG8=").unwrap(), b"hello");
        assert!(decode("").unwrap_err().starts_with("READING_BAD_AUDIO"));
        assert!(decode("not base64!").unwrap_err().starts_with("READING_BAD_AUDIO"));
        let huge = "A".repeat(MAX_AUDIO_BYTES / 3 * 4 + 8);
        assert!(decode(&huge).unwrap_err().starts_with("READING_TOO_LONG"));
    }

    #[test]
    fn the_reading_model_exists() {
        assert!(asr::models::find(READING_MODEL).is_some());
    }
}
