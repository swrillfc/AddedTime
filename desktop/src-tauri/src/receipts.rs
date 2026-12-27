//! Receipts, certificates and watch recordings, copied into the data folder so
//! that backups hold them. The page only ever names a copy, never another file.

use serde::Serialize;
use sha2::{Digest, Sha256};
use std::{fs, io, path::Path};
use tauri::{AppHandle, Manager};
use tauri_plugin_dialog::DialogExt;

/// Both are also in the list of folders a backup holds.
const FOLDER: &str = "receipts";
const WORKOUTS: &str = "workouts";
const WORKOUT_KINDS: [&str; 3] = ["fit", "gpx", "tcx"];
const MOST_WORKOUT_BYTES: usize = 50 * 1024 * 1024;
const MOST_BYTES: u64 = 25 * 1024 * 1024;
const KINDS: [(&str, &str); 5] = [
    ("pdf", "application/pdf"),
    ("jpg", "image/jpeg"),
    ("jpeg", "image/jpeg"),
    ("png", "image/png"),
    ("heic", "image/heic"),
];

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct StoredFile {
    rel_path: String,
    original_name: String,
    mime: String,
    bytes: u64,
    sha256: String,
}

fn kind_of(path: &Path) -> Option<(&'static str, &'static str)> {
    let ext = path.extension()?.to_str()?.to_ascii_lowercase();
    KINDS.into_iter().find(|(known, _)| *known == ext)
}

/// A new file under a name of its own: its path in the data folder, and its fingerprint.
fn keep(data_dir: &Path, folder: &str, ext: &str, bytes: &[u8]) -> Result<(String, String), String> {
    let text = |e: io::Error| e.to_string();
    let dir = data_dir.join(folder);
    fs::create_dir_all(&dir).map_err(text)?;
    let mut copy = tempfile::Builder::new()
        .prefix("file-")
        .suffix(&format!(".{ext}"))
        .rand_bytes(12)
        .tempfile_in(&dir)
        .map_err(text)?;
    io::Write::write_all(&mut copy, bytes).map_err(text)?;
    copy.as_file().sync_all().map_err(text)?;
    let (_, path) = copy.keep().map_err(|e| e.to_string())?;
    let name = path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    let sha256 = Sha256::digest(bytes).iter().map(|b| format!("{b:02x}")).collect();
    Ok((format!("{folder}/{name}"), sha256))
}

/// Two copies of one file are two files, so that removing one leaves the other.
fn store(data_dir: &Path, source: &Path) -> Result<StoredFile, String> {
    let (ext, mime) = kind_of(source).ok_or("Choose a PDF, JPEG, PNG or HEIC file.")?;
    let text = |e: io::Error| e.to_string();
    if fs::metadata(source).map_err(text)?.len() > MOST_BYTES {
        return Err("This file is larger than 25 MB.".into());
    }
    let bytes = fs::read(source).map_err(text)?;
    let (rel_path, sha256) = keep(data_dir, FOLDER, ext, &bytes)?;
    let original_name = source.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    Ok(StoredFile { rel_path, original_name, mime: mime.into(), bytes: bytes.len() as u64, sha256 })
}

/// Only a file directly inside one of the two folders, of a kind the app stores there.
fn locate(data_dir: &Path, rel_path: &str) -> Result<std::path::PathBuf, String> {
    let (folder, name) = rel_path.split_once('/').unwrap_or_default();
    let plain = Path::new(name).file_name().is_some_and(|n| n == name) && !name.contains('\\');
    let known = match folder {
        FOLDER => kind_of(Path::new(name)).is_some(),
        WORKOUTS => WORKOUT_KINDS.iter().any(|ext| name.ends_with(&format!(".{ext}"))),
        _ => false,
    };
    if !plain || !known {
        return Err("This is not a stored file.".into());
    }
    Ok(data_dir.join(folder).join(name))
}

fn data_dir(app: &AppHandle) -> Result<std::path::PathBuf, String> {
    app.path().app_config_dir().map_err(|e| e.to_string())
}

/// Asks for a file and keeps a copy. Null if the dialog was closed.
#[tauri::command]
pub async fn add_receipt(app: AppHandle) -> Result<Option<StoredFile>, String> {
    let kinds = KINDS.map(|(ext, _)| ext);
    let Some(chosen) = app.dialog().file().add_filter("PDF or picture", &kinds).blocking_pick_file() else {
        return Ok(None);
    };
    let source = chosen.into_path().map_err(|e| e.to_string())?;
    store(&data_dir(&app)?, &source).map(Some)
}

#[tauri::command]
pub async fn open_receipt(app: AppHandle, rel_path: String) -> Result<(), String> {
    let path = locate(&data_dir(&app)?, &rel_path)?;
    if !path.exists() {
        return Err("The file is missing. A backup may still have it.".into());
    }
    if crate::report_output::open_with_system(path.as_os_str())? {
        Ok(())
    } else {
        Err("No app opened the file.".into())
    }
}

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct KeptWorkout {
    rel_path: String,
    sha256: String,
}

/// The page has the file already, to read it, and sends its bytes with the kind in a header.
#[tauri::command(async)]
pub fn keep_workout(app: AppHandle, request: tauri::ipc::Request<'_>) -> Result<KeptWorkout, String> {
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err("The file did not arrive.".into());
    };
    let kind = request.headers().get("kind").and_then(|k| k.to_str().ok()).unwrap_or_default();
    store_workout(&data_dir(&app)?, kind, bytes)
}

fn store_workout(data_dir: &Path, kind: &str, bytes: &[u8]) -> Result<KeptWorkout, String> {
    let ext = WORKOUT_KINDS.into_iter().find(|k| *k == kind).ok_or("Choose a FIT, GPX or TCX file.")?;
    if bytes.len() > MOST_WORKOUT_BYTES {
        return Err("This file is larger than 50 MB.".into());
    }
    let (rel_path, sha256) = keep(data_dir, WORKOUTS, ext, bytes)?;
    Ok(KeptWorkout { rel_path, sha256 })
}

#[tauri::command]
pub async fn delete_files(app: AppHandle, rel_paths: Vec<String>) -> Result<(), String> {
    let dir = data_dir(&app)?;
    for rel_path in rel_paths {
        match fs::remove_file(locate(&dir, &rel_path)?) {
            Err(e) if e.kind() != io::ErrorKind::NotFound => return Err(e.to_string()),
            _ => {}
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_copy_is_kept_under_its_own_name() {
        let (data, from) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
        let source = from.path().join("Hotel May.PDF");
        fs::write(&source, b"abc").unwrap();
        let a = store(data.path(), &source).unwrap();
        let b = store(data.path(), &source).unwrap();
        assert_ne!(a.rel_path, b.rel_path);
        assert_eq!((a.original_name.as_str(), a.mime.as_str(), a.bytes), ("Hotel May.PDF", "application/pdf", 3));
        assert_eq!(a.sha256, "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
        assert_eq!(fs::read(locate(data.path(), &a.rel_path).unwrap()).unwrap(), b"abc");
        assert!(source.exists());
    }

    #[test]
    fn other_kinds_and_huge_files_are_refused() {
        let (data, from) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
        let app = from.path().join("x.app");
        fs::write(&app, b"abc").unwrap();
        assert!(store(data.path(), &app).unwrap_err().contains("PDF"));
        let big = from.path().join("x.png");
        fs::File::create(&big).unwrap().set_len(MOST_BYTES + 1).unwrap();
        assert!(store(data.path(), &big).unwrap_err().contains("25 MB"));
        assert_eq!(fs::read_dir(data.path()).unwrap().count(), 0);
    }

    #[test]
    fn a_recording_is_kept_beside_the_receipts() {
        let data = tempfile::tempdir().unwrap();
        let kept = store_workout(data.path(), "fit", b"abc").unwrap();
        assert!(kept.rel_path.starts_with("workouts/file-") && kept.rel_path.ends_with(".fit"));
        assert_eq!(kept.sha256, "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
        assert_eq!(fs::read(locate(data.path(), &kept.rel_path).unwrap()).unwrap(), b"abc");
        assert!(store_workout(data.path(), "../evil", b"abc").is_err());
    }

    #[test]
    fn the_page_cannot_name_another_file() {
        let data = Path::new("/data");
        assert_eq!(locate(data, "receipts/a.pdf").unwrap(), Path::new("/data/receipts/a.pdf"));
        for bad in [
            "receipts/../a.pdf",
            "/etc/a.pdf",
            "addedtime.db",
            "receipts/",
            "receipts/a.db",
            "receipts/b/a.pdf",
            "workouts/a.pdf",
            "workouts/../a.fit",
            "",
        ] {
            assert!(locate(data, bad).is_err(), "{bad}");
        }
    }
}
