//! The `jeroo` command line, run as a program.

use std::io::Write;
use std::path::PathBuf;
use std::process::{Command, Output, Stdio};

fn fx(name: &str) -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../jeroo-core/tests/fixtures")
        .join(name)
}

fn jeroo(args: &[&str], stdin: &str) -> Output {
    let mut c = Command::new(env!("CARGO_BIN_EXE_jeroo"))
        .args(args)
        .env(
            "JEROO_CONFIG_DIR",
            std::env::temp_dir().join(format!("jeroo-cli-{}", std::process::id())),
        )
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .unwrap();
    c.stdin.take().unwrap().write_all(stdin.as_bytes()).unwrap();
    c.wait_with_output().unwrap()
}

fn out(o: &Output) -> String {
    String::from_utf8_lossy(&o.stdout).into_owned()
}

#[test]
fn run_check_fmt_and_map() {
    let code = fx("Maze_Four.jsc");
    let map = fx("MazeFour.jev");
    let o = jeroo(&["run", code.to_str().unwrap(), map.to_str().unwrap()], "");
    assert!(o.status.success(), "{}", String::from_utf8_lossy(&o.stderr));
    assert!(out(&o).contains("finished after"), "{}", out(&o));
    let j = jeroo(
        &[
            "run",
            code.to_str().unwrap(),
            map.to_str().unwrap(),
            "--json",
        ],
        "",
    );
    let v: serde_json::Value = serde_json::from_str(&out(&j)).unwrap();
    assert_eq!(v["outcome"]["kind"], "finished");
    assert!(jeroo(&["check", code.to_str().unwrap()], "")
        .status
        .success());
    let f = jeroo(&["fmt", code.to_str().unwrap()], "");
    assert!(out(&f).starts_with("@PYTHON"));
    assert!(jeroo(&["map", map.to_str().unwrap()], "").status.success());
}

#[test]
fn bad_usage_and_bad_input_fail_with_a_message() {
    let o = jeroo(&["nonsense"], "");
    assert!(!o.status.success());
    let o = jeroo(&["run", "/no/such.jsc", "/no/such.jev"], "");
    assert!(!o.status.success() && !o.stderr.is_empty());
}

#[test]
fn api_commands_over_stdin() {
    let o = jeroo(
        &["api", "parse_jsc"],
        r#"{"source": "@PYTHON\n@@\nj = Jeroo(0, 0, EAST)\nj.hop()\n"}"#,
    );
    let v: serde_json::Value = serde_json::from_str(&out(&o)).unwrap();
    assert_eq!(v["ok"], true);
    let o = jeroo(&["api", "core_info"], "");
    assert!(out(&o).contains("version"));
    // Project commands go through jeroo-io; the assist is off by default.
    let o = jeroo(&["api", "assist_status"], "");
    let v: serde_json::Value = serde_json::from_str(&out(&o)).unwrap();
    assert_eq!(v["enabled"], false);
    let o = jeroo(&["api", "no_such_command"], "{}");
    assert!(!o.status.success() && out(&o).contains("api_error"));
}

#[test]
fn batch_runs_jsonl_cases() {
    let code = std::fs::read_to_string(fx("Maze_Four.jsc")).unwrap();
    let map = std::fs::read_to_string(fx("MazeFour.jev")).unwrap();
    let line = serde_json::json!({"code": code, "map": map}).to_string();
    let o = jeroo(&["batch"], &format!("{line}\n{line}\n"));
    assert!(o.status.success(), "{}", String::from_utf8_lossy(&o.stderr));
    assert_eq!(out(&o).lines().count(), 2);
}
