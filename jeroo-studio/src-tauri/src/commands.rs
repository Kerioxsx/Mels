//! Tauri commands exposed to the UI. M0/M1 scope: engine ping, and
//! parse/run through jeroo-core so the UI can already exercise the simulator.

use crate::sidecar::{Engine, DEFAULT_TIMEOUT};
use jeroo_core::interp::{run, RunOptions, RunResult};
use jeroo_core::{jev, jsc};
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

#[derive(Serialize)]
pub struct ParseReply {
    pub ok: bool,
    pub native: Option<String>,
    pub error: Option<jeroo_core::CompileError>,
}

#[tauri::command]
pub fn parse_jsc(source: String) -> ParseReply {
    match jsc::read(&source) {
        Ok(p) => ParseReply {
            ok: true,
            native: Some(jsc::write(&p)),
            error: None,
        },
        Err(e) => ParseReply {
            ok: false,
            native: None,
            error: Some(e),
        },
    }
}

#[tauri::command]
pub async fn run_sim(source: String, map: String) -> Result<RunResult, String> {
    let prog = jsc::read(&source).map_err(|e| e.to_string())?;
    let island = jev::parse(&map).map_err(|e| e.to_string())?;
    Ok(run(&prog, &island, RunOptions::default()))
}
