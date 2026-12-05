//! Code shaping (M8): turn each Jeroo's planned actions into a program a
//! student would write, built from small methods, that fits the lab's
//! rules: line limits for main and every method, "use a while" / "use an
//! if" requirements (loops and tests whose conditions are learned from the
//! sensor readings along the route), and bans. Several shapes are made;
//! the caller runs each one and keeps the best.

use crate::direct::Plan;
use crate::learn::{learn, Dnf, Limits as LearnLimits, Term};
use crate::world::{Act, World, ATOMS, FLOWER_HERE};
use jeroo_core::goal::{MapGoal, StartPose};
use jeroo_core::island::{Island, Pos};
use std::collections::HashMap;

/// One statement of a method or of a Jeroo's part of main.
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub enum Tok {
    Hop(u32),
    Act(Act),
    Call(usize),
    /// `while cond:` around one statement.
    While(Dnf, Box<Tok>),
    /// `if cond:` around one statement.
    If(Dnf, Box<Tok>),
}

impl Tok {
    /// Statement lines, counted the way the line-limit rules count them.
    fn lines(&self) -> usize {
        match self {
            Tok::While(_, t) | Tok::If(_, t) => 1 + t.lines(),
            _ => 1,
        }
    }
}

fn lines(body: &[Tok]) -> usize {
    body.iter().map(Tok::lines).sum()
}

/// What the rules ask of the code's shape.
#[derive(Debug, Clone, Default)]
pub struct Style {
    /// Name of each Jeroo's entry method (`required_method_name`, or `solve`).
    pub entry: String,
    pub max_main: Option<usize>,
    pub max_method: Option<usize>,
    pub need_while: bool,
    pub need_if: bool,
    pub no_while: bool,
    pub no_if: bool,
    /// Sensor atoms that may not be used (an "only N" budget of 0).
    pub banned_atoms: u32,
}

/// A program in the making: each Jeroo's statements in main, and methods.
#[derive(Debug, Clone)]
struct Prog {
    seqs: Vec<Vec<Tok>>,
    methods: Vec<Vec<Tok>>,
    /// Fixed method names (entries); others are named from their content.
    fixed: HashMap<usize, String>,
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

fn replace_all(s: &[Tok], pat: &[Tok], id: usize) -> Vec<Tok> {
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
}

/// Pull repeated runs out into methods while that saves lines. With
/// `keep_runs`, a pattern that is one statement repeated is left alone so
/// a loop can take it.
fn extract(p: &mut Prog, keep_runs: bool) {
    for _ in 0..12 {
        let mut counts: HashMap<Vec<Tok>, usize> = HashMap::new();
        for s in p.seqs.iter().chain(p.methods.iter()) {
            for len in 2..=8.min(s.len()) {
                let mut last_end: HashMap<&[Tok], usize> = HashMap::new();
                for i in 0..=s.len() - len {
                    let k = &s[i..i + len];
                    if keep_runs && k.iter().all(|t| *t == k[0]) {
                        continue;
                    }
                    // `a b a b` is two calls of a method `a b`, not one of four lines.
                    if periodic(k) {
                        continue;
                    }
                    if last_end.get(k).is_some_and(|&e| i < e) {
                        continue;
                    }
                    last_end.insert(k, i + len);
                    *counts.entry(k.to_vec()).or_insert(0) += 1;
                }
            }
        }
        let best = counts
            .into_iter()
            .map(|(k, occ)| {
                let len = lines(&k);
                (
                    (occ * len) as i64 - (occ + len + 1) as i64,
                    len,
                    format!("{k:?}"),
                    k,
                )
            })
            .filter(|(s, _, _, _)| *s > 0)
            // Most lines saved, then the longer pattern; ties by a stable key.
            .max_by(|a, b| a.0.cmp(&b.0).then(a.1.cmp(&b.1)).then(b.2.cmp(&a.2)));
        let Some((_, _, _, pat)) = best else { break };
        let id = p.methods.len();
        p.seqs = p.seqs.iter().map(|s| replace_all(s, &pat, id)).collect();
        p.methods = p.methods.iter().map(|s| replace_all(s, &pat, id)).collect();
        p.methods.push(pat);
    }
}

/// A run of one unit of two or more statements, repeated (`a b a b`).
fn periodic(k: &[Tok]) -> bool {
    (2..=k.len() / 2).any(|u| k.len().is_multiple_of(u) && k.chunks(u).all(|c| c == &k[..u]))
}

// ---------------------------------------------------------------------------
// Tracing: run the program on the map and record the sensor readings each
// time a statement starts (and once after the last one of a body).

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
enum Body {
    Main(usize),
    Method(usize),
}

/// For each (body, index), one entry per visit: the readings before the
/// statement (a `hop(n)` gives n + 1 readings: before each hop and after).
type Trace = HashMap<(Body, usize), Vec<Vec<u32>>>;

struct Runner<'a> {
    p: &'a Prog,
    trace: Trace,
    steps: usize,
}

impl Runner<'_> {
    fn body(&mut self, b: Body, w: &mut World) -> bool {
        let toks = match b {
            Body::Main(j) => &self.p.seqs[j],
            Body::Method(m) => &self.p.methods[m],
        };
        for (i, t) in toks.iter().enumerate() {
            let mut states = vec![w.atoms()];
            match t {
                Tok::Hop(n) => {
                    for _ in 0..*n {
                        if !w.apply(Act::Hop) {
                            return false;
                        }
                        states.push(w.atoms());
                    }
                }
                t => {
                    if !self.tok(t, w) {
                        return false;
                    }
                }
            }
            self.trace.entry((b, i)).or_default().push(states);
        }
        self.trace
            .entry((b, toks.len()))
            .or_default()
            .push(vec![w.atoms()]);
        true
    }

    fn tok(&mut self, t: &Tok, w: &mut World) -> bool {
        self.steps += 1;
        if self.steps > 100_000 {
            return false;
        }
        match t {
            Tok::Hop(n) => (0..*n).all(|_| w.apply(Act::Hop)),
            Tok::Act(a) => w.apply(*a),
            Tok::Call(m) => self.body(Body::Method(*m), w),
            Tok::While(c, t) => {
                while c.holds(w.atoms()) {
                    if !self.tok(t, w) {
                        return false;
                    }
                }
                true
            }
            Tok::If(c, t) => !c.holds(w.atoms()) || self.tok(t, w),
        }
    }
}

/// Run every Jeroo in main order. None if the program would crash.
fn run(
    p: &Prog,
    island: &Island,
    starts: &[StartPose],
    have: &[i64],
    order: &[usize],
) -> Option<Trace> {
    let mut isl = island.clone();
    let mut at: Vec<Pos> = starts.iter().map(|s| (s.row, s.col)).collect();
    let mut r = Runner {
        p,
        trace: HashMap::new(),
        steps: 0,
    };
    for &j in order {
        let mut w = World::new(isl.clone(), at[j], starts[j].dir, have[j]);
        w.others = at
            .iter()
            .enumerate()
            .filter(|(k, _)| *k != j)
            .map(|(_, q)| *q)
            .collect();
        if !r.body(Body::Main(j), &mut w) {
            return None;
        }
        isl = w.island;
        at[j] = w.pos;
    }
    Some(r.trace)
}

// ---------------------------------------------------------------------------
// Loops and ifs.

/// Turn runs of one repeated statement (and `hop(n)`) into `while` loops
/// whose condition holds before every repeat and not after the last, on
/// every visit. `max` loops at most; `once` only in bodies run once.
fn add_loops(p: &mut Prog, tr: &Trace, style: &Style, max: usize, once: bool) -> usize {
    let lim = LearnLimits {
        banned: style.banned_atoms,
        max_literals: 2,
        max_terms: 1,
        keep: 1,
    };
    let mut made = 0;
    let bodies: Vec<Body> = (0..p.methods.len()).map(Body::Method).collect();
    for b in bodies {
        let len = match b {
            Body::Method(m) => p.methods[m].len(),
            Body::Main(_) => continue,
        };
        let visits = tr.get(&(b, 0)).map_or(0, Vec::len);
        if visits == 0 || (once && visits > 1) {
            continue;
        }
        let toks = match b {
            Body::Method(m) => p.methods[m].clone(),
            Body::Main(_) => unreachable!(),
        };
        let mut out: Vec<Tok> = Vec::new();
        let mut i = 0;
        while i < len {
            let t = &toks[i];
            let mut k = 1;
            while i + k < len && toks[i + k] == *t {
                k += 1;
            }
            let (mut pos, mut neg) = (vec![], vec![]);
            let body = match t {
                Tok::Hop(n) if k == 1 && *n >= 2 => {
                    for v in &tr[&(b, i)] {
                        pos.extend(&v[..v.len() - 1]);
                        neg.push(*v.last().unwrap());
                    }
                    Some(Tok::Hop(1))
                }
                Tok::Hop(_) | Tok::Act(_) | Tok::Call(_) if k >= 2 => {
                    for j in 0..k {
                        pos.extend(tr[&(b, i + j)].iter().map(|v| v[0]));
                    }
                    neg.extend(tr[&(b, i + k)].iter().map(|v| v[0]));
                    Some(t.clone())
                }
                _ => None,
            };
            let cond = body
                .as_ref()
                .filter(|_| made < max)
                .and_then(|_| learn(&pos, &neg, lim).into_iter().next());
            match (body, cond) {
                (Some(body), Some(c)) => {
                    out.push(Tok::While(c, Box::new(body)));
                    made += 1;
                }
                _ => out.extend(toks[i..i + k].iter().cloned()),
            }
            i += k;
        }
        if let Body::Method(m) = b {
            p.methods[m] = out;
        }
    }
    made
}

/// Put one statement under an `if` whose test is true every time it runs.
fn add_if(p: &mut Prog, tr: &Trace, style: &Style) -> bool {
    // Prefer a test that reads like the reason for the statement.
    let prefer = |t: &Tok| -> Vec<(usize, bool)> {
        let clear_ahead = ATOMS.iter().position(|a| *a == "isClear(AHEAD)").unwrap();
        match t {
            Tok::Act(Act::Pick) => vec![(FLOWER_HERE, true)],
            Tok::Act(Act::Plant) => vec![(FLOWER_HERE, false), (17, true)],
            Tok::Hop(_) => vec![(clear_ahead, true)],
            _ => vec![],
        }
    };
    for m in 0..p.methods.len() {
        for i in 0..p.methods[m].len() {
            let t = p.methods[m][i].clone();
            if matches!(t, Tok::While(..) | Tok::If(..)) {
                continue;
            }
            let Some(visits) = tr.get(&(Body::Method(m), i)) else {
                continue;
            };
            let states: Vec<u32> = visits.iter().map(|v| v[0]).collect();
            let all_on = states.iter().fold(u32::MAX, |a, &s| a & s);
            let all_off = states.iter().fold(u32::MAX, |a, &s| a & !s);
            let ok = |a: usize, on: bool| {
                style.banned_atoms & (1 << a) == 0
                    && if on { all_on } else { all_off } & (1 << a) != 0
            };
            let mut pick = prefer(&t).into_iter().find(|&(a, on)| ok(a, on));
            if pick.is_none() {
                pick = (0..13)
                    .flat_map(|a| [(a, true), (a, false)])
                    .find(|&(a, on)| ok(a, on));
            }
            if let Some((a, on)) = pick {
                let c = Dnf(vec![Term {
                    mask: 1 << a,
                    want: if on { 1 << a } else { 0 },
                }]);
                p.methods[m][i] = Tok::If(c, Box::new(t));
                return true;
            }
        }
    }
    false
}

// ---------------------------------------------------------------------------
// Line limits.

/// Split every method longer than `max` lines into smaller methods.
fn fit_methods(p: &mut Prog, max: usize) {
    let max = max.max(2);
    let mut m = 0;
    while m < p.methods.len() {
        if lines(&p.methods[m]) > max {
            let body = std::mem::take(&mut p.methods[m]);
            let mut chunks: Vec<Vec<Tok>> = vec![vec![]];
            for t in body {
                let cur = chunks.last_mut().unwrap();
                if !cur.is_empty() && lines(cur) + t.lines() > max {
                    chunks.push(vec![]);
                }
                chunks.last_mut().unwrap().push(t);
            }
            let mut calls = Vec::new();
            let parent = p.fixed.get(&m).cloned();
            let mut part = 0;
            for c in chunks {
                if c.len() == 1 && c[0].lines() == 1 {
                    calls.push(c.into_iter().next().unwrap());
                    continue;
                }
                let id = match p.methods.iter().position(|x| *x == c) {
                    Some(id) => id,
                    None => {
                        p.methods.push(c);
                        let id = p.methods.len() - 1;
                        // Parts of an entry are named after it: solvePart1, ...
                        if let Some(name) = &parent {
                            part += 1;
                            p.fixed.insert(id, format!("{name}Part{part}"));
                        }
                        id
                    }
                };
                calls.push(Tok::Call(id));
            }
            p.methods[m] = calls;
            // Still too long (many chunks): split again.
            continue;
        }
        m += 1;
    }
}

/// Every Jeroo calls one entry method; Jeroos with the same route share it.
fn entries(p: &mut Prog, entry: &str) {
    let mut ids: Vec<(Vec<Tok>, usize)> = Vec::new();
    for j in 0..p.seqs.len() {
        let s = std::mem::take(&mut p.seqs[j]);
        let id = match ids.iter().find(|(x, _)| *x == s) {
            Some((_, id)) => *id,
            None => {
                p.methods.push(s.clone());
                let id = p.methods.len() - 1;
                ids.push((s, id));
                id
            }
        };
        p.seqs[j] = vec![Tok::Call(id)];
    }
    let n = ids.len();
    for (k, (_, id)) in ids.iter().enumerate() {
        let name = if n == 1 {
            entry.to_string()
        } else {
            format!("{entry}{}", k + 1)
        };
        p.fixed.insert(*id, name);
    }
}

/// Inline methods called only once that are not entries, and drop unused ones.
fn tidy(p: &mut Prog) {
    loop {
        let mut uses = vec![0usize; p.methods.len()];
        fn count(t: &Tok, uses: &mut [usize]) {
            match t {
                Tok::Call(m) => uses[*m] += 1,
                Tok::While(_, t) | Tok::If(_, t) => count(t, uses),
                _ => {}
            }
        }
        for s in p.seqs.iter().chain(p.methods.iter()) {
            for t in s {
                count(t, &mut uses);
            }
        }
        let Some(m) = (0..p.methods.len()).find(|&m| uses[m] == 0 && !p.methods[m].is_empty())
        else {
            break;
        };
        p.methods[m].clear();
        p.fixed.remove(&m);
    }
}

// ---------------------------------------------------------------------------
// Names and code.

fn camel(words: &[String]) -> String {
    let mut s = String::new();
    for (i, w) in words.iter().enumerate() {
        if i == 0 {
            s.push_str(w);
        } else {
            let mut c = w.chars();
            if let Some(f) = c.next() {
                s.extend(f.to_uppercase());
                s.push_str(c.as_str());
            }
        }
    }
    s
}

fn split_camel(s: &str) -> Vec<String> {
    let mut out: Vec<String> = vec![];
    for ch in s.chars() {
        if ch.is_uppercase() || out.is_empty() {
            out.push(ch.to_lowercase().collect());
        } else {
            out.last_mut().unwrap().push(ch);
        }
    }
    out
}

const COUNT: [&str; 9] = [
    "", "", "Twice", "Three", "Four", "Five", "Six", "Seven", "Eight",
];

/// Names from what each method does: `hopPlant`, `turnAround`,
/// `hopPlantSix` (six hopPlants), entries keep their fixed names.
fn names(p: &Prog) -> Vec<String> {
    let mut out: Vec<Option<String>> = vec![None; p.methods.len()];
    for (&m, n) in &p.fixed {
        out[m] = Some(n.clone());
    }
    // Callees first, so a caller can use their names.
    let mut order: Vec<usize> = (0..p.methods.len()).collect();
    order.sort_by_key(|&m| depth(p, m));
    for m in order {
        if out[m].is_some() || p.methods[m].is_empty() {
            continue;
        }
        let body = &p.methods[m];
        let word = |t: &Tok, out: &[Option<String>]| -> Vec<String> {
            match t {
                Tok::Hop(_) => vec!["hop".into()],
                Tok::Act(Act::Right) | Tok::Act(Act::Left) => vec!["turn".into()],
                Tok::Act(Act::Pick) => vec!["pick".into()],
                Tok::Act(Act::Plant) => vec!["plant".into()],
                Tok::Act(Act::Toss) => vec!["toss".into()],
                Tok::Act(Act::Hop) => vec!["hop".into()],
                Tok::Call(c) => split_camel(out[*c].as_deref().unwrap_or("step")),
                Tok::While(_, t) | Tok::If(_, t) => match &**t {
                    Tok::Call(c) => split_camel(out[*c].as_deref().unwrap_or("step")),
                    Tok::Hop(_) => vec!["hop".into()],
                    _ => vec!["step".into()],
                },
            }
        };
        let base = if body.len() == 2
            && body[0] == body[1]
            && matches!(body[0], Tok::Act(Act::Right) | Tok::Act(Act::Left))
        {
            "turnAround".to_string()
        } else if let Some((unit, n)) = reps(p, m) {
            let mut w = word(&unit, &out);
            w.truncate(3);
            let n = if n < COUNT.len() {
                COUNT[n].to_string()
            } else {
                format!("Times{n}")
            };
            format!("{}{n}", camel(&w))
        } else {
            let mut words: Vec<String> = vec![];
            for t in body {
                for w in word(t, &out) {
                    if words.last() != Some(&w) && !words.contains(&w) {
                        words.push(w);
                    }
                }
            }
            words.truncate(3);
            camel(&words)
        };
        let taken = |n: &str| out.iter().any(|x| x.as_deref() == Some(n));
        let mut name = base.clone();
        let mut k = 2;
        while taken(&name) {
            name = format!("{base}{k}");
            k += 1;
        }
        out[m] = Some(name);
    }
    out.into_iter().map(Option::unwrap_or_default).collect()
}

/// The method repeats one statement `n` times, counting through methods
/// that are themselves repeats (`hopPlantFour(); hopPlant()` is 5).
fn reps(p: &Prog, m: usize) -> Option<(Tok, usize)> {
    fn unit(p: &Prog, t: &Tok, depth: usize) -> (Tok, usize) {
        if let Tok::Call(c) = t {
            if depth < 20 {
                if let Some(r) = reps_at(p, *c, depth + 1) {
                    return r;
                }
            }
        }
        (t.clone(), 1)
    }
    fn reps_at(p: &Prog, m: usize, depth: usize) -> Option<(Tok, usize)> {
        let body = &p.methods[m];
        if body.len() < 2 {
            return None;
        }
        let units: Vec<(Tok, usize)> = body.iter().map(|t| unit(p, t, depth)).collect();
        if units.iter().all(|u| u.0 == units[0].0) {
            Some((units[0].0.clone(), units.iter().map(|u| u.1).sum()))
        } else {
            None
        }
    }
    reps_at(p, m, 0)
}

fn depth(p: &Prog, m: usize) -> usize {
    fn d(p: &Prog, t: &Tok, seen: usize) -> usize {
        match t {
            Tok::Call(c) if seen < 20 => {
                1 + p.methods[*c]
                    .iter()
                    .map(|t| d(p, t, seen + 1))
                    .max()
                    .unwrap_or(0)
            }
            Tok::While(_, t) | Tok::If(_, t) => d(p, t, seen),
            _ => 0,
        }
    }
    p.methods[m].iter().map(|t| d(p, t, 0)).max().unwrap_or(0)
}

fn code(t: &Tok, names: &[String], who: &str, indent: &str, out: &mut Vec<String>) {
    match t {
        Tok::Hop(1) => out.push(format!("{indent}{who}.hop()")),
        Tok::Hop(n) => out.push(format!("{indent}{who}.hop({n})")),
        Tok::Act(a) => out.push(format!("{indent}{who}.{}", a.code())),
        Tok::Call(m) => out.push(format!("{indent}{who}.{}()", names[*m])),
        Tok::While(c, t) => {
            out.push(format!("{indent}while {}:", cond(c, who)));
            code(t, names, who, &format!("{indent}    "), out);
        }
        Tok::If(c, t) => {
            out.push(format!("{indent}if {}:", cond(c, who)));
            code(t, names, who, &format!("{indent}    "), out);
        }
    }
}

fn cond(c: &Dnf, who: &str) -> String {
    c.code().replace("self.", &format!("{who}."))
}

pub fn ctor(var: &str, s: &StartPose, flowers: i64) -> String {
    if flowers > 0 {
        format!(
            "{var} = Jeroo({}, {}, {}, {flowers})",
            s.row,
            s.col,
            s.dir.name()
        )
    } else {
        format!("{var} = Jeroo({}, {}, {})", s.row, s.col, s.dir.name())
    }
}

fn render(p: &Prog, g: &MapGoal, have: &[i64], order: &[usize]) -> String {
    let names = names(p);
    let mut out = vec!["@PYTHON".to_string()];
    // Top-down: each method after the first one that calls it.
    let mut seen: Vec<usize> = Vec::new();
    fn visit(p: &Prog, t: &Tok, seen: &mut Vec<usize>) {
        match t {
            Tok::Call(c) => {
                if !seen.contains(c) {
                    seen.push(*c);
                    for t in &p.methods[*c] {
                        visit(p, t, seen);
                    }
                }
            }
            Tok::While(_, t) | Tok::If(_, t) => visit(p, t, seen),
            _ => {}
        }
    }
    for &j in order {
        for t in &p.seqs[j] {
            visit(p, t, &mut seen);
        }
    }
    for m in seen {
        let body = &p.methods[m];
        if body.is_empty() {
            continue;
        }
        out.push(format!("def {}(self):", names[m]));
        for t in body {
            code(t, &names, "self", "    ", &mut out);
        }
    }
    out.push("@@".into());
    let vars: Vec<String> = if g.start.len() == 1 {
        vec!["jeroo".into()]
    } else {
        (1..=g.start.len()).map(|i| format!("jeroo{i}")).collect()
    };
    for (j, s) in g.start.iter().enumerate() {
        out.push(ctor(&vars[j], s, have[j]));
    }
    for &j in order {
        for t in &p.seqs[j] {
            code(t, &names, &vars[j], "", &mut out);
        }
    }
    out.join("\n") + "\n"
}

// ---------------------------------------------------------------------------

/// Programs for one direct plan, in several shapes (all still to be run
/// and graded by the caller).
pub fn programs(
    g: &MapGoal,
    island: &Island,
    plan: &Plan,
    order: &[usize],
    style: &Style,
) -> Vec<(String, &'static str)> {
    let have: Vec<i64> = plan.iter().map(|p| p.0).collect();
    let base = Prog {
        seqs: plan.iter().map(|(_, a)| tokens(a)).collect(),
        methods: vec![],
        fixed: HashMap::new(),
    };
    let mut out: Vec<(String, &'static str)> = Vec::new();
    let mut push = |p: &Prog, how: &'static str| {
        let s = render(p, g, &have, order);
        if !out.iter().any(|(x, _)| *x == s) {
            out.push((s, how));
        }
    };

    // Each shape: entries first (routes shared between Jeroos), then
    // methods for repeats, loops / ifs when allowed or asked for, then
    // the line limits.
    let loop_options: &[(usize, bool)] = if style.no_while {
        &[(0, false)]
    } else if style.need_while {
        &[(usize::MAX, false), (1, true), (1, false)]
    } else {
        &[(0, false), (usize::MAX, false)]
    };
    for inline in [false, true] {
        for &(max_loops, once) in loop_options {
            let mut p = base.clone();
            if !inline {
                entries(&mut p, &style.entry);
            }
            extract(&mut p, max_loops > 0);
            let mut how = "direct route";
            if max_loops > 0 {
                let Some(tr) = run(&p, island, &g.start, &have, order) else {
                    continue;
                };
                if add_loops(&mut p, &tr, style, max_loops, once) == 0 {
                    continue;
                }
                how = "direct route with loops";
                extract(&mut p, false);
            }
            if style.need_if && !style.no_if {
                let Some(tr) = run(&p, island, &g.start, &have, order) else {
                    continue;
                };
                if !add_if(&mut p, &tr, style) {
                    continue;
                }
            }
            if let Some(max) = style.max_method {
                fit_methods(&mut p, max);
            }
            tidy(&mut p);
            if inline && (max_loops > 0 || style.need_if) {
                // Loops and ifs live in methods; main stays plain calls.
                if p.seqs
                    .iter()
                    .any(|s| s.iter().any(|t| matches!(t, Tok::While(..) | Tok::If(..))))
                {
                    continue;
                }
            }
            push(&p, how);
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use jeroo_core::island::Dir;

    fn goal1() -> MapGoal {
        MapGoal {
            map: "m".into(),
            start: vec![StartPose {
                row: 0,
                col: 0,
                dir: Dir::East,
                flowers: None,
            }],
            end: vec![],
            flowers: vec![],
            nets: vec![],
            ignore: vec![],
            unsure: vec![],
            source: "test".into(),
            confidence: 1.0,
        }
    }

    #[test]
    fn long_methods_are_split_to_fit() {
        let acts: Vec<Act> = (0..9).flat_map(|_| [Act::Hop, Act::Plant]).collect();
        let style = Style {
            entry: "solve".into(),
            max_method: Some(3),
            no_while: true,
            ..Default::default()
        };
        let isl = Island::new();
        let progs = programs(&goal1(), &isl, &vec![(9, acts)], &[0], &style);
        let (code, _) = &progs[0];
        let p = jeroo_core::jsc::read(code).unwrap();
        for m in &p.methods {
            assert!(jeroo_core::api::stmt_lines(&m.body) <= 3, "{code}");
        }
        assert!(code.contains("def solve(self):"), "{code}");
        assert!(code.contains("def hopPlant(self):"), "{code}");
    }

    #[test]
    fn repeats_become_a_loop_with_a_learned_condition() {
        // Hop along row 0 to the east edge: `while isClear(AHEAD)` fits.
        let acts: Vec<Act> = vec![Act::Hop; 23];
        let style = Style {
            entry: "solve".into(),
            need_while: true,
            ..Default::default()
        };
        let isl = Island::new();
        let progs = programs(&goal1(), &isl, &vec![(0, acts)], &[0], &style);
        assert!(
            progs
                .iter()
                .any(|(c, _)| c.contains("while ") && c.contains("self.hop()")),
            "{progs:?}"
        );
    }

    #[test]
    fn names_say_what_methods_do() {
        let mut p = Prog {
            seqs: vec![],
            methods: vec![],
            fixed: HashMap::new(),
        };
        p.methods.push(vec![Tok::Hop(1), Tok::Act(Act::Plant)]);
        p.methods.push(vec![Tok::Call(0); 6]);
        p.methods
            .push(vec![Tok::Act(Act::Right), Tok::Act(Act::Right)]);
        assert_eq!(names(&p), ["hopPlant", "hopPlantSix", "turnAround"]);
    }
}
