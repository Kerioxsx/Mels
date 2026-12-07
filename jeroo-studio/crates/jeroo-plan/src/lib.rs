//! jeroo-plan: from goals and rules to a verified `.jsc` (docs/PLAN.md §7.7).
//!
//! Two kinds of program are tried and every one is run for real:
//! * **Direct**: shortest routes to every task and end pose, with repeats
//!   pulled out into methods. Works for any goal on one map (or maps where
//!   the route is the same), but not under "one hop()" style limits.
//! * **Loops**: a `while` loop with learned `if` conditions that follows a
//!   wall or sweeps rows, the way the course labs are solved. One program
//!   for every map.
//!
//! The best candidate (meets the goal, then highest credit tier, then
//! shortest) wins. Nothing is returned as a solution unless it met the
//! goal on every map in the simulator.

pub mod direct;
pub mod eval;
pub mod learn;
pub mod react;
pub mod search;
pub mod shape;
pub mod strategy;
pub mod world;

use eval::{evaluate, Eval, Map};
use jeroo_core::goal::{At, MapGoal};
use jeroo_core::island::{Cell, Dir, Island, Pos};
use jeroo_core::rules::Rule;
use serde::Serialize;
use std::collections::BTreeSet;
use world::{Act, World, ATOMS};

/// Turns after the loop that face the end direction, if any.
type Finisher = Box<dyn Fn(&World) -> Option<Vec<Act>>>;

pub struct Problem {
    pub maps: Vec<(String, Island)>,
    pub goals: Vec<MapGoal>,
    pub rules: Vec<Rule>,
}

#[derive(Debug, Clone, Serialize)]
pub struct Candidate {
    pub code: String,
    /// How it was made, in words.
    pub how: String,
    pub eval: Eval,
}

#[derive(Debug, Clone, Serialize)]
pub struct Solution {
    /// The best program that meets the goal on every map, if any.
    pub best: Option<Candidate>,
    /// The closest attempt when none met the goal.
    pub closest: Option<Candidate>,
    pub tried: usize,
    pub notes: Vec<String>,
}

fn pos(a: At) -> Pos {
    (a[0], a[1])
}

fn at_rule(rules: &[Rule], kind: &str) -> Vec<Pos> {
    rules
        .iter()
        .filter(|r| r.kind == kind)
        .filter_map(|r| {
            let v = r.value.as_array()?;
            Some((v.first()?.as_i64()? as i32, v.get(1)?.as_i64()? as i32))
        })
        .collect()
}

/// Goal met: on the end cell, with every flower and net as the goal says.
struct GoalDone {
    end: Pos,
    /// Also require this facing (program search: no turns after the loop).
    end_dir: Option<Dir>,
    flowers: BTreeSet<Pos>,
    nets: BTreeSet<Pos>,
    ignore: BTreeSet<Pos>,
    must_pick: Vec<Pos>,
    must_plant: Vec<Pos>,
}

impl strategy::Done for GoalDone {
    fn end(&self) -> Pos {
        self.end
    }
    fn done(&self, w: &World) -> bool {
        if w.pos != self.end || self.end_dir.is_some_and(|d| d != w.dir) {
            return false;
        }
        for r in 0..24 {
            for c in 0..24 {
                let p = (r, c);
                let cell = w.island.get(p);
                if self.must_pick.contains(&p) {
                    if cell == Cell::Flower {
                        return false;
                    }
                    continue;
                }
                if self.must_plant.contains(&p) {
                    if cell != Cell::Flower {
                        return false;
                    }
                    continue;
                }
                if self.ignore.contains(&p) {
                    continue;
                }
                if (cell == Cell::Flower) != self.flowers.contains(&p)
                    || (cell == Cell::Net) != self.nets.contains(&p)
                {
                    return false;
                }
            }
        }
        true
    }
}

fn turns_to(from: Dir, to: Option<Dir>) -> Vec<Act> {
    match to {
        None => vec![],
        Some(t) if t == from => vec![],
        Some(t) if t == from.right() => vec![Act::Right],
        Some(t) if t == from.left() => vec![Act::Left],
        Some(_) => vec![Act::Left, Act::Left],
    }
}

fn method_name(rules: &[Rule]) -> Option<String> {
    rules
        .iter()
        .find(|r| r.kind == "required_method_name")
        .and_then(|r| r.value.as_str().map(String::from))
}

/// What the rules ask of the code's shape.
fn style(rules: &[Rule], entry: &str) -> shape::Style {
    let max = |kind: &str| {
        rules
            .iter()
            .filter(|r| r.kind == kind)
            .filter_map(|r| r.value.get("max")?.as_u64())
            .min()
            .map(|m| m as usize)
    };
    let construct = |kind: &str, what: &str| {
        rules
            .iter()
            .any(|r| r.kind == kind && r.value.as_str() == Some(what))
    };
    let uses_max = |what: &str| {
        rules.iter().any(|r| {
            r.kind == "max_uses"
                && r.value.get("item").and_then(|v| v.as_str()) == Some(what)
                && r.value.get("max").and_then(|v| v.as_u64()) == Some(0)
        })
    };
    let budget = atom_budget(rules);
    shape::Style {
        entry: entry.to_string(),
        max_main: max("max_lines_main"),
        max_method: max("max_lines_method"),
        need_while: construct("require_construct", "while"),
        need_if: construct("require_construct", "if"),
        no_while: construct("ban_construct", "while") || uses_max("while"),
        no_if: construct("ban_construct", "if") || uses_max("if"),
        banned_atoms: (0..ATOMS.len())
            .filter(|&a| budget[a] == Some(0))
            .fold(0, |m, a| m | (1 << a)),
    }
}

/// How often each sensor atom may appear, from "only one X" rules.
fn atom_budget(rules: &[Rule]) -> [Option<u32>; ATOMS.len()] {
    let mut b = [None; ATOMS.len()];
    for r in rules.iter().filter(|r| r.kind == "max_uses") {
        let (Some(item), Some(max)) = (
            r.value.get("item").and_then(|v| v.as_str()),
            r.value.get("max").and_then(|v| v.as_u64()),
        ) else {
            continue;
        };
        let item = item.trim_start_matches("self.");
        for (i, a) in ATOMS.iter().enumerate() {
            let hit = if let Some(name) = item.strip_suffix("()") {
                a.starts_with(&format!("{name}("))
            } else {
                *a == item
            };
            if hit {
                let m = max as u32;
                b[i] = Some(b[i].map_or(m, |x: u32| x.min(m)));
            }
        }
    }
    b
}

pub fn solve(p: &Problem) -> Solution {
    let mut notes = Vec::new();
    let maps: Vec<Map> = p
        .maps
        .iter()
        .map(|(n, i)| Map {
            name: n,
            island: i,
            goal: p.goals.iter().find(|g| &g.map == n),
        })
        .collect();
    let with_goal: Vec<&Map> = maps.iter().filter(|m| m.goal.is_some()).collect();
    if with_goal.is_empty() {
        return Solution {
            best: None,
            closest: None,
            tried: 0,
            notes: vec!["No goal: read the island pictures or set the goal first.".into()],
        };
    }
    if with_goal.len() < maps.len() {
        notes.push(format!(
            "{} of {} maps have a goal; the others are only checked to finish.",
            with_goal.len(),
            maps.len()
        ));
    }
    let must_pick = at_rule(&p.rules, "pick_at");
    let must_plant = at_rule(&p.rules, "plant_at");
    let name = method_name(&p.rules).unwrap_or_else(|| "solve".into());
    let mut cands: Vec<Candidate> = Vec::new();
    let mut tried = 0;
    // Done: meets the goal and every rule, and works on every changed map.
    let top = |c: &Candidate| {
        c.eval.goal_ok && c.eval.all_rules && c.eval.variants.is_none_or(|(ok, n)| ok == n)
    };

    // 1. Direct routes, shaped to the rules (methods, line limits, loops).
    let style = style(&p.rules, &name);
    let mut codes: Vec<Vec<(String, &'static str)>> = Vec::new();
    for m in &with_goal {
        let g = m.goal.unwrap();
        let mp: Vec<Pos> = must_pick
            .iter()
            .copied()
            .filter(|&q| m.island.get(q) == Cell::Flower)
            .collect();
        match direct::plan_map(m.island, g, &mp, &must_plant) {
            Some((plan, order)) => codes.push(shape::programs(g, m.island, &plan, &order, &style)),
            None => {
                notes.push(format!("{}: no direct route reaches every task.", m.name));
                codes.clear();
                break;
            }
        }
    }
    let same_everywhere = codes.windows(2).all(|w| w[0] == w[1]);
    for (code, how) in codes
        .iter()
        .take(if same_everywhere { 1 } else { codes.len() })
        .flatten()
    {
        tried += 1;
        let eval = evaluate(code, &maps, &p.rules);
        cands.push(Candidate {
            code: code.clone(),
            how: how.to_string(),
            eval,
        });
    }

    // 2. Sensor loops (one Jeroo).
    let single = with_goal
        .iter()
        .all(|m| m.goal.unwrap().start.len() == 1 && m.goal.unwrap().end.len() == 1);
    if single && !cands.iter().any(top) {
        let budget = atom_budget(&p.rules);
        let dones = goal_dones(&with_goal, &must_pick, &must_plant);
        let end_dirs: Vec<Option<Dir>> = with_goal
            .iter()
            .map(|m| m.goal.unwrap().end[0].dir)
            .collect();
        let finishers: Vec<Finisher> = end_dirs
            .iter()
            .map(|&d| {
                Box::new(move |w: &World| Some(turns_to(w.dir, d)))
                    as Box<dyn Fn(&World) -> Option<Vec<Act>>>
            })
            .collect();
        let cases: Vec<react::Case> = with_goal
            .iter()
            .zip(&dones)
            .zip(&finishers)
            .map(|((m, d), f)| {
                let s = &m.goal.unwrap().start[0];
                react::Case {
                    start: World::new(
                        m.island.clone(),
                        (s.row, s.col),
                        s.dir,
                        s.flowers.unwrap_or(0),
                    ),
                    done: d,
                    finish: f.as_ref(),
                }
            })
            .collect();
        let s0 = with_goal[0].goal.unwrap().start[0].clone();
        'strategies: for s in strategy::Strategy::all() {
            for lp in react::loops(s, &cases, &budget, 12) {
                let code = loop_code(&lp, &name, &s0);
                tried += 1;
                let eval = evaluate(&code, &maps, &p.rules);
                let c = Candidate {
                    code,
                    how: format!("sensor loop ({})", lp.how),
                    eval,
                };
                let done = top(&c);
                cands.push(c);
                if done {
                    break 'strategies;
                }
            }
        }
    }

    // 3. Program search, when nothing reached the top tier yet.
    if single && !cands.iter().any(top) {
        let s0 = with_goal[0].goal.unwrap().start[0].clone();
        let needs_pick = with_goal.iter().any(|m| {
            let g = m.goal.unwrap();
            m.island.positions(Cell::Flower).iter().any(|&(r, c)| {
                let a = [r as i32, c as i32];
                (!g.flowers.contains(&a) && !g.ignore.contains(&a))
                    || must_pick.contains(&(a[0], a[1]))
            })
        });
        let dones: Vec<GoalDone> = goal_dones(&with_goal, &must_pick, &must_plant)
            .into_iter()
            .zip(&with_goal)
            .map(|(mut d, m)| {
                d.end_dir = m.goal.unwrap().end[0].dir;
                d
            })
            .collect();
        // The loop must end facing the goal direction (no turns after it).
        let cases: Vec<search::Case> = with_goal
            .iter()
            .zip(&dones)
            .map(|(m, d)| {
                let s = &m.goal.unwrap().start[0];
                search::Case {
                    start: World::new(
                        m.island.clone(),
                        (s.row, s.col),
                        s.dir,
                        s.flowers.unwrap_or(0),
                    ),
                    done: d,
                    after: vec![],
                }
            })
            .collect();
        for lp in search::search(&cases, needs_pick, 400_000) {
            let code = loop_code(&lp, &name, &s0);
            tried += 1;
            let eval = evaluate(&code, &maps, &p.rules);
            let c = Candidate {
                code,
                how: format!("sensor loop ({})", lp.how),
                eval,
            };
            let done = top(&c);
            cands.push(c);
            if done {
                break;
            }
        }
    }

    cands.sort_by_key(|c| std::cmp::Reverse(c.eval.key()));
    let best = cands.iter().find(|c| c.eval.goal_ok).cloned();
    let closest = if best.is_none() {
        cands.first().cloned()
    } else {
        None
    };
    match &best {
        None => notes.push("No program met the goal on every map. The closest attempt is shown; finish it in the editor.".into()),
        Some(b) if !b.eval.all_rules => notes.push("The best program does not meet every rule; see which tier it reaches.".into()),
        Some(_) => {}
    }
    Solution {
        best,
        closest,
        tried,
        notes,
    }
}

fn goal_dones(maps: &[&Map], must_pick: &[Pos], must_plant: &[Pos]) -> Vec<GoalDone> {
    maps.iter()
        .map(|m| {
            let g = m.goal.unwrap();
            GoalDone {
                end: (g.end[0].row, g.end[0].col),
                end_dir: None,
                flowers: g.flowers.iter().map(|a| pos(*a)).collect(),
                nets: g.nets.iter().map(|a| pos(*a)).collect(),
                ignore: g.ignore.iter().map(|a| pos(*a)).collect(),
                must_pick: must_pick
                    .iter()
                    .copied()
                    .filter(|&q| m.island.get(q) == Cell::Flower)
                    .collect(),
                must_plant: must_plant.to_vec(),
            }
        })
        .collect()
}

fn loop_code(lp: &react::LoopPlan, name: &str, s0: &jeroo_core::goal::StartPose) -> String {
    let mut lines = vec!["@PYTHON".to_string(), format!("def {name}(self):")];
    lines.extend(
        react::method_body(lp)
            .into_iter()
            .map(|l| format!("    {l}")),
    );
    lines.push("@@".into());
    lines.push(shape::ctor("jeroo", s0, s0.flowers.unwrap_or(0)));
    lines.push(format!("jeroo.{name}()"));
    lines.join("\n") + "\n"
}
