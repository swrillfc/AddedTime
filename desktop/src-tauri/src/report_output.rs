//! Hands a finished report PDF to the rest of the Mac: a viewer, a folder, or
//! an email draft. The app itself never sends anything.

use serde::Serialize;
use std::{
    fs, io,
    path::{Path, PathBuf},
    process::Command,
    sync::mpsc,
    time::{Duration, SystemTime},
};
use tauri::{AppHandle, Manager};
use tauri_plugin_dialog::DialogExt;

const KEEP: Duration = Duration::from_secs(7 * 24 * 60 * 60);

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
pub enum EmailResult {
    Opened,
    NoMailApp,
}

/// Files another program was asked to open. It may still be reading them, so
/// they stay a week. Not part of a backup.
fn outbox(data_dir: &Path) -> PathBuf {
    data_dir.join("outbox")
}

/// Writes the PDF under the name the recipient will see, in a folder of its own
/// so that two matches between the same teams cannot replace each other.
fn put(data_dir: &Path, file_name: &str, bytes: &[u8]) -> io::Result<PathBuf> {
    let plain = Path::new(file_name).file_name().is_some_and(|n| n == file_name);
    if !plain || file_name.starts_with('.') || !file_name.ends_with(".pdf") {
        return Err(io::Error::new(io::ErrorKind::InvalidInput, "not a PDF file name"));
    }
    fs::create_dir_all(outbox(data_dir))?;
    let folder = tempfile::Builder::new().prefix("report-").tempdir_in(outbox(data_dir))?.keep();
    let path = folder.join(file_name);
    fs::write(&path, bytes)?;
    Ok(path)
}

/// Removes what was handed over more than a week ago. Failures wait for the next start.
pub fn clean_outbox(data_dir: &Path, now: SystemTime) {
    let Ok(entries) = fs::read_dir(outbox(data_dir)) else { return };
    for entry in entries.flatten() {
        let written = entry.metadata().and_then(|m| m.modified());
        if written.is_ok_and(|at| now.duration_since(at).is_ok_and(|age| age > KEEP)) {
            let _ = fs::remove_dir_all(entry.path());
        }
    }
}

fn put_in_outbox(app: &AppHandle, file_name: &str, bytes: &[u8]) -> Result<PathBuf, String> {
    let data_dir = app.path().app_config_dir().map_err(|e| e.to_string())?;
    put(&data_dir, file_name, bytes).map_err(|e| e.to_string())
}

/// Opens the PDF in the usual viewer, Preview on most Macs.
#[tauri::command]
pub async fn open_report_pdf(app: AppHandle, file_name: String, bytes: Vec<u8>) -> Result<(), String> {
    let path = put_in_outbox(&app, &file_name, &bytes)?;
    if open_with_system(path.as_os_str())? { Ok(()) } else { Err("No app on this computer opened the PDF.".into()) }
}

pub fn open_with_system(target: &std::ffi::OsStr) -> Result<bool, String> {
    let opener = if cfg!(target_os = "macos") { "open" } else { "xdg-open" };
    Ok(Command::new(opener).arg(target).status().map_err(|e| e.to_string())?.success())
}

/// Asks where to save it. False if the dialog was closed.
#[tauri::command]
pub async fn save_report_pdf(app: AppHandle, file_name: String, bytes: Vec<u8>) -> Result<bool, String> {
    let dialog = app.dialog().file().set_file_name(&file_name).add_filter("PDF", &["pdf"]);
    let Some(chosen) = dialog.blocking_save_file() else { return Ok(false) };
    let path = chosen.into_path().map_err(|e| e.to_string())?;
    fs::write(path, bytes).map_err(|e| e.to_string())?;
    Ok(true)
}

/// Asks where to save a table. False if the dialog was closed.
#[tauri::command]
pub async fn save_csv(app: AppHandle, file_name: String, text: String) -> Result<bool, String> {
    let dialog = app.dialog().file().set_file_name(&file_name).add_filter("CSV", &["csv"]);
    let Some(chosen) = dialog.blocking_save_file() else { return Ok(false) };
    let path = chosen.into_path().map_err(|e| e.to_string())?;
    // The mark at the start tells Excel the text is UTF-8.
    fs::write(path, format!("\u{feff}{text}")).map_err(|e| e.to_string())?;
    Ok(true)
}

/// Opens a draft in the mail app with the PDF attached.
#[tauri::command]
pub async fn draft_report_email(
    app: AppHandle,
    to: Vec<String>,
    subject: String,
    body: String,
    file_name: String,
    bytes: Vec<u8>,
) -> Result<EmailResult, String> {
    if !cfg!(target_os = "macos") {
        return Ok(EmailResult::NoMailApp);
    }
    let path = put_in_outbox(&app, &file_name, &bytes)?;
    // AppKit may only be used on the main thread.
    let (send, receive) = mpsc::channel();
    app.run_on_main_thread(move || {
        let _ = send.send(mail::compose(&to, &subject, &body, &path));
    })
    .map_err(|e| e.to_string())?;
    receive.recv().map_err(|e| e.to_string())
}

#[cfg(target_os = "macos")]
#[path = "mail_macos.rs"]
mod mail;

#[cfg(not(target_os = "macos"))]
mod mail {
    pub fn compose(_: &[String], _: &str, _: &str, _: &std::path::Path) -> super::EmailResult {
        super::EmailResult::NoMailApp
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_file_keeps_its_name_and_never_replaces_another() {
        let data = tempfile::tempdir().unwrap();
        let a = put(data.path(), "Match Report A vs B v1.0.pdf", b"one").unwrap();
        let b = put(data.path(), "Match Report A vs B v1.0.pdf", b"two").unwrap();
        assert_eq!(a.file_name().unwrap(), "Match Report A vs B v1.0.pdf");
        assert_eq!((fs::read(&a).unwrap(), fs::read(&b).unwrap()), (b"one".to_vec(), b"two".to_vec()));
        assert!(a.starts_with(data.path().join("outbox")));
    }

    #[test]
    fn a_name_cannot_leave_the_folder() {
        let data = tempfile::tempdir().unwrap();
        for name in ["../x.pdf", "a/b.pdf", "/etc/x.pdf", ".hidden.pdf", "..", "", "x.app"] {
            assert!(put(data.path(), name, b"x").is_err(), "{name}");
        }
        assert_eq!(fs::read_dir(data.path()).unwrap().count(), 0);
    }

    #[test]
    fn only_old_files_in_the_outbox_are_removed() {
        let data = tempfile::tempdir().unwrap();
        let sent = put(data.path(), "old.pdf", b"x").unwrap();
        fs::write(data.path().join("addedtime.db"), "db").unwrap();
        let now = SystemTime::now();
        clean_outbox(data.path(), now + KEEP - Duration::from_secs(60));
        assert!(sent.exists());
        clean_outbox(data.path(), now + KEEP + Duration::from_secs(60));
        assert!(!sent.exists());
        assert_eq!(fs::read_dir(data.path().join("outbox")).unwrap().count(), 0);
        assert!(data.path().join("addedtime.db").exists());
        clean_outbox(&data.path().join("missing"), now);
    }
}
