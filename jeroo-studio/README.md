# Jeroo Studio

A Windows desktop app that reads a Jeroo assignment PDF and its `.jev` map,
works out what is being asked, writes a verified `.jsc` solution, and plays it
back in an animated simulator. The full specification is
[`docs/PLAN.md`](docs/PLAN.md).

## Status

| Milestone | State |
|---|---|
| M0 Skeleton: Tauri window, Python sidecar, `engine.ping` in the UI | done (screenshot: `docs/img/m0-engine-ping.png`) |
| M1 `jeroo-core`: `.jev`/`.jsc` parse and write, interpreter, trace, CLI | done |
| M2 Python reference simulator + differential suite | done: 0 mismatches over 10,000 random cases (x2 runs) |
| M3 UI shell + simulator view | done: canvas island, editor with live errors, playback and scrubbing, crash effects, reduced motion; 60 fps measured |
| M4 Import/export | done: course zip round-trips exactly (entries, order, bytes, dates); export gated on Rust + Python agreement on every map |
| M5 Rules engine | done: rules read from the PDF text (OCR for scanned pages), 100% exact on the 5 labeled corpus PDFs (31 of 31 rules, tiers and pages included; target 95%); rules gate the export and show as review chips |
| M6 Vision | done: island pictures found, gridded and matched to their map; 100% of 6,912 cells right on the 12 corpus pictures (target 99%); every picture matched to the right `.jev`; corrections are taught and every picture read again (teach reaches 100% on an unfamiliar palette in 4 clicks). Screenshots: `docs/img/m6-1-pictures.png`, `m6-2-correct-a-cell.png` |
| M7 Goal and planner v1 | done: goals built from the start/end pictures; a `goal:<map>` check per map (the four course solutions meet their pictures); **Solve** plans code from the goal and rules and both simulators check it: all four corpus labs solved from their PDFs alone (Maze_Four 100%, Real_Maze and Super_Maze every rule, Harvester 90%, the same as the course solution; 100% looks impossible, see UNVERIFIED.md). `jeroo solve` does the same from the command line. Screenshot: `docs/img/m7-1-solve.png` |
| M8 Planner v2 | done: code shaped to the rules: entry methods shared between Jeroos, repeats pulled into named methods, line limits for main and every method met by splitting, `while` loops and `if` tests with conditions learned from the route when a lab requires them, bans respected. Beautify (4 Jeroos, 52 flowers) solves with no loops and 4-line methods, with a required `while`, and with a required `if`; an impossible main limit is reported, never faked. Flower-picking goals are also checked on changed maps, and code that works on them ranks first (Harvester's loop: 16 of 16) |
| M9 Analyze and Review | done: **Analyze** runs every assignment through text and rules, island pictures, goal, plan and verify, one after another, each step lighting up with what it found (progress ring, timer, stop), and offers the planned code; **Review** shows the lab sheet with its pictures outlined and rule sentences marked next to the rules (confirm, delete, jump to the sentence) and each map's goal, which can be edited (then kept as yours) or rebuilt from the pictures; the island draws the goal as dashed targets and outlines in red where a run's end misses it. The whole flow passes end to end on the course zip (`ui/tests/ui_analyze.cjs`). Screenshots: `docs/img/m9-1-analyze.png`, `m9-2-review.png`, `m9-3-goal.png` |
| M10 Optional model assist | done, off by default: **Settings** stores your own Anthropic API key in the system credential store (never in a file, a reply or a log) and turns the assist on; then **Review** can ask Claude to read the rules or a page's pictures and **Solve** can ask why a plan fails. Each ask first shows exactly what will be sent (text in full, images by size, destination and model), and only that request can be sent. Answers are suggestions: rules arrive unconfirmed with a "model" badge, a picture reading is a goal you may accept, and the verifier checks everything. Tested with a mock model (`ui/tests/ui_assist.cjs`, `crates/jeroo-io/tests/assist.rs`, `engine/tests/test_llm.py`); see UNVERIFIED U26. Needs `pip install -e engine[llm]`. Screenshots: `docs/img/m10-1-settings.png`, `m10-2-preview.png`, `m10-3-suggestions.png` |
| M11 Polish and release | done: **accessibility** — axe-core (WCAG 2.1 A/AA) finds no violations on the main view and every sheet, in light and dark, including after a run and the assist sheets (`ui/tests/ui_a11y.cjs`; fixed stepper contrast and editor scroller focus). **Performance** — app ready in about 0.25 s, 60 fps while a long run plays at 16x and while scrubbing (p95 frame 16.8 ms), vendor code split into cached chunks (`ui/tests/ui_perf.cjs`). **Coverage** — Rust 86.8%, Python 86.1% of lines (`docs/COVERAGE.md`, `tools/coverage.py`, HTML in the CI `coverage` artifact); new CLI and API dispatch tests. **Installer** — NSIS and MSI built by CI with the frozen engine as a sidecar; unsigned, documented in `docs/RELEASE.md` (SmartScreen, signing when a certificate exists, install/update/uninstall, release checklist) |
| M12 Tabs and swapped coordinates | done: the code area has two tabs like Jeroo's own editor, **Main method** and **Jeroo methods**, editing one program kept in the native `.jsc` layout (comments and blank lines kept; a `def main():` file is turned into the native layout on open). Errors, the running line and messages name the tab and its line ("Jeroo methods, line 2"); a problem in the hidden tab puts a dot on it; playback follows the running line to its tab. When a run fails and the same code with every `Jeroo(row, column, ...)` swapped finishes, the app shows the swaps and fixes them in one click (the uploaded Beautify's `Jeroo(0, 10, EAST, 13)` becomes `Jeroo(10, 0, EAST, 13)`) |
| M13 Hidden auto-solve | done: the Solve button, Analyze's "Plan code" step and planned code are hidden until the Settings button (or the gear in the Settings sheet) is tapped 5 times within a few seconds. Then Settings has an **Auto-solve** section: pick any open assignment and *Solve it*, or *Add a PDF and .jev map, then solve*. Both run the full read, plan and verify queue. The unlock is remembered on this computer; *Hide auto-solve again* locks it |
| M14 Block editor | done: a **Code / Blocks** switch above the editor (remembered). Blocks are Blockly (loaded only when opened): *Main method* and *Jeroo method* hats, new Jeroo (row first, then column), hop, turn, pick, plant, toss, give, do method, the sensors, not/and/or, if, if-else, while. Dragging a block in writes the code at once; code typed, planned or fixed elsewhere shows as blocks. A block dropped into Main method acts on the Jeroo above it; inside a Jeroo method it is `self`. The running block lights up during playback. Code that does not compile is explained instead of shown. Code to blocks to code keeps the program for every course file and 400 random programs (`ui/tests/blocks_roundtrip.ts`; elif, brackets and `hop(1)` vs `hop()` are kept in meaning) |
| M15 Classroom | done, no server needed: **Classroom** in the title bar. *Teacher*: publish the checked assignment (PDF, maps, goal, confirmed rules; your code only if you tick "starting point") as `<title>.jassign`, with your name, a due date and instructions, and share it any way you like (Google Classroom, email). *Student*: open the `.jassign`; the assignment appears with its map loaded and a banner (title, teacher, due date, Submit); **Submit** saves `<title> - <name>.jsubmit` with the code. *Grade*: open the students' `.jsubmit` files; each is run again here with both simulators on the teacher's copy (a student's file cannot claim a pass), shown as pass or fail with the failing checks, and saved as CSV (spreadsheet formulas in names are neutralized). Opening the same `.jassign` again updates it and keeps the student's code |
| One sheet, many maps | done: captions such as "Starting Screen" / "Ending Screen", pictures stacked one above the other, numbered maps without a PDF of their own grouped (KONG1 + KONG2 -> KONG), a PDF shared with the maps it shows or names, and goals carried over from an example island to maps with no picture of their own (marked "example" for Review). Solving the two-Jeroo midterm sheet is not done yet (see `docs/UNVERIFIED.md` U28) |
| Updates | done: Settings, **Updates**: *Check for updates* (and a quiet check once a day) reads the latest GitHub release; *Update and restart* downloads the signed installer, checks its signature and installs it in place. Releases are published by `.github/workflows/jeroo-studio-release.yml` when a new version reaches the default branch |
| M16 | planned: tutorials |

## Layout

```
crates/jeroo-core   island model, .jev/.jsc formats, parser, interpreter, trace
crates/jeroo-io     projects, zip import/export, export gate, engine client
crates/jeroo-cli    `jeroo` command-line tool
src-tauri           desktop shell (Tauri 2) and engine supervisor
ui                  React + TypeScript + Vite + Tailwind front end
engine              Python JSON-RPC sidecar
docs                PLAN, UNVERIFIED, FORMATS, IPC
```

## Develop

```sh
# Rust core and CLI
cargo test -p jeroo-core -p jeroo-cli
cargo run -p jeroo-cli -- run crates/jeroo-core/tests/fixtures/Maze_Four.jsc crates/jeroo-core/tests/fixtures/MazeFour.jev
cargo run -p jeroo-cli -- fmt some_file.jsc        # convert to native layout, drop comments
cargo run -p jeroo-cli -- export ~/Downloads/lab5 -o Jeroo_Assignments.zip   # verify, then zip

# Python engine (includes the reference simulator in engine/jeroo_engine/sim)
cd engine && pip install -e ".[pdf,dev]" && python -m pytest -q   # PDF reading: PyMuPDF; OCR: RapidOCR; pictures: numpy

# Differential test: Rust and Python simulators must agree exactly
cargo build --release -p jeroo-cli
python tools/diff_sims.py --cases 10000          # --replay diff_sims_failures.jsonl to rerun failures

# Desktop app (needs Node 20+, Python 3.12+, Rust stable; WebView2 on Windows)
cd ui && npm install && cd ..
cargo install tauri-cli --version "^2" --locked
cargo tauri dev            # from src-tauri/
```

```sh
# UI in a plain browser (calls the real Rust simulator through `jeroo api`)
cargo build --release -p jeroo-cli
cd ui && npm run dev                       # http://localhost:5173
npm run build && npx vite preview &        # then: node tests/ui_smoke.cjs; node tests/ui_projects.cjs; node tests/ui_rules.cjs; node tests/ui_pictures.cjs; node tests/ui_solve.cjs; node tests/ui_analyze.cjs
# ui_assist.cjs needs the preview started with JEROO_CONFIG_DIR, JEROO_TEST_KEYSTORE and JEROO_LLM_MOCK=tests/assist_mock.json
```

Keys: Ctrl+Enter runs, Ctrl+O opens, Ctrl+S saves the project, Ctrl+E exports; outside the editor, Space plays or pauses, Left/Right
step, Home/End jump, `[` and `]` change speed. The Motion menu (system, full,
reduced, off) follows the Windows "animation effects" setting until changed.

In development the app runs the engine with `python -m jeroo_engine` from
`engine/`. Set `JEROO_ENGINE_CMD` to override, or place a built
`jeroo-engine.exe` next to the app (see `tools/build_engine.ps1`).
