//! Where copies of a backup go. Cloud places are ordinary folders that Apple or
//! Google keeps in sync.

use super::{BackupError, archive, restore};
use chrono::{DateTime, Local};
use serde::{Deserialize, Serialize};
use sqlx::SqlitePool;
use std::collections::BTreeMap;
use std::fs::{self, File};
use std::io;
use std::path::{Path, PathBuf};

pub const FOLDER: &str = "Added Time Backups";
const CONFIG_FILE: &str = "backup-config.json";
const KEEP: usize = 30;

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum PlaceKind {
    Mac,
    Icloud,
    Google,
    Folder,
}

/// `path` is the folder that holds, or will hold, `FOLDER`.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Place {
    pub id: String,
    pub kind: PlaceKind,
    pub path: PathBuf,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct LastRun {
    pub at: i64,
    /// When it last worked, which a later failure does not change.
    pub saved_at: Option<i64>,
    pub file: Option<String>,
    pub error: Option<String>,
    /// The automatic files this Mac put here, oldest first. Only these are ever
    /// replaced or removed: another Mac may be using the same folder.
    pub written: Vec<String>,
    /// The automatic file that the next one of the same day may replace.
    pub current: Option<AutoFile>,
    /// The folder all this is about.
    pub path: PathBuf,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct AutoFile {
    pub name: String,
    pub at: i64,
    pub matches: i64,
}

/// Kept beside the database, not in it: folder paths belong to this Mac and
/// must not arrive with an import.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
#[serde(default)]
pub struct Config {
    pub places: Vec<Place>,
    pub encrypt: bool,
    pub last: BTreeMap<String, LastRun>,
}

#[derive(Debug, PartialEq)]
pub enum Origin {
    Saved,
    New,
    Damaged,
}

/// `path` is None when that place is not set up on this Mac.
#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Found {
    pub kind: PlaceKind,
    pub path: Option<PathBuf>,
}

#[derive(Deserialize, Clone, Copy, Debug, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum Trigger {
    Manual,
    Auto,
}

pub fn find_known(home: &Path) -> Vec<Found> {
    let existing = |path: PathBuf| path.is_dir().then_some(path);
    // Translated on Macs set to another language, and elsewhere when mirroring:
    // the page then offers to choose the folder.
    let google = fs::read_dir(home.join("Library/CloudStorage")).ok().and_then(|entries| {
        let mut drives: Vec<PathBuf> = entries
            .filter_map(|e| Some(e.ok()?.path()))
            .filter(|p| p.file_name().is_some_and(|n| n.to_string_lossy().starts_with("GoogleDrive-")))
            .collect();
        drives.sort();
        drives.into_iter().find_map(|d| existing(d.join("My Drive")))
    });
    let icloud = existing(home.join("Library/Mobile Documents/com~apple~CloudDocs"));
    vec![
        Found { kind: PlaceKind::Mac, path: Some(home.join("Documents")) },
        Found { kind: PlaceKind::Icloud, path: icloud },
        Found { kind: PlaceKind::Google, path: google },
    ]
}

pub fn load_config(data_dir: &Path, home: &Path) -> (Config, Origin) {
    let file = data_dir.join(CONFIG_FILE);
    let origin = match fs::read(&file) {
        Err(e) if e.kind() == io::ErrorKind::NotFound => Origin::New,
        Ok(text) => match serde_json::from_slice(&text) {
            Ok(config) => return (config, Origin::Saved),
            Err(_) => {
                let _ = fs::rename(&file, data_dir.join("backup-config.bad.json"));
                Origin::Damaged
            }
        },
        Err(_) => Origin::Damaged,
    };
    let mac = Place { id: "mac".into(), kind: PlaceKind::Mac, path: home.join("Documents") };
    (Config { places: vec![mac], ..Config::default() }, origin)
}

pub fn save_config(data_dir: &Path, config: &Config) -> Result<(), BackupError> {
    let mut file = tempfile::Builder::new().prefix(".backup-config-").tempfile_in(data_dir)?;
    serde_json::to_writer_pretty(&mut file, config).map_err(io::Error::from)?;
    file.persist(data_dir.join(CONFIG_FILE)).map_err(|e| e.error)?;
    Ok(())
}

/// Makes one backup and copies it to every place. What happened at each place is
/// recorded in `config.last`; an error is returned only if no backup was made.
pub async fn run(
    pool: &SqlitePool,
    data_dir: &Path,
    config: &mut Config,
    password: Option<&str>,
    trigger: Trigger,
    now: DateTime<Local>,
) -> Result<(), BackupError> {
    let work = match tempfile::Builder::new().prefix(".backup-").tempdir_in(data_dir) {
        Ok(work) => work,
        Err(e) => return Err(record_failure(config, now, e.into())),
    };
    let made = work.path().join("made.atbackup");
    let created = match password {
        None if config.encrypt => Err(BackupError::NoPassword),
        password => archive::create(pool, data_dir, &made, password.filter(|_| config.encrypt)).await,
    };
    let manifest = match created {
        Ok(manifest) => manifest,
        Err(e) => return Err(record_failure(config, now, e)),
    };

    let replaced = restore::last_replaced(data_dir).unwrap_or(0);
    for place in &config.places {
        let last = config.last.entry(place.id.clone()).or_default();
        if last.path != place.path {
            // Another folder, where the files with these names are not ours.
            *last = LastRun { path: place.path.clone(), ..LastRun::default() };
        }
        last.at = now.timestamp_millis();
        // After an import, or once the matches are gone, today's file may be the
        // only good one, so a new one is started beside it.
        let mine = last.current.as_ref().filter(|c| c.at > replaced && (manifest.matches > 0 || c.matches == 0));
        match save_copy(&made, &place.path, mine.map(|c| c.name.as_str()), trigger, now) {
            Ok((dir, name)) => {
                last.saved_at = Some(last.at);
                last.error = None;
                if trigger == Trigger::Auto {
                    last.written.retain(|w| *w != name);
                    last.written.push(name.clone());
                    last.current = Some(AutoFile { name: name.clone(), at: last.at, matches: manifest.matches });
                    // An app that has just been emptied, or has yet to be filled,
                    // must not push out the backups that hold the data.
                    if manifest.matches > 0 {
                        remove_oldest(&dir, &mut last.written);
                    }
                }
                last.file = Some(name);
            }
            Err(e) => last.error = Some(e.to_string()),
        }
    }
    Ok(())
}

fn record_failure(config: &mut Config, now: DateTime<Local>, error: BackupError) -> BackupError {
    for place in &config.places {
        let last = config.last.entry(place.id.clone()).or_default();
        last.at = now.timestamp_millis();
        last.error = Some(error.to_string());
    }
    error
}

fn save_copy(
    made: &Path,
    parent: &Path,
    mine: Option<&str>,
    trigger: Trigger,
    now: DateTime<Local>,
) -> io::Result<(PathBuf, String)> {
    // Never create the parent: a missing one is an unplugged drive or a cloud that is signed out.
    if !parent.is_dir() {
        return Err(io::Error::other(format!("{} is not available.", parent.display())));
    }
    let dir = if parent.ends_with(FOLDER) { parent.to_path_buf() } else { parent.join(FOLDER) };
    fs::create_dir_all(&dir)?;

    let stem = match trigger {
        Trigger::Manual => now.format("Added Time %Y-%m-%d %H%M%S"),
        Trigger::Auto => now.format("Added Time %Y-%m-%d auto"),
    }
    .to_string();
    let name = (1..)
        .map(|n| if n == 1 { format!("{stem}.atbackup") } else { format!("{stem} {n}.atbackup") })
        .find(|name| !dir.join(name).exists() || (trigger == Trigger::Auto && mine == Some(name)))
        .expect("some number is free");

    let partial = dir.join(format!(".{name}.partial"));
    let result = copy_whole(made, &partial).and_then(|()| fs::rename(&partial, dir.join(&name)));
    if result.is_err() {
        let _ = fs::remove_file(&partial);
    }
    result.map(|()| (dir, name))
}

fn copy_whole(from: &Path, to: &Path) -> io::Result<()> {
    let (mut source, mut target) = (File::open(from)?, File::create(to)?);
    let copied = io::copy(&mut source, &mut target)?;
    target.sync_all()?;
    if copied != source.metadata()?.len() || copied != fs::metadata(to)?.len() {
        return Err(io::Error::other("The copy was incomplete."));
    }
    Ok(())
}

fn remove_oldest(dir: &Path, written: &mut Vec<String>) {
    let extra = written.len().saturating_sub(KEEP);
    let mut index = 0;
    // One that cannot be removed now stays on the list for next time.
    written.retain(|name| {
        index += 1;
        index > extra || fs::remove_file(dir.join(name)).is_err_and(|e| e.kind() != io::ErrorKind::NotFound)
    });
}

#[cfg(test)]
#[path = "places_tests.rs"]
mod tests;
