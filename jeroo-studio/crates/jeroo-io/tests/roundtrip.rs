//! M4 acceptance: an exported assignments zip imports and re-exports with
//! the same layout: same entries, order, bytes, dates and compression.

use jeroo_io::engine::test_engine;
use jeroo_io::project::{import, InFile, Project};
use jeroo_io::verify::{export_jsc, export_zip, NoCrossCheck, Status};
use jeroo_io::zipio::{read_zip, save_project};
use std::io::{Cursor, Read, Write};
use std::path::PathBuf;
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, DateTime, ZipArchive, ZipWriter};

fn root() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../..")
}

fn fx(name: &str) -> Vec<u8> {
    let p = root().join("crates/jeroo-core/tests/fixtures").join(name);
    let b = std::fs::read(&p).unwrap_or_else(|e| panic!("{}: {e}", p.display()));
    // Fixtures may be checked out with CRLF on Windows; the course files are LF.
    String::from_utf8(b)
        .unwrap()
        .replace("\r\n", "\n")
        .into_bytes()
}

/// Every entry of a zip: path, bytes, DOS date, compression, is-dir.
fn listing(bytes: &[u8]) -> Vec<(String, Vec<u8>, String, CompressionMethod)> {
    let mut z = ZipArchive::new(Cursor::new(bytes)).unwrap();
    (0..z.len())
        .map(|i| {
            let mut f = z.by_index(i).unwrap();
            assert!(!f.is_dir(), "folder entry {}", f.name());
            let mut d = Vec::new();
            f.read_to_end(&mut d).unwrap();
            let t = f.last_modified().unwrap();
            let when = format!(
                "{}-{:02}-{:02} {:02}:{:02}:{:02}",
                t.year(),
                t.month(),
                t.day(),
                t.hour(),
                t.minute(),
                t.second()
            );
            (f.name().to_string(), d, when, f.compression())
        })
        .collect()
}

/// A zip laid out like the course's Jeroo_Assignments.zip, with stand-in
/// PDFs (the real PDFs stay out of the repository).
fn course_like_zip() -> Vec<u8> {
    let pdf = |n: &str| format!("%PDF-1.5 stand-in for {n}\n").into_bytes();
    let entries: Vec<(&str, Vec<u8>, (u8, u8))> = vec![
        (
            "Harvester/05a.Harvester_2_1.pdf",
            pdf("Harvester"),
            (31, 54),
        ),
        ("Harvester/Harvester2a.jev", fx("Harvester2a.jev"), (33, 46)),
        ("Harvester/Harvester2b.jev", fx("Harvester2b.jev"), (33, 46)),
        ("Harvester/Harvester.jsc", fx("Harvester.jsc"), (48, 12)),
        ("Maze_Four/05b.Maze_Four_2.pdf", pdf("Maze_Four"), (31, 54)),
        ("Maze_Four/MazeFour.jev", fx("MazeFour.jev"), (33, 46)),
        ("Maze_Four/Maze_Four.jsc", fx("Maze_Four.jsc"), (48, 12)),
        ("Real_Maze/05d.Real_Maze_1.pdf", pdf("Real_Maze"), (31, 54)),
        ("Real_Maze/RealMaze.jev", fx("RealMaze.jev"), (33, 46)),
        ("Real_Maze/RealMaze2.jev", fx("RealMaze2.jev"), (33, 46)),
        ("Real_Maze/Real_Maze.jsc", fx("Real_Maze.jsc"), (48, 12)),
        (
            "Super_Maze/05c.Super_Maze_1.pdf",
            pdf("Super_Maze"),
            (31, 54),
        ),
        ("Super_Maze/SuperMaze.jev", fx("SuperMaze.jev"), (33, 46)),
        ("Super_Maze/Super_Maze.jsc", fx("Super_Maze.jsc"), (48, 12)),
        ("All_In_One/All.jsc", fx("All.jsc"), (48, 12)),
    ];
    let mut z = ZipWriter::new(Cursor::new(Vec::new()));
    for (path, data, (mi, s)) in entries {
        let opts = SimpleFileOptions::default()
            .compression_method(CompressionMethod::Deflated)
            .last_modified_time(DateTime::from_date_and_time(2026, 12, 2, 9, mi, s).unwrap());
        z.start_file(path, opts).unwrap();
        z.write_all(&data).unwrap();
    }
    z.finish().unwrap().into_inner()
}

fn round_trip(original: &[u8], label: &str) {
    let imported = import(
        Project::default(),
        vec![InFile {
            name: label.into(),
            data: original.to_vec(),
        }],
    );
    assert_eq!(
        imported.project.assignments.len(),
        4,
        "{:?}",
        imported.notes
    );
    let engine = test_engine();
    let out = export_zip(&imported.project, &engine, false).unwrap();
    for r in &out.plan.reports {
        assert!(r.ok, "{} failed: {:#?}", r.assignment, r.checks);
    }
    assert!(out.plan.ok && !out.forced);
    let zip = out.zip.expect("export allowed");
    let (a, b) = (listing(original), listing(&zip));
    let names = |l: &[(String, Vec<u8>, String, CompressionMethod)]| {
        l.iter().map(|e| e.0.clone()).collect::<Vec<_>>()
    };
    assert_eq!(names(&a), names(&b), "entry order");
    for (x, y) in a.iter().zip(&b) {
        assert_eq!(x.1, y.1, "bytes of {}", x.0);
        assert_eq!(x.2, y.2, "date of {}", x.0);
        assert_eq!(x.3, y.3, "compression of {}", x.0);
    }
}

#[test]
fn course_layout_round_trips() {
    round_trip(&course_like_zip(), "964d6f54-Jeroo_Assignments.zip");
}

/// The real course zip, when it is in corpus/ (it is not committed).
#[test]
fn real_course_zip_round_trips() {
    let p = root().join("corpus/Jeroo_Assignments.zip");
    match std::fs::read(&p) {
        Ok(b) => round_trip(&b, "Jeroo_Assignments.zip"),
        Err(_) => eprintln!("skipped: {} not present", p.display()),
    }
}

#[test]
fn project_file_round_trips() {
    let p = import(
        Project::default(),
        vec![InFile {
            name: "a.zip".into(),
            data: course_like_zip(),
        }],
    )
    .project;
    let saved = save_project(&p).unwrap();
    let back = import(
        Project::default(),
        vec![InFile {
            name: "x.jstudio".into(),
            data: saved,
        }],
    );
    assert_eq!(back.project, p, "{:?}", back.notes);
}

#[test]
fn export_is_refused_until_verified() {
    let mut p = import(
        Project::default(),
        vec![InFile {
            name: "a.zip".into(),
            data: course_like_zip(),
        }],
    )
    .project;
    // Break Maze_Four: hop straight into a net, and add a comment.
    let bad = "@PYTHON\n# wander\n@@\nj = Jeroo(1, 0, NORTH)\nj.hop()\n";
    p.get_mut("Maze_Four").unwrap().code.as_mut().unwrap().data = bad.as_bytes().to_vec();
    let engine = test_engine();
    let refused = export_zip(&p, &engine, false).unwrap();
    assert!(!refused.plan.ok && refused.zip.is_none());
    let r = refused
        .plan
        .reports
        .iter()
        .find(|r| r.assignment == "Maze_Four")
        .unwrap();
    let run = r
        .checks
        .iter()
        .find(|c| c.id == "run:MazeFour.jev")
        .unwrap();
    assert_eq!(run.status, Status::Fail);
    // Line 5 of the source (the comment is line 2): editor line numbers.
    assert_eq!(
        run.detail.as_deref(),
        Some("line 5: j hopped into a net at row 0, column 0"),
        "{run:?}"
    );

    // "Export anyway" writes the zip, still without the comment.
    let forced = export_zip(&p, &engine, true).unwrap();
    assert!(forced.forced);
    let files = read_zip(&forced.zip.unwrap()).unwrap();
    let code = files
        .iter()
        .find(|f| f.path == "Maze_Four/Maze_Four.jsc")
        .unwrap();
    assert_eq!(
        String::from_utf8_lossy(&code.data),
        "@PYTHON\n@@\nj = Jeroo(1, 0, NORTH)\nj.hop()\n"
    );

    // Without the Python engine nothing is cross-checked, so nothing exports.
    let a = p.get_mut("Real_Maze").unwrap().clone();
    let (rep, text) = export_jsc(&a, &NoCrossCheck, false);
    assert!(!rep.ok && text.is_none());
    assert!(rep
        .checks
        .iter()
        .any(|c| c.id.starts_with("agree:") && c.status == Status::Fail));
    let (rep, text) = export_jsc(&a, &engine, false);
    assert!(rep.ok, "{:#?}", rep.checks);
    assert_eq!(text.unwrap().as_bytes(), fx("Real_Maze.jsc"));
}

#[test]
fn loose_uploads_build_the_course_layout() {
    let files = vec![
        ("d9de8372-05a.Harvester_2_1.pdf", b"%PDF h".to_vec()),
        ("963ee082-Harvester2a.jev", fx("Harvester2a.jev")),
        ("f13640ca-Harvester2b.jev", fx("Harvester2b.jev")),
        ("Harvester_solution.jsc", fx("Harvester.jsc")),
        ("7f530570-MazeFour.jev", fx("MazeFour.jev")),
        ("952feec3-05b.Maze_Four_2.pdf", b"%PDF m".to_vec()),
        ("MazeFour.jsc", fx("Maze_Four.jsc")),
    ];
    let p = import(
        Project::default(),
        files
            .into_iter()
            .map(|(n, d)| InFile {
                name: n.into(),
                data: d,
            })
            .collect(),
    )
    .project;
    let out = export_zip(&p, &test_engine(), false).unwrap();
    assert!(out.plan.ok, "{:#?}", out.plan.reports);
    let paths: Vec<String> = read_zip(&out.zip.unwrap())
        .unwrap()
        .into_iter()
        .map(|f| f.path)
        .collect();
    assert_eq!(
        paths,
        [
            "Harvester/05a.Harvester_2_1.pdf",
            "Harvester/Harvester2a.jev",
            "Harvester/Harvester2b.jev",
            "Harvester/Harvester.jsc",
            "Maze_Four/05b.Maze_Four_2.pdf",
            "Maze_Four/MazeFour.jev",
            "Maze_Four/Maze_Four.jsc",
        ]
    );
}

#[test]
fn unsafe_zip_paths_are_rejected() {
    let mut z = ZipWriter::new(Cursor::new(Vec::new()));
    z.start_file("../evil.jsc", SimpleFileOptions::default())
        .unwrap();
    z.write_all(b"x").unwrap();
    let bytes = z.finish().unwrap().into_inner();
    assert!(read_zip(&bytes).is_err());
    let r = import(
        Project::default(),
        vec![InFile {
            name: "e.zip".into(),
            data: bytes,
        }],
    );
    assert!(r.notes[0].contains("not a readable zip"));
}
