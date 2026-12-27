# Phase 2A: Backup and Import Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One-file backups, made automatically and on demand, to this Mac, iCloud Drive, Google Drive or any folder, and an import that can be undone.

**Architecture:** All file work is in Rust, so the page gains no file access. A backup is a zip of a consistent database snapshot plus attachments, encrypted as a whole when a password is set. An import is checked, staged in the data folder, and swapped in at the next start, before anything opens the database.

**Tech Stack:** Phase 1 stack plus Rust `zip` 9, `age` 0.13, `csv` 1, `sha2` 0.11, `tempfile` 3, `chrono` 0.4, `keyring` 4, and the Tauri dialog plugin 2.9.

**Spec:** `docs/superpowers/specs/2026-12-27-desktop-app-design.md`, section "Backup", as changed below.

## Global Constraints

- No server, no account, no network permission. Cloud copies happen because the chosen folder is synced by Apple or Google.
- The live database never leaves the data folder. Only finished backup files are written elsewhere.
- **Never write an unencrypted backup when a password is meant to be on.** If the Keychain cannot supply it, the backup fails with a message.
- **Never overwrite or delete a file this app did not make.** Automatic cleanup matches the exact automatic name pattern. Manual backups are never removed.
- New permission: `dialog:allow-open` only.
- Backup extension: `.atbackup`. Folder created inside each place: `Added Time Backups`.
- Names, in local time: manual `Added Time 2026-12-27 143005.atbackup`; automatic `Added Time 2026-12-27 auto.atbackup`.
- No em dashes in interface text. Commits end with the session's attribution lines.

## Decisions (agreed in conversation, or my call where marked)

| Topic | Decision |
|---|---|
| Places | This Mac (`~/Documents/Added Time Backups`, on by default), iCloud Drive, Google Drive, other folder. Any number at once. |
| One place fails | The others still get their copy; the failure is shown. |
| Import | Shows the contents, then replaces everything after setting the current data aside. No merging. |
| Password | Optional. Suggested when a cloud folder is picked. Kept in the Mac's Keychain. |
| Keep | Newest 30 automatic backups in each place. |
| When (my call) | At first open each day, then 10 minutes after the last change. A once-a-day copy alone could lose a whole evening of reports. |
| Same-day file (my call) | Replaced only if this Mac wrote it, so a new Mac cannot overwrite the old Mac's last good backup. |
| Format (my call) | The zip holds the database plus a CSV of each table, readable without the app. This replaces the separate JSON file in the spec. |
| Undo (my call) | The last 3 sets of replaced data are kept in the data folder. |

**File layout inside the zip:** `manifest.json`, `addedtime.db`, `csv/<table>.csv`, `receipts/**`, `workouts/**`. An encrypted backup is that zip wrapped by age, so the free `age` tool can open it with the password even if this app is gone.

## Review Focus

1. A fresh install pointed at the old Mac's cloud folder: must not replace or prune its backups (Task 2).
2. The Mac loses power halfway through an import: the next start finishes it, with no mixture of old and new (Task 3).
3. The external drive is unplugged or iCloud is signed out: named on screen, other places still written (Tasks 2 and 5).
4. The database will not open at all: import must still be reachable (Task 5).
5. A backup made by a newer version of the app: refused in plain words, nothing touched (Task 1).

## File Map

| File (under `desktop/`) | Responsibility |
|---|---|
| `src-tauri/src/backup/archive.rs` | Create, inspect, extract, verify |
| `src-tauri/src/backup/places.rs` | Known folders, config file, writing copies, cleanup |
| `src-tauri/src/backup/restore.rs` | Stage, apply at startup, undo |
| `src-tauri/src/backup/mod.rs` | `BackupError`, `SecretStore`, Tauri commands |
| `src-tauri/Info.plist` | Why the app asks to use folders |
| `src/backup/api.ts` | Typed wrappers for the commands |
| `src/backup/autoBackup.ts` | When to back up |
| `src/features/backup/*` | Backup page, import dialog |

---

### Task 1: The backup file

**Files:** Create `src-tauri/src/backup/mod.rs`, `src-tauri/src/backup/archive.rs`. Modify `Cargo.toml`, `lib.rs`.

**Interfaces:**
- Consumes: `db::migrations()`, the `test_pool()` pattern from phase 1.
- Produces:

```rust
#[derive(Serialize)] #[serde(tag = "kind", rename_all = "camelCase")]
pub enum BackupError { NotABackup, PasswordNeeded, WrongPassword, Damaged { detail: String },
                       TooNew { app_version: String }, NoPassword, Io { detail: String } }
#[derive(Serialize, Deserialize, Clone)] #[serde(rename_all = "camelCase")]
pub struct Manifest { pub format: u32, pub app_version: String, pub schema_version: i64, pub created_at: i64,
    pub matches: i64, pub paid_cents: i64, pub expenses: i64, pub files: Vec<FileEntry> }
pub struct FileEntry { pub path: String, pub bytes: u64, pub sha256: String }
pub async fn create(pool: &SqlitePool, data_dir: &Path, out: &Path, password: Option<&str>) -> Result<Manifest, BackupError>
pub fn inspect(file: &Path, password: Option<&str>) -> Result<Manifest, BackupError>
pub async fn extract(file: &Path, password: Option<&str>, into: &Path) -> Result<Manifest, BackupError>
```

- [ ] **Step 1: Write the failing tests** (a file-based pool in a `tempfile::tempdir`, one tag named "Derby", and `receipts/a.pdf`)

```rust
round_trip_restores_data_and_receipts           // extract, open the db, tag "Derby" present; receipts/a.pdf identical
round_trip_with_password                        // same, password "correct horse"
encrypted_file_reveals_nothing                  // bytes contain neither "Derby" nor "addedtime.db" nor "a.pdf"
missing_and_wrong_passwords_are_told_apart      // None -> PasswordNeeded; "nope" -> WrongPassword
a_text_file_is_not_a_backup                     // NotABackup
a_truncated_file_is_damaged                     // cut the last 200 bytes, plain and encrypted -> Damaged
a_changed_file_inside_is_damaged                // rebuild the zip with one altered byte in a.pdf -> Damaged naming it
newer_schema_is_refused                         // manifest schema_version = current + 1 -> TooNew; `into` left empty
unlisted_and_escaping_paths_are_not_extracted   // entries "../evil", "extra.txt" -> Damaged, nothing outside `into`
csv_has_a_file_per_table_with_a_header          // csv/tags.csv first line "id,name,color,archived"; no telemetry csv
backup_during_a_write_is_consistent             // batch running in another task; extracted db passes integrity_check
```

- [ ] **Step 2: Run `cargo test backup::archive`.** Expected: FAIL to compile.
- [ ] **Step 3: Implement.** Snapshot with `VACUUM INTO` a temporary file. Build the zip in a temporary directory inside `data_dir`, since zip needs to seek, then copy or age-encrypt to `out`. Use `Encryptor::with_user_passphrase` and call `finish()`. Recognize encrypted files by the `age-encryption.org/v1` header. `extract` takes only paths listed in the manifest that also start with an allowed prefix, checks every hash, then runs `integrity_check` and `foreign_key_check` on the database, and compares its real migration version with the manifest. Temporary files are removed on every path, including errors.
- [ ] **Step 4: Run `cargo test` and clippy.** Expected: 19 pass (8 existing), no warnings.
- [ ] **Step 5: Commit** as "Add backup file format".

---

### Task 2: Places, config and cleanup

**Files:** Create `src-tauri/src/backup/places.rs`.

**Interfaces:**
- Consumes: `archive::create`.
- Produces:

```rust
pub enum PlaceKind { Mac, Icloud, Google, Folder }                // serialized lowercase
pub struct Place { pub id: String, pub kind: PlaceKind, pub path: PathBuf }
pub struct LastRun { pub at: i64, pub file: Option<String>, pub error: Option<String> }
pub struct Config { pub places: Vec<Place>, pub encrypt: bool, pub last: BTreeMap<String, LastRun> }
pub struct Found { pub kind: PlaceKind, pub path: Option<PathBuf> }  // None = not set up on this Mac
pub fn find_known(home: &Path) -> Vec<Found>
pub fn load_config(data_dir: &Path, home: &Path) -> Config         // backup-config.json; default: Mac only
pub fn save_config(data_dir: &Path, config: &Config) -> Result<(), BackupError>
pub enum Trigger { Manual, Auto }
pub async fn run(pool: &SqlitePool, data_dir: &Path, config: &mut Config, password: Option<&str>,
                 trigger: Trigger, now: DateTime<Local>) -> Result<(), BackupError>   // per-place results go in config.last
```

The config lives beside the database, not in it, because folder paths belong to this Mac and must not arrive with an import.

Known folders: iCloud `Library/Mobile Documents/com~apple~CloudDocs`; Google the first `Library/CloudStorage/GoogleDrive-*/My Drive`. Google's folder name is translated on non-English Macs and moves if the user chose mirroring, so when it is not found the page offers "Choose the folder".

- [ ] **Step 1: Write the failing tests** (fake home directories)

```rust
finds_icloud_and_google_only_when_present
one_backup_is_copied_to_every_place             // created once; both files byte-identical
an_unavailable_place_does_not_stop_the_others   // place 1's parent missing: error recorded; place 2 written
a_missing_parent_is_never_created               // "/Volumes/USB" gone: not recreated as an ordinary folder
auto_keeps_the_newest_30                        // 32 auto files -> 30; oldest gone
cleanup_ignores_everything_else                 // manual backup, "notes.txt", "Added Time 2026-01-01 auto copy.atbackup" stay
an_auto_file_from_another_mac_is_not_replaced   // today's file exists but is not in config.last: untouched, recorded as done
my_own_auto_file_from_today_is_replaced
an_empty_database_never_prunes                  // 0 matches, 32 auto files -> all remain
a_failed_copy_leaves_no_partial_file            // no "*.atbackup" and no ".partial" left behind
encrypt_without_a_password_fails                // config.encrypt, password None -> NoPassword; no file anywhere
a_damaged_config_file_falls_back_to_default     // and is kept as backup-config.bad.json
```

- [ ] **Step 2: Run them.** Expected: FAIL to compile.
- [ ] **Step 3: Implement.** Create once in the data folder, then for each place copy to a hidden `.partial` name in the target folder, compare sizes, and rename. Create `Added Time Backups` only when its parent already exists. Prune only after that place's copy succeeded.
- [ ] **Step 4: Run `cargo test` and clippy.** Expected: 31 pass.
- [ ] **Step 5: Commit** as "Write backups to several places".

---

### Task 3: Import and undo

**Files:** Create `src-tauri/src/backup/restore.rs`. Modify `lib.rs`.

**Interfaces:**
- Consumes: `archive::extract`.
- Produces:

```rust
pub async fn stage(file: &Path, password: Option<&str>, data_dir: &Path) -> Result<Manifest, BackupError>
pub fn apply_pending(data_dir: &Path) -> Result<bool, BackupError>    // called in lib.rs before the SQL plugin is built
pub struct Undo { pub replaced_at: i64, pub matches: i64 }
pub fn undo_available(data_dir: &Path) -> Option<Undo>
pub fn stage_undo(data_dir: &Path) -> Result<(), BackupError>
```

**Why staged:** the SQL plugin uses its migration list once per launch, so swapping databases in a running app would leave an older backup without its updates. Swapping at startup lets the normal migration run.

**Procedure:** `stage` extracts to `pending-restore.tmp`, verifies, writes `staged.json` (time and match count of the data being replaced), makes sure `addedtime.db`, `receipts` and `workouts` all exist there (empty folders if absent), then renames to `pending-restore`. `apply_pending` handles those three items one at a time: if the item is still in `pending-restore`, move the current one to `before-restore/<staged time>/`, then move the pending one into place. An item no longer in `pending-restore` is already done. The database's `-journal`, `-wal` and `-shm` files move with it. This order makes a second run after a crash finish the job without touching finished items.

- [ ] **Step 1: Write the failing tests**

```rust
nothing_pending_changes_nothing
import_replaces_data_and_keeps_the_old          // new tag present; old db and receipts under before-restore/
a_bad_backup_stages_nothing                     // Damaged file: no pending-restore, current db unchanged
interrupted_after_each_step_then_restarted      // stop after 1..=6 moves, run again: same end state every time
a_leftover_tmp_folder_is_ignored_and_removed
undo_brings_back_the_previous_data              // stage_undo + apply_pending; undo of the undo also works
only_three_old_sets_are_kept
an_older_backup_is_migrated_on_open             // a version-1 backup opened with a test migration 2 ends at version 2
```

For the interruption test, give the internal move function a counter that returns an error after N moves.

- [ ] **Step 2: Run them.** Expected: FAIL to compile.
- [ ] **Step 3: Implement.** If `apply_pending` fails, the app still starts and the error is kept for the page to show. `stage_undo` copies rather than moves, so a failure cannot lose the set.
- [ ] **Step 4: Run `cargo test` and clippy.** Expected: 39 pass.
- [ ] **Step 5: Commit** as "Add import with undo".

---

### Task 4: Commands, Keychain and startup errors

**Files:** Modify `src-tauri/src/backup/mod.rs`, `lib.rs`, `capabilities/default.json`, `src/db/tauriDb.ts`, `tauriDb.test.ts`. Create `src-tauri/Info.plist`, `src/backup/api.ts`, `src/backup/api.test.ts`.

**Interfaces:**
- Produces:

```rust
pub trait SecretStore: Send + Sync { fn get(&self) -> Result<Option<String>, String>; fn set(&self, v: Option<&str>) -> Result<(), String>; }
// Keychain: service "com.addedtimewatchworks.desktop", account "backup-password". Tests use an in-memory store.
```

```ts
// src/backup/api.ts, one function per command
export type Status = { places: Place[]; found: Found[]; encrypt: boolean; last: Record<string, LastRun>
  undo: { replacedAt: number; matches: number } | null; startupError: string | null }
export function getStatus(): Promise<Status>
export function setPlaces(places: Place[]): Promise<Status>
export function setPassword(password: string | null): Promise<Status>
export function backUp(trigger: 'manual' | 'auto'): Promise<Status>
export function inspectBackup(path: string, password?: string): Promise<Manifest>
export function importBackup(path: string, password?: string): Promise<never>   // stages, then restarts the app
export function undoImport(): Promise<never>
export function pickBackupFile(): Promise<string | null>
export function pickFolder(): Promise<string | null>
export class BackupFailure extends Error { kind: BackupErrorKind }
export function prepareDataFolder(): Promise<void>                              // called by load() before Database.load
```

Messages, exact:

| Kind | Text |
|---|---|
| `notABackup` | This is not an Added Time backup. |
| `passwordNeeded` | This backup has a password. |
| `wrongPassword` | That password does not open this backup. |
| `damaged` | This backup is damaged and cannot be imported. Try an older one. |
| `tooNew` | This backup was made by a newer version of the app ({appVersion}). Update the app, then import it. |
| `noPassword` | Your backup password could not be read from the Keychain, so no backup was made. Set it again below. |

- [ ] **Step 1: Write the failing tests.** Rust: `set_password_then_clear` (in-memory store: `encrypt` follows it), `keychain_failure_blocks_the_backup` (store returns `Err`: `NoPassword`, no file). TypeScript: each kind maps to its text; `openDb` calls `prepare_data_folder` first and rejects with its message without calling `load`.
- [ ] **Step 2: Run both suites.** Expected: FAIL.
- [ ] **Step 3: Implement.** One `Mutex` serializes backups, so an automatic and a manual one cannot overlap. `Info.plist` sets `NSDocumentsFolderUsageDescription`, `NSRemovableVolumesUsageDescription`, `NSNetworkVolumesUsageDescription` and `NSFileProviderDomainUsageDescription` to "Added Time Desktop saves your backups here."; confirm each key against Apple's reference first. `prepare_data_folder` fixes the phase 1 leftover where an uncreatable folder left the app on "Opening your database…".
- [ ] **Step 4: Run everything.** Expected: 41 Rust tests pass; all interface tests pass; `npm run build` exits 0.
- [ ] **Step 5: Commit** as "Expose backup commands".

---

### Task 5: Backup page and automatic backups

**Files:** Create `src/backup/autoBackup.ts`, `src/features/backup/BackupPage.tsx`, `ImportDialog.tsx`, and tests for each. Modify `SettingsPage.tsx` (a "Backup & Import" entry above Leagues, at `/settings/backup`), `DbGate.tsx`, `tauriDb.ts`.

**Interfaces:**
- Consumes: Task 4's API.
- Produces: `startAutoBackup(deps: { backUp(): Promise<unknown>; onWrite(cb: () => void): () => void; isDue(): boolean }): () => void` (returns stop); `onDbWrite(cb: () => void): () => void` from `tauriDb.ts`, called after each successful `batch`.

```
Backup & Import
 Last backup: today at 2:30 PM                                   [Back up now]

 Where to keep backups
 [x] This Mac       Documents/Added Time Backups      Saved 2:30 PM
 [x] iCloud Drive   Added Time Backups                Saved 2:30 PM
 [ ] Google Drive   Not found on this Mac             [Choose the folder]
 [Add another folder]

 Password           Off                               [Set password]
 Import             Replace what is in the app with a backup      [Import a backup]
```

- [ ] **Step 1: Write the failing tests**

```ts
// autoBackup.test.ts, fake timers
'backs up at start when none was made today'
'does not back up at start when today already has one'
'backs up 10 minutes after the last change, once, however many changes'
'a new day while the app stays open triggers one'
'a failure is not retried until the next change or the next day'
// BackupPage.test.tsx, mockIPC
'shows each place with its last result, and a failed place in words'
'ticking iCloud Drive with no password suggests one, and "Not now" keeps the choice'
'setting a password needs it typed twice and says it cannot be recovered'
'the last remaining place can be turned off, with a warning that backups stop'
// ImportDialog.test.tsx
'shows date, matches and income before anything is replaced'     // "Made December 20, 2026", "42 matches", "$3,150.00 received"
'asks for the password only when needed, and again when wrong'
'imports only after "Replace my data" is pressed'
'a damaged file shows its message and offers no Replace button'
'after an import, "Undo import" names what comes back'           // "Bring back the 57 matches from before"
// DbGate.test.tsx
'the database error screen offers "Import a backup"'
```

- [ ] **Step 2: Run `npm test`.** Expected: FAIL.
- [ ] **Step 3: Implement.** Copy for the import confirmation: "This replaces everything in the app with this backup. Your current data is set aside, and you can undo this." Under cloud places: "The app saves the file here. Apple or Google uploads it." An automatic failure shows one quiet line on every page linking here, never a pop-up. Form dialogs stop closing on an outside click once something has been typed (phase 1 leftover), done in `components/ui/dialog.tsx` with a `dirty` prop.
- [ ] **Step 4: Run `npm test` and `npm run build`; screenshot the page and dialog at 1440 x 900 and 1100 x 700.** Expected: all pass, no overflow.
- [ ] **Step 5: Commit** as "Add backup page and automatic backups".

---

### Task 6: Run it for real

- [ ] **Step 1: In the packaged Linux build,** add a league, back up to two folders, delete the league, import, and confirm the league is back after the restart. Then undo. Repeat with a password (the Linux build needs a running secret service for this; if none can run here, say so and rely on the Mac check).
- [ ] **Step 2: Import from the database error screen** with a deliberately damaged `addedtime.db`.
- [ ] **Step 3: Open an encrypted backup without the app,** using the `age` command and `unzip`, and record the commands in `desktop/README.md` with where backups live and how to move to a new Mac.
- [ ] **Step 4: Run all tests, clippy and the build; commit** as "Document backup and import".
- [ ] **Step 5: Owner's check, on the Mac.** Allow the folder prompts; confirm files appear in Documents, iCloud Drive and Google Drive; set a password; import; undo. The Keychain and the macOS folder permissions can only be tested there.
