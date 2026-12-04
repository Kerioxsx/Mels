//! Straight-line plans (docs/PLAN.md §7.7: graph search, tasks, routing,
//! assignment): shortest routes to every flower to pick or plant, every
//! net to toss at, and each Jeroo's end pose; then repeats are pulled out
//! into small methods.

use crate::world::{Act, World};
use jeroo_core::goal::{At, MapGoal};
use jeroo_core::island::{step, Cell, Dir, Island, Pos};
use std::collections::{BTreeSet, HashMap, VecDeque};

const DIRS: [Dir; 4] = [Dir::North, Dir::East, Dir::South, Dir::West];

fn di(d: Dir) -> usize {
    DIRS.iter().position(|&x| x == d).unwrap()
}

/// Shortest action list from the Jeroo's pose to any pose where `goal`
/// holds (turns and hops each cost one).
pub fn route(w: &World, goal: impl Fn(Pos, Dir) -> bool) -> Option<Vec<Act>> {
    let start = (w.pos, w.dir);
    let mut prev: HashMap<(Pos, Dir), ((Pos, Dir), Act)> = HashMap::new();
    let mut q = VecDeque::from([start]);
    let mut seen = vec![false; 24 * 24 * 4];
    let idx = |p: Pos, d: Dir| (p.0 * 24 + p.1) as usize * 4 + di(d);
    seen[idx(start.0, start.1)] = true;
    while let Some((p, d)) = q.pop_front() {
        if goal(p, d) {
            let mut acts = Vec::new();
            let mut cur = (p, d);
            while cur != start {
                let (from, a) = prev[&cur];
                acts.push(a);
                cur = from;
            }
            acts.reverse();
            return Some(acts);
        }
        for (a, np, nd) in [
            (Act::Hop, step(p, d), d),
            (Act::Right, p, d.right()),
            (Act::Left, p, d.left()),
        ] {
            if a == Act::Hop && !w.passable(np) {
                continue;
            }
            if !seen[idx(np, nd)] {
                seen[idx(np, nd)] = true;
                prev.insert((np, nd), ((p, d), a));
                q.push_back((np, nd));
            }
        }
    }
    None
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Task {
    Pick(Pos),
    Plant(Pos),
    Toss(Pos),
}

impl Task {
    fn at(self) -> Pos {
        match self {
            Task::Pick(p) | Task::Plant(p) | Task::Toss(p) => p,
        }
    }
}

fn pos(a: At) -> Pos {
    (a[0], a[1])
}

/// What must change on the island: picks, plants and tosses.
fn tasks(start: &Island, g: &MapGoal, must_pick: &[Pos], must_plant: &[Pos]) -> Vec<Task> {
    let ignore: BTreeSet<Pos> = g.ignore.iter().map(|a| pos(*a)).collect();
    let flowers: BTreeSet<Pos> = g.flowers.iter().map(|a| pos(*a)).collect();
    let nets: BTreeSet<Pos> = g.nets.iter().map(|a| pos(*a)).collect();
    let mut out = Vec::new();
    for r in 0..24 {
        for c in 0..24 {
            let p = (r, c);
            let forced_pick = must_pick.contains(&p);
            let forced_plant = must_plant.contains(&p);
            if ignore.contains(&p) && !forced_pick && !forced_plant {
                continue;
            }
            match start.get(p) {
                Cell::Flower if forced_pick || (!forced_plant && !flowers.contains(&p)) => {
                    out.push(Task::Pick(p))
                }
                Cell::Net if !nets.contains(&p) => out.push(Task::Toss(p)),
                Cell::Clear if forced_plant || flowers.contains(&p) => out.push(Task::Plant(p)),
                _ => {}
            }
        }
    }
    out
}

/// One Jeroo's actions for its tasks (nearest first) and its end pose.
fn plan_one(w: &mut World, mut todo: Vec<Task>, end: (Pos, Option<Dir>)) -> Option<Vec<Act>> {
    let mut acts = Vec::new();
    while !todo.is_empty() {
        // Nearest task by route length.
        let mut best: Option<(usize, Vec<Act>)> = None;
        for (i, t) in todo.iter().enumerate() {
            let r = match *t {
                Task::Pick(p) | Task::Plant(p) => route(w, |q, _| q == p),
                Task::Toss(p) => route(w, |q, d| step(q, d) == p),
            };
            if let Some(r) = r {
                if best.as_ref().is_none_or(|b| r.len() < b.1.len()) {
                    best = Some((i, r));
                }
            }
        }
        let (i, r) = best?;
        let t = todo.remove(i);
        for a in r {
            w.apply(a);
            acts.push(a);
        }
        let a = match t {
            Task::Pick(_) => Act::Pick,
            Task::Plant(_) => Act::Plant,
            Task::Toss(_) => Act::Toss,
        };
        if !w.apply(a) {
            return None;
        }
        acts.push(a);
    }
    let r = route(w, |q, d| q == end.0 && end.1.is_none_or(|e| e == d))?;
    for a in r {
        w.apply(a);
        acts.push(a);
    }
    Some(acts)
}

/// Per Jeroo (in the goal's start order): flowers to start with and actions.
pub type Plan = Vec<(i64, Vec<Act>)>;

/// Plan every Jeroo on one map. Tasks go to the nearest Jeroo; Jeroos are
/// planned one after another (main runs in order), each order tried.
pub fn plan_map(
    start: &Island,
    g: &MapGoal,
    must_pick: &[Pos],
    must_plant: &[Pos],
) -> Option<(Plan, Vec<usize>)> {
    let n = g.start.len();
    if n == 0 || n != g.end.len() || n > 4 {
        return None;
    }
    let all = tasks(start, g, must_pick, must_plant);
    let starts: Vec<Pos> = g.start.iter().map(|s| (s.row, s.col)).collect();
    let man = |a: Pos, b: Pos| (a.0 - b.0).unsigned_abs() + (a.1 - b.1).unsigned_abs();
    let mut assigned: Vec<Vec<Task>> = vec![vec![]; n];
    for t in &all {
        let j = (0..n).min_by_key(|&j| man(starts[j], t.at())).unwrap();
        assigned[j].push(*t);
    }
    // Which end pose each Jeroo goes to: the cheapest matching.
    let mut best_match: Option<(u32, Vec<usize>)> = None;
    for perm in perms(n) {
        let cost: u32 = (0..n)
            .map(|j| man(starts[j], (g.end[perm[j]].row, g.end[perm[j]].col)))
            .sum();
        if best_match.as_ref().is_none_or(|b| cost < b.0) {
            best_match = Some((cost, perm));
        }
    }
    let (_, ends) = best_match?;
    let mut best: Option<(usize, Plan, Vec<usize>)> = None;
    for order in perms(n) {
        let mut isl = start.clone();
        let mut at: Vec<Pos> = starts.clone();
        let mut plan: Plan = vec![(0, vec![]); n];
        let mut ok = true;
        for &j in &order {
            let need = assigned[j]
                .iter()
                .filter(|t| !matches!(t, Task::Pick(_)))
                .count() as i64;
            let have = g.start[j].flowers.unwrap_or(need);
            let mut w = World::new(isl.clone(), starts[j], g.start[j].dir, have);
            w.others = at
                .iter()
                .enumerate()
                .filter(|(k, _)| *k != j)
                .map(|(_, p)| *p)
                .collect();
            let e = &g.end[ends[j]];
            match plan_one(&mut w, assigned[j].clone(), ((e.row, e.col), e.dir)) {
                Some(acts) => {
                    isl = w.island.clone();
                    at[j] = w.pos;
                    plan[j] = (have, acts);
                }
                None => {
                    ok = false;
                    break;
                }
            }
        }
        if ok {
            let len: usize = plan.iter().map(|p| p.1.len()).sum();
            if best.as_ref().is_none_or(|b| len < b.0) {
                best = Some((len, plan, order));
            }
        }
    }
    best.map(|(_, p, o)| (p, o))
}

fn perms(n: usize) -> Vec<Vec<usize>> {
    if n == 0 {
        return vec![vec![]];
    }
    let mut out = Vec::new();
    for p in perms(n - 1) {
        for i in 0..=p.len() {
            let mut q = p.clone();
            q.insert(i, n - 1);
            out.push(q);
        }
    }
    out
}

/// A statement: a primitive (hop with a count) or a method call.
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub enum Tok {
    Hop(u32),
    Act(Act),
    Call(usize),
}

impl Tok {
    pub fn code(&self, names: &[String]) -> String {
        match self {
            Tok::Hop(1) => "hop()".into(),
            Tok::Hop(n) => format!("hop({n})"),
            Tok::Act(a) => a.code().into(),
            Tok::Call(i) => format!("{}()", names[*i]),
        }
    }
}

/// Hops in a row become `hop(n)`.
pub fn tokens(acts: &[Act]) -> Vec<Tok> {
    let mut out: Vec<Tok> = Vec::new();
    for &a in acts {
        match (a, out.last_mut()) {
            (Act::Hop, Some(Tok::Hop(n))) => *n += 1,
            (Act::Hop, _) => out.push(Tok::Hop(1)),
            (a, _) => out.push(Tok::Act(a)),
        }
    }
    out
}

/// Pull repeated runs out into methods while that saves lines. Returns
/// the rewritten sequences and the method bodies.
pub fn extract_methods(
    mut seqs: Vec<Vec<Tok>>,
    max_methods: usize,
) -> (Vec<Vec<Tok>>, Vec<Vec<Tok>>) {
    let mut methods: Vec<Vec<Tok>> = Vec::new();
    while methods.len() < max_methods {
        let mut counts: HashMap<Vec<Tok>, (usize, usize)> = HashMap::new();
        for s in seqs.iter().chain(methods.iter()) {
            for len in 2..=8.min(s.len()) {
                let mut last_end: HashMap<Vec<Tok>, usize> = HashMap::new();
                for i in 0..=s.len() - len {
                    let k = s[i..i + len].to_vec();
                    // Count non-overlapping occurrences.
                    if last_end.get(&k).is_some_and(|&e| i < e) {
                        continue;
                    }
                    last_end.insert(k.clone(), i + len);
                    counts.entry(k).or_insert((len, 0)).1 += 1;
                }
            }
        }
        let best = counts
            .into_iter()
            .map(|(k, (len, occ))| {
                let saved = (occ * len) as i64 - (occ + len + 1) as i64;
                (saved, len, k)
            })
            .filter(|(s, _, _)| *s > 0)
            .max_by(|a, b| {
                a.0.cmp(&b.0)
                    .then(a.1.cmp(&b.1))
                    .then(b.2.len().cmp(&a.2.len()))
            });
        let Some((_, _, pat)) = best else { break };
        let id = methods.len();
        let replace = |s: &Vec<Tok>| -> Vec<Tok> {
            let mut out = Vec::new();
            let mut i = 0;
            while i < s.len() {
                if s.len() - i >= pat.len() && s[i..i + pat.len()] == pat[..] {
                    out.push(Tok::Call(id));
                    i += pat.len();
                } else {
                    out.push(s[i].clone());
                    i += 1;
                }
            }
            out
        };
        seqs = seqs.iter().map(replace).collect();
        methods = methods.iter().map(replace).collect();
        methods.push(pat);
    }
    (seqs, methods)
}

/// Readable method names from what each method does (`hopPlant`, `turnAround`).
pub fn method_names(methods: &[Vec<Tok>], taken: &[String]) -> Vec<String> {
    let mut names: Vec<String> = Vec::new();
    for m in methods {
        let verbs: Vec<&str> = m
            .iter()
            .map(|t| match t {
                Tok::Hop(_) => "hop",
                Tok::Act(Act::Right) | Tok::Act(Act::Left) => "turn",
                Tok::Act(Act::Pick) => "pick",
                Tok::Act(Act::Plant) => "plant",
                Tok::Act(Act::Toss) => "toss",
                Tok::Act(Act::Hop) => "hop",
                Tok::Call(_) => "step",
            })
            .collect();
        let base = if m.len() == 2
            && m[0] == m[1]
            && matches!(m[0], Tok::Act(Act::Right) | Tok::Act(Act::Left))
        {
            "turnAround".to_string()
        } else {
            let mut uniq: Vec<&str> = Vec::new();
            for v in verbs {
                if !uniq.contains(&v) {
                    uniq.push(v);
                }
            }
            uniq.truncate(3);
            let mut s = uniq[0].to_string();
            for v in &uniq[1..] {
                s.push_str(&v[..1].to_uppercase());
                s.push_str(&v[1..]);
            }
            s
        };
        let mut name = base.clone();
        let mut k = 2;
        while names.contains(&name) || taken.contains(&name) {
            name = format!("{base}{k}");
            k += 1;
        }
        names.push(name);
    }
    names
}
