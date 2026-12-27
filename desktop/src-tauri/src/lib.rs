mod backup;
mod db;
mod directions;
mod mapbox;
mod model;
mod receipts;
mod report_output;
mod updates;
mod website;

use tauri::Manager;

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        // Not preloaded: the page opens the database, so a failure can be shown in the window.
        .plugin(tauri_plugin_sql::Builder::default().add_migrations(db::DB_URL, db::migrations()).build())
        .setup(|app| {
            // The folder the SQL plugin keeps the database in.
            let data_dir = app.path().app_config_dir()?;
            app.manage(backup::start(&data_dir));
            report_output::clean_outbox(&data_dir, std::time::SystemTime::now());
            app.manage(backup::Backups::new(
                data_dir,
                app.path().home_dir()?,
                Box::new(backup::Keychain("backup-password")),
            ));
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
            report_output::open_report_pdf,
            report_output::save_report_pdf,
            report_output::draft_report_email,
            report_output::save_csv,
            receipts::add_receipt,
            receipts::open_receipt,
            receipts::delete_files,
            receipts::keep_workout,
            updates::about_app,
            updates::check_for_update,
            updates::install_update,
            directions::has_route_key,
            directions::set_route_key,
            directions::round_trip,
            mapbox::has_map_key,
            mapbox::set_map_key,
            mapbox::satellite_image,
            model::model_state,
            model::ask_model,
            website::open_website,
            website::fetch_json,
            website::open_in_maps,
        ])
        .build(tauri::generate_context!())
        .expect("error while running Added Time Desktop")
        .run(|app, event| {
            if let tauri::RunEvent::Exit = event {
                backup::on_quit(app);
            }
        });
}
