mod backup;
mod db;

use tauri::Manager;

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        // Not preloaded: the page opens the database, so a failure can be shown in the window.
        .plugin(tauri_plugin_sql::Builder::default().add_migrations(db::DB_URL, db::migrations()).build())
        .setup(|app| {
            // The folder the SQL plugin keeps the database in.
            let data_dir = app.path().app_config_dir()?;
            app.manage(backup::start(&data_dir));
            app.manage(backup::Backups::new(data_dir, app.path().home_dir()?, Box::new(backup::Keychain)));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            db::db_batch,
            backup::prepare_data_folder,
            backup::backup_status,
            backup::set_backup_places,
            backup::set_backup_password,
            backup::back_up,
            backup::inspect_backup,
            backup::import_backup,
            backup::undo_import,
        ])
        .build(tauri::generate_context!())
        .expect("error while running Added Time Desktop")
        .run(|app, event| {
            if let tauri::RunEvent::Exit = event {
                backup::on_quit(app);
            }
        });
}
