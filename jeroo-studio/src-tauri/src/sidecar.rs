//! Supervises the Python engine: starts it lazily, speaks newline-delimited
//! JSON-RPC 2.0 over its stdio, times out slow calls, restarts it once if
//! it dies, and kills it on drop.
//!
//! Engine command resolution, first match wins:
//! 1. `JEROO_ENGINE_CMD` (whitespace-separated program and args)
//! 2. a bundled `jeroo-engine[.exe]` next to the app executable
//! 3. dev fallback: `python -m jeroo_engine` run from the repo's `engine/`

use serde_json::{json, Value};
use std::io::{BufRead, BufReader, Write};
use std::path::PathBuf;
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::mpsc::{self, Receiver, RecvTimeoutError};
use std::sync::Mutex;
use std::time::{Duration, Instant};

pub const DEFAULT_TIMEOUT: Duration = Duration::from_secs(30);

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct EngineCmd {
    pub program: String,
    pub args: Vec<String>,
    pub cwd: Option<PathBuf>,
}

pub fn resolve_engine() -> EngineCmd {
    if let Ok(s) = std::env::var("JEROO_ENGINE_CMD") {
        let mut parts = s.split_whitespace().map(String::from);
        if let Some(program) = parts.next() {
            return EngineCmd {
                program,
                args: parts.collect(),
                cwd: None,
            };
        }
    }
    if let Some(dir) = std::env::current_exe()
        .ok()
        .and_then(|p| p.parent().map(PathBuf::from))
    {
        let bin = dir.join(if cfg!(windows) {
            "jeroo-engine.exe"
        } else {
            "jeroo-engine"
        });
        if bin.is_file() {
            return EngineCmd {
                program: bin.to_string_lossy().into_owned(),
                args: vec![],
                cwd: None,
            };
        }
    }
    let engine_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("..")
        .join("engine");
    let python = if cfg!(windows) { "python" } else { "python3" };
    EngineCmd {
        program: python.into(),
        args: vec!["-m".into(), "jeroo_engine".into()],
        cwd: Some(engine_dir),
    }
}

struct Running {
    child: Child,
    stdin: ChildStdin,
    lines: Receiver<String>,
}

pub struct Engine {
    cmd: EngineCmd,
    state: Mutex<Option<Running>>,
    next_id: Mutex<u64>,
}

#[derive(Debug)]
pub enum EngineError {
    Spawn(String),
    Io(String),
    Timeout,
    Rpc { code: i64, message: String },
    Protocol(String),
}

impl std::fmt::Display for EngineError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            EngineError::Spawn(e) => write!(f, "could not start the engine: {e}"),
            EngineError::Io(e) => write!(f, "engine connection failed: {e}"),
            EngineError::Timeout => write!(f, "the engine did not answer in time"),
            EngineError::Rpc { code, message } => write!(f, "engine error {code}: {message}"),
            EngineError::Protocol(e) => write!(f, "engine sent an unexpected reply: {e}"),
        }
    }
}

impl Engine {
    pub fn new(cmd: EngineCmd) -> Self {
        Engine {
            cmd,
            state: Mutex::new(None),
            next_id: Mutex::new(1),
        }
    }

    fn spawn(&self) -> Result<Running, EngineError> {
        let mut c = Command::new(&self.cmd.program);
        c.args(&self.cmd.args)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::inherit());
        if let Some(d) = &self.cmd.cwd {
            c.current_dir(d);
        }
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            const CREATE_NO_WINDOW: u32 = 0x0800_0000;
            c.creation_flags(CREATE_NO_WINDOW);
        }
        let mut child = c
            .spawn()
            .map_err(|e| EngineError::Spawn(format!("{}: {e}", self.cmd.program)))?;
        let stdin = child
            .stdin
            .take()
            .ok_or_else(|| EngineError::Spawn("no stdin".into()))?;
        let stdout = child
            .stdout
            .take()
            .ok_or_else(|| EngineError::Spawn("no stdout".into()))?;
        let (tx, rx) = mpsc::channel();
        std::thread::spawn(move || {
            for line in BufReader::new(stdout).lines() {
                match line {
                    Ok(l) => {
                        if tx.send(l).is_err() {
                            break;
                        }
                    }
                    Err(_) => break,
                }
            }
        });
        Ok(Running {
            child,
            stdin,
            lines: rx,
        })
    }

    /// Call `method` and wait for its result. Restarts the engine once if
    /// the connection is broken.
    pub fn call(
        &self,
        method: &str,
        params: Value,
        timeout: Duration,
    ) -> Result<Value, EngineError> {
        match self.call_once(method, &params, timeout) {
            Err(EngineError::Io(_)) | Err(EngineError::Spawn(_)) => {
                self.stop();
                self.call_once(method, &params, timeout)
            }
            other => other,
        }
    }

    fn call_once(
        &self,
        method: &str,
        params: &Value,
        timeout: Duration,
    ) -> Result<Value, EngineError> {
        let id = {
            let mut n = self.next_id.lock().unwrap();
            *n += 1;
            *n
        };
        let mut guard = self.state.lock().unwrap();
        if guard.is_none() {
            *guard = Some(self.spawn()?);
        }
        let run = guard.as_mut().unwrap();
        let req = json!({"jsonrpc": "2.0", "id": id, "method": method, "params": params});
        writeln!(run.stdin, "{req}")
            .and_then(|_| run.stdin.flush())
            .map_err(|e| EngineError::Io(e.to_string()))?;
        let deadline = Instant::now() + timeout;
        loop {
            let left = deadline.saturating_duration_since(Instant::now());
            let line = match run.lines.recv_timeout(left) {
                Ok(l) => l,
                Err(RecvTimeoutError::Timeout) => return Err(EngineError::Timeout),
                Err(RecvTimeoutError::Disconnected) => {
                    *guard = None;
                    return Err(EngineError::Io("engine exited".into()));
                }
            };
            let msg: Value = serde_json::from_str(&line)
                .map_err(|e| EngineError::Protocol(format!("{e}: {line}")))?;
            // Progress notifications carry no id; later milestones forward them to the UI.
            if msg.get("id") != Some(&json!(id)) {
                continue;
            }
            if let Some(err) = msg.get("error") {
                return Err(EngineError::Rpc {
                    code: err.get("code").and_then(Value::as_i64).unwrap_or(0),
                    message: err
                        .get("message")
                        .and_then(Value::as_str)
                        .unwrap_or("")
                        .to_string(),
                });
            }
            return msg
                .get("result")
                .cloned()
                .ok_or_else(|| EngineError::Protocol("missing result".into()));
        }
    }

    pub fn stop(&self) {
        if let Some(mut r) = self.state.lock().unwrap().take() {
            let _ = r.child.kill();
            let _ = r.child.wait();
        }
    }
}

impl Drop for Engine {
    fn drop(&mut self) {
        self.stop();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn python_engine() -> Engine {
        let mut cmd = resolve_engine();
        if std::env::var("JEROO_ENGINE_CMD").is_err() {
            // Always use the dev engine in tests, never a stray bundled binary.
            let engine_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
                .join("..")
                .join("engine");
            let python = if cfg!(windows) { "python" } else { "python3" };
            cmd = EngineCmd {
                program: python.into(),
                args: vec!["-m".into(), "jeroo_engine".into()],
                cwd: Some(engine_dir),
            };
        }
        Engine::new(cmd)
    }

    #[test]
    fn ping_roundtrip_and_restart() {
        let e = python_engine();
        let r = e
            .call("engine.ping", json!({}), DEFAULT_TIMEOUT)
            .expect("ping");
        assert_eq!(r["version"], "0.1.0");
        // Kill the engine behind its back; the next call restarts it once.
        e.stop();
        let r = e
            .call("engine.ping", json!({}), DEFAULT_TIMEOUT)
            .expect("ping after restart");
        assert!(r["capabilities"]
            .as_array()
            .unwrap()
            .iter()
            .any(|c| c == "ping"));
        match e.call("no.such.method", json!({}), DEFAULT_TIMEOUT) {
            Err(EngineError::Rpc { code, .. }) => assert_eq!(code, -32601),
            other => panic!("{other:?}"),
        }
    }

    #[test]
    fn missing_program_is_a_spawn_error() {
        let e = Engine::new(EngineCmd {
            program: "definitely-not-a-real-binary-xyz".into(),
            args: vec![],
            cwd: None,
        });
        assert!(matches!(
            e.call("engine.ping", json!({}), DEFAULT_TIMEOUT),
            Err(EngineError::Spawn(_))
        ));
    }
}
