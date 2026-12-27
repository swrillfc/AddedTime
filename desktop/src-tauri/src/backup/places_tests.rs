use super::*;
use crate::backup::archive::inspect;
use crate::backup::testing::{add_match, data_dir, names};
use chrono::TimeZone;
use tempfile::TempDir;

fn at(day: u32, hour: u32) -> DateTime<Local> {
    Local.with_ymd_and_hms(2026, 12, day, hour, 30, 5).unwrap()
}

/// A home folder with `folders` in it.
fn home(folders: &[&str]) -> TempDir {
    let home = tempfile::tempdir().unwrap();
    for f in folders {
        fs::create_dir_all(home.path().join(f)).unwrap();
    }
    home
}

fn place(id: &str, path: PathBuf) -> Place {
    Place { id: id.into(), kind: PlaceKind::Folder, path }
}

fn config(places: Vec<Place>) -> Config {
    Config { places, ..Config::default() }
}

struct Setup {
    data: TempDir,
    pool: SqlitePool,
    home: TempDir,
    config: Config,
}

/// One match, and two places: "a" and "b".
async fn setup() -> Setup {
    let (data, pool) = data_dir("Derby").await;
    add_match(&pool).await;
    let home = home(&["a", "b"]);
    let config = config(vec![place("a", home.path().join("a")), place("b", home.path().join("b"))]);
    Setup { data, pool, home, config }
}

impl Setup {
    async fn run(&mut self, trigger: Trigger, now: DateTime<Local>) -> Result<(), BackupError> {
        run(&self.pool, self.data.path(), &mut self.config, None, trigger, now).await
    }
    fn dir(&self, place: &str) -> PathBuf {
        self.home.path().join(place).join(FOLDER)
    }
}

#[test]
fn finds_icloud_and_google_only_when_present() {
    let paths = |home: &TempDir| find_known(home.path()).into_iter().map(|f| (f.kind, f.path)).collect::<Vec<_>>();
    let bare = home(&["Documents"]);
    assert_eq!(
        paths(&bare),
        [(PlaceKind::Mac, Some(bare.path().join("Documents"))), (PlaceKind::Icloud, None), (PlaceKind::Google, None)]
    );
    let icloud = "Library/Mobile Documents/com~apple~CloudDocs";
    let google = "Library/CloudStorage/GoogleDrive-someone@example.com/My Drive";
    let full = home(&["Documents", icloud, "Library/CloudStorage/Dropbox", google]);
    assert_eq!(paths(&full)[1].1, Some(full.path().join(icloud)));
    assert_eq!(paths(&full)[2].1, Some(full.path().join(google)));
}

#[tokio::test]
async fn one_backup_is_copied_to_every_place() {
    let mut s = setup().await;
    s.run(Trigger::Manual, at(27, 14)).await.unwrap();
    let name = "Added Time 2026-12-27 143005.atbackup";
    let (a, b) = (fs::read(s.dir("a").join(name)).unwrap(), fs::read(s.dir("b").join(name)).unwrap());
    assert_eq!(a, b);
    assert_eq!(inspect(&s.dir("a").join(name), None).unwrap().matches, 1);
    let last = &s.config.last["a"];
    assert_eq!((last.saved_at, last.file.as_deref(), &last.error), (Some(last.at), Some(name), &None));
    assert_eq!(names(s.data.path()), ["addedtime.db", "receipts"]);

    // Twice in one second: both are kept.
    s.run(Trigger::Manual, at(27, 14)).await.unwrap();
    assert_eq!(names(&s.dir("a")), ["Added Time 2026-12-27 143005 2.atbackup", name]);
}

#[tokio::test]
async fn an_unavailable_place_does_not_stop_the_others() {
    let mut s = setup().await;
    s.run(Trigger::Auto, at(26, 9)).await.unwrap();
    let saved = s.config.last["a"].saved_at;
    fs::remove_dir_all(s.home.path().join("a")).unwrap();
    s.run(Trigger::Auto, at(27, 9)).await.unwrap();

    let last = &s.config.last["a"];
    assert!(last.error.as_ref().unwrap().contains("is not available"), "{last:?}");
    assert_eq!(last.saved_at, saved, "still says when it last worked");
    assert_eq!(s.config.last["b"].error, None);
    assert_eq!(names(&s.dir("b")).len(), 2);
    // An unplugged drive must not come back as an ordinary folder.
    assert!(!s.home.path().join("a").exists());
}

#[tokio::test]
async fn auto_keeps_the_newest_30_it_wrote() {
    let mut s = setup().await;
    fs::create_dir(s.dir("a")).unwrap();
    let others = [
        "Added Time 2026-01-01 090000.atbackup",
        "Added Time 2025-01-01 auto.atbackup", // another Mac's
        "Added Time 2026-01-01 auto copy.atbackup",
        "notes.txt",
    ];
    let mine: Vec<String> = (1..=30).map(|d| format!("Added Time 2026-11-{d:02} auto.atbackup")).collect();
    for name in others.into_iter().chain(mine.iter().map(String::as_str)) {
        fs::write(s.dir("a").join(name), "x").unwrap();
    }
    s.config
        .last
        .insert("a".into(), LastRun { written: mine.clone(), path: s.home.path().join("a"), ..LastRun::default() });

    s.run(Trigger::Manual, at(26, 9)).await.unwrap();
    assert_eq!(names(&s.dir("a")).len(), 35, "a manual backup removes nothing");

    s.run(Trigger::Auto, at(27, 9)).await.unwrap();
    let left = names(&s.dir("a"));
    assert!(!left.contains(&mine[0]) && left.contains(&mine[1]));
    assert!(others.iter().all(|o| left.contains(&o.to_string())), "{left:?}");
    let written = &s.config.last["a"].written;
    assert_eq!((written.len(), written.last().unwrap().as_str()), (30, "Added Time 2026-12-27 auto.atbackup"));
}

#[tokio::test]
async fn an_auto_file_from_another_mac_is_left_alone() {
    let mut s = setup().await;
    fs::create_dir(s.dir("a")).unwrap();
    let theirs = s.dir("a").join("Added Time 2026-12-27 auto.atbackup");
    fs::write(&theirs, "from the old Mac").unwrap();
    for hour in [9, 10] {
        s.run(Trigger::Auto, at(27, hour)).await.unwrap();
        assert_eq!(fs::read_to_string(&theirs).unwrap(), "from the old Mac");
        assert_eq!(
            names(&s.dir("a")),
            ["Added Time 2026-12-27 auto 2.atbackup", "Added Time 2026-12-27 auto.atbackup"]
        );
    }
}

#[tokio::test]
async fn my_own_auto_file_from_today_is_replaced() {
    let mut s = setup().await;
    s.run(Trigger::Auto, at(27, 9)).await.unwrap();
    add_match(&s.pool).await;
    s.run(Trigger::Auto, at(27, 21)).await.unwrap();
    let name = "Added Time 2026-12-27 auto.atbackup";
    assert_eq!(names(&s.dir("a")), [name]);
    assert_eq!(inspect(&s.dir("a").join(name), None).unwrap().matches, 2);
    assert_eq!(s.config.last["a"].written, [name]);
}

#[tokio::test]
async fn an_empty_app_never_removes_backups() {
    let mut s = setup().await;
    sqlx::query("DELETE FROM matches").execute(&s.pool).await.unwrap();
    fs::create_dir(s.dir("a")).unwrap();
    let mine: Vec<String> = (1..=30).map(|d| format!("Added Time 2026-11-{d:02} auto.atbackup")).collect();
    for name in &mine {
        fs::write(s.dir("a").join(name), "x").unwrap();
    }
    s.config.last.insert("a".into(), LastRun { written: mine, path: s.home.path().join("a"), ..LastRun::default() });
    s.run(Trigger::Auto, at(27, 9)).await.unwrap();
    assert_eq!(names(&s.dir("a")).len(), 31);
}

#[tokio::test]
async fn a_failed_copy_leaves_nothing_partial() {
    let mut s = setup().await;
    // A folder is in the way of the file's temporary name.
    fs::create_dir_all(s.dir("a").join(".Added Time 2026-12-27 auto.atbackup.partial")).unwrap();
    s.run(Trigger::Auto, at(27, 9)).await.unwrap();
    assert!(s.config.last["a"].error.is_some());
    assert!(!s.dir("a").join("Added Time 2026-12-27 auto.atbackup").exists());
    assert_eq!(s.config.last["b"].error, None);
}

#[tokio::test]
async fn encrypt_without_a_password_fails() {
    let mut s = setup().await;
    s.config.encrypt = true;
    assert_eq!(s.run(Trigger::Manual, at(27, 9)).await, Err(BackupError::NoPassword));
    assert!(!s.dir("a").exists() && !s.dir("b").exists());
    assert!(s.config.last["a"].error.as_ref().unwrap().contains("Keychain"));

    let (data, home) = (s.data.path().to_path_buf(), s.dir("a"));
    run(&s.pool, &data, &mut s.config, Some("pw"), Trigger::Manual, at(27, 9)).await.unwrap();
    let file = home.join(&names(&home)[0]);
    assert_eq!(inspect(&file, None).unwrap_err(), BackupError::PasswordNeeded);
}

#[tokio::test]
async fn choosing_the_backup_folder_itself_does_not_nest_it() {
    let mut s = setup().await;
    fs::create_dir(s.dir("a")).unwrap();
    s.config.places[0].path = s.dir("a");
    s.run(Trigger::Auto, at(27, 9)).await.unwrap();
    assert_eq!(names(&s.dir("a")), ["Added Time 2026-12-27 auto.atbackup"]);
}

#[test]
fn config_defaults_to_this_mac_and_survives_a_round_trip() {
    let (data, home) = (tempfile::tempdir().unwrap(), home(&["Documents"]));
    let (mut config, origin) = load_config(data.path(), home.path());
    assert_eq!(origin, Origin::New);
    assert_eq!(config.places, [Place { id: "mac".into(), kind: PlaceKind::Mac, path: home.path().join("Documents") }]);
    config.encrypt = true;
    config.last.insert("mac".into(), LastRun { at: 5, ..LastRun::default() });
    save_config(data.path(), &config).unwrap();
    assert_eq!(load_config(data.path(), home.path()), (config, Origin::Saved));
}

#[test]
fn a_damaged_config_file_falls_back_and_is_kept() {
    let (data, home) = (tempfile::tempdir().unwrap(), home(&[]));
    fs::write(data.path().join("backup-config.json"), "{ oops").unwrap();
    let (config, origin) = load_config(data.path(), home.path());
    assert_eq!((config.places.len(), origin), (1, Origin::Damaged));
    assert_eq!(names(data.path()), ["backup-config.bad.json"]);
}

#[tokio::test]
async fn after_an_import_todays_file_is_left_alone() {
    let mut s = setup().await;
    s.run(Trigger::Auto, at(27, 9)).await.unwrap();
    let first = "Added Time 2026-12-27 auto.atbackup";
    let before = fs::read(s.dir("a").join(first)).unwrap();
    // What an import leaves behind.
    let set = s.data.path().join("before-restore").join(at(27, 10).timestamp_millis().to_string());
    fs::create_dir_all(set).unwrap();
    add_match(&s.pool).await;
    s.run(Trigger::Manual, at(27, 11)).await.unwrap();
    s.run(Trigger::Auto, at(27, 12)).await.unwrap();
    s.run(Trigger::Auto, at(27, 13)).await.unwrap();
    assert_eq!(fs::read(s.dir("a").join(first)).unwrap(), before);
    let second = "Added Time 2026-12-27 auto 2.atbackup";
    assert_eq!(names(&s.dir("a")), ["Added Time 2026-12-27 113005.atbackup", second, first]);
}

#[tokio::test]
async fn an_empty_app_does_not_replace_todays_file_that_has_matches() {
    let mut s = setup().await;
    s.run(Trigger::Auto, at(27, 9)).await.unwrap();
    sqlx::query("DELETE FROM matches").execute(&s.pool).await.unwrap();
    s.run(Trigger::Auto, at(27, 10)).await.unwrap();
    assert_eq!(inspect(&s.dir("a").join("Added Time 2026-12-27 auto.atbackup"), None).unwrap().matches, 1);
    assert_eq!(names(&s.dir("a")).len(), 2);
}

#[tokio::test]
async fn a_place_pointed_at_another_folder_owns_nothing_there() {
    let mut s = setup().await;
    s.run(Trigger::Auto, at(27, 9)).await.unwrap();
    let theirs = s.home.path().join("c").join(FOLDER);
    fs::create_dir_all(&theirs).unwrap();
    fs::write(theirs.join("Added Time 2026-12-27 auto.atbackup"), "another Mac").unwrap();
    s.config.places[0].path = s.home.path().join("c");
    s.run(Trigger::Auto, at(27, 10)).await.unwrap();
    assert_eq!(fs::read(theirs.join("Added Time 2026-12-27 auto.atbackup")).unwrap(), b"another Mac");
    assert_eq!(s.config.last["a"].written, ["Added Time 2026-12-27 auto 2.atbackup"]);
}
