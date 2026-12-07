pub mod commands;

use jeroo_io::engine::{resolve_engine, Engine};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        // In-app updates: signed builds from the GitHub releases (latest.json).
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        // Started lazily on the first call; killed when the app state drops.
        .manage(Engine::new(resolve_engine()))
        .invoke_handler(tauri::generate_handler![
            commands::engine_ping,
            commands::core_info,
            commands::parse_jsc,
            commands::parse_map,
            commands::run_sim,
            commands::project_api,
            commands::import_paths,
            commands::write_file,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Jeroo Studio");
}
