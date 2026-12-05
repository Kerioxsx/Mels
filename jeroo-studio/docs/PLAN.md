# Jeroo Studio: Build Plan for Claude Opus 5.5

**Product:** a Windows desktop app (Rust shell + Python engine) that takes any Jeroo assignment PDF and `.jev` map, works out what is being asked, writes a verified `.jsc` solution, lets the user watch it run in a built-in animated simulator, and exports or imports `.jsc`, `.jev`, and the zip bundle.

**Who this document is for:** Claude Opus 5.5 acting as the implementing engineer. Section 0 tells it how to work. Section 16 is a ready-to-paste master prompt.

> Implementation notes added during M0/M1 are marked **[note]**. Facts confirmed
> or corrected by the course's real files are recorded in `docs/UNVERIFIED.md`.

---

## 0. How to use this document (instructions to the implementing model)

1. Build in the milestone order of section 12. Do not start a milestone until the previous one's acceptance tests pass.
2. After each milestone, run the full test suite, commit, and report in three lines: what works, what was verified, what is deferred.
3. The **verifier is the source of truth.** Nothing is ever exported or shown as "solved" unless the simulator proves it. Never trust planner output, OCR output, or any model output without verification.
4. Where this document says "must", it is a hard requirement. Where it says "should", use judgment.
5. Do not invent Jeroo behavior. Section 5 lists what is confirmed. Anything not listed there is *unverified*: implement it behind a flag, surface a warning in the UI, and add a fixture request to the "needs real sample" list in `docs/UNVERIFIED.md`.
6. Prefer boring, testable code. Every module has unit tests before the UI depends on it.

---

## 1. Product definition and an honest guarantee

### 1.1 What "resolves every PDF" can and cannot mean

No program can guarantee it understands every possible assignment sheet. What this design does guarantee:

- **Never ships wrong code.** Output is only exported after the simulator confirms every goal and rule.
- **Every PDF can be finished.** If automatic understanding is incomplete, a review screen shows exactly what was detected, what is uncertain, and lets the user fix it in a few clicks. The planner then runs on the corrected facts.
- **Layered methods, strongest last:**

| Level | Method | Needs |
|---|---|---|
| L0 | Manual: user paints the goal and ticks rules | nothing |
| L1 | Deterministic: PDF text and image analysis, rule patterns, vision of island pictures, search-based planner | nothing, offline |
| L2 | Optional model assist: structured extraction of rules and goal from text and page images by Claude through the Anthropic API | user's own API key, off by default |

The user said any method is fine as long as it works, so L2 is allowed, but L1 must carry the common cases without it, and L2 output is treated as untrusted suggestions that go through the same verifier and review screen.

### 1.2 Features (all required)

1. Open one or many PDFs plus `.jev` maps (drag and drop, file picker, or a whole folder or zip).
2. Automatic analysis: goal, rules, limits, required names, number of Jeroos, flower budgets.
3. Automatic solving: generate `.jsc` that passes.
4. Built-in simulator with animated playback, step, scrub, speed control, and crash highlighting.
5. Code editor with live error checking, rule counters, and re-verification on every edit.
6. **Export** `.jsc`, `.jev`, and the assignments zip. **Import** `.jsc`, `.jev`, a previously exported zip, and a project file.
7. Fully offline in L0 and L1.

---

## 2. Architecture

Two processes, one contract.

```
┌──────────────────────────── Jeroo Studio.exe (Tauri 2) ────────────────────────────┐
│  Rust core                                    WebView UI (React + TypeScript)      │
│  • window, menus, file dialogs, drag-drop     • all screens, animation, editor     │
│  • jeroo-core crate: parser, simulator,       • talks to Rust via Tauri commands   │
│    .jev/.jsc import-export, zip packager      • receives progress events           │
│  • supervises Python sidecar                                                       │
│  • project store (SQLite or JSON files)                                            │
└──────────────┬─────────────────────────────────────────────────────────────────────┘
               │ JSON-RPC 2.0, one JSON object per line, over the sidecar's stdin/stdout
┌──────────────▼──────────────────────────────┐
│ jeroo-engine.exe (Python 3.12, PyInstaller)  │
│  • PDF pipeline: text, images, OCR, vision   │
│  • rule extraction                           │
│  • goal reconstruction (start vs end island) │
│  • planner / solver / code shaper            │
│  • reference simulator (for differential     │
│    testing and as a second opinion)          │
│  • optional L2 Anthropic API client          │
└──────────────────────────────────────────────┘
```

### 2.1 Why this split

- **Rust** owns everything that must be fast, safe, and always available: the simulator that drives the UI, file formats, packaging, and the app shell. No Python needed to open a map, edit code, or run a simulation.
- **Python** owns everything that is research-heavy and library-rich: PDF parsing, computer vision, OCR, search and synthesis. These change often and benefit from Python's ecosystem.
- **Two simulators on purpose.** Rust `jeroo-core` is the production simulator. The Python one is the reference. A differential test suite proves they agree. The engine uses the Python one while planning. The final export check uses the Rust one. If they ever disagree, the export is blocked and the disagreement is logged.

### 2.2 Process rules

- The Python sidecar is started lazily and killed on exit. If it crashes, Rust restarts it once, then shows a non-blocking banner; L0 features stay usable.
- Every RPC has a timeout and a cancel. Long jobs stream progress notifications.
- The engine never touches the user's files directly except through paths Rust passes it, and it never needs the network except for L2.

---

## 3. Repository layout

```
jeroo-studio/
  README.md
  docs/
    PLAN.md                  (this file)
    UNVERIFIED.md            behaviors needing a real Jeroo sample
    FORMATS.md
    IPC.md
  crates/
    jeroo-core/              pure Rust, no UI, no Tauri
      src/{island.rs, lexer.rs, parser.rs, ast.rs, interp.rs, trace.rs,
           jev.rs, jsc.rs, rules.rs, verify.rs, zipout.rs, names.rs}
      tests/
    jeroo-cli/               optional CLI over jeroo-core (run, verify, pack)
  src-tauri/
    src/{main.rs, commands.rs, sidecar.rs, project.rs, events.rs}
    tauri.conf.json
    binaries/                jeroo-engine-x86_64-pc-windows-msvc.exe goes here
  ui/
    src/
      app/ components/ screens/ state/ motion/ sim/ editor/ styles/
    index.html  vite.config.ts  tailwind.config.ts
  engine/
    pyproject.toml
    jeroo_engine/
      __main__.py            JSON-RPC loop
      rpc.py  schema.py
      pdf/{extract.py, pages.py, ocr.py, figures.py, gridfind.py,
           tiles.py, calibrate.py, align.py}
      text/{rules.py, patterns.py, numbers.py, names.py}
      goal/{diff.py, spec.py}
      planner/{graph.py, route.py, assign.py, tasks.py, shape.py,
               compress.py, loops.py, synth.py}
      sim/{island.py, lang.py, run.py}      reference simulator
      llm/{client.py, prompts.py, schemas.py}   optional L2
      verify.py
    tests/
  corpus/                    the user's real PDFs and maps (never committed if private)
    expected/                hand-checked goal.json + rules.json per lab
  tools/
    build_engine.ps1  build_all.ps1  diff_sims.py
  .github/workflows/ci.yml
```

**[note]** `jeroo-studio/` lives inside the existing `Mels` repository, so the
CI workflow is `.github/workflows/jeroo-studio-ci.yml` at the repository root,
filtered to `jeroo-studio/**`. Tailwind v4 needs no `tailwind.config.ts`.
`jeroo-core` also has `error.rs`.

---

## 4. Technology and references

| Layer | Choice | Link |
|---|---|---|
| App shell | Tauri 2 (Rust) | https://v2.tauri.app/ |
| Sidecar bundling | Tauri external binaries | https://v2.tauri.app/develop/sidecar/ |
| UI | React 19 + TypeScript + Vite | https://react.dev/ , https://vite.dev/ |
| Styling | Tailwind CSS | https://tailwindcss.com/ |
| Animation | Motion (formerly Framer Motion) | https://motion.dev/ |
| Island rendering | HTML canvas 2D with custom tweening (PixiJS only if profiling demands it) | https://pixijs.com/ |
| Editor | CodeMirror 6 with a custom Jeroo language mode | https://codemirror.net/ |
| State | Zustand | https://zustand.docs.pmnd.rs/ |
| PDF in Python | PyMuPDF | https://pymupdf.readthedocs.io/ |
| Vision | OpenCV (headless) + NumPy | https://opencv.org/ |
| OCR for scanned PDFs | RapidOCR (ONNX, pip-installable) | https://github.com/RapidAI/RapidOCR |
| Sidecar packaging | PyInstaller | https://pyinstaller.org/ |
| Rust PDF display fallback | pdfium-render | https://github.com/ajrcarey/pdfium-render |
| L2 model API | Anthropic API | https://docs.claude.com/ |
| Jeroo reference | Official site | https://jeroo.org/ |

Rust crates: `serde`, `serde_json`, `thiserror`, `zip`, `tokio`, `uuid`, `proptest` (tests), `insta` (snapshot tests).

**[note]** Golden traces use a committed JSON file regenerated with
`UPDATE_GOLDEN=1` instead of `insta`, to avoid needing `cargo-insta`.

---

## 5. Domain spec (confirmed behavior)

Use this section as the single definition of Jeroo for both simulators.

### 5.1 Island and map (`.jev`)

- 24 text rows of 24 characters, row 0 at the top. `.` clear, `N` net, `W` water, `F` flower.
- Unknown character: error naming row and column. Never guess.
- Accept CRLF and LF, trailing blank line. Any other size is an error.

### 5.2 Coordinates and directions

- Constructor is `Jeroo(row, column, DIR, flowers)`: **row first**, both counted from 0 at the top-left (northwest) corner. Confirmed against a real Jeroo-saved file. One helper function writes every constructor in the codebase; a test locks the argument order.
- NORTH is row-1, EAST is col+1, SOUTH is row+1, WEST is col-1.
- Expected-state files use physical `x = column`, `y = row` for Jeroo positions, and `[row, col]` for flower cells.

### 5.3 Language (Python-style)

Native `.jsc` layout, which is what Jeroo itself saves:

```
@PYTHON
def hopPlant(self):
    self.hop()
    self.plant()

def solve(self):
    self.hop(3)
    self.hopPlant()
    self.turn(LEFT)
@@
left = Jeroo(10, 0, EAST, 13)
left.solve()
```

- Header line `@PYTHON`, then methods, then a line containing only `@@`, then the main section with no `def main()` wrapper and no indent.
- Always **export** the native layout. On **import**, also accept a `def main():` wrapper and convert it.
- Four-space indent, colon after every `def`, `if`, `elif`, `else`, `while`. No semicolons. No `for`. `while` is the only loop.
- Constructor forms: `Jeroo()`, `Jeroo(flowers)`, `Jeroo(row, col)`, `Jeroo(row, col, DIR)`, `Jeroo(row, col, flowers)`, `Jeroo(row, col, DIR, flowers)`. Defaults: row 0, col 0, EAST, 0 flowers. At most four Jeroos.
- Actions: `hop()`, `hop(n)`, `turn(LEFT|RIGHT)`, `pick()`, `plant()`, `toss()`, `give(LEFT|RIGHT|AHEAD)`.
- Sensors (conditions only): `hasFlower()`, `isFacing(NORTH|EAST|SOUTH|WEST)`, `isFlower(dir)`, `isNet(dir)`, `isWater(dir)`, `isJeroo(dir)`, `isClear(dir)`. Directions: AHEAD, LEFT, RIGHT, HERE (`HERE` only for `isFlower`). Combine with `not`, `and`, `or`.
- Methods are top-level `def name(self):`, call others as `self.name()`, cannot declare Jeroos, and can only be called on a Jeroo.

### 5.4 Semantics

- Hopping onto a net, water, another Jeroo, or off the island is a **crash**. Hopping onto a flower is fine.
- `pick()` removes a flower on the current cell and adds one to the Jeroo.
- `plant()` places a flower if the Jeroo has one and the cell has none.
- `toss()` onto a net removes that net; the tossed flower is lost.
- `give(dir)` moves one flower to the Jeroo in that direction.
- **Warnings (not crashes):** `plant()` with no flowers; `plant()` on an existing flower.
- Main-section calls run strictly in order, so Jeroo A finishes completely before Jeroo B starts.
- Infinite-loop guard: abort after 3,000,000 executed lines.

**[note] Confirmed by the course's real solutions (see `docs/UNVERIFIED.md`):**
cells off the island read as **water** to sensors (Harvester depends on it);
hopping over a flower does not pick it; `isClear` is false on a flower cell; a
crash stops the whole program.

### 5.5 Output rules (user's standing requirements, hard)

1. The `.jsc` file contains **no comments and no description text**. No `#`. Explanations go in the app UI, never in the file.
2. Respect every limit in the assignment literally: banned constructs, required method names, how many times an action must be used, what main may contain, flower budgets, line limits ("main has at most 12 lines", "each action has 10 or fewer lines").
3. Zip layout: one subfolder per assignment, named after the PDF with the lab number removed (`02b.Beautify.pdf` becomes `Beautify`). Each subfolder holds the PDF, the map file(s) under their own names, and the code file renamed to match (`Beautify.jsc`).
4. Remove any upload-id prefix such as `964d6f54-` from filenames.
5. Code style: the simplest code a student would write, built from small reusable methods when the lab asks for that.

**[note]** The course zip also drops trailing version suffixes:
`05a.Harvester_2_1.pdf` → folder `Harvester`, `05d.Real_Maze_1.pdf` →
`Real_Maze`. `names.rs` implements this.

### 5.6 Unverified items (implement behind flags, log to `docs/UNVERIFIED.md`)

- Exact behavior of `isClear` with flowers (the reference treats a flower cell as not clear).
- Whether `give()` to a Jeroo with a full pocket has any limit.
- Behavior of `W` and `F` characters in maps beyond what is described (they are documented but unseen in samples).
- Anything else not stated above.

---

## 6. IPC contract (Rust <-> Python)

JSON-RPC 2.0, newline-delimited, over the sidecar's stdio. All paths are absolute. All coordinates use the conventions in 5.2.

### 6.1 Methods

| Method | Params | Result |
|---|---|---|
| `engine.ping` | none | `{version, capabilities[]}` |
| `pdf.analyze` | `{pdf, maps[], options}` | `AnalysisResult` (see 7.9) |
| `rules.extract` | `{text}` | `{rules[], uncertain[]}` |
| `figures.read` | `{pdf, page, bbox?, map?}` | detected grid, tiles, confidence |
| `tiles.calibrate` | `{figure_id, samples[]}` | updated template library |
| `plan.solve` | `{map, goal, rules, jeroos[], options}` | `{jsc, report, alternatives[]}` |
| `verify.run` | `{jsc, map, goal, rules}` | `VerifyReport` |
| `llm.assist` | `{pdf, pages[], task}` | structured suggestions (L2 only) |
| `job.cancel` | `{job_id}` | `{ok}` |

### 6.2 Notifications (Python to Rust)

`progress` with `{job_id, stage, percent, message}`. Stages for `pdf.analyze`: `open`, `text`, `figures`, `grid`, `tiles`, `align`, `goal`, `rules`, `plan`, `verify`, `done`.

### 6.3 Core types (JSON)

```json
{
  "Rule": {"id":"r1","kind":"ban_construct|require_construct|max_lines_main|max_lines_method|required_method_name|flower_budget|max_jeroos|max_action_uses|custom",
           "value": "while", "source_text":"…", "page":2, "confidence":0.93, "confirmed":false},
  "Goal": {"jeroos":[{"start_x":0,"start_y":10,"start_dir":"EAST","start_flowers":13,
                      "end_x":10,"end_y":0,"end_dir":"NORTH","end_flowers":0}],
           "flowers":[[2,3]], "flower_count":52, "nets_remaining":60,
           "nets_removed":[[r,c]], "provenance":{"source":"vision|text|llm|user","confidence":0.88}},
  "VerifyReport": {"ok":true,"errors":[],"warnings":[],"lint":[],"line_counts":{"solve":6},
                   "final_map":"…24 rows…","jeroos":[{"id":1,"end":[x,y,"NORTH",0]}],
                   "sim_agreement":true}
}
```

`docs/IPC.md` must contain the full JSON Schema for every type; both sides validate against it in tests.

---

## 7. Python engine

### 7.1 PDF pipeline overview

```
PDF → [open] → page text (+layout blocks) ─────────────┐
        │                                                │
        ├→ rasterize pages (200 dpi)                      │
        │     └→ [figures] find island pictures           │
        │            └→ [grid] find cell lattice          │
        │                   └→ [tiles] classify cells     │
        │                          └→ [align] anchor to .jev
        │                                 └→ [goal] diff start vs end
        └→ scanned page? → [ocr] RapidOCR text ───────────┤
                                                          ▼
                                              [rules] extract limits and requirements
                                                          ▼
                                          Review screen (user confirms or edits)
                                                          ▼
                                       [plan] solve → [verify] prove → export
```

### 7.2 Text extraction

- PyMuPDF `page.get_text("dict")` for blocks with coordinates. Keep reading order.
- If a page has under ~40 characters of real text but contains a large image, treat it as scanned: render at 300 dpi and run RapidOCR. Mark text provenance as `ocr` with per-line confidence.
- Normalize: fix hyphenation, merge soft line breaks, map smart quotes, keep a character-offset map so each extracted rule can point back to its page and sentence.

### 7.3 Finding the island pictures (vision, no AI)

Lab sheets show "Starting island" and "Ending island" as pictures of the 24x24 grid (sometimes cropped or scaled).

1. Pull embedded images with `page.get_images()` plus rasterized page crops for vector figures. Keep both.
2. Locate figure regions near the captions "Starting island" and "Ending island" by text proximity; fall back to the largest square-ish images.
3. **Grid detection:** convert to grayscale, compute horizontal and vertical edge projection profiles, then autocorrelate to get the cell pitch (`gridfind.py`). Confirm with Hough lines as a cross-check. Output: origin, pitch, rows, cols. Accept non-24x24 crops and record which window of the island they show.
4. **Tile classification** (`tiles.py`): for each cell build a feature vector (mean color in LAB, color histogram, small normalized thumbnail, edge density). Classes: `clear`, `net`, `water`, `flower`, `jeroo_N/E/S/W`, plus `unknown`.
   - Primary method: template matching against a **template library** learned from the PDFs themselves, not from bundled copyrighted art.
   - **Self-calibration:** the Starting-island picture is also described exactly by the `.jev` map. Align the picture to the map (7.5) and use the map's known tiles as labeled training data to learn each tile's appearance for this PDF. Jeroo sprites are found as cells that are non-background and not in the map; their direction is found by matching four rotations of the learned sprite.
   - If nothing aligns, show a **Teach** dialog: user clicks one example each of clear, net, flower, water, Jeroo-facing-each-direction. Those become templates (`calibrate.py`) and are cached for that course's style.
5. Output a `Figure` with a tile grid, per-cell confidence, and the cell crop images for the UI overlay.

**[note]** In the course PDFs the island pictures include a one-cell water
border drawn around the 24x24 grid (blue frame); grid detection should expect
a 26x26 lattice whose outer ring is water.

### 7.4 Alignment to the map

- Given the Starting-island tile grid and the `.jev`, slide the picture window over the map and score by agreement of net, water, and flower cells. Take the best offset; require a clear margin over the second best, else flag `ambiguous` and ask the user.
- The same offset applies to the Ending-island picture on the same page layout.

### 7.5 Goal reconstruction (`goal/diff.py`)

Compare the aligned Starting and Ending tile grids:

- Cells that were `net` and are now clear → `nets_removed`.
- Cells that gain `flower` → flowers to plant; cells that lose `flower` → flowers to pick.
- Jeroo sprites in the Ending picture → final positions and directions. Match them to starting Jeroos by the constructor positions in the Starting picture and by any naming in the text.
- Start-state Jeroos (position, direction, flower count) come from the Starting picture plus text such as "has 13 flowers" (from rules/number extraction).
- Produce `Goal` with provenance and per-field confidence. Low-confidence fields appear highlighted in the review screen.

### 7.6 Rule extraction (`text/rules.py`)

Deterministic pattern library over normalized text, case-insensitive, with number words ("twelve") handled in `numbers.py`. Each hit returns a `Rule` with `source_text`, page, confidence.

Patterns cover at least:
- Bans: "may not use", "do not use", "without using", "not allowed to use", "cannot use" + `while`, `if`, `for`, `hopping more than`, etc.
- Requirements: "must use", "should use", "use a while loop", "at least one `if`".
- Limits: "main (method) has at most / no more than / fewer than N lines", "each action/method has N or fewer lines", "at most N Jeroos", "N flowers", "no more than N flowers".
- Names: "name the method …", "call it …", "must be named …".
- Usage counts: "use `hop(n)` at most N times".
- Anything matching a trigger word but not a known pattern becomes a `custom` rule with `confidence ≤ 0.4`, shown to the user as "please read this sentence".

A **rule-test harness** feeds a corpus of real sentences with hand-labeled outputs; target at least 95 percent exact match on the user's corpus before the milestone closes.

**[note]** The compound-conditional labs phrase limits as tiered credit
("To get 90% credit … To get 100% credit …") and as source-count rules: "only
one while loop, and only start the loop one time", "only one hop()… having
the hop() in another action and then calling that action counts as using
more than one", "only one if statement without any elifs or an else", "only
one isFlower(HERE)", "only one self.turn(RIGHT) and one self.turn(LEFT)",
"the same code must work on both island files", "must stop executing when it
reaches the ending condition". The rule model needs a credit tier and a
static source-count rule kind that follows method calls.

### 7.7 Planner and solver

All deterministic, explainable, and always re-verified.

> **As built (M7):** the planner is the Rust crate `crates/jeroo-plan`, not
> Python `planner/*.py`. It runs thousands of candidate programs per solve,
> and in Rust they run on the same interpreter as the export gate (no
> second simulator to keep in step, about 100x faster than a Python loop).
> Direct routes are BFS over `(row, col, dir)` with tasks visited in every
> order for up to a few targets; loop programs come from wall-following and
> row-sweeping strategies whose `while`/`if` conditions are learned from
> the run, plus a bounded search over small loop bodies when no strategy
> fits. Every candidate is run for real and ranked by: meets the goal on
> every map, passes every rule, highest credit tier, works on the changed
> maps, fewest lines.
>
> **As built (M8):** code shaping is `crates/jeroo-plan/src/shape.rs`.
> Each Jeroo calls one entry method (Jeroos with the same route share it);
> repeats become methods (a repeated unit, `a b a b`, becomes two calls of
> `a b`); with `while` allowed or required, runs of one statement become
> `while` loops whose condition is learned from the sensor readings before
> each repeat and after the last; "use an if" wraps a statement in a test
> that holds every time it runs; methods over the line limit are cut into
> parts. Method names come from what they do (`hopPlant`, `hopPlantFive`,
> `turnAround`, `solvePart1`). Variant maps exist for goals that pick
> flowers (see UNVERIFIED.md U24).

**Graph search (`graph.py`).** State `(row, col, dir)`. Moves: hop, turn left, turn right. BFS gives shortest instruction count; A* with Manhattan heuristic for speed. Obstacles: nets, water, off-island, and the final or current cells of other Jeroos as the schedule dictates. Output: raw step list, then run-length collapse into `hop(n)`.

**Task derivation (`tasks.py`).** From the Goal produce a task set: plant list, pick list, net-removal list (needs `toss()` facing the net from an adjacent cell with a flower in hand), and per-Jeroo final pose. Net-removal requires flowers; account for the flower budget and re-pick opportunities.

**Routing (`route.py`).** Visit targets in a cost-minimizing order. Exact Held-Karp DP for up to about 12 targets, else nearest-neighbor + 2-opt + or-opt. Edge costs are pose-aware BFS distances (turns count). Handle "must end at X facing Y".

**Assignment (`assign.py`).** For several Jeroos, assign targets by min-cost matching, respect each Jeroo's flower count and `give()` options, then plan sequentially because main calls run in order. Verify no Jeroo lands on a cell currently occupied by another.

**Code shaping (`shape.py`, `compress.py`).**
- Turn raw steps into code, then compress repeated sequences into methods using Re-Pair or a longest-repeat greedy, bounded by line limits and by "required method names".
- Name methods from a verb dictionary (`hopPlant`, `turnAround`, `layRow`); apply required names from rules first; ensure a `solve` or other mandated entry.
- Enforce limits by iterating: tighten extraction until `main` and every method meet their line caps; report if impossible.
- Respect bans (for example "no while") by never emitting banned constructs, and requirements (for example "must use while") via loop synthesis.

**Loop and condition synthesis (`loops.py`, `synth.py`).** When `while` or `if` is allowed or required:
- Enumerate small templates: `while isClear(AHEAD)`, `while not isNet(AHEAD)`, `while isFlower(HERE)`, `if hasFlower()`, etc., wrapped around candidate bodies drawn from the compressed repeats.
- Accept a candidate only if the simulator proves it produces the same final state **and**, when the assignment says "works on other maps" or uses sensors, also on a set of generated variant maps (mutated obstacle positions, same constraints) so it does not overfit one picture.
- Prefer the shortest verified program that meets all rules.

**Fallback (`7.4 of planner`).** If a task shape is unknown (goal has structure the search cannot reach, such as conditionals over unknown maps), return the partial plan plus a human-readable explanation of the gap, and open the editor with the partial code. Optionally offer L2.

### 7.8 Verification (`verify.py`)

1. Parse and lint: no comments, native layout, indent rules, only allowed constructs.
2. Run the Python reference simulator, then (from Rust) the production simulator on the same inputs; compare traces.
3. Check goal: Jeroo end poses, flower set, flower count, nets remaining.
4. Check rules: bans, requirements, line limits, names, budgets, usage counts.
5. Return `VerifyReport`; `ok` is true only if all pass and both simulators agree.

### 7.9 AnalysisResult

```json
{
  "pages": 3,
  "text_provenance": "native|ocr|mixed",
  "figures": [{"id":"f1","page":1,"role":"start|end|other","grid":{"rows":24,"cols":24},
               "offset":[0,0],"confidence":0.97,"tiles":"…","uncertain_cells":[[r,c]]}],
  "goal": {"…":"Goal"},
  "rules": ["Rule"],
  "map_check": {"map":"path.jev","matches_start_figure":true,"score":0.99},
  "plan": {"jsc":"…","verify":"VerifyReport","explanation":["Walks to row 10 …"]} ,
  "needs_review": ["rules.r3 low confidence","figure f2 alignment ambiguous"]
}
```

### 7.10 Optional L2 assist (`llm/`)

- Off by default. The user pastes an API key in Settings; stored with the Windows Credential Manager via the Rust `keyring` crate, never in plain files, never logged.
- Used only for: (a) structured rule extraction from text and page images when L1 rules have low confidence, (b) reading a figure when vision confidence is low, (c) explaining a failed plan.
- Strict JSON-schema output; results are marked `provenance: "llm"` and **always** shown in review and run through the verifier. A model's suggestion is never applied silently.
- Send only the pages needed; show the user what will be sent before the first call.

> **As built (M10):** the engine builds the request (`engine/jeroo_engine/llm/`)
> so the preview and what is sent are the same object; Rust (`crates/jeroo-io/src/assist.rs`)
> keeps the key in the OS credential store through the `keyring` crate and
> passes it to the engine for one call. Every send needs the digest of the
> preview the user saw, so a changed request cannot go out unseen; the
> preview is shown before each call, not only the first. Requests use the
> official `anthropic` Python SDK with strict JSON-schema output
> (`output_config.format`) and server-side refusal fallbacks; the default
> model is `claude-opus-5-5` (editable in Settings). Rule suggestions arrive
> unconfirmed with `provenance: "llm"`; a picture reading arrives as a goal
> the user may accept (it then becomes theirs); an explanation is text only.
> Model buttons are hidden while the assist is off. Tests use a mock
> provider (`JEROO_LLM_MOCK`) and a test key store (`JEROO_TEST_KEYSTORE`);
> no real API call is made by the test suite (UNVERIFIED.md U26).

---

## 8. Rust core (`jeroo-core`)

### 8.1 Modules

- `island.rs`: 24x24 grid, sets for nets, water, flowers, Jeroo list.
- `jev.rs`: parse and write `.jev` with exact errors; round-trip tests.
- `lexer.rs`, `parser.rs`, `ast.rs`: hand-written lexer and recursive-descent parser for the grammar in 5.3, with line and column error positions and friendly messages ("line 4: missing colon after `while`").
- `interp.rs`: tree-walking interpreter implementing 5.4, step-limited.
- `trace.rs`: structured trace for animation (below).
- `jsc.rs`: read native and `def main()` forms; write native; comment stripping; constructor helper.
- `rules.rs`: rule model and checker (bans, requirements, line counts, names, usage counts, budgets).
- `verify.rs`: combine sim result, goal comparison, and rules into `VerifyReport`.
- `zipout.rs`, `names.rs`: assignment name cleaning and zip writer exactly per 5.5; also zip import.

### 8.2 Trace format (drives every animation)

The interpreter emits one event per primitive action, with enough data to animate and to scrub both directions.

```rust
pub enum Event {
  Hop   { jeroo: u8, from: (u8,u8), to: (u8,u8) },
  Turn  { jeroo: u8, from: Dir, to: Dir },
  Pick  { jeroo: u8, at: (u8,u8) },
  Plant { jeroo: u8, at: (u8,u8) },
  Toss  { jeroo: u8, target: (u8,u8), net_removed: bool },
  Give  { from: u8, to: u8 },
  Warn  { jeroo: u8, kind: WarnKind, at: (u8,u8) },
  Crash { jeroo: u8, cause: CrashCause, at: (i16,i16) },
  Line  { line: u32, method: String },   // for editor highlighting
}
```

Each event carries its source line so the editor highlights the executing line during playback. The trace is serialized once and handed to the UI; stepping backward replays from snapshots taken every N events.

**[note]** Implemented as `TraceStep { line, event }` with the line on every
step; added `Spawn` for Jeroo creation; `Toss.target` is `(i16, i16)` because a
toss can aim off the island. Jeroo ids are 0-based in creation order.

### 8.3 Tauri commands (exposed to the UI)

`open_map`, `save_map`, `open_jsc`, `save_jsc`, `parse_jsc`, `run_sim`, `verify`, `export_zip`, `import_zip`, `analyze_pdf` (proxied to engine), `solve` (proxied), `calibrate_tiles`, `list_recent`, `save_project`, `load_project`, `set_api_key`, `get_settings`. Long operations emit events on a channel the UI subscribes to.

### 8.4 Import and export

- **Import:** `.jev`, `.jsc` (both layouts), `.pdf`, a previously exported zip (restores every assignment), `.jstudio` project, or a folder (auto-pairs each PDF with maps by name).
- **Export:** `.jsc` (native, comment-free), `.jev`, the assignments zip, and the project file. All writes go through `names.rs` for filename cleaning and are re-verified first; Export is disabled until verification passes (with a "Export anyway" escape hatch that stamps nothing into the file but warns the user).

---

## 9. User interface: modern and animated

The goal is a polished product feel: fast, calm, and delightful, never janky.

### 9.1 Design language

- **Look:** dark-first with a light theme. Soft glass panels (`backdrop-filter: blur`), generous radius (14 to 20 px), a restrained accent gradient (indigo to teal), low-contrast borders, layered shadows.
- **Type:** Inter (UI) and JetBrains Mono (code), loaded locally so the app works offline.
- **Tokens:** define in `styles/tokens.css`: color scale, spacing 4 px grid, radii, shadows, blur, durations, easings. All components read tokens only.
- **Iconography:** one consistent set (Lucide). Original Jeroo mascot and tile art drawn as SVG for this app; do not copy official Jeroo sprites.
- **Accessibility:** WCAG 2.1 AA contrast, full keyboard navigation, visible focus rings, ARIA live region for simulator events, tile identity never by color alone (icons plus patterns), and complete `prefers-reduced-motion` support.

### 9.2 Motion system (`ui/src/motion/`)

Define once, reuse everywhere.

| Token | Value | Use |
|---|---|---|
| `spring.soft` | stiffness 170, damping 22 | panels, cards |
| `spring.snappy` | stiffness 380, damping 30 | buttons, toggles |
| `ease.out` | cubic-bezier(.22, 1, .36, 1) | enter transitions |
| `dur.fast` / `dur.base` / `dur.slow` | 120 / 240 / 480 ms | micro / standard / page |
| `stagger.list` | 40 ms | list and chip reveals |

Rules: animate transform and opacity only; no layout thrash; shared-element transitions between screens with `layoutId`; every animation has a reduced-motion variant that becomes an instant or fade-only change.

### 9.3 Screens and flows

1. **Home / Drop zone.** Large animated drop target ("Drop PDFs, maps, or a zip"). Recent projects as a staggered card grid. Drag-over state morphs the border into a glowing pulse. Batch drops create a queue.
2. **Analyze.** A vertical stepper whose stages (`text`, `figures`, `grid`, `tiles`, `align`, `goal`, `rules`, `plan`, `verify`) light up as `progress` events arrive. Each finished stage expands a small live preview (extracted sentence, detected grid overlay, tile mosaic). Smooth progress ring, cancel button, and an elapsed timer.
3. **Review.** Split view. Left: the PDF page with detected figures highlighted by animated outlines and rule sentences highlighted in context. Right: editable facts: rules as chips (confidence badge, "confirm", "edit", "delete"), goal summary, and an interactive tile overlay where uncertain cells pulse amber and can be corrected by click. Confirming a rule animates its chip from amber to green.
4. **Solve and Simulate (main workspace).**
   - **Island canvas:** 24x24 grid, smooth pan and zoom (wheel, pinch, drag), minimap, grid toggle, tile hover tooltips.
   - **Jeroo rendering and animation:** hop = eased translate with a small arc and squash-and-stretch on landing; turn = quick rotation with slight overshoot; pick = flower scales down into the Jeroo with a sparkle; plant = bloom scale-in with a soft ring; toss = projectile arc that pops the net; give = arc between Jeroos; crash = camera shake, red pulse on the cell, and the line in the editor flashes. Each Jeroo gets a distinct accent color and trail.
   - **Playback bar:** play/pause, step back and forward, speed (0.25x to 16x), loop, a **scrubbable timeline** with event ticks colored by type, jump-to-crash, and a "show final state" toggle that previews the end picture as ghosts.
   - **Editor:** CodeMirror with Jeroo syntax highlighting, inline errors, auto-indent to four spaces, `#` blocked, bracket-less structure helpers, method outline sidebar, and live counters ("main 7/12 lines", "while: banned"). The executing line glows in sync with playback.
   - **Checks drawer:** slides up showing PASS/FAIL, each rule as a row with an animated check or cross, and goal mismatches drawn on the canvas as red outlines with ghost targets.
5. **Map editor mode.** Paint nets, water, flowers; place Jeroos with direction; symmetric and fill tools; undo and redo with an animated history strip.
6. **Export.** A summary sheet that animates in: files to be written, their cleaned names, the zip tree preview, verification badge. One primary button; success state with confetti-free subtle checkmark morph and "Show in folder".
7. **Settings.** Theme, motion level (full, reduced, off), engine status, API key for L2 with an explicit "what will be sent" preview, corpus calibration manager.

### 9.4 Global UX

- **Command palette** (Ctrl+K): every action searchable.
- **Keyboard:** Space play/pause, Left/Right step, Ctrl+Enter run, Ctrl+S save, Ctrl+E export.
- **Toasts** slide in with spring physics; errors always include a "fix" action when one exists.
- **Empty and loading states** are designed (skeleton shimmers), never blank.
- **Window chrome:** custom title bar with drag region, Windows snap-friendly, smooth maximize.
- **Performance budget:** 60 fps playback at 16x on a mid laptop; first paint under 400 ms; island canvas redraws only dirty rectangles.

### 9.5 Front-end state and data flow

- Zustand stores: `project`, `analysis`, `simulation` (trace, cursor, playing, speed), `editor`, `ui`.
- The simulation store holds the immutable trace from Rust and a cursor; the canvas renderer interpolates between snapshots using the motion tokens. Scrubbing only changes the cursor.
- All Tauri calls are wrapped in a typed client generated from `docs/IPC.md` types.

---

## 10. Packaging and release

1. Build the engine: `pyinstaller --onefile --name jeroo-engine engine/jeroo_engine/__main__.py` (include RapidOCR ONNX models via `--add-data`). Rename to `jeroo-engine-x86_64-pc-windows-msvc.exe` and place in `src-tauri/binaries/`.
2. Configure `tauri.conf.json` `bundle.externalBin` with `binaries/jeroo-engine`, and grant the shell capability to execute it as a sidecar.
3. Build: `cargo tauri build`, producing an NSIS or MSI installer and a portable exe.
4. CI (`.github/workflows/ci.yml`) on a Windows runner: lint, unit tests (Rust and Python), differential simulator tests, corpus tests, then build and attach artifacts to a GitHub release.
5. Code signing optional; document the SmartScreen warning for unsigned builds.
6. Auto-update is off by default; if added, it must be opt-in.
7. Size target: under 200 MB installed including OCR models; document the breakdown.

**[note]** The supervisor spawns the engine with `std::process` (looking for a
bundled `jeroo-engine.exe` next to the app first), so no shell-plugin
capability is needed.

---

## 11. Testing strategy

1. **Format tests:** every `.jev` and `.jsc` form round-trips; unknown characters and wrong sizes fail with exact messages; constructor argument order locked.
2. **Simulator tests:** one test per action, sensor, crash type, and warning; golden-trace snapshots with `insta`.
3. **Differential tests (`tools/diff_sims.py`):** generate thousands of random valid programs and maps; Rust and Python results (final map, poses, warnings, crash cause and location) must match exactly. Any mismatch fails CI.
4. **Vision tests:** a labeled corpus of figures (start and end) with expected tile grids; require at least 99 percent cell accuracy after self-calibration, and 100 percent after the Teach step, on the user's PDFs.
5. **Rule tests:** hand-labeled sentences to expected rules; at least 95 percent exact on the corpus.
6. **Planner property tests:** random solvable goals must produce code that verifies; random unsolvable goals must be reported as unsolvable, never with fake code.
7. **End-to-end corpus run:** for each PDF in `corpus/`, run `pdf.analyze` then `plan.solve` then verify, and compare with `corpus/expected/*`. Track a coverage number (labs solved fully automatically, solved after review, unsolved) in a CI report. Every new failure becomes a corpus entry before it is fixed.
8. **Packaging tests:** filename cleaning (`964d6f54-02b.Beautify.pdf` becomes `Beautify`), zip layout, no `#` in any shipped `.jsc`, re-verification of the unzipped file.
9. **UI tests:** Playwright against the web build for flows (drop, analyze, review, run, export) plus visual regression screenshots at fixed animation frames; reduced-motion run included.
10. **Accessibility tests:** axe checks on every screen, keyboard-only walkthrough.

---

## 12. Milestones (build in this order)

| # | Milestone | What exists afterward | Acceptance |
|---|---|---|---|
| M0 | Skeleton | Repo, CI, Tauri window, sidecar ping round-trip | `engine.ping` visible in UI; CI green |
| M1 | `jeroo-core` | `.jev` + `.jsc` parse/write, interpreter, trace, CLI | All simulator and format tests pass |
| M2 | Python reference sim | Same semantics in Python | Differential suite: zero mismatches over 10k cases |
| M3 | UI shell and simulator view | Design system, motion tokens, island canvas, editor, playback, scrubbing, crash effects | Hand-written `.jsc` runs and animates at 60 fps; reduced-motion works |
| M4 | Import/export | All import and export paths, zip, naming, verification gate | Round-trip a real exported zip byte-for-byte equivalent in layout |
| M5 | Rules engine | Text extraction, OCR, rule patterns, review chips | 95 percent rule accuracy on the corpus |
| M6 | Vision | Figure find, grid find, tile classify, self-calibrate, align, Teach dialog | 99 percent cell accuracy on corpus; Teach reaches 100 percent |
| M7 | Goal and planner v1 | Diff to goal, BFS, routing, tasks for plant/pick/net/pose, single and multiple Jeroos | Corpus labs of those types solve and verify automatically |
| M8 | Planner v2 | Method extraction, line-limit fitting, loop and condition synthesis, variant-map checks | Labs with banned `while` and line limits verify; requirement labs verify |
| M9 | Review and Analyze UX | Animated stepper, split review, overlay corrections, batch queue | Full wizard flow works end to end on corpus |
| M10 | Optional L2 | Key storage, preview of what is sent, structured suggestions into review | Verified fallback improves corpus coverage without bypassing the verifier |
| M11 | Polish and release | Accessibility pass, perf pass, installer, docs, signed or documented unsigned build | All tests green; coverage report published |

---

> **As built (M11):** accessibility is checked with axe-core on every
> screen (`ui/tests/ui_a11y.cjs`), performance with `ui/tests/ui_perf.cjs`,
> coverage with `tools/coverage.py` (`docs/COVERAGE.md`). The installer is
> built in CI from `src-tauri/tauri.release.conf.json` (engine sidecar) and
> is unsigned; `docs/RELEASE.md` explains what that means for users and how
> to sign it later.

## 13. Data and corpus plan

- The user supplies their real PDFs and maps; copy them into `corpus/` and hand-write `expected/<lab>/goal.json` and `rules.json` once per lab. These are the ground truth for vision, rules, and planner tests.
- Each solved lab also stores its verified `.jsc` as a regression fixture.
- Keep private PDFs out of any public repo; use a git-ignored folder plus a manifest of hashes.
- Build a **style cache**: once the Teach step or self-calibration learns how a course's tiles look, store the templates keyed by a perceptual hash of the figure style, so later PDFs from the same course skip calibration.

---

## 14. Risks and mitigations

| Risk | Mitigation |
|---|---|
| Unusual PDF layouts or scanned photos defeat vision | Self-calibration from the `.jev`; Teach dialog; OCR path; manual goal painting always available |
| A rule sentence is missed or misread | Confidence plus mandatory user confirmation of every rule before export; unmatched trigger words surface as "read this sentence" |
| Planner cannot synthesize a conditional or sensor-based lab | Variant-map verification; partial result plus editor; optional L2 suggestions, still verified |
| Rust and Python simulators drift | Differential CI gate; export blocked on disagreement |
| Unverified Jeroo behavior | Behind flags, listed in `docs/UNVERIFIED.md`, request real samples |
| Large installer | PyInstaller excludes; ONNX models only; document size budget |
| OCR on Windows packaging issues | Pin RapidOCR and onnxruntime versions; smoke test the frozen sidecar in CI |
| Comments or descriptions leaking into `.jsc` | Editor blocks `#`; writer strips; verifier lints; unzip-and-reverify test |
| Animation hurting performance or accessibility | Transform and opacity only, budgets in tests, full reduced-motion path |
| API key exposure (L2) | Credential Manager storage, never logged, preview of outbound content, off by default |

---

## 15. Definition of done

- A new user can drag a Jeroo PDF and its `.jev` onto the window and, within a minute, see a verified solution animate on the island and export a correct zip. When automatic understanding falls short, the review screen gets them there in a few clicks.
- Every shipped `.jsc` is comment-free, native layout, verified by both simulators, and passes every confirmed rule.
- Import and export work for `.jsc`, `.jev`, zip, and project files.
- The UI is smooth at 60 fps, accessible, themeable, and fully usable with reduced motion.
- The corpus coverage report shows the share of labs solved automatically, solved after review, and unsolved, and no lab ever produces unverified output.

---

## 16. Master prompt for Claude Opus 5.5 (paste this to start)

> You are the lead engineer building **Jeroo Studio**, a Windows desktop app. Read `docs/PLAN.md` fully before writing code. It is the specification.
>
> **Stack:** Tauri 2 (Rust) shell and `jeroo-core` crate; React + TypeScript + Vite + Tailwind + Motion for the UI; CodeMirror 6 editor; a Python 3.12 sidecar `jeroo-engine` (PyMuPDF, OpenCV, NumPy, RapidOCR) bundled with PyInstaller and talking JSON-RPC over stdio.
>
> **Non-negotiables:** (1) Never export code that the simulator has not verified; the Rust and Python simulators must agree. (2) `.jsc` files contain no comments or description text, ever, and use the native layout (`@PYTHON`, methods, `@@`, main section without `def main()`). (3) `Jeroo(row, column, DIR, flowers)` argument order is locked by a test. (4) Zips use one subfolder per assignment named after the PDF with lab numbers removed. (5) Anything about Jeroo behavior not listed in section 5 is unverified: put it behind a flag and log it in `docs/UNVERIFIED.md`. (6) L2 model assist is optional, off by default, and its output is untrusted until verified and confirmed by the user. (7) Full reduced-motion support and keyboard accessibility.
>
> **Process:** Work milestone by milestone (M0 to M11 in section 12). Do not advance until the acceptance criteria pass. After each milestone, run all tests, commit with a clear message, and give a three-line report: works, verified, deferred. Ask me for real sample PDFs or maps whenever a behavior is unverified. Prefer small, tested modules. If a requirement conflicts with another, stop and ask instead of guessing.
>
> Start with M0 and M1 now.
