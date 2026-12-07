//! M6: island pictures are read on import, matched to their maps, and read
//! again with taught corrections.

use jeroo_io::engine::test_engine;
use jeroo_io::figures::{read_pictures, Example};
use jeroo_io::project::{import, InFile, Project};
use jeroo_io::verify::{read_all_pictures, verify_assignment, Status};
use std::path::PathBuf;
use std::process::Command;

fn root() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../..")
}

fn python() -> &'static str {
    if cfg!(windows) {
        "python"
    } else {
        "python3"
    }
}

/// A synthetic lab (engine/tests/vision_synth.py): PDF bytes and its map.
fn synthetic_lab() -> Option<(Vec<u8>, String)> {
    let script = r#"
import sys, base64, json
sys.path.insert(0, sys.argv[1])
import vision_synth as S
rows = S.random_map(4)
J = [(0, 0, "EAST"), (5, 7, "NORTH"), (12, 3, "SOUTH"), (20, 18, "WEST")]
pdf = S.lab_pdf([(S.render(rows, J), S.render(rows, [(1, 0, "SOUTH")]))])
print(json.dumps({"pdf": base64.b64encode(pdf).decode(), "jev": S.jev(rows)}))
"#;
    let out = Command::new(python())
        .args(["-c", script, root().join("engine/tests").to_str().unwrap()])
        .output()
        .ok()?;
    if !out.status.success() {
        eprintln!("skipped: {}", String::from_utf8_lossy(&out.stderr));
        return None;
    }
    let v: serde_json::Value = serde_json::from_slice(&out.stdout).ok()?;
    use base64::Engine as _;
    let pdf = base64::engine::general_purpose::STANDARD
        .decode(v["pdf"].as_str()?)
        .ok()?;
    Some((pdf, v["jev"].as_str()?.to_string()))
}

#[test]
fn pictures_are_read_on_import_and_taught() {
    let Some((pdf, jev)) = synthetic_lab() else {
        return;
    };
    let mut p = import(
        Project::default(),
        vec![
            InFile {
                name: "07.Test_Lab_1.pdf".into(),
                data: pdf,
            },
            InFile {
                name: "TestLab.jev".into(),
                data: jev.clone().into_bytes(),
            },
        ],
    )
    .project;
    let engine = test_engine();
    let notes = read_all_pictures(&mut p, &engine);
    assert!(
        notes.iter().any(|n| n.contains("1 starting and 1 ending")),
        "{notes:?} {:?}",
        p.assignments[0].figures_note
    );
    let a = &mut p.assignments[0];
    assert_eq!(a.figures.len(), 2);
    let start = &a.figures[0];
    assert_eq!(
        (start.role.as_str(), start.map.as_deref()),
        ("start", Some("TestLab.jev"))
    );
    assert!(
        start.calibrated && start.image.is_none(),
        "images are not stored"
    );
    let want: Vec<String> = jev.lines().map(String::from).collect();
    assert_eq!(start.rows, want, "start picture reads as the map");
    assert_eq!(start.jeroos.len(), 4);
    assert_eq!(a.figures[1].jeroos[0].dir, "SOUTH");
    // Nothing changed: not read again.
    assert!(read_all_pictures(&mut p, &engine).is_empty());

    // A correction is a taught example; the pictures are read again with it.
    let a = &mut p.assignments[0];
    let dr = a.figures[0].align["dr"].as_i64().unwrap() as i32;
    let dc = a.figures[0].align["dc"].as_i64().unwrap() as i32;
    let cls = match want[3].as_bytes()[3] {
        b'N' => "clear",
        _ => "net",
    };
    a.examples.push(Example {
        page: 1,
        index: 0,
        r: 3 + dr,
        c: 3 + dc,
        cls: cls.into(),
    });
    let figs = read_pictures(a, &engine, true).unwrap();
    assert!(figs[0].image.as_deref().unwrap_or("").starts_with("iVBOR"));
    let got = a.figures[0].rows[3].as_bytes()[3];
    assert_eq!(
        got,
        if cls == "net" { b'N' } else { b'.' },
        "the taught cell reads as taught"
    );
    let r = verify_assignment(a, &engine);
    let c = r
        .checks
        .iter()
        .find(|c| c.id == "pictures")
        .expect("pictures check");
    assert!(matches!(c.status, Status::Pass | Status::Warn));
}

/// The real course zip (not committed): every picture matched to the right map.
#[test]
fn course_pictures_match_their_maps() {
    let p = root().join("corpus/Jeroo_Assignments.zip");
    let Ok(data) = std::fs::read(&p) else {
        eprintln!("skipped: {} not present", p.display());
        return;
    };
    let engine = test_engine();
    let mut project = import(
        Project::default(),
        vec![InFile {
            name: "x.zip".into(),
            data,
        }],
    )
    .project;
    let notes = read_all_pictures(&mut project, &engine);
    if project
        .assignments
        .iter()
        .any(|a| a.figures_note.as_deref().unwrap_or("").contains("install"))
    {
        eprintln!("skipped: picture support not installed: {notes:?}");
        return;
    }
    let h = project
        .assignments
        .iter()
        .find(|a| a.name == "Harvester")
        .unwrap();
    let maps: Vec<(&str, &str)> = h
        .figures
        .iter()
        .map(|f| (f.role.as_str(), f.map.as_deref().unwrap_or("-")))
        .collect();
    assert_eq!(
        maps,
        [
            ("start", "Harvester2a.jev"),
            ("end", "Harvester2a.jev"),
            ("start", "Harvester2b.jev"),
            ("end", "Harvester2b.jev")
        ]
    );
    for a in &project.assignments {
        for f in &a.figures {
            // Every tile reads with confidence; only a Jeroo in an ending
            // picture (never seen in that spot before) may ask to be confirmed.
            let unsure: Vec<_> = f
                .uncertain
                .iter()
                .filter(|rc| f.role != "end" || !f.jeroos.iter().any(|j| [j.row, j.col] == **rc))
                .collect();
            assert!(
                unsure.is_empty(),
                "{} p{} #{}: {:?}",
                a.name,
                f.page,
                f.index,
                f.uncertain
            );
        }
    }
}

/// The real course zip: each course solution meets the goal read from its
/// lab's pictures, on every map; a wrong program does not.
#[test]
fn course_solutions_meet_the_goals_in_their_pictures() {
    let p = root().join("corpus/Jeroo_Assignments.zip");
    let Ok(data) = std::fs::read(&p) else {
        eprintln!("skipped: {} not present", p.display());
        return;
    };
    let engine = test_engine();
    let mut project = import(
        Project::default(),
        vec![InFile {
            name: "x.zip".into(),
            data,
        }],
    )
    .project;
    read_all_pictures(&mut project, &engine);
    if project.assignments.iter().all(|a| a.goals.is_empty()) {
        eprintln!("skipped: picture support not installed");
        return;
    }
    for name in ["Harvester", "Maze_Four", "Real_Maze", "Super_Maze"] {
        let a = project.assignments.iter().find(|a| a.name == name).unwrap();
        assert_eq!(a.goals.len(), a.maps.len(), "{name}: one goal per map");
        let r = verify_assignment(a, &engine);
        let goals: Vec<_> = r
            .checks
            .iter()
            .filter(|c| c.id.starts_with("goal:"))
            .collect();
        assert_eq!(goals.len(), a.maps.len());
        for c in goals {
            assert!(
                matches!(c.status, Status::Pass),
                "{name}: {} {:?}",
                c.label,
                c.detail
            );
        }
    }
    // Stopping one step early is caught.
    let mut a = project
        .assignments
        .iter()
        .find(|a| a.name == "Maze_Four")
        .unwrap()
        .clone();
    let code = a.code.as_ref().unwrap().text().replace(
        "while not (self.isNet(AHEAD) and self.isFlower(HERE)):",
        "while not self.isFlower(AHEAD):",
    );
    a.code.as_mut().unwrap().data = code.into_bytes();
    let r = verify_assignment(&a, &engine);
    let c = r
        .checks
        .iter()
        .find(|c| c.id == "goal:MazeFour.jev")
        .unwrap();
    assert!(matches!(c.status, Status::Fail), "{:?}", c);
    assert!(
        c.detail
            .as_deref()
            .unwrap()
            .contains("should end at (12, 11)")
            || c.detail
                .as_deref()
                .unwrap()
                .contains("no Jeroo ends at (12, 11)"),
        "{:?}",
        c.detail
    );
}

#[test]
fn course_labs_are_solved_from_their_pictures() {
    let p = root().join("corpus/Jeroo_Assignments.zip");
    let Ok(data) = std::fs::read(&p) else {
        eprintln!("skipped: {} not present", p.display());
        return;
    };
    let engine = test_engine();
    let mut project = import(
        Project::default(),
        vec![InFile {
            name: "x.zip".into(),
            data,
        }],
    )
    .project;
    jeroo_io::verify::read_rules(&mut project, &engine);
    read_all_pictures(&mut project, &engine);
    if project.assignments.iter().all(|a| a.goals.is_empty()) {
        eprintln!("skipped: picture support not installed");
        return;
    }
    for name in ["Harvester", "Maze_Four", "Real_Maze", "Super_Maze"] {
        let mut a = project
            .assignments
            .iter()
            .find(|a| a.name == name)
            .unwrap()
            .clone();
        a.code = None;
        let s = jeroo_io::solve::solve_assignment(&a, &engine);
        let best = s
            .solution
            .best
            .as_ref()
            .unwrap_or_else(|| panic!("{name}: no solution: {:?}", s.solution.notes));
        eprintln!(
            "{name}: {} tier {:?} lines {}\n{}",
            best.how,
            best.eval.tier,
            best.eval.lines,
            s.code.as_deref().unwrap()
        );
        assert!(best.eval.goal_ok, "{name}");
        assert!(s.verified, "{name}: {:?}", s.report);
        // Once the user confirms the rules, the gate passes outright.
        for r in &mut a.rules {
            r.confirmed = true;
        }
        a.target_tier = s.tier;
        a.code = Some(jeroo_io::project::FileEntry::new(
            "x.jsc",
            s.code.clone().unwrap().into_bytes(),
        ));
        let r = verify_assignment(&a, &engine);
        for c in &r.checks {
            assert!(
                !matches!(c.status, Status::Fail),
                "{name}: {} {:?}",
                c.label,
                c.detail
            );
        }
        assert!(r
            .checks
            .iter()
            .any(|c| c.id.starts_with("goal:") && matches!(c.status, Status::Pass)));
    }
}

/// One PDF, maps whose names do not match it: each map's assignment borrows
/// the PDF whose pictures show it, and gets a goal from them.
#[test]
fn a_pdf_is_shared_with_the_maps_it_pictures() {
    let p = root().join("corpus/Jeroo_Assignments.zip");
    let Ok(zip) = std::fs::read(&p) else {
        eprintln!("skipped: {} not present", p.display());
        return;
    };
    let entries = jeroo_io::zipio::read_zip(&zip).unwrap();
    let get = |n: &str| {
        entries
            .iter()
            .find(|e| e.path.ends_with(n))
            .unwrap()
            .data
            .clone()
    };
    let files = vec![
        InFile {
            name: "DKMaps1.pdf".into(),
            data: get("05d.Real_Maze_1.pdf"),
        },
        InFile {
            name: "KONG1.jev".into(),
            data: get("Real_Maze/RealMaze.jev"),
        },
        InFile {
            name: "KONG2.jev".into(),
            data: get("Real_Maze/RealMaze2.jev"),
        },
    ];
    let engine = test_engine();
    let mut project = import(Project::default(), files).project;
    let notes = read_all_pictures(&mut project, &engine);
    if project
        .assignments
        .iter()
        .any(|a| a.figures_note.as_deref().unwrap_or("").contains("install"))
    {
        eprintln!("skipped: picture support not installed: {notes:?}");
        return;
    }
    let names: Vec<&str> = project
        .assignments
        .iter()
        .map(|a| a.name.as_str())
        .collect();
    for a in project.assignments.iter().filter(|a| !a.maps.is_empty()) {
        assert!(
            a.pdf.is_some(),
            "{} got no PDF: {names:?} {notes:?}",
            a.name
        );
        assert!(!a.goals.is_empty(), "{} got no goal: {notes:?}", a.name);
    }
    assert!(
        notes.iter().any(|n| n.contains("uses DKMaps1.pdf")),
        "{notes:?}"
    );
}
