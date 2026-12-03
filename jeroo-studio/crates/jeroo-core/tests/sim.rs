//! One test per action, sensor, crash type and warning (docs/PLAN.md §11.2).

use jeroo_core::interp::{run, Crash, Outcome, RunOptions};
use jeroo_core::island::{Cell, Dir, Island};
use jeroo_core::trace::{CrashCause, Event, WarnKind};
use jeroo_core::{jev, jsc};

/// Build an island from a few `(row, col, char)` cells.
fn island(cells: &[(i32, i32, char)]) -> Island {
    let mut i = Island::new();
    for &(r, c, ch) in cells {
        i.set((r, c), Cell::from_char(ch).unwrap());
    }
    i
}

/// Run main-section code (methods optional) on an island.
fn go(methods: &str, main: &str, isl: &Island) -> jeroo_core::RunResult {
    let src = format!("@PYTHON\n{methods}@@\n{main}");
    let prog = jsc::read(&src).unwrap_or_else(|e| panic!("{e}\n{src}"));
    run(&prog, isl, RunOptions::default())
}

fn crash(r: &jeroo_core::RunResult) -> Crash {
    match &r.outcome {
        Outcome::Crashed(c) => c.clone(),
        o => panic!("expected crash, got {o:?}"),
    }
}

#[test]
fn hop_and_hop_n() {
    let r = go("", "j = Jeroo(5, 5)\nj.hop()\nj.hop(3)\n", &Island::new());
    assert!(r.ok());
    assert_eq!((r.jeroos[0].row, r.jeroos[0].col), (5, 9));
    let hops = r
        .trace
        .iter()
        .filter(|s| matches!(s.event, Event::Hop { .. }))
        .count();
    assert_eq!(hops, 4);
}

#[test]
fn hop_onto_flower_is_fine_and_keeps_it() {
    let isl = island(&[(5, 6, 'F')]);
    let r = go("", "j = Jeroo(5, 5)\nj.hop()\n", &isl);
    assert!(r.ok());
    assert_eq!(r.island.get((5, 6)), Cell::Flower);
}

#[test]
fn turn_left_and_right() {
    let r = go("", "j = Jeroo(5, 5, NORTH)\nj.turn(LEFT)\n", &Island::new());
    assert_eq!(r.jeroos[0].dir, Dir::West);
    let r = go(
        "",
        "j = Jeroo(5, 5, NORTH)\nj.turn(RIGHT)\nj.turn(RIGHT)\n",
        &Island::new(),
    );
    assert_eq!(r.jeroos[0].dir, Dir::South);
}

#[test]
fn pick_and_plant() {
    let isl = island(&[(0, 0, 'F')]);
    let r = go("", "j = Jeroo()\nj.pick()\nj.hop()\nj.plant()\n", &isl);
    assert!(r.ok() && r.warnings.is_empty());
    assert_eq!(r.island.get((0, 0)), Cell::Clear);
    assert_eq!(r.island.get((0, 1)), Cell::Flower);
    assert_eq!(r.jeroos[0].flowers, 0);
}

#[test]
fn toss_removes_net_and_loses_flower() {
    let isl = island(&[(0, 1, 'N')]);
    let r = go("", "j = Jeroo(2)\nj.toss()\nj.hop()\n", &isl);
    assert!(r.ok());
    assert_eq!(r.island.get((0, 1)), Cell::Clear);
    assert_eq!(r.jeroos[0].flowers, 1);
    assert!(r.trace.iter().any(|s| matches!(
        s.event,
        Event::Toss {
            net_removed: true,
            ..
        }
    )));
}

#[test]
fn toss_at_nothing_still_spends_the_flower() {
    let r = go("", "j = Jeroo(1)\nj.toss()\n", &Island::new());
    assert_eq!(r.jeroos[0].flowers, 0);
    assert_eq!(r.island.count(Cell::Flower), 0);
}

#[test]
fn give_moves_one_flower() {
    let r = go(
        "",
        "a = Jeroo(0, 0, EAST, 3)\nb = Jeroo(0, 1, WEST, 0)\na.give(AHEAD)\n",
        &Island::new(),
    );
    assert!(r.ok());
    assert_eq!((r.jeroos[0].flowers, r.jeroos[1].flowers), (2, 1));
    let r = go(
        "",
        "a = Jeroo(5, 5, NORTH, 1)\nb = Jeroo(5, 4)\na.give(LEFT)\n",
        &Island::new(),
    );
    assert_eq!(r.jeroos[1].flowers, 1);
}

#[test]
fn crash_into_net() {
    let r = go("", "j = Jeroo()\nj.hop()\n", &island(&[(0, 1, 'N')]));
    let c = crash(&r);
    assert_eq!((c.cause, c.at, c.line), (CrashCause::Net, (0, 1), 4));
    assert_eq!((r.jeroos[0].row, r.jeroos[0].col), (0, 0), "stays put");
}

#[test]
fn crash_into_water() {
    let r = go("", "j = Jeroo()\nj.hop()\n", &island(&[(0, 1, 'W')]));
    assert_eq!(crash(&r).cause, CrashCause::Water);
}

#[test]
fn crash_off_island() {
    let r = go("", "j = Jeroo(0, 0, NORTH)\nj.hop()\n", &Island::new());
    let c = crash(&r);
    assert_eq!((c.cause, c.at), (CrashCause::OffIsland, (-1, 0)));
}

#[test]
fn crash_into_jeroo() {
    let r = go(
        "",
        "a = Jeroo(0, 0)\nb = Jeroo(0, 2)\na.hop(2)\n",
        &Island::new(),
    );
    let c = crash(&r);
    assert_eq!((c.cause, c.jeroo), (CrashCause::Jeroo, 0));
    assert_eq!(r.jeroos[0].col, 1, "first hop happened");
}

#[test]
fn crash_stops_the_whole_program() {
    let r = go(
        "",
        "a = Jeroo(0, 0, NORTH)\nb = Jeroo(5, 5)\na.hop()\nb.hop()\n",
        &Island::new(),
    );
    assert!(matches!(r.outcome, Outcome::Crashed(_)));
    assert_eq!(r.jeroos[1].col, 5);
}

#[test]
fn warnings_are_not_crashes() {
    let r = go("", "j = Jeroo()\nj.plant()\n", &Island::new());
    assert!(r.ok());
    assert_eq!(r.warnings[0].kind, WarnKind::PlantNoFlower);

    let r = go("", "j = Jeroo(1)\nj.plant()\n", &island(&[(0, 0, 'F')]));
    assert_eq!(r.warnings[0].kind, WarnKind::PlantOnFlower);
    assert_eq!(r.jeroos[0].flowers, 1, "flower not spent");

    let r = go(
        "",
        "j = Jeroo()\nj.pick()\nj.toss()\nj.give(AHEAD)\n",
        &Island::new(),
    );
    let kinds: Vec<_> = r.warnings.iter().map(|w| w.kind).collect();
    assert_eq!(
        kinds,
        vec![
            WarnKind::PickNoFlower,
            WarnKind::TossNoFlower,
            WarnKind::GiveNoJeroo
        ]
    );
}

fn sense(cond: &str, isl: &Island, ctor: &str) -> bool {
    let methods = format!("def t(self):\n    if {cond}:\n        self.plant()\n");
    let r = go(&methods, &format!("j = {ctor}\nj.t()\n"), isl);
    assert!(r.ok(), "{cond}: {:?}", r.outcome);
    // Jeroo starts with one flower; plant() runs only if the condition held.
    r.jeroos[0].flowers == 0
}

#[test]
fn sensors() {
    let isl = island(&[(5, 6, 'N'), (4, 5, 'W'), (6, 5, 'F')]);
    let c = "Jeroo(5, 5, EAST, 1)";
    assert!(sense("self.isNet(AHEAD)", &isl, c));
    assert!(sense("self.isWater(LEFT)", &isl, c));
    assert!(sense("self.isFlower(RIGHT)", &isl, c));
    assert!(!sense("self.isClear(AHEAD)", &isl, c));
    assert!(
        !sense("self.isClear(RIGHT)", &isl, c),
        "a flower cell is not clear"
    );
    assert!(sense("self.hasFlower()", &isl, c));
    assert!(sense("self.isFacing(EAST)", &isl, c));
    assert!(!sense("self.isFacing(WEST)", &isl, c));
    assert!(sense("not self.isJeroo(AHEAD)", &isl, c));

    let open = Island::new();
    assert!(sense(
        "self.isClear(AHEAD) and self.isClear(LEFT) and self.isClear(RIGHT)",
        &open,
        "Jeroo(5, 5, EAST, 1)"
    ));
    assert!(sense(
        "not self.isFlower(HERE)",
        &open,
        "Jeroo(5, 5, EAST, 1)"
    ));
}

#[test]
fn sensors_at_the_edge_see_water() {
    let open = Island::new();
    assert!(sense("self.isWater(AHEAD)", &open, "Jeroo(0, 0, NORTH, 1)"));
    assert!(sense("self.isWater(LEFT)", &open, "Jeroo(0, 0, NORTH, 1)"));
    assert!(sense(
        "not self.isClear(AHEAD)",
        &open,
        "Jeroo(0, 0, NORTH, 1)"
    ));
    assert!(sense(
        "not self.isNet(AHEAD)",
        &open,
        "Jeroo(0, 0, NORTH, 1)"
    ));
}

#[test]
fn is_flower_here_while_standing_on_it() {
    let isl = island(&[(5, 5, 'F')]);
    let r = go(
        "def t(self):\n    if self.isFlower(HERE):\n        self.pick()\n",
        "j = Jeroo(5, 5)\nj.t()\n",
        &isl,
    );
    assert_eq!(r.jeroos[0].flowers, 1);
}

#[test]
fn is_jeroo_sees_neighbours() {
    let r = go(
        "def t(self):\n    if self.isJeroo(AHEAD) and not self.isClear(AHEAD):\n        self.turn(LEFT)\n",
        "a = Jeroo(0, 0)\nb = Jeroo(0, 1)\na.t()\n",
        &Island::new(),
    );
    assert_eq!(r.jeroos[0].dir, Dir::North);
}

#[test]
fn main_section_conditions_and_loops() {
    let r = go(
        "",
        "j = Jeroo(0, 0)\nwhile j.isClear(AHEAD):\n    j.hop()\n",
        &Island::new(),
    );
    assert!(r.ok());
    assert_eq!(r.jeroos[0].col, 23);
}

#[test]
fn elif_else_chain() {
    let m = "def t(self):\n    if self.isNet(AHEAD):\n        self.turn(LEFT)\n    elif self.isWater(AHEAD):\n        self.turn(RIGHT)\n    else:\n        self.hop()\n";
    let r = go(m, "j = Jeroo(5, 5)\nj.t()\n", &island(&[(5, 6, 'W')]));
    assert_eq!(r.jeroos[0].dir, Dir::South);
    let r = go(m, "j = Jeroo(5, 5)\nj.t()\n", &Island::new());
    assert_eq!(r.jeroos[0].col, 6);
}

#[test]
fn infinite_loop_hits_the_step_limit() {
    let src = "@PYTHON\ndef spin(self):\n    while self.isClear(AHEAD):\n        self.turn(LEFT)\n@@\nj = Jeroo(5, 5)\nj.spin()\n";
    let prog = jsc::read(src).unwrap();
    let r = run(
        &prog,
        &Island::new(),
        RunOptions {
            max_lines: 10_000,
            trace: false,
        },
    );
    assert_eq!(r.outcome, Outcome::StepLimit { limit: 10_000 });
    assert_eq!(r.lines_executed, 10_001);
}

#[test]
fn default_step_limit_is_three_million() {
    assert_eq!(RunOptions::default().max_lines, 3_000_000);
}

#[test]
fn runaway_recursion_is_an_error_not_a_stack_overflow() {
    let src =
        "@PYTHON\ndef r(self):\n    self.turn(LEFT)\n    self.r()\n@@\nj = Jeroo(5, 5)\nj.r()\n";
    let r = run(
        &jsc::read(src).unwrap(),
        &Island::new(),
        RunOptions::default(),
    );
    assert!(matches!(r.outcome, Outcome::Error { .. }));
}

#[test]
fn bad_placement_is_an_error() {
    for (main, isl) in [
        ("j = Jeroo(24, 0)\n", Island::new()),
        ("j = Jeroo(0, 0)\n", island(&[(0, 0, 'N')])),
        ("j = Jeroo(0, 0)\n", island(&[(0, 0, 'W')])),
        ("a = Jeroo(0, 0)\nb = Jeroo(0, 0)\n", Island::new()),
    ] {
        let r = go("", main, &isl);
        assert!(matches!(r.outcome, Outcome::Error { .. }), "{main}");
    }
}

#[test]
fn trace_carries_source_lines() {
    let r = go(
        "def t(self):\n    self.hop()\n",
        "j = Jeroo()\nj.t()\n",
        &Island::new(),
    );
    let hop = r
        .trace
        .iter()
        .find(|s| matches!(s.event, Event::Hop { .. }))
        .unwrap();
    assert_eq!(hop.line, 3);
    assert!(r
        .trace
        .iter()
        .any(|s| s.line == 3 && s.event == Event::Line { method: "t".into() }));
}

/// Golden trace for the Real Maze solution. Regenerate with UPDATE_GOLDEN=1.
#[test]
fn golden_trace_real_maze() {
    let dir = format!("{}/tests/fixtures", env!("CARGO_MANIFEST_DIR"));
    let prog =
        jsc::read(&std::fs::read_to_string(format!("{dir}/Real_Maze.jsc")).unwrap()).unwrap();
    let isl = jev::parse(&std::fs::read_to_string(format!("{dir}/RealMaze.jev")).unwrap()).unwrap();
    let r = run(&prog, &isl, RunOptions::default());
    let actions: Vec<_> = r
        .trace
        .iter()
        .filter(|s| !matches!(s.event, Event::Line { .. }))
        .collect();
    let got = serde_json::to_string_pretty(&actions).unwrap() + "\n";
    let path = format!("{dir}/golden/real_maze_trace.json");
    if std::env::var("UPDATE_GOLDEN").is_ok() {
        std::fs::create_dir_all(format!("{dir}/golden")).unwrap();
        std::fs::write(&path, &got).unwrap();
    }
    let want = std::fs::read_to_string(&path)
        .expect("golden file missing; run with UPDATE_GOLDEN=1")
        .replace("\r\n", "\n");
    assert_eq!(got, want);
}

#[test]
fn huge_constructor_numbers_do_not_wrap_onto_the_island() {
    let r = go("", "j = Jeroo(4294967296, 0)\n", &Island::new());
    assert!(
        matches!(r.outcome, Outcome::Error { .. }),
        "{:?}",
        r.outcome
    );
}

#[test]
fn pouch_count_saturates_instead_of_overflowing() {
    let r = go(
        "",
        "j = Jeroo(0, 0, EAST, 9223372036854775807)\nj.pick()\n",
        &island(&[(0, 0, 'F')]),
    );
    assert!(r.ok());
    assert_eq!(r.jeroos[0].flowers, i64::MAX);
}
