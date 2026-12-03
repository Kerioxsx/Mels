//! `.jsc` read and write.
//!
//! Export is always the native layout Jeroo itself saves:
//!
//! ```text
//! @PYTHON
//! def name(self):
//!     ...
//! @@
//! main statements, not indented
//! ```
//!
//! Import also accepts a `def main():` wrapper. Comments never survive a
//! round trip: the writer prints from the syntax tree, which has none.

use crate::ast::*;
use crate::error::CompileError;
use crate::island::Dir;
use crate::parser;

const INDENT: &str = "    ";

pub fn read(src: &str) -> Result<Program, CompileError> {
    parser::parse(src)
}

/// Convert any accepted layout to the native, comment-free layout.
pub fn normalize(src: &str) -> Result<String, CompileError> {
    Ok(write(&read(src)?))
}

/// The single place a Jeroo constructor call is spelled out.
/// Argument order is locked: row, column, direction, flowers.
pub fn constructor(row: i64, col: i64, dir: Dir, flowers: i64) -> String {
    format!("Jeroo({row}, {col}, {}, {flowers})", dir.name())
}

pub fn ctor_text(c: &Ctor) -> String {
    match c.form {
        CtorForm::Empty => "Jeroo()".into(),
        CtorForm::Flowers => format!("Jeroo({})", c.flowers),
        CtorForm::RowCol => format!("Jeroo({}, {})", c.row, c.col),
        CtorForm::RowColDir => format!("Jeroo({}, {}, {})", c.row, c.col, c.dir.name()),
        CtorForm::RowColFlowers => format!("Jeroo({}, {}, {})", c.row, c.col, c.flowers),
        CtorForm::RowColDirFlowers => constructor(c.row, c.col, c.dir, c.flowers),
    }
}

pub fn write(p: &Program) -> String {
    let mut out = String::from("@PYTHON\n");
    for (i, m) in p.methods.iter().enumerate() {
        if i > 0 {
            out.push('\n');
        }
        out.push_str(&format!("def {}(self):\n", m.name));
        write_block(&mut out, &m.body, 1);
    }
    out.push_str("@@\n");
    write_block(&mut out, &p.main, 0);
    out
}

fn target_text(t: &Target) -> &str {
    match t {
        Target::SelfRef => "self",
        Target::Var(v) => v,
    }
}

fn action_text(a: &Action) -> String {
    match a {
        Action::Hop { n: None } => "hop()".into(),
        Action::Hop { n: Some(n) } => format!("hop({n})"),
        Action::Turn { dir } => format!("turn({})", dir.name()),
        Action::Pick => "pick()".into(),
        Action::Plant => "plant()".into(),
        Action::Toss => "toss()".into(),
        Action::Give { dir } => format!("give({})", dir.name()),
        Action::Call { method } => format!("{method}()"),
    }
}

fn write_block(out: &mut String, body: &[Stmt], depth: usize) {
    let pad = INDENT.repeat(depth);
    for s in body {
        match s {
            Stmt::Create { var, ctor, .. } => {
                out.push_str(&format!("{pad}{var} = {}\n", ctor_text(ctor)))
            }
            Stmt::Do { target, action, .. } => out.push_str(&format!(
                "{pad}{}.{}\n",
                target_text(target),
                action_text(action)
            )),
            Stmt::If {
                branches,
                else_body,
                ..
            } => {
                for (i, b) in branches.iter().enumerate() {
                    let kw = if i == 0 { "if" } else { "elif" };
                    out.push_str(&format!("{pad}{kw} {}:\n", cond_text(&b.cond)));
                    write_block(out, &b.body, depth + 1);
                }
                if let Some(e) = else_body {
                    out.push_str(&format!("{pad}else:\n"));
                    write_block(out, e, depth + 1);
                }
            }
            Stmt::While { cond, body, .. } => {
                out.push_str(&format!("{pad}while {}:\n", cond_text(cond)));
                write_block(out, body, depth + 1);
            }
        }
    }
}

fn prec(c: &Cond) -> u8 {
    match c {
        Cond::Or { .. } => 1,
        Cond::And { .. } => 2,
        Cond::Not { .. } => 3,
        Cond::Sense { .. } => 4,
    }
}

fn wrap(c: &Cond, min: u8) -> String {
    let t = cond_text(c);
    if prec(c) < min {
        format!("({t})")
    } else {
        t
    }
}

fn or_side(c: &Cond, left: bool) -> String {
    match c {
        Cond::And { .. } => format!("({})", cond_text(c)),
        Cond::Or { .. } if left => cond_text(c),
        _ => wrap(c, 2),
    }
}

pub fn cond_text(c: &Cond) -> String {
    match c {
        // `and` inside `or` keeps its parentheses: students write it that way
        // for readability, and it round-trips the course's own solutions.
        Cond::Or { left, right } => format!("{} or {}", or_side(left, true), or_side(right, false)),
        Cond::And { left, right } => format!("{} and {}", wrap(left, 2), wrap(right, 3)),
        Cond::Not { inner } => format!("not {}", wrap(inner, 3)),
        Cond::Sense { target, sensor, .. } => {
            let arg = match sensor {
                Sensor::HasFlower => String::new(),
                Sensor::IsFacing(d) => d.name().to_string(),
                Sensor::IsFlower(r)
                | Sensor::IsNet(r)
                | Sensor::IsWater(r)
                | Sensor::IsJeroo(r)
                | Sensor::IsClear(r) => r.name().to_string(),
            };
            format!("{}.{}({arg})", target_text(target), sensor.name())
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn constructor_argument_order_is_row_col_dir_flowers() {
        assert_eq!(constructor(10, 0, Dir::East, 13), "Jeroo(10, 0, EAST, 13)");
        let p = read("@@\nleft = Jeroo(10, 0, EAST, 13)\n").unwrap();
        let Stmt::Create { ctor, .. } = &p.main[0] else {
            panic!()
        };
        assert_eq!(ctor.row, 10, "first argument is the row");
        assert_eq!(ctor.col, 0, "second argument is the column");
    }

    #[test]
    fn def_main_converts_to_native_and_drops_comments() {
        let src = "# ===== MAIN =====\ndef main():\n    a = Jeroo(10, 0, EAST, 13)\n    a.go()\n\n# ===== METHODS =====\ndef go(self):\n    self.hop(3)          # comment\n    self.plant()\n";
        let out = normalize(src).unwrap();
        assert_eq!(out, "@PYTHON\ndef go(self):\n    self.hop(3)\n    self.plant()\n@@\na = Jeroo(10, 0, EAST, 13)\na.go()\n");
        assert!(!out.contains('#'));
    }

    #[test]
    fn minimal_parens() {
        let src = "@PYTHON\ndef a(self):\n    while not (self.isNet(AHEAD) and self.isFlower(HERE)):\n        self.hop()\n    if (self.isWater(AHEAD) and self.isFacing(EAST)) or self.isClear(LEFT):\n        self.hop()\n@@\n";
        let out = normalize(src).unwrap();
        assert!(out.contains("while not (self.isNet(AHEAD) and self.isFlower(HERE)):"));
        assert!(
            out.contains("if (self.isWater(AHEAD) and self.isFacing(EAST)) or self.isClear(LEFT):")
        );
        // Writing is idempotent: the output re-parses to the same text.
        assert_eq!(normalize(&out).unwrap(), out);
    }
}
