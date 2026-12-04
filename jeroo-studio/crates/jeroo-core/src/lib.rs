//! jeroo-core: the Jeroo island model, `.jev` and `.jsc` formats, a parser,
//! and a step-limited interpreter that emits an animation trace.
//! Pure Rust; no UI and no Tauri.

pub mod api;
pub mod ast;
pub mod error;
pub mod goal;
pub mod interp;
pub mod island;
pub mod jev;
pub mod jsc;
pub mod lexer;
pub mod names;
pub mod parser;
pub mod rules;
pub mod trace;

pub use error::{CompileError, Span};
pub use interp::{run, Outcome, RunOptions, RunResult};
pub use island::{Cell, Dir, Island, Rel};
