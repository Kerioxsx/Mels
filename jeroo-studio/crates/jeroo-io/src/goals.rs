//! Goals from the island pictures (docs/PLAN.md §7.5): a starting picture
//! and the ending picture beside it, both matched to one map, give where
//! the Jeroos start and end and which flowers and nets are left.
//!
//! A sheet often shows one *example* island and asks for one program that
//! works on several maps ("KONG1.jev - KONG8.jev"). Maps with no picture of
//! their own then get the example's goal carried over (`source: "example"`):
//! the same Jeroo cells, and the same flowers and nets taken or added.

use crate::figures::Figure;
use crate::project::Assignment;
use jeroo_core::goal::{At, MapGoal, Pose, StartPose};
use jeroo_core::island::Dir;

fn dir(s: &str) -> Option<Dir> {
    Dir::from_name(s)
}

/// Alignment scores at or below this are the picture's own map; the
/// course pictures score under 0.2 on their map and 0.4 or more on others.
pub const MATCH_SCORE: f64 = 0.3;

/// The picture is of its matched map (not just the closest of the maps given).
pub fn matched(f: &Figure) -> bool {
    f.map.is_some() && f.align["score"].as_f64().is_none_or(|s| s <= MATCH_SCORE)
}

/// The ending picture paired with a start: same page, after it.
fn end_of<'a>(figs: &'a [Figure], s: &Figure) -> Option<&'a Figure> {
    figs.iter()
        .filter(|f| f.role == "end" && f.page == s.page && f.index > s.index)
        .min_by_key(|f| f.index)
}

/// One goal per map that has a start/end pair of pictures.
pub fn from_figures(figs: &[Figure]) -> Vec<MapGoal> {
    let mut out: Vec<MapGoal> = Vec::new();
    for s in figs.iter().filter(|f| f.role == "start") {
        let Some(map) = &s.map else { continue };
        if !matched(s) {
            continue;
        }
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

fn cells(rows: &[String], ch: char) -> Vec<At> {
    let mut v = Vec::new();
    for (r, row) in rows.iter().enumerate() {
        for (c, x) in row.chars().enumerate() {
            if x == ch {
                v.push([r as i32, c as i32]);
            }
        }
    }
    v
}

/// Goals for maps with no picture of their own, carried over from the
/// sheet's example start/end pair. A map is skipped when a Jeroo would
/// stand in water, or a flower or net taken in the example is not there.
pub fn from_example(figs: &[Figure], maps: &[(String, String)]) -> Vec<MapGoal> {
    let Some((s, e)) = figs
        .iter()
        .filter(|f| f.role == "start" && !f.jeroos.is_empty())
        .find_map(|s| {
            end_of(figs, s)
                .filter(|e| !e.jeroos.is_empty())
                .map(|e| (s, e))
        })
    else {
        return vec![];
    };
    let (s_f, e_f) = (cells(&s.rows, 'F'), cells(&e.rows, 'F'));
    let (s_n, e_n) = (cells(&s.rows, 'N'), cells(&e.rows, 'N'));
    let under: Vec<At> = s
        .jeroos
        .iter()
        .chain(&e.jeroos)
        .map(|j| [j.row, j.col])
        .collect();
    let gone = |a: &[At], b: &[At]| -> Vec<At> {
        a.iter()
            .filter(|x| !b.contains(x) && !under.contains(x))
            .copied()
            .collect()
    };
    let (f_taken, f_added) = (gone(&s_f, &e_f), gone(&e_f, &s_f));
    let (n_taken, n_added) = (gone(&s_n, &e_n), gone(&e_n, &s_n));
    let low = s
        .jeroos
        .iter()
        .chain(&e.jeroos)
        .map(|j| j.confidence)
        .fold(1.0, f64::min);
    let mut out = Vec::new();
    for (name, text) in maps {
        let Ok(island) = jeroo_core::jev::parse(text) else {
            continue;
        };
        let at = |p: &At| island.get((p[0], p[1]));
        use jeroo_core::island::Cell;
        let land = |p: &At| at(p) != Cell::Water;
        if !under.iter().all(land)
            || !f_taken.iter().all(|p| at(p) == Cell::Flower)
            || !n_taken.iter().all(|p| at(p) == Cell::Net)
            || !f_added.iter().chain(&n_added).all(land)
        {
            continue;
        }
        let mut flowers = Vec::new();
        let mut nets = Vec::new();
        for r in 0..24 {
            for c in 0..24 {
                let p = [r, c];
                match at(&p) {
                    Cell::Flower if !f_taken.contains(&p) => flowers.push(p),
                    Cell::Net if !n_taken.contains(&p) => nets.push(p),
                    _ => {}
                }
            }
        }
        flowers.extend(&f_added);
        nets.extend(&n_added);
        out.push(MapGoal {
            map: name.clone(),
            start: s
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
                .collect(),
            end: e
                .jeroos
                .iter()
                .map(|j| Pose {
                    row: j.row,
                    col: j.col,
                    dir: dir(&j.dir),
                })
                .collect(),
            flowers,
            nets,
            ignore: e.jeroos.iter().map(|j| [j.row, j.col]).collect(),
            unsure: vec![],
            source: "example".into(),
            // Carried over, so always worth a look in Review.
            confidence: ((0.5 * low) * 100.0).round() / 100.0,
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
    let rest: Vec<(String, String)> = a
        .maps
        .iter()
        .filter(|m| !goals.iter().any(|g| g.map == m.name))
        .map(|m| (m.name.clone(), m.text()))
        .collect();
    goals.extend(from_example(&a.figures, &rest));
    goals.sort_by(|x, y| x.map.cmp(&y.map));
    a.goals = goals;
}
