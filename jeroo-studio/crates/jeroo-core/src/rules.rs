//! Lab rules and the static checks behind them (docs/PLAN.md §7.6, §8).
//!
//! Rules come from the PDF (Python `rules.extract`) or the user. Usage
//! limits are counted in the source the way the labs define them: "having
//! the hop() in another action and then calling that action counts as
//! using more than one hop()". So a method's uses are counted once for
//! every place it is called (call sites are expanded), starting from main.
//! Methods that are never called are counted once each.

use crate::api::stmt_lines;
use crate::ast::{Action, Cond, Program, Sensor, Stmt};
use crate::island::Rel;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{BTreeMap, HashSet};

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Rule {
    pub id: String,
    pub kind: String,
    #[serde(default)]
    pub value: Value,
    /// Credit tier the rule was listed under (80, 90, 100), or none.
    #[serde(default)]
    pub tier: Option<u32>,
    #[serde(default)]
    pub source_text: String,
    #[serde(default)]
    pub page: Option<u32>,
    #[serde(default = "one")]
    pub confidence: f64,
    #[serde(default)]
    pub confirmed: bool,
    /// Where the rule came from: empty for the PDF reader or the user,
    /// "llm" for a model suggestion (docs/PLAN.md §7.10).
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub provenance: String,
}

fn one() -> f64 {
    1.0
}

/// Kinds whose check needs a run or the goal; `check_static` returns
/// `NeedsRun` for them.
pub const DYNAMIC_KINDS: &[&str] = &[
    "start_end_positions",
    "stop_at_end",
    "same_code_all_maps",
    "pick_at",
    "plant_at",
    "map_files",
    "flower_budget",
];

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case", tag = "status", content = "detail")]
pub enum RuleOutcome {
    Pass(String),
    Fail(String),
    /// Checked by the verifier with the run results.
    NeedsRun,
    /// Cannot be checked automatically (custom rules, unknown kinds).
    Manual(String),
}

/// One-line, student-readable description of a rule.
pub fn describe(r: &Rule) -> String {
    let v = &r.value;
    let n = |k: &str| v.get(k).and_then(Value::as_u64).unwrap_or(0);
    let s = v.as_str().unwrap_or("");
    match r.kind.as_str() {
        "max_uses" => {
            let item = v.get("item").and_then(Value::as_str).unwrap_or("?");
            match n("max") {
                0 => format!("No {item}"),
                m => format!("At most {m} {item}"),
            }
        }
        "ban_construct" => format!("No {s}"),
        "require_construct" => format!("Uses {s}"),
        "single_loop_entry" => "The loop starts only once".into(),
        "start_end_positions" => "Starts and stops where the pictures show".into(),
        "stop_at_end" => "Stops when the goal is reached".into(),
        "same_code_all_maps" => "Same code works on every map".into(),
        "pick_at" | "plant_at" => {
            let rc = v.as_array().map(|a| {
                (
                    a.first().and_then(Value::as_i64).unwrap_or(0),
                    a.get(1).and_then(Value::as_i64).unwrap_or(0),
                )
            });
            let (r0, c0) = rc.unwrap_or((0, 0));
            let verb = if r.kind == "pick_at" {
                "Picks"
            } else {
                "Plants"
            };
            format!("{verb} the flower at ({r0}, {c0})")
        }
        "map_files" => {
            let names: Vec<&str> = v
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(Value::as_str)
                .collect();
            format!("Maps: {}", names.join(", "))
        }
        "max_lines_main" => format!("Main has at most {} lines", n("max")),
        "max_lines_method" => format!("Each method has at most {} lines", n("max")),
        "required_method_name" => format!("Has a method named {s}"),
        "flower_budget" => format!("Uses at most {} flowers", n("max")),
        "max_jeroos" => format!("At most {} Jeroos", n("max")),
        _ => {
            if r.source_text.is_empty() {
                "Custom rule".into()
            } else {
                r.source_text.clone()
            }
        }
    }
}

/// What a `max_uses` item names.
#[derive(Debug, Clone, PartialEq, Eq)]
enum Item {
    While,
    If,
    Elif,
    Else,
    /// Action by name ("hop", "turn", ...) with an optional direction.
    Action(String, Option<Rel>),
    /// Sensor by name ("isFlower") with an optional argument
    /// (a relative direction or a compass direction name).
    Sensor(String, Option<String>),
}

fn parse_item(s: &str) -> Option<Item> {
    let s = s.trim();
    Some(match s {
        "while" => Item::While,
        "if" => Item::If,
        "elif" => Item::Elif,
        "else" => Item::Else,
        _ => {
            let (name, rest) = s.split_once('(')?;
            let arg = rest.trim_end_matches(')').trim().to_ascii_uppercase();
            let arg = (!arg.is_empty()).then_some(arg);
            let name = name.trim().trim_start_matches("self.");
            match name {
                "hop" | "pick" | "plant" | "toss" => Item::Action(name.into(), None),
                "turn" | "give" => {
                    Item::Action(name.into(), arg.as_deref().and_then(Rel::from_name))
                }
                "isFlower" | "isNet" | "isWater" | "isClear" | "isJeroo" | "isFacing"
                | "hasFlower" => Item::Sensor(name.into(), arg),
                _ => return None,
            }
        }
    })
}

fn action_matches(item: &Item, a: &Action) -> bool {
    let Item::Action(name, dir) = item else {
        return false;
    };
    if a.name() != name {
        return false;
    }
    match (dir, a) {
        (None, _) => true,
        (Some(d), Action::Turn { dir }) | (Some(d), Action::Give { dir }) => d == dir,
        _ => false,
    }
}

fn sensor_arg(s: &Sensor) -> Option<String> {
    match s {
        Sensor::HasFlower => None,
        Sensor::IsFacing(d) => Some(d.name().to_string()),
        Sensor::IsFlower(r)
        | Sensor::IsNet(r)
        | Sensor::IsWater(r)
        | Sensor::IsJeroo(r)
        | Sensor::IsClear(r) => Some(r.name().to_string()),
    }
}

fn cond_count(item: &Item, c: &Cond) -> usize {
    match c {
        Cond::Not { inner } => cond_count(item, inner),
        Cond::And { left, right } | Cond::Or { left, right } => {
            cond_count(item, left) + cond_count(item, right)
        }
        Cond::Sense { sensor, .. } => match item {
            Item::Sensor(name, arg) => {
                (sensor.name() == name && (arg.is_none() || *arg == sensor_arg(sensor))) as usize
            }
            _ => 0,
        },
    }
}

/// Walks a program the way the labs count: call sites expanded.
struct Counter<'a> {
    prog: &'a Program,
    stack: Vec<&'a str>,
    recursive: Option<String>,
}

impl<'a> Counter<'a> {
    fn method(&self, name: &str) -> Option<&'a crate::ast::Method> {
        self.prog.methods.iter().find(|m| m.name == name)
    }

    /// Calls `f(stmt, loop_depth)` for every statement, expanding calls.
    fn walk(&mut self, body: &'a [Stmt], depth: usize, f: &mut dyn FnMut(&'a Stmt, usize)) {
        for s in body {
            f(s, depth);
            match s {
                Stmt::While { body, .. } => self.walk(body, depth + 1, f),
                Stmt::If {
                    branches,
                    else_body,
                    ..
                } => {
                    for b in branches {
                        self.walk(&b.body, depth, f);
                    }
                    if let Some(e) = else_body {
                        self.walk(e, depth, f);
                    }
                }
                Stmt::Do {
                    action: Action::Call { method },
                    ..
                } => {
                    if self.stack.contains(&method.as_str()) {
                        self.recursive.get_or_insert_with(|| method.clone());
                        continue;
                    }
                    if let Some(m) = self.method(method) {
                        self.stack.push(&m.name);
                        self.walk(&m.body, depth, f);
                        self.stack.pop();
                    }
                }
                _ => {}
            }
        }
    }

    /// Every statement reached from main, then from each method main never calls.
    fn all(&mut self, f: &mut dyn FnMut(&'a Stmt, usize)) {
        let called = called_methods(self.prog);
        self.walk(&self.prog.main, 0, f);
        for m in &self.prog.methods {
            if !called.contains(m.name.as_str()) {
                self.stack.push(&m.name);
                self.walk(&m.body, 0, f);
                self.stack.pop();
            }
        }
    }
}

/// Methods reachable from main.
fn called_methods(p: &Program) -> HashSet<&str> {
    let mut seen: HashSet<&str> = HashSet::new();
    let mut todo: Vec<&[Stmt]> = vec![&p.main];
    while let Some(body) = todo.pop() {
        for s in body {
            match s {
                Stmt::Do {
                    action: Action::Call { method },
                    ..
                } => {
                    if let Some(m) = p.methods.iter().find(|m| &m.name == method) {
                        if seen.insert(&m.name) {
                            todo.push(&m.body);
                        }
                    }
                }
                Stmt::While { body, .. } => todo.push(body),
                Stmt::If {
                    branches,
                    else_body,
                    ..
                } => {
                    todo.extend(branches.iter().map(|b| b.body.as_slice()));
                    if let Some(e) = else_body {
                        todo.push(e);
                    }
                }
                _ => {}
            }
        }
    }
    seen
}

/// Uses of an item, counted the lab way, plus the source lines involved.
/// `Err` names a method that calls itself (uses cannot be counted).
pub fn count_uses(p: &Program, item: &str) -> Result<(usize, Vec<u32>), String> {
    let Some(it) = parse_item(item) else {
        return Err(format!("unknown item `{item}`"));
    };
    let mut n = 0;
    let mut lines = Vec::new();
    let mut c = Counter {
        prog: p,
        stack: vec![],
        recursive: None,
    };
    c.all(&mut |s, _| {
        let k = match (s, &it) {
            (Stmt::While { .. }, Item::While) => 1,
            (Stmt::If { .. }, Item::If) => 1,
            (Stmt::If { branches, .. }, Item::Elif) => branches.len() - 1,
            (Stmt::If { else_body, .. }, Item::Else) => else_body.is_some() as usize,
            (Stmt::Do { action, .. }, _) => action_matches(&it, action) as usize,
            (Stmt::While { cond, .. }, Item::Sensor(..)) => cond_count(&it, cond),
            (Stmt::If { branches, .. }, Item::Sensor(..)) => {
                branches.iter().map(|b| cond_count(&it, &b.cond)).sum()
            }
            _ => 0,
        };
        if k > 0 {
            n += k;
            lines.push(s.line());
        }
    });
    if let Some(m) = c.recursive {
        return Err(format!(
            "method {m} calls itself, so uses cannot be counted"
        ));
    }
    lines.sort_unstable();
    lines.dedup();
    Ok((n, lines))
}

fn lines_text(lines: &[u32]) -> String {
    let v: Vec<String> = lines.iter().map(u32::to_string).collect();
    match v.len() {
        0 => String::new(),
        1 => format!(" (line {})", v[0]),
        _ => format!(" (lines {})", v.join(", ")),
    }
}

/// The loop may only be started once: no while runs inside another loop
/// (directly or through a call) and no while is reached from two call sites.
fn single_loop_entry(p: &Program) -> Result<(), String> {
    let mut per_line: BTreeMap<u32, usize> = BTreeMap::new();
    let mut nested = None;
    let mut c = Counter {
        prog: p,
        stack: vec![],
        recursive: None,
    };
    c.all(&mut |s, depth| {
        if let Stmt::While { line, .. } = s {
            *per_line.entry(*line).or_default() += 1;
            if depth > 0 {
                nested.get_or_insert(*line);
            }
        }
    });
    if let Some(m) = c.recursive {
        return Err(format!("method {m} calls itself"));
    }
    if let Some(l) = nested {
        return Err(format!("the loop on line {l} runs inside another loop"));
    }
    if let Some((l, _)) = per_line.iter().find(|(_, n)| **n > 1) {
        return Err(format!(
            "the loop on line {l} is started from more than one place"
        ));
    }
    Ok(())
}

/// Check one rule against the program without running it.
pub fn check_static(rule: &Rule, p: &Program) -> RuleOutcome {
    use RuleOutcome::*;
    let v = &rule.value;
    let max = v.get("max").and_then(Value::as_u64).map(|m| m as usize);
    match rule.kind.as_str() {
        "max_uses" => {
            let item = v.get("item").and_then(Value::as_str).unwrap_or("");
            let Some(max) = max else {
                return Manual("rule has no maximum".into());
            };
            match count_uses(p, item) {
                Err(e) => Fail(e),
                Ok((n, lines)) if n <= max => {
                    Pass(format!("{item} used {n}x{}", lines_text(&lines)))
                }
                Ok((n, lines)) => Fail(format!(
                    "{item} used {n}x, at most {max} allowed{}",
                    lines_text(&lines)
                )),
            }
        }
        "ban_construct" | "require_construct" => {
            let item = v.as_str().unwrap_or("");
            match count_uses(p, item) {
                Err(e) => Fail(e),
                Ok((n, lines)) => {
                    let ban = rule.kind == "ban_construct";
                    match (ban, n) {
                        (true, 0) => Pass(format!("no {item}")),
                        (true, _) => Fail(format!("{item} is used{}", lines_text(&lines))),
                        (false, 0) => Fail(format!("no {item} found")),
                        (false, _) => Pass(format!("{item} used{}", lines_text(&lines))),
                    }
                }
            }
        }
        "single_loop_entry" => match single_loop_entry(p) {
            Ok(()) => Pass("the loop starts once".into()),
            Err(e) => Fail(e),
        },
        "max_lines_main" => {
            let n = stmt_lines(&p.main);
            match max {
                Some(m) if n <= m => Pass(format!("main has {n} lines")),
                Some(m) => Fail(format!("main has {n} lines, at most {m} allowed")),
                None => Manual("rule has no maximum".into()),
            }
        }
        "max_lines_method" => {
            let Some(m) = max else {
                return Manual("rule has no maximum".into());
            };
            let long: Vec<String> = p
                .methods
                .iter()
                .filter(|x| stmt_lines(&x.body) > m)
                .map(|x| format!("{} has {} lines", x.name, stmt_lines(&x.body)))
                .collect();
            if long.is_empty() {
                Pass(format!("every method has at most {m} lines"))
            } else {
                Fail(format!("{} (at most {m} allowed)", long.join("; ")))
            }
        }
        "required_method_name" => {
            let name = v.as_str().unwrap_or("");
            if p.methods.iter().any(|m| m.name == name) {
                Pass(format!("method {name} found"))
            } else {
                Fail(format!("no method named {name}"))
            }
        }
        "max_jeroos" => {
            let n = p
                .main
                .iter()
                .filter(|s| matches!(s, Stmt::Create { .. }))
                .count();
            match max {
                Some(m) if n <= m => Pass(format!("{n} Jeroo(s)")),
                Some(m) => Fail(format!("{n} Jeroos, at most {m} allowed")),
                None => Manual("rule has no maximum".into()),
            }
        }
        k if DYNAMIC_KINDS.contains(&k) => NeedsRun,
        "custom" => Manual("read this rule and check it yourself".into()),
        k => Manual(format!("unknown rule kind `{k}`")),
    }
}

/// Rules that apply when aiming for `target` percent credit: untiered
/// rules always, tiered ones up to the target. `None` means the highest
/// tier listed.
pub fn applies(rule: &Rule, target: Option<u32>) -> bool {
    match (rule.tier, target) {
        (None, _) | (_, None) => true,
        (Some(t), Some(target)) => t <= target,
    }
}

/// Highest credit tier among the rules, if any are tiered.
pub fn top_tier(rules: &[Rule]) -> Option<u32> {
    rules.iter().filter_map(|r| r.tier).max()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::jsc;
    use serde_json::json;

    fn rule(kind: &str, value: Value) -> Rule {
        Rule {
            provenance: String::new(),
            id: "r1".into(),
            kind: kind.into(),
            value,
            tier: None,
            source_text: String::new(),
            page: None,
            confidence: 1.0,
            confirmed: true,
        }
    }

    const HARVESTER: &str = "@PYTHON\ndef harvest(self):\n    while not (self.isFacing(WEST) and self.isWater(AHEAD) and self.isWater(LEFT) and not self.isFlower(HERE)):\n        if self.isFlower(HERE):\n            self.pick()\n        else:\n            if (self.isWater(AHEAD) and self.isFacing(EAST)) or (self.isFacing(SOUTH) and self.isWater(LEFT)):\n                self.turn(RIGHT)\n            if (self.isWater(AHEAD) and self.isFacing(WEST) and not self.isWater(LEFT)) or (self.isFacing(SOUTH) and self.isWater(RIGHT)):\n                self.turn(LEFT)\n            self.hop()\n@@\nharvester = Jeroo(0, 0, EAST)\nharvester.harvest()\n";

    #[test]
    fn counts_the_lab_way() {
        let p = jsc::read(HARVESTER).unwrap();
        assert_eq!(count_uses(&p, "while").unwrap().0, 1);
        assert_eq!(count_uses(&p, "hop()").unwrap(), (1, vec![11]));
        assert_eq!(count_uses(&p, "isFlower(HERE)").unwrap(), (2, vec![3, 4]));
        assert_eq!(count_uses(&p, "turn(RIGHT)").unwrap().0, 1);
        assert_eq!(count_uses(&p, "turn(LEFT)").unwrap().0, 1);
        assert_eq!(count_uses(&p, "turn()").unwrap().0, 2);
        assert_eq!(count_uses(&p, "if").unwrap().0, 3);
        assert_eq!(count_uses(&p, "else").unwrap().0, 1);
        assert_eq!(count_uses(&p, "elif").unwrap().0, 0);
        assert_eq!(count_uses(&p, "isWater()").unwrap().0, 7);
        assert!(count_uses(&p, "fly()").is_err());
    }

    #[test]
    fn calls_count_once_per_call_site() {
        let src = "@PYTHON\ndef step(self):\n    self.hop()\n\ndef unused(self):\n    self.hop()\n@@\nj = Jeroo(1, 1)\nj.step()\nj.step()\nj.hop()\n";
        let p = jsc::read(src).unwrap();
        // two calls of step + main's own hop + unused counted once
        assert_eq!(count_uses(&p, "hop()").unwrap().0, 4);
        let r = check_static(&rule("max_uses", json!({"item": "hop()", "max": 1})), &p);
        assert!(
            matches!(r, RuleOutcome::Fail(ref m) if m.contains("4x")),
            "{r:?}"
        );
    }

    #[test]
    fn loop_started_once() {
        let ok = jsc::read(HARVESTER).unwrap();
        assert!(single_loop_entry(&ok).is_ok());
        let twice = "@PYTHON\ndef go(self):\n    while self.isClear(AHEAD):\n        self.hop()\n@@\nj = Jeroo(1, 1)\nj.go()\nj.go()\n";
        assert!(single_loop_entry(&jsc::read(twice).unwrap()).is_err());
        let nested = "@PYTHON\ndef go(self):\n    while self.isClear(AHEAD):\n        self.hop()\n@@\nj = Jeroo(1, 1)\nwhile j.isClear(LEFT):\n    j.go()\n";
        let e = single_loop_entry(&jsc::read(nested).unwrap()).unwrap_err();
        assert!(e.contains("inside another loop"), "{e}");
    }

    #[test]
    fn recursion_is_reported() {
        let src =
            "@PYTHON\ndef go(self):\n    self.hop()\n    self.go()\n@@\nj = Jeroo(1, 1)\nj.go()\n";
        let p = jsc::read(src).unwrap();
        assert!(count_uses(&p, "hop()").is_err());
    }

    #[test]
    fn other_static_kinds() {
        let p = jsc::read("@PYTHON\ndef solve(self):\n    if self.isNet(AHEAD):\n        self.turn(LEFT)\n    elif self.isWater(AHEAD):\n        self.turn(RIGHT)\n    self.hop()\n@@\nj = Jeroo(1, 1)\nj.solve()\n").unwrap();
        let pass =
            |k: &str, v: Value| matches!(check_static(&rule(k, v), &p), RuleOutcome::Pass(_));
        assert!(!pass("ban_construct", json!("elif")));
        assert!(pass("ban_construct", json!("while")));
        assert!(pass("require_construct", json!("if")));
        assert!(pass("max_lines_main", json!({"max": 2})));
        assert!(!pass("max_lines_method", json!({"max": 4})));
        assert!(pass("required_method_name", json!("solve")));
        assert!(pass("max_jeroos", json!({"max": 1})));
        assert_eq!(
            check_static(&rule("pick_at", json!([1, 2])), &p),
            RuleOutcome::NeedsRun
        );
        assert!(matches!(
            check_static(&rule("custom", Value::Null), &p),
            RuleOutcome::Manual(_)
        ));
    }

    #[test]
    fn tiers() {
        let mut r = rule("custom", Value::Null);
        r.tier = Some(100);
        assert!(applies(&r, None) && applies(&r, Some(100)) && !applies(&r, Some(90)));
        assert_eq!(top_tier(&[r]), Some(100));
        assert_eq!(
            describe(&rule("max_uses", json!({"item": "hop()", "max": 1}))),
            "At most 1 hop()"
        );
    }
}
