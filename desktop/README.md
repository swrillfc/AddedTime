# Added Time Desktop

A private Mac app for a soccer referee: assignments, match reports, pay, taxes and fitness. Everything is stored on this computer.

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

Built-in backup arrives in phase 2. Until then, quit the app and copy that whole folder.

## For developers

- Reads go through `useDb().select`. Every write goes through `useDb().batch`, which keeps all of its statements or none.
- Never edit a migration that has shipped. Add the next numbered file in `src-tauri/migrations/` and list it in `src-tauri/src/db.rs`, then raise `SCHEMA_VERSION` in `src/db/types.ts`.
- Never `DROP` or rebuild a table in a migration. Migrations run in a transaction with foreign keys on, so dropping a parent table silently deletes its children (dropping `matches` would delete every card and goal). Adding tables, columns and indexes is safe. If a rebuild is ever unavoidable, run it before the SQL plugin loads, with foreign keys off, and test that no child rows are lost.
