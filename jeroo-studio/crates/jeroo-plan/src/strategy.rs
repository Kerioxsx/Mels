//! Ways a Jeroo can move that a short sensor loop can express: following a
//! wall, or sweeping an area row by row; optionally picking every flower
//! it stands on. A strategy turns a map and a goal into a list of actions
//! that ends where the goal is met, or fails.

use crate::world::{Act, World};
use jeroo_core::island::{step, Cell, Pos, Rel};
use std::collections::HashSet;

/// What counts as an open cell to move into.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Open {
    /// Anything a Jeroo can stand on (flowers too).
    Free,
    /// Only empty grass: flowers are walls (`isClear`).
    Clear,
}

impl Open {
    pub const ALL: [Open; 2] = [Open::Free, Open::Clear];
    fn ok(self, w: &World, p: Pos) -> bool {
        if !w.passable(p) {
            return false;
        }
        self == Open::Free || w.island.get(p) == Cell::Clear
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Kind {
    /// Try directions in this order each step (e.g. right, ahead, left).
    Follow([Rel; 3]),
    /// Go straight until blocked, then turn `first`, hop, turn the same
    /// way, and alternate sides.
    Sweep(Rel),
    /// The shortest route to the goal cell (a loop must then reproduce it).
    Shortest,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Strategy {
    pub kind: Kind,
    /// Open cells to move straight into.
    pub open: Open,
    /// Open cells to turn into (following); may be stricter than `open`.
    pub side: Open,
    /// Pick a flower whenever standing on one.
    pub pick: bool,
}

impl Strategy {
    pub fn all() -> Vec<Strategy> {
        let orders = [
            [Rel::Right, Rel::Ahead, Rel::Left],
            [Rel::Left, Rel::Ahead, Rel::Right],
            [Rel::Ahead, Rel::Right, Rel::Left],
            [Rel::Ahead, Rel::Left, Rel::Right],
        ];
        let mut out = Vec::new();
        for pick in [false, true] {
            for open in Open::ALL {
                for side in Open::ALL {
                    for o in orders {
                        out.push(Strategy {
                            kind: Kind::Follow(o),
                            open,
                            side,
                            pick,
                        });
                    }
                }
                for s in [Rel::Right, Rel::Left] {
                    out.push(Strategy {
                        kind: Kind::Sweep(s),
                        open,
                        side: open,
                        pick,
                    });
                }
                if !pick {
                    out.push(Strategy {
                        kind: Kind::Shortest,
                        open,
                        side: open,
                        pick,
                    });
                }
            }
        }
        out
    }

    pub fn name(&self) -> String {
        let k = match self.kind {
            Kind::Follow([a, b, c]) => format!("follow {}/{}/{}", a.name(), b.name(), c.name()),
            Kind::Sweep(s) => format!("sweep turning {} first", s.name()),
            Kind::Shortest => "shortest route".into(),
        };
        let side = if self.side != self.open && matches!(self.kind, Kind::Follow(_)) {
            format!(", turns into {:?}", self.side)
        } else {
            String::new()
        };
        format!(
            "{k}, open = {:?}{side}{}",
            self.open,
            if self.pick { ", picking flowers" } else { "" }
        )
    }
}

/// When to stop: standing on `end` with the island in its goal state.
pub trait Done {
    fn done(&self, w: &World) -> bool;
    /// The cell the Jeroo must end on.
    fn end(&self) -> Pos;
}

const MAX_ACTS: usize = 20_000;

/// The actions the strategy takes from `w` until `goal` is met.
pub fn walk(s: Strategy, mut w: World, goal: &dyn Done) -> Option<Vec<Act>> {
    if s.kind == Kind::Shortest {
        let end = goal.end();
        let mut v = w.clone();
        if s.open == Open::Clear {
            // Flowers count as walls (except the end cell).
            for r in 0..24 {
                for c in 0..24 {
                    if (r, c) != end && v.island.get((r, c)) == Cell::Flower && (r, c) != w.pos {
                        v.others.push((r, c));
                    }
                }
            }
        }
        let acts = crate::direct::route(&v, |q, _| q == end)?;
        for &a in &acts {
            w.apply(a);
        }
        return goal.done(&w).then_some(acts);
    }
    let mut acts = Vec::new();
    let mut seen = HashSet::new();
    let mut side = match s.kind {
        Kind::Sweep(first) => first,
        Kind::Follow(_) | Kind::Shortest => Rel::Right,
    };
    let mut pending: Option<Act> = None;
    let flowers = |w: &World| w.island.count(Cell::Flower);
    loop {
        if goal.done(&w) && pending.is_none() {
            return Some(acts);
        }
        if acts.len() > MAX_ACTS || !seen.insert((w.pos, w.dir, side, pending, flowers(&w))) {
            return None;
        }
        let mut emit = |w: &mut World, a: Act| -> bool {
            acts.push(a);
            w.apply(a)
        };
        if s.pick && w.island.get(w.pos) == Cell::Flower {
            emit(&mut w, Act::Pick);
            continue;
        }
        if let Some(a) = pending.take() {
            emit(&mut w, a);
            continue;
        }
        let turn = |r: Rel| {
            if r == Rel::Right {
                Act::Right
            } else {
                Act::Left
            }
        };
        match s.kind {
            Kind::Follow(order) => {
                // Turns tried before going straight use the stricter `side`
                // test; once straight is blocked, any open cell will do.
                let ahead_at = order.iter().position(|&r| r == Rel::Ahead).unwrap_or(0);
                let tries = order[..ahead_at]
                    .iter()
                    .map(|&r| (r, true))
                    .chain(std::iter::once((Rel::Ahead, false)))
                    .chain(
                        order
                            .iter()
                            .filter(|&&r| r != Rel::Ahead)
                            .map(|&r| (r, false)),
                    );
                let pick = tries
                    .filter(|&(r, strict)| {
                        s.open.ok(&w, w.look(r)) && (!strict || s.side.ok(&w, w.look(r)))
                    })
                    .map(|(r, _)| r)
                    .next();
                match pick {
                    Some(Rel::Ahead) => {}
                    Some(r) => {
                        emit(&mut w, turn(r));
                    }
                    None => {
                        // Dead end: turn around.
                        let back = if order[0] == Rel::Left {
                            Act::Left
                        } else {
                            Act::Right
                        };
                        if !s.open.ok(&w, step(w.pos, w.dir.right().right())) {
                            return None;
                        }
                        emit(&mut w, back);
                        emit(&mut w, back);
                    }
                }
                if !emit(&mut w, Act::Hop) {
                    return None;
                }
            }
            Kind::Shortest => unreachable!(),
            Kind::Sweep(_) => {
                if s.open.ok(&w, w.look(Rel::Ahead)) {
                    emit(&mut w, Act::Hop);
                } else {
                    emit(&mut w, turn(side));
                    if !s.open.ok(&w, w.look(Rel::Ahead)) {
                        return None;
                    }
                    emit(&mut w, Act::Hop);
                    pending = Some(turn(side));
                    side = if side == Rel::Right {
                        Rel::Left
                    } else {
                        Rel::Right
                    };
                }
            }
        }
    }
}
