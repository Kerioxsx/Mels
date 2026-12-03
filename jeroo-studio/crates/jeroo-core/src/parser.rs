//! Recursive-descent parser for `.jsc` programs.
//!
//! Accepts the native layout (`@PYTHON` / methods / `@@` / main section),
//! a `def main():` wrapper, or methods followed by bare top-level statements.

use crate::ast::*;
use crate::error::{CompileError, Span};
use crate::island::{Dir, Rel};
use crate::lexer::{lex, Tok, Token};
use std::collections::{HashMap, HashSet};

pub const MAX_JEROOS: usize = 4;

const ACTIONS: &[&str] = &["hop", "turn", "pick", "plant", "toss", "give"];
const SENSORS: &[&str] = &[
    "hasFlower",
    "isFacing",
    "isFlower",
    "isNet",
    "isWater",
    "isJeroo",
    "isClear",
];
const KEYWORDS: &[&str] = &[
    "def", "if", "elif", "else", "while", "not", "and", "or", "self", "Jeroo",
];

pub fn parse(src: &str) -> Result<Program, CompileError> {
    let (tokens, info) = lex(src)?;
    let mut p = Parser {
        toks: tokens,
        pos: 0,
    };
    let mut prog = p.program()?;
    prog.comment_lines = info.comment_lines;
    prog.odd_indent_lines = info
        .indent_widths
        .iter()
        .filter(|(_, w)| *w != 4)
        .map(|(l, _)| *l)
        .collect();
    check(&prog)?;
    Ok(prog)
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Ctx {
    Method,
    Main,
}

enum RawArg {
    Int(i64),
    Name(String),
}

struct Parser {
    toks: Vec<Token>,
    pos: usize,
}

impl Parser {
    fn peek(&self) -> &Tok {
        &self.toks[self.pos].tok
    }
    fn peek_at(&self, n: usize) -> &Tok {
        let i = (self.pos + n).min(self.toks.len() - 1);
        &self.toks[i].tok
    }
    fn span(&self) -> Span {
        self.toks[self.pos].span
    }
    fn bump(&mut self) -> Token {
        let t = self.toks[self.pos].clone();
        if self.pos < self.toks.len() - 1 {
            self.pos += 1;
        }
        t
    }
    fn is_name(&self, s: &str) -> bool {
        matches!(self.peek(), Tok::Name(n) if n == s)
    }
    fn err<T>(&self, msg: impl Into<String>) -> Result<T, CompileError> {
        Err(CompileError::new(self.span(), msg))
    }
    fn expect(&mut self, want: Tok, what: &str) -> Result<Token, CompileError> {
        if *self.peek() == want {
            Ok(self.bump())
        } else {
            self.err(format!(
                "expected {what} but found {}",
                self.peek().describe()
            ))
        }
    }
    fn name(&mut self, what: &str) -> Result<(String, Span), CompileError> {
        match self.peek().clone() {
            Tok::Name(n) => {
                let s = self.span();
                self.bump();
                Ok((n, s))
            }
            t => self.err(format!("expected {what} but found {}", t.describe())),
        }
    }
    fn skip_newlines(&mut self) {
        while *self.peek() == Tok::Newline {
            self.bump();
        }
    }

    fn program(&mut self) -> Result<Program, CompileError> {
        self.skip_newlines();
        if *self.peek() == Tok::AtPython {
            self.bump();
            self.skip_newlines();
            let mut methods = Vec::new();
            while self.is_name("def") {
                methods.push(self.def(false)?);
                self.skip_newlines();
            }
            match self.peek() {
                Tok::AtAt => {
                    self.bump();
                }
                Tok::Eof => {
                    return self.err("missing `@@` line between the methods and the main section")
                }
                t => {
                    return self.err(format!(
                        "only method definitions may appear between `@PYTHON` and `@@`, found {}",
                        t.describe()
                    ))
                }
            }
            let main = self.stmts_until_eof(Ctx::Main)?;
            return Ok(Program {
                methods,
                main,
                layout: Layout::Native,
                comment_lines: vec![],
                odd_indent_lines: vec![],
            });
        }
        if *self.peek() == Tok::AtAt {
            self.bump();
            let main = self.stmts_until_eof(Ctx::Main)?;
            return Ok(Program {
                methods: vec![],
                main,
                layout: Layout::Native,
                comment_lines: vec![],
                odd_indent_lines: vec![],
            });
        }

        // Non-native: defs (one may be `def main():`) and/or bare statements.
        let mut methods = Vec::new();
        let mut def_main: Option<Vec<Stmt>> = None;
        let mut bare = Vec::new();
        loop {
            self.skip_newlines();
            match self.peek().clone() {
                Tok::Eof => break,
                Tok::AtAt | Tok::AtPython => {
                    return self
                        .err("`@PYTHON` must be the first line and `@@` must follow the methods")
                }
                Tok::Name(n) if n == "def" => {
                    if matches!(self.peek_at(1), Tok::Name(m) if m == "main")
                        && *self.peek_at(3) == Tok::RParen
                    {
                        let line = self.span().line;
                        if def_main.is_some() {
                            return self.err("`main` is defined twice");
                        }
                        self.bump();
                        self.bump();
                        self.expect(Tok::LParen, "`(`")?;
                        self.expect(Tok::RParen, "`)`")?;
                        self.expect(Tok::Colon, "a colon after `def main()`")?;
                        let body = self.block(Ctx::Main, line)?;
                        def_main = Some(body);
                    } else {
                        methods.push(self.def(false)?);
                    }
                }
                Tok::Name(n) if n == "main" && *self.peek_at(1) == Tok::LParen => {
                    // A Python-style `main()` call at the bottom of a def-main file.
                    self.bump();
                    self.expect(Tok::LParen, "`(`")?;
                    self.expect(Tok::RParen, "`)`")?;
                    self.expect(Tok::Newline, "end of line")?;
                }
                _ => bare.push(self.stmt(Ctx::Main)?),
            }
        }
        let (main, layout) = match def_main {
            Some(body) => {
                if !bare.is_empty() {
                    return Err(CompileError::new(
                        Span::new(bare[0].line(), 1),
                        "statements outside `def main()`; move them into main",
                    ));
                }
                (body, Layout::DefMain)
            }
            None => (bare, Layout::Bare),
        };
        Ok(Program {
            methods,
            main,
            layout,
            comment_lines: vec![],
            odd_indent_lines: vec![],
        })
    }

    fn def(&mut self, _allow_main: bool) -> Result<Method, CompileError> {
        let line = self.span().line;
        self.bump(); // def
        let (name, nspan) = self.name("a method name after `def`")?;
        if ACTIONS.contains(&name.as_str())
            || SENSORS.contains(&name.as_str())
            || KEYWORDS.contains(&name.as_str())
        {
            return Err(CompileError::new(
                nspan,
                format!("`{name}` is a built-in name and cannot be used for a method"),
            ));
        }
        self.expect(Tok::LParen, "`(` after the method name")?;
        if !self.is_name("self") {
            return self.err(format!(
                "method `{name}` must take exactly one parameter, `self`: def {name}(self):"
            ));
        }
        self.bump();
        if *self.peek() != Tok::RParen {
            return self.err(format!(
                "method `{name}` must take exactly one parameter, `self`: def {name}(self):"
            ));
        }
        self.bump();
        if *self.peek() != Tok::Colon {
            return self.err(format!("missing colon after `def {name}(self)`"));
        }
        self.bump();
        let body = self.block(Ctx::Method, line)?;
        Ok(Method { name, line, body })
    }

    fn block(&mut self, ctx: Ctx, header_line: u32) -> Result<Vec<Stmt>, CompileError> {
        if *self.peek() != Tok::Newline {
            return self.err("put the body on the next line, indented four spaces");
        }
        self.bump();
        if *self.peek() != Tok::Indent {
            return Err(CompileError::new(
                Span::new(header_line, 1),
                format!("expected an indented block after line {header_line}"),
            ));
        }
        self.bump();
        let mut body = Vec::new();
        while !matches!(self.peek(), Tok::Dedent | Tok::Eof) {
            body.push(self.stmt(ctx)?);
            self.skip_newlines();
        }
        if *self.peek() == Tok::Dedent {
            self.bump();
        }
        Ok(body)
    }

    fn stmts_until_eof(&mut self, ctx: Ctx) -> Result<Vec<Stmt>, CompileError> {
        let mut v = Vec::new();
        loop {
            self.skip_newlines();
            match self.peek() {
                Tok::Eof => break,
                Tok::Indent => return self.err("unexpected indentation in the main section"),
                Tok::Name(n) if n == "def" => {
                    return self.err("methods must be defined above the `@@` line")
                }
                _ => v.push(self.stmt(ctx)?),
            }
        }
        Ok(v)
    }

    fn stmt(&mut self, ctx: Ctx) -> Result<Stmt, CompileError> {
        let span = self.span();
        let Tok::Name(word) = self.peek().clone() else {
            return self.err(format!(
                "expected a statement but found {}",
                self.peek().describe()
            ));
        };
        match word.as_str() {
            "if" => self.if_stmt(ctx),
            "while" => {
                self.bump();
                let cond = self.cond(ctx)?;
                if *self.peek() != Tok::Colon {
                    return self.err("missing colon after `while` condition");
                }
                self.bump();
                let body = self.block(ctx, span.line)?;
                Ok(Stmt::While {
                    cond,
                    body,
                    line: span.line,
                })
            }
            "elif" => self.err("`elif` without a matching `if`"),
            "else" => self.err("`else` without a matching `if`"),
            "def" => self.err("methods cannot be defined inside another block"),
            "for" => self.err("`for` loops are not part of Jeroo; use `while`"),
            "return" | "pass" | "break" | "continue" | "import" | "print" => {
                self.err(format!("`{word}` is not part of the Jeroo language"))
            }
            "self" => {
                if ctx == Ctx::Main {
                    return self.err(
                        "`self` can only be used inside a method; call methods on a Jeroo by name",
                    );
                }
                self.bump();
                let action = self.call_tail()?;
                self.end_line()?;
                Ok(Stmt::Do {
                    target: Target::SelfRef,
                    action,
                    line: span.line,
                })
            }
            _ => {
                if *self.peek_at(1) == Tok::Assign {
                    if ctx == Ctx::Method {
                        return self.err(
                            "Jeroos can only be created in the main section, not inside a method",
                        );
                    }
                    self.bump();
                    self.bump();
                    let ctor = self.ctor()?;
                    self.end_line()?;
                    return Ok(Stmt::Create {
                        var: word,
                        ctor,
                        line: span.line,
                    });
                }
                if *self.peek_at(1) == Tok::Dot {
                    if ctx == Ctx::Method {
                        return self
                            .err(format!("inside a method, use `self.` instead of `{word}.`"));
                    }
                    self.bump();
                    let action = self.call_tail()?;
                    self.end_line()?;
                    return Ok(Stmt::Do {
                        target: Target::Var(word),
                        action,
                        line: span.line,
                    });
                }
                if *self.peek_at(1) == Tok::LParen {
                    let hint = if ctx == Ctx::Method {
                        "self"
                    } else {
                        "jerooName"
                    };
                    return self.err(format!(
                        "`{word}()` must be called on a Jeroo, like `{hint}.{word}()`"
                    ));
                }
                self.err(format!(
                    "unexpected {} at the start of a statement",
                    Tok::Name(word).describe()
                ))
            }
        }
    }

    fn end_line(&mut self) -> Result<(), CompileError> {
        match self.peek() {
            Tok::Newline | Tok::Eof => {
                if *self.peek() == Tok::Newline {
                    self.bump();
                }
                Ok(())
            }
            t => self.err(format!("expected end of line but found {}", t.describe())),
        }
    }

    fn if_stmt(&mut self, ctx: Ctx) -> Result<Stmt, CompileError> {
        let mut branches = Vec::new();
        let line = self.span().line;
        self.bump(); // if
        let cond = self.cond(ctx)?;
        if *self.peek() != Tok::Colon {
            return self.err("missing colon after `if` condition");
        }
        self.bump();
        let body = self.block(ctx, line)?;
        branches.push(Branch { cond, body, line });
        let mut else_body = None;
        let mut else_line = None;
        loop {
            self.skip_newlines();
            if self.is_name("elif") {
                let line = self.span().line;
                self.bump();
                let cond = self.cond(ctx)?;
                if *self.peek() != Tok::Colon {
                    return self.err("missing colon after `elif` condition");
                }
                self.bump();
                let body = self.block(ctx, line)?;
                branches.push(Branch { cond, body, line });
            } else if self.is_name("else") {
                let line = self.span().line;
                self.bump();
                if *self.peek() != Tok::Colon {
                    return self.err("missing colon after `else`");
                }
                self.bump();
                else_body = Some(self.block(ctx, line)?);
                else_line = Some(line);
                break;
            } else {
                break;
            }
        }
        Ok(Stmt::If {
            branches,
            else_body,
            else_line,
        })
    }

    fn args(&mut self) -> Result<Vec<(RawArg, Span)>, CompileError> {
        self.expect(Tok::LParen, "`(`")?;
        let mut v = Vec::new();
        if *self.peek() == Tok::RParen {
            self.bump();
            return Ok(v);
        }
        loop {
            let s = self.span();
            match self.peek().clone() {
                Tok::Int(i) => {
                    self.bump();
                    v.push((RawArg::Int(i), s));
                }
                Tok::Name(n) => {
                    self.bump();
                    v.push((RawArg::Name(n), s));
                }
                t => return self.err(format!("expected an argument but found {}", t.describe())),
            }
            match self.peek() {
                Tok::Comma => {
                    self.bump();
                }
                Tok::RParen => {
                    self.bump();
                    break;
                }
                t => return self.err(format!("expected `,` or `)` but found {}", t.describe())),
            }
        }
        Ok(v)
    }

    fn ctor(&mut self) -> Result<Ctor, CompileError> {
        if !self.is_name("Jeroo") {
            return self
                .err("only Jeroos can be created: name = Jeroo(row, column, DIRECTION, flowers)");
        }
        let span = self.span();
        self.bump();
        let args = self.args()?;
        let num = |a: &(RawArg, Span), what: &str| -> Result<i64, CompileError> {
            match &a.0 {
                RawArg::Int(i) => Ok(*i),
                RawArg::Name(n) => Err(CompileError::new(
                    a.1,
                    format!("expected {what} (a number) but found `{n}`"),
                )),
            }
        };
        let dir = |a: &(RawArg, Span)| -> Result<Dir, CompileError> {
            match &a.0 {
                RawArg::Name(n) => Dir::from_name(n).ok_or_else(|| {
                    CompileError::new(
                        a.1,
                        format!("`{n}` is not a direction; use NORTH, EAST, SOUTH or WEST"),
                    )
                }),
                RawArg::Int(i) => Err(CompileError::new(
                    a.1,
                    format!("expected a direction but found `{i}`"),
                )),
            }
        };
        let mut c = Ctor {
            row: 0,
            col: 0,
            dir: Dir::East,
            flowers: 0,
            form: CtorForm::Empty,
        };
        match args.len() {
            0 => {}
            1 => {
                c.flowers = num(&args[0], "a flower count")?;
                c.form = CtorForm::Flowers;
            }
            2 => {
                c.row = num(&args[0], "a row")?;
                c.col = num(&args[1], "a column")?;
                c.form = CtorForm::RowCol;
            }
            3 => {
                c.row = num(&args[0], "a row")?;
                c.col = num(&args[1], "a column")?;
                match &args[2].0 {
                    RawArg::Name(_) => {
                        c.dir = dir(&args[2])?;
                        c.form = CtorForm::RowColDir;
                    }
                    RawArg::Int(i) => {
                        c.flowers = *i;
                        c.form = CtorForm::RowColFlowers;
                    }
                }
            }
            4 => {
                c.row = num(&args[0], "a row")?;
                c.col = num(&args[1], "a column")?;
                c.dir = dir(&args[2])?;
                c.flowers = num(&args[3], "a flower count")?;
                c.form = CtorForm::RowColDirFlowers;
            }
            _ => {
                return Err(CompileError::new(
                    span,
                    "Jeroo() takes at most four arguments: row, column, direction, flowers",
                ))
            }
        }
        Ok(c)
    }

    /// After the target: `.name(args)` for an action or user method.
    fn call_tail(&mut self) -> Result<Action, CompileError> {
        self.expect(Tok::Dot, "`.`")?;
        let (name, nspan) = self.name("a method name")?;
        if SENSORS.contains(&name.as_str()) {
            return Err(CompileError::new(
                nspan,
                format!("`{name}()` is a condition; use it in an `if` or `while`"),
            ));
        }
        let args = self.args()?;
        let rel = |what: &str, allowed: &[Rel]| -> Result<Rel, CompileError> {
            if args.len() != 1 {
                return Err(CompileError::new(
                    nspan,
                    format!("`{name}()` needs one argument: {what}"),
                ));
            }
            match &args[0].0 {
                RawArg::Name(n) => match Rel::from_name(n) {
                    Some(r) if allowed.contains(&r) => Ok(r),
                    _ => Err(CompileError::new(
                        args[0].1,
                        format!("`{name}()` takes {what}, not `{n}`"),
                    )),
                },
                RawArg::Int(i) => Err(CompileError::new(
                    args[0].1,
                    format!("`{name}()` takes {what}, not `{i}`"),
                )),
            }
        };
        let none = |a: Action| -> Result<Action, CompileError> {
            if args.is_empty() {
                Ok(a)
            } else {
                Err(CompileError::new(
                    nspan,
                    format!("`{name}()` takes no arguments"),
                ))
            }
        };
        match name.as_str() {
            "hop" => match args.as_slice() {
                [] => Ok(Action::Hop { n: None }),
                [(RawArg::Int(n), s)] => {
                    if *n < 1 {
                        Err(CompileError::new(*s, "hop(n) needs a positive number"))
                    } else {
                        Ok(Action::Hop { n: Some(*n) })
                    }
                }
                _ => Err(CompileError::new(
                    nspan,
                    "hop() takes nothing or one positive number",
                )),
            },
            "turn" => Ok(Action::Turn {
                dir: rel("LEFT or RIGHT", &[Rel::Left, Rel::Right])?,
            }),
            "pick" => none(Action::Pick),
            "plant" => none(Action::Plant),
            "toss" => none(Action::Toss),
            "give" => Ok(Action::Give {
                dir: rel("LEFT, RIGHT or AHEAD", &[Rel::Left, Rel::Right, Rel::Ahead])?,
            }),
            _ => none(Action::Call {
                method: name.clone(),
            }),
        }
    }

    fn cond(&mut self, ctx: Ctx) -> Result<Cond, CompileError> {
        let mut left = self.cond_and(ctx)?;
        while self.is_name("or") {
            self.bump();
            let right = self.cond_and(ctx)?;
            left = Cond::Or {
                left: Box::new(left),
                right: Box::new(right),
            };
        }
        Ok(left)
    }

    fn cond_and(&mut self, ctx: Ctx) -> Result<Cond, CompileError> {
        let mut left = self.cond_not(ctx)?;
        while self.is_name("and") {
            self.bump();
            let right = self.cond_not(ctx)?;
            left = Cond::And {
                left: Box::new(left),
                right: Box::new(right),
            };
        }
        Ok(left)
    }

    fn cond_not(&mut self, ctx: Ctx) -> Result<Cond, CompileError> {
        if self.is_name("not") {
            self.bump();
            let inner = self.cond_not(ctx)?;
            return Ok(Cond::Not {
                inner: Box::new(inner),
            });
        }
        if *self.peek() == Tok::LParen {
            self.bump();
            let c = self.cond(ctx)?;
            self.expect(Tok::RParen, "`)`")?;
            return Ok(c);
        }
        self.sense(ctx)
    }

    fn sense(&mut self, ctx: Ctx) -> Result<Cond, CompileError> {
        let (tname, tspan) = self.name("a condition such as self.isClear(AHEAD)")?;
        let target = if tname == "self" {
            if ctx == Ctx::Main {
                return Err(CompileError::new(
                    tspan,
                    "`self` can only be used inside a method",
                ));
            }
            Target::SelfRef
        } else {
            if ctx == Ctx::Method {
                return Err(CompileError::new(
                    tspan,
                    format!("inside a method, use `self.` instead of `{tname}.`"),
                ));
            }
            if KEYWORDS.contains(&tname.as_str()) || tname == "True" || tname == "False" {
                return Err(CompileError::new(
                    tspan,
                    format!("expected a condition such as self.isClear(AHEAD), found `{tname}`"),
                ));
            }
            Target::Var(tname)
        };
        self.expect(Tok::Dot, "`.`")?;
        let (name, nspan) = self.name("a sensor name")?;
        if ACTIONS.contains(&name.as_str()) {
            return Err(CompileError::new(
                nspan,
                format!("`{name}()` is an action, not a condition"),
            ));
        }
        let args = self.args()?;
        let one = |allowed: &[&str]| -> Result<String, CompileError> {
            match args.as_slice() {
                [(RawArg::Name(n), s)] => {
                    if allowed.contains(&n.as_str()) {
                        Ok(n.clone())
                    } else {
                        Err(CompileError::new(
                            *s,
                            format!("`{name}()` takes {}, not `{n}`", allowed.join(", ")),
                        ))
                    }
                }
                _ => Err(CompileError::new(
                    nspan,
                    format!("`{name}()` needs one argument: {}", allowed.join(", ")),
                )),
            }
        };
        let rels = ["AHEAD", "LEFT", "RIGHT"];
        let rel_of = |s: String| Rel::from_name(&s).unwrap();
        let sensor = match name.as_str() {
            "hasFlower" => {
                if !args.is_empty() {
                    return Err(CompileError::new(nspan, "`hasFlower()` takes no arguments"));
                }
                Sensor::HasFlower
            }
            "isFacing" => Sensor::IsFacing(
                Dir::from_name(&one(&["NORTH", "EAST", "SOUTH", "WEST"])?).unwrap(),
            ),
            "isFlower" => Sensor::IsFlower(rel_of(one(&["AHEAD", "LEFT", "RIGHT", "HERE"])?)),
            "isNet" => Sensor::IsNet(rel_of(one(&rels)?)),
            "isWater" => Sensor::IsWater(rel_of(one(&rels)?)),
            "isJeroo" => Sensor::IsJeroo(rel_of(one(&rels)?)),
            "isClear" => Sensor::IsClear(rel_of(one(&rels)?)),
            _ => {
                return Err(CompileError::new(
                    nspan,
                    format!("`{name}` is not a sensor"),
                ))
            }
        };
        Ok(Cond::Sense {
            target,
            sensor,
            line: tspan.line,
        })
    }
}

/// Static checks: methods exist, Jeroo names are declared before use,
/// at most four Jeroos, no duplicate names.
fn check(prog: &Program) -> Result<(), CompileError> {
    let mut names: HashMap<&str, u32> = HashMap::new();
    for m in &prog.methods {
        if let Some(prev) = names.insert(&m.name, m.line) {
            return Err(CompileError::new(
                Span::new(m.line, 1),
                format!("method `{}` is already defined on line {prev}", m.name),
            ));
        }
    }
    for m in &prog.methods {
        check_calls(&m.body, &names)?;
    }
    check_calls(&prog.main, &names)?;

    let mut declared: HashSet<String> = HashSet::new();
    let mut creates = 0usize;
    check_main(&prog.main, &mut declared, &mut creates, 0)?;
    Ok(())
}

fn check_calls(body: &[Stmt], methods: &HashMap<&str, u32>) -> Result<(), CompileError> {
    for s in body {
        match s {
            Stmt::Do {
                action: Action::Call { method },
                line,
                ..
            } => {
                if !methods.contains_key(method.as_str()) {
                    return Err(CompileError::new(
                        Span::new(*line, 1),
                        format!("method `{method}` is not defined"),
                    ));
                }
            }
            Stmt::If {
                branches,
                else_body,
                ..
            } => {
                for b in branches {
                    check_calls(&b.body, methods)?;
                }
                if let Some(e) = else_body {
                    check_calls(e, methods)?;
                }
            }
            Stmt::While { body, .. } => check_calls(body, methods)?,
            _ => {}
        }
    }
    Ok(())
}

fn check_cond_vars(c: &Cond, declared: &HashSet<String>) -> Result<(), CompileError> {
    match c {
        Cond::Not { inner } => check_cond_vars(inner, declared),
        Cond::And { left, right } | Cond::Or { left, right } => {
            check_cond_vars(left, declared)?;
            check_cond_vars(right, declared)
        }
        Cond::Sense {
            target: Target::Var(v),
            line,
            ..
        } => {
            if declared.contains(v) {
                Ok(())
            } else {
                Err(CompileError::new(
                    Span::new(*line, 1),
                    format!("`{v}` is not a Jeroo; create it first with {v} = Jeroo(...)"),
                ))
            }
        }
        Cond::Sense { .. } => Ok(()),
    }
}

fn check_main(
    body: &[Stmt],
    declared: &mut HashSet<String>,
    creates: &mut usize,
    depth: usize,
) -> Result<(), CompileError> {
    for s in body {
        match s {
            Stmt::Create { var, line, .. } => {
                if depth > 0 {
                    return Err(CompileError::new(Span::new(*line, 1), "create Jeroos at the top level of the main section, not inside if or while"));
                }
                if KEYWORDS.contains(&var.as_str())
                    || ACTIONS.contains(&var.as_str())
                    || SENSORS.contains(&var.as_str())
                {
                    return Err(CompileError::new(
                        Span::new(*line, 1),
                        format!("`{var}` is a reserved name"),
                    ));
                }
                if !declared.insert(var.clone()) {
                    return Err(CompileError::new(
                        Span::new(*line, 1),
                        format!("Jeroo `{var}` is already created"),
                    ));
                }
                *creates += 1;
                if *creates > MAX_JEROOS {
                    return Err(CompileError::new(
                        Span::new(*line, 1),
                        format!("at most {MAX_JEROOS} Jeroos are allowed on an island"),
                    ));
                }
            }
            Stmt::Do {
                target: Target::Var(v),
                line,
                ..
            } => {
                if !declared.contains(v) {
                    return Err(CompileError::new(
                        Span::new(*line, 1),
                        format!("`{v}` is not a Jeroo; create it first with {v} = Jeroo(...)"),
                    ));
                }
            }
            Stmt::Do { .. } => {}
            Stmt::If {
                branches,
                else_body,
                ..
            } => {
                for b in branches {
                    check_cond_vars(&b.cond, declared)?;
                    check_main(&b.body, declared, creates, depth + 1)?;
                }
                if let Some(e) = else_body {
                    check_main(e, declared, creates, depth + 1)?;
                }
            }
            Stmt::While { cond, body, .. } => {
                check_cond_vars(cond, declared)?;
                check_main(body, declared, creates, depth + 1)?;
            }
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn native_layout() {
        let p = parse("@PYTHON\ndef a(self):\n    self.hop(2)\n    self.turn(LEFT)\n@@\nx = Jeroo(1, 2, NORTH, 3)\nx.a()\n").unwrap();
        assert_eq!(p.layout, Layout::Native);
        assert_eq!(p.methods.len(), 1);
        assert_eq!(p.main.len(), 2);
        match &p.main[0] {
            Stmt::Create { ctor, .. } => {
                assert_eq!(
                    (ctor.row, ctor.col, ctor.dir, ctor.flowers),
                    (1, 2, Dir::North, 3)
                );
            }
            _ => panic!(),
        }
    }

    #[test]
    fn ctor_forms() {
        let f = |s: &str| match &parse(&format!("@@\nx = {s}\n")).unwrap().main[0] {
            Stmt::Create { ctor, .. } => *ctor,
            _ => panic!(),
        };
        assert_eq!(f("Jeroo()").form, CtorForm::Empty);
        assert_eq!(f("Jeroo(5)").flowers, 5);
        let c = f("Jeroo(3, 4)");
        assert_eq!((c.row, c.col, c.dir, c.flowers), (3, 4, Dir::East, 0));
        assert_eq!(f("Jeroo(3, 4, WEST)").dir, Dir::West);
        assert_eq!(f("Jeroo(3, 4, 7)").flowers, 7);
    }

    #[test]
    fn friendly_errors() {
        let e =
            parse("@PYTHON\ndef a(self):\n    while self.isClear(AHEAD)\n        self.hop()\n@@\n")
                .unwrap_err();
        assert_eq!(
            e.to_string(),
            "line 3: missing colon after `while` condition"
        );
        let e = parse("@PYTHON\ndef a(self):\n    self.fly()\n@@\n").unwrap_err();
        assert!(e.message.contains("`fly` is not defined"));
        let e = parse("@@\nx.hop()\n").unwrap_err();
        assert!(e.message.contains("not a Jeroo"));
        let e = parse("@@\na = Jeroo()\nb = Jeroo()\nc = Jeroo()\nd = Jeroo()\ne = Jeroo()\n")
            .unwrap_err();
        assert!(e.message.contains("at most 4"));
        let e = parse("@PYTHON\ndef a(self):\n    self.isNet(HERE)\n@@\n").unwrap_err();
        assert!(e.message.contains("condition"));
        let e = parse("@PYTHON\ndef a(self):\n    if self.isNet(HERE):\n        self.hop()\n@@\n")
            .unwrap_err();
        assert!(e.message.contains("not `HERE`"));
    }

    #[test]
    fn def_main_layout() {
        let p =
            parse("def main():\n    x = Jeroo()\n    x.go()\n\ndef go(self):\n    self.hop()\n")
                .unwrap();
        assert_eq!(p.layout, Layout::DefMain);
        assert_eq!(p.main.len(), 2);
    }

    #[test]
    fn precedence_not_and_or() {
        let p = parse("@PYTHON\ndef a(self):\n    while not self.isNet(AHEAD) and self.isClear(LEFT) or self.hasFlower():\n        self.hop()\n@@\n").unwrap();
        let Stmt::While { cond, .. } = &p.methods[0].body[0] else {
            panic!()
        };
        let Cond::Or { left, .. } = cond else {
            panic!("or should be outermost")
        };
        let Cond::And { left: l2, .. } = &**left else {
            panic!("and binds tighter")
        };
        assert!(matches!(**l2, Cond::Not { .. }));
    }
}
