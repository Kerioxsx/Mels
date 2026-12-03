//! The 24x24 island: cells, compass directions and relative directions.
//!
//! Coordinates are `(row, col)`, both counted from 0 at the top-left
//! (northwest) corner. NORTH is row-1, EAST is col+1, SOUTH is row+1,
//! WEST is col-1. Everything outside the grid is water (the island is
//! surrounded by sea), which is what sensors report there.

use serde::{Deserialize, Serialize};
use std::fmt;

pub const SIZE: usize = 24;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "UPPERCASE")]
pub enum Dir {
    North,
    East,
    South,
    West,
}

impl Dir {
    pub fn delta(self) -> (i32, i32) {
        match self {
            Dir::North => (-1, 0),
            Dir::East => (0, 1),
            Dir::South => (1, 0),
            Dir::West => (0, -1),
        }
    }
    pub fn left(self) -> Dir {
        match self {
            Dir::North => Dir::West,
            Dir::West => Dir::South,
            Dir::South => Dir::East,
            Dir::East => Dir::North,
        }
    }
    pub fn right(self) -> Dir {
        self.left().left().left()
    }
    pub fn name(self) -> &'static str {
        match self {
            Dir::North => "NORTH",
            Dir::East => "EAST",
            Dir::South => "SOUTH",
            Dir::West => "WEST",
        }
    }
    pub fn from_name(s: &str) -> Option<Dir> {
        Some(match s {
            "NORTH" => Dir::North,
            "EAST" => Dir::East,
            "SOUTH" => Dir::South,
            "WEST" => Dir::West,
            _ => return None,
        })
    }
}

impl fmt::Display for Dir {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(self.name())
    }
}

/// Direction relative to a Jeroo.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "UPPERCASE")]
pub enum Rel {
    Ahead,
    Left,
    Right,
    Here,
}

impl Rel {
    pub fn name(self) -> &'static str {
        match self {
            Rel::Ahead => "AHEAD",
            Rel::Left => "LEFT",
            Rel::Right => "RIGHT",
            Rel::Here => "HERE",
        }
    }
    pub fn from_name(s: &str) -> Option<Rel> {
        Some(match s {
            "AHEAD" => Rel::Ahead,
            "LEFT" => Rel::Left,
            "RIGHT" => Rel::Right,
            "HERE" => Rel::Here,
            _ => return None,
        })
    }
    /// Absolute direction a Jeroo facing `facing` looks toward, or None for HERE.
    pub fn resolve(self, facing: Dir) -> Option<Dir> {
        match self {
            Rel::Ahead => Some(facing),
            Rel::Left => Some(facing.left()),
            Rel::Right => Some(facing.right()),
            Rel::Here => None,
        }
    }
}

impl fmt::Display for Rel {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(self.name())
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Cell {
    Clear,
    Net,
    Water,
    Flower,
}

impl Cell {
    pub fn to_char(self) -> char {
        match self {
            Cell::Clear => '.',
            Cell::Net => 'N',
            Cell::Water => 'W',
            Cell::Flower => 'F',
        }
    }
    pub fn from_char(c: char) -> Option<Cell> {
        Some(match c {
            '.' => Cell::Clear,
            'N' => Cell::Net,
            'W' => Cell::Water,
            'F' => Cell::Flower,
            _ => return None,
        })
    }
}

/// A position that may lie off the island.
pub type Pos = (i32, i32);

pub fn step(p: Pos, d: Dir) -> Pos {
    let (dr, dc) = d.delta();
    (p.0 + dr, p.1 + dc)
}

pub fn in_bounds(p: Pos) -> bool {
    p.0 >= 0 && p.1 >= 0 && (p.0 as usize) < SIZE && (p.1 as usize) < SIZE
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Island {
    cells: Vec<Cell>,
}

impl Default for Island {
    fn default() -> Self {
        Island {
            cells: vec![Cell::Clear; SIZE * SIZE],
        }
    }
}

impl Island {
    pub fn new() -> Self {
        Self::default()
    }

    /// Cell at `p`; anything off the island reads as water.
    pub fn get(&self, p: Pos) -> Cell {
        if in_bounds(p) {
            self.cells[p.0 as usize * SIZE + p.1 as usize]
        } else {
            Cell::Water
        }
    }

    /// Set an on-island cell. Panics if `p` is off the island.
    pub fn set(&mut self, p: Pos, c: Cell) {
        assert!(in_bounds(p), "set off island at {:?}", p);
        self.cells[p.0 as usize * SIZE + p.1 as usize] = c;
    }

    pub fn count(&self, c: Cell) -> usize {
        self.cells.iter().filter(|&&x| x == c).count()
    }

    /// All on-island positions holding `c`, row-major, as `[row, col]`.
    pub fn positions(&self, c: Cell) -> Vec<(usize, usize)> {
        (0..SIZE * SIZE)
            .filter(|&i| self.cells[i] == c)
            .map(|i| (i / SIZE, i % SIZE))
            .collect()
    }

    pub fn rows(&self) -> Vec<String> {
        (0..SIZE)
            .map(|r| {
                (0..SIZE)
                    .map(|c| self.cells[r * SIZE + c].to_char())
                    .collect()
            })
            .collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn turning() {
        assert_eq!(Dir::North.left(), Dir::West);
        assert_eq!(Dir::North.right(), Dir::East);
        assert_eq!(Dir::West.right(), Dir::North);
        for d in [Dir::North, Dir::East, Dir::South, Dir::West] {
            assert_eq!(d.left().right(), d);
            assert_eq!(d.left().left().left().left(), d);
        }
    }

    #[test]
    fn deltas_are_row_first() {
        assert_eq!(step((5, 5), Dir::North), (4, 5));
        assert_eq!(step((5, 5), Dir::East), (5, 6));
        assert_eq!(step((5, 5), Dir::South), (6, 5));
        assert_eq!(step((5, 5), Dir::West), (5, 4));
    }

    #[test]
    fn off_island_is_water() {
        let i = Island::new();
        assert_eq!(i.get((-1, 0)), Cell::Water);
        assert_eq!(i.get((0, 24)), Cell::Water);
        assert_eq!(i.get((0, 0)), Cell::Clear);
    }
}
