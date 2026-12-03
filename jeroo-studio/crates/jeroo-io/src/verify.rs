//! The export gate (docs/PLAN.md §7.8, §8.4). Code is checked exactly as it
//! will be written (native layout, no comments), run on every map of its
//! assignment, and cross-checked against the Python reference simulator.
//! Export is refused unless every check passes, or the user chooses
//! "Export anyway", which writes the same files and only warns.

use crate::engine::{Engine, EngineError};
use crate::project::{Assignment, Project};
use crate::zipio::{export_code, export_items, write_zip, ExportItem};
use jeroo_core::api::{envelope, stmt_lines};
use jeroo_core::interp::RunOptions;
use jeroo_core::trace::{CrashCause, WarnKind};
use jeroo_core::{jev, jsc};
use serde::Serialize;
use serde_json::{json, Value};
use std::collections::BTreeMap;
use std::time::Duration;

/// Second opinion from the Python reference simulator.
pub trait CrossCheck {
    /// Same envelope as `jeroo_core::api::envelope`.
    fn sim_run(&self, code: &str, map: &str, opts: RunOptions) -> Result<Value, String>;
}

impl CrossCheck for Engine {
    fn sim_run(&self, code: &str, map: &str, opts: RunOptions) -> Result<Value, String> {
        let params =
            json!({ "code": code, "map": map, "max_lines": opts.max_lines, "trace": opts.trace });
        self.call("sim.run", params, Duration::from_secs(300))
            .map_err(|e| match e {
                EngineError::Spawn(m) => format!("the Python engine could not start ({m})"),
                other => other.to_string(),
            })
    }
}

/// Used when no engine is available: every cross-check fails.
pub struct NoCrossCheck;

impl CrossCheck for NoCrossCheck {
    fn sim_run(&self, _: &str, _: &str, _: RunOptions) -> Result<Value, String> {
        Err("the Python engine is not available".into())
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Status {
    Pass,
    Warn,
    Fail,
    Skip,
}

#[derive(Debug, Clone, Serialize)]
pub struct Check {
    pub id: String,
    pub status: Status,
    pub label: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub detail: Option<String>,
}

fn check(
    id: impl Into<String>,
    status: Status,
    label: impl Into<String>,
    detail: Option<String>,
) -> Check {
    Check {
        id: id.into(),
        status,
        label: label.into(),
        detail,
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct VerifyReport {
    pub assignment: String,
    pub ok: bool,
    pub checks: Vec<Check>,
    /// Statement lines per method, plus `main`.
    pub line_counts: BTreeMap<String, usize>,
}

impl VerifyReport {
    fn finish(assignment: &str, checks: Vec<Check>, line_counts: BTreeMap<String, usize>) -> Self {
        let ok = checks.iter().all(|c| c.status != Status::Fail);
        VerifyReport {
            assignment: assignment.into(),
            ok,
            checks,
            line_counts,
        }
    }
}

fn crash_text(c: CrashCause) -> &'static str {
    c.message()
}

fn warn_text(k: &str) -> String {
    let kind: Option<WarnKind> = serde_json::from_value(Value::String(k.into())).ok();
    kind.map_or(k.to_string(), |k| k.message().to_string())
}

/// One-line summary of a run envelope.
fn summarize(env: &Value) -> (Status, String) {
    if let Some(e) = env.get("compile_error") {
        return (
            Status::Fail,
            format!("does not compile: {}", e["message"].as_str().unwrap_or("?")),
        );
    }
    if let Some(e) = env.get("map_error") {
        return (
            Status::Fail,
            format!("map error: {}", e.as_str().unwrap_or("?")),
        );
    }
    let r = &env["result"];
    let o = &r["outcome"];
    let name = |id: &Value| {
        r["jeroos"][id.as_u64().unwrap_or(0) as usize]["name"]
            .as_str()
            .unwrap_or("a Jeroo")
            .to_string()
    };
    match o["kind"].as_str() {
        Some("finished") => {
            let ends: Vec<String> = r["jeroos"]
                .as_array()
                .into_iter()
                .flatten()
                .map(|j| {
                    format!(
                        "{} ends at ({}, {}) {} with {} flowers",
                        j["name"].as_str().unwrap_or("?"),
                        j["row"],
                        j["col"],
                        j["dir"].as_str().unwrap_or("?"),
                        j["flowers"]
                    )
                })
                .collect();
            (
                Status::Pass,
                format!(
                    "finishes after {} lines; {}",
                    r["lines_executed"],
                    ends.join("; ")
                ),
            )
        }
        Some("crashed") => {
            let cause: Option<CrashCause> = serde_json::from_value(o["cause"].clone()).ok();
            (
                Status::Fail,
                format!(
                    "line {}: {} {} at row {}, column {}",
                    o["line"],
                    name(&o["jeroo"]),
                    cause.map_or("crashed", crash_text),
                    o["at"][0],
                    o["at"][1]
                ),
            )
        }
        Some("step_limit") => (
            Status::Fail,
            format!(
                "stopped after {} lines (a loop that never ends?)",
                o["limit"]
            ),
        ),
        Some("error") => (
            Status::Fail,
            format!(
                "line {}: {}",
                o["line"],
                o["message"].as_str().unwrap_or("?")
            ),
        ),
        _ => (Status::Fail, "unexpected result".into()),
    }
}

/// Verify one assignment as it would be exported.
pub fn verify_assignment(a: &Assignment, cc: &dyn CrossCheck) -> VerifyReport {
    let mut checks = Vec::new();
    let mut counts = BTreeMap::new();
    let Some(code_file) = &a.code else {
        checks.push(check(
            "code",
            Status::Fail,
            "No code yet",
            Some("Write or import a .jsc for this assignment.".into()),
        ));
        return VerifyReport::finish(&a.name, checks, counts);
    };
    let source = code_file.text();
    let prog = match jsc::read(&source) {
        Ok(p) => p,
        Err(e) => {
            checks.push(check(
                "parse",
                Status::Fail,
                "Code does not compile",
                Some(e.to_string()),
            ));
            return VerifyReport::finish(&a.name, checks, counts);
        }
    };
    for m in &prog.methods {
        counts.insert(m.name.clone(), stmt_lines(&m.body));
    }
    counts.insert("main".into(), stmt_lines(&prog.main));
    checks.push(check("parse", Status::Pass, "Code compiles", None));

    let code = export_code(&source);
    let mut changes = Vec::new();
    if !prog.comment_lines.is_empty() {
        changes.push(format!(
            "{} comment line(s) removed",
            prog.comment_lines.len()
        ));
    }
    if code != source && changes.is_empty() {
        changes.push("converted to the native @PYTHON / @@ layout".into());
    }
    checks.push(if changes.is_empty() {
        check("format", Status::Pass, "Native layout, no comments", None)
    } else {
        check(
            "format",
            Status::Warn,
            "Rewritten on export",
            Some(changes.join("; ")),
        )
    });

    if a.maps.is_empty() {
        checks.push(check(
            "maps",
            Status::Fail,
            "No map to test on",
            Some("Import the assignment's .jev map.".into()),
        ));
    }
    // Cross-checks compare final state, warnings and line counts; full
    // traces are compared by tools/diff_sims.py.
    let opts = RunOptions {
        trace: false,
        ..Default::default()
    };
    for m in &a.maps {
        let map = m.text();
        if let Err(e) = jev::parse(&map) {
            checks.push(check(
                format!("map:{}", m.name),
                Status::Fail,
                format!("{}: invalid map", m.name),
                Some(e.to_string()),
            ));
            continue;
        }
        // Report against the editor's line numbers (the source); the
        // cross-check runs the exported text, which behaves the same.
        let (status, summary) = summarize(&envelope(&source, &map, opts));
        let rust = envelope(&code, &map, opts);
        checks.push(check(
            format!("run:{}", m.name),
            status,
            format!("Runs on {}", m.name),
            Some(summary),
        ));
        let shown = envelope(&source, &map, opts);
        let warns: Vec<String> = shown["result"]["warnings"]
            .as_array()
            .into_iter()
            .flatten()
            .map(|w| {
                format!(
                    "line {}: {}",
                    w["line"],
                    warn_text(w["kind"].as_str().unwrap_or(""))
                )
            })
            .collect();
        if !warns.is_empty() {
            let more = if warns.len() > 5 {
                format!(" (+{} more)", warns.len() - 5)
            } else {
                String::new()
            };
            checks.push(check(
                format!("warnings:{}", m.name),
                Status::Warn,
                format!("{} warning(s) on {}", warns.len(), m.name),
                Some(warns[..warns.len().min(5)].join("; ") + &more),
            ));
        }
        match cc.sim_run(&code, &map, opts) {
            Ok(py) if py == rust => checks.push(check(
                format!("agree:{}", m.name),
                Status::Pass,
                format!("Python simulator agrees on {}", m.name),
                None,
            )),
            Ok(py) => checks.push(check(
                format!("agree:{}", m.name),
                Status::Fail,
                format!("Simulators disagree on {}", m.name),
                Some(format!(
                    "Rust: {}; Python: {}",
                    summarize(&rust).1,
                    summarize(&py).1
                )),
            )),
            Err(e) => checks.push(check(
                format!("agree:{}", m.name),
                Status::Fail,
                format!("Not cross-checked on {}", m.name),
                Some(e),
            )),
        }
    }
    checks.push(check(
        "goal",
        Status::Skip,
        "Goal not checked",
        Some("Reading the goal from the PDF arrives with PDF analysis (M5 to M7).".into()),
    ));
    VerifyReport::finish(&a.name, checks, counts)
}

/// Extra files are kept as imported. Extra code must still compile, and is
/// written in the native layout, but has no map to run on.
pub fn check_extras(p: &Project) -> Vec<Check> {
    p.extras
        .iter()
        .filter(|e| e.name.to_ascii_lowercase().ends_with(".jsc"))
        .map(|e| match jsc::read(&e.text()) {
            Ok(_) => check(
                format!("extra:{}", e.name),
                Status::Warn,
                format!("{}: kept, not run", e.name),
                Some("Extra code is not paired with a map, so it is only compiled.".into()),
            ),
            Err(err) => check(
                format!("extra:{}", e.name),
                Status::Fail,
                format!("{}: does not compile", e.name),
                Some(err.to_string()),
            ),
        })
        .collect()
}

#[derive(Debug, Clone, Serialize)]
pub struct ExportPlan {
    pub ok: bool,
    pub files: Vec<ExportItem>,
    pub reports: Vec<VerifyReport>,
    pub extras: Vec<Check>,
}

pub fn plan_export(p: &Project, cc: &dyn CrossCheck) -> ExportPlan {
    let reports: Vec<VerifyReport> = p
        .sorted()
        .into_iter()
        .map(|a| verify_assignment(a, cc))
        .collect();
    let extras = check_extras(p);
    let ok = !reports.is_empty()
        && reports.iter().all(|r| r.ok)
        && extras.iter().all(|c| c.status != Status::Fail);
    ExportPlan {
        ok,
        files: export_items(p),
        reports,
        extras,
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct Exported {
    pub plan: ExportPlan,
    /// Present unless export was refused.
    #[serde(skip)]
    pub zip: Option<Vec<u8>>,
    /// True when written with "Export anyway" despite failed checks.
    pub forced: bool,
}

/// Build the assignments zip. Without `force`, refuses (zip is `None`)
/// unless every check passes.
pub fn export_zip(p: &Project, cc: &dyn CrossCheck, force: bool) -> Result<Exported, String> {
    let plan = plan_export(p, cc);
    if !plan.ok && !force {
        return Ok(Exported {
            plan,
            zip: None,
            forced: false,
        });
    }
    let zip = write_zip(&plan.files)?;
    let forced = !plan.ok;
    Ok(Exported {
        plan,
        zip: Some(zip),
        forced,
    })
}

/// Code for a single `.jsc` export, if the assignment verifies (or `force`).
pub fn export_jsc(
    a: &Assignment,
    cc: &dyn CrossCheck,
    force: bool,
) -> (VerifyReport, Option<String>) {
    let report = verify_assignment(a, cc);
    let text = (report.ok || force)
        .then(|| a.code.as_ref().map(|c| export_code(&c.text())))
        .flatten();
    (report, text)
}
