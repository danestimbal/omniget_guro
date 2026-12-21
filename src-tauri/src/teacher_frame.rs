//! Support for the GuroHub teacher dashboard embedded in the main window's
//! /study page: the helper script that runs inside that frame, and what to do
//! when a page in the main window asks for a new window.

use tauri::webview::NewWindowResponse;
use tauri::{AppHandle, Runtime};

/// Runs in every frame of the main window; it only acts inside gurohub.com.
pub const FRAME_SCRIPT: &str = include_str!("teacher_frame.js");

#[derive(Debug, PartialEq, Eq)]
pub enum NewWindowAction {
    /// Let WebView2 open its own small window (used for print previews).
    AllowPopup,
    /// Open the address in the system browser instead.
    OpenInBrowser,
    Deny,
}

pub fn new_window_action(url: &url::Url) -> NewWindowAction {
    match url.scheme() {
        "http" | "https" => NewWindowAction::OpenInBrowser,
        "about" if url.path() == "blank" => NewWindowAction::AllowPopup,
        _ => NewWindowAction::Deny,
    }
}

pub fn handle_new_window<R: Runtime>(app: &AppHandle<R>, url: url::Url) -> NewWindowResponse<R> {
    match new_window_action(&url) {
        NewWindowAction::AllowPopup => NewWindowResponse::Allow,
        NewWindowAction::OpenInBrowser => {
            #[allow(deprecated)]
            {
                use tauri_plugin_shell::ShellExt;
                if let Err(e) = app.shell().open(url.as_str(), None) {
                    tracing::warn!("[teacher] could not open {url} in the browser: {e}");
                }
            }
            NewWindowResponse::Deny
        }
        NewWindowAction::Deny => NewWindowResponse::Deny,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn action(u: &str) -> NewWindowAction {
        new_window_action(&url::Url::parse(u).unwrap())
    }

    #[test]
    fn web_links_go_to_the_browser() {
        assert_eq!(action("https://gurohub.com/?tab=dll"), NewWindowAction::OpenInBrowser);
        assert_eq!(action("http://example.com/"), NewWindowAction::OpenInBrowser);
    }

    #[test]
    fn blank_popups_are_allowed_for_printing() {
        assert_eq!(action("about:blank"), NewWindowAction::AllowPopup);
    }

    #[test]
    fn other_schemes_are_refused() {
        assert_eq!(action("file:///C:/Windows/system32/calc.exe"), NewWindowAction::Deny);
        assert_eq!(action("javascript:alert(1)"), NewWindowAction::Deny);
        assert_eq!(action("tauri://localhost/"), NewWindowAction::Deny);
        assert_eq!(action("about:srcdoc"), NewWindowAction::Deny);
    }

    #[test]
    fn frame_script_only_acts_on_gurohub() {
        assert!(FRAME_SCRIPT.contains(r#"location.origin !== "https://gurohub.com""#));
        assert!(FRAME_SCRIPT.contains("APP_ORIGINS.indexOf(event.origin) === -1"));
    }
}
