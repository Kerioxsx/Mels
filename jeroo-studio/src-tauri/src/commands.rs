//! Tauri commands exposed to the UI. Parsing and running go through
//! `jeroo_core::api`, the same code the `jeroo api` CLI uses, so the UI
//! gets identical replies in the desktop app and in browser tests.

use crate::sidecar::{Engine, DEFAULT_TIMEOUT};
use jeroo_core::api::{self, MapReply, ParseReply, SimReply};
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
