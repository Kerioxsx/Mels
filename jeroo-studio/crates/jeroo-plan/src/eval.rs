//! Run a candidate program on every map and grade it: does it meet each
//! goal, and which credit tier's rules does it pass? The export gate
//! (jeroo-io) checks the chosen program again, with both simulators.

use jeroo_core::goal::{self, MapGoal};
use jeroo_core::island::{Cell, Island};
use jeroo_core::rules::{applies, check_static, Rule, RuleOutcome};
use jeroo_core::{jsc, run, RunOptions, RunResult};
use serde::Serialize;

#[derive(Debug, Clone, Serialize)]
pub struct Eval {
    /// Finishes and meets the goal on every map.
    pub goal_ok: bool,
    /// Highest credit tier whose rules all pass (None: none, or no tiers).
    pub tier: Option<u32>,
    /// Passes every rule (the top tier).
    pub all_rules: bool,
    pub problems: Vec<String>,
    /// Statement lines in the program.
    pub lines: usize,
    /// Changed maps it also meets the goal on, of how many (only for
    /// goals that say what to do with every flower; see [`variant_maps`]).
    pub variants: Option<(usize, usize)>,
}

impl Eval {
    /// Bigger is better.
    pub fn key(&self) -> (bool, bool, u32, u32, i64) {
        let robust = self
            .variants
            .map_or(0, |(ok, n)| (ok * 100 / n.max(1)) as u32);
        (
            self.goal_ok,
            self.all_rules,
            self.tier.unwrap_or(0),
            robust,
            -(self.lines as i64),
        )
    }
}

pub struct Map<'a> {
    pub name: &'a str,
    pub island: &'a Island,
    pub goal: Option<&'a MapGoal>,
}

pub const PLAN_MAX_LINES: u64 = 500_000;

pub fn evaluate(code: &str, maps: &[Map], rules: &[Rule]) -> Eval {
    let bad = |why: String| Eval {
        goal_ok: false,
        tier: None,
        all_rules: false,
        problems: vec![why],
        lines: 0,
        variants: None,
    };
    let prog = match jsc::read(code) {
        Ok(p) => p,
        Err(e) => return bad(format!("does not compile: {e}")),
    };
    let lines = jeroo_core::api::stmt_lines(&prog.main)
        + prog
            .methods
            .iter()
            .map(|m| 1 + jeroo_core::api::stmt_lines(&m.body))
            .sum::<usize>();
    let opts = RunOptions {
        max_lines: PLAN_MAX_LINES,
        trace: false,
    };
    let mut problems = Vec::new();
    let mut runs: Vec<(&Map, RunResult)> = Vec::new();
    for m in maps {
        let r = run(&prog, m.island, opts);
        if !r.ok() {
            problems.push(format!("{}: does not finish ({:?})", m.name, r.outcome));
        } else if !r.warnings.is_empty() {
            problems.push(format!("{}: {} warning(s)", m.name, r.warnings.len()));
        }
        if let Some(g) = m.goal {
            for miss in goal::check(g, &r) {
                if !miss.unsure {
                    problems.push(format!("{}: {}", m.name, miss.text));
                }
            }
            for s in goal::check_starts(g, &prog) {
                problems.push(format!("{}: {s}", m.name));
            }
        }
        runs.push((m, r));
    }
    let goal_ok = problems.is_empty();

    // Each rule, as if confirmed.
    let mut fails: Vec<&Rule> = Vec::new();
    for r in rules {
        let pass = match check_static(r, &prog) {
            RuleOutcome::Pass(_) | RuleOutcome::Manual(_) => true,
            RuleOutcome::Fail(why) => {
                problems.push(format!("rule {}: {why}", r.id));
                false
            }
            RuleOutcome::NeedsRun => match r.kind.as_str() {
                "same_code_all_maps" | "start_end_positions" | "stop_at_end" => goal_ok,
                "pick_at" | "plant_at" => {
                    let at = r.value.as_array().and_then(|v| {
                        Some((v.first()?.as_i64()? as i32, v.get(1)?.as_i64()? as i32))
                    });
                    match at {
                        None => true,
                        Some(at) => runs.iter().all(|(m, res)| {
                            if r.kind == "pick_at" {
                                m.island.get(at) != Cell::Flower
                                    || res.island.get(at) != Cell::Flower
                            } else {
                                res.island.get(at) == Cell::Flower
                            }
                        }),
                    }
                }
                _ => true,
            },
        };
        if !pass {
            fails.push(r);
        }
    }
    let mut tiers: Vec<u32> = rules.iter().filter_map(|r| r.tier).collect();
    tiers.sort_unstable();
    tiers.dedup();
    let passes = |t: Option<u32>| !fails.iter().any(|r| applies(r, t));
    let tier = tiers.iter().rev().copied().find(|&t| passes(Some(t)));
    let variants = if goal_ok {
        variant_score(&prog, maps, opts)
    } else {
        None
    };
    Eval {
        goal_ok,
        tier,
        all_rules: fails.is_empty(),
        problems,
        lines,
        variants,
    }
}

/// How many variant maps the program meets the goal on.
fn variant_score(
    prog: &jeroo_core::ast::Program,
    maps: &[Map],
    opts: RunOptions,
) -> Option<(usize, usize)> {
    let mut ok = 0;
    let mut n = 0;
    for m in maps {
        let Some(g) = m.goal else { continue };
        for (isl, vg) in variant_maps(m.island, g) {
            n += 1;
            let r = run(prog, &isl, opts);
            if r.ok() && r.warnings.is_empty() && goal::check(&vg, &r).iter().all(|x| x.unsure) {
                ok += 1;
            }
        }
    }
    (n > 0).then_some((ok, n))
}

/// Changed copies of a map with the goal they imply, for goals where that
/// is clear: when the goal picks flowers (some flowers of the map are gone
/// at the end), each copy keeps a random half of those flowers and the goal
/// stays the same (they are picked too). Other goals (routes through a
/// maze) get no variants: a changed maze has no known goal.
pub fn variant_maps(island: &Island, g: &MapGoal) -> Vec<(Island, MapGoal)> {
    let start = island.positions(Cell::Flower);
    let kept: std::collections::BTreeSet<[i32; 2]> = g.flowers.iter().copied().collect();
    let picked: Vec<(i32, i32)> = start
        .iter()
        .map(|&(r, c)| (r as i32, c as i32))
        .filter(|&(r, c)| !kept.contains(&[r, c]))
        .collect();
    if picked.len() < 2 {
        return vec![];
    }
    let mut seed: u64 = 0x9e37_79b9_7f4a_7c15;
    let mut next = move || {
        seed = seed
            .wrapping_mul(6364136223846793005)
            .wrapping_add(1442695040888963407);
        (seed >> 33) as u32
    };
    let mut out = Vec::new();
    for _ in 0..8 {
        let mut isl = island.clone();
        for &q in &picked {
            if next() % 2 == 0 {
                isl.set(q, Cell::Clear);
            }
        }
        out.push((isl, g.clone()));
    }
    out
}
