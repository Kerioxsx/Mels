//! Optional L2 assist (docs/PLAN.md §7.10). Off by default. The API key
//! lives in the OS credential store (Windows Credential Manager, macOS
//! Keychain, Linux kernel keyring), never in a file or a reply, and is
//! never logged. The engine builds the request; the user sees its preview
//! and its digest must be sent back before anything leaves the machine.
//! What comes back is a suggestion: rules are unconfirmed and marked
//! `provenance: "llm"`, a goal is used only when the user accepts it, and
//! the verifier checks everything as usual.

use crate::project::Assignment;
use crate::verify::CrossCheck;
use jeroo_core::goal::MapGoal;
use jeroo_core::rules::Rule;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::path::PathBuf;

pub const DEFAULT_MODEL: &str = "claude-opus-5-5";
const SERVICE: &str = "Jeroo Studio";
const ACCOUNT: &str = "anthropic-api-key";

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Settings {
    #[serde(default)]
    pub enabled: bool,
    #[serde(default = "default_model")]
    pub model: String,
}

fn default_model() -> String {
    DEFAULT_MODEL.into()
}

impl Default for Settings {
    fn default() -> Self {
        Settings {
            enabled: false,
            model: default_model(),
        }
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct Status {
    pub enabled: bool,
    pub model: String,
    pub has_key: bool,
    /// "os" for the system credential store, "test" for the test store.
    pub store: &'static str,
    /// Why the key store cannot be used, if it cannot.
    pub store_error: Option<String>,
}

fn config_dir() -> PathBuf {
    let env = |k: &str| {
        std::env::var_os(k)
            .filter(|v| !v.is_empty())
            .map(PathBuf::from)
    };
    if let Some(d) = env("JEROO_CONFIG_DIR") {
        return d;
    }
    if cfg!(windows) {
        if let Some(d) = env("APPDATA") {
            return d.join("JerooStudio");
        }
    }
    if cfg!(target_os = "macos") {
        if let Some(h) = env("HOME") {
            return h.join("Library/Application Support/JerooStudio");
        }
    }
    env("XDG_CONFIG_HOME")
        .or_else(|| env("HOME").map(|h| h.join(".config")))
        .unwrap_or_else(|| PathBuf::from("."))
        .join("jeroo-studio")
}

fn settings_path() -> PathBuf {
    config_dir().join("settings.json")
}

pub fn load_settings() -> Settings {
    std::fs::read_to_string(settings_path())
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}

pub fn save_settings(s: &Settings) -> Result<(), String> {
    let p = settings_path();
    if let Some(d) = p.parent() {
        std::fs::create_dir_all(d).map_err(|e| format!("cannot save settings: {e}"))?;
    }
    let text = serde_json::to_string_pretty(s).map_err(|e| e.to_string())?;
    std::fs::write(&p, text).map_err(|e| format!("cannot save settings: {e}"))
}

// --- key store -------------------------------------------------------------

/// Test-only store (a file named by JEROO_TEST_KEYSTORE), so the UI tests
/// can run across processes without an OS keyring. Never set it for real
/// use: the point of the OS store is that the key is not in a plain file.
fn test_store() -> Option<PathBuf> {
    std::env::var_os("JEROO_TEST_KEYSTORE")
        .filter(|v| !v.is_empty())
        .map(PathBuf::from)
}

fn entry() -> Result<keyring::Entry, String> {
    entry_for(ACCOUNT)
}

fn entry_for(account: &str) -> Result<keyring::Entry, String> {
    keyring::Entry::new(SERVICE, account)
        .map_err(|e| format!("the credential store is not available ({e})"))
}

fn get_key() -> Result<Option<String>, String> {
    if let Some(p) = test_store() {
        return Ok(std::fs::read_to_string(p).ok().filter(|k| !k.is_empty()));
    }
    match entry()?.get_password() {
        Ok(k) => Ok(Some(k)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(format!("the credential store is not available ({e})")),
    }
}

pub fn set_key(key: &str) -> Result<(), String> {
    let key = key.trim();
    if key.is_empty() || key.len() > 400 || key.chars().any(|c| c.is_whitespace() || c.is_control())
    {
        return Err("that does not look like an API key".into());
    }
    if let Some(p) = test_store() {
        return std::fs::write(p, key).map_err(|e| e.to_string());
    }
    entry()?.set_password(key).map_err(|e| {
        format!("cannot store the key: the system credential store is not available here ({e})")
    })
}

pub fn clear_key() -> Result<(), String> {
    if let Some(p) = test_store() {
        let _ = std::fs::remove_file(p);
        return Ok(());
    }
    match entry()?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(format!("cannot remove the key ({e})")),
    }
}

pub fn status() -> Status {
    let s = load_settings();
    let (has_key, store_error) = match get_key() {
        Ok(k) => (k.is_some(), None),
        Err(e) => (false, Some(e)),
    };
    Status {
        enabled: s.enabled,
        model: s.model,
        has_key,
        store: if test_store().is_some() { "test" } else { "os" },
        store_error,
    }
}

// --- requests ----------------------------------------------------------------

/// What to ask for. `rules`: the PDF's rules; `figure`: one page's
/// pictures against one map; `explain`: why the closest plan fails.
#[derive(Debug, Clone, Default, Deserialize)]
pub struct Ask {
    pub task: String,
    #[serde(default)]
    pub page: Option<u32>,
    #[serde(default)]
    pub map: Option<String>,
    #[serde(default)]
    pub problems: Vec<String>,
    #[serde(default)]
    pub code: Option<String>,
}

fn params(a: &Assignment, ask: &Ask, model: &str) -> Result<Value, String> {
    use base64::Engine as _;
    let pdf = || {
        a.pdf
            .as_ref()
            .map(|p| base64::engine::general_purpose::STANDARD.encode(&p.data))
            .ok_or_else(|| "this assignment has no PDF".to_string())
    };
    Ok(match ask.task.as_str() {
        "rules" => json!({ "task": "rules", "model": model, "data": pdf()? }),
        "figure" => {
            let name = ask
                .map
                .clone()
                .or_else(|| a.maps.first().map(|m| m.name.clone()));
            let name = name.ok_or("this assignment has no map")?;
            let map = a
                .maps
                .iter()
                .find(|m| m.name == name)
                .ok_or_else(|| format!("no map named {name}"))?;
            json!({
                "task": "figure", "model": model, "data": pdf()?,
                "page": ask.page.unwrap_or(1),
                "map_name": name,
                "map_text": String::from_utf8_lossy(&map.data),
            })
        }
        "explain" => json!({
            "task": "explain", "model": model,
            "rules": a.rules.iter().map(jeroo_core::rules::describe).collect::<Vec<_>>(),
            "problems": ask.problems,
            "code": ask.code.clone().unwrap_or_default(),
        }),
        t => return Err(format!("unknown assist task `{t}`")),
    })
}

/// What would be sent, without sending anything. Needs no key and works
/// while the assist is off, so the user can look before turning it on.
pub fn preview(a: &Assignment, ask: &Ask, cc: &dyn CrossCheck) -> Result<Value, String> {
    let mut p = params(a, ask, &load_settings().model)?;
    p["dry_run"] = json!(true);
    Ok(cc.llm_assist(p)?["preview"].clone())
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct Explanation {
    pub summary: String,
    pub steps: Vec<String>,
}

/// The model's answer as suggestions. Nothing here is applied yet.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct Suggestions {
    pub task: String,
    pub model: String,
    pub provenance: String,
    #[serde(default)]
    pub rules: Vec<Rule>,
    /// Suggested rules the assignment already has.
    #[serde(default)]
    pub known: Vec<String>,
    #[serde(default)]
    pub goal: Option<MapGoal>,
    #[serde(default)]
    pub explanation: Option<Explanation>,
    /// Parts of the answer that did not fit and were left out.
    #[serde(default)]
    pub dropped: Vec<String>,
    #[serde(default)]
    pub notes: String,
}

/// Send the request whose preview had `digest`. Refused while the assist
/// is off, without a key, or when the request no longer matches.
pub fn run(
    a: &Assignment,
    ask: &Ask,
    digest: &str,
    cc: &dyn CrossCheck,
) -> Result<Suggestions, String> {
    let s = load_settings();
    if !s.enabled {
        return Err("the model assist is off; turn it on in Settings".into());
    }
    let key = get_key()?.ok_or("no API key is set; add one in Settings")?;
    let mut p = params(a, ask, &s.model)?;
    p["dry_run"] = json!(false);
    p["confirm"] = json!(digest);
    p["key"] = json!(key);
    let v = cc.llm_assist(p).map_err(|e| e.replace(&key, "[key]"))?;
    Ok(clean(a, v))
}

/// Whatever the engine says, a suggestion is unconfirmed and the model's.
fn clean(a: &Assignment, v: Value) -> Suggestions {
    let mut out = Suggestions {
        task: v["task"].as_str().unwrap_or_default().into(),
        model: v["model"].as_str().unwrap_or_default().into(),
        provenance: "llm".into(),
        dropped: serde_json::from_value(v["dropped"].clone()).unwrap_or_default(),
        notes: v["notes"].as_str().unwrap_or_default().into(),
        explanation: serde_json::from_value(v["explanation"].clone()).ok(),
        ..Default::default()
    };
    let rules: Vec<Value> = v["rules"].as_array().cloned().unwrap_or_default();
    let mut n = 0;
    for r in rules {
        let Ok(mut r) = serde_json::from_value::<Rule>(r) else {
            out.dropped.push("a rule that did not fit".into());
            continue;
        };
        r.confirmed = false;
        r.provenance = "llm".into();
        r.confidence = r.confidence.clamp(0.0, 1.0);
        if a.rules
            .iter()
            .any(|x| x.kind == r.kind && x.value == r.value)
        {
            out.known.push(jeroo_core::rules::describe(&r));
            continue;
        }
        loop {
            n += 1;
            let id = format!("llm{n}");
            if !a.rules.iter().any(|x| x.id == id) {
                r.id = id;
                break;
            }
        }
        out.rules.push(r);
    }
    if let Ok(mut g) = serde_json::from_value::<MapGoal>(v["goal"].clone()) {
        g.source = "llm".into();
        out.goal = Some(g);
    }
    out
}

/// Add the suggestions the user picked: rules stay unconfirmed (they are
/// confirmed like any other rule); an accepted goal becomes the user's.
pub fn accept(a: &mut Assignment, s: &Suggestions, rule_ids: &[String], goal: bool) {
    for r in s.rules.iter().filter(|r| rule_ids.contains(&r.id)) {
        if a.rules
            .iter()
            .any(|x| x.id == r.id || (x.kind == r.kind && x.value == r.value))
        {
            continue;
        }
        let mut r = r.clone();
        r.confirmed = false;
        r.provenance = "llm".into();
        a.rules.push(r);
    }
    if goal {
        if let Some(g) = &s.goal {
            let mut g = g.clone();
            g.source = "user".into();
            a.goals.retain(|x| x.map != g.map);
            a.goals.push(g);
            a.goals.sort_by(|x, y| x.map.cmp(&y.map));
        }
    }
}

#[cfg(test)]
mod tests {
    /// The real Windows Credential Manager (run by the Windows CI job),
    /// under a test account so a saved key is never touched.
    #[cfg(windows)]
    #[test]
    fn windows_credential_manager_round_trip() {
        let e = super::entry_for("jeroo-studio-test").unwrap();
        e.set_password("sk-ant-test-roundtrip").unwrap();
        assert_eq!(e.get_password().unwrap(), "sk-ant-test-roundtrip");
        e.delete_credential().unwrap();
        assert!(matches!(e.get_password(), Err(keyring::Error::NoEntry)));
    }
}
