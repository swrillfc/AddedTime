use super::*;
use crate::backup::archive::create;
use crate::backup::testing::{add_match, data_dir, names, open, open_with, tags};
use std::path::PathBuf;
use tauri_plugin_sql::{Migration, MigrationKind};
use tempfile::TempDir;

/// The folder's own data is tagged "Current", with 1 match; the backup is tagged "Imported", with 2.
async fn setup() -> (TempDir, PathBuf) {
    let (other, pool) = data_dir("Imported").await;
    add_match(&pool).await;
    add_match(&pool).await;
    let (data, current) = data_dir("Current").await;
    add_match(&current).await;
    current.close().await;
    fs::write(data.path().join("receipts/only-current.pdf"), "x").unwrap();
    fs::create_dir(data.path().join("files")).unwrap();
    let backup = data.path().join("files/b.atbackup");
    create(&pool, other.path(), &backup, None).await.unwrap();
    (data, backup)
}

async fn current_tags(data: &TempDir) -> Vec<String> {
    tags(&data.path().join("addedtime.db")).await
}

/// The folder as it should be once the import is in place.
async fn assert_imported(data: &TempDir) {
    let dir = data.path();
    assert_eq!(current_tags(data).await, ["Imported"]);
    assert_eq!(names(&dir.join("receipts")), ["a.pdf"]);
    assert_eq!(fs::read(dir.join("receipts/a.pdf")).unwrap(), b"receipt for Imported");
    let before = dir.join("before-restore/1000");
    assert_eq!(tags(&before.join("addedtime.db")).await, ["Current"]);
    assert_eq!(names(&before.join("receipts")), ["a.pdf", "only-current.pdf"]);
    assert_eq!(names(dir), ["addedtime.db", "before-restore", "files", "receipts", "workouts"]);
}

#[test]
fn nothing_pending_changes_nothing() {
    let dir = tempfile::tempdir().unwrap();
    assert!(!apply_pending(dir.path()).unwrap());
    assert!(names(dir.path()).is_empty());
}

#[tokio::test]
async fn import_replaces_data_and_keeps_the_old() {
    let (data, backup) = setup().await;
    assert_eq!(stage(&backup, None, data.path(), 1000).await.unwrap().matches, 2);
    assert_eq!(current_tags(&data).await, ["Current"], "nothing changes until the restart");
    assert!(apply_pending(data.path()).unwrap());
    assert_imported(&data).await;
    assert_eq!(undo_available(data.path()), Some(Undo { replaced_at: 1000, matches: Some(1) }));
    assert!(!apply_pending(data.path()).unwrap());
}

#[tokio::test]
async fn a_bad_backup_stages_nothing() {
    let (data, backup) = setup().await;
    let bytes = fs::read(&backup).unwrap();
    fs::write(&backup, &bytes[..bytes.len() - 100]).unwrap();
    assert!(matches!(stage(&backup, None, data.path(), 1000).await, Err(BackupError::Damaged { .. })));
    assert_eq!(names(data.path()), ["addedtime.db", "files", "receipts"]);
    assert!(!apply_pending(data.path()).unwrap());
}

#[tokio::test]
async fn interrupted_after_each_step_then_restarted() {
    let mut steps = 0;
    loop {
        let (data, backup) = setup().await;
        // A leftover journal belongs to the old database and must never sit beside the new one.
        fs::write(data.path().join("addedtime.db-journal"), "").unwrap();
        stage(&backup, None, data.path(), 1000).await.unwrap();
        let mut left = steps;
        let result = apply_with(data.path(), &mut |from, to| {
            if left == 0 {
                return Err(io::Error::other("power cut"));
            }
            left -= 1;
            fs::rename(from, to)
        });
        if result.is_ok() {
            break;
        }
        let journal_beside_new = data.path().join("addedtime.db-journal").exists()
            && !data.path().join("pending-restore/addedtime.db").exists();
        assert!(!journal_beside_new, "after {steps} steps");
        assert!(apply_pending(data.path()).unwrap(), "after {steps} steps");
        assert_imported(&data).await;
        assert_eq!(undo_available(data.path()).unwrap().matches, Some(1));
        steps += 1;
    }
    assert!(steps >= 6, "only {steps} steps were tried");
}

#[tokio::test]
async fn leftovers_of_an_interrupted_stage_are_removed() {
    let (data, _) = setup().await;
    for name in ["pending-restore.tmp", ".backup-abc123"] {
        fs::create_dir(data.path().join(name)).unwrap();
        fs::write(data.path().join(name).join("addedtime.db"), "half").unwrap();
    }
    assert!(!apply_pending(data.path()).unwrap());
    assert_eq!(names(data.path()), ["addedtime.db", "files", "receipts"]);
}

#[tokio::test]
async fn undo_brings_back_the_previous_data() {
    let (data, backup) = setup().await;
    assert_eq!(undo_available(data.path()), None);
    stage(&backup, None, data.path(), 1000).await.unwrap();
    apply_pending(data.path()).unwrap();

    stage_undo(data.path(), 2000).await.unwrap();
    apply_pending(data.path()).unwrap();
    assert_eq!(current_tags(&data).await, ["Current"]);
    assert_eq!(names(&data.path().join("receipts")), ["a.pdf", "only-current.pdf"]);

    // And the undo can be undone.
    assert_eq!(undo_available(data.path()), Some(Undo { replaced_at: 2000, matches: Some(2) }));
    stage_undo(data.path(), 3000).await.unwrap();
    apply_pending(data.path()).unwrap();
    assert_eq!(current_tags(&data).await, ["Imported"]);
}

#[tokio::test]
async fn import_works_over_a_damaged_or_missing_database() {
    for damaged in [true, false] {
        let (data, backup) = setup().await;
        let db = data.path().join("addedtime.db");
        if damaged {
            fs::write(&db, "junk").unwrap()
        } else {
            fs::remove_file(&db).unwrap()
        }
        stage(&backup, None, data.path(), 1000).await.unwrap();
        apply_pending(data.path()).unwrap();
        assert_eq!(current_tags(&data).await, ["Imported"]);
        // Even junk is kept; a database that was not there cannot be brought back.
        let undo = damaged.then_some(Undo { replaced_at: 1000, matches: None });
        assert_eq!(undo_available(data.path()), undo);
    }
}

#[tokio::test]
async fn only_three_old_sets_are_kept() {
    let (data, backup) = setup().await;
    for time in [900, 1000, 1100, 12000] {
        stage(&backup, None, data.path(), time).await.unwrap();
        apply_pending(data.path()).unwrap();
    }
    assert_eq!(names(&data.path().join("before-restore")), ["1000", "1100", "12000"]);
    assert_eq!(undo_available(data.path()).unwrap().replaced_at, 12000);
}

#[tokio::test]
async fn an_older_backup_is_migrated_on_open() {
    let (data, backup) = setup().await;
    stage(&backup, None, data.path(), 1000).await.unwrap();
    apply_pending(data.path()).unwrap();
    let db = data.path().join("addedtime.db");
    open(&db).await.close().await;
    let sql = "CREATE TABLE later (id INTEGER PRIMARY KEY) STRICT;";
    let next = Migration { version: 2, description: "later", sql, kind: MigrationKind::Up };
    let pool = open_with(&db, vec![next]).await;
    sqlx::query("SELECT * FROM later").fetch_all(&pool).await.unwrap();
    pool.close().await;
    assert_eq!(current_tags(&data).await, ["Imported"]);
}

#[tokio::test]
async fn undo_includes_changes_still_in_a_journal() {
    let (data, _) = setup().await;
    let live = tempfile::tempdir().unwrap();
    let pool = open(&live.path().join("addedtime.db")).await;
    sqlx::raw_sql("PRAGMA journal_mode = WAL; INSERT INTO tags (name) VALUES ('In the journal')")
        .execute(&pool)
        .await
        .unwrap();
    // Copied while open, as a crash would leave it.
    let old = data.path().join("before-restore/500");
    copy_dir(live.path(), {
        fs::create_dir(data.path().join("before-restore")).unwrap();
        &old
    })
    .unwrap();
    assert!(names(&old).contains(&"addedtime.db-wal".to_string()));
    fs::write(old.join("staged.json"), r#"{"replacedAt":500,"matches":0}"#).unwrap();

    stage_undo(data.path(), 2000).await.unwrap();
    apply_pending(data.path()).unwrap();
    assert_eq!(current_tags(&data).await, ["In the journal"]);
}
