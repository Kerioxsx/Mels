//! What a lab asks for on one map (docs/PLAN.md §7.5), and the check of a
//! run against it. Goals are built from the island pictures (jeroo-io) or
//! painted by the user; this module only compares.
//!
//! Jeroos are compared as sets of poses: a picture shows where Jeroos are,
//! not which variable is which.

use crate::ast::{Program, Stmt};
use crate::interp::RunResult;
use crate::island::{Cell, Dir, Island, SIZE};
use serde::{Deserialize, Serialize};
use std::collections::BTreeSet;

pub type At = [i32; 2];

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Pose {
    pub row: i32,
    pub col: i32,
    /// None when the direction is not known.
    #[serde(default)]
    pub dir: Option<Dir>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct StartPose {
    pub row: i32,
    pub col: i32,
    pub dir: Dir,
    /// Flowers in the pouch at the start, when the lab says.
    #[serde(default)]
    pub flowers: Option<i64>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct MapGoal {
    /// The `.jev` this goal is for.
    pub map: String,
    pub start: Vec<StartPose>,
    pub end: Vec<Pose>,
    /// Every flower on the island at the end.
    pub flowers: Vec<At>,
    /// Every net on the island at the end.
    pub nets: Vec<At>,
    /// Cells not compared (the ground under a Jeroo in a picture).
    #[serde(default)]
    pub ignore: Vec<At>,
    /// Cells read with low confidence: a mismatch there is a warning.
    #[serde(default)]
    pub unsure: Vec<At>,
    /// "pictures" or "user".
    #[serde(default)]
    pub source: String,
    #[serde(default)]
    pub confidence: f64,
}

/// A difference between a run and the goal.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Miss {
    pub text: String,
    /// True when it only touches cells read with low confidence.
    pub unsure: bool,
}

fn at_text(a: At) -> String {
    format!("({}, {})", a[0], a[1])
}

fn cells(island: &Island, c: Cell) -> BTreeSet<At> {
    island
        .positions(c)
        .into_iter()
        .map(|(r, c)| [r as i32, c as i32])
        .collect()
}

/// Compare the end of a run with the goal. Empty means the goal is met.
pub fn check(goal: &MapGoal, run: &RunResult) -> Vec<Miss> {
    let mut out = Vec::new();
    let skip: BTreeSet<At> = goal.ignore.iter().copied().collect();
    let unsure: BTreeSet<At> = goal.unsure.iter().copied().collect();
    let mut cell_misses = |what: &str, want: &[At], cell: Cell| {
        let want: BTreeSet<At> = want.iter().copied().filter(|a| !skip.contains(a)).collect();
        let have: BTreeSet<At> = cells(&run.island, cell)
            .into_iter()
            .filter(|a| !skip.contains(a))
            .collect();
        let missing: Vec<At> = want.difference(&have).copied().collect();
        let extra: Vec<At> = have.difference(&want).copied().collect();
        for (list, verb) in [(missing, "missing"), (extra, "left over")] {
            if list.is_empty() {
                continue;
            }
            let shown: Vec<String> = list.iter().take(6).map(|a| at_text(*a)).collect();
            let more = if list.len() > 6 {
                format!(" and {} more", list.len() - 6)
            } else {
                String::new()
            };
            out.push(Miss {
                text: format!("{what} {verb} at {}{more}", shown.join(", ")),
                unsure: list.iter().all(|a| unsure.contains(a)),
            });
        }
    };
    cell_misses("flower", &goal.flowers, Cell::Flower);
    cell_misses("net", &goal.nets, Cell::Net);

    // End poses, as a set.
    let mut left: Vec<&Pose> = goal.end.iter().collect();
    let mut stray = Vec::new();
    for j in &run.jeroos {
        let hit = left
            .iter()
            .position(|p| p.row == j.row && p.col == j.col && p.dir.is_none_or(|d| d == j.dir));
        match hit {
            Some(i) => {
                left.remove(i);
            }
            None => stray.push(j),
        }
    }
    for p in left {
        let near = stray
            .iter()
            .find(|j| j.row == p.row && j.col == p.col)
            .map(|j| format!(" (facing {} instead)", j.dir.name()));
        let same_cell = near.is_some();
        let dir = p
            .dir
            .map_or(String::new(), |d| format!(" facing {}", d.name()));
        out.push(Miss {
            text: match near {
                Some(n) => format!("a Jeroo should end at ({}, {}){dir}{n}", p.row, p.col),
                None => format!("no Jeroo ends at ({}, {}){dir}", p.row, p.col),
            },
            // Only the facing differs, and the arrow was read with low
            // confidence: a warning. A Jeroo missing from the cell is sure.
            unsure: same_cell && unsure.contains(&[p.row, p.col]),
        });
    }
    if run.jeroos.len() > goal.end.len() {
        out.push(Miss {
            text: format!(
                "{} Jeroo(s) on the island, the goal shows {}",
                run.jeroos.len(),
                goal.end.len()
            ),
            unsure: false,
        });
    }
    out
}

/// The Jeroos the program creates in main, as start poses.
pub fn program_starts(p: &Program) -> Vec<StartPose> {
    p.main
        .iter()
        .filter_map(|s| match s {
            Stmt::Create { ctor, .. } => Some(StartPose {
                row: ctor.row as i32,
                col: ctor.col as i32,
                dir: ctor.dir,
                flowers: Some(ctor.flowers),
            }),
            _ => None,
        })
        .collect()
}

/// Do the program's Jeroos start where the goal says?
pub fn check_starts(goal: &MapGoal, p: &Program) -> Vec<String> {
    let have = program_starts(p);
    let mut left: Vec<&StartPose> = goal.start.iter().collect();
    let mut out = Vec::new();
    for h in &have {
        match left.iter().position(|g| {
            g.row == h.row
                && g.col == h.col
                && g.dir == h.dir
                && g.flowers.is_none_or(|f| Some(f) == h.flowers)
        }) {
            Some(i) => {
                left.remove(i);
            }
            None => out.push(format!(
                "a Jeroo starts at ({}, {}) facing {}, which the starting picture does not show",
                h.row,
                h.col,
                h.dir.name()
            )),
        }
    }
    for g in left {
        out.push(format!(
            "no Jeroo starts at ({}, {}) facing {}",
            g.row,
            g.col,
            g.dir.name()
        ));
    }
    out
}

/// The final island and Jeroos as the goal sees them (for drawing ghosts).
pub fn goal_rows(goal: &MapGoal, start: &Island) -> Vec<String> {
    let mut isl = start.clone();
    for r in 0..SIZE {
        for c in 0..SIZE {
            let p = (r as i32, c as i32);
            if matches!(isl.get(p), Cell::Flower | Cell::Net) {
                isl.set(p, Cell::Clear);
            }
        }
    }
    for a in &goal.flowers {
        isl.set((a[0], a[1]), Cell::Flower);
    }
    for a in &goal.nets {
        isl.set((a[0], a[1]), Cell::Net);
    }
    isl.rows()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::interp::{run, RunOptions};
    use crate::jsc;

    fn goal_of(code: &str, map: &Island) -> (MapGoal, RunResult) {
        let p = jsc::read(code).unwrap();
        let r = run(
            &p,
            map,
            RunOptions {
                trace: false,
                ..Default::default()
            },
        );
        let g = MapGoal {
            map: "m.jev".into(),
            start: program_starts(&p),
            end: r
                .jeroos
                .iter()
                .map(|j| Pose {
                    row: j.row,
                    col: j.col,
                    dir: Some(j.dir),
                })
                .collect(),
            flowers: cells(&r.island, Cell::Flower).into_iter().collect(),
            nets: cells(&r.island, Cell::Net).into_iter().collect(),
            ignore: vec![],
            unsure: vec![],
            source: "test".into(),
            confidence: 1.0,
        };
        (g, r)
    }

    #[test]
    fn a_run_meets_its_own_goal_and_differences_are_named() {
        let mut map = Island::new();
        map.set((0, 2), Cell::Flower);
        let code = "@PYTHON\n@@\nj = Jeroo(0, 0, EAST)\nj.hop(2)\nj.pick()\n";
        let (g, r) = goal_of(code, &map);
        assert!(check(&g, &r).is_empty());
        assert!(check_starts(&g, &jsc::read(code).unwrap()).is_empty());

        let short = jsc::read("@PYTHON\n@@\nj = Jeroo(0, 0, EAST)\nj.hop()\n").unwrap();
        let r2 = run(
            &short,
            &map,
            RunOptions {
                trace: false,
                ..Default::default()
            },
        );
        let m: Vec<String> = check(&g, &r2).into_iter().map(|m| m.text).collect();
        assert_eq!(
            m,
            [
                "flower left over at (0, 2)",
                "no Jeroo ends at (0, 2) facing EAST"
            ]
        );

        let turned =
            jsc::read("@PYTHON\n@@\nj = Jeroo(0, 0, EAST)\nj.hop(2)\nj.pick()\nj.turn(LEFT)\n")
                .unwrap();
        let r3 = run(
            &turned,
            &map,
            RunOptions {
                trace: false,
                ..Default::default()
            },
        );
        let m: Vec<String> = check(&g, &r3).into_iter().map(|m| m.text).collect();
        assert_eq!(
            m,
            ["a Jeroo should end at (0, 2) facing EAST (facing NORTH instead)"]
        );

        let wrong_start = jsc::read("@PYTHON\n@@\nj = Jeroo(1, 0, EAST)\n").unwrap();
        assert_eq!(check_starts(&g, &wrong_start).len(), 2);
    }

    #[test]
    fn ignored_and_unsure_cells() {
        let mut map = Island::new();
        map.set((0, 1), Cell::Flower);
        let code = "@PYTHON\n@@\nj = Jeroo(0, 0, EAST)\nj.hop()\n";
        let (mut g, r) = goal_of(code, &map);
        g.flowers.clear();
        g.unsure = vec![[0, 1]];
        let m = check(&g, &r);
        assert_eq!(m.len(), 1);
        assert!(m[0].unsure);
        // An end pose on a low-confidence cell is only a warning too.
        let mut g2 = g.clone();
        g2.end = vec![Pose {
            row: 0,
            col: 1,
            dir: Some(Dir::North),
        }];
        g2.unsure = vec![[0, 1]];
        let m2 = check(&g2, &r);
        let at: Vec<_> = m2.iter().filter(|x| x.text.contains("(0, 1)")).collect();
        assert!(!at.is_empty() && at.iter().all(|x| x.unsure), "{m2:?}");
        g.ignore = vec![[0, 1]];
        assert!(check(&g, &r).is_empty());
    }
}
