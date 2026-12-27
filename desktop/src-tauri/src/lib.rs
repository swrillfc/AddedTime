mod backup;
mod db;

pub fn run() {
    tauri::Builder::default()
        // Not preloaded: the page opens the database, so a failure can be shown in the window.
        .plugin(tauri_plugin_sql::Builder::default().add_migrations(db::DB_URL, db::migrations()).build())
        .invoke_handler(tauri::generate_handler![db::db_batch])
        .run(tauri::generate_context!())
        .expect("error while running Added Time Desktop");
}
