//! Commands the GuroHub login screen and Study call that upstream no longer
//! exposes to the frontend.

use serde::{Deserialize, Serialize};
use tauri::AppHandle;

use super::auth_webview::{AuthWebviewRequest, AuthWebviewResult};
use crate::cookies::{parsers, storage};

/// Google / Apple sign-in. `ipc_guard` keeps it out of reach of remote pages.
#[tauri::command(root = "omniget_ipc")]
pub async fn open_auth_webview(
    app: AppHandle,
    request: AuthWebviewRequest,
) -> Result<AuthWebviewResult, String> {
    super::auth_webview::open_auth_webview(app, request).await
}

#[derive(Debug, Serialize)]
pub struct CookieJsonEntry {
    pub name: String,
    pub value: String,
    pub domain: String,
    pub path: String,
    pub secure: bool,
    pub expires: i64,
    #[serde(rename = "httpOnly")]
    pub http_only: bool,
}

#[derive(Debug, Deserialize)]
pub struct ReadAsJsonRequest {
    pub domain: String,
    #[serde(default)]
    pub slug: Option<String>,
}

/// Study's SoundCloud connection reads the cookies saved for SoundCloud. It is
/// the only caller, so no other site's cookies are handed to the frontend.
#[tauri::command(root = "omniget_ipc")]
pub async fn cookies_read_as_json(
    request: ReadAsJsonRequest,
) -> Result<Vec<CookieJsonEntry>, String> {
    if crate::cookies::root_domain_of(&request.domain) != "soundcloud.com" {
        return Err("cookies are only readable for soundcloud.com".to_string());
    }
    let slug = request.slug.as_deref().unwrap_or("_default");
    let content = storage::read_account_file(&request.domain, slug).map_err(|e| e.to_string())?;
    let parsed = parsers::parse_netscape(&content).map_err(|e| e.to_string())?;
    Ok(parsed
        .into_iter()
        .map(|c| CookieJsonEntry {
            name: c.name,
            value: c.value,
            domain: c.domain,
            path: c.path,
            secure: c.secure,
            expires: c.expires,
            http_only: c.http_only,
        })
        .collect())
}
