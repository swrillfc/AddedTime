# Added Time Desktop

A private Mac app for a football referee: assignments, match reports, pay, taxes and fitness. Everything is stored on this computer.

## Set up a Mac

1. Xcode Command Line Tools: `xcode-select --install`
2. Rust: https://rustup.rs
3. Node 24.15 or newer (or 22.22.2 or newer on version 22): https://nodejs.org
4. In this folder: `npm install`

## Run and build

| Command | What it does |
|---|---|
| `npm run tauri dev` | Runs the app and reloads as you edit |
| `npm run tauri build -- --bundles app` | Builds the app |
| `npm test` | Tests the interface and the database code |
| `cargo test` (in `src-tauri/`, after one `npm run build`) | Tests the Rust code |

The finished app is `src-tauri/target/release/bundle/macos/Added Time Desktop.app`. Drag it to Applications.

It is signed for local use only, not with an Apple developer certificate. It opens normally on the Mac that built it. If you copy it to another Mac, that Mac will ask you to allow it in System Settings, Privacy & Security.

## Your data

`~/Library/Application Support/com.addedtimewatchworks.desktop/addedtime.db`

Everything the app knows is in that folder. Do not put the folder itself in iCloud Drive or Google Drive: syncing a database while it is open can damage it. Use backups instead.

## Match reports

1. Enter your name in Settings, Your Details. Give each league its "Send reports to" address in Settings, Leagues.
2. Log the match, then its cards and goals under Events.
3. Under Report, add comments and fix anything listed as missing. Mark final makes version 1.0.
4. Email report opens a draft in your mail app with the PDF attached. You check it and send it.

Change something afterwards and the report shows what is different. Issue corrected version makes 1.1, asks for a reason, and can print the changes in the PDF. Every version stays in the changelog.

A league with its own questions gets a template in Settings, Report Templates.

## Backups

Settings, Backup & Import. Choose one or more places:

| Place | Folder |
|---|---|
| This Mac | `Documents/Added Time Backups` |
| iCloud Drive | `Added Time Backups` in iCloud Drive |
| Google Drive | `Added Time Backups` in My Drive (needs Google Drive for desktop) |
| Another folder | `Added Time Backups` in the folder you choose, such as a USB drive |

The app backs up at the first open of each day and soon after changes, and when you quit if something is not backed up yet. It keeps the newest 30 automatic files in each place, and never deletes the ones you make with Back up now.

A password is optional. A forgotten one cannot be recovered.

### Move to a new Mac

1. On the old Mac, choose Back up now.
2. On the new Mac, install the app and open it.
3. Settings, Backup & Import, Import a backup, and pick the newest file.
4. Turn on the backup places and set the password again. Those settings belong to each Mac.

If the database will not open, the error screen offers the same import.

### Undo an import

Undo import steps back one import at a time, to the data you started with. The app also makes an ordinary backup before each import and undo, and keeps what was replaced for at least 30 days in `before-restore` in the data folder.

### Open a backup without the app

A backup is an ordinary zip file with the database and one CSV per table:

    unzip "Added Time 2026-12-27 auto.atbackup" -d backup

With a password, decrypt it first with [age](https://age-encryption.org):

    age --decrypt -o backup.zip "Added Time 2026-12-27 auto.atbackup"
    unzip backup.zip -d backup

## For developers

- Reads go through `useDb().select`. Every write goes through `useDb().batch`, which keeps all of its statements or none.
- Never edit a migration that has shipped. Add the next numbered file in `src-tauri/migrations/` and list it in `src-tauri/src/db.rs`, then raise `SCHEMA_VERSION` in `src/db/types.ts`.
- Never `DROP` or rebuild a table in a migration. Migrations run in a transaction with foreign keys on, so dropping a parent table silently deletes its children (dropping `matches` would delete every card and goal). Adding tables, columns and indexes is safe. If a rebuild is ever unavoidable, run it before the SQL plugin loads, with foreign keys off, and test that no child rows are lost.
- Write in British English, in the app, the reports and the docs, and call the game football. Names from CSS, libraries and the first migration keep their spelling.
