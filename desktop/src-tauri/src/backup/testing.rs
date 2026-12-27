//! Shared by the backup tests: a data folder like the app's, on disk.

use crate::db;
use sqlx::SqlitePool;
use sqlx::migrate::{Migration as SqlxMigration, MigrationType, Migrator};
use sqlx::sqlite::SqliteConnectOptions;
use std::{fs, path::Path};
use tauri_plugin_sql::{Migration, MigrationKind};
use tempfile::TempDir;

/// Opens a database the way the SQL plugin does, migrations included.
pub async fn open_with(path: &Path, extra: Vec<Migration>) -> SqlitePool {
    let options = SqliteConnectOptions::new().filename(path).create_if_missing(true);
    let pool = SqlitePool::connect_with(options).await.unwrap();
    let list: Vec<SqlxMigration> = db::migrations()
        .into_iter()
        .chain(extra)
        .map(|m| {
            let up = MigrationType::from(MigrationKind::Up);
            SqlxMigration::new(m.version, m.description.into(), up, sqlx::SqlStr::from_static(m.sql), false)
        })
        .collect();
    Migrator::with_migrations(list).run(&pool).await.unwrap();
    pool
}

pub async fn open(path: &Path) -> SqlitePool {
    open_with(path, vec![]).await
}

/// A data folder with one extra tag and one receipt.
pub async fn data_dir(tag: &str) -> (TempDir, SqlitePool) {
    let dir = tempfile::tempdir().unwrap();
    let pool = open(&dir.path().join("addedtime.db")).await;
    sqlx::query("INSERT INTO tags (name) VALUES (?)").bind(tag).execute(&pool).await.unwrap();
    fs::create_dir(dir.path().join("receipts")).unwrap();
    fs::write(dir.path().join("receipts/a.pdf"), format!("receipt for {tag}")).unwrap();
    (dir, pool)
}

pub async fn add_match(pool: &SqlitePool) {
    sqlx::query(
        "INSERT INTO matches (match_date, timezone, my_role_id, home_team, away_team, created_at, updated_at)
         VALUES ('2026-09-12', 'America/New_York', 1, 'A', 'B', 0, 0)",
    )
    .execute(pool)
    .await
    .unwrap();
}

/// The tags someone added, which is to say not the starter ones.
pub async fn tags(db: &Path) -> Vec<String> {
    let pool = SqlitePool::connect_with(SqliteConnectOptions::new().filename(db)).await.unwrap();
    let tags = sqlx::query_scalar("SELECT name FROM tags WHERE id > 4 ORDER BY id").fetch_all(&pool).await.unwrap();
    pool.close().await;
    tags
}

pub fn names(dir: &Path) -> Vec<String> {
    let mut names: Vec<String> =
        fs::read_dir(dir).unwrap().map(|e| e.unwrap().file_name().into_string().unwrap()).collect();
    names.sort();
    names
}
