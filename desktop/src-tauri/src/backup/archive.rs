//! One backup file: a zip of a database snapshot, a CSV of each table, and the
//! attachments. With a password, the whole zip is wrapped by age.

use super::BackupError;
use crate::db;
use age::secrecy::SecretString;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use sqlx::sqlite::{SqliteConnectOptions, SqlitePoolOptions};
use sqlx::{AssertSqlSafe, SqlitePool};
use std::collections::HashSet;
use std::fs::{self, File};
use std::io::{self, BufReader, BufWriter, Read, Seek, Write};
use std::path::{Component, Path, PathBuf};
use zip::result::ZipError;
use zip::{ZipArchive, ZipWriter};

const FORMAT: u32 = 1;
pub const DB_FILE: &str = "addedtime.db";
pub const ATTACHMENTS: [&str; 2] = ["receipts", "workouts"];
const AGE_HEADER: &[u8] = b"age-encryption.org/v1";
const ZIP_HEADER: &[u8] = b"PK\x03\x04";
/// How hard each password guess is, as a power of two. The most accepted is
/// bounded, because a hostile file could ask for hours of work.
const WORK: u8 = if cfg!(test) { 10 } else { 18 };
const MAX_WORK: u8 = 22;

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Manifest {
    pub format: u32,
    pub app_version: String,
    pub schema_version: i64,
    pub created_at: i64,
    pub matches: i64,
    pub paid_cents: i64,
    pub expenses: i64,
    pub files: Vec<FileEntry>,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct FileEntry {
    pub path: String,
    pub bytes: u64,
    pub sha256: String,
}

pub async fn create(
    pool: &SqlitePool,
    data_dir: &Path,
    out: &Path,
    password: Option<&str>,
) -> Result<Manifest, BackupError> {
    let work = tempfile::Builder::new().prefix(".backup-").tempdir_in(data_dir)?;
    let snapshot = work.path().join(DB_FILE);
    let target = snapshot.to_str().ok_or_else(|| io::Error::other("the data folder's name is not readable text"))?;
    sqlx::query("VACUUM INTO ?").bind(target).execute(pool).await?;

    // Everything below reads the snapshot, so all of it describes the same moment.
    let db = open_read_only(&snapshot).await?;
    let mut sources = vec![(DB_FILE.to_string(), snapshot.clone())];
    sources.extend(write_csvs(&db, work.path()).await?);
    let (matches, paid_cents, expenses) = sqlx::query_as(
        "SELECT (SELECT count(*) FROM matches), (SELECT coalesce(sum(paid_cents), 0) FROM fees),
                (SELECT count(*) FROM expenses)",
    )
    .fetch_one(&db)
    .await?;
    let schema_version = schema_version(&db).await?;
    db.close().await;
    for folder in ATTACHMENTS {
        collect(&data_dir.join(folder), folder, &mut sources)?;
    }

    let mut manifest = Manifest {
        format: FORMAT,
        app_version: env!("CARGO_PKG_VERSION").into(),
        schema_version,
        created_at: chrono::Utc::now().timestamp_millis(),
        matches,
        paid_cents,
        expenses,
        files: vec![],
    };
    let zipped = work.path().join("backup.zip");
    write_zip(&zipped, &sources, &mut manifest)?;
    match password {
        Some(password) => encrypt(&zipped, out, password)?,
        None => {
            fs::copy(&zipped, out)?;
        }
    }
    Ok(manifest)
}

/// Checks the whole file, and says what is in it.
pub fn inspect(file: &Path, password: Option<&str>) -> Result<Manifest, BackupError> {
    read_zip(open_plain(file, password)?, None)
}

/// Checks the whole file while extracting it. On an error, discard `into`.
pub async fn extract(file: &Path, password: Option<&str>, into: &Path) -> Result<Manifest, BackupError> {
    let manifest = read_zip(open_plain(file, password)?, Some(into))?;
    check_database(&into.join(DB_FILE), manifest.schema_version).await.map_err(BackupError::damaged)?;
    Ok(manifest)
}

async fn open_read_only(db: &Path) -> Result<SqlitePool, sqlx::Error> {
    let options = SqliteConnectOptions::new().filename(db).read_only(true);
    SqlitePoolOptions::new().max_connections(1).connect_with(options).await
}

async fn schema_version(db: &SqlitePool) -> Result<i64, sqlx::Error> {
    sqlx::query_scalar("SELECT coalesce(max(version), 0) FROM _sqlx_migrations WHERE success = 1").fetch_one(db).await
}

async fn check_database(file: &Path, want_version: i64) -> Result<(), String> {
    async fn check(db: &SqlitePool, want_version: i64) -> Result<(), String> {
        let text = |e: sqlx::Error| e.to_string();
        let integrity: String = sqlx::query_scalar("PRAGMA integrity_check").fetch_one(db).await.map_err(text)?;
        if integrity != "ok" {
            return Err(integrity);
        }
        if !sqlx::query("PRAGMA foreign_key_check").fetch_all(db).await.map_err(text)?.is_empty() {
            return Err("the database has records that point at nothing".into());
        }
        let version = schema_version(db).await.map_err(text)?;
        if version != want_version {
            return Err(format!("the database is at version {version}, not {want_version}"));
        }
        Ok(())
    }
    let db = open_read_only(file).await.map_err(|e| e.to_string())?;
    let result = check(&db, want_version).await;
    db.close().await;
    result
}

/// Readable without this app. Raw sensor points are left out: the original
/// workout files are in the backup.
async fn write_csvs(db: &SqlitePool, work: &Path) -> Result<Vec<(String, PathBuf)>, BackupError> {
    let tables: Vec<String> = sqlx::query_scalar(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\'
           AND name NOT LIKE '\\_sqlx\\_%' ESCAPE '\\' AND name <> 'telemetry_points' ORDER BY name",
    )
    .fetch_all(db)
    .await?;
    let folder = work.join("csv");
    fs::create_dir(&folder)?;
    let mut files = vec![];
    for table in tables {
        let columns: Vec<String> =
            sqlx::query_scalar("SELECT name FROM pragma_table_info(?)").bind(&table).fetch_all(db).await?;
        let list = columns.iter().map(|c| format!("CAST(\"{c}\" AS TEXT)")).collect::<Vec<_>>().join(", ");
        let rows = sqlx::query(AssertSqlSafe(format!("SELECT {list} FROM \"{table}\""))).fetch_all(db).await?;

        let path = folder.join(format!("{table}.csv"));
        let mut csv = csv::Writer::from_path(&path).map_err(io::Error::from)?;
        csv.write_record(&columns).map_err(io::Error::from)?;
        for row in rows {
            let cells = (0..columns.len())
                .map(|i| sqlx::Row::try_get::<Option<String>, _>(&row, i).map(Option::unwrap_or_default))
                .collect::<Result<Vec<_>, _>>()?;
            csv.write_record(&cells).map_err(io::Error::from)?;
        }
        csv.flush()?;
        files.push((format!("csv/{table}.csv"), path));
    }
    Ok(files)
}

/// Every file under `dir`, except hidden ones and links.
fn collect(dir: &Path, name: &str, files: &mut Vec<(String, PathBuf)>) -> io::Result<()> {
    if !dir.is_dir() {
        return Ok(());
    }
    let mut entries = fs::read_dir(dir)?.collect::<io::Result<Vec<_>>>()?;
    entries.sort_by_key(|e| e.file_name());
    for entry in entries {
        let file_name = entry
            .file_name()
            .into_string()
            .map_err(|n| io::Error::other(format!("a file in {name} has an unreadable name: {n:?}")))?;
        if file_name.starts_with('.') {
            continue;
        }
        let (path, kind) = (format!("{name}/{file_name}"), entry.file_type()?);
        if kind.is_dir() {
            collect(&entry.path(), &path, files)?;
        } else if kind.is_file() {
            files.push((path, entry.path()));
        }
    }
    Ok(())
}

fn write_zip(out: &Path, sources: &[(String, PathBuf)], manifest: &mut Manifest) -> Result<(), BackupError> {
    let write_error = |e: ZipError| BackupError::from(io::Error::from(e));
    let options = zip::write::SimpleFileOptions::default();
    let mut zip = ZipWriter::new(BufWriter::new(File::create(out)?));
    for (path, source) in sources {
        let large = fs::metadata(source)?.len() >= u64::from(u32::MAX);
        zip.start_file(path, options.large_file(large)).map_err(write_error)?;
        let (bytes, sha256) = copy_hashed(&mut File::open(source)?, &mut zip)?;
        manifest.files.push(FileEntry { path: path.clone(), bytes, sha256 });
    }
    zip.start_file("manifest.json", options).map_err(write_error)?;
    zip.write_all(&serde_json::to_vec_pretty(manifest).map_err(io::Error::from)?)?;
    zip.finish().map_err(write_error)?.into_inner().map_err(|e| e.into_error())?;
    Ok(())
}

fn copy_hashed(from: &mut impl Read, to: &mut impl Write) -> io::Result<(u64, String)> {
    let (mut hash, mut total, mut buffer) = (Sha256::new(), 0, vec![0; 64 * 1024]);
    loop {
        let n = from.read(&mut buffer)?;
        if n == 0 {
            return Ok((total, hex(&hash.finalize())));
        }
        hash.update(&buffer[..n]);
        to.write_all(&buffer[..n])?;
        total += n as u64;
    }
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

fn encrypt(plain: &Path, out: &Path, password: &str) -> Result<(), BackupError> {
    let mut key = age::scrypt::Recipient::new(SecretString::from(password.to_string()));
    key.set_work_factor(WORK);
    let encryptor = age::Encryptor::with_recipients(std::iter::once(&key as &dyn age::Recipient))
        .map_err(|e| BackupError::Io { detail: e.to_string() })?;
    let mut to = encryptor.wrap_output(BufWriter::new(File::create(out)?))?;
    io::copy(&mut File::open(plain)?, &mut to)?;
    to.finish()?.into_inner().map_err(|e| e.into_error())?;
    Ok(())
}

/// Bad contents are the backup's fault; anything else is the disk's.
fn read_error(e: io::Error) -> BackupError {
    match e.kind() {
        io::ErrorKind::InvalidData | io::ErrorKind::UnexpectedEof | io::ErrorKind::InvalidInput => {
            BackupError::damaged(e)
        }
        _ => e.into(),
    }
}

fn zip_error(e: ZipError) -> BackupError {
    match e {
        ZipError::Io(e) => read_error(e),
        e => BackupError::damaged(e),
    }
}

/// The zip inside, decrypted into a nameless temporary file if need be.
fn open_plain(file: &Path, password: Option<&str>) -> Result<File, BackupError> {
    let mut source = File::open(file)?;
    let mut head = Vec::new();
    (&mut source).take(AGE_HEADER.len() as u64).read_to_end(&mut head)?;
    source.rewind()?;
    if head.starts_with(ZIP_HEADER) {
        return Ok(source);
    }
    if head != AGE_HEADER {
        return Err(BackupError::NotABackup);
    }
    let password = password.ok_or(BackupError::PasswordNeeded)?;
    let mut key = age::scrypt::Identity::new(SecretString::from(password.to_string()));
    key.set_max_work_factor(MAX_WORK);
    let decryptor = age::Decryptor::new_buffered(BufReader::new(source)).map_err(BackupError::damaged)?;
    let mut from = decryptor.decrypt(std::iter::once(&key as &dyn age::Identity)).map_err(|e| match e {
        age::DecryptError::KeyDecryptionFailed | age::DecryptError::DecryptionFailed => BackupError::WrongPassword,
        e => BackupError::damaged(e),
    })?;
    let mut plain = tempfile::tempfile()?;
    io::copy(&mut from, &mut plain).map_err(read_error)?;
    plain.rewind()?;
    Ok(plain)
}

fn read_zip(file: File, into: Option<&Path>) -> Result<Manifest, BackupError> {
    let mut zip = ZipArchive::new(BufReader::new(file)).map_err(zip_error)?;
    let manifest = read_manifest(&mut zip)?;

    let mut listed: HashSet<&str> = HashSet::from(["manifest.json"]);
    for entry in &manifest.files {
        if !is_safe(&entry.path) || !listed.insert(&entry.path) {
            return Err(BackupError::damaged(format!("unexpected file {}", entry.path)));
        }
    }
    if !listed.contains(DB_FILE) {
        return Err(BackupError::damaged("no database inside"));
    }
    for name in zip.file_names() {
        let name = name.map_err(zip_error)?;
        if !listed.contains(&*name) {
            return Err(BackupError::damaged(format!("unlisted file {name}")));
        }
    }

    for entry in &manifest.files {
        // Reading one byte more than promised shows a file that is too long, without filling the disk.
        let mut from = zip.by_name(&entry.path).map_err(zip_error)?.take(entry.bytes.saturating_add(1));
        let found = match into {
            Some(dir) if !entry.path.starts_with("csv/") => {
                let path = dir.join(&entry.path);
                fs::create_dir_all(path.parent().unwrap_or(dir))?;
                let mut to = File::create(path)?;
                let found = copy_hashed(&mut from, &mut to).map_err(read_error)?;
                to.sync_all()?;
                found
            }
            _ => copy_hashed(&mut from, &mut io::sink()).map_err(read_error)?,
        };
        if found != (entry.bytes, entry.sha256.clone()) {
            return Err(BackupError::damaged(format!("{} has changed", entry.path)));
        }
    }
    Ok(manifest)
}

fn read_manifest(zip: &mut ZipArchive<impl Read + Seek>) -> Result<Manifest, BackupError> {
    /// The part every future format must keep.
    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct Head {
        format: u32,
        app_version: String,
        schema_version: i64,
    }
    let entry = zip.by_name("manifest.json").map_err(|e| match e {
        ZipError::FileNotFound => BackupError::NotABackup,
        e => zip_error(e),
    })?;
    let mut text = Vec::new();
    entry.take(64 << 20).read_to_end(&mut text).map_err(read_error)?;
    let head: Head = serde_json::from_slice(&text).map_err(BackupError::damaged)?;
    let newest = db::migrations().iter().map(|m| m.version).max().unwrap_or(0);
    if head.format > FORMAT || head.schema_version > newest {
        return Err(BackupError::TooNew { app_version: head.app_version });
    }
    serde_json::from_slice(&text).map_err(BackupError::damaged)
}

/// Only the places a backup keeps things, and never a way out of the folder.
fn is_safe(path: &str) -> bool {
    let known = path == DB_FILE
        || ["csv", ATTACHMENTS[0], ATTACHMENTS[1]].iter().any(|dir| {
            path.strip_prefix(dir).and_then(|rest| rest.strip_prefix('/')).is_some_and(|rest| !rest.is_empty())
        });
    known && !path.ends_with('/') && Path::new(path).components().all(|c| matches!(c, Component::Normal(_)))
}

#[cfg(test)]
#[path = "archive_tests.rs"]
mod tests;
