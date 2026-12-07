//! Sensor loops (docs/PLAN.md §7.7, "loop and condition synthesis").
//!
//! A strategy gives the actions a Jeroo should take on each map. A
//! template is a loop shape written the way the course writes them; it
//! splits those actions into loop passes, and each `if` in it becomes a
//! learning problem: in which sensor readings was the branch taken? The
//! loop's stop condition is learned the same way (true only where the
//! goal is met). Every program built this way is then run for real.

use crate::learn::{learn, Dnf, Limits};
use crate::strategy::{walk, Done, Strategy};
use crate::world::{Act, World, ATOMS, FLOWER_HERE};

/// Loop body shapes, after the course's own solutions.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Body {
    /// `if A: turn(X)` then `hop()`.
    TurnHop(Act),
    /// `if A: turn(X)` `else: hop()`.
    TurnElseHop(Act),
    /// `if A: turn(RIGHT)` `elif B: turn(LEFT)` then `if C: hop()`.
    TurnTurnMaybeHop,
    /// `if A: turn(RIGHT)` `if B: turn(LEFT)` then `hop()`.
    TwoTurnsHop,
    /// `if A: hop()` `elif B: turn(Y)` `hop()` `else: turn(X)`.
    HopOrTurn(Act),
}

/// A body, optionally inside `if self.isFlower(HERE): pick() else:`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Template {
    pub body: Body,
    pub pick: bool,
}

impl Template {
    pub fn all() -> Vec<Template> {
        let bodies = [
            Body::TurnHop(Act::Right),
            Body::TurnHop(Act::Left),
            Body::TurnElseHop(Act::Right),
            Body::TurnElseHop(Act::Left),
            Body::TwoTurnsHop,
            Body::TurnTurnMaybeHop,
            Body::HopOrTurn(Act::Right),
            Body::HopOrTurn(Act::Left),
        ];
        let mut out = Vec::new();
        for pick in [false, true] {
            for b in bodies {
                out.push(Template { body: b, pick });
            }
        }
        out
    }

    fn slots(&self) -> usize {
        match self.body {
            Body::TurnHop(_) | Body::TurnElseHop(_) => 1,
            Body::TwoTurnsHop | Body::HopOrTurn(_) => 2,
            Body::TurnTurnMaybeHop => 3,
        }
    }
}

fn other(a: Act) -> Act {
    if a == Act::Right {
        Act::Left
    } else {
        Act::Right
    }
}

/// Examples for each `if` (slot) and for the stop condition.
#[derive(Debug, Default, Clone)]
pub struct Examples {
    pub slots: Vec<(Vec<u32>, Vec<u32>)>,
    pub stop: (Vec<u32>, Vec<u32>),
}

/// Split one map's actions into loop passes of `t`. `states[i]` is the
/// sensor reading before action `i` (and `states[n]` after the last).
pub fn parse(t: Template, acts: &[Act], states: &[u32], ex: &mut Examples) -> Option<()> {
    if ex.slots.is_empty() {
        ex.slots = vec![(vec![], vec![]); t.slots()];
    }
    let n = acts.len();
    let mut i = 0;
    let at = |j: usize| acts.get(j).copied();
    while i < n {
        ex.stop.1.push(states[i]);
        if t.pick {
            let here = states[i] & (1 << FLOWER_HERE) != 0;
            if here != (at(i) == Some(Act::Pick)) {
                return None;
            }
            if here {
                i += 1;
                continue;
            }
        }
        let mut lab = |slot: usize, s: u32, yes: bool| {
            let e = &mut ex.slots[slot];
            if yes {
                e.0.push(s)
            } else {
                e.1.push(s)
            }
        };
        let start = i;
        match t.body {
            Body::TurnHop(x) => {
                let turn = at(i) == Some(x);
                lab(0, states[i], turn);
                if turn {
                    i += 1;
                }
                if at(i) != Some(Act::Hop) {
                    return None;
                }
                i += 1;
            }
            Body::TurnElseHop(x) => {
                let turn = at(i) == Some(x);
                if !turn && at(i) != Some(Act::Hop) {
                    return None;
                }
                lab(0, states[i], turn);
                i += 1;
            }
            Body::TwoTurnsHop => {
                let r = at(i) == Some(Act::Right);
                lab(0, states[i], r);
                if r {
                    i += 1;
                }
                let l = at(i) == Some(Act::Left);
                lab(1, states[i], l);
                if l {
                    i += 1;
                }
                if at(i) != Some(Act::Hop) {
                    return None;
                }
                i += 1;
            }
            Body::TurnTurnMaybeHop => {
                if at(i) == Some(Act::Right) {
                    lab(0, states[i], true);
                    i += 1;
                } else {
                    lab(0, states[i], false);
                    let l = at(i) == Some(Act::Left);
                    lab(1, states[i], l);
                    if l {
                        i += 1;
                    }
                }
                let h = at(i) == Some(Act::Hop);
                lab(2, states[i], h);
                if h {
                    i += 1;
                }
            }
            Body::HopOrTurn(x) => {
                let y = other(x);
                if at(i) == Some(Act::Hop) {
                    lab(0, states[i], true);
                    i += 1;
                } else {
                    lab(0, states[i], false);
                    if at(i) == Some(y) && at(i + 1) == Some(Act::Hop) {
                        lab(1, states[i], true);
                        i += 2;
                    } else if at(i) == Some(x) {
                        lab(1, states[i], false);
                        i += 1;
                    } else {
                        return None;
                    }
                }
            }
        }
        if i == start {
            return None;
        }
    }
    ex.stop.0.push(states[n]);
    Some(())
}

/// One map to plan on: its start and when it is done.
pub struct Case<'a> {
    pub start: World,
    pub done: &'a dyn Done,
    /// Turns (and picks) needed after the loop on this map.
    pub finish: &'a dyn Fn(&World) -> Option<Vec<Act>>,
}

/// A loop program, before it is written out.
#[derive(Debug, Clone)]
pub struct LoopPlan {
    /// How it was found, in words.
    pub how: String,
    pub template: Template,
    pub stop: Dnf,
    pub conds: Vec<Dnf>,
    pub after: Vec<Act>,
}

fn states_of(mut w: World, acts: &[Act]) -> Option<(Vec<u32>, World)> {
    let mut s = Vec::with_capacity(acts.len() + 1);
    for &a in acts {
        s.push(w.atoms());
        if !w.apply(a) {
            return None;
        }
    }
    s.push(w.atoms());
    Some((s, w))
}

/// Atoms a template uses by itself (the pick wrapper reads isFlower(HERE)).
pub fn fixed_uses(t: Template) -> [u32; ATOMS.len()] {
    let mut u = [0; ATOMS.len()];
    if t.pick {
        u[FLOWER_HERE] = 1;
    }
    u
}

/// Every loop program (cheapest conditions first) that reproduces the
/// strategy on all cases. `budget[a]` caps how often atom `a` may appear.
pub fn loops(
    s: Strategy,
    cases: &[Case],
    budget: &[Option<u32>; ATOMS.len()],
    keep: usize,
) -> Vec<LoopPlan> {
    // The strategy's actions on each map, then what is left to do after.
    let mut runs = Vec::new();
    for c in cases {
        let Some(acts) = walk(s, c.start.clone(), c.done) else {
            return vec![];
        };
        let Some((states, end)) = states_of(c.start.clone(), &acts) else {
            return vec![];
        };
        let Some(after) = (c.finish)(&end) else {
            return vec![];
        };
        runs.push((acts, states, after));
    }
    // Variant: the last pick happens after the loop instead of inside it.
    let mut variants = vec![runs.clone()];
    if runs.iter().all(|(a, _, _)| a.last() == Some(&Act::Pick)) {
        variants.push(
            runs.iter()
                .map(|(a, st, after)| {
                    let mut aft = vec![Act::Pick];
                    aft.extend(after);
                    (a[..a.len() - 1].to_vec(), st[..st.len() - 1].to_vec(), aft)
                })
                .collect(),
        );
    }
    let mut out = Vec::new();
    for runs in variants {
        let after = runs[0].2.clone();
        if runs.iter().any(|r| r.2 != after) {
            continue;
        }
        for t in Template::all() {
            if t.pick != s.pick {
                continue;
            }
            let mut ex = Examples::default();
            if runs
                .iter()
                .any(|(a, st, _)| parse(t, a, st, &mut ex).is_none())
            {
                continue;
            }
            // A branch that is always or never taken belongs to a smaller template.
            if ex.slots.iter().any(|(p, n)| p.is_empty() || n.is_empty()) {
                continue;
            }
            let fixed = fixed_uses(t);
            let banned_for = |used: &[u32; ATOMS.len()]| -> u32 {
                (0..ATOMS.len())
                    .filter(|&a| budget[a].is_some_and(|b| used[a] >= b))
                    .map(|a| 1u32 << a)
                    .sum()
            };
            let lim = |banned| Limits {
                banned,
                max_literals: 3,
                max_terms: 2,
                keep: 4,
            };
            // Use limits are a preference: if nothing fits them, learn
            // without them (the program then reaches a lower credit tier).
            let mut slot_opts: Vec<Vec<Dnf>> = Vec::new();
            let mut ok = true;
            for (p, n) in &ex.slots {
                let mut opts = learn(p, n, lim(banned_for(&fixed)));
                if opts.is_empty() {
                    opts = learn(p, n, lim(0));
                }
                if opts.is_empty() {
                    ok = false;
                    break;
                }
                slot_opts.push(opts);
            }
            if !ok {
                continue;
            }
            // Try the cheapest few combinations; the stop condition is
            // learned last, with what the branches left of each budget.
            let mut combos: Vec<Vec<Dnf>> = vec![vec![]];
            for opts in &slot_opts {
                let mut next = Vec::new();
                for c in &combos {
                    for o in opts.iter().take(3) {
                        let mut c2 = c.clone();
                        c2.push(o.clone());
                        next.push(c2);
                    }
                }
                combos = next;
            }
            combos.sort_by(|a, b| {
                let ca: f64 = a.iter().map(Dnf::cost).sum();
                let cb: f64 = b.iter().map(Dnf::cost).sum();
                ca.total_cmp(&cb)
            });
            for conds in combos.into_iter().take(6) {
                let mut used = fixed;
                for d in &conds {
                    for (u, x) in used.iter_mut().zip(d.uses()) {
                        *u += x;
                    }
                }
                let stop_lim = |banned| Limits {
                    banned,
                    max_literals: 3,
                    max_terms: 2,
                    keep: 2,
                };
                let mut stops = learn(&ex.stop.0, &ex.stop.1, stop_lim(banned_for(&used)));
                if stops.is_empty() {
                    stops = learn(&ex.stop.0, &ex.stop.1, stop_lim(0));
                }
                if stops.is_empty() {
                    // One longer term (e.g. facing, two walls and no flower).
                    stops = learn(
                        &ex.stop.0,
                        &ex.stop.1,
                        Limits {
                            banned: 0,
                            max_literals: 4,
                            max_terms: 1,
                            keep: 2,
                        },
                    );
                }
                for stop in stops {
                    out.push(LoopPlan {
                        how: s.name(),
                        template: t,
                        stop,
                        conds: conds.clone(),
                        after: after.clone(),
                    });
                    if out.len() >= keep {
                        return out;
                    }
                }
            }
        }
    }
    out
}

/// The loop as the body of a method (indented four spaces).
pub fn method_body(p: &LoopPlan) -> Vec<String> {
    let mut lines = vec![format!("while {}:", p.stop.code_not())];
    let c = |i: usize| p.conds[i].code();
    let body: Vec<String> = match p.template.body {
        Body::TurnHop(x) => vec![
            format!("if {}:", c(0)),
            format!("    self.{}", x.code()),
            "self.hop()".into(),
        ],
        Body::TurnElseHop(x) => vec![
            format!("if {}:", c(0)),
            format!("    self.{}", x.code()),
            "else:".into(),
            "    self.hop()".into(),
        ],
        Body::TwoTurnsHop => vec![
            format!("if {}:", c(0)),
            "    self.turn(RIGHT)".into(),
            format!("if {}:", c(1)),
            "    self.turn(LEFT)".into(),
            "self.hop()".into(),
        ],
        Body::TurnTurnMaybeHop => vec![
            format!("if {}:", c(0)),
            "    self.turn(RIGHT)".into(),
            format!("elif {}:", c(1)),
            "    self.turn(LEFT)".into(),
            format!("if {}:", c(2)),
            "    self.hop()".into(),
        ],
        Body::HopOrTurn(x) => vec![
            format!("if {}:", c(0)),
            "    self.hop()".into(),
            format!("elif {}:", c(1)),
            format!("    self.{}", other(x).code()),
            "    self.hop()".into(),
            "else:".into(),
            format!("    self.{}", x.code()),
        ],
    };
    let body = if p.template.pick {
        let mut b = vec![
            "if self.isFlower(HERE):".into(),
            "    self.pick()".into(),
            "else:".into(),
        ];
        b.extend(body.into_iter().map(|l| format!("    {l}")));
        b
    } else {
        body
    };
    lines.extend(body.into_iter().map(|l| format!("    {l}")));
    lines.extend(p.after.iter().map(|a| format!("self.{}", a.code())));
    lines
}
