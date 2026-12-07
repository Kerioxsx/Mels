//! Request/reply functions behind the UI. The Tauri commands and the
//! `jeroo api` CLI (used by the browser dev server and UI tests) both call
//! these, so the UI sees identical data in the desktop app and in tests.

use crate::ast::{Program, Stmt};
use crate::error::CompileError;
use crate::interp::{run, RunOptions, RunResult};
use crate::trace::Event;
use crate::{jev, jsc};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MethodInfo {
    pub name: String,
    /// 1-based line of the `def`.
    pub line: u32,
    /// Statement lines in the body (headers of if/elif/else/while included).
    pub lines: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ParseReply {
    pub ok: bool,
    pub error: Option<CompileError>,
    /// The program in native, comment-free layout.
    pub native: Option<String>,
    pub methods: Vec<MethodInfo>,
    pub main_lines: usize,
    pub comment_lines: Vec<u32>,
    pub odd_indent_lines: Vec<u32>,
    pub uses_while: bool,
    pub uses_if: bool,
    /// The syntax tree, for the block editor.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ast: Option<Program>,
}

/// Count statement lines the way a student counts them: every statement,
/// plus each `elif` / `else` header.
pub fn stmt_lines(body: &[Stmt]) -> usize {
    body.iter()
        .map(|s| match s {
            Stmt::Create { .. } | Stmt::Do { .. } => 1,
            Stmt::While { body, .. } => 1 + stmt_lines(body),
            Stmt::If {
                branches,
                else_body,
                ..
            } => {
                branches
                    .iter()
                    .map(|b| 1 + stmt_lines(&b.body))
                    .sum::<usize>()
                    + else_body.as_ref().map_or(0, |e| 1 + stmt_lines(e))
            }
        })
        .sum()
}

fn uses(body: &[Stmt], want_while: bool) -> bool {
    body.iter().any(|s| match s {
        Stmt::While { body, .. } => want_while || uses(body, want_while),
        Stmt::If {
            branches,
            else_body,
            ..
        } => {
            !want_while
                || branches.iter().any(|b| uses(&b.body, want_while))
                || else_body.as_ref().is_some_and(|e| uses(e, want_while))
        }
        _ => false,
    })
}

fn all_bodies(p: &Program) -> impl Iterator<Item = &[Stmt]> {
    p.methods
        .iter()
        .map(|m| m.body.as_slice())
        .chain(std::iter::once(p.main.as_slice()))
}

pub fn parse_jsc(source: &str) -> ParseReply {
    match jsc::read(source) {
        Ok(p) => ParseReply {
            ok: true,
            error: None,
            native: Some(jsc::write(&p)),
            methods: p
                .methods
                .iter()
                .map(|m| MethodInfo {
                    name: m.name.clone(),
                    line: m.line,
                    lines: stmt_lines(&m.body),
                })
                .collect(),
            main_lines: stmt_lines(&p.main),
            comment_lines: p.comment_lines.clone(),
            odd_indent_lines: p.odd_indent_lines.clone(),
            uses_while: all_bodies(&p).any(|b| uses(b, true)),
            uses_if: all_bodies(&p).any(|b| uses(b, false)),
            ast: Some(p.clone()),
        },
        Err(e) => ParseReply {
            ok: false,
            error: Some(e),
            native: None,
            methods: vec![],
            main_lines: 0,
            comment_lines: vec![],
            odd_indent_lines: vec![],
            uses_while: false,
            uses_if: false,
            ast: None,
        },
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MapReply {
    pub ok: bool,
    pub error: Option<String>,
    /// 24 rows of `. N W F`.
    pub rows: Vec<String>,
}

pub fn parse_map(map: &str) -> MapReply {
    match jev::parse(map) {
        Ok(i) => MapReply {
            ok: true,
            error: None,
            rows: i.rows(),
        },
        Err(e) => MapReply {
            ok: false,
            error: Some(e.to_string()),
            rows: vec![],
        },
    }
}

/// Most trace steps the UI is sent. Past this, `line` events are dropped
/// (actions stay); past it again the trace is cut and `trace_note` says so.
pub const UI_TRACE_CAP: usize = 200_000;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SimReply {
    #[serde(flatten)]
    pub result: RunResult,
    pub trace_note: Option<String>,
    /// Set when the run failed and the same code with every Jeroo's row and
    /// column swapped finishes: the usual column-first mistake.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub swap_hint: Option<SwapHint>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SwapHint {
    pub message: String,
    /// The source with the swapped constructors, everything else untouched.
    pub fixed: String,
    /// `(line, old, new)` for each constructor changed.
    pub changes: Vec<(u32, String, String)>,
}

fn ctor_lines(body: &[Stmt], out: &mut Vec<(u32, i64, i64)>) {
    for s in body {
        match s {
            Stmt::Create { ctor, line, .. } => {
                use crate::ast::CtorForm::*;
                if matches!(
                    ctor.form,
                    RowCol | RowColDir | RowColFlowers | RowColDirFlowers
                ) && ctor.row != ctor.col
                {
                    out.push((*line, ctor.row, ctor.col));
                }
            }
            Stmt::If {
                branches,
                else_body,
                ..
            } => {
                for b in branches {
                    ctor_lines(&b.body, out);
                }
                if let Some(e) = else_body {
                    ctor_lines(e, out);
                }
            }
            Stmt::While { body, .. } => ctor_lines(body, out),
            _ => {}
        }
    }
}

/// Line, text before, text after.
type Change = (u32, String, String);

/// Swap the first two arguments of each `Jeroo(r, c` on the given lines.
fn swap_text(source: &str, ctors: &[(u32, i64, i64)]) -> Option<(String, Vec<Change>)> {
    let mut lines: Vec<String> = source.split('\n').map(String::from).collect();
    let mut changes = Vec::new();
    for &(line, r, c) in ctors {
        let l = lines.get_mut(line.checked_sub(1)? as usize)?;
        let at = l.find("Jeroo(")? + "Jeroo(".len();
        let rest = &l[at..];
        let comma = rest.find(',')?;
        let (a, tail) = rest.split_at(comma);
        let tail = &tail[1..];
        let end = tail.find([',', ')'])?;
        let (b, after) = tail.split_at(end);
        if a.trim().parse::<i64>().ok()? != r || b.trim().parse::<i64>().ok()? != c {
            return None;
        }
        let new = format!("{}{}, {}{}", &l[..at], c, r, after);
        let close = |s: &str| s.find(')').map(|i| s[..=i].to_string()).unwrap_or_default();
        let old_c = format!("Jeroo({}", close(rest));
        let new_c = format!("Jeroo({}", close(&new[at..]));
        changes.push((line, old_c.trim().to_string(), new_c.trim().to_string()));
        *l = new;
    }
    Some((lines.join("\n"), changes))
}

/// The swapped-coordinates hint for a failed run, if swapping fixes it.
pub fn swap_hint(
    source: &str,
    prog: &Program,
    island: &crate::island::Island,
    result: &RunResult,
) -> Option<SwapHint> {
    if result.ok() {
        return None;
    }
    let mut ctors = Vec::new();
    ctor_lines(&prog.main, &mut ctors);
    if ctors.is_empty() {
        return None;
    }
    let (fixed, changes) = swap_text(source, &ctors)?;
    let p2 = jsc::read(&fixed).ok()?;
    let r2 = run(&p2, island, RunOptions::default());
    if !r2.ok() {
        return None;
    }
    Some(SwapHint {
        message: "Jeroo(...) takes the row first, then the column. With the two numbers swapped this program runs without a problem.".into(),
        fixed,
        changes,
    })
}

pub fn run_sim(source: &str, map: &str) -> Result<SimReply, String> {
    let island = jev::parse(map).map_err(|e| format!("map: {e}"))?;
    let prog = jsc::read(source).map_err(|e| e.to_string())?;
    let mut result = run(&prog, &island, RunOptions::default());
    let mut trace_note = None;
    if result.trace.len() > UI_TRACE_CAP {
        result
            .trace
            .retain(|s| !matches!(s.event, Event::Line { .. }));
        trace_note = Some("long run: line highlighting is off for playback".to_string());
        if result.trace.len() > UI_TRACE_CAP {
            result.trace.truncate(UI_TRACE_CAP);
            trace_note = Some(format!(
                "long run: playback shows the first {UI_TRACE_CAP} actions; the final state is exact"
            ));
        }
    }
    let swap_hint = swap_hint(source, &prog, &island, &result);
    Ok(SimReply {
        result,
        trace_note,
        swap_hint,
    })
}

/// One simulation as `{"compile_error": …}`, `{"map_error": …}` or
/// `{"result": RunResult}`: the shape `jeroo batch` prints and the Python
/// engine's `sim.run` returns, so the two can be compared as JSON values.
pub fn envelope(code: &str, map: &str, opts: RunOptions) -> serde_json::Value {
    let island = match jev::parse(map) {
        Ok(i) => i,
        Err(e) => return serde_json::json!({ "map_error": e.to_string() }),
    };
    match jsc::read(code) {
        Err(e) => serde_json::json!({ "compile_error": e }),
        Ok(prog) => serde_json::json!({ "result": run(&prog, &island, opts) }),
    }
}

/// Dispatch by name, for `jeroo api <cmd>` and the browser dev server.
/// Args are a JSON object: `{source}`, `{map}` or `{source, map}`.
pub fn call(cmd: &str, args: &serde_json::Value) -> Result<serde_json::Value, String> {
    let s = |k: &str| {
        args.get(k)
            .and_then(|v| v.as_str())
            .ok_or_else(|| format!("missing string argument `{k}`"))
    };
    let v = match cmd {
        "parse_jsc" => serde_json::to_value(parse_jsc(s("source")?)),
        "parse_map" => serde_json::to_value(parse_map(s("map")?)),
        "run_sim" => serde_json::to_value(run_sim(s("source")?, s("map")?)?),
        "core_info" => Ok(serde_json::json!({ "version": env!("CARGO_PKG_VERSION") })),
        _ => return Err(format!("unknown api command `{cmd}`")),
    };
    v.map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn counts_lines_and_constructs() {
        let r = parse_jsc(
            "@PYTHON\ndef a(self):\n    if self.isNet(AHEAD):\n        self.turn(LEFT)\n    else:\n        self.hop()\n@@\nx = Jeroo()\nx.a()\n",
        );
        assert!(r.ok);
        assert_eq!(r.methods[0].lines, 4);
        assert_eq!(r.main_lines, 2);
        assert!(r.uses_if && !r.uses_while);
        let bad = parse_jsc("@@\nx.hop()\n");
        assert!(!bad.ok && bad.error.is_some());
    }

    #[test]
    fn map_reply() {
        let rows = ".".repeat(24) + "\n";
        assert!(parse_map(&rows.repeat(24)).ok);
        assert!(!parse_map("..").ok);
    }

    #[test]
    fn long_runs_are_capped() {
        let map = (".".repeat(24) + "\n").repeat(24);
        let src = "@PYTHON\ndef s(self):\n    while self.isClear(AHEAD):\n        self.turn(LEFT)\n@@\nj = Jeroo(5, 5)\nj.s()\n";
        let r = run_sim(src, &map).unwrap();
        assert!(r.result.trace.len() <= UI_TRACE_CAP);
        assert!(r.trace_note.is_some());
        let v = call("run_sim", &serde_json::json!({"source": src, "map": map})).unwrap();
        assert_eq!(v["outcome"]["kind"], "step_limit");
        assert!(call("nope", &serde_json::json!({})).is_err());
    }

    #[test]
    fn swapped_constructor_gets_a_hint() {
        // Water everywhere except row 10; a Jeroo written column-first,
        // Jeroo(0, 10), starts in water.
        let mut map = String::new();
        for r in 0..24 {
            map += &(if r == 10 {
                ".".repeat(24)
            } else {
                "W".repeat(24)
            });
            map += "\n";
        }
        let src = "@@\nleft = Jeroo(0, 10, EAST, 13)  \nleft.hop(3)\n";
        let r = run_sim(src, &map).unwrap();
        assert!(!r.result.ok());
        let h = r.swap_hint.expect("hint");
        assert!(h.fixed.contains("left = Jeroo(10, 0, EAST, 13)  "));
        assert_eq!(
            h.changes,
            vec![(
                2,
                "Jeroo(0, 10, EAST, 13)".into(),
                "Jeroo(10, 0, EAST, 13)".into()
            )]
        );
        // A correct program gets no hint.
        let ok = "@@\nleft = Jeroo(10, 0, EAST, 13)\nleft.hop(3)\n";
        assert!(run_sim(ok, &map).unwrap().swap_hint.is_none());
    }

    #[test]
    fn uploaded_beautify_gets_the_swap_hint() {
        let dir = concat!(env!("CARGO_MANIFEST_DIR"), "/tests/fixtures/");
        let src = std::fs::read_to_string(format!("{dir}Beautify_def_main.jsc")).unwrap();
        let map = std::fs::read_to_string(format!("{dir}Beautify.jev")).unwrap();
        let h = run_sim(&src, &map).unwrap().swap_hint.expect("hint");
        assert_eq!(h.changes.len(), 4);
        assert!(h.fixed.contains("left = Jeroo(10, 0, EAST, 13)"));
        assert!(h.fixed.contains("# 6 flowers"), "comments kept");
    }
}
