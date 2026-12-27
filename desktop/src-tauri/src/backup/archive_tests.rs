use super::*;
use crate::backup::testing::{add_match, data_dir, names, tags};
use std::io::Cursor;

const PASSWORD: Option<&str> = Some("correct horse");

/// A backup of a folder with the tag "Derby", and an empty folder to extract into.
async fn backup(password: Option<&str>) -> (tempfile::TempDir, PathBuf, PathBuf) {
    let (data, pool) = data_dir("Derby").await;
    let out = data.path().join("out.atbackup");
    create(&pool, data.path(), &out, password).await.unwrap();
    let into = data.path().join("into");
    fs::create_dir(&into).unwrap();
    (data, out, into)
}

/// Rewrites a plain backup, passing each entry through `change`.
fn rebuild(file: &Path, change: impl Fn(&str, Vec<u8>) -> Vec<u8>, extra: &[(&str, &str)]) {
    let mut old = zip::ZipArchive::new(File::open(file).unwrap()).unwrap();
    let mut new = zip::ZipWriter::new(Cursor::new(Vec::new()));
    let options = zip::write::SimpleFileOptions::default();
    for i in 0..old.len() {
        let mut entry = old.by_index(i).unwrap();
        let name = entry.name().unwrap().to_string();
        let mut bytes = Vec::new();
        entry.read_to_end(&mut bytes).unwrap();
        new.start_file(&name, options).unwrap();
        new.write_all(&change(&name, bytes)).unwrap();
    }
    for (name, text) in extra {
        new.start_file(*name, options).unwrap();
        new.write_all(text.as_bytes()).unwrap();
    }
    fs::write(file, new.finish().unwrap().into_inner()).unwrap();
}

fn edit_manifest(file: &Path, edit: impl Fn(&mut Manifest)) {
    let change = |name: &str, bytes: Vec<u8>| {
        if name != "manifest.json" {
            return bytes;
        }
        let mut manifest = serde_json::from_slice(&bytes).unwrap();
        edit(&mut manifest);
        serde_json::to_vec(&manifest).unwrap()
    };
    rebuild(file, change, &[]);
}

#[tokio::test]
async fn round_trip_restores_data_and_receipts() {
    for password in [None, PASSWORD] {
        let (data, out, into) = backup(password).await;
        extract(&out, password, &into).await.unwrap();
        assert_eq!(tags(&into.join("addedtime.db")).await, ["Derby"]);
        assert_eq!(fs::read(into.join("receipts/a.pdf")).unwrap(), b"receipt for Derby");
        // Nothing left behind but what belongs there.
        assert_eq!(names(data.path()), ["addedtime.db", "into", "out.atbackup", "receipts"]);
    }
}

#[tokio::test]
async fn manifest_describes_the_contents() {
    let (data, pool) = data_dir("Derby").await;
    add_match(&pool).await;
    sqlx::raw_sql(
        "INSERT INTO fees (amount_cents, status, paid_on, paid_cents) VALUES (6000, 'paid', '2026-09-20', 6000);
         INSERT INTO fees (amount_cents, status, paid_on, paid_cents) VALUES (6000, 'disputed', '2026-09-20', 4050);
         INSERT INTO fees (amount_cents) VALUES (7000);",
    )
    .execute(&pool)
    .await
    .unwrap();
    let out = data.path().join("out.atbackup");
    let made = create(&pool, data.path(), &out, None).await.unwrap();
    let seen = inspect(&out, None).unwrap();
    let newest = crate::db::migrations().last().unwrap().version;
    assert_eq!((seen.matches, seen.paid_cents, seen.expenses, seen.schema_version), (1, 10050, 0, newest));
    assert_eq!(seen.created_at, made.created_at);
}

#[tokio::test]
async fn encrypted_file_reveals_nothing() {
    let (_data, out, _) = backup(PASSWORD).await;
    let bytes = fs::read(&out).unwrap();
    for word in ["Derby", "addedtime.db", "a.pdf", "manifest"] {
        assert!(!bytes.windows(word.len()).any(|w| w == word.as_bytes()), "{word}");
    }
}

#[tokio::test]
async fn missing_and_wrong_passwords_are_told_apart() {
    let (_data, out, into) = backup(PASSWORD).await;
    assert!(matches!(inspect(&out, None), Err(BackupError::PasswordNeeded)));
    assert!(matches!(inspect(&out, Some("nope")), Err(BackupError::WrongPassword)));
    assert!(matches!(extract(&out, Some("nope"), &into).await, Err(BackupError::WrongPassword)));
}

#[tokio::test]
async fn other_files_are_not_backups() {
    let (data, out, _) = backup(None).await;
    let other = data.path().join("notes.atbackup");
    fs::write(&other, "just some notes").unwrap();
    assert!(matches!(inspect(&other, None), Err(BackupError::NotABackup)));
    fs::write(&other, "").unwrap();
    assert!(matches!(inspect(&other, None), Err(BackupError::NotABackup)));

    // A zip of something else
    rebuild(&out, |_, bytes| bytes, &[]);
    let mut zip = zip::ZipWriter::new(File::create(&other).unwrap());
    zip.start_file("photo.jpg", zip::write::SimpleFileOptions::default()).unwrap();
    zip.finish().unwrap();
    assert!(matches!(inspect(&other, None), Err(BackupError::NotABackup)));
}

#[tokio::test]
async fn a_truncated_file_is_damaged() {
    for password in [None, PASSWORD] {
        let (_data, out, into) = backup(password).await;
        let bytes = fs::read(&out).unwrap();
        fs::write(&out, &bytes[..bytes.len() - 200]).unwrap();
        assert!(matches!(inspect(&out, password), Err(BackupError::Damaged { .. })), "{password:?}");
        assert!(matches!(extract(&out, password, &into).await, Err(BackupError::Damaged { .. })));
    }
}

#[tokio::test]
async fn a_changed_file_inside_is_damaged() {
    let (_data, out, into) = backup(None).await;
    let flip = |name: &str, mut bytes: Vec<u8>| {
        if name == "receipts/a.pdf" {
            bytes[0] ^= 1;
        }
        bytes
    };
    rebuild(&out, flip, &[]);
    for result in [inspect(&out, None), extract(&out, None, &into).await] {
        let Err(BackupError::Damaged { detail }) = result else { panic!("{result:?}") };
        assert!(detail.contains("receipts/a.pdf"), "{detail}");
    }
}

#[tokio::test]
async fn newer_backups_are_refused() {
    let edits: [fn(&mut Manifest); 2] = [|m| m.schema_version += 1, |m| m.format += 1];
    for edit in edits {
        let (_data, out, into) = backup(None).await;
        edit_manifest(&out, |m| {
            edit(m);
            m.app_version = "9.9.9".into();
        });
        for result in [inspect(&out, None), extract(&out, None, &into).await] {
            assert!(
                matches!(&result, Err(BackupError::TooNew { app_version }) if app_version == "9.9.9"),
                "{result:?}"
            );
        }
        assert!(names(&into).is_empty());
    }
}

#[tokio::test]
async fn the_database_inside_must_match_the_manifest() {
    let (_data, out, into) = backup(None).await;
    edit_manifest(&out, |m| m.schema_version = 0);
    assert!(matches!(extract(&out, None, &into).await, Err(BackupError::Damaged { .. })));

    // Listed and hashed correctly, but not a database
    let (_data, out, into) = backup(None).await;
    rebuild(&out, |name, bytes| if name == "addedtime.db" { b"junk".to_vec() } else { bytes }, &[]);
    edit_manifest(&out, |m| {
        let db = m.files.iter_mut().find(|f| f.path == "addedtime.db").unwrap();
        (db.bytes, db.sha256) = (4, hex(&Sha256::digest(b"junk")));
    });
    assert!(matches!(extract(&out, None, &into).await, Err(BackupError::Damaged { .. })));
}

#[tokio::test]
async fn unlisted_and_escaping_paths_are_not_extracted() {
    let (data, out, into) = backup(None).await;
    rebuild(&out, |_, bytes| bytes, &[("extra.txt", "x")]);
    assert!(matches!(extract(&out, None, &into).await, Err(BackupError::Damaged { .. })));

    for path in ["../evil", "receipts/../../evil", "/evil", "extra.txt", "receipts/"] {
        let (_data, out, into) = backup(None).await;
        rebuild(&out, |_, bytes| bytes, &[(path, "x")]);
        edit_manifest(&out, |m| {
            m.files.push(FileEntry { path: path.into(), bytes: 1, sha256: hex(&Sha256::digest(b"x")) });
        });
        assert!(matches!(extract(&out, None, &into).await, Err(BackupError::Damaged { .. })), "{path}");
    }
    assert!(!data.path().join("evil").exists() && !Path::new("/evil").exists());
}

#[tokio::test]
async fn csv_has_a_file_per_table_with_a_header() {
    let (_data, out, _) = backup(None).await;
    let mut zip = zip::ZipArchive::new(File::open(&out).unwrap()).unwrap();
    let mut text = String::new();
    zip.by_name("csv/tags.csv").unwrap().read_to_string(&mut text).unwrap();
    assert_eq!(text.lines().next(), Some("id,name,color,archived"));
    assert_eq!(text.lines().last(), Some("5,Derby,,0"));
    let names: Vec<String> = zip.file_names().map(|n| n.unwrap().into_owned()).collect();
    assert!(names.contains(&"csv/matches.csv".to_string()));
    assert!(!names.iter().any(|n| n.contains("telemetry") || n.contains("sqlx") || n.contains("sqlite")), "{names:?}");
}

#[tokio::test]
async fn backup_during_writes_is_consistent() {
    let (data, pool) = data_dir("Derby").await;
    let writer = {
        let pool = pool.clone();
        tokio::spawn(async move {
            for i in 0..200 {
                let mut tx = pool.begin_with("BEGIN IMMEDIATE").await.unwrap();
                for half in ["a", "b"] {
                    sqlx::query("INSERT INTO tags (name) VALUES (?)")
                        .bind(format!("{i}{half}"))
                        .execute(&mut *tx)
                        .await
                        .unwrap();
                }
                tx.commit().await.unwrap();
            }
        })
    };
    tokio::time::sleep(std::time::Duration::from_millis(20)).await;
    let out = data.path().join("out.atbackup");
    create(&pool, data.path(), &out, None).await.unwrap();
    writer.await.unwrap();
    let into = data.path().join("into");
    fs::create_dir(&into).unwrap();
    extract(&out, None, &into).await.unwrap();
    assert_eq!(tags(&into.join("addedtime.db")).await.len() % 2, 1, "Derby plus whole pairs");
}

#[tokio::test]
async fn attachments_may_be_nested_and_hidden_files_are_skipped() {
    let (data, pool) = data_dir("Derby").await;
    fs::create_dir_all(data.path().join("workouts/2026")).unwrap();
    fs::write(data.path().join("workouts/2026/Señal #1.fit"), [0u8, 255, 7]).unwrap();
    fs::write(data.path().join("receipts/.DS_Store"), "x").unwrap();
    let out = data.path().join("out.atbackup");
    create(&pool, data.path(), &out, None).await.unwrap();
    let into = data.path().join("into");
    fs::create_dir(&into).unwrap();
    extract(&out, None, &into).await.unwrap();
    assert_eq!(fs::read(into.join("workouts/2026/Señal #1.fit")).unwrap(), [0, 255, 7]);
    assert_eq!(names(&into.join("receipts")), ["a.pdf"]);
}
