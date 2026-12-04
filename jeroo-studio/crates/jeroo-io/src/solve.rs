//! Solve an assignment (M7): plan a program from its goals and rules with
//! jeroo-plan, then put the result through the export gate, so a solution
//! is only offered once both simulators agree it meets the goal.

use crate::project::{Assignment, FileEntry};
use crate::verify::{verify_assignment, CrossCheck, Status, VerifyReport};
use crate::zipio::export_code;
use jeroo_core::jev;
use jeroo_plan::{solve, Problem, Solution};
use serde::Serialize;

#[derive(Debug, Clone, Serialize)]
pub struct Solved {
    pub solution: Solution,
    /// The planned program in its exported form, when one met the goal.
    pub code: Option<String>,
    /// The export gate's report on the assignment with that code.
    pub report: Option<VerifyReport>,
    /// The gate passed for the planned code, apart from rules the user
    /// still has to confirm (`to_confirm`).
    pub verified: bool,
    pub to_confirm: usize,
    /// Tier the report was checked at (lowered to what the plan reached).
    pub tier: Option<u32>,
}

pub fn problem(a: &Assignment) -> Problem {
    Problem {
        maps: a
            .maps
            .iter()
            .filter_map(|m| Some((m.name.clone(), jev::parse(&m.text()).ok()?)))
            .collect(),
        goals: a.goals.clone(),
        rules: a.rules.clone(),
    }
}

pub fn solve_assignment(a: &Assignment, cc: &dyn CrossCheck) -> Solved {
    let mut solution = solve(&problem(a));
    let unconfirmed = a.rules.iter().filter(|r| !r.confirmed).count();
    if unconfirmed > 0 {
        solution.notes.push(format!(
            "{unconfirmed} rule(s) not confirmed yet were planned for as if confirmed."
        ));
    }
    let Some(best) = solution.best.clone() else {
        return Solved {
            solution,
            code: None,
            report: None,
            verified: false,
            to_confirm: 0,
            tier: None,
        };
    };
    let code = export_code(&best.code);
    let mut with = a.clone();
    // Check against the tier the plan reached when it is below the target,
    // and say so: the gate then shows what that tier needs.
    let target = a
        .target_tier
        .or_else(|| jeroo_core::rules::top_tier(&a.rules));
    if let (Some(t), Some(reached)) = (target, best.eval.tier) {
        if reached < t {
            with.target_tier = Some(reached);
            let why: Vec<String> = best
                .eval
                .problems
                .iter()
                .filter(|p| p.starts_with("rule"))
                .cloned()
                .collect();
            solution.notes.push(format!(
                "Reaches {reached}% credit; no program found for {t}%: {}",
                why.join("; ")
            ));
        }
    }
    let name = a
        .code
        .as_ref()
        .map(|c| c.name.clone())
        .unwrap_or_else(|| format!("{}.jsc", a.name));
    with.code = Some(FileEntry::new(name, code.clone().into_bytes()));
    let report = verify_assignment(&with, cc);
    let unconfirmed_ids: Vec<String> = a
        .rules
        .iter()
        .filter(|r| !r.confirmed)
        .map(|r| format!("rule:{}", r.id))
        .collect();
    let fails: Vec<&str> = report
        .checks
        .iter()
        .filter(|c| c.status == Status::Fail)
        .map(|c| c.id.as_str())
        .collect();
    let to_confirm = fails
        .iter()
        .filter(|id| unconfirmed_ids.iter().any(|u| u == *id))
        .count();
    let verified = fails.len() == to_confirm;
    Solved {
        solution,
        code: Some(code),
        report: Some(report),
        verified,
        to_confirm,
        tier: with.target_tier.or(target),
    }
}
