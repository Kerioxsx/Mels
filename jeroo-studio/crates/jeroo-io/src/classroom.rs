//! Teacher and student assignments, passed around as files (no server):
//!
//! - The teacher turns a checked assignment (PDF, maps, goal, rules) into an
//!   assignment file, `<title>.jassign`, and shares it (Google Classroom,
//!   email, a USB stick).
//! - A student opens it: the assignment appears with its map, goal, rules
//!   and PDF. Their work is saved in their project as usual. *Submit* writes
//!   `<title> - <student>.jsubmit` with their code.
//! - The teacher opens the submissions: each is checked again here with both
//!   simulators against the teacher's own copy of the assignment. What a
//!   student's file claims is never trusted.

use crate::project::{Assignment, FileEntry, InFile, Project};
use crate::verify::{verify_assignment, CrossCheck, Status};
use serde::{Deserialize, Serialize};

pub const PACK_FORMAT: &str = "jeroo-assignment";
pub const SUBMISSION_FORMAT: &str = "jeroo-submission";
pub const VERSION: u32 = 1;
pub const PACK_EXT: &str = "jassign";
pub const SUBMISSION_EXT: &str = "jsubmit";

/// What makes an assignment a classroom assignment.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ClassInfo {
    /// Stable id: submissions are matched to the assignment by it.
    pub id: String,
    pub title: String,
    pub teacher: String,
    /// Due date as the teacher typed it (for example `2026-12-18`).
    #[serde(default)]
    pub due: Option<String>,
    /// Instructions shown to students above the PDF.
    #[serde(default)]
    pub notes: String,
    /// UTC time the file was made, `YYYY-MM-DD HH:MM`.
    pub published: String,
    /// Student side: when this student last submitted.
    #[serde(default)]
    pub submitted: Option<String>,
    /// Teacher side: this project published it (never set in the file).
    #[serde(default)]
    pub mine: bool,
}

#[derive(Debug, Clone, Deserialize)]
pub struct PublishMeta {
    pub title: String,
    pub teacher: String,
    #[serde(default)]
    pub due: Option<String>,
    #[serde(default)]
    pub notes: String,
    /// Give students the code in the editor as a starting point.
    #[serde(default)]
    pub starter_code: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Pack {
    pub format: String,
    pub version: u32,
    pub info: ClassInfo,
    pub assignment: Assignment,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Submission {
    pub format: String,
    pub version: u32,
    pub assignment_id: String,
    pub title: String,
    pub student: String,
    pub submitted: String,
    /// The program, native .jsc layout.
    pub code: String,
    pub app_version: String,
}

/// A file to hand to the user: bytes and a suggested name.
#[derive(Debug, Clone, Serialize)]
pub struct OutFile {
    pub name: String,
    #[serde(with = "crate::project::b64")]
    pub data: Vec<u8>,
}

fn now() -> String {
    let s = crate::zipio::now_stamp();
    format!(
        "{:04}-{:02}-{:02} {:02}:{:02}",
        s.year, s.month, s.day, s.hour, s.minute
    )
}

fn new_id(seed: &str) -> String {
    use std::hash::{Hash, Hasher};
    let nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let mut h = std::collections::hash_map::DefaultHasher::new();
    (seed, nanos, std::process::id()).hash(&mut h);
    let a = h.finish();
    (a, nanos).hash(&mut h);
    format!("{:016x}{:016x}", a, h.finish())
}

/// A file name without characters Windows or macOS refuse.
pub fn safe_name(s: &str) -> String {
    let t: String = s
        .chars()
        .map(|c| {
            if "\\/:*?\"<>|".contains(c) || c.is_control() {
                '_'
            } else {
                c
            }
        })
        .collect();
    let t = t.trim().trim_matches('.').to_string();
    if t.is_empty() {
        "assignment".into()
    } else {
        t
    }
}

/// Teacher: the assignment file. Needs a map, and every rule confirmed (the
/// teacher has checked what was read from the PDF).
pub fn publish(a: &Assignment, meta: &PublishMeta) -> Result<OutFile, String> {
    let title = meta.title.trim();
    if title.is_empty() {
        return Err("Give the assignment a title.".into());
    }
    if meta.teacher.trim().is_empty() {
        return Err("Add your name, so students know who it is from.".into());
    }
    if a.maps.is_empty() {
        return Err(format!("{} has no .jev map yet; add one first.", a.name));
    }
    let open = a.rules.iter().filter(|r| !r.confirmed).count();
    if open > 0 {
        return Err(format!(
            "Confirm the {open} rule{} read from the PDF first (Review), so students get the rules you checked.",
            if open == 1 { "" } else { "s" }
        ));
    }
    let mut out = a.clone();
    if !meta.starter_code {
        out.code = None;
    }
    out.classroom = None;
    let info = ClassInfo {
        id: a
            .classroom
            .as_ref()
            .map(|c| c.id.clone())
            .unwrap_or_else(|| new_id(title)),
        title: title.to_string(),
        teacher: meta.teacher.trim().to_string(),
        due: meta
            .due
            .as_ref()
            .map(|d| d.trim().to_string())
            .filter(|d| !d.is_empty()),
        notes: meta.notes.trim().to_string(),
        published: now(),
        submitted: None,
        mine: false,
    };
    let pack = Pack {
        format: PACK_FORMAT.into(),
        version: VERSION,
        info,
        assignment: out,
    };
    let data = serde_json::to_vec_pretty(&pack).map_err(|e| e.to_string())?;
    Ok(OutFile {
        name: format!("{}.{PACK_EXT}", safe_name(title)),
        data,
    })
}

/// The id the assignment will keep (so re-publishing keeps submissions matched).
pub fn info_of(a: &Assignment) -> Option<&ClassInfo> {
    a.classroom.as_ref()
}

/// Student (or teacher): read an assignment file.
pub fn open_pack(bytes: &[u8]) -> Result<Assignment, String> {
    let p: Pack =
        serde_json::from_slice(bytes).map_err(|e| format!("not an assignment file ({e})"))?;
    if p.format != PACK_FORMAT {
        return Err(format!("not an assignment file (format {})", p.format));
    }
    if p.version > VERSION {
        return Err("made by a newer Jeroo Studio; update the app".into());
    }
    let mut a = p.assignment;
    a.classroom = Some(p.info);
    Ok(a)
}

/// Add an opened assignment file to the project. The same assignment opened
/// again (same id) is updated, keeping the student's code.
pub fn add_pack(project: &mut Project, mut a: Assignment, notes: &mut Vec<String>) {
    let info = a.classroom.clone().expect("opened packs carry their info");
    if let Some(i) = project
        .assignments
        .iter()
        .position(|x| x.classroom.as_ref().is_some_and(|c| c.id == info.id))
    {
        let old = &project.assignments[i];
        if old.code.is_some() {
            a.code = old.code.clone();
        }
        a.name = old.name.clone();
        if let (Some(c), Some(o)) = (a.classroom.as_mut(), old.classroom.as_ref()) {
            c.submitted = o.submitted.clone();
            c.mine = o.mine;
        }
        project.assignments[i] = a;
        notes.push(format!("{}: updated from {}", info.title, info.teacher));
        return;
    }
    let base = safe_name(&info.title).replace(' ', "_");
    let mut name = base.clone();
    let mut k = 2;
    while project.assignments.iter().any(|x| x.name == name) {
        name = format!("{base}_{k}");
        k += 1;
    }
    a.name = name;
    notes.push(format!(
        "{}: assignment from {}{}",
        info.title,
        info.teacher,
        info.due
            .as_ref()
            .map(|d| format!(", due {d}"))
            .unwrap_or_default()
    ));
    project.assignments.push(a);
}

/// Student: the submission file for their current code.
pub fn submit(a: &Assignment, student: &str) -> Result<OutFile, String> {
    let info = a
        .classroom
        .as_ref()
        .ok_or("This is not a classroom assignment; open the teacher's .jassign file.")?;
    let student = student.trim();
    if student.is_empty() {
        return Err("Type your name first.".into());
    }
    let code = a.code.as_ref().map(|c| c.text()).unwrap_or_default();
    if code.trim().is_empty() {
        return Err("There is no code to submit yet.".into());
    }
    let code = jeroo_core::jsc::normalize(&code).unwrap_or(code);
    let sub = Submission {
        format: SUBMISSION_FORMAT.into(),
        version: VERSION,
        assignment_id: info.id.clone(),
        title: info.title.clone(),
        student: student.to_string(),
        submitted: now(),
        code,
        app_version: env!("CARGO_PKG_VERSION").into(),
    };
    let data = serde_json::to_vec_pretty(&sub).map_err(|e| e.to_string())?;
    Ok(OutFile {
        name: format!(
            "{} - {}.{SUBMISSION_EXT}",
            safe_name(&info.title),
            safe_name(student)
        ),
        data,
    })
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GradeRow {
    pub file: String,
    pub student: String,
    pub title: String,
    pub submitted: String,
    /// `pass`, `fail`, `no_assignment` (the teacher has not opened that
    /// assignment) or `unreadable`.
    pub status: String,
    /// One line per failing check (empty when it passes).
    pub problems: Vec<String>,
    pub checks_passed: usize,
    pub checks_total: usize,
    pub main_lines: Option<usize>,
    pub code: String,
}

/// Teacher: check every submission against the teacher's assignments.
pub fn grade(project: &Project, files: &[InFile], cc: &dyn CrossCheck) -> Vec<GradeRow> {
    let mut rows = Vec::new();
    for f in files {
        let blank = |status: &str, problem: String| GradeRow {
            file: f.name.clone(),
            student: String::new(),
            title: String::new(),
            submitted: String::new(),
            status: status.into(),
            problems: vec![problem],
            checks_passed: 0,
            checks_total: 0,
            main_lines: None,
            code: String::new(),
        };
        let sub: Submission = match serde_json::from_slice(&f.data) {
            Ok(s) => s,
            Err(e) => {
                rows.push(blank("unreadable", format!("not a submission file ({e})")));
                continue;
            }
        };
        if sub.format != SUBMISSION_FORMAT {
            rows.push(blank("unreadable", "not a submission file".into()));
            continue;
        }
        let mut row = GradeRow {
            student: sub.student.clone(),
            title: sub.title.clone(),
            submitted: sub.submitted.clone(),
            code: sub.code.clone(),
            ..blank("fail", String::new())
        };
        row.problems.clear();
        let Some(a) = project.assignments.iter().find(|a| {
            a.classroom
                .as_ref()
                .is_some_and(|c| c.id == sub.assignment_id)
        }) else {
            row.status = "no_assignment".into();
            row.problems.push(format!(
                "Open the assignment file for \"{}\" first.",
                sub.title
            ));
            rows.push(row);
            continue;
        };
        let mut a = a.clone();
        a.code = Some(FileEntry::new(
            a.code_file_name(),
            sub.code.clone().into_bytes(),
        ));
        let rep = verify_assignment(&a, cc);
        row.checks_total = rep.checks.len();
        row.checks_passed = rep
            .checks
            .iter()
            .filter(|c| c.status != Status::Fail)
            .count();
        row.main_lines = rep.line_counts.get("main").copied();
        row.problems = rep
            .checks
            .iter()
            .filter(|c| c.status == Status::Fail)
            .map(|c| match &c.detail {
                Some(d) => format!("{}: {d}", c.label),
                None => c.label.clone(),
            })
            .collect();
        row.status = if rep.ok { "pass" } else { "fail" }.into();
        rows.push(row);
    }
    rows.sort_by(|a, b| {
        (a.title.as_str(), a.student.to_lowercase())
            .cmp(&(b.title.as_str(), b.student.to_lowercase()))
    });
    rows
}

/// The grades as CSV for a spreadsheet.
pub fn grades_csv(rows: &[GradeRow]) -> String {
    let q = |s: &str| {
        // A leading = + - @ would run as a formula in a spreadsheet.
        let s = if s.starts_with(['=', '+', '-', '@']) {
            format!("'{s}")
        } else {
            s.to_string()
        };
        format!("\"{}\"", s.replace('"', "\"\""))
    };
    let mut out = String::from(
        "Student,Assignment,Submitted,Result,Checks passed,Checks,Main lines,Problems\n",
    );
    for r in rows {
        out.push_str(&format!(
            "{},{},{},{},{},{},{},{}\n",
            q(&r.student),
            q(&r.title),
            q(&r.submitted),
            q(&r.status),
            r.checks_passed,
            r.checks_total,
            r.main_lines.map(|n| n.to_string()).unwrap_or_default(),
            q(&r.problems.join("; "))
        ));
    }
    out
}
