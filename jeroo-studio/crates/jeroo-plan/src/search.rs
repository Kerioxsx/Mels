//! Program search: when no strategy fits, try loop bodies directly. Each
//! `if` of a template gets a small condition (smallest first), the body is
//! run on the map with no stop condition until it reaches the goal, crashes
//! or repeats itself, and the stop condition is then learned from the run.
//! Bounded by a number of trials.

use crate::learn::{learn, Dnf, Limits, Term};
use crate::react::{Body, LoopPlan, Template};
use crate::strategy::Done;
use crate::world::{Act, World, ATOMS, FLOWER_HERE};
use std::collections::HashSet;

/// Conditions to try in each slot: one or two sensor calls.
fn terms() -> Vec<Dnf> {
    let atoms: Vec<usize> = (0..ATOMS.len()).filter(|&a| a != 17).collect();
    let mut out = Vec::new();
    for &a in &atoms {
        for on in [true, false] {
            out.push(Term {
                mask: 1 << a,
                want: if on { 1 << a } else { 0 },
            });
        }
    }
    for (i, &a) in atoms.iter().enumerate() {
        for &b in &atoms[i + 1..] {
            // Two directions faced at once are never both true.
            if (13..17).contains(&a) && (13..17).contains(&b) {
                continue;
            }
            for (x, y) in [(true, true), (true, false), (false, true), (false, false)] {
                let want = if x { 1 << a } else { 0 } | if y { 1 << b } else { 0 };
                out.push(Term {
                    mask: (1 << a) | (1 << b),
                    want,
                });
            }
        }
    }
    out.into_iter().map(|t| Dnf(vec![t])).collect()
}

/// One pass of the body. False if the Jeroo would crash.
fn pass(t: Template, c: &[Dnf], w: &mut World) -> bool {
    let s = w.atoms();
    if t.pick && s & (1 << FLOWER_HERE) != 0 {
        return w.apply(Act::Pick);
    }
    let other = |a: Act| {
        if a == Act::Right {
            Act::Left
        } else {
            Act::Right
        }
    };
    match t.body {
        Body::TurnHop(x) => {
            if c[0].holds(s) {
                w.apply(x);
            }
            w.apply(Act::Hop)
        }
        Body::TurnElseHop(x) => {
            if c[0].holds(s) {
                w.apply(x)
            } else {
                w.apply(Act::Hop)
            }
        }
        Body::TwoTurnsHop => {
            if c[0].holds(s) {
                w.apply(Act::Right);
            }
            if c[1].holds(w.atoms()) {
                w.apply(Act::Left);
            }
            w.apply(Act::Hop)
        }
        Body::TurnTurnMaybeHop => {
            if c[0].holds(s) {
                w.apply(Act::Right);
            } else if c[1].holds(s) {
                w.apply(Act::Left);
            }
            if c[2].holds(w.atoms()) {
                w.apply(Act::Hop)
            } else {
                true
            }
        }
        Body::HopOrTurn(x) => {
            if c[0].holds(s) {
                w.apply(Act::Hop)
            } else if c[1].holds(s) {
                w.apply(other(x));
                w.apply(Act::Hop)
            } else {
                w.apply(x)
            }
        }
    }
}

/// Run passes until the goal is met; the sensor readings at the start of
/// each pass (the last one is where the loop must stop).
fn run_until(
    t: Template,
    c: &[Dnf],
    mut w: World,
    goal: &dyn Done,
    max: usize,
) -> Option<Vec<u32>> {
    let mut seen = HashSet::new();
    let mut starts = Vec::new();
    for _ in 0..max {
        starts.push(w.atoms());
        if goal.done(&w) {
            return Some(starts);
        }
        if !seen.insert((w.pos, w.dir, w.flowers)) {
            return None;
        }
        if !pass(t, c, &mut w) {
            return None;
        }
    }
    None
}

pub struct Case<'a> {
    pub start: World,
    pub done: &'a dyn Done,
    pub after: Vec<Act>,
}

/// Search loop programs for every case; at most `budget` body runs.
pub fn search(cases: &[Case], pick: bool, budget: usize) -> Vec<LoopPlan> {
    let ts = terms();
    let singles = ts.iter().filter(|d| d.0[0].literals() == 1).count();
    let mut out = Vec::new();
    let mut runs = 0usize;
    let templates: Vec<Template> = Template::all()
        .into_iter()
        .filter(|t| t.pick == pick)
        .collect();
    // Cheapest first: single sensor calls everywhere, then one pair, ...
    for pairs in 0..=2usize {
        for &t in &templates {
            let k = match t.body {
                Body::TurnHop(_) | Body::TurnElseHop(_) => 1,
                Body::TwoTurnsHop | Body::HopOrTurn(_) => 2,
                Body::TurnTurnMaybeHop => 3,
            };
            if pairs > k {
                continue;
            }
            // Choose which slots take a pair of calls; the rest take one.
            let (one, two): (Vec<usize>, Vec<usize>) = (0..ts.len()).partition(|&i| i < singles);
            for mask in 0u32..(1 << k) {
                if mask.count_ones() as usize != pairs {
                    continue;
                }
                let lists: Vec<&Vec<usize>> = (0..k)
                    .map(|s| if mask & (1 << s) != 0 { &two } else { &one })
                    .collect();
                let mut idx = vec![0usize; k];
                'combos: loop {
                    let conds: Vec<Dnf> = (0..k).map(|s| ts[lists[s][idx[s]]].clone()).collect();
                    let mut stops: (Vec<u32>, Vec<u32>) = (vec![], vec![]);
                    let mut ok = true;
                    for c in cases {
                        runs += 1;
                        match run_until(t, &conds, c.start.clone(), c.done, 4000) {
                            Some(st) => {
                                stops.0.push(*st.last().unwrap());
                                stops.1.extend(&st[..st.len() - 1]);
                            }
                            None => {
                                ok = false;
                                break;
                            }
                        }
                    }
                    if ok {
                        let lim = Limits {
                            banned: 0,
                            max_literals: 3,
                            max_terms: 1,
                            keep: 1,
                        };
                        if let Some(stop) = learn(&stops.0, &stops.1, lim).into_iter().next() {
                            out.push(LoopPlan {
                                how: "program search".into(),
                                template: t,
                                stop,
                                conds,
                                after: cases[0].after.clone(),
                            });
                            if out.len() >= 4 {
                                return out;
                            }
                        }
                    }
                    if runs > budget {
                        return out;
                    }
                    let mut j = 0;
                    loop {
                        if j == k {
                            break 'combos;
                        }
                        idx[j] += 1;
                        if idx[j] < lists[j].len() {
                            break;
                        }
                        idx[j] = 0;
                        j += 1;
                    }
                }
            }
        }
    }
    out
}
