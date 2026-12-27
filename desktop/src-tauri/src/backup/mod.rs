//! Backup files: making them, keeping copies in several places, and importing them.

pub mod archive;
pub mod places;
pub mod restore;
#[cfg(test)]
mod testing;

use archive::Manifest;
use places::{Config, Found, LastRun, Origin, Place, Trigger};
use restore::Undo;
use serde::Serialize;
use sqlx::SqlitePool;
use sqlx::sqlite::{SqliteConnectOptions, SqlitePoolOptions};
use std::collections::BTreeMap;
use std::io;
use std::path::{Path, PathBuf};
use tauri::async_runtime::Mutex;
use tauri::{AppHandle, Manager, State};
use tauri_plugin_sql::DbInstances;

#[derive(Debug, Clone, PartialEq)]
pub enum BackupError {
    NotABackup,
    PasswordNeeded,
    WrongPassword,
    Damaged { detail: String },
    TooNew { app_version: String },
    NoPassword,
    Io { detail: String },
}

impl BackupError {
    pub fn damaged(detail: impl ToString) -> Self {
        Self::Damaged { detail: detail.to_string() }
    }

    fn kind(&self) -> &'static str {
        match self {
            Self::NotABackup => "notABackup",
            Self::PasswordNeeded => "passwordNeeded",
            Self::WrongPassword => "wrongPassword",
            Self::Damaged { .. } => "damaged",
            Self::TooNew { .. } => "tooNew",
            Self::NoPassword => "noPassword",
            Self::Io { .. } => "io",
        }
    }
}

/// The words the owner sees.
impl std::fmt::Display for BackupError {
    fn fmt(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result {
        match self {
            Self::NotABackup => f.write_str("This is not an Added Time backup."),
            Self::PasswordNeeded => f.write_str("This backup has a password."),
            Self::WrongPassword => f.write_str("That password does not open this backup."),
            Self::Damaged { .. } => f.write_str("This backup is damaged and cannot be imported. Try an older one."),
            Self::TooNew { app_version } => write!(
                f,
                "This backup was made by a newer version of the app ({app_version}). Update the app, then import it."
            ),
            Self::NoPassword => f.write_str(
                "Your backup password could not be read from the Keychain, so no backup was made. Set it again below.",
            ),
            Self::Io { detail } => f.write_str(detail),
        }
    }
}

/// Reaches the page as `{ kind, message, detail }`.
impl Serialize for BackupError {
    fn serialize<S: serde::Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        use serde::ser::SerializeStruct;
        let detail = match self {
            Self::Damaged { detail } => Some(detail),
            _ => None,
        };
        let mut o = s.serialize_struct("BackupError", 3)?;
        o.serialize_field("kind", self.kind())?;
        o.serialize_field("message", &self.to_string())?;
        o.serialize_field("detail", &detail)?;
        o.end()
    }
}

impl From<io::Error> for BackupError {
    fn from(e: io::Error) -> Self {
        Self::Io { detail: e.to_string() }
    }
}

impl From<sqlx::Error> for BackupError {
    fn from(e: sqlx::Error) -> Self {
        Self::Io { detail: e.to_string() }
    }
}

/// Where a secret is kept: the Keychain, except in tests.
pub trait SecretStore: Send + Sync {
    fn get(&self) -> Result<Option<String>, String>;
    fn set(&self, value: Option<&str>) -> Result<(), String>;
}

/// One entry, by its account name.
pub struct Keychain(pub &'static str);

impl Keychain {
    fn entry(&self) -> Result<keyring::v1::Entry, String> {
        keyring::v1::Entry::new("com.addedtimewatchworks.desktop", self.0).map_err(|e| e.to_string())
    }
}

impl SecretStore for Keychain {
    fn get(&self) -> Result<Option<String>, String> {
        match self.entry()?.get_password() {
            Ok(password) => Ok(Some(password)),
            Err(keyring::v1::Error::NoEntry) => Ok(None),
            Err(e) => Err(e.to_string()),
        }
    }

    fn set(&self, value: Option<&str>) -> Result<(), String> {
        let entry = self.entry()?;
        match value {
            Some(password) => entry.set_password(password),
            None => match entry.delete_credential() {
                Err(keyring::v1::Error::NoEntry) => Ok(()),
                result => result,
            },
        }
        .map_err(|e| e.to_string())
    }
}

/// Everything the backup page shows.
#[derive(Serialize)]
pub struct Status {
    places: Vec<Place>,
    found: Vec<Found>,
    encrypt: bool,
    last: BTreeMap<String, LastRun>,
    undo: Option<Undo>,
    /// When the data last changed. Later than a place's last save means that place is behind.
    #[serde(rename = "changedAt")]
    changed_at: Option<i64>,
}

pub struct Backups {
    data_dir: PathBuf,
    home: PathBuf,
    secrets: Box<dyn SecretStore>,
    /// One backup, import, update or settings change at a time.
    pub(crate) busy: Mutex<()>,
}

impl Backups {
    pub fn new(data_dir: PathBuf, home: PathBuf, secrets: Box<dyn SecretStore>) -> Self {
        Self { data_dir, home, secrets, busy: Mutex::new(()) }
    }

    fn load(&self) -> Result<Config, BackupError> {
        let (mut config, origin) = places::load_config(&self.data_dir, &self.home);
        // The file that said whether backups have a password is gone, so ask the
        // Keychain rather than quietly start writing readable ones.
        config.encrypt = match origin {
            Origin::Saved => return Ok(config),
            Origin::New => matches!(self.secrets.get(), Ok(Some(_))),
            Origin::Damaged => !matches!(self.secrets.get(), Ok(None)),
        };
        places::save_config(&self.data_dir, &config)?;
        Ok(config)
    }

    fn describe(&self, config: Config) -> Status {
        Status {
            places: config.places,
            found: places::find_known(&self.home),
            encrypt: config.encrypt,
            last: config.last,
            undo: restore::undo_available(&self.data_dir),
            changed_at: self.changed_at(),
        }
    }

    fn changed_at(&self) -> Option<i64> {
        ["", "-wal", "-journal"]
            .iter()
            .filter_map(|suffix| {
                let file = self.data_dir.join(format!("{}{suffix}", archive::DB_FILE));
                let time = std::fs::metadata(file).ok()?.modified().ok()?;
                Some(chrono::DateTime::<chrono::Utc>::from(time).timestamp_millis())
            })
            .max()
    }

    pub fn status(&self) -> Result<Status, BackupError> {
        Ok(self.describe(self.load()?))
    }

    pub fn set_places(&self, places: Vec<Place>) -> Result<Status, BackupError> {
        let mut config = self.load()?;
        config.places = places;
        places::save_config(&self.data_dir, &config)?;
        Ok(self.describe(config))
    }

    pub fn set_password(&self, password: Option<&str>) -> Result<Status, BackupError> {
        if password == Some("") {
            return Err(BackupError::Io { detail: "Enter a password.".into() });
        }
        let mut config = self.load()?;
        let failed = |e| BackupError::Io { detail: format!("The Keychain could not be changed: {e}") };
        self.secrets.set(password).map_err(failed)?;
        config.encrypt = password.is_some();
        places::save_config(&self.data_dir, &config)?;
        Ok(self.describe(config))
    }

    /// Failures are in the status, place by place.
    pub async fn back_up(&self, pool: &SqlitePool, trigger: Trigger) -> Result<Status, BackupError> {
        let mut config = self.load()?;
        let password = if config.encrypt { self.secrets.get().ok().flatten() } else { None };
        let now = chrono::Local::now();
        // An error is already recorded for every place.
        let _ = places::run(pool, &self.data_dir, &mut config, password.as_deref(), trigger, now).await;
        places::save_config(&self.data_dir, &config)?;
        Ok(self.describe(config))
    }

    /// Fails if there are places to back up to and none of them got a copy.
    pub async fn save_before_update(&self, pool: &SqlitePool) -> Result<(), BackupError> {
        let status = self.back_up(pool, Trigger::Manual).await?;
        let error = |p: &Place| status.last.get(&p.id).and_then(|l| l.error.clone());
        if status.places.iter().any(|p| error(p).is_none()) {
            return Ok(());
        }
        match status.places.iter().find_map(error) {
            Some(e) => {
                Err(BackupError::Io { detail: format!("No backup could be saved, so nothing was installed. {e}") })
            }
            None => Ok(()),
        }
    }

    /// For quitting, when the page is no longer there to do it. True if a backup was tried.
    pub async fn back_up_if_changed(&self) -> Result<bool, BackupError> {
        let config = self.load()?;
        let Some(changed) = self.changed_at() else { return Ok(false) };
        let behind = |p: &Place| config.last.get(&p.id).and_then(|l| l.saved_at).is_none_or(|saved| saved <= changed);
        if restore::is_pending(&self.data_dir) || !config.places.iter().any(behind) {
            return Ok(false);
        }
        let options = SqliteConnectOptions::new().filename(self.data_dir.join(archive::DB_FILE));
        let pool = SqlitePoolOptions::new().max_connections(1).connect_with(options).await?;
        let result = self.back_up(&pool, Trigger::Auto).await;
        pool.close().await;
        result.map(|_| true)
    }
}

/// Backs up unsaved changes as the app quits. Gives up after a while, so that a
/// drive that does not answer cannot keep the app open.
pub fn on_quit(app: &AppHandle) {
    let (done, wait) = std::sync::mpsc::channel();
    let app = app.clone();
    std::thread::spawn(move || {
        tauri::async_runtime::block_on(async {
            let backups = app.state::<Backups>();
            let _busy = backups.busy.lock().await;
            // The next start tries again if this fails.
            let _ = backups.back_up_if_changed().await;
        });
        let _ = done.send(());
    });
    let _ = wait.recv_timeout(std::time::Duration::from_secs(15));
}

/// What went wrong before the page asked for anything, if something did.
pub struct Startup(pub Result<(), String>);

/// Creates the data folder and finishes a staged import. Runs in setup, so
/// before the page can open the database.
pub fn start(data_dir: &Path) -> Startup {
    let folder = std::fs::create_dir_all(data_dir)
        .map_err(|e| format!("The data folder {} could not be created: {e}", data_dir.display()));
    Startup(folder.and_then(|()| {
        restore::apply_pending(data_dir).map(|_| ()).map_err(|e| format!("Your import could not be finished: {e}"))
    }))
}

/// The page calls this before opening the database, and does not open it on an
/// error: that would create an empty one in the middle of an import.
#[tauri::command]
pub fn prepare_data_folder(startup: State<'_, Startup>) -> Result<(), String> {
    startup.0.clone()
}

#[tauri::command]
pub async fn backup_status(backups: State<'_, Backups>) -> Result<Status, BackupError> {
    let _busy = backups.busy.lock().await;
    backups.status()
}

#[tauri::command]
pub async fn set_backup_places(backups: State<'_, Backups>, places: Vec<Place>) -> Result<Status, BackupError> {
    let _busy = backups.busy.lock().await;
    backups.set_places(places)
}

#[tauri::command]
pub async fn set_backup_password(backups: State<'_, Backups>, password: Option<String>) -> Result<Status, BackupError> {
    let _busy = backups.busy.lock().await;
    backups.set_password(password.as_deref())
}

#[tauri::command]
pub async fn back_up(
    backups: State<'_, Backups>,
    instances: State<'_, DbInstances>,
    trigger: Trigger,
) -> Result<Status, BackupError> {
    let _busy = backups.busy.lock().await;
    let pool = crate::db::open_pool(&instances).await.map_err(|detail| BackupError::Io { detail })?;
    backups.back_up(&pool, trigger).await
}

#[tauri::command]
pub async fn inspect_backup(path: PathBuf, password: Option<String>) -> Result<Manifest, BackupError> {
    archive::inspect(&path, password.as_deref())
}

/// An ordinary backup of what is about to be replaced. Not a condition: the
/// database may not even open, and the data is set aside in any case.
async fn save_before_replacing(backups: &Backups, instances: &DbInstances) {
    if let Ok(pool) = crate::db::open_pool(instances).await {
        let _ = backups.back_up(&pool, Trigger::Manual).await;
    }
}

#[tauri::command]
pub async fn import_backup(
    app: AppHandle,
    backups: State<'_, Backups>,
    instances: State<'_, DbInstances>,
    path: PathBuf,
    password: Option<String>,
) -> Result<(), BackupError> {
    let _busy = backups.busy.lock().await;
    archive::inspect(&path, password.as_deref())?;
    save_before_replacing(&backups, &instances).await;
    let now = chrono::Utc::now().timestamp_millis();
    restore::stage(&path, password.as_deref(), &backups.data_dir, now).await?;
    app.request_restart();
    Ok(())
}

#[tauri::command]
pub async fn undo_import(
    app: AppHandle,
    backups: State<'_, Backups>,
    instances: State<'_, DbInstances>,
) -> Result<(), BackupError> {
    let _busy = backups.busy.lock().await;
    save_before_replacing(&backups, &instances).await;
    restore::stage_undo(&backups.data_dir, chrono::Utc::now().timestamp_millis()).await?;
    app.request_restart();
    Ok(())
}

#[cfg(test)]
#[path = "service_tests.rs"]
mod tests;
