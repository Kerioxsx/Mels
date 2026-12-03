pub mod commands;
pub mod sidecar;

use sidecar::{resolve_engine, Engine};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        // Started lazily on the first call; killed when the app state drops.
        .manage(Engine::new(resolve_engine()))
        .invoke_handler(tauri::generate_handler![
            commands::engine_ping,
            commands::core_info,
            commands::parse_jsc,
            commands::parse_map,
            commands::run_sim,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Jeroo Studio");
}
