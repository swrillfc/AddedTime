use super::archive::inspect;
use super::places::{FOLDER, PlaceKind};
use super::testing::{data_dir, names};
use super::*;
use std::sync::Mutex as StdMutex;
use tempfile::TempDir;

/// `Err` stands for a Keychain that refuses.
struct Memory(StdMutex<Result<Option<String>, String>>);

impl SecretStore for Memory {
    fn get(&self) -> Result<Option<String>, String> {
        self.0.lock().unwrap().clone()
    }
    fn set(&self, value: Option<&str>) -> Result<(), String> {
        let mut held = self.0.lock().unwrap();
        held.clone()?;
        *held = Ok(value.map(str::to_string));
        Ok(())
    }
}

async fn setup(secret: Result<Option<&str>, &str>) -> (TempDir, TempDir, SqlitePool, Backups) {
    let (data, pool) = data_dir("Derby").await;
    let home = tempfile::tempdir().unwrap();
    std::fs::create_dir(home.path().join("Documents")).unwrap();
    let secret = secret.map(|s| s.map(str::to_string)).map_err(str::to_string);
    let store = Memory(StdMutex::new(secret));
    let backups = Backups::new(data.path().into(), home.path().into(), Box::new(store));
    (data, home, pool, backups)
}

fn only_file(home: &TempDir) -> PathBuf {
    let dir = home.path().join("Documents").join(FOLDER);
    let files = names(&dir);
    assert_eq!(files.len(), 1, "{files:?}");
    dir.join(&files[0])
}

#[tokio::test]
async fn set_password_then_clear() {
    let (_data, home, pool, backups) = setup(Ok(None)).await;
    assert!(!backups.status().unwrap().encrypt);
    assert!(backups.set_password(Some("correct horse")).unwrap().encrypt);
    backups.back_up(&pool, Trigger::Auto).await.unwrap();
    assert_eq!(inspect(&only_file(&home), None).unwrap_err(), BackupError::PasswordNeeded);
    assert!(inspect(&only_file(&home), Some("correct horse")).is_ok());

    assert!(!backups.set_password(None).unwrap().encrypt);
    assert_eq!(backups.secrets.get(), Ok(None));
    backups.back_up(&pool, Trigger::Auto).await.unwrap();
    assert!(inspect(&only_file(&home), None).is_ok());
    assert!(backups.set_password(Some("")).is_err());
}

#[tokio::test]
async fn keychain_failure_blocks_the_backup() {
    let (data, home, pool, backups) = setup(Ok(None)).await;
    backups.set_password(Some("pw")).unwrap();
    let locked = Memory(StdMutex::new(Err("locked".into())));
    let backups = Backups::new(data.path().into(), home.path().into(), Box::new(locked));
    let status = backups.back_up(&pool, Trigger::Auto).await.unwrap();
    assert!(status.last["mac"].error.as_ref().unwrap().contains("Keychain"));
    assert!(!home.path().join("Documents").join(FOLDER).exists());
    assert!(backups.set_password(Some("new")).is_err());
}

#[tokio::test]
async fn a_lost_config_does_not_turn_the_password_off() {
    // A reinstall: no config, but the Keychain still holds the password.
    let (_d, _h, _p, backups) = setup(Ok(Some("pw"))).await;
    assert!(backups.status().unwrap().encrypt);
    // A damaged config and no word from the Keychain: assume there was one.
    let (data, _h, _p, backups) = setup(Err("locked")).await;
    std::fs::write(data.path().join("backup-config.json"), "{ oops").unwrap();
    assert!(backups.status().unwrap().encrypt);
    // A first run on a computer without a keychain must still back up.
    let (_d, _h, _p, backups) = setup(Err("none")).await;
    assert!(!backups.status().unwrap().encrypt);
}

#[tokio::test]
async fn places_are_saved_and_forgotten_ones_dropped() {
    let (_data, home, pool, backups) = setup(Ok(None)).await;
    backups.back_up(&pool, Trigger::Auto).await.unwrap();
    let usb = Place { id: "/usb".into(), kind: PlaceKind::Folder, path: home.path().into() };
    let status = backups.set_places(vec![usb.clone()]).unwrap();
    assert_eq!(status.places, [usb]);
    assert_eq!(status.found.len(), 3);
    // Kept: if this Mac is ticked again, its automatic files are still known as ours.
    assert_eq!(status.last["mac"].written.len(), 1);
    assert!(backups.set_places(vec![]).unwrap().places.is_empty());
}

#[test]
fn errors_reach_the_page_with_a_kind_and_words() {
    let json = serde_json::to_value(BackupError::TooNew { app_version: "2.0".into() }).unwrap();
    assert_eq!(json["kind"], "tooNew");
    assert_eq!(
        json["message"],
        "This backup was made by a newer version of the app (2.0). Update the app, then import it."
    );
}

#[tokio::test]
async fn quitting_backs_up_only_what_no_backup_has() {
    let (data, home, pool, backups) = setup(Ok(None)).await;
    let documents = home.path().join("Documents").join(FOLDER);
    assert!(backups.back_up_if_changed().await.unwrap());
    let first = std::fs::metadata(only_file(&home)).unwrap().modified().unwrap();
    assert!(!backups.back_up_if_changed().await.unwrap());
    assert_eq!(std::fs::metadata(only_file(&home)).unwrap().modified().unwrap(), first);

    std::thread::sleep(std::time::Duration::from_millis(20));
    super::testing::add_match(&pool).await;
    let status = backups.status().unwrap();
    assert!(status.changed_at > status.last["mac"].saved_at);
    assert!(backups.back_up_if_changed().await.unwrap());
    assert_eq!(inspect(&only_file(&home), None).unwrap().matches, 1);

    // Between an import and the restart the old data must not reach a backup again.
    std::thread::sleep(std::time::Duration::from_millis(20));
    super::testing::add_match(&pool).await;
    std::fs::create_dir(data.path().join("pending-restore")).unwrap();
    assert!(!backups.back_up_if_changed().await.unwrap());
    std::fs::remove_dir(data.path().join("pending-restore")).unwrap();

    std::fs::remove_dir_all(&documents).unwrap();
    backups.set_places(vec![]).unwrap();
    assert!(!backups.back_up_if_changed().await.unwrap());
    assert!(!documents.exists());
}

#[tokio::test]
async fn an_update_waits_for_a_backup() {
    let (_data, home, pool, backups) = setup(Ok(None)).await;
    backups.save_before_update(&pool).await.unwrap();
    // Kept until the owner deletes it, unlike the automatic ones.
    assert!(!only_file(&home).to_str().unwrap().contains(" auto"));

    // One place that works is enough.
    let lost = Place { id: "/usb".into(), kind: PlaceKind::Folder, path: "/no/such/drive".into() };
    let mac = backups.status().unwrap().places[0].clone();
    backups.set_places(vec![lost.clone(), mac]).unwrap();
    backups.save_before_update(&pool).await.unwrap();

    // It worked there once, but not now.
    backups.set_places(vec![lost]).unwrap();
    let error = backups.save_before_update(&pool).await.unwrap_err().to_string();
    assert!(error.starts_with("No backup could be saved, so nothing was installed. "), "{error}");

    // Backups are off, which the backup page already warns about.
    backups.set_places(vec![]).unwrap();
    backups.save_before_update(&pool).await.unwrap();
}
