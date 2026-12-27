//! Importing a backup. It is checked and staged while the app runs, and swapped
//! in at the next start, before anything opens the database: the SQL plugin runs
//! migrations once per launch, so an older backup could not be updated otherwise.

use super::BackupError;
use super::archive::{self, ATTACHMENTS, DB_FILE, Manifest};
use serde::{Deserialize, Serialize};
use sqlx::sqlite::{SqliteConnectOptions, SqlitePoolOptions};
use std::fs;
use std::io;
use std::path::Path;

const PENDING: &str = "pending-restore";
const STAGING: &str = "pending-restore.tmp";
const BEFORE: &str = "before-restore";
const INFO: &str = "staged.json";
/// A replaced set is removed only when it is neither recent nor among the newest.
const KEEP: usize = 3;
const KEEP_FOR: i64 = 30 * 86_400_000;

/// The data that an import sets aside. `matches` is None if it could not be read.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Undo {
    pub replaced_at: i64,
    pub matches: Option<i64>,
    /// Set when an undo, not an import, replaced this data: the set it brought back.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub undid: Option<i64>,
}

pub async fn stage(file: &Path, password: Option<&str>, data_dir: &Path, now: i64) -> Result<Manifest, BackupError> {
    let staging = data_dir.join(STAGING);
    remove_dir(&staging)?;
    fs::create_dir(&staging)?;
    let result = async {
        let manifest = archive::extract(file, password, &staging).await?;
        finish_staging(data_dir, now, None).await?;
        Ok(manifest)
    }
    .await;
    if result.is_err() {
        let _ = remove_dir(&staging);
    }
    result
}

/// Stages the data that the last import replaced. A copy, so that a failure
/// cannot lose it.
pub async fn stage_undo(data_dir: &Path, now: i64) -> Result<(), BackupError> {
    let undo = undo_available(data_dir).ok_or_else(|| io::Error::other("There is nothing to undo."))?;
    let staging = data_dir.join(STAGING);
    remove_dir(&staging)?;
    let from = data_dir.join(BEFORE).join(undo.replaced_at.to_string());
    let result = match copy_dir(&from, &staging) {
        Ok(()) => {
            absorb_journal(&staging.join(DB_FILE)).await;
            finish_staging(data_dir, now, Some(undo.replaced_at)).await
        }
        Err(e) => Err(e.into()),
    };
    if result.is_err() {
        let _ = remove_dir(&staging);
    }
    result
}

async fn finish_staging(data_dir: &Path, now: i64, undid: Option<i64>) -> Result<(), BackupError> {
    let staging = data_dir.join(STAGING);
    for folder in ATTACHMENTS {
        fs::create_dir_all(staging.join(folder))?;
    }
    let info = Undo { replaced_at: now, matches: count_matches(&data_dir.join(DB_FILE)).await, undid };
    fs::write(staging.join(INFO), serde_json::to_vec(&info).map_err(io::Error::from)?)?;
    remove_dir(&data_dir.join(PENDING))?;
    fs::rename(staging, data_dir.join(PENDING))?;
    Ok(())
}

/// Opening a database that was not closed properly finishes the job, and closing
/// it leaves one file. One that will not open is brought back as it was.
async fn absorb_journal(db: &Path) {
    let options = SqliteConnectOptions::new().filename(db);
    if let Ok(pool) = SqlitePoolOptions::new().max_connections(1).connect_with(options).await {
        let _ = sqlx::query("SELECT count(*) FROM sqlite_master").fetch_one(&pool).await;
        pool.close().await;
    }
}

async fn count_matches(db: &Path) -> Option<i64> {
    let options = SqliteConnectOptions::new().filename(db).read_only(true);
    let pool = SqlitePoolOptions::new().max_connections(1).connect_with(options).await.ok()?;
    let count = sqlx::query_scalar("SELECT count(*) FROM matches").fetch_one(&pool).await.ok();
    pool.close().await;
    count
}

/// Finishes a staged import. Call it before the database is opened; if it fails,
/// do not open the database. True if something was imported.
pub fn apply_pending(data_dir: &Path) -> io::Result<bool> {
    let _ = remove_dir(&data_dir.join(STAGING));
    for entry in fs::read_dir(data_dir)?.filter_map(Result::ok) {
        if entry.file_name().to_string_lossy().starts_with(".backup-") && entry.path().is_dir() {
            let _ = fs::remove_dir_all(entry.path());
        }
    }
    apply_with(data_dir, &mut |from, to| fs::rename(from, to))
}

/// Every step is one rename, and what is still in `PENDING` is what is left to
/// do. So this can stop anywhere, and the next call carries on.
fn apply_with(data_dir: &Path, rename: &mut dyn FnMut(&Path, &Path) -> io::Result<()>) -> io::Result<bool> {
    let pending = data_dir.join(PENDING);
    if !pending.is_dir() {
        return Ok(false);
    }
    let info_file = pending.join(INFO);
    if info_file.exists() {
        let info: Undo = serde_json::from_slice(&fs::read(&info_file)?)?;
        let before = data_dir.join(BEFORE).join(info.replaced_at.to_string());
        fs::create_dir_all(&before)?;
        for item in [DB_FILE, ATTACHMENTS[0], ATTACHMENTS[1]] {
            if !pending.join(item).exists() {
                continue; // already in place
            }
            if item == DB_FILE {
                // First, because a journal beside the wrong database would corrupt it.
                for suffix in ["-journal", "-wal", "-shm"] {
                    set_aside(data_dir, &before, &format!("{DB_FILE}{suffix}"), rename)?;
                }
            }
            set_aside(data_dir, &before, item, rename)?;
            rename(&pending.join(item), &data_dir.join(item))?;
        }
        rename(&info_file, &before.join(INFO))?;
    }
    // Tidying: the import is already in place, so a failure here is not one of the import.
    let _ = remove_dir(&pending);
    let sets = old_sets(data_dir);
    let newest = sets.last().map_or(0, |(time, _)| *time);
    for (time, old) in sets.into_iter().rev().skip(KEEP) {
        if newest - time > KEEP_FOR {
            let _ = fs::remove_dir_all(old);
        }
    }
    Ok(true)
}

fn set_aside(
    data_dir: &Path,
    before: &Path,
    item: &str,
    rename: &mut dyn FnMut(&Path, &Path) -> io::Result<()>,
) -> io::Result<()> {
    let (from, to) = (data_dir.join(item), before.join(item));
    if !from.exists() {
        return Ok(());
    }
    if to.exists() {
        return Err(io::Error::other(format!("{} already exists.", to.display())));
    }
    rename(&from, &to)
}

/// What the last import that has not been undone replaced. Each undo steps back
/// one import, so repeating it leads to the original data.
pub fn undo_available(data_dir: &Path) -> Option<Undo> {
    let mut undone = vec![];
    for (time, set) in old_sets(data_dir).into_iter().rev() {
        let info = fs::read(set.join(INFO)).ok().and_then(|text| serde_json::from_slice::<Undo>(&text).ok());
        let Some(info) = info else { continue };
        if let Some(earlier) = info.undid {
            undone.push(earlier);
        } else if !undone.contains(&time) && set.join(DB_FILE).exists() {
            return Some(info);
        }
    }
    None
}

/// When an import or undo last replaced the data.
pub fn last_replaced(data_dir: &Path) -> Option<i64> {
    old_sets(data_dir).pop().map(|(time, _)| time)
}

/// Whether the data is about to be replaced at the next start.
pub fn is_pending(data_dir: &Path) -> bool {
    data_dir.join(PENDING).is_dir()
}

/// Oldest first.
fn old_sets(data_dir: &Path) -> Vec<(i64, std::path::PathBuf)> {
    let Ok(entries) = fs::read_dir(data_dir.join(BEFORE)) else { return vec![] };
    let mut sets: Vec<_> = entries
        .filter_map(|e| {
            let e = e.ok()?;
            Some((e.file_name().to_str()?.parse().ok()?, e.path()))
        })
        .collect();
    sets.sort();
    sets
}

fn remove_dir(dir: &Path) -> io::Result<()> {
    match fs::remove_dir_all(dir) {
        Err(e) if e.kind() != io::ErrorKind::NotFound => Err(e),
        _ => Ok(()),
    }
}

fn copy_dir(from: &Path, to: &Path) -> io::Result<()> {
    fs::create_dir(to)?;
    for entry in fs::read_dir(from)? {
        let entry = entry?;
        let target = to.join(entry.file_name());
        if entry.file_type()?.is_dir() {
            copy_dir(&entry.path(), &target)?;
        } else {
            fs::copy(entry.path(), target)?;
        }
    }
    Ok(())
}

#[cfg(test)]
#[path = "restore_tests.rs"]
mod tests;
