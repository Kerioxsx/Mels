//! Goals from the island pictures (docs/PLAN.md §7.5): a starting picture
//! and the ending picture beside it, both matched to one map, give where
//! the Jeroos start and end and which flowers and nets are left.

use crate::figures::Figure;
use crate::project::Assignment;
use jeroo_core::goal::{At, MapGoal, Pose, StartPose};
use jeroo_core::island::Dir;

fn dir(s: &str) -> Option<Dir> {
    Dir::from_name(s)
}

/// One goal per map that has a start/end pair of pictures.
pub fn from_figures(figs: &[Figure]) -> Vec<MapGoal> {
    let mut out: Vec<MapGoal> = Vec::new();
    for s in figs.iter().filter(|f| f.role == "start") {
        let Some(map) = &s.map else { continue };
        // The ending picture beside it: same page, next picture, same map.
        let Some(e) = figs.iter().find(|f| {
            f.role == "end" && f.page == s.page && f.index > s.index && f.map.as_ref() == Some(map)
        }) else {
            continue;
        };
        if out.iter().any(|g| &g.map == map) {
            continue;
        }
        let start: Vec<StartPose> = s
            .jeroos
            .iter()
            .filter_map(|j| {
                Some(StartPose {
                    row: j.row,
                    col: j.col,
                    dir: dir(&j.dir)?,
                    flowers: None,
                })
            })
            .collect();
        let end: Vec<Pose> = e
            .jeroos
            .iter()
            .map(|j| Pose {
                row: j.row,
                col: j.col,
                dir: dir(&j.dir),
            })
            .collect();
        let mut flowers = Vec::new();
        let mut nets = Vec::new();
        let mut ignore: Vec<At> = e.jeroos.iter().map(|j| [j.row, j.col]).collect();
        for (r, row) in e.rows.iter().enumerate() {
            for (c, ch) in row.chars().enumerate() {
                let at = [r as i32, c as i32];
                match ch {
                    'F' => flowers.push(at),
                    'N' => nets.push(at),
                    '?' => ignore.push(at),
                    _ => {}
                }
            }
        }
        let unsure: Vec<At> = e.uncertain.to_vec();
        let low = s
            .jeroos
            .iter()
            .chain(&e.jeroos)
            .map(|j| j.confidence)
            .fold(1.0, f64::min);
        let cells = 1.0 - unsure.len() as f64 / 576.0;
        out.push(MapGoal {
            map: map.clone(),
            start,
            end,
            flowers,
            nets,
            ignore,
            unsure,
            source: "pictures".into(),
            confidence: (cells * (0.5 + 0.5 * low) * 100.0).round() / 100.0,
        });
    }
    out
}

/// Rebuild picture goals; goals the user set are kept.
pub fn refresh(a: &mut Assignment) {
    let user: Vec<MapGoal> = a
        .goals
        .iter()
        .filter(|g| g.source == "user")
        .cloned()
        .collect();
    let mut goals = user.clone();
    for g in from_figures(&a.figures) {
        if !user.iter().any(|u| u.map == g.map) {
            goals.push(g);
        }
    }
    goals.sort_by(|x, y| x.map.cmp(&y.map));
    a.goals = goals;
}
