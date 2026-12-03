//! Syntax tree for Jeroo programs.

use crate::island::{Dir, Rel};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Layout {
    /// `@PYTHON`, methods, `@@`, main section (what Jeroo saves).
    Native,
    /// Methods plus a `def main():` wrapper.
    DefMain,
    /// Methods followed by top-level statements, no markers.
    Bare,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Program {
    pub methods: Vec<Method>,
    pub main: Vec<Stmt>,
    pub layout: Layout,
    /// Lines that held `#` comments in the source (always dropped on write).
    pub comment_lines: Vec<u32>,
    /// Lines whose indent step was not four spaces.
    pub odd_indent_lines: Vec<u32>,
}

impl Program {
    pub fn method(&self, name: &str) -> Option<&Method> {
        self.methods.iter().find(|m| m.name == name)
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Method {
    pub name: String,
    pub line: u32,
    pub body: Vec<Stmt>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum CtorForm {
    Empty,
    Flowers,
    RowCol,
    RowColDir,
    RowColFlowers,
    RowColDirFlowers,
}

/// `Jeroo(...)` with defaults filled in. Argument order is row, column.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct Ctor {
    pub row: i64,
    pub col: i64,
    pub dir: Dir,
    pub flowers: i64,
    pub form: CtorForm,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Target {
    SelfRef,
    Var(String),
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case", tag = "action")]
pub enum Action {
    Hop { n: Option<i64> },
    Turn { dir: Rel },
    Pick,
    Plant,
    Toss,
    Give { dir: Rel },
    Call { method: String },
}

impl Action {
    pub fn name(&self) -> &str {
        match self {
            Action::Hop { .. } => "hop",
            Action::Turn { .. } => "turn",
            Action::Pick => "pick",
            Action::Plant => "plant",
            Action::Toss => "toss",
            Action::Give { .. } => "give",
            Action::Call { method } => method,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case", tag = "sensor", content = "arg")]
pub enum Sensor {
    HasFlower,
    IsFacing(Dir),
    IsFlower(Rel),
    IsNet(Rel),
    IsWater(Rel),
    IsJeroo(Rel),
    IsClear(Rel),
}

impl Sensor {
    pub fn name(&self) -> &'static str {
        match self {
            Sensor::HasFlower => "hasFlower",
            Sensor::IsFacing(_) => "isFacing",
            Sensor::IsFlower(_) => "isFlower",
            Sensor::IsNet(_) => "isNet",
            Sensor::IsWater(_) => "isWater",
            Sensor::IsJeroo(_) => "isJeroo",
            Sensor::IsClear(_) => "isClear",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case", tag = "op")]
pub enum Cond {
    Not {
        inner: Box<Cond>,
    },
    And {
        left: Box<Cond>,
        right: Box<Cond>,
    },
    Or {
        left: Box<Cond>,
        right: Box<Cond>,
    },
    Sense {
        target: Target,
        sensor: Sensor,
        line: u32,
    },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Branch {
    pub cond: Cond,
    pub body: Vec<Stmt>,
    pub line: u32,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case", tag = "stmt")]
pub enum Stmt {
    Create {
        var: String,
        ctor: Ctor,
        line: u32,
    },
    Do {
        target: Target,
        action: Action,
        line: u32,
    },
    If {
        branches: Vec<Branch>,
        else_body: Option<Vec<Stmt>>,
        else_line: Option<u32>,
    },
    While {
        cond: Cond,
        body: Vec<Stmt>,
        line: u32,
    },
}

impl Stmt {
    pub fn line(&self) -> u32 {
        match self {
            Stmt::Create { line, .. } | Stmt::Do { line, .. } | Stmt::While { line, .. } => *line,
            Stmt::If { branches, .. } => branches[0].line,
        }
    }
}
