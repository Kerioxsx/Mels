//! Property tests: random maps and programs round-trip through the
//! formats, and the interpreter never panics on them.

use jeroo_core::ast::*;
use jeroo_core::interp::{run, RunOptions};
use jeroo_core::island::{Cell, Dir, Island, Rel, SIZE};
use jeroo_core::{jev, jsc};
use proptest::prelude::*;

fn cell() -> impl Strategy<Value = Cell> {
    prop_oneof![6 => Just(Cell::Clear), 2 => Just(Cell::Net), 1 => Just(Cell::Water), 2 => Just(Cell::Flower)]
}

fn island() -> impl Strategy<Value = Island> {
    proptest::collection::vec(cell(), SIZE * SIZE).prop_map(|cells| {
        let mut i = Island::new();
        for (k, c) in cells.into_iter().enumerate() {
            i.set(((k / SIZE) as i32, (k % SIZE) as i32), c);
        }
        i
    })
}

fn dir() -> impl Strategy<Value = Dir> {
    prop_oneof![
        Just(Dir::North),
        Just(Dir::East),
        Just(Dir::South),
        Just(Dir::West)
    ]
}

fn rel3() -> impl Strategy<Value = Rel> {
    prop_oneof![Just(Rel::Ahead), Just(Rel::Left), Just(Rel::Right)]
}

fn sensor() -> impl Strategy<Value = Sensor> {
    prop_oneof![
        Just(Sensor::HasFlower),
        dir().prop_map(Sensor::IsFacing),
        prop_oneof![rel3(), Just(Rel::Here)].prop_map(Sensor::IsFlower),
        rel3().prop_map(Sensor::IsNet),
        rel3().prop_map(Sensor::IsWater),
        rel3().prop_map(Sensor::IsJeroo),
        rel3().prop_map(Sensor::IsClear),
    ]
}

fn cond() -> impl Strategy<Value = Cond> {
    let leaf = sensor().prop_map(|s| Cond::Sense {
        target: Target::SelfRef,
        sensor: s,
        line: 0,
    });
    leaf.prop_recursive(3, 12, 2, |inner| {
        prop_oneof![
            inner.clone().prop_map(|c| Cond::Not { inner: Box::new(c) }),
            (inner.clone(), inner.clone()).prop_map(|(a, b)| Cond::And {
                left: Box::new(a),
                right: Box::new(b)
            }),
            (inner.clone(), inner).prop_map(|(a, b)| Cond::Or {
                left: Box::new(a),
                right: Box::new(b)
            }),
        ]
    })
}

fn action(nmethods: usize) -> impl Strategy<Value = Action> {
    prop_oneof![
        4 => proptest::option::of(1i64..4).prop_map(|n| Action::Hop { n }),
        3 => prop_oneof![Just(Rel::Left), Just(Rel::Right)].prop_map(|dir| Action::Turn { dir }),
        1 => Just(Action::Pick),
        1 => Just(Action::Plant),
        1 => Just(Action::Toss),
        1 => rel3().prop_map(|dir| Action::Give { dir }),
        1 => (0..nmethods.max(1)).prop_map(move |k| if nmethods == 0 { Action::Pick } else { Action::Call { method: format!("m{k}") } }),
    ]
}

fn body(nmethods: usize) -> impl Strategy<Value = Vec<Stmt>> {
    let simple = action(nmethods).prop_map(|a| Stmt::Do {
        target: Target::SelfRef,
        action: a,
        line: 0,
    });
    let stmt = simple.prop_recursive(2, 16, 3, move |inner| {
        let blk = proptest::collection::vec(inner, 1..3);
        prop_oneof![
            (cond(), blk.clone(), proptest::option::of(blk.clone())).prop_map(|(c, b, e)| {
                Stmt::If {
                    branches: vec![Branch {
                        cond: c,
                        body: b,
                        line: 0,
                    }],
                    else_line: e.as_ref().map(|_| 0),
                    else_body: e,
                }
            }),
            (cond(), blk).prop_map(|(c, b)| Stmt::While {
                cond: c,
                body: b,
                line: 0
            }),
        ]
    });
    proptest::collection::vec(stmt, 1..4)
}

fn program() -> impl Strategy<Value = Program> {
    (1usize..3)
        .prop_flat_map(|n| {
            let methods = proptest::collection::vec(body(n), n).prop_map(|bodies| {
                bodies
                    .into_iter()
                    .enumerate()
                    .map(|(k, b)| Method {
                        name: format!("m{k}"),
                        line: 0,
                        body: b,
                    })
                    .collect::<Vec<_>>()
            });
            (methods, 0i64..24, 0i64..24, dir(), 0i64..5)
        })
        .prop_map(|(methods, row, col, d, f)| Program {
            main: vec![
                Stmt::Create {
                    var: "j".into(),
                    ctor: Ctor {
                        row,
                        col,
                        dir: d,
                        flowers: f,
                        form: CtorForm::RowColDirFlowers,
                    },
                    line: 0,
                },
                Stmt::Do {
                    target: Target::Var("j".into()),
                    action: Action::Call {
                        method: "m0".into(),
                    },
                    line: 0,
                },
            ],
            methods,
            layout: Layout::Native,
            comment_lines: vec![],
            odd_indent_lines: vec![],
        })
}

proptest! {
    #![proptest_config(ProptestConfig::with_cases(400))]

    #[test]
    fn jev_roundtrips(i in island()) {
        prop_assert_eq!(jev::parse(&jev::write(&i)).unwrap(), i);
    }

    #[test]
    fn jsc_write_parse_write_is_stable(p in program()) {
        let text = jsc::write(&p);
        let reparsed = jsc::read(&text).map_err(|e| TestCaseError::fail(format!("{e}\n{text}")))?;
        prop_assert_eq!(jsc::write(&reparsed), text.clone());
        prop_assert!(!text.contains('#'));
    }

    #[test]
    fn interpreter_never_panics(p in program(), i in island()) {
        let text = jsc::write(&p);
        let prog = jsc::read(&text).unwrap();
        let _ = run(&prog, &i, RunOptions { max_lines: 20_000, trace: true });
    }
}
