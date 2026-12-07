//! Tauri commands exposed to the UI. Parsing and running go through
//! `jeroo_core::api`, the same code the `jeroo api` CLI uses, so the UI
//! gets identical replies in the desktop app and in browser tests.

use base64::Engine as _;
use jeroo_core::api::{self, MapReply, ParseReply, SimReply};
use jeroo_io::engine::{Engine, DEFAULT_TIMEOUT};
use jeroo_io::project::{import, Imported, Project};
use serde::Serialize;
use serde_json::{json, Value};
use tauri::State;

#[tauri::command]
pub async fn engine_ping(engine: State<'_, Engine>) -> Result<Value, String> {
    // Blocking I/O; Tauri runs async commands off the main thread.
    engine
        .call("engine.ping", json!({}), DEFAULT_TIMEOUT)
        .map_err(|e| e.to_string())
}

#[derive(Serialize)]
pub struct CoreInfo {
    pub version: &'static str,
}

#[tauri::command]
pub fn core_info() -> CoreInfo {
    CoreInfo {
        version: env!("CARGO_PKG_VERSION"),
    }
}

#[tauri::command]
pub fn parse_jsc(source: String) -> ParseReply {
    api::parse_jsc(&source)
}

#[tauri::command]
pub fn parse_map(map: String) -> MapReply {
    api::parse_map(&map)
}

#[tauri::command]
pub async fn run_sim(source: String, map: String) -> Result<SimReply, String> {
    api::run_sim(&source, &map)
}

/// Project commands (import, verify, export, save); see `jeroo_io::api`.
/// Verification calls the Python engine, so this runs off the main thread.
#[tauri::command]
pub async fn project_api(
    engine: State<'_, Engine>,
    cmd: String,
    args: Value,
) -> Result<Value, String> {
    jeroo_io::api::call(&cmd, &args, &*engine)
}

/// Import files and folders the user dropped or picked, by path.
#[tauri::command]
pub async fn import_paths(
    project: Option<Project>,
    paths: Vec<String>,
) -> Result<Imported, String> {
    let paths: Vec<std::path::PathBuf> = paths.into_iter().map(Into::into).collect();
    let files = jeroo_io::api::read_paths(&paths)?;
    Ok(import(project.unwrap_or_default(), files))
}

/// Write bytes (base64) to a path the user chose in a save dialog.
#[tauri::command]
pub async fn write_file(path: String, data: String) -> Result<(), String> {
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(data.as_bytes())
        .map_err(|e| e.to_string())?;
    std::fs::write(&path, bytes).map_err(|e| format!("{path}: {e}"))
}
