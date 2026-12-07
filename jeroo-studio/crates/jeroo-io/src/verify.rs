//! The export gate (docs/PLAN.md §7.8, §8.4). Code is checked exactly as it
//! will be written (native layout, no comments), run on every map of its
//! assignment, and cross-checked against the Python reference simulator.
//! Export is refused unless every check passes, or the user chooses
//! "Export anyway", which writes the same files and only warns.

use crate::engine::{Engine, EngineError};
use crate::project::{Assignment, Project};
use crate::zipio::{export_code, export_items, write_zip, ExportItem};
use jeroo_core::api::{envelope, stmt_lines};
use jeroo_core::goal;
use jeroo_core::interp::{run, RunOptions, RunResult};
use jeroo_core::island::{Cell, Island};
use jeroo_core::rules::{applies, check_static, describe, top_tier, Rule, RuleOutcome};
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

    /// Text and rules of a lab PDF (engine `pdf.rules`).
    fn pdf_rules(&self, _pdf: &[u8]) -> Result<Value, String> {
        Err("the Python engine is not available".into())
    }

    /// One page as a PNG with its text lines (engine `pdf.page`).
    fn pdf_page(&self, _pdf: &[u8], _page: u32) -> Result<Value, String> {
        Err("the Python engine is not available".into())
    }

    /// Island pictures of a lab PDF (engine `vision.read`).
    fn vision_read(
        &self,
        _pdf: &[u8],
        _maps: &Value,
        _examples: &Value,
        _images: bool,
    ) -> Result<Value, String> {
        Err("the Python engine is not available".into())
    }

    /// Optional model assist (engine `llm.assist`, docs/PLAN.md §7.10).
    fn llm_assist(&self, _params: Value) -> Result<Value, String> {
        Err("the Python engine is not available".into())
    }
}

impl CrossCheck for Engine {
    fn llm_assist(&self, params: Value) -> Result<Value, String> {
        self.call("llm.assist", params, Duration::from_secs(300))
            .map_err(|e| match e {
                EngineError::Spawn(m) => format!("the Python engine could not start ({m})"),
                other => other.to_string(),
            })
    }

    fn sim_run(&self, code: &str, map: &str, opts: RunOptions) -> Result<Value, String> {
        let params =
            json!({ "code": code, "map": map, "max_lines": opts.max_lines, "trace": opts.trace });
        self.call("sim.run", params, Duration::from_secs(300))
            .map_err(|e| match e {
                EngineError::Spawn(m) => format!("the Python engine could not start ({m})"),
                other => other.to_string(),
            })
    }

    fn vision_read(
        &self,
        pdf: &[u8],
        maps: &Value,
        examples: &Value,
        images: bool,
    ) -> Result<Value, String> {
        use base64::Engine as _;
        let data = base64::engine::general_purpose::STANDARD.encode(pdf);
        self.call(
            "vision.read",
            json!({ "data": data, "maps": maps, "examples": examples, "images": images }),
            Duration::from_secs(180),
        )
        .map_err(|e| match e {
            EngineError::Spawn(m) => format!("the Python engine could not start ({m})"),
            other => other.to_string(),
        })
    }

    fn pdf_page(&self, pdf: &[u8], page: u32) -> Result<Value, String> {
        use base64::Engine as _;
        let data = base64::engine::general_purpose::STANDARD.encode(pdf);
        self.call(
            "pdf.page",
            json!({ "data": data, "page": page }),
            Duration::from_secs(60),
        )
        .map_err(|e| match e {
            EngineError::Spawn(m) => format!("the Python engine could not start ({m})"),
            other => other.to_string(),
        })
    }

    fn pdf_rules(&self, pdf: &[u8]) -> Result<Value, String> {
        use base64::Engine as _;
        let data = base64::engine::general_purpose::STANDARD.encode(pdf);
        self.call(
            "pdf.rules",
            json!({ "data": data }),
            Duration::from_secs(180),
        )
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
        checks.extend(picture_check(a));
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
            checks.extend(picture_check(a));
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
    let mut runs: Vec<(String, Island, RunResult)> = Vec::new();
    for m in &a.maps {
        let map = m.text();
        if let Ok(island) = jev::parse(&map) {
            runs.push((m.name.clone(), island.clone(), run(&prog, &island, opts)));
        }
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
    checks.extend(rule_checks(a, &prog, &runs));
    checks.extend(picture_check(a));
    checks.extend(goal_checks(a, &prog, &runs));
    VerifyReport::finish(&a.name, checks, counts)
}

fn tier_text(t: Option<u32>) -> String {
    t.map_or("full credit".into(), |t| format!("{t}% credit"))
}

/// One check per rule. Unconfirmed rules that apply block export: the user
/// must confirm, edit or delete every rule read from the PDF.
pub fn rule_checks(
    a: &Assignment,
    prog: &jeroo_core::ast::Program,
    runs: &[(String, Island, RunResult)],
) -> Vec<Check> {
    let target = a.target_tier.or_else(|| top_tier(&a.rules));
    let mut out = Vec::new();
    for r in &a.rules {
        let id = format!("rule:{}", r.id);
        let label = describe(r);
        if !applies(r, target) {
            out.push(check(
                id,
                Status::Skip,
                label,
                Some(format!("Only needed for {}", tier_text(r.tier))),
            ));
            continue;
        }
        if !r.confirmed {
            let page = r.page.map_or(String::new(), |p| format!(" on page {p}"));
            out.push(check(
                id,
                Status::Fail,
                format!("Confirm rule: {label}"),
                Some(format!(
                    "Read{page}: \"{}\". Confirm, edit or delete it.",
                    r.source_text
                )),
            ));
            continue;
        }
        let (status, detail) = match check_static(r, prog) {
            RuleOutcome::Pass(d) => (Status::Pass, d),
            RuleOutcome::Fail(d) => (Status::Fail, d),
            RuleOutcome::Manual(d) => (Status::Warn, d),
            RuleOutcome::NeedsRun => dynamic_rule(r, a, runs),
        };
        out.push(check(id, status, label, Some(detail)));
    }
    out
}

fn dynamic_rule(
    r: &Rule,
    a: &Assignment,
    runs: &[(String, Island, RunResult)],
) -> (Status, String) {
    match r.kind.as_str() {
        "same_code_all_maps" => {
            let bad: Vec<&str> = runs
                .iter()
                .filter(|(_, _, res)| !res.ok())
                .map(|(n, _, _)| n.as_str())
                .collect();
            if runs.is_empty() {
                (Status::Fail, "no map to run on".into())
            } else if bad.is_empty() {
                (
                    Status::Pass,
                    format!("one program runs on all {} map(s)", runs.len()),
                )
            } else {
                (
                    Status::Fail,
                    format!("does not finish on {}", bad.join(", ")),
                )
            }
        }
        "map_files" => {
            let have: Vec<String> = a.maps.iter().map(|m| m.name.to_lowercase()).collect();
            let missing: Vec<&str> = r
                .value
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(Value::as_str)
                .filter(|n| !have.contains(&n.to_lowercase()))
                .collect();
            if missing.is_empty() {
                (Status::Pass, "every listed map is here".into())
            } else {
                (
                    Status::Warn,
                    format!(
                        "missing {}; the code is only tested on the maps you have",
                        missing.join(", ")
                    ),
                )
            }
        }
        "pick_at" | "plant_at" => {
            let pos = r
                .value
                .as_array()
                .and_then(|v| Some((v.first()?.as_i64()? as i32, v.get(1)?.as_i64()? as i32)));
            let Some(pos) = pos else {
                return (Status::Fail, "rule has no position".into());
            };
            let pick = r.kind == "pick_at";
            let mut checked = Vec::new();
            for (name, start, res) in runs {
                // A pick rule applies to maps with a flower there at the start.
                if pick && start.get(pos) != Cell::Flower {
                    continue;
                }
                let has = res.island.get(pos) == Cell::Flower;
                if has == pick {
                    let what = if pick { "still there" } else { "not planted" };
                    return (
                        Status::Fail,
                        format!("on {name} the flower at ({}, {}) is {what}", pos.0, pos.1),
                    );
                }
                checked.push(name.as_str());
            }
            if checked.is_empty() {
                (
                    Status::Warn,
                    format!("no map has a flower at ({}, {})", pos.0, pos.1),
                )
            } else {
                (Status::Pass, format!("done on {}", checked.join(", ")))
            }
        }
        "start_end_positions" | "stop_at_end" => {
            if a.goals.is_empty() {
                return (
                    Status::Warn,
                    "no goal yet: read the island pictures or set the goal".into(),
                );
            }
            let mut bad = Vec::new();
            for (name, _, res) in runs {
                let Some(g) = a.goals.iter().find(|g| &g.map == name) else {
                    continue;
                };
                let Ok(prog) = a
                    .code
                    .as_ref()
                    .map(|c| jeroo_core::jsc::read(&c.text()))
                    .transpose()
                else {
                    continue;
                };
                if r.kind == "start_end_positions" {
                    if let Some(p) = &prog {
                        bad.extend(
                            goal::check_starts(g, p)
                                .into_iter()
                                .map(|m| format!("{name}: {m}")),
                        );
                    }
                }
                if !res.ok() {
                    bad.push(format!("{name}: the program does not finish"));
                    continue;
                }
                bad.extend(
                    goal::check(g, res)
                        .into_iter()
                        .filter(|m| m.text.contains("Jeroo"))
                        .map(|m| format!("{name}: {}", m.text)),
                );
            }
            if bad.is_empty() {
                (
                    Status::Pass,
                    "starts and stops where the pictures show".into(),
                )
            } else {
                (Status::Fail, bad.join("; "))
            }
        }
        _ => (
            Status::Warn,
            "not checked automatically: check it yourself".into(),
        ),
    }
}

/// The run on each map against that map's goal (M7).
fn goal_checks(
    a: &Assignment,
    prog: &jeroo_core::ast::Program,
    runs: &[(String, Island, RunResult)],
) -> Vec<Check> {
    if a.goals.is_empty() {
        let why = if a.pdf.is_none() {
            "No PDF, so no island pictures to read the goal from. Set the goal in review."
        } else {
            "No pair of island pictures was matched to a map. Correct the pictures or set the goal in review."
        };
        return vec![check(
            "goal",
            Status::Skip,
            "Goal not checked",
            Some(why.into()),
        )];
    }
    let mut out = Vec::new();
    for (name, _, res) in runs {
        let id = format!("goal:{name}");
        let Some(g) = a.goals.iter().find(|g| &g.map == name) else {
            out.push(check(
                id,
                Status::Warn,
                format!("No goal for {name}"),
                Some("No pictures were matched to this map.".into()),
            ));
            continue;
        };
        let mut misses = goal::check(g, res);
        misses.extend(
            goal::check_starts(g, prog)
                .into_iter()
                .map(|text| goal::Miss {
                    text,
                    unsure: false,
                }),
        );
        let sure: Vec<&str> = misses
            .iter()
            .filter(|m| !m.unsure)
            .map(|m| m.text.as_str())
            .collect();
        let unsure: Vec<&str> = misses
            .iter()
            .filter(|m| m.unsure)
            .map(|m| m.text.as_str())
            .collect();
        let from = if g.source == "user" {
            "your goal"
        } else {
            "the pictures"
        };
        out.push(if !sure.is_empty() {
            check(
                id,
                Status::Fail,
                format!("Goal not met on {name}"),
                Some(format!("Compared with {from}: {}", sure.join("; "))),
            )
        } else if !unsure.is_empty() {
            check(
                id,
                Status::Warn,
                format!("Goal met on {name}, except cells read with low confidence"),
                Some(format!(
                    "{}. Check those cells in the pictures.",
                    unsure.join("; ")
                )),
            )
        } else {
            check(
                id,
                Status::Pass,
                format!("Goal met on {name}"),
                Some(format!("matches {from}")),
            )
        });
    }
    out
}

/// How the island pictures were read. Never blocks export: goals are not
/// built from the pictures until M7.
fn picture_check(a: &Assignment) -> Option<Check> {
    if a.pdf.is_none() || (a.figures.is_empty() && a.figures_note.is_none()) {
        return None;
    }
    if a.figures.is_empty() {
        return Some(check(
            "pictures",
            Status::Warn,
            "No island pictures read",
            a.figures_note.clone(),
        ));
    }
    let unsure = a.figures.iter().any(|f| {
        !f.uncertain.is_empty() || f.align["ambiguous"].as_bool().unwrap_or(false) || !f.calibrated
    });
    Some(check(
        "pictures",
        if unsure { Status::Warn } else { Status::Pass },
        "Island pictures read",
        Some(crate::figures::summary(&a.figures)),
    ))
}

/// Read the island pictures of every assignment whose PDF, maps or taught
/// examples changed since they were last read.
pub fn read_all_pictures(p: &mut Project, cc: &dyn CrossCheck) -> Vec<String> {
    let mut notes = Vec::new();
    for a in &mut p.assignments {
        if a.pdf.is_none() || a.figures_from == crate::figures::source_key(a) {
            continue;
        }
        match crate::figures::read_pictures(a, cc, false) {
            Ok(f) if f.is_empty() => {}
            Ok(f) => notes.push(format!("{}: {} read", a.name, crate::figures::summary(&f))),
            Err(e) => {
                a.figures_from = crate::figures::source_key(a);
                a.figures_note = Some(e.clone());
            }
        }
    }
    notes.extend(share_pdfs(p, cc));
    notes
}

/// The words of a PDF, lowercase letters and digits only.
fn text_of(pdf: &crate::project::FileEntry, cc: &dyn CrossCheck) -> String {
    cc.pdf_rules(&pdf.data)
        .ok()
        .and_then(|v| v["text"].as_str().map(crate::project::key))
        .unwrap_or_default()
}

/// The sheet names one of the assignment's maps (or its set, `KONG`).
fn names_a_map(text: &str, a: &Assignment) -> bool {
    a.maps.iter().any(|m| {
        let k = crate::project::key(m.name.rsplit_once('.').map_or(&m.name, |(s, _)| s));
        let set = k.trim_end_matches(|c: char| c.is_ascii_digit());
        (k.len() >= 3 && text.contains(&k)) || (set.len() >= 3 && text.contains(set))
    })
}

/// One PDF often covers several maps (`KONG1.jev` … `KONG6.jev` beside
/// `DKMaps.pdf`); maps whose names do not match the PDF land in assignments
/// of their own, with no pictures and so no goal. Give each such assignment
/// the PDF whose pictures show its map, with that PDF's rules.
pub fn share_pdfs(p: &mut Project, cc: &dyn CrossCheck) -> Vec<String> {
    let mut notes = Vec::new();
    // Assignments with a PDF that pictures maps they do not have.
    let sources: Vec<Assignment> = p
        .assignments
        .iter()
        .filter(|a| {
            a.pdf.is_some()
                && a.figures.iter().any(|f| {
                    f.map
                        .as_ref()
                        .is_none_or(|m| !a.maps.iter().any(|x| &x.name == m))
                })
        })
        .cloned()
        .collect();
    let mut done: Vec<String> = Vec::new();
    for src in &sources {
        let pdf = src.pdf.as_ref().expect("filtered on pdf");
        let fp = crate::project::fingerprint(&pdf.data);
        if done.contains(&fp) {
            continue; // the same PDF in two assignments
        }
        done.push(fp);
        let mut sheet_text: Option<String> = None;
        for b in p
            .assignments
            .iter_mut()
            .filter(|b| b.pdf.is_none() && !b.maps.is_empty())
        {
            let mut trial = b.clone();
            trial.pdf = Some(pdf.clone());
            if crate::figures::read_pictures(&mut trial, cc, false).is_err() {
                continue;
            }
            // Its own picture, or the sheet's example carried over to a
            // map the sheet names ("KONG1.jev - KONG8.jev").
            let shown = trial.figures.iter().any(|f| {
                crate::goals::matched(f)
                    && f.map
                        .as_ref()
                        .is_some_and(|m| trial.maps.iter().any(|x| &x.name == m))
            });
            let named = !shown
                && trial.goals.iter().any(|g| g.source == "example")
                && names_a_map(sheet_text.get_or_insert_with(|| text_of(pdf, cc)), &trial);
            if !shown && !named {
                continue;
            }
            let why = if shown {
                "shows its map"
            } else {
                "names its maps; goal from the sheet's example"
            };
            trial.rules = src.rules.clone();
            trial.rules_from = src.rules_from.clone();
            trial.rules_note = src.rules_note.clone();
            notes.push(format!(
                "{}: uses {} ({}), which {why}",
                trial.name, pdf.name, src.name
            ));
            *b = trial;
        }
    }
    notes
}

/// Read rules from each assignment's PDF that has not been read yet (or
/// changed). Returns one note per assignment read.
pub fn read_rules(p: &mut Project, cc: &dyn CrossCheck) -> Vec<String> {
    let mut notes = Vec::new();
    for a in &mut p.assignments {
        let Some(pdf) = &a.pdf else { continue };
        let fp = crate::project::fingerprint(&pdf.data);
        if a.rules_from.as_deref() == Some(fp.as_str()) {
            continue;
        }
        match cc.pdf_rules(&pdf.data) {
            Ok(v) => {
                let rules: Vec<Rule> =
                    serde_json::from_value(v["rules"].clone()).unwrap_or_default();
                let page_notes: Vec<String> = v["pages"]
                    .as_array()
                    .into_iter()
                    .flatten()
                    .flat_map(|pg| {
                        let n = pg["page"].as_u64().unwrap_or(0);
                        pg["notes"]
                            .as_array()
                            .cloned()
                            .unwrap_or_default()
                            .into_iter()
                            .filter_map(move |t| t.as_str().map(|t| format!("page {n}: {t}")))
                    })
                    .collect();
                notes.push(match rules.len() {
                    0 => format!("{}: no rules found in the PDF", a.name),
                    n => format!(
                        "{}: {n} rule(s) read from the PDF; confirm them before export",
                        a.name
                    ),
                });
                a.rules = rules;
                a.target_tier = None;
                a.rules_from = Some(fp);
                a.rules_note = (!page_notes.is_empty()).then(|| page_notes.join("; "));
            }
            Err(e) => {
                // "engine error -32602: cannot read PDF: …" -> "cannot read PDF: …"
                let e = match e.strip_prefix("engine error ") {
                    Some(rest) => rest
                        .split_once(": ")
                        .map_or(e.clone(), |(_, m)| m.to_string()),
                    None => e,
                };
                notes.push(format!("{}: rules not read ({e})", a.name));
                a.rules_note = Some(e);
            }
        }
    }
    notes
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
