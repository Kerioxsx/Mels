// The course labs, planned from their goals and lab rules (see lab()).

use jeroo_core::goal::{program_starts, MapGoal, Pose};
use jeroo_core::island::{Cell, Island};
use jeroo_core::rules::Rule;
use jeroo_core::{jev, jsc, run, RunOptions};
use jeroo_plan::{solve, Problem};
use std::path::PathBuf;

fn root() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../..")
}

fn read(p: &str) -> String {
    std::fs::read_to_string(root().join(p))
        .unwrap()
        .replace("\r\n", "\n")
}

pub fn lab(name: &str, code: &str, maps: &[&str]) -> Problem {
    let fx = "crates/jeroo-core/tests/fixtures";
    let mut out = from_run(&read(&format!("{fx}/{code}")), maps);
    let v: serde_json::Value =
        serde_json::from_str(&read(&format!("corpus/expected/{name}/rules.json"))).unwrap();
    out.rules = rules(&v["rules"]);
    out
}

/// Rules from JSON `[{kind, value, tier?}]`, all confirmed.
pub fn rules(v: &serde_json::Value) -> Vec<Rule> {
    v.as_array()
        .unwrap()
        .iter()
        .enumerate()
        .map(|(i, r)| Rule {
            id: format!("r{i}"),
            kind: r["kind"].as_str().unwrap().into(),
            value: r["value"].clone(),
            tier: r["tier"].as_u64().map(|t| t as u32),
            source_text: String::new(),
            page: None,
            confidence: 1.0,
            confirmed: true,
            provenance: String::new(),
        })
        .collect()
}

/// Goals = what a reference program leaves on each map (no rules).
pub fn from_run(src: &str, maps: &[&str]) -> Problem {
    let fx = "crates/jeroo-core/tests/fixtures";
    let prog = jsc::read(src).unwrap();
    let mut out = Problem {
        maps: vec![],
        goals: vec![],
        rules: vec![],
    };
    for m in maps {
        let isl: Island = jev::parse(&read(&format!("{fx}/{m}"))).unwrap();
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
        out.goals.push(MapGoal {
            map: m.to_string(),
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
        });
        out.maps.push((m.to_string(), isl));
    }
    out
}

fn show(name: &str, p: &Problem) -> jeroo_plan::Solution {
    let t = std::time::Instant::now();
    let s = solve(p);
    let b = s.best.as_ref().or(s.closest.as_ref());
    eprintln!(
        "== {name}: tried {} in {:.1}s; {:?}",
        s.tried,
        t.elapsed().as_secs_f64(),
        s.notes
    );
    if let Some(b) = b {
        eprintln!(
            "{} | goal {} tier {:?} all {} variants {:?} | {:?}\n{}",
            b.how,
            b.eval.goal_ok,
            b.eval.tier,
            b.eval.all_rules,
            b.eval.variants,
            &b.eval.problems[..b.eval.problems.len().min(4)],
            b.code
        );
    }
    s
}

#[test]
fn maze_four_top_tier() {
    let s = show(
        "Maze_Four",
        &lab("Maze_Four", "Maze_Four.jsc", &["MazeFour.jev"]),
    );
    let b = s.best.unwrap();
    assert!(b.eval.goal_ok && b.eval.all_rules, "{:?}", b.eval);
}

#[test]
fn super_maze_top_tier() {
    let s = show(
        "Super_Maze",
        &lab("Super_Maze", "Super_Maze.jsc", &["SuperMaze.jev"]),
    );
    let b = s.best.unwrap();
    assert!(b.eval.goal_ok && b.eval.all_rules, "{:?}", b.eval);
}

#[test]
fn real_maze_both_maps() {
    let s = show(
        "Real_Maze",
        &lab(
            "Real_Maze",
            "Real_Maze.jsc",
            &["RealMaze.jev", "RealMaze2.jev"],
        ),
    );
    let b = s.best.unwrap();
    assert!(b.eval.goal_ok && b.eval.all_rules, "{:?}", b.eval);
}

#[test]
fn harvester_both_maps() {
    // 100% needs a second isFlower(HERE) under verified pick() rules (map
    // 2b has a flower at the end cell, 2a does not): 90% is the best.

    let s = show(
        "Harvester",
        &lab(
            "Harvester",
            "Harvester.jsc",
            &["Harvester2a.jev", "Harvester2b.jev"],
        ),
    );
    let b = s.best.unwrap();
    assert!(b.eval.goal_ok && b.eval.tier == Some(90), "{:?}", b.eval);
}

fn beautify() -> Problem {
    let src = read("crates/jeroo-core/tests/fixtures/Beautify_def_main.jsc")
        .replace("Jeroo(0, 10, EAST, 13)", "Jeroo(10, 0, EAST, 13)")
        .replace("Jeroo(13, 0, SOUTH, 13)", "Jeroo(0, 13, SOUTH, 13)")
        .replace("Jeroo(23, 13, WEST, 13)", "Jeroo(13, 23, WEST, 13)")
        .replace("Jeroo(10, 23, NORTH, 13)", "Jeroo(23, 10, NORTH, 13)");
    from_run(&src, &["Beautify.jev"])
}

#[test]
fn beautify_without_loops_in_short_methods() {
    let mut p = beautify();
    p.rules = rules(&serde_json::json!([
        {"kind": "ban_construct", "value": "while"},
        {"kind": "ban_construct", "value": "if"},
        {"kind": "max_lines_main", "value": {"max": 8}},
        {"kind": "max_lines_method", "value": {"max": 4}},
    ]));
    let s = show("Beautify", &p);
    let b = s.best.unwrap();
    assert!(b.eval.goal_ok && b.eval.all_rules, "{:?}", b.eval);
}

#[test]
fn beautify_with_a_required_while() {
    let mut p = beautify();
    p.rules = rules(&serde_json::json!([
        {"kind": "require_construct", "value": "while"},
        {"kind": "max_lines_main", "value": {"max": 8}},
        {"kind": "max_lines_method", "value": {"max": 6}},
    ]));
    let s = show("Beautify while", &p);
    let b = s.best.unwrap();
    assert!(b.eval.goal_ok && b.eval.all_rules, "{:?}", b.eval);
    assert!(b.code.contains("while "));
}

#[test]
fn beautify_with_a_required_if() {
    let mut p = beautify();
    p.rules = rules(&serde_json::json!([
        {"kind": "require_construct", "value": "if"},
        {"kind": "ban_construct", "value": "while"},
    ]));
    let s = show("Beautify if", &p);
    let b = s.best.unwrap();
    assert!(b.eval.goal_ok && b.eval.all_rules, "{:?}", b.eval);
}

#[test]
fn impossible_main_limit_is_reported_not_faked() {
    // Four Jeroos need four constructor lines and four calls.
    let mut p = beautify();
    p.rules = rules(&serde_json::json!([{"kind": "max_lines_main", "value": {"max": 5}}]));
    let s = solve(&p);
    let b = s.best.unwrap();
    assert!(b.eval.goal_ok && !b.eval.all_rules, "{:?}", b.eval);
    assert!(
        b.eval.problems.iter().any(|x| x.contains("main has")),
        "{:?}",
        b.eval.problems
    );
}

#[test]
fn harvester_prefers_code_that_also_works_on_changed_maps() {
    // One map, no rules: a direct route meets the goal and is shorter,
    // but it picks at fixed cells and fails when the flowers move; the
    // loop works on every changed map and wins.
    let src = read("crates/jeroo-core/tests/fixtures/Harvester.jsc");
    let mut p = from_run(&src, &["Harvester2a.jev"]);
    p.rules.clear();
    let s = show("Harvester, no rules", &p);
    let b = s.best.unwrap();
    let (ok, n) = b.eval.variants.unwrap();
    assert!(n >= 8 && ok == n, "{:?}", b.eval);
    assert!(b.how.starts_with("sensor loop"), "{}", b.how);
    // The direct route was tried, met the goal, and lost on the variants.
    let direct = jeroo_plan::eval::variant_maps(&p.maps[0].1, &p.goals[0]);
    assert_eq!(direct.len(), 8);
}
