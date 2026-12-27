use crate::backup::Backups;
use serde::Serialize;
use tauri::{AppHandle, State};
use tauri_plugin_sql::DbInstances;
use tauri_plugin_updater::{Error, Update, UpdaterExt};

#[derive(Serialize)]
pub struct About {
    version: String,
    /// Only a published build has the key that updates are checked against.
    updates: bool,
}

#[derive(Serialize)]
pub struct NewVersion {
    version: String,
    notes: Option<String>,
}

#[tauri::command]
pub fn about_app(app: AppHandle) -> About {
    let key = app.config().plugins.0.get("updater").and_then(|u| u["pubkey"].as_str());
    About { version: app.package_info().version.to_string(), updates: key.is_some_and(|k| !k.is_empty()) }
}

async fn newest(app: &AppHandle) -> Result<Option<Update>, String> {
    let found = async { app.updater()?.check().await }.await;
    found.map_err(|e| match e {
        Error::ReleaseNotFound => "No published release was found on GitHub.".into(),
        e => e.to_string(),
    })
}

#[tauri::command]
pub async fn check_for_update(app: AppHandle) -> Result<Option<NewVersion>, String> {
    Ok(newest(&app).await?.map(|u| NewVersion { version: u.version, notes: u.body }))
}

/// Downloads first, so a lost connection changes nothing, then backs up,
/// because a new version may convert the database. Restarts when done.
#[tauri::command]
pub async fn install_update(
    app: AppHandle,
    backups: State<'_, Backups>,
    instances: State<'_, DbInstances>,
) -> Result<(), String> {
    let Some(update) = newest(&app).await? else { return Err("There is no newer version any more.".into()) };
    // Also checks that the file was signed with the owner's key.
    let file = update.download(|_, _| {}, || {}).await.map_err(|e| e.to_string())?;
    let _busy = backups.busy.lock().await;
    let pool = crate::db::open_pool(&instances).await?;
    backups.save_before_update(&pool).await.map_err(|e| e.to_string())?;
    update.install(file).map_err(|e| e.to_string())?;
    app.request_restart();
    Ok(())
}
