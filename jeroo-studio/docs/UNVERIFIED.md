# Unverified Jeroo behaviour

PLAN.md §5 says what is confirmed about Jeroo. Everything in this file is
**not** confirmed. Each item lists what the simulator does today and what kind
of real sample would settle it. If you have a Jeroo program and island that
shows the real behaviour, add it to `crates/jeroo-core/tests/fixtures/` and
move the item into PLAN.md §5.

## Confirmed by the course samples (moved out of "unverified")

These are now locked by `crates/jeroo-core/tests/real_labs.rs`, which runs the
five real solutions from `Jeroo_Assignments.zip` on their real maps:

| Behaviour | Evidence |
|---|---|
| Constructor is `Jeroo(row, column, ...)` | `Maze_Four.jsc` uses `Jeroo(1, 0, EAST)`; row 1, column 0 is the only open cell on that edge (row 0 is all nets). `Real_Maze.jsc` uses `Jeroo(19, 0, EAST)`, which is open; (row 0, column 19) is water. |
| Off the island reads as **water** for sensors | `Harvester.jsc` turns using `isWater(AHEAD)` on maps with no `W` cells at all. It only finishes correctly when the island edge counts as water. The PDFs show the island surrounded by sea. |
| Hopping over a flower does not pick it | Maze Four's ending island still shows every flower; the run leaves the map unchanged. |
| `isClear` is false for a flower cell | The slides define isClear as "nothing in the cell". Super Maze's `isClear(AHEAD)` check only stops at the right place under this rule. |
| `and` binds tighter than `or`, `not` tighter than both | Python rules; the course solutions rely on it and reach the PDF end states. |
| Native `.jsc` layout | All five real files: `@PYTHON`, methods, `@@`, main without indent. Our writer reproduces them byte for byte. |

## Still unverified (behaviour chosen, flagged)

| # | Behaviour | What the simulator does now | Sample needed |
|---|---|---|---|
| U1 | `pick()` with no flower here | No-op plus warning `pick_no_flower` | A program that picks an empty cell, and what Jeroo shows |
| U2 | `toss()` with no flowers | No-op plus warning `toss_no_flower` | Same, for toss |
| U3 | `toss()` when the cell ahead is not a net | Flower is spent and lost; nothing is placed | Jeroo's island after a toss at a clear cell |
| U4 | `give()` with no Jeroo there, or no flowers | No-op plus warning | Jeroo's behaviour or error text |
| U5 | `give()` limits (receiver pouch size) | No limit | Any documentation of a limit |
| U6 | Creating a Jeroo on a flower | Allowed; the flower stays | A map/program pair that does it |
| U7 | Creating a Jeroo on a net, in water, off the island or on another Jeroo | Runtime error, program stops | Jeroo's real error |
| U8 | Recursion depth | Error after 500 nested method calls | Jeroo's real limit, if any |
| U9 | Sensors other than `isFlower` with `HERE` | Rejected at parse time | Whether Jeroo accepts e.g. `isNet(HERE)` |
| U10 | Jeroo `if`/`while` in the main section (`while j.isClear(AHEAD):`) | Supported | A real file that does it |
| U11 | Reusing a Jeroo variable name (`a = Jeroo()` twice) | Compile error | Jeroo's behaviour |
| U12 | `W` (water) cells inside the island in `.jev` | Parsed as water; hopping in crashes | Already in RealMaze.jev, so parsing is real; crash-on-entry follows from the lab text but no crash sample yet |
| U14 | Extra folders in the course zip (`All_In_One/All.jsc`) | Kept and exported as extra files; extra code must compile and is rewritten native, but is not run (no map is paired with it) | What `All.jsc` is for: if it should pass on some map, which one |
| U15 | Dates of new or changed files in an exported zip | Current time in UTC (zip dates carry no time zone; the course zip's dates look like local time) | Whether local time matters to the course |
| U16 | How "uses" are counted for limits like "only one hop()" | Each call site of a method counts that method's uses again (from main); uncalled methods count once; sensors count inside `while`/`if`/`elif` conditions | A graded example where a helper method is called more than once |
| U17 | Credit tiers | Tier N's rules include every lower tier's ("do everything for 80% plus"); untiered rules always apply; export checks the chosen tier, default the highest | Whether a lab ever lists tiers that are not cumulative |
| U18 | "Start the loop one time" | No `while` runs inside another loop (directly or through calls) and none is reached from two call sites | A graded example |
| U19 | Which island picture is the start and which the end | Pictures side by side on one row: left is the starting island, right the ending island; a caption with "start"/"end" overrides | A lab whose pictures are stacked, or captioned differently |
| U20 | Ground under a Jeroo in a picture | Taken from the matched map (it cannot be seen). A Jeroo in an ending picture often reads below the confidence line (its only examples come from the starting picture) and is shown as "to check" | A lab where a Jeroo ends on a flower or a planted cell |
| U21 | Jeroo arrow style | Blue arrow, pointing toward its thinner end; any other style must be taught once (then matched by rotation) | Pictures from another Jeroo version or theme |
| U22 | Picture styles without a `.jev` | Built-in colour rules (course palette), half confidence, everything amber until taught | A lab sheet whose map file is not provided |
| U23 | Ending facing when the end picture shows a Jeroo | The arrow read from the picture is part of the goal; when the right cell is reached but the facing differs and that arrow was read with low confidence, it is a warning, not a failure (a Jeroo missing from the cell always fails) | A lab that says "facing does not matter" |
| U24 | Planned loop programs on other maps | A program must meet the goal on every map the lab provides. When the goal picks flowers, it is also run on 8 changed copies of each map (a random half of those flowers kept, same start and end) and programs that work on all of them rank first. Maze-type goals get no changed maps (a changed maze has no known goal), so a loop learned from one maze can rely on its layout | A lab graded on hidden maps; what "works on any map" means for a maze lab |
| U25 | Methods a planned program is split into | Long methods are cut into parts in order (`solvePart1`, ...) to fit "at most N lines"; a `while` the planner adds tests sensors learned from the route (for example `while self.isClear(RIGHT): self.hop()`), checked on the lab's maps; an `if` it adds for "use an if" tests something that is always true there | Whether graders accept a mechanical split, or an `if` whose test never fails |
| U26 | The model assist against the real API | Built and tested with a mock provider and a fake SDK client (request shape: strict JSON schema, refusal fallbacks, error mapping); no real API call was made because the build has no key. How well Claude reads these handouts and pictures is not measured. On Linux the key goes to the kernel keyring, which needs a session keyring (not present in containers); the Windows Credential Manager path is tested by the Windows CI job, macOS Keychain is untested | A run with a real key over the corpus labs |
| U27 | Block editor and keyboards | Blocks use Blockly's own keyboard navigation; the Code view stays the fully keyboard-tested way to edit (axe finds no violations in either view) | A screen-reader session in the block editor |
| U28 | One example island for a set of maps | A picture counts as a map's own only when it aligns with a score of 0.3 or less (course pictures score under 0.2 on their map, 0.4 or more on others). Maps with no picture of their own get the sheet's example goal carried over (`source: "example"`, half confidence): the same Jeroo start and end cells, and the same flowers and nets taken or added; a map is skipped when a Jeroo would stand in water or a taken flower or net is not there. A PDF is shared with map-only assignments when its pictures show one of their maps, or when the sheet names their maps ("KONG1.jev - KONG8.jev"). Numbered maps with no PDF of their own (KONG1, KONG2, ...) are grouped into one assignment. The planner does not yet solve multi-phase two-Jeroo maze sheets such as the midterm challenge | The real KONG maps and their sheet |
| U29 | In-app updates | The updater (Tauri plugin) reads `latest.json` from the latest GitHub release and installs the NSIS setup in passive mode after checking its signature against the public key built into the app. Signing with the generated key was checked locally; a full update from one installed version to the next on Windows has not been run yet (the first chance is 0.2.0 to 0.2.1). The MSI is not updated by the app | Installing 0.2.0, publishing 0.2.1, and updating from Settings |
| U30 | Classroom files | `.jassign` / `.jsubmit` are plain JSON (version 1), shared by hand (Google Classroom, email); no accounts, no server. Grading reruns each submission on the teacher's copy, so a submission is only as good as the teacher's goal and rules | A real class's hand-in flow |
| U13 | What "executed line" means for the 3,000,000 limit | Each statement, and each `if`/`elif`/`while` test, counts 1 | Jeroo's own counter |

## Notes about the uploaded files

- The uploaded `Beautify.jsc` uses `Jeroo(0, 10, EAST, 13)` for the left
  Jeroo, which is column first. Under Jeroo's row-first constructor that Jeroo
  starts on the top edge and walks off the island (test
  `uploaded_beautify_uses_column_first_and_crashes`). With the arguments
  swapped to `Jeroo(10, 0, EAST, 13)` and so on, it plants all 52 flowers
  around the cross with no warnings (test
  `beautify_with_row_first_constructors_outlines_the_cross`). The file is a
  good style sample (small reusable methods, `def main():` wrapper); only its
  numbers are swapped. Since M12 the app spots this on a failed run and offers
  to swap the four constructors (test `uploaded_beautify_gets_the_swap_hint`,
  `ui/tests/ui_tabs.cjs`).

- The course's `Harvester.jsc` uses `isFlower(HERE)` twice (the `while`
  condition and the `if`). Harvester 2's 100% tier allows one, so with every
  rule confirmed the gate passes it for 90% credit and fails it for 100%
  (test `course_solutions_meet_their_lab_rules`). The other three course
  solutions meet every rule of their lab sheets.

- Planned from its pictures, Harvester 2 also reaches 90%, not 100%. Map 2a
  has no flower at (23, 0) and map 2b does, so one program must test
  `isFlower(HERE)` both to pick and to know when to stop; with one
  `isFlower(HERE)` allowed, no loop the planner can build ends right on
  both maps (test `harvester_both_maps`). If the course expects 100%, a
  graded 100% solution would show which reading of the rules is meant.
