//! Zip reading and writing in the course layout (docs/PLAN.md §5.5):
//!
//! ```text
//! Harvester/05a.Harvester_2_1.pdf   the PDF under its own (cleaned) name
//! Harvester/Harvester2a.jev         maps under their own names, sorted
//! Harvester/Harvester2b.jev
//! Harvester/Harvester.jsc           code renamed after the folder
//! Maze_Four/...                     assignments sorted by name
//! All_In_One/All.jsc                extra files last, in imported order
//! ```
//!
//! Only file entries are written (no folder entries), all deflated, and
//! unchanged files keep the date they had in an imported zip.

use crate::project::{Assignment, FileEntry, Project, Stamp, FORMAT};
use jeroo_core::jsc;
use jeroo_core::names::strip_upload_prefix;
use std::io::{Cursor, Read, Write};
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, DateTime, ZipArchive, ZipWriter};

/// Refuse zips that inflate past this (protects against zip bombs).
const MAX_UNPACKED: u64 = 256 * 1024 * 1024;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ZipItem {
    pub path: String,
    pub data: Vec<u8>,
    pub modified: Option<Stamp>,
}

pub fn read_zip(bytes: &[u8]) -> Result<Vec<ZipItem>, String> {
    let mut z = ZipArchive::new(Cursor::new(bytes)).map_err(|e| e.to_string())?;
    let mut out = Vec::new();
    let mut total = 0u64;
    for i in 0..z.len() {
        let mut f = z.by_index(i).map_err(|e| e.to_string())?;
        if f.is_dir() {
            continue;
        }
        let path = f.name().replace('\\', "/");
        // Never trust paths: no absolute paths, no `..`.
        if path.starts_with('/')
            || path.split('/').any(|p| p == "..")
            || f.enclosed_name().is_none()
        {
            return Err(format!("unsafe path in zip: {path}"));
        }
        total += f.size();
        if total > MAX_UNPACKED {
            return Err("zip is too large when unpacked".into());
        }
        let mut data = Vec::with_capacity(f.size() as usize);
        f.read_to_end(&mut data)
            .map_err(|e| format!("{path}: {e}"))?;
        let modified = f.last_modified().map(|d| Stamp {
            year: d.year(),
            month: d.month(),
            day: d.day(),
            hour: d.hour(),
            minute: d.minute(),
            second: d.second(),
        });
        out.push(ZipItem {
            path,
            data,
            modified,
        });
    }
    Ok(out)
}

fn ext(name: &str) -> String {
    name.rsplit_once('.')
        .map(|(_, e)| e.to_ascii_lowercase())
        .unwrap_or_default()
}

/// Fold a zip's entries into the project: a saved project, or an
/// assignments zip with one folder per assignment. Loose root files are
/// handed back for pairing by name.
pub(crate) fn import_zip(
    project: &mut Project,
    mut items: Vec<ZipItem>,
    label: &str,
    loose: &mut Vec<(String, Vec<u8>, Option<Stamp>)>,
    notes: &mut Vec<String>,
) {
    if let Some(manifest) = items.iter().find(|i| i.path == "project.json") {
        match serde_json::from_slice::<Project>(&manifest.data) {
            Ok(p) if p.format == FORMAT => {
                let n = p.assignments.len();
                for a in p.assignments {
                    project.put(a);
                }
                for e in p.extras {
                    put_extra(project, e);
                }
                notes.push(format!("{label}: opened project with {n} assignment(s)"));
            }
            Ok(_) => notes.push(format!(
                "{label}: project.json is not a Jeroo Studio project"
            )),
            Err(e) => notes.push(format!("{label}: project.json is damaged ({e})")),
        }
        return;
    }

    // A zip of a folder that holds the assignment folders: unwrap it.
    while items.len() > 1 {
        let top = items[0].path.split('/').next().unwrap_or("").to_string();
        let wrapped = items.iter().all(|i| {
            let mut parts = i.path.split('/');
            parts.next() == Some(top.as_str()) && i.path.matches('/').count() >= 2
        });
        if !wrapped {
            break;
        }
        for i in &mut items {
            i.path = i.path[top.len() + 1..].to_string();
        }
    }

    let mut groups: Vec<(String, Vec<ZipItem>)> = Vec::new();
    for it in items {
        match it.path.split_once('/') {
            None => loose.push((it.path, it.data, it.modified)),
            Some((folder, _)) => match groups.iter_mut().find(|(f, _)| f == folder) {
                Some((_, v)) => v.push(it),
                None => groups.push((folder.to_string(), vec![it])),
            },
        }
    }

    let mut added = 0;
    for (folder, files) in groups {
        let is_assignment = files.iter().any(|f| {
            !f.path[folder.len() + 1..].contains('/')
                && matches!(ext(&f.path).as_str(), "pdf" | "jev")
        });
        if !is_assignment {
            for f in files {
                put_extra(
                    project,
                    FileEntry {
                        name: f.path,
                        data: f.data,
                        modified: f.modified,
                    },
                );
            }
            continue;
        }
        let name = strip_upload_prefix(&folder).to_string();
        let mut a = Assignment::new(&name);
        let wanted_code = format!("{name}.jsc");
        let codes: Vec<&ZipItem> = files
            .iter()
            .filter(|f| !f.path[folder.len() + 1..].contains('/') && ext(&f.path) == "jsc")
            .collect();
        let code_path = codes
            .iter()
            .find(|f| f.path.ends_with(&format!("/{wanted_code}")))
            .or(if codes.len() == 1 {
                codes.first()
            } else {
                None
            })
            .map(|f| f.path.clone());
        for f in files {
            let rel = &f.path[folder.len() + 1..];
            let file = strip_upload_prefix(rel).to_string();
            let entry = FileEntry {
                name: file.clone(),
                data: f.data,
                modified: f.modified,
            };
            let nested = rel.contains('/');
            match ext(rel).as_str() {
                "pdf" if !nested && a.pdf.is_none() => a.pdf = Some(entry),
                "jev" if !nested => match jeroo_core::jev::parse(&entry.text()) {
                    Ok(_) => a.maps.push(entry),
                    Err(e) => notes.push(format!("{name}/{file}: skipped, not a valid map ({e})")),
                },
                "jsc" if Some(&f.path) == code_path.as_ref() => a.code = Some(entry),
                _ => put_extra(
                    project,
                    FileEntry {
                        name: f.path,
                        data: entry.data,
                        modified: entry.modified,
                    },
                ),
            }
        }
        if project.assignments.iter().any(|x| x.name == name) {
            notes.push(format!("{name}: replaced by the copy in {label}"));
        }
        project.put(a);
        added += 1;
    }
    notes.push(format!("{label}: {added} assignment(s)"));
}

fn put_extra(project: &mut Project, e: FileEntry) {
    match project.extras.iter().position(|x| x.name == e.name) {
        Some(i) => project.extras[i] = e,
        None => project.extras.push(e),
    }
}

// ---------------------------------------------------------------------------
// Export

/// One file to write into the assignments zip.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
pub struct ExportItem {
    pub path: String,
    #[serde(skip)]
    pub data: Vec<u8>,
    pub bytes: usize,
    #[serde(skip)]
    pub modified: Stamp,
    /// `pdf`, `map`, `code` or `extra`.
    pub kind: &'static str,
    /// For code: true when export rewrote it (comments or layout).
    pub rewritten: bool,
}

/// Characters Windows does not allow in file names become `_`.
pub fn safe_file_name(name: &str) -> String {
    let s: String = name
        .chars()
        .map(|c| {
            if c.is_control() || r#"\/:*?"<>|"#.contains(c) {
                '_'
            } else {
                c
            }
        })
        .collect();
    let s = s.trim_end_matches(['.', ' ']).trim().to_string();
    if s.is_empty() {
        "Assignment".into()
    } else {
        s
    }
}

/// Code as it will be written: native layout, no comments. Code that does
/// not parse is returned unchanged (verification fails it first).
pub fn export_code(text: &str) -> String {
    jsc::normalize(text).unwrap_or_else(|_| text.to_string())
}

/// The zip's files in order, with the code rewritten.
pub fn export_items(project: &Project) -> Vec<ExportItem> {
    let now = now_stamp();
    let item = |path: String, data: Vec<u8>, orig: &FileEntry, kind, rewritten: bool| ExportItem {
        bytes: data.len(),
        modified: if rewritten {
            now
        } else {
            orig.modified.unwrap_or(now)
        },
        path,
        data,
        kind,
        rewritten,
    };
    let mut out = Vec::new();
    for a in project.sorted() {
        let folder = safe_file_name(&a.name);
        if let Some(pdf) = &a.pdf {
            let n = safe_file_name(strip_upload_prefix(&pdf.name));
            out.push(item(
                format!("{folder}/{n}"),
                pdf.data.clone(),
                pdf,
                "pdf",
                false,
            ));
        }
        let mut maps: Vec<&FileEntry> = a.maps.iter().collect();
        maps.sort_by(|x, y| x.name.cmp(&y.name));
        for m in maps {
            let n = safe_file_name(strip_upload_prefix(&m.name));
            out.push(item(
                format!("{folder}/{n}"),
                m.data.clone(),
                m,
                "map",
                false,
            ));
        }
        if let Some(c) = &a.code {
            let text = export_code(&c.text());
            let rewritten = text.as_bytes() != c.data.as_slice();
            out.push(item(
                format!("{folder}/{folder}.jsc"),
                text.into_bytes(),
                c,
                "code",
                rewritten,
            ));
        }
    }
    for e in &project.extras {
        let (data, rewritten) = if ext(&e.name) == "jsc" {
            let t = export_code(&e.text());
            let r = t.as_bytes() != e.data.as_slice();
            (t.into_bytes(), r)
        } else {
            (e.data.clone(), false)
        };
        out.push(item(e.name.clone(), data, e, "extra", rewritten));
    }
    out
}

pub fn write_zip(items: &[ExportItem]) -> Result<Vec<u8>, String> {
    let mut z = ZipWriter::new(Cursor::new(Vec::new()));
    for it in items {
        let s = it.modified;
        let when = DateTime::from_date_and_time(s.year, s.month, s.day, s.hour, s.minute, s.second)
            .unwrap_or_default();
        let opts = SimpleFileOptions::default()
            .compression_method(CompressionMethod::Deflated)
            .unix_permissions(0o644)
            .last_modified_time(when);
        z.start_file(it.path.as_str(), opts)
            .map_err(|e| e.to_string())?;
        z.write_all(&it.data).map_err(|e| e.to_string())?;
    }
    Ok(z.finish().map_err(|e| e.to_string())?.into_inner())
}

/// A `.jstudio` project file: a zip holding `project.json`.
pub fn save_project(project: &Project) -> Result<Vec<u8>, String> {
    let json = serde_json::to_vec_pretty(project).map_err(|e| e.to_string())?;
    let item = ExportItem {
        path: "project.json".into(),
        bytes: json.len(),
        data: json,
        modified: now_stamp(),
        kind: "extra",
        rewritten: false,
    };
    write_zip(&[item])
}

/// Current UTC time as a zip date (zips carry no time zone).
pub fn now_stamp() -> Stamp {
    let secs = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0);
    let days = secs.div_euclid(86_400);
    let rem = secs.rem_euclid(86_400);
    // Civil-from-days (Howard Hinnant's algorithm).
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = (doy - (153 * mp + 2) / 5 + 1) as u8;
    let month = if mp < 10 { mp + 3 } else { mp - 9 } as u8;
    let year = (yoe + era * 400 + i64::from(month <= 2)) as u16;
    Stamp {
        year: year.max(1980),
        month,
        day,
        hour: (rem / 3600) as u8,
        minute: (rem % 3600 / 60) as u8,
        second: (rem % 60) as u8 & !1,
    }
}
