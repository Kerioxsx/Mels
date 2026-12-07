//! Learn the smallest condition that tells two sets of sensor readings
//! apart: an OR of ANDs of sensor calls (`(a and b) or c`), true on every
//! positive and false on every negative. Terms that touch a negative are
//! dropped; the rest are combined into the cheapest cover of the positives.

use crate::world::{ATOMS, FACING};
use std::collections::HashMap;

/// A conjunction: true when `bits & mask == want`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub struct Term {
    pub mask: u32,
    pub want: u32,
}

impl Term {
    pub fn holds(self, bits: u32) -> bool {
        bits & self.mask == self.want
    }
    pub fn literals(self) -> u32 {
        self.mask.count_ones()
    }
    pub fn negations(self) -> u32 {
        (self.mask & !self.want).count_ones()
    }
    /// Atoms this term reads.
    pub fn atoms(self) -> impl Iterator<Item = usize> {
        (0..ATOMS.len()).filter(move |i| self.mask & (1 << i) != 0)
    }
}

/// An OR of terms.
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub struct Dnf(pub Vec<Term>);

impl Dnf {
    pub fn holds(&self, bits: u32) -> bool {
        self.0.iter().any(|t| t.holds(bits))
    }
    pub fn cost(&self) -> f64 {
        let lits: u32 = self.0.iter().map(|t| t.literals()).sum();
        let neg: u32 = self.0.iter().map(|t| t.negations()).sum();
        lits as f64 + 0.3 * (self.0.len() as f64 - 1.0) + 0.1 * neg as f64
    }
    /// How many times each atom is read.
    pub fn uses(&self) -> [u32; ATOMS.len()] {
        let mut u = [0; ATOMS.len()];
        for t in &self.0 {
            for a in t.atoms() {
                u[a] += 1;
            }
        }
        u
    }

    /// Code for the condition, with `self.` before each sensor.
    pub fn code(&self) -> String {
        let terms: Vec<String> = self
            .0
            .iter()
            .map(|t| {
                let lits: Vec<String> = t
                    .atoms()
                    .map(|a| {
                        let neg = t.want & (1 << a) == 0;
                        format!("{}self.{}", if neg { "not " } else { "" }, ATOMS[a])
                    })
                    .collect();
                let s = lits.join(" and ");
                if lits.len() > 1 && self.0.len() > 1 {
                    format!("({s})")
                } else {
                    s
                }
            })
            .collect();
        terms.join(" or ")
    }

    /// Code for "not (this)", as simple as it can be written.
    pub fn code_not(&self) -> String {
        if self.0.len() == 1 && self.0[0].literals() == 1 {
            let t = self.0[0];
            let a = t.atoms().next().unwrap();
            return if t.want & (1 << a) == 0 {
                format!("self.{}", ATOMS[a])
            } else {
                format!("not self.{}", ATOMS[a])
            };
        }
        format!("not ({})", self.code())
    }
}

/// Settings for one learning problem.
#[derive(Debug, Clone, Copy)]
pub struct Limits {
    /// Atoms that may not be used (bitmask).
    pub banned: u32,
    pub max_literals: u32,
    pub max_terms: usize,
    /// How many of the cheapest answers to return.
    pub keep: usize,
}

impl Default for Limits {
    fn default() -> Self {
        Limits {
            banned: 0,
            max_literals: 3,
            max_terms: 2,
            keep: 6,
        }
    }
}

/// Every condition (cheapest first, at most `keep`) true on all `pos` and
/// false on all `neg`. Empty when none fits the limits.
pub fn learn(pos: &[u32], neg: &[u32], lim: Limits) -> Vec<Dnf> {
    let mut pos: Vec<u32> = pos.to_vec();
    let mut neg: Vec<u32> = neg.to_vec();
    pos.sort_unstable();
    pos.dedup();
    neg.sort_unstable();
    neg.dedup();
    if pos.is_empty() || pos.iter().any(|p| neg.binary_search(p).is_ok()) {
        return vec![];
    }
    let n = pos.len();
    let words = n.div_ceil(64);
    let allowed: Vec<usize> = (0..ATOMS.len())
        .filter(|a| lim.banned & (1 << a) == 0)
        .collect();

    // Candidate terms: cover no negative; keep the cheapest per coverage.
    let mut best: HashMap<Vec<u64>, (f64, Term)> = HashMap::new();
    let mut consider = |t: Term| {
        if neg.iter().any(|&b| t.holds(b)) {
            return;
        }
        let mut cov = vec![0u64; words];
        let mut any = false;
        for (i, &b) in pos.iter().enumerate() {
            if t.holds(b) {
                cov[i / 64] |= 1 << (i % 64);
                any = true;
            }
        }
        if !any {
            return;
        }
        let c = t.literals() as f64 + 0.1 * t.negations() as f64;
        let e = best.entry(cov).or_insert((f64::INFINITY, t));
        if c < e.0 {
            *e = (c, t);
        }
    };
    let facing_mask: u32 = FACING.map(|i| 1 << i).sum();
    let mut stack: Vec<(usize, Term)> = vec![(0, Term { mask: 0, want: 0 })];
    while let Some((from, t)) = stack.pop() {
        if t.mask != 0 {
            consider(t);
        }
        if t.literals() >= lim.max_literals {
            continue;
        }
        for (k, &a) in allowed.iter().enumerate().skip(from) {
            for on in [true, false] {
                let bit = 1u32 << a;
                // Two "is facing" atoms that are both true cannot happen.
                if on && bit & facing_mask != 0 && t.want & facing_mask != 0 {
                    continue;
                }
                // "not facing X" next to "facing Y" says nothing new.
                if bit & facing_mask != 0 && t.want & facing_mask != 0 {
                    continue;
                }
                let nt = Term {
                    mask: t.mask | bit,
                    want: t.want | if on { bit } else { 0 },
                };
                stack.push((k + 1, nt));
            }
        }
    }

    // Drop terms whose coverage is inside a cheaper or equal term's.
    let mut terms: Vec<(Vec<u64>, f64, Term)> =
        best.into_iter().map(|(k, (c, t))| (k, c, t)).collect();
    terms.sort_by(|a, b| {
        let ca: u32 = a.0.iter().map(|w| w.count_ones()).sum();
        let cb: u32 = b.0.iter().map(|w| w.count_ones()).sum();
        cb.cmp(&ca).then(a.1.total_cmp(&b.1))
    });
    let mut kept: Vec<(Vec<u64>, f64, Term)> = Vec::new();
    for t in terms {
        let dominated = kept
            .iter()
            .any(|k| k.1 <= t.1 && k.0.iter().zip(&t.0).all(|(a, b)| b & !a == 0));
        if !dominated {
            kept.push(t);
        }
    }
    kept.truncate(400);

    let full: Vec<u64> = (0..words)
        .map(|w| {
            let bits = (n - w * 64).min(64);
            if bits == 64 {
                u64::MAX
            } else {
                (1u64 << bits) - 1
            }
        })
        .collect();
    let covers = |sets: &[&Vec<u64>]| {
        (0..words).all(|w| sets.iter().fold(0, |acc, s| acc | s[w]) == full[w])
    };

    let mut out: Vec<Dnf> = Vec::new();
    for (i, a) in kept.iter().enumerate() {
        if covers(&[&a.0]) {
            out.push(Dnf(vec![a.2]));
        }
        if lim.max_terms < 2 {
            continue;
        }
        for (j, b) in kept.iter().enumerate().skip(i + 1) {
            if covers(&[&a.0, &b.0]) {
                out.push(Dnf(vec![a.2, b.2]));
            }
            if lim.max_terms < 3 || !out.is_empty() {
                continue;
            }
            for c in kept.iter().skip(j + 1).take(120) {
                if covers(&[&a.0, &b.0, &c.0]) {
                    out.push(Dnf(vec![a.2, b.2, c.2]));
                }
            }
        }
    }
    out.sort_by(|a, b| a.cost().total_cmp(&b.cost()));
    out.dedup();
    out.truncate(lim.keep);
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    const WATER_AHEAD: u32 = 1 << 3;
    const WATER_LEFT: u32 = 1 << 4;
    const EAST: u32 = 1 << 14;
    const SOUTH: u32 = 1 << 15;
    const WEST: u32 = 1 << 16;

    #[test]
    fn single_literal() {
        let got = learn(
            &[WATER_AHEAD | EAST, WATER_AHEAD | WEST],
            &[EAST, WEST, WATER_LEFT | SOUTH],
            Limits::default(),
        );
        assert_eq!(got[0].code(), "self.isWater(AHEAD)");
        assert_eq!(got[0].code_not(), "not self.isWater(AHEAD)");
    }

    #[test]
    fn two_terms_like_the_harvester() {
        // Turn right at the east edge, and again when heading south there.
        let pos = [
            WATER_AHEAD | EAST,
            SOUTH | WATER_LEFT,
            SOUTH | WATER_LEFT | WATER_AHEAD,
        ];
        let neg = [
            EAST,
            WEST,
            WATER_AHEAD | WEST,
            SOUTH,
            SOUTH | WATER_AHEAD,
            WEST | WATER_LEFT,
            EAST | WATER_LEFT,
        ];
        let got = learn(&pos, &neg, Limits::default());
        assert!(!got.is_empty());
        let d = &got[0];
        for p in pos {
            assert!(d.holds(p));
        }
        for n in neg {
            assert!(!d.holds(n));
        }
        assert_eq!(d.0.len(), 2, "{}", d.code());
    }

    #[test]
    fn conflicting_examples_have_no_answer() {
        assert!(learn(&[EAST], &[EAST], Limits::default()).is_empty());
    }

    #[test]
    fn banned_atoms_are_avoided() {
        let flower_here = 1 << 12;
        let pos = [flower_here | WATER_AHEAD];
        let neg = [WATER_AHEAD, flower_here];
        let got = learn(
            &pos,
            &neg,
            Limits {
                banned: flower_here,
                ..Default::default()
            },
        );
        assert!(got.is_empty());
        let got = learn(&pos, &neg, Limits::default());
        assert!(got[0].code().contains("isFlower(HERE)"));
    }
}
