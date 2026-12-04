//! M10: the optional model assist. Its answers are suggestions: they are
//! unconfirmed, marked "llm", and go through the same verifier; nothing is
//! sent while it is off, without a key, or without the preview's digest.

use jeroo_core::goal::{program_starts, MapGoal, Pose};
use jeroo_core::interp::{run, RunOptions};
use jeroo_core::island::Cell;
use jeroo_core::{jev, jsc};
use jeroo_io::assist::{self, Ask, Suggestions};
use jeroo_io::engine::test_engine;
use jeroo_io::project::{import, Assignment, InFile, Project};
use jeroo_io::solve::solve_assignment;
use jeroo_io::verify::{verify_assignment, CrossCheck};
use serde_json::{json, Value};
use std::cell::RefCell;
use std::path::PathBuf;
use std::sync::Mutex;

// The settings and key store are found through the environment.
static ENV: Mutex<()> = Mutex::new(());
const KEY: &str = "sk-ant-test-key-0001";

fn root() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../..")
}

fn fx(n: &str) -> Vec<u8> {
    std::fs::read_to_string(root().join("crates/jeroo-core/tests/fixtures").join(n))
        .unwrap()
        .replace("\r\n", "\n")
        .into_bytes()
}

fn sandbox(tag: &str) -> PathBuf {
    let d = std::env::temp_dir().join(format!("jeroo-assist-{tag}-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&d);
    std::fs::create_dir_all(&d).unwrap();
    std::env::set_var("JEROO_CONFIG_DIR", &d);
    std::env::set_var("JEROO_TEST_KEYSTORE", d.join("key"));
    d
}

/// Maze_Four with no rules read (as if the PDF were a scan L1 could not
/// read) and the goal its course solution reaches.
fn lab() -> Assignment {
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
    let mut a = import(Project::default(), files)
        .project
        .assignments
        .remove(0);
    let prog = jsc::read(&String::from_utf8(fx("Maze_Four.jsc")).unwrap()).unwrap();
    let isl = jev::parse(&String::from_utf8(fx("MazeFour.jev")).unwrap()).unwrap();
    let r = run(
        &prog,
        &isl,
        RunOptions {
            trace: false,
            ..Default::default()
        },
    );
    let cells = |c| {
        r.island
            .positions(c)
            .into_iter()
            .map(|(a, b)| [a as i32, b as i32])
            .collect()
    };
    a.goals = vec![MapGoal {
        map: "MazeFour.jev".into(),
        start: program_starts(&prog)
            .into_iter()
            .map(|mut s| {
                s.flowers = None;
                s
            })
            .collect(),
        end: r
            .jeroos
            .iter()
            .map(|j| Pose {
                row: j.row,
                col: j.col,
                dir: Some(j.dir),
            })
            .collect(),
        flowers: cells(Cell::Flower),
        nets: cells(Cell::Net),
        ignore: r.jeroos.iter().map(|j| [j.row, j.col]).collect(),
        unsure: vec![],
        source: "test".into(),
        confidence: 1.0,
    }];
    a.rules.clear();
    a
}

/// Real sim cross-check; a canned model behind `llm.assist` that records
/// what it was asked.
struct Fake {
    answer: Value,
    seen: RefCell<Vec<Value>>,
}

impl CrossCheck for Fake {
    fn sim_run(&self, code: &str, map: &str, opts: RunOptions) -> Result<Value, String> {
        test_engine().sim_run(code, map, opts)
    }
    fn llm_assist(&self, p: Value) -> Result<Value, String> {
        self.seen.borrow_mut().push(p.clone());
        if p["dry_run"] == json!(true) {
            assert!(p.get("key").is_none(), "a preview never carries the key");
            return Ok(json!({"preview": {"digest": "d1", "parts": [], "bytes": 10}}));
        }
        if p["confirm"] != json!("d1") {
            return Err("the request changed since its preview".into());
        }
        Ok(self.answer.clone())
    }
}

fn suggested(kind: &str, value: Value) -> Value {
    json!({"id": "x", "kind": kind, "value": value, "tier": null, "source_text": "s",
           "page": 1, "confidence": 0.8, "confirmed": true, "provenance": "llm"})
}

#[test]
fn suggestions_are_gated_unconfirmed_and_verified() {
    let _g = ENV.lock().unwrap_or_else(|e| e.into_inner());
    let dir = sandbox("gate");
    let fake = Fake {
        answer: json!({"task": "rules", "model": "m", "rules": [
            suggested("ban_construct", json!("while")),
            suggested("max_lines_main", json!({"max": 1})),
            {"kind": 7},
        ], "dropped": ["suggestion 4: unknown kind"]}),
        seen: RefCell::new(vec![]),
    };
    let a = lab();
    let ask = Ask {
        task: "rules".into(),
        ..Default::default()
    };

    // Off by default: a preview works (nothing is sent), a run does not.
    let st = assist::status();
    assert!(!st.enabled && !st.has_key && st.store == "test");
    assert_eq!(assist::preview(&a, &ask, &fake).unwrap()["digest"], "d1");
    assert!(assist::run(&a, &ask, "d1", &fake)
        .unwrap_err()
        .contains("off"));
    assist::save_settings(&assist::Settings {
        enabled: true,
        ..Default::default()
    })
    .unwrap();
    assert!(assist::run(&a, &ask, "d1", &fake)
        .unwrap_err()
        .contains("no API key"));
    assert!(assist::set_key("not a key").is_err());
    assist::set_key(KEY).unwrap();
    assert!(assist::status().has_key);
    // A stale digest is refused by the engine.
    assert!(assist::run(&a, &ask, "old", &fake).is_err());
    let s = assist::run(&a, &ask, "d1", &fake).unwrap();
    let sent = fake.seen.borrow().last().cloned().unwrap();
    assert_eq!(sent["key"], KEY);
    // The key is in no reply and in no settings file.
    assert!(!serde_json::to_string(&s).unwrap().contains(KEY));
    assert!(!serde_json::to_string(&assist::status())
        .unwrap()
        .contains(KEY));
    assert!(!std::fs::read_to_string(dir.join("settings.json"))
        .unwrap()
        .contains(KEY));

    // Whatever the model said, its rules are unconfirmed and its own.
    assert_eq!(s.rules.len(), 2);
    assert!(s
        .rules
        .iter()
        .all(|r| !r.confirmed && r.provenance == "llm"));
    assert_eq!(s.dropped.len(), 2, "{:?}", s.dropped);

    // Without the assist the course solution passes: the lab's "no while"
    // rule was never read (coverage gap).
    let before = verify_assignment(&a, &fake);
    assert!(before.ok, "{:#?}", before.checks);

    // Accepting adds the rule unconfirmed: export is blocked until the
    // user confirms it, exactly like a rule read from the PDF.
    let mut b = a.clone();
    assist::accept(&mut b, &s, &["llm1".into()], false);
    assert_eq!(b.rules.len(), 1);
    assert!(!verify_assignment(&b, &fake).ok);
    b.rules[0].confirmed = true;
    // Confirmed, it is checked: the course code uses while and fails.
    assert!(!verify_assignment(&b, &fake).ok);
    // The planner meets it and the gate verifies the new code.
    let solved = solve_assignment(&b, &fake);
    assert!(solved.verified, "{:?}", solved.solution.notes);
    assert!(!solved.code.as_deref().unwrap().contains("while"));

    // A wrong suggestion is caught, not faked: main cannot be one line.
    let mut c = b.clone();
    assist::accept(&mut c, &s, &["llm2".into()], false);
    c.rules.iter_mut().for_each(|r| r.confirmed = true);
    assert!(!solve_assignment(&c, &fake).verified);

    // Asking again: rules already present are listed as known.
    let s2 = assist::run(&b, &ask, "d1", &fake).unwrap();
    assert_eq!(s2.known.len(), 1);
    assist::clear_key().unwrap();
    assert!(!assist::status().has_key);
}

#[test]
fn an_accepted_goal_becomes_the_users_and_is_checked() {
    let _g = ENV.lock().unwrap_or_else(|e| e.into_inner());
    sandbox("goal");
    let mut a = lab();
    let mut goal = a.goals[0].clone();
    // The model misread one cell: a flower where the run leaves none.
    let free = (0..24)
        .flat_map(|r| (0..24).map(move |c| [r, c]))
        .find(|at| !goal.flowers.contains(at) && !goal.ignore.contains(at))
        .unwrap();
    goal.flowers.push(free);
    let s = Suggestions {
        task: "figure".into(),
        goal: Some(MapGoal {
            source: "llm".into(),
            ..goal
        }),
        ..Default::default()
    };
    assist::accept(&mut a, &s, &[], true);
    assert_eq!(a.goals.len(), 1);
    assert_eq!(a.goals[0].source, "user");
    let fake = Fake {
        answer: Value::Null,
        seen: RefCell::new(vec![]),
    };
    let r = verify_assignment(&a, &fake);
    assert!(!r.ok, "the misread goal is not met and the gate says so");
}

#[test]
fn engine_round_trip_with_the_mock_model() {
    // Rust -> Python engine -> mock provider, explain task (no PDF needed).
    let _g = ENV.lock().unwrap_or_else(|e| e.into_inner());
    let dir = sandbox("engine");
    std::fs::write(
        dir.join("mock.json"),
        r#"{"explain": {"summary": "The code uses a while loop.", "steps": ["Walk the path with hops instead."]}}"#,
    )
    .unwrap();
    std::env::set_var("JEROO_LLM_MOCK", dir.join("mock.json"));
    let engine = test_engine();
    let a = lab();
    let ask = Ask {
        task: "explain".into(),
        problems: vec!["while is used".into()],
        ..Default::default()
    };
    let pre = assist::preview(&a, &ask, &engine).unwrap();
    assert_eq!(pre["model"], assist::DEFAULT_MODEL);
    assert!(pre["parts"][0]["text"]
        .as_str()
        .unwrap()
        .contains("while is used"));
    assist::save_settings(&assist::Settings {
        enabled: true,
        ..Default::default()
    })
    .unwrap();
    assist::set_key(KEY).unwrap();
    let s = assist::run(&a, &ask, pre["digest"].as_str().unwrap(), &engine).unwrap();
    std::env::remove_var("JEROO_LLM_MOCK");
    assert_eq!(s.provenance, "llm");
    assert_eq!(
        s.explanation.unwrap().steps,
        ["Walk the path with hops instead."]
    );
}
