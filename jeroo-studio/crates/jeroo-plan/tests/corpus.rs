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
    let prog = jsc::read(&read(&format!("{fx}/{code}"))).unwrap();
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
    let v: serde_json::Value =
        serde_json::from_str(&read(&format!("corpus/expected/{name}/rules.json"))).unwrap();
    out.rules = v["rules"]
        .as_array()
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
        })
        .collect();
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
            "{} | goal {} tier {:?} all {} | {:?}\n{}",
            b.how,
            b.eval.goal_ok,
            b.eval.tier,
            b.eval.all_rules,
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
