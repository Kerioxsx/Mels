//! Project commands for the UI, shared by the Tauri commands and the
//! `jeroo api` CLI (browser bridge). Bytes travel as base64 strings.

use crate::assist;
use crate::figures::read_pictures;
use crate::project::{import, Assignment, InFile, Project};
use crate::verify::{
    export_jsc, export_zip, plan_export, read_all_pictures, read_rules, verify_assignment,
    CrossCheck,
};
use crate::zipio::save_project;
use base64::Engine as _;
use serde_json::{json, Value};

fn b64(data: &[u8]) -> String {
    base64::engine::general_purpose::STANDARD.encode(data)
}

fn arg<T: serde::de::DeserializeOwned>(args: &Value, key: &str) -> Result<T, String> {
    serde_json::from_value(args.get(key).cloned().unwrap_or(Value::Null))
        .map_err(|e| format!("bad argument `{key}`: {e}"))
}

pub const COMMANDS: &[&str] = &[
    "import_files",
    "verify_assignment",
    "plan_export",
    "export_zip",
    "export_jsc",
    "save_project",
    "read_rules",
    "read_figures",
    "solve",
    "pdf_page",
    "assist_status",
    "assist_settings",
    "assist_set_key",
    "assist_clear_key",
    "assist_preview",
    "assist_run",
    "assist_accept",
    "classroom_publish",
    "classroom_submit",
    "classroom_grade",
    "classroom_csv",
];

pub fn call(cmd: &str, args: &Value, cc: &dyn CrossCheck) -> Result<Value, String> {
    match cmd {
        "import_files" => {
            let project: Option<Project> = arg(args, "project")?;
            let files: Vec<InFile> = arg(args, "files")?;
            let mut out = import(project.unwrap_or_default(), files);
            let notes = read_rules(&mut out.project, cc);
            out.notes.extend(notes);
            let notes = read_all_pictures(&mut out.project, cc);
            out.notes.extend(notes);
            Ok(to(&out))
        }
        "verify_assignment" => Ok(to(&verify_assignment(
            &arg::<Assignment>(args, "assignment")?,
            cc,
        ))),
        "plan_export" => Ok(to(&plan_export(&arg::<Project>(args, "project")?, cc))),
        "export_zip" => {
            let force: Option<bool> = arg(args, "force")?;
            let out = export_zip(
                &arg::<Project>(args, "project")?,
                cc,
                force.unwrap_or(false),
            )?;
            Ok(
                json!({ "plan": out.plan, "forced": out.forced, "zip": out.zip.as_deref().map(b64) }),
            )
        }
        "export_jsc" => {
            let force: Option<bool> = arg(args, "force")?;
            let (report, text) = export_jsc(
                &arg::<Assignment>(args, "assignment")?,
                cc,
                force.unwrap_or(false),
            );
            Ok(json!({ "report": report, "text": text }))
        }
        "read_rules" => {
            let mut project: Project = arg(args, "project")?;
            let notes = read_rules(&mut project, cc);
            Ok(json!({ "project": project, "notes": notes }))
        }
        "read_figures" => {
            let mut a: Assignment = arg(args, "assignment")?;
            let images: Option<bool> = arg(args, "images")?;
            let figures = read_pictures(&mut a, cc, images.unwrap_or(true))?;
            Ok(json!({ "assignment": a, "figures": figures }))
        }
        "solve" => Ok(to(&crate::solve::solve_assignment(
            &arg::<Assignment>(args, "assignment")?,
            cc,
        ))),
        "pdf_page" => {
            let a: Assignment = arg(args, "assignment")?;
            let page: Option<u32> = arg(args, "page")?;
            let pdf = a.pdf.as_ref().ok_or("this assignment has no PDF")?;
            cc.pdf_page(&pdf.data, page.unwrap_or(1))
        }
        "assist_status" => Ok(to(&assist::status())),
        "assist_settings" => {
            let mut s = assist::load_settings();
            if let Some(on) = arg::<Option<bool>>(args, "enabled")? {
                s.enabled = on;
            }
            if let Some(m) = arg::<Option<String>>(args, "model")? {
                let m = m.trim();
                s.model = if m.is_empty() {
                    assist::DEFAULT_MODEL.into()
                } else {
                    m.into()
                };
            }
            assist::save_settings(&s)?;
            Ok(to(&assist::status()))
        }
        "assist_set_key" => {
            assist::set_key(&arg::<String>(args, "key")?)?;
            Ok(to(&assist::status()))
        }
        "assist_clear_key" => {
            assist::clear_key()?;
            Ok(to(&assist::status()))
        }
        "assist_preview" => assist::preview(
            &arg::<Assignment>(args, "assignment")?,
            &arg::<assist::Ask>(args, "ask")?,
            cc,
        ),
        "assist_run" => Ok(to(&assist::run(
            &arg::<Assignment>(args, "assignment")?,
            &arg::<assist::Ask>(args, "ask")?,
            &arg::<String>(args, "digest")?,
            cc,
        )?)),
        "assist_accept" => {
            let mut a: Assignment = arg(args, "assignment")?;
            let s: assist::Suggestions = arg(args, "suggestions")?;
            let ids: Vec<String> = arg::<Option<Vec<String>>>(args, "rules")?.unwrap_or_default();
            let goal: bool = arg::<Option<bool>>(args, "goal")?.unwrap_or(false);
            assist::accept(&mut a, &s, &ids, goal);
            Ok(json!({ "assignment": a }))
        }
        "classroom_publish" => {
            let a: Assignment = arg(args, "assignment")?;
            let meta: crate::classroom::PublishMeta = arg(args, "meta")?;
            let file = crate::classroom::publish(&a, &meta)?;
            // The teacher's copy keeps the id, so submissions match it.
            let mut a = a;
            a.classroom = crate::classroom::open_pack(&file.data)?.classroom;
            if let Some(c) = a.classroom.as_mut() {
                c.mine = true;
            }
            Ok(json!({ "file": file, "assignment": a }))
        }
        "classroom_submit" => {
            let mut a: Assignment = arg(args, "assignment")?;
            let student: String = arg(args, "student")?;
            let file = crate::classroom::submit(&a, &student)?;
            if let Some(c) = a.classroom.as_mut() {
                let sub: crate::classroom::Submission =
                    serde_json::from_slice(&file.data).map_err(|e| e.to_string())?;
                c.submitted = Some(sub.submitted);
            }
            Ok(json!({ "file": file, "assignment": a }))
        }
        "classroom_grade" => {
            let project: Project = arg(args, "project")?;
            let files: Vec<InFile> = arg(args, "files")?;
            Ok(json!({ "rows": crate::classroom::grade(&project, &files, cc) }))
        }
        "classroom_csv" => {
            let rows: Vec<crate::classroom::GradeRow> = arg(args, "rows")?;
            Ok(json!({ "csv": crate::classroom::grades_csv(&rows) }))
        }
        "save_project" => {
            Ok(json!({ "data": b64(&save_project(&arg::<Project>(args, "project")?)?) }))
        }
        _ => Err(format!("unknown api command `{cmd}`")),
    }
}

fn to<T: serde::Serialize>(v: &T) -> Value {
    serde_json::to_value(v).unwrap_or(Value::Null)
}

/// Read files and folders (recursively, skipping hidden entries) for import.
pub fn read_paths(paths: &[std::path::PathBuf]) -> Result<Vec<InFile>, String> {
    let mut out = Vec::new();
    for p in paths {
        read_into(p, &mut out, 0)?;
    }
    Ok(out)
}

fn read_into(p: &std::path::Path, out: &mut Vec<InFile>, depth: usize) -> Result<(), String> {
    let name = p
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_default();
    if depth > 0 && name.starts_with('.') {
        return Ok(());
    }
    if p.is_dir() {
        if depth > 6 {
            return Ok(());
        }
        let mut entries: Vec<_> = std::fs::read_dir(p)
            .map_err(|e| format!("{}: {e}", p.display()))?
            .filter_map(|e| e.ok().map(|e| e.path()))
            .collect();
        entries.sort();
        for e in entries {
            read_into(&e, out, depth + 1)?;
        }
    } else {
        let data = std::fs::read(p).map_err(|e| format!("{}: {e}", p.display()))?;
        out.push(InFile { name, data });
    }
    Ok(())
}
