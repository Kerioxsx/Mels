//! The course's real maps and solutions (from Jeroo_Assignments.zip) run on
//! the interpreter and must reach the ending islands shown in the lab PDFs.

use jeroo_core::interp::{run, Outcome, RunOptions};
use jeroo_core::island::{Cell, Dir};
use jeroo_core::{jev, jsc};

fn fixture(name: &str) -> String {
    std::fs::read_to_string(format!(
        "{}/tests/fixtures/{name}",
        env!("CARGO_MANIFEST_DIR")
    ))
    .unwrap()
}

fn run_lab(code: &str, map: &str) -> jeroo_core::RunResult {
    let prog = jsc::read(&fixture(code)).unwrap_or_else(|e| panic!("{code}: {e}"));
    let island = jev::parse(&fixture(map)).unwrap_or_else(|e| panic!("{map}: {e}"));
    run(
        &prog,
        &island,
        RunOptions {
            trace: false,
            ..Default::default()
        },
    )
}

fn end(r: &jeroo_core::RunResult) -> (i32, i32, Dir) {
    assert_eq!(r.outcome, Outcome::Finished, "run did not finish cleanly");
    let j = &r.jeroos[0];
    (j.row, j.col, j.dir)
}

const MAPS: &[&str] = &[
    "RealMaze.jev",
    "RealMaze2.jev",
    "SuperMaze.jev",
    "MazeFour.jev",
    "Harvester2a.jev",
    "Harvester2b.jev",
    "Beautify.jev",
];

#[test]
fn every_real_map_roundtrips() {
    for m in MAPS {
        let t = fixture(m);
        let island = jev::parse(&t).unwrap();
        assert_eq!(jev::write(&island), t.replace("\r\n", "\n"), "{m}");
    }
}

#[test]
fn real_maze_reaches_the_flower_on_both_maps() {
    // Ending islands: the Jeroo stands on the only flower.
    let r = run_lab("Real_Maze.jsc", "RealMaze.jev");
    let (row, col, _) = end(&r);
    assert_eq!((row, col), (9, 16));
    assert!(r.warnings.is_empty());

    let r = run_lab("Real_Maze.jsc", "RealMaze2.jev");
    let (row, col, _) = end(&r);
    assert_eq!((row, col), (6, 17));
}

#[test]
fn maze_four_ends_in_the_centre_facing_west() {
    let r = run_lab("Maze_Four.jsc", "MazeFour.jev");
    assert_eq!(end(&r), (12, 11, Dir::West));
    // Hopping over flowers does not pick them.
    let start = jev::parse(&fixture("MazeFour.jev")).unwrap();
    assert_eq!(r.island, start);
}

#[test]
fn super_maze_stops_facing_the_inner_net() {
    let r = run_lab("Super_Maze.jsc", "SuperMaze.jev");
    let (row, col, dir) = end(&r);
    assert_eq!(dir, Dir::East);
    assert_eq!(r.island.get((row, col + 1)), Cell::Net);
    assert_eq!((row, col), (14, 14));
}

#[test]
fn harvester_clears_both_fields_and_ends_bottom_left_facing_west() {
    for map in ["Harvester2a.jev", "Harvester2b.jev"] {
        let r = run_lab("Harvester.jsc", map);
        assert_eq!(end(&r), (23, 0, Dir::West), "{map}");
        assert_eq!(
            r.island.count(Cell::Flower),
            0,
            "{map}: every flower picked"
        );
        let start = jev::parse(&fixture(map)).unwrap();
        assert_eq!(
            r.jeroos[0].flowers as usize,
            start.count(Cell::Flower),
            "{map}"
        );
        assert!(r.warnings.is_empty(), "{map}");
    }
}

#[test]
fn all_in_one_file_parses_and_runs_real_maze() {
    let r = run_lab("All.jsc", "RealMaze.jev");
    assert_eq!(end(&r).0, 9);
}

#[test]
fn real_solutions_are_already_in_native_layout() {
    for f in [
        "Real_Maze.jsc",
        "Super_Maze.jsc",
        "Maze_Four.jsc",
        "Harvester.jsc",
        "All.jsc",
    ] {
        let src = fixture(f);
        assert_eq!(
            jsc::normalize(&src).unwrap(),
            src.replace("\r\n", "\n"),
            "{f} should round-trip byte for byte (LF endings; the writer always emits LF)"
        );
    }
}

#[test]
fn uploaded_beautify_uses_column_first_and_crashes() {
    // The uploaded Beautify.jsc writes Jeroo(0, 10, EAST, 13) for the left
    // Jeroo. Jeroo's constructor is row first, so that Jeroo starts at the
    // top edge and walks off the island. The style is fine; the numbers are swapped.
    let r = run_lab("Beautify_def_main.jsc", "Beautify.jev");
    assert!(matches!(r.outcome, Outcome::Crashed(_)));
}

#[test]
fn beautify_with_row_first_constructors_outlines_the_cross() {
    let src = fixture("Beautify_def_main.jsc")
        .replace("Jeroo(0, 10, EAST, 13)", "Jeroo(10, 0, EAST, 13)")
        .replace("Jeroo(13, 0, SOUTH, 13)", "Jeroo(0, 13, SOUTH, 13)")
        .replace("Jeroo(23, 13, WEST, 13)", "Jeroo(13, 23, WEST, 13)")
        .replace("Jeroo(10, 23, NORTH, 13)", "Jeroo(23, 10, NORTH, 13)");
    let prog = jsc::read(&src).unwrap();
    let island = jev::parse(&fixture("Beautify.jev")).unwrap();
    let r = run(&prog, &island, RunOptions::default());
    assert_eq!(r.outcome, Outcome::Finished);
    assert!(r.warnings.is_empty());
    assert_eq!(r.island.count(Cell::Flower), 52);
    assert!(r.jeroos.iter().all(|j| j.flowers == 0));
    // Every flower touches the cross (8-neighbourhood), none sits on it.
    for (row, col) in r.island.positions(Cell::Flower) {
        let near = (-1..=1).any(|dr| {
            (-1..=1).any(|dc| r.island.get((row as i32 + dr, col as i32 + dc)) == Cell::Net)
        });
        assert!(near, "flower at {row},{col} is not next to the cross");
    }
    // Exported form is native and comment-free.
    let out = jsc::write(&prog);
    assert!(out.starts_with("@PYTHON\n") && out.contains("\n@@\n") && !out.contains('#'));
}
