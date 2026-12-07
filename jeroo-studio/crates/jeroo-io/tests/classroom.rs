//! M15: a teacher publishes an assignment file, a student opens it and
//! submits, the teacher grades: each submission is run again.

use jeroo_core::goal::{MapGoal, Pose, StartPose};
use jeroo_core::island::Dir;
use jeroo_core::rules::Rule;
use jeroo_io::classroom::{grade, grades_csv, open_pack, publish, submit, GradeRow, PublishMeta};
use jeroo_io::engine::test_engine;
use jeroo_io::project::{import, Assignment, FileEntry, InFile, Project};

fn lab() -> Assignment {
    let mut a = Assignment::new("Two_Hops");
    a.pdf = Some(FileEntry::new("Two_Hops.pdf", b"%PDF-1.4 sheet".to_vec()));
    a.maps = vec![FileEntry::new(
        "TwoHops.jev",
        (".".repeat(24) + "\n").repeat(24).into_bytes(),
    )];
    a.code = Some(FileEntry::new(
        "Two_Hops.jsc",
        b"@PYTHON\n@@\nj = Jeroo(0, 0, EAST)\nj.hop(2)\n".to_vec(),
    ));
    a.goals = vec![MapGoal {
        map: "TwoHops.jev".into(),
        start: vec![StartPose {
            row: 0,
            col: 0,
            dir: Dir::East,
            flowers: None,
        }],
        end: vec![Pose {
            row: 0,
            col: 2,
            dir: Some(Dir::East),
        }],
        flowers: vec![],
        nets: vec![],
        ignore: vec![],
        unsure: vec![],
        source: "user".into(),
        confidence: 1.0,
    }];
    a
}

fn meta() -> PublishMeta {
    serde_json::from_value(serde_json::json!({
        "title": "Two hops", "teacher": "Ms. Rivera", "due": "2026-12-18", "notes": "Use hop(2).", "starter_code": false
    }))
    .unwrap()
}

fn with_code(a: &Assignment, code: &str) -> Assignment {
    let mut a = a.clone();
    a.code = Some(FileEntry::new(a.code_file_name(), code.as_bytes().to_vec()));
    a
}

#[test]
fn publish_needs_a_map_and_confirmed_rules() {
    let mut a = lab();
    a.rules = vec![serde_json::from_value::<Rule>(
        serde_json::json!({"id": "r1", "kind": "max_main_lines", "value": 3}),
    )
    .unwrap()];
    let e = publish(&a, &meta()).unwrap_err();
    assert!(e.contains("Confirm the 1 rule"), "{e}");
    a.rules[0].confirmed = true;
    a.maps.clear();
    assert!(publish(&a, &meta()).unwrap_err().contains("no .jev map"));
    let mut m = meta();
    m.title = " ".into();
    assert!(publish(&lab(), &m).unwrap_err().contains("title"));
}

#[test]
fn teacher_to_student_and_back() {
    // Teacher publishes: no starter code unless asked.
    let file = publish(&lab(), &meta()).unwrap();
    assert_eq!(file.name, "Two hops.jassign");
    let opened = open_pack(&file.data).unwrap();
    assert!(
        opened.code.is_none(),
        "the solution must not travel to students"
    );
    let info = opened.classroom.clone().unwrap();
    assert_eq!(
        (info.teacher.as_str(), info.due.as_deref()),
        ("Ms. Rivera", Some("2026-12-18"))
    );

    // The teacher keeps the id (as the app does after publishing).
    let mut teacher = lab();
    teacher.classroom = Some(info.clone());
    let teacher_project = Project {
        assignments: vec![teacher],
        ..Project::default()
    };

    // Student opens the file: it becomes an assignment with the map loaded.
    let mut student = import(
        Project::default(),
        vec![InFile {
            name: file.name.clone(),
            data: file.data.clone(),
        }],
    );
    assert_eq!(student.project.assignments.len(), 1, "{:?}", student.notes);
    assert!(
        student.notes[0].contains("from Ms. Rivera, due 2026-12-18"),
        "{:?}",
        student.notes
    );
    let mine = student.project.assignments[0].clone();
    let mine = &mine;
    assert_eq!(mine.maps.len(), 1);
    assert!(submit(mine, "Ana").unwrap_err().contains("no code"));

    // Opening the same file again keeps the student's work.
    student.project.assignments[0] =
        with_code(mine, "@PYTHON\n@@\nj = Jeroo(0, 0, EAST)\nj.hop()\n");
    let again = import(
        student.project.clone(),
        vec![InFile {
            name: file.name.clone(),
            data: file.data.clone(),
        }],
    );
    assert_eq!(again.project.assignments.len(), 1);
    assert!(again.project.assignments[0]
        .code
        .as_ref()
        .unwrap()
        .text()
        .contains("j.hop()"));

    // Two students submit: one right, one a hop short.
    let good = submit(
        &with_code(mine, "@PYTHON\n@@\nj = Jeroo(0, 0, EAST)\nj.hop(2)\n"),
        "Ana Lopez",
    )
    .unwrap();
    let bad = submit(
        &with_code(mine, "@PYTHON\n@@\nj = Jeroo(0, 0, EAST)\nj.hop()\n"),
        "=Ben",
    )
    .unwrap();
    assert_eq!(good.name, "Two hops - Ana Lopez.jsubmit");
    let files = vec![
        InFile {
            name: good.name.clone(),
            data: good.data.clone(),
        },
        InFile {
            name: bad.name.clone(),
            data: bad.data.clone(),
        },
        InFile {
            name: "notes.jsubmit".into(),
            data: b"hello".to_vec(),
        },
    ];
    let rows = grade(&teacher_project, &files, &test_engine());
    let by = |s: &str| rows.iter().find(|r| r.student == s).unwrap();
    assert_eq!(
        by("Ana Lopez").status,
        "pass",
        "{:?}",
        by("Ana Lopez").problems
    );
    assert_eq!(by("=Ben").status, "fail");
    assert!(!by("=Ben").problems.is_empty());
    assert!(rows.iter().any(|r| r.status == "unreadable"));

    // A student's file cannot claim a pass: the result comes from running it.
    let mut forged: serde_json::Value = serde_json::from_slice(&bad.data).unwrap();
    forged["status"] = "pass".into();
    forged["ok"] = true.into();
    let rows2 = grade(
        &teacher_project,
        &[InFile {
            name: "x.jsubmit".into(),
            data: serde_json::to_vec(&forged).unwrap(),
        }],
        &test_engine(),
    );
    assert_eq!(rows2[0].status, "fail");

    // A submission for an assignment the teacher has not opened.
    let rows3 = grade(&Project::default(), &files[..1], &test_engine());
    assert_eq!(rows3[0].status, "no_assignment");

    // CSV: quoted, and a leading "=" cannot run as a spreadsheet formula.
    let csv = grades_csv(&rows);
    assert!(csv.starts_with("Student,Assignment,"));
    assert!(csv.contains("\"'=Ben\""), "{csv}");
    let back: Vec<GradeRow> = serde_json::from_value(serde_json::to_value(&rows).unwrap()).unwrap();
    assert_eq!(back.len(), rows.len());
}

#[test]
fn starter_code_goes_only_when_asked() {
    let mut m = meta();
    m.starter_code = true;
    let a = open_pack(&publish(&lab(), &m).unwrap().data).unwrap();
    assert!(a.code.is_some());
    assert!(open_pack(b"{\"format\": \"other\"}").is_err());
}
