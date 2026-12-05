//! The project commands the UI calls (`jeroo_io::api::call`), end to end
//! with the real Rust simulator and a canned cross-check.

use jeroo_core::interp::RunOptions;
use jeroo_io::api::{call, COMMANDS};
use jeroo_io::engine::test_engine;
use jeroo_io::verify::CrossCheck;
use serde_json::{json, Value};
use std::path::PathBuf;

struct Canned;

impl CrossCheck for Canned {
    fn sim_run(&self, code: &str, map: &str, opts: RunOptions) -> Result<Value, String> {
        test_engine().sim_run(code, map, opts)
    }
    fn pdf_rules(&self, _: &[u8]) -> Result<Value, String> {
        Ok(json!({"rules": [], "pages": []}))
    }
    fn pdf_page(&self, _: &[u8], page: u32) -> Result<Value, String> {
        Ok(json!({"page": page}))
    }
    fn vision_read(&self, _: &[u8], _: &Value, _: &Value, _: bool) -> Result<Value, String> {
        Ok(json!({"figures": []}))
    }
}

fn b64(p: &str) -> String {
    use base64::Engine as _;
    let path = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../jeroo-core/tests/fixtures")
        .join(p);
    let text = std::fs::read_to_string(path).unwrap().replace("\r\n", "\n");
    base64::engine::general_purpose::STANDARD.encode(text)
}

fn files() -> Value {
    json!([
        {"name": "05b.Maze_Four_2.pdf", "data": "JVBERi0xLjQ="},
        {"name": "MazeFour.jev", "data": b64("MazeFour.jev")},
        {"name": "Maze_Four.jsc", "data": b64("Maze_Four.jsc")},
    ])
}

#[test]
fn every_project_command_answers() {
    let imported = call(
        "import_files",
        &json!({"project": null, "files": files()}),
        &Canned,
    )
    .unwrap();
    let project = imported["project"].clone();
    assert_eq!(project["assignments"][0]["name"], "Maze_Four");
    let a = project["assignments"][0].clone();

    let r = call("verify_assignment", &json!({"assignment": a}), &Canned).unwrap();
    assert_eq!(r["ok"], true, "{r:#}");
    let plan = call("plan_export", &json!({"project": project}), &Canned).unwrap();
    assert_eq!(plan["ok"], true);
    let z = call(
        "export_zip",
        &json!({"project": project, "force": false}),
        &Canned,
    )
    .unwrap();
    assert!(z["zip"].as_str().is_some_and(|s| !s.is_empty()));
    let j = call(
        "export_jsc",
        &json!({"assignment": a, "force": false}),
        &Canned,
    )
    .unwrap();
    assert!(j["text"].as_str().unwrap().starts_with("@PYTHON"));
    let saved = call("save_project", &json!({"project": project}), &Canned).unwrap();
    assert!(saved["data"].is_string());
    let again = call(
        "import_files",
        &json!({"project": null, "files": [{"name": "p.jstudio", "data": saved["data"]}]}),
        &Canned,
    )
    .unwrap();
    assert_eq!(again["project"]["assignments"][0]["name"], "Maze_Four");
    let rr = call("read_rules", &json!({"project": project}), &Canned).unwrap();
    assert!(rr["notes"].is_array());
    let rf = call(
        "read_figures",
        &json!({"assignment": a, "images": false}),
        &Canned,
    )
    .unwrap();
    assert!(rf["assignment"].is_object());
    let pg = call("pdf_page", &json!({"assignment": a, "page": 2}), &Canned).unwrap();
    assert_eq!(pg["page"], 2);
    let s = call("solve", &json!({"assignment": a}), &Canned).unwrap();
    assert!(s["solution"].is_object());

    assert!(call("no_such", &json!({}), &Canned).is_err());
    assert!(
        call("verify_assignment", &json!({"assignment": 5}), &Canned)
            .unwrap_err()
            .contains("bad argument")
    );
    assert!(COMMANDS.contains(&"assist_run"));
}
