//! `jeroo` command-line tool over jeroo-core.
//!
//!   jeroo run   <code.jsc> <map.jev> [--json] [--trace] [--max-lines N]
//!   jeroo check <code.jsc>             parse and report errors
//!   jeroo fmt   <code.jsc> [-o out]    rewrite in native, comment-free layout
//!   jeroo map   <map.jev>              validate a map and print it
//!   jeroo batch                        JSONL cases on stdin, JSONL results on stdout
//!                                      (used by tools/diff_sims.py)
//!   jeroo solve <inputs...> [-o dir]   plan code from the pictures and rules
//!   jeroo api <cmd>                    JSON args on stdin, JSON reply on stdout
//!                                      (the UI's browser dev server uses this)

use jeroo_core::interp::{run, Outcome, RunOptions};
use jeroo_core::{jev, jsc};
use std::process::ExitCode;

const USAGE: &str = "usage:
  jeroo run   <code.jsc> <map.jev> [--json] [--trace] [--max-lines N]
  jeroo check <code.jsc>
  jeroo fmt   <code.jsc> [-o <out.jsc>]
  jeroo map   <map.jev>
  jeroo batch [--max-lines N] [--trace]   JSONL cases on stdin -> JSONL results
  jeroo api   <command>                  JSON args on stdin, JSON reply on stdout
              (parse_jsc parse_map run_sim core_info import_files verify_assignment
               plan_export export_zip export_jsc save_project read_rules read_figures solve
               pdf_page assist_status assist_settings assist_set_key assist_clear_key
               assist_preview assist_run assist_accept)
  jeroo export <inputs...> -o <out.zip> [--force]
              build the assignments zip from zips, projects, PDFs, maps, code and folders;
              refused unless every assignment verifies (--force writes it anyway)
  jeroo solve <inputs...> [-o <dir>]
              plan each assignment's code from its island pictures and rules, check it
              with both simulators, print it (and write <dir>/<name>.jsc)";

fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().skip(1).collect();
    match real_main(&args) {
        Ok(code) => code,
        Err(msg) => {
            eprintln!("{msg}");
            ExitCode::from(2)
        }
    }
}

fn read(path: &str) -> Result<String, String> {
    std::fs::read_to_string(path).map_err(|e| format!("{path}: {e}"))
}

fn real_main(args: &[String]) -> Result<ExitCode, String> {
    let cmd = args.first().map(String::as_str).ok_or(USAGE)?;
    let mut pos: Vec<&str> = Vec::new();
    let (mut json, mut trace, mut max_lines, mut out) = (false, false, None, None);
    let mut force = false;
    let mut it = args[1..].iter();
    while let Some(a) = it.next() {
        match a.as_str() {
            "--json" => json = true,
            "--trace" => trace = true,
            "--force" => force = true,
            "--max-lines" => {
                let v = it.next().ok_or("--max-lines needs a number")?;
                max_lines = Some(
                    v.parse::<u64>()
                        .map_err(|_| format!("bad --max-lines value {v:?}"))?,
                );
            }
            "-o" => out = Some(it.next().ok_or("-o needs a path")?.clone()),
            "-h" | "--help" => {
                println!("{USAGE}");
                return Ok(ExitCode::SUCCESS);
            }
            s if s.starts_with('-') => return Err(format!("unknown option {s}\n{USAGE}")),
            s => pos.push(s),
        }
    }

    match (cmd, pos.as_slice()) {
        ("run", [code, map]) => {
            let prog = jsc::read(&read(code)?).map_err(|e| format!("{code}: {e}"))?;
            let island = jev::parse(&read(map)?).map_err(|e| format!("{map}: {e}"))?;
            let mut opts = RunOptions {
                trace,
                ..Default::default()
            };
            if let Some(n) = max_lines {
                opts.max_lines = n;
            }
            let r = run(&prog, &island, opts);
            if json {
                println!("{}", serde_json::to_string_pretty(&r).unwrap());
            } else {
                match &r.outcome {
                    Outcome::Finished => println!("finished after {} lines", r.lines_executed),
                    Outcome::Crashed(c) => println!(
                        "CRASH line {}: Jeroo {} {} at row {}, column {}",
                        c.line,
                        r.jeroos[c.jeroo as usize].name,
                        c.cause.message(),
                        c.at.0,
                        c.at.1
                    ),
                    Outcome::StepLimit { limit } => {
                        println!("stopped: more than {limit} lines executed (infinite loop?)")
                    }
                    Outcome::Error { line, message } => println!("ERROR line {line}: {message}"),
                }
                for j in &r.jeroos {
                    println!(
                        "  {}: row {}, column {}, facing {}, {} flowers",
                        j.name, j.row, j.col, j.dir, j.flowers
                    );
                }
                for w in &r.warnings {
                    println!(
                        "  warning line {}: {} (row {}, column {})",
                        w.line,
                        w.kind.message(),
                        w.at.0,
                        w.at.1
                    );
                }
                println!("island now:");
                for row in r.island.rows() {
                    println!("  {row}");
                }
            }
            Ok(if r.ok() {
                ExitCode::SUCCESS
            } else {
                ExitCode::from(1)
            })
        }
        ("check", [code]) => match jsc::read(&read(code)?) {
            Ok(p) => {
                println!(
                    "ok: {} method(s), {} main line(s)",
                    p.methods.len(),
                    p.main.len()
                );
                if !p.comment_lines.is_empty() {
                    println!(
                        "note: comments on lines {:?} will be removed on export",
                        p.comment_lines
                    );
                }
                if !p.odd_indent_lines.is_empty() {
                    println!(
                        "note: lines {:?} are not indented by four spaces",
                        p.odd_indent_lines
                    );
                }
                Ok(ExitCode::SUCCESS)
            }
            Err(e) => {
                println!("{code}: {e}");
                Ok(ExitCode::from(1))
            }
        },
        ("fmt", [code]) => {
            let text = jsc::normalize(&read(code)?).map_err(|e| format!("{code}: {e}"))?;
            match out {
                Some(o) => std::fs::write(&o, text).map_err(|e| format!("{o}: {e}"))?,
                None => print!("{text}"),
            }
            Ok(ExitCode::SUCCESS)
        }
        ("batch", []) => {
            use std::io::{BufRead, Write};
            let mut opts = RunOptions {
                trace,
                ..Default::default()
            };
            if let Some(n) = max_lines {
                opts.max_lines = n;
            }
            let stdin = std::io::stdin();
            let mut out = std::io::BufWriter::new(std::io::stdout().lock());
            for line in stdin.lock().lines() {
                let line = line.map_err(|e| format!("stdin: {e}"))?;
                if line.trim().is_empty() {
                    continue;
                }
                let case: serde_json::Value =
                    serde_json::from_str(&line).map_err(|e| format!("bad case JSON: {e}"))?;
                let code = case["code"].as_str().unwrap_or_default();
                let map = case["map"].as_str().unwrap_or_default();
                let reply = jeroo_core::api::envelope(code, map, opts);
                writeln!(out, "{reply}").map_err(|e| e.to_string())?;
            }
            out.flush().map_err(|e| e.to_string())?;
            Ok(ExitCode::SUCCESS)
        }
        ("api", [name]) => {
            use std::io::Read;
            let mut input = String::new();
            std::io::stdin()
                .read_to_string(&mut input)
                .map_err(|e| format!("stdin: {e}"))?;
            let args: serde_json::Value = if input.trim().is_empty() {
                serde_json::json!({})
            } else {
                serde_json::from_str(&input).map_err(|e| format!("bad args JSON: {e}"))?
            };
            let reply = if jeroo_io::api::COMMANDS.contains(name) {
                let engine = jeroo_io::engine::Engine::new(jeroo_io::engine::resolve_engine());
                jeroo_io::api::call(name, &args, &engine)
            } else {
                jeroo_core::api::call(name, &args)
            };
            match reply {
                Ok(v) => {
                    println!("{v}");
                    Ok(ExitCode::SUCCESS)
                }
                Err(e) => {
                    println!("{}", serde_json::json!({ "api_error": e }));
                    Ok(ExitCode::from(1))
                }
            }
        }
        ("solve", inputs) if !inputs.is_empty() => {
            let paths: Vec<std::path::PathBuf> =
                inputs.iter().map(std::path::PathBuf::from).collect();
            let files = jeroo_io::api::read_paths(&paths)?;
            let mut project = jeroo_io::project::import(Default::default(), files).project;
            let engine = jeroo_io::engine::Engine::new(jeroo_io::engine::resolve_engine());
            jeroo_io::verify::read_rules(&mut project, &engine);
            for n in jeroo_io::verify::read_all_pictures(&mut project, &engine) {
                println!("  {n}");
            }
            let mut all = true;
            for a in &project.assignments {
                let s = jeroo_io::solve::solve_assignment(a, &engine);
                for n in &s.solution.notes {
                    println!("  {}: {n}", a.name);
                }
                match (&s.solution.best, &s.code) {
                    (Some(best), Some(code)) if s.verified => {
                        let tier = s.tier.map_or("all rules".into(), |t| format!("{t}%"));
                        println!(
                            "SOLVED {} ({}; {tier}; {} lines)",
                            a.name, best.how, best.eval.lines
                        );
                        if s.to_confirm > 0 {
                            println!(
                                "  {} rule(s) read from the PDF still need confirming",
                                s.to_confirm
                            );
                        }
                        match &out {
                            Some(dir) => {
                                std::fs::create_dir_all(dir).map_err(|e| format!("{dir}: {e}"))?;
                                let f = std::path::Path::new(dir).join(format!("{}.jsc", a.name));
                                std::fs::write(&f, code)
                                    .map_err(|e| format!("{}: {e}", f.display()))?;
                                println!("  wrote {}", f.display());
                            }
                            None => print!("{code}"),
                        }
                    }
                    _ => {
                        all = false;
                        println!("NOT SOLVED {}", a.name);
                        if let Some(c) = &s.solution.closest {
                            for p in c.eval.problems.iter().take(5) {
                                println!("  closest attempt: {p}");
                            }
                        }
                    }
                }
            }
            Ok(if all {
                ExitCode::SUCCESS
            } else {
                ExitCode::from(1)
            })
        }
        ("export", inputs) if !inputs.is_empty() => {
            let out = out.ok_or("export needs -o <out.zip>")?;
            let paths: Vec<std::path::PathBuf> =
                inputs.iter().map(std::path::PathBuf::from).collect();
            let files = jeroo_io::api::read_paths(&paths)?;
            let imported = jeroo_io::project::import(Default::default(), files);
            for n in &imported.notes {
                println!("  {n}");
            }
            let engine = jeroo_io::engine::Engine::new(jeroo_io::engine::resolve_engine());
            let ex = jeroo_io::verify::export_zip(&imported.project, &engine, force)?;
            print_plan(&ex.plan);
            match ex.zip {
                Some(z) => {
                    std::fs::write(&out, z).map_err(|e| format!("{out}: {e}"))?;
                    println!(
                        "{} {out}",
                        if ex.forced {
                            "WROTE ANYWAY (checks failed):"
                        } else {
                            "wrote"
                        }
                    );
                    Ok(if ex.forced {
                        ExitCode::from(1)
                    } else {
                        ExitCode::SUCCESS
                    })
                }
                None => {
                    println!("not written: fix the failures above, or pass --force");
                    Ok(ExitCode::from(1))
                }
            }
        }
        ("map", [map]) => {
            let island = jev::parse(&read(map)?).map_err(|e| format!("{map}: {e}"))?;
            print!("{}", jev::write(&island));
            Ok(ExitCode::SUCCESS)
        }
        _ => Err(USAGE.to_string()),
    }
}

fn print_plan(plan: &jeroo_io::verify::ExportPlan) {
    use jeroo_io::verify::Status;
    let mark = |s: Status| match s {
        Status::Pass => "ok  ",
        Status::Warn => "warn",
        Status::Fail => "FAIL",
        Status::Skip => "skip",
    };
    for r in &plan.reports {
        println!("{} {}", if r.ok { "PASS" } else { "FAIL" }, r.assignment);
        for c in &r.checks {
            match &c.detail {
                Some(d) => println!("  {} {}: {d}", mark(c.status), c.label),
                None => println!("  {} {}", mark(c.status), c.label),
            }
        }
    }
    for c in &plan.extras {
        println!("  {} {}", mark(c.status), c.label);
    }
    println!("zip layout:");
    for f in &plan.files {
        println!(
            "  {}{}",
            f.path,
            if f.rewritten {
                "  (rewritten: native layout, no comments)"
            } else {
                ""
            }
        );
    }
}
