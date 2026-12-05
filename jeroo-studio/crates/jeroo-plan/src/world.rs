//! A single Jeroo on an island, for planning: actions, and what its sensors
//! read as a bitset (same meaning as the interpreter's sensors).

use jeroo_core::island::{in_bounds, step, Cell, Dir, Island, Pos, Rel};

/// Primitive actions a plan is made of.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum Act {
    Hop,
    Right,
    Left,
    Pick,
    Plant,
    Toss,
}

impl Act {
    pub fn code(self) -> &'static str {
        match self {
            Act::Hop => "hop()",
            Act::Right => "turn(RIGHT)",
            Act::Left => "turn(LEFT)",
            Act::Pick => "pick()",
            Act::Plant => "plant()",
            Act::Toss => "toss()",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct World {
    pub island: Island,
    pub pos: Pos,
    pub dir: Dir,
    pub flowers: i64,
    /// Cells taken by other Jeroos (planning several Jeroos).
    pub others: Vec<Pos>,
}

impl World {
    pub fn new(island: Island, pos: Pos, dir: Dir, flowers: i64) -> Self {
        World {
            island,
            pos,
            dir,
            flowers,
            others: vec![],
        }
    }

    pub fn look(&self, r: Rel) -> Pos {
        match r.resolve(self.dir) {
            Some(d) => step(self.pos, d),
            None => self.pos,
        }
    }

    /// Can the Jeroo stand on `p`? (Flowers are fine.)
    pub fn passable(&self, p: Pos) -> bool {
        in_bounds(p)
            && matches!(self.island.get(p), Cell::Clear | Cell::Flower)
            && !self.others.contains(&p)
    }

    /// Apply an action. Returns false where the real interpreter would
    /// crash or warn (planning never relies on either).
    pub fn apply(&mut self, a: Act) -> bool {
        match a {
            Act::Hop => {
                let p = step(self.pos, self.dir);
                if !self.passable(p) {
                    return false;
                }
                self.pos = p;
            }
            Act::Right => self.dir = self.dir.right(),
            Act::Left => self.dir = self.dir.left(),
            Act::Pick => {
                if self.island.get(self.pos) != Cell::Flower {
                    return false;
                }
                self.island.set(self.pos, Cell::Clear);
                self.flowers += 1;
            }
            Act::Plant => {
                if self.island.get(self.pos) != Cell::Clear || self.flowers < 1 {
                    return false;
                }
                self.island.set(self.pos, Cell::Flower);
                self.flowers -= 1;
            }
            Act::Toss => {
                let p = step(self.pos, self.dir);
                if self.flowers < 1 {
                    return false;
                }
                self.flowers -= 1;
                if in_bounds(p) && self.island.get(p) == Cell::Net {
                    self.island.set(p, Cell::Clear);
                } else {
                    return false;
                }
            }
        }
        true
    }

    /// Sensor readings as a bitset; see [`ATOMS`].
    pub fn atoms(&self) -> u32 {
        let mut bits = 0u32;
        for (k, cell) in [Cell::Net, Cell::Water, Cell::Clear, Cell::Flower]
            .into_iter()
            .enumerate()
        {
            for (i, r) in [Rel::Ahead, Rel::Left, Rel::Right].into_iter().enumerate() {
                let p = self.look(r);
                let on = match cell {
                    Cell::Clear => {
                        in_bounds(p)
                            && self.island.get(p) == Cell::Clear
                            && !self.others.contains(&p)
                    }
                    c => self.island.get(p) == c,
                };
                if on {
                    bits |= 1 << (k * 3 + i);
                }
            }
        }
        if self.island.get(self.pos) == Cell::Flower {
            bits |= 1 << 12;
        }
        for (i, d) in [Dir::North, Dir::East, Dir::South, Dir::West]
            .into_iter()
            .enumerate()
        {
            if self.dir == d {
                bits |= 1 << (13 + i);
            }
        }
        if self.flowers > 0 {
            bits |= 1 << 17;
        }
        bits
    }
}

/// The sensor calls behind each atom bit, as they are written in code.
pub const ATOMS: [&str; 18] = [
    "isNet(AHEAD)",
    "isNet(LEFT)",
    "isNet(RIGHT)",
    "isWater(AHEAD)",
    "isWater(LEFT)",
    "isWater(RIGHT)",
    "isClear(AHEAD)",
    "isClear(LEFT)",
    "isClear(RIGHT)",
    "isFlower(AHEAD)",
    "isFlower(LEFT)",
    "isFlower(RIGHT)",
    "isFlower(HERE)",
    "isFacing(NORTH)",
    "isFacing(EAST)",
    "isFacing(SOUTH)",
    "isFacing(WEST)",
    "hasFlower()",
];
pub const FLOWER_HERE: usize = 12;
pub const FACING: std::ops::Range<usize> = 13..17;

#[cfg(test)]
mod tests {
    use super::*;
    use jeroo_core::ast::Sensor;
    use jeroo_core::{jsc, run, RunOptions};

    /// Atom bits agree with the interpreter's sensors.
    #[test]
    fn atoms_match_the_interpreter() {
        let mut isl = Island::new();
        isl.set((0, 1), Cell::Net);
        isl.set((1, 0), Cell::Flower);
        isl.set((0, 0), Cell::Flower);
        let w = World::new(isl.clone(), (0, 0), Dir::East, 0);
        let bits = w.atoms();
        for (i, name) in ATOMS.iter().enumerate() {
            let code =
                format!("@PYTHON\n@@\nj = Jeroo(0, 0, EAST)\nif j.{name}:\n    j.turn(LEFT)\n");
            let p = jsc::read(&code).unwrap();
            let r = run(
                &p,
                &isl,
                RunOptions {
                    trace: false,
                    ..Default::default()
                },
            );
            let turned = r.jeroos[0].dir != Dir::East;
            assert_eq!(turned, bits & (1 << i) != 0, "{name}");
        }
        let _ = Sensor::HasFlower;
    }
}
