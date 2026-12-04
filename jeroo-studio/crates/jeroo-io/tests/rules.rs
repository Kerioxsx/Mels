//! M5: rules read from lab PDFs gate the export. Unconfirmed rules block
//! it; confirmed rules are checked against the code and the runs.

use jeroo_core::interp::RunOptions;
use jeroo_io::engine::test_engine;
use jeroo_io::project::{import, Assignment, InFile, Project};
use jeroo_io::verify::{read_rules, verify_assignment, CrossCheck, Status, VerifyReport};
use serde_json::{json, Value};
use std::path::PathBuf;

fn root() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../..")
}

/// Real sim cross-check, canned PDF rules (no PyMuPDF needed).
struct Canned(Value);

impl CrossCheck for Canned {
    fn sim_run(&self, code: &str, map: &str, opts: RunOptions) -> Result<Value, String> {
        test_engine().sim_run(code, map, opts)
    }
    fn pdf_rules(&self, _: &[u8]) -> Result<Value, String> {
        Ok(self.0.clone())
    }
}

fn status(r: &VerifyReport, id: &str) -> Status {
    r.checks
        .iter()
        .find(|c| c.id == id)
        .unwrap_or_else(|| panic!("no check {id}: {:#?}", r.checks))
        .status
}

fn maze_four() -> Project {
    let fx = |n: &str| {
        std::fs::read_to_string(root().join("crates/jeroo-core/tests/fixtures").join(n))
            .unwrap()
            .replace("\r\n", "\n")
            .into_bytes()
    };
    let files = vec![
        InFile {
            name: "05b.Maze_Four_2.pdf".into(),
            data: b"%PDF-1.4 stand-in".to_vec(),
        },
        InFile {
            name: "MazeFour.jev".into(),
            data: fx("MazeFour.jev"),
        },
        InFile {
            name: "Maze_Four.jsc".into(),
            data: fx("Maze_Four.jsc"),
        },
    ];
    import(Project::default(), files).project
}

fn rule(id: &str, kind: &str, value: Value, tier: Option<u32>) -> Value {
    json!({"id": id, "kind": kind, "value": value, "tier": tier, "source_text": "s", "page": 1, "confidence": 0.9, "confirmed": false})
}

#[test]
fn rules_gate_the_export() {
    let canned = Canned(json!({"rules": [
        rule("r1", "max_uses", json!({"item": "while", "max": 1}), Some(90)),
        rule("r2", "ban_construct", json!("else"), Some(100)),
        rule("r3", "max_uses", json!({"item": "hop()", "max": 0}), Some(100)),
        rule("r4", "same_code_all_maps", Value::Null, None),
        rule("r5", "map_files", json!(["MazeFour.jev", "MazeFive.jev"]), None),
    ], "pages": []}));
    let mut p = maze_four();
    let notes = read_rules(&mut p, &canned);
    assert!(notes[0].contains("5 rule(s)"), "{notes:?}");
    // Reading again does nothing: the PDF has not changed.
    assert!(read_rules(&mut p, &canned).is_empty());

    let a: &mut Assignment = &mut p.assignments[0];
    let r = verify_assignment(a, &canned);
    assert!(!r.ok, "unconfirmed rules block export");
    assert_eq!(status(&r, "rule:r1"), Status::Fail);

    for x in &mut a.rules {
        x.confirmed = true;
    }
    let r = verify_assignment(a, &canned);
    assert_eq!(status(&r, "rule:r1"), Status::Pass);
    assert_eq!(status(&r, "rule:r2"), Status::Pass);
    assert_eq!(status(&r, "rule:r3"), Status::Fail, "one hop() > 0");
    assert_eq!(status(&r, "rule:r4"), Status::Pass);
    assert_eq!(
        status(&r, "rule:r5"),
        Status::Warn,
        "MazeFive.jev is missing"
    );
    assert!(!r.ok);

    // Aiming for 90% credit leaves the 100% rules out.
    a.target_tier = Some(90);
    let r = verify_assignment(a, &canned);
    assert_eq!(status(&r, "rule:r3"), Status::Skip);
    assert!(r.ok, "{:#?}", r.checks);
}

/// The real course zip and PDFs, when present (not committed). Each course
/// solution is checked against the rules read from its own lab sheet.
#[test]
fn course_solutions_meet_their_lab_rules() {
    let p = root().join("corpus/Jeroo_Assignments.zip");
    let Ok(data) = std::fs::read(&p) else {
        eprintln!("skipped: {} not present", p.display());
        return;
    };
    let engine = test_engine();
    let mut project = import(
        Project::default(),
        vec![InFile {
            name: "Jeroo_Assignments.zip".into(),
            data,
        }],
    )
    .project;
    let notes = read_rules(&mut project, &engine);
    if notes.iter().any(|n| n.contains("not installed")) {
        eprintln!("skipped: PDF support not installed: {notes:?}");
        return;
    }
    let mut failing = Vec::new();
    for a in &mut project.assignments {
        assert!(!a.rules.is_empty(), "{}: {notes:?}", a.name);
        for r in &mut a.rules {
            r.confirmed = true;
        }
        let rep = verify_assignment(a, &engine);
        for c in &rep.checks {
            if c.id.starts_with("rule:") && c.status == Status::Fail {
                failing.push(format!(
                    "{}: {} ({})",
                    a.name,
                    c.label,
                    c.detail.clone().unwrap_or_default()
                ));
            }
        }
    }
    // Known: the Harvester solution uses isFlower(HERE) twice (while
    // condition and if), so it meets the 90% tier but not 100%.
    assert_eq!(failing.len(), 1, "{failing:#?}");
    assert!(
        failing[0].starts_with("Harvester: At most 1 isFlower(HERE)"),
        "{failing:#?}"
    );
    let h = project
        .assignments
        .iter_mut()
        .find(|a| a.name == "Harvester")
        .unwrap();
    h.target_tier = Some(90);
    let rep = verify_assignment(h, &engine);
    assert!(rep.ok, "{:#?}", rep.checks);
}
