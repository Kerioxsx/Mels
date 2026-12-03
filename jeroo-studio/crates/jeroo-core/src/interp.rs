//! Tree-walking interpreter implementing the semantics in docs/PLAN.md §5.4.
//!
//! * Hopping onto a net, water, another Jeroo, or off the island crashes and
//!   stops the whole program. Hopping onto a flower is fine.
//! * Main-section statements run strictly in order.
//! * The run aborts after `max_lines` executed lines (default 3,000,000).

use crate::ast::*;
use crate::island::{in_bounds, step, Cell, Dir, Island, Pos, Rel};
use crate::trace::{CrashCause, Event, TraceStep, WarnKind};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;

pub const DEFAULT_MAX_LINES: u64 = 3_000_000;
pub const MAX_CALL_DEPTH: usize = 500;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct RunOptions {
    pub max_lines: u64,
    /// Record the full event trace (needed for animation; off for fast checks).
    pub trace: bool,
}

impl Default for RunOptions {
    fn default() -> Self {
        RunOptions {
            max_lines: DEFAULT_MAX_LINES,
            trace: true,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct JerooState {
    pub name: String,
    pub row: i32,
    pub col: i32,
    pub dir: Dir,
    pub flowers: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Warning {
    pub jeroo: u8,
    pub kind: WarnKind,
    pub line: u32,
    pub at: (u8, u8),
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Crash {
    pub jeroo: u8,
    pub cause: CrashCause,
    pub line: u32,
    /// The cell the Jeroo tried to enter (may be off the island).
    pub at: (i32, i32),
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case", tag = "kind")]
pub enum Outcome {
    Finished,
    Crashed(Crash),
    StepLimit { limit: u64 },
    Error { line: u32, message: String },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct RunResult {
    pub outcome: Outcome,
    pub island: Island,
    pub jeroos: Vec<JerooState>,
    pub warnings: Vec<Warning>,
    pub lines_executed: u64,
    pub trace: Vec<TraceStep>,
}

impl RunResult {
    pub fn ok(&self) -> bool {
        self.outcome == Outcome::Finished
    }
}

enum Stop {
    Crash(Crash),
    Limit,
    Error(u32, String),
}

struct Machine<'p> {
    prog: &'p Program,
    island: Island,
    jeroos: Vec<JerooState>,
    vars: HashMap<String, usize>,
    warnings: Vec<Warning>,
    lines: u64,
    opts: RunOptions,
    trace: Vec<TraceStep>,
    depth: usize,
}

/// Stack for the interpreter thread: enough for MAX_CALL_DEPTH nested
/// method calls with nested blocks even in debug builds.
const INTERP_STACK_BYTES: usize = 256 * 1024 * 1024;

pub fn run(prog: &Program, island: &Island, opts: RunOptions) -> RunResult {
    // Run on a dedicated thread with a large, fixed stack so deep (but legal)
    // recursion hits MAX_CALL_DEPTH instead of overflowing the caller's stack.
    std::thread::scope(|s| {
        std::thread::Builder::new()
            .name("jeroo-interp".into())
            .stack_size(INTERP_STACK_BYTES)
            .spawn_scoped(s, || run_here(prog, island, opts))
            .expect("spawn interpreter thread")
            .join()
            .expect("interpreter thread panicked")
    })
}

fn run_here(prog: &Program, island: &Island, opts: RunOptions) -> RunResult {
    let mut m = Machine {
        prog,
        island: island.clone(),
        jeroos: Vec::new(),
        vars: HashMap::new(),
        warnings: Vec::new(),
        lines: 0,
        opts,
        trace: Vec::new(),
        depth: 0,
    };
    let outcome = match m.block(&prog.main, None, "main") {
        Ok(()) => Outcome::Finished,
        Err(Stop::Crash(c)) => Outcome::Crashed(c),
        Err(Stop::Limit) => Outcome::StepLimit {
            limit: opts.max_lines,
        },
        Err(Stop::Error(line, message)) => Outcome::Error { line, message },
    };
    RunResult {
        outcome,
        island: m.island,
        jeroos: m.jeroos,
        warnings: m.warnings,
        lines_executed: m.lines,
        trace: m.trace,
    }
}

fn cell_u8(p: Pos) -> (u8, u8) {
    (p.0 as u8, p.1 as u8)
}

impl<'p> Machine<'p> {
    fn emit(&mut self, line: u32, event: Event) {
        if self.opts.trace {
            self.trace.push(TraceStep { line, event });
        }
    }

    fn tick(&mut self, line: u32, method: &str) -> Result<(), Stop> {
        self.lines += 1;
        if self.lines > self.opts.max_lines {
            return Err(Stop::Limit);
        }
        if self.opts.trace {
            self.trace.push(TraceStep {
                line,
                event: Event::Line {
                    method: method.to_string(),
                },
            });
        }
        Ok(())
    }

    fn pos(&self, j: usize) -> Pos {
        (self.jeroos[j].row, self.jeroos[j].col)
    }

    fn jeroo_at(&self, p: Pos) -> Option<usize> {
        self.jeroos.iter().position(|s| (s.row, s.col) == p)
    }

    fn resolve(&self, target: &Target, me: Option<usize>, line: u32) -> Result<usize, Stop> {
        match target {
            Target::SelfRef => {
                me.ok_or_else(|| Stop::Error(line, "`self` used outside a method".into()))
            }
            Target::Var(v) => self
                .vars
                .get(v)
                .copied()
                .ok_or_else(|| Stop::Error(line, format!("`{v}` is not a Jeroo"))),
        }
    }

    fn block(&mut self, body: &[Stmt], me: Option<usize>, method: &str) -> Result<(), Stop> {
        for s in body {
            self.stmt(s, me, method)?;
        }
        Ok(())
    }

    fn stmt(&mut self, s: &Stmt, me: Option<usize>, method: &str) -> Result<(), Stop> {
        match s {
            Stmt::Create { var, ctor, line } => {
                self.tick(*line, method)?;
                self.create(var, ctor, *line)
            }
            Stmt::Do {
                target,
                action,
                line,
            } => {
                self.tick(*line, method)?;
                let j = self.resolve(target, me, *line)?;
                self.action(j, action, *line)
            }
            Stmt::If {
                branches,
                else_body,
                else_line,
            } => {
                for b in branches {
                    self.tick(b.line, method)?;
                    if self.cond(&b.cond, me)? {
                        return self.block(&b.body, me, method);
                    }
                }
                if let Some(e) = else_body {
                    let _ = else_line;
                    return self.block(e, me, method);
                }
                Ok(())
            }
            Stmt::While { cond, body, line } => loop {
                self.tick(*line, method)?;
                if !self.cond(cond, me)? {
                    return Ok(());
                }
                self.block(body, me, method)?;
            },
        }
    }

    fn create(&mut self, var: &str, c: &Ctor, line: u32) -> Result<(), Stop> {
        let size = crate::island::SIZE as i64;
        if c.row < 0 || c.col < 0 || c.row >= size || c.col >= size {
            return Err(Stop::Error(line, format!("Jeroo `{var}` is placed at row {}, column {}, which is off the island (rows and columns run 0 to 23)", c.row, c.col)));
        }
        let p: Pos = (c.row as i32, c.col as i32);
        match self.island.get(p) {
            Cell::Net => {
                return Err(Stop::Error(
                    line,
                    format!(
                        "Jeroo `{var}` is placed on a net at row {}, column {}",
                        c.row, c.col
                    ),
                ))
            }
            Cell::Water => {
                return Err(Stop::Error(
                    line,
                    format!(
                        "Jeroo `{var}` is placed in water at row {}, column {}",
                        c.row, c.col
                    ),
                ))
            }
            _ => {}
        }
        if self.jeroo_at(p).is_some() {
            return Err(Stop::Error(
                line,
                format!(
                    "Jeroo `{var}` is placed on another Jeroo at row {}, column {}",
                    c.row, c.col
                ),
            ));
        }
        if c.flowers < 0 {
            return Err(Stop::Error(
                line,
                "a Jeroo cannot start with a negative number of flowers".into(),
            ));
        }
        if self.jeroos.len() >= crate::parser::MAX_JEROOS {
            return Err(Stop::Error(line, "at most 4 Jeroos are allowed".into()));
        }
        let id = self.jeroos.len();
        self.jeroos.push(JerooState {
            name: var.to_string(),
            row: p.0,
            col: p.1,
            dir: c.dir,
            flowers: c.flowers,
        });
        self.vars.insert(var.to_string(), id);
        self.emit(
            line,
            Event::Spawn {
                jeroo: id as u8,
                name: var.to_string(),
                at: cell_u8(p),
                dir: c.dir,
                flowers: c.flowers,
            },
        );
        Ok(())
    }

    fn warn(&mut self, j: usize, kind: WarnKind, line: u32) {
        let at = cell_u8(self.pos(j));
        self.warnings.push(Warning {
            jeroo: j as u8,
            kind,
            line,
            at,
        });
        self.emit(
            line,
            Event::Warn {
                jeroo: j as u8,
                kind,
                at,
            },
        );
    }

    fn action(&mut self, j: usize, a: &Action, line: u32) -> Result<(), Stop> {
        let jid = j as u8;
        match a {
            Action::Hop { n } => {
                for _ in 0..n.unwrap_or(1) {
                    let from = self.pos(j);
                    let to = step(from, self.jeroos[j].dir);
                    let cause = if !in_bounds(to) {
                        Some(CrashCause::OffIsland)
                    } else if self.jeroo_at(to).is_some() {
                        Some(CrashCause::Jeroo)
                    } else {
                        match self.island.get(to) {
                            Cell::Net => Some(CrashCause::Net),
                            Cell::Water => Some(CrashCause::Water),
                            _ => None,
                        }
                    };
                    if let Some(cause) = cause {
                        self.emit(
                            line,
                            Event::Crash {
                                jeroo: jid,
                                cause,
                                at: (to.0 as i16, to.1 as i16),
                            },
                        );
                        return Err(Stop::Crash(Crash {
                            jeroo: jid,
                            cause,
                            line,
                            at: to,
                        }));
                    }
                    self.jeroos[j].row = to.0;
                    self.jeroos[j].col = to.1;
                    self.emit(
                        line,
                        Event::Hop {
                            jeroo: jid,
                            from: cell_u8(from),
                            to: cell_u8(to),
                        },
                    );
                }
            }
            Action::Turn { dir } => {
                let from = self.jeroos[j].dir;
                let to = if *dir == Rel::Left {
                    from.left()
                } else {
                    from.right()
                };
                self.jeroos[j].dir = to;
                self.emit(
                    line,
                    Event::Turn {
                        jeroo: jid,
                        from,
                        to,
                    },
                );
            }
            Action::Pick => {
                let p = self.pos(j);
                if self.island.get(p) == Cell::Flower {
                    self.island.set(p, Cell::Clear);
                    self.jeroos[j].flowers = self.jeroos[j].flowers.saturating_add(1);
                    self.emit(
                        line,
                        Event::Pick {
                            jeroo: jid,
                            at: cell_u8(p),
                        },
                    );
                } else {
                    self.warn(j, WarnKind::PickNoFlower, line);
                }
            }
            Action::Plant => {
                let p = self.pos(j);
                if self.jeroos[j].flowers <= 0 {
                    self.warn(j, WarnKind::PlantNoFlower, line);
                } else if self.island.get(p) == Cell::Flower {
                    self.warn(j, WarnKind::PlantOnFlower, line);
                } else {
                    self.island.set(p, Cell::Flower);
                    self.jeroos[j].flowers -= 1;
                    self.emit(
                        line,
                        Event::Plant {
                            jeroo: jid,
                            at: cell_u8(p),
                        },
                    );
                }
            }
            Action::Toss => {
                if self.jeroos[j].flowers <= 0 {
                    self.warn(j, WarnKind::TossNoFlower, line);
                } else {
                    self.jeroos[j].flowers -= 1;
                    let target = step(self.pos(j), self.jeroos[j].dir);
                    let net_removed = in_bounds(target) && self.island.get(target) == Cell::Net;
                    if net_removed {
                        self.island.set(target, Cell::Clear);
                    }
                    self.emit(
                        line,
                        Event::Toss {
                            jeroo: jid,
                            target: (target.0 as i16, target.1 as i16),
                            net_removed,
                        },
                    );
                }
            }
            Action::Give { dir } => {
                let d = dir
                    .resolve(self.jeroos[j].dir)
                    .expect("give never takes HERE");
                let other = self.jeroo_at(step(self.pos(j), d));
                match other {
                    None => self.warn(j, WarnKind::GiveNoJeroo, line),
                    Some(_) if self.jeroos[j].flowers <= 0 => {
                        self.warn(j, WarnKind::GiveNoFlower, line)
                    }
                    Some(o) => {
                        self.jeroos[j].flowers -= 1;
                        self.jeroos[o].flowers = self.jeroos[o].flowers.saturating_add(1);
                        self.emit(
                            line,
                            Event::Give {
                                from: jid,
                                to: o as u8,
                            },
                        );
                    }
                }
            }
            Action::Call { method } => {
                let prog = self.prog;
                let m = prog.method(method).ok_or_else(|| {
                    Stop::Error(line, format!("method `{method}` is not defined"))
                })?;
                if self.depth >= MAX_CALL_DEPTH {
                    return Err(Stop::Error(
                        line,
                        format!("methods called each other more than {MAX_CALL_DEPTH} levels deep"),
                    ));
                }
                self.depth += 1;
                let r = self.block(&m.body, Some(j), &m.name);
                self.depth -= 1;
                r?;
            }
        }
        Ok(())
    }

    fn cond(&mut self, c: &Cond, me: Option<usize>) -> Result<bool, Stop> {
        Ok(match c {
            Cond::Not { inner } => !self.cond(inner, me)?,
            Cond::And { left, right } => self.cond(left, me)? && self.cond(right, me)?,
            Cond::Or { left, right } => self.cond(left, me)? || self.cond(right, me)?,
            Cond::Sense {
                target,
                sensor,
                line,
            } => {
                let j = self.resolve(target, me, *line)?;
                self.sense(j, sensor)
            }
        })
    }

    fn look(&self, j: usize, r: Rel) -> Pos {
        match r.resolve(self.jeroos[j].dir) {
            Some(d) => step(self.pos(j), d),
            None => self.pos(j),
        }
    }

    fn sense(&self, j: usize, s: &Sensor) -> bool {
        match *s {
            Sensor::HasFlower => self.jeroos[j].flowers > 0,
            Sensor::IsFacing(d) => self.jeroos[j].dir == d,
            Sensor::IsFlower(r) => self.island.get(self.look(j, r)) == Cell::Flower,
            Sensor::IsNet(r) => self.island.get(self.look(j, r)) == Cell::Net,
            Sensor::IsWater(r) => self.island.get(self.look(j, r)) == Cell::Water,
            Sensor::IsJeroo(r) => {
                let p = self.look(j, r);
                in_bounds(p) && self.jeroo_at(p).is_some_and(|o| o != j)
            }
            Sensor::IsClear(r) => {
                let p = self.look(j, r);
                in_bounds(p) && self.island.get(p) == Cell::Clear && self.jeroo_at(p).is_none()
            }
        }
    }
}
