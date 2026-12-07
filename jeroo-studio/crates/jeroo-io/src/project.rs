//! The project: every assignment the user has open, with its PDF, maps and
//! code, plus extra files carried through unchanged (for example the
//! `All_In_One/All.jsc` folder in the course zip).
//!
//! File bytes are kept exactly as imported so an imported zip exports with
//! the same contents. Only code is rewritten on export, into the native,
//! comment-free layout.

use base64::Engine as _;
use jeroo_core::names::{assignment_name, strip_upload_prefix};
use jeroo_core::rules::Rule;
use jeroo_core::{jev, jsc};
use serde::{Deserialize, Serialize};

pub const FORMAT: &str = "jeroo-studio-project";
pub const VERSION: u32 = 1;

/// A file's modification time as a zip stores it (no time zone).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct Stamp {
    pub year: u16,
    pub month: u8,
    pub day: u8,
    pub hour: u8,
    pub minute: u8,
    pub second: u8,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct FileEntry {
    /// File name. For extras, the full path inside the zip.
    pub name: String,
    #[serde(with = "b64")]
    pub data: Vec<u8>,
    /// Kept from an imported zip so unchanged files keep their date.
    #[serde(default)]
    pub modified: Option<Stamp>,
}

impl FileEntry {
    pub fn new(name: impl Into<String>, data: impl Into<Vec<u8>>) -> Self {
        FileEntry {
            name: name.into(),
            data: data.into(),
            modified: None,
        }
    }

    pub fn text(&self) -> String {
        String::from_utf8_lossy(&self.data).into_owned()
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Assignment {
    /// Folder name in the zip, e.g. `Real_Maze`.
    pub name: String,
    pub pdf: Option<FileEntry>,
    pub maps: Vec<FileEntry>,
    pub code: Option<FileEntry>,
    /// Rules read from the PDF (or added by the user). Each must be
    /// confirmed before export.
    #[serde(default)]
    pub rules: Vec<Rule>,
    /// Credit tier to aim for; `None` means the highest tier listed.
    #[serde(default)]
    pub target_tier: Option<u32>,
    /// Fingerprint of the PDF the rules were read from, so a changed PDF
    /// is read again and an unchanged one is not.
    #[serde(default)]
    pub rules_from: Option<String>,
    /// Why the PDF could not be read, if it could not.
    #[serde(default)]
    pub rules_note: Option<String>,
    /// Island pictures read from the PDF (M6).
    #[serde(default)]
    pub figures: Vec<crate::figures::Figure>,
    /// Cells the user taught or corrected on the pictures.
    #[serde(default)]
    pub examples: Vec<crate::figures::Example>,
    /// What the pictures were read from (PDF, maps, examples).
    #[serde(default)]
    pub figures_from: Option<String>,
    #[serde(default)]
    pub figures_note: Option<String>,
    /// What the lab asks for on each map (M7): built from the pictures,
    /// or set by the user (`source: "user"`, kept when pictures change).
    #[serde(default)]
    pub goals: Vec<jeroo_core::goal::MapGoal>,
    /// Set when the assignment came from a teacher's assignment file (M15).
    #[serde(default)]
    pub classroom: Option<crate::classroom::ClassInfo>,
}

impl Assignment {
    pub fn new(name: impl Into<String>) -> Self {
        Assignment {
            name: name.into(),
            pdf: None,
            maps: vec![],
            code: None,
            rules: vec![],
            target_tier: None,
            rules_from: None,
            rules_note: None,
            figures: vec![],
            examples: vec![],
            figures_from: None,
            figures_note: None,
            goals: vec![],
            classroom: None,
        }
    }

    /// The code file name on export: the folder name plus `.jsc`.
    pub fn code_file_name(&self) -> String {
        format!("{}.jsc", self.name)
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Project {
    pub format: String,
    pub version: u32,
    pub assignments: Vec<Assignment>,
    #[serde(default)]
    pub extras: Vec<FileEntry>,
}

impl Default for Project {
    fn default() -> Self {
        Project {
            format: FORMAT.into(),
            version: VERSION,
            assignments: vec![],
            extras: vec![],
        }
    }
}

impl Project {
    /// Assignments in export order: by name, ignoring case.
    pub fn sorted(&self) -> Vec<&Assignment> {
        let mut v: Vec<&Assignment> = self.assignments.iter().collect();
        v.sort_by(|a, b| {
            a.name
                .to_lowercase()
                .cmp(&b.name.to_lowercase())
                .then(a.name.cmp(&b.name))
        });
        v
    }

    pub fn get_mut(&mut self, name: &str) -> Option<&mut Assignment> {
        self.assignments.iter_mut().find(|a| a.name == name)
    }

    fn get_or_add(&mut self, name: &str) -> &mut Assignment {
        if let Some(i) = self.assignments.iter().position(|a| a.name == name) {
            &mut self.assignments[i]
        } else {
            self.assignments.push(Assignment::new(name));
            self.assignments.last_mut().unwrap()
        }
    }

    /// Replace or add a whole assignment (same name replaces).
    pub fn put(&mut self, a: Assignment) {
        match self.assignments.iter().position(|x| x.name == a.name) {
            Some(i) => self.assignments[i] = a,
            None => self.assignments.push(a),
        }
    }
}

// ---------------------------------------------------------------------------
// Pairing loose files with assignments

/// Lowercase letters and digits only: `Real_Maze` and `RealMaze` match.
pub fn key(s: &str) -> String {
    s.chars()
        .filter(|c| c.is_ascii_alphanumeric())
        .map(|c| c.to_ascii_lowercase())
        .collect()
}

/// Key of a map or code file stem without a trailing variant such as `2`,
/// `2a` or `_1`: `Harvester2a` -> `harvester`, `RealMaze2` -> `realmaze`.
fn variant_key(stem: &str) -> String {
    let k = key(stem);
    let b = k.as_bytes();
    let mut end = b.len();
    if end > 1 && b[end - 1].is_ascii_alphabetic() && b[end - 2].is_ascii_digit() {
        end -= 1;
    }
    while end > 0 && b[end - 1].is_ascii_digit() {
        end -= 1;
    }
    if end == 0 {
        return k; // all digits: keep as is
    }
    k[..end].to_string()
}

fn stem(file: &str) -> &str {
    file.rsplit_once('.').map_or(file, |(s, _)| s)
}

/// Assignment name for a map or code file that matches no PDF.
fn name_from_stem(file: &str) -> String {
    assignment_name(&format!("{}.pdf", stem(file)))
}

/// Pick the assignment a map or code file belongs to: exact key first, then
/// the variant-stripped key, then the longest assignment key it starts with.
fn find_assignment(p: &Project, file: &str) -> Option<String> {
    let full = key(stem(file));
    let var = variant_key(stem(file));
    let keys: Vec<(String, &str)> = p
        .assignments
        .iter()
        .map(|a| (key(&a.name), a.name.as_str()))
        .collect();
    for want in [&full, &var] {
        if let Some((_, n)) = keys.iter().find(|(k, _)| k == want) {
            return Some(n.to_string());
        }
    }
    if let Some(n) = keys
        .iter()
        .filter(|(k, _)| !k.is_empty() && full.starts_with(k.as_str()))
        .max_by_key(|(k, _)| k.len())
    {
        return Some(n.1.to_string());
    }
    // KONG2.jev beside a map-only KONG1: one set of maps for one program.
    p.assignments
        .iter()
        .find(|a| {
            a.pdf.is_none() && !a.maps.is_empty() && var != full && variant_key(&a.name) == var
        })
        .map(|a| a.name.clone())
}

/// `KONG1` -> `KONG`: the name without its map number.
fn group_name(name: &str) -> String {
    let t = name.trim_end_matches(|c: char| c.is_ascii_digit());
    let t = t.trim_end_matches(['_', '-', ' ']);
    if t.is_empty() {
        name.to_string()
    } else {
        t.to_string()
    }
}

// ---------------------------------------------------------------------------
// Import

/// A file handed to `import`: a name (may include folders) and its bytes.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct InFile {
    pub name: String,
    #[serde(with = "b64")]
    pub data: Vec<u8>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Imported {
    pub project: Project,
    /// One line per notable thing: what was added, replaced, or skipped.
    pub notes: Vec<String>,
}

fn ext(name: &str) -> String {
    name.rsplit_once('.')
        .map(|(_, e)| e.to_ascii_lowercase())
        .unwrap_or_default()
}

fn base_name(path: &str) -> &str {
    path.rsplit(['/', '\\']).next().unwrap_or(path)
}

/// Add files to a project. Zips are opened (an assignments zip or a saved
/// `.jstudio` project); PDFs, maps and code are paired by name; anything
/// else is skipped with a note. PDFs are added before maps and code so
/// pairing sees every assignment.
pub fn import(mut project: Project, files: Vec<InFile>) -> Imported {
    let mut notes = Vec::new();
    let mut loose: Vec<(String, Vec<u8>, Option<Stamp>)> = Vec::new();
    for f in files {
        match ext(&f.name).as_str() {
            "zip" | "jstudio" => match crate::zipio::read_zip(&f.data) {
                Ok(entries) => {
                    let label = strip_upload_prefix(base_name(&f.name)).to_string();
                    crate::zipio::import_zip(&mut project, entries, &label, &mut loose, &mut notes)
                }
                Err(e) => notes.push(format!("{}: not a readable zip ({e})", base_name(&f.name))),
            },
            crate::classroom::PACK_EXT => match crate::classroom::open_pack(&f.data) {
                Ok(a) => crate::classroom::add_pack(&mut project, a, &mut notes),
                Err(e) => notes.push(format!("{}: {e}", base_name(&f.name))),
            },
            crate::classroom::SUBMISSION_EXT => notes.push(format!(
                "{}: a student's submission; open it in Classroom, Grade",
                base_name(&f.name)
            )),
            _ => loose.push((f.name, f.data, None)),
        }
    }
    add_loose(&mut project, loose, &mut notes);
    Imported { project, notes }
}

pub(crate) fn add_loose(
    project: &mut Project,
    mut loose: Vec<(String, Vec<u8>, Option<Stamp>)>,
    notes: &mut Vec<String>,
) {
    let rank = |n: &str| match ext(n).as_str() {
        "pdf" => 0,
        "jev" => 1,
        "jsc" => 2,
        _ => 3,
    };
    loose.sort_by_key(|(n, _, _)| rank(n));
    for (path, data, modified) in loose {
        let file = strip_upload_prefix(base_name(&path)).to_string();
        let entry = FileEntry {
            name: file.clone(),
            data,
            modified,
        };
        match ext(&file).as_str() {
            "pdf" => {
                let name = assignment_name(&file);
                let a = project.get_or_add(&name);
                if a.pdf.as_ref().is_some_and(|p| p.data == entry.data) {
                    continue; // the same file again
                }
                if a.pdf.is_some() {
                    notes.push(format!("{name}: replaced the PDF with {file}"));
                } else {
                    notes.push(format!("{name}: added {file}"));
                }
                a.pdf = Some(entry);
            }
            "jev" => {
                if let Err(e) = jev::parse(&entry.text()) {
                    notes.push(format!("{file}: skipped, not a valid map ({e})"));
                    continue;
                }
                let mut name =
                    find_assignment(project, &file).unwrap_or_else(|| name_from_stem(&file));
                // A second numbered map joins a map-only assignment: name it
                // after the set (KONG1 + KONG2 -> KONG).
                if let Some(a) = project.assignments.iter_mut().find(|a| a.name == name) {
                    let group = group_name(&a.name);
                    if a.pdf.is_none()
                        && a.code.is_none()
                        && group != a.name
                        && key(&group) == variant_key(stem(&file))
                        && key(&a.name) != key(stem(&file))
                    {
                        notes.push(format!(
                            "{group}: {} and {file} grouped, one program for all its maps",
                            a.name
                        ));
                        a.name = group.clone();
                        name = group;
                    }
                }
                let a = project.get_or_add(&name);
                match a.maps.iter().position(|m| m.name == file) {
                    Some(i) if a.maps[i].data == entry.data => {}
                    Some(i) => {
                        a.maps[i] = entry;
                        notes.push(format!("{name}: replaced map {file}"));
                    }
                    None => {
                        a.maps.push(entry);
                        notes.push(format!("{name}: added map {file}"));
                    }
                }
            }
            "jsc" => {
                let name = find_assignment(project, &file).unwrap_or_else(|| name_from_stem(&file));
                if let Err(e) = jsc::read(&entry.text()) {
                    notes.push(format!("{file}: has an error, fix it in the editor ({e})"));
                }
                let a = project.get_or_add(&name);
                if a.code.as_ref().is_some_and(|c| c.data == entry.data) {
                    continue;
                }
                notes.push(if a.code.is_some() {
                    format!("{name}: replaced the code with {file}")
                } else {
                    format!("{name}: added code {file}")
                });
                a.code = Some(entry);
            }
            _ => notes.push(format!(
                "{file}: skipped (not a PDF, .jev, .jsc, zip, project or assignment file)"
            )),
        }
    }
}

// ---------------------------------------------------------------------------

pub(crate) mod b64 {
    use super::*;
    use serde::{Deserializer, Serializer};

    pub fn serialize<S: Serializer>(v: &[u8], s: S) -> Result<S::Ok, S::Error> {
        s.serialize_str(&base64::engine::general_purpose::STANDARD.encode(v))
    }

    pub fn deserialize<'de, D: Deserializer<'de>>(d: D) -> Result<Vec<u8>, D::Error> {
        let s = String::deserialize(d)?;
        base64::engine::general_purpose::STANDARD
            .decode(s.as_bytes())
            .map_err(serde::de::Error::custom)
    }
}

/// Stable fingerprint of a file's bytes (FNV-1a, 64-bit, hex).
pub fn fingerprint(data: &[u8]) -> String {
    let mut h: u64 = 0xcbf2_9ce4_8422_2325;
    for b in data {
        h ^= *b as u64;
        h = h.wrapping_mul(0x0100_0000_01b3);
    }
    format!("{h:016x}")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn variant_keys() {
        assert_eq!(variant_key("Harvester2a"), "harvester");
        assert_eq!(variant_key("RealMaze2"), "realmaze");
        assert_eq!(variant_key("MazeFour"), "mazefour");
        assert_eq!(variant_key("Lab_1"), "lab");
        assert_eq!(variant_key("2024"), "2024");
    }

    fn map() -> Vec<u8> {
        (".".repeat(24) + "\n").repeat(24).into_bytes()
    }

    #[test]
    fn pairs_loose_files_by_name() {
        let files = vec![
            InFile {
                name: "f13640ca-Harvester2b.jev".into(),
                data: map(),
            },
            InFile {
                name: "MazeFour.jev".into(),
                data: map(),
            },
            InFile {
                name: "d9de8372-05a.Harvester_2_1.pdf".into(),
                data: b"%PDF".to_vec(),
            },
            InFile {
                name: "952feec3-05b.Maze_Four_2.pdf".into(),
                data: b"%PDF".to_vec(),
            },
            InFile {
                name: "Harvester2a.jev".into(),
                data: map(),
            },
            InFile {
                name: "Beautify.jev".into(),
                data: map(),
            },
            InFile {
                name: "7d9faedf-Beautify.jsc".into(),
                data: b"@PYTHON\n@@\nj = Jeroo()\n".to_vec(),
            },
            InFile {
                name: "notes.txt".into(),
                data: b"x".to_vec(),
            },
        ];
        let r = import(Project::default(), files);
        let p = &r.project;
        let names: Vec<_> = p.sorted().iter().map(|a| a.name.clone()).collect();
        assert_eq!(names, ["Beautify", "Harvester", "Maze_Four"]);
        let h = p
            .assignments
            .iter()
            .find(|a| a.name == "Harvester")
            .unwrap();
        assert_eq!(h.pdf.as_ref().unwrap().name, "05a.Harvester_2_1.pdf");
        let mut maps: Vec<_> = h.maps.iter().map(|m| m.name.as_str()).collect();
        maps.sort();
        assert_eq!(maps, ["Harvester2a.jev", "Harvester2b.jev"]);
        let b = p.assignments.iter().find(|a| a.name == "Beautify").unwrap();
        assert!(b.pdf.is_none() && b.code.is_some() && b.maps.len() == 1);
        assert!(r.notes.iter().any(|n| n.contains("notes.txt: skipped")));
    }

    #[test]
    fn bad_map_is_skipped() {
        let r = import(
            Project::default(),
            vec![InFile {
                name: "X.jev".into(),
                data: b"..".to_vec(),
            }],
        );
        assert!(r.project.assignments.is_empty());
        assert!(r.notes[0].contains("not a valid map"));
    }

    #[test]
    fn project_json_round_trips() {
        let mut p = Project::default();
        let mut a = Assignment::new("A");
        a.maps.push(FileEntry::new("A.jev", map()));
        p.put(a);
        let s = serde_json::to_string(&p).unwrap();
        assert_eq!(serde_json::from_str::<Project>(&s).unwrap(), p);
    }
}
