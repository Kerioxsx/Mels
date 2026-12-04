# IPC contract (Rust <-> Python engine)

JSON-RPC 2.0, one JSON object per line, over the engine's stdin/stdout.
stdout carries protocol only; the engine logs to stderr.

Errors use the standard codes: -32700 parse error, -32600 invalid request,
-32601 method not found, -32602 invalid params, -32603 internal error.

The Rust side (`src-tauri/src/sidecar.rs`) starts the engine lazily, times
out each call (30 s default), restarts the engine once if the connection
breaks, and kills it on exit. Lines without the request's `id` are treated
as notifications (`progress`, from M5 on).

## Implemented

### `engine.ping`

Params: none (or `{}`).

```json
{"jsonrpc":"2.0","id":1,"method":"engine.ping"}
{"jsonrpc":"2.0","id":1,"result":{"version":"0.1.0","capabilities":["ping"],"python":"3.12.7"}}
```

Result schema:

```json
{
  "type": "object",
  "required": ["version", "capabilities"],
  "properties": {
    "version": {"type": "string"},
    "capabilities": {"type": "array", "items": {"type": "string"}},
    "python": {"type": "string"}
  }
}
```

### `sim.run`

Reference simulation for the export gate's cross-check. Params
`{code, map, max_lines?, trace?}`; the result is the same envelope
`jeroo batch` prints: `{"compile_error": …}`, `{"map_error": "…"}` or
`{"result": RunResult}`. Rust compares it with its own run as JSON values.

### `pdf.text`

Params `{data: base64 PDF, ocr?: true}`. Result `{pages: [{page, text,
source: "native"|"ocr"|"none", confidence, notes: [string]}]}`. A page with
under 40 characters of text and an image covering at least a quarter of it
is treated as scanned and read with RapidOCR at 300 dpi (`source: "ocr"`,
mean line confidence). Without RapidOCR installed the page gets
`source: "none"` and a note instead of an error. PyMuPDF missing is error
`-32603`; an unreadable PDF or bad base64 is `-32602`.

### `rules.extract`

Params `{text}` or `{pages: [string]}`. Result `{rules: [Rule], uncertain:
[{text, page, reason}]}`.

### `pdf.rules`

Params as `pdf.text`. Result `{rules, uncertain, pages: [{page, source,
confidence, notes}]}`: text and rules of one PDF in one call (used on
import).

### `Rule`

```json
{
  "type": "object",
  "required": ["id", "kind", "value", "tier", "source_text", "page", "confidence", "confirmed"],
  "properties": {
    "id": {"type": "string"},
    "kind": {"enum": ["max_uses", "ban_construct", "require_construct", "single_loop_entry",
                      "start_end_positions", "stop_at_end", "same_code_all_maps", "pick_at",
                      "plant_at", "map_files", "max_lines_main", "max_lines_method",
                      "required_method_name", "flower_budget", "max_jeroos", "custom"]},
    "value": {},
    "tier": {"type": ["integer", "null"], "description": "credit tier the rule was listed under (80, 90, 100)"},
    "provenance": {"type": "string", "description": "optional; \"llm\" for a model suggestion (M10)"},
    "source_text": {"type": "string"},
    "page": {"type": ["integer", "null"], "minimum": 1},
    "confidence": {"type": "number", "minimum": 0, "maximum": 1},
    "confirmed": {"type": "boolean"}
  }
}
```

`value` by kind:

| kind | value | checked by |
|---|---|---|
| `max_uses` | `{item, max}`; item is `while`, `if`, `elif`, `else`, an action (`hop()`, `turn(LEFT)`, `turn()` = any turn) or a sensor (`isFlower(HERE)`, `isWater()` = any argument) | source count, call sites expanded (below) |
| `ban_construct` / `require_construct` | `"while"`, `"if"`, `"elif"`, `"else"` | source count |
| `single_loop_entry` | `null` | no `while` runs inside another loop or is reached from two call sites |
| `max_lines_main` / `max_lines_method` | `{max}` | statement lines (`elif`/`else` headers count) |
| `required_method_name` | `"name"` | method exists |
| `max_jeroos` | `{max}` | `Jeroo(...)` constructions in main |
| `same_code_all_maps` | `null` | finishes on every map of the assignment |
| `map_files` | `["A.jev", ...]` | warns if a listed map is missing |
| `pick_at` / `plant_at` | `[row, col]` | final island of each run (pick: maps that start with a flower there) |
| `start_end_positions`, `stop_at_end` | `null` | each map's goal (M7): Jeroos start where the start picture shows and end where the end picture shows; warn while there is no goal |
| `flower_budget` | `{max}` | not checked automatically yet (warn) |
| `custom` | `null` | by the user; shown as a warning once confirmed |

Usage counting follows the labs' wording: "having the hop() in another
action and then calling that action counts as using more than one hop()".
Each call of a method counts that method's uses again, starting from main;
a method main never calls counts once; a method that calls itself makes the
count fail. Sensors are counted in `while` and `if`/`elif` conditions.

### `pdf.page`

`{data: base64 PDF, page: 1.., dpi?: 110}` -> `{page, pages, png: base64,
width, height, scale, lines: [{text, bbox: [x0, y0, x1, y1]}]}`. Text lines
come from the PDF's own text (scanned pages have none); `dpi` is clamped to
36..200. A page past the end is `INVALID_PARAMS`.

### `vision.read`

Params `{data: base64 PDF, maps: {file name: .jev text}, examples?:
[Example], images?: true}`. Result `{figures: [Figure], notes: [string]}`
(the `Figure` and `Example` shapes are in FORMATS.md; `image` is a base64
PNG, present when `images` is true). Missing numpy or PyMuPDF is `-32603`
with an install hint; a bad example is `-32602`.

How a picture is read:

1. **Pictures.** Images on the page at least 90 pt wide and roughly
   square. Pictures side by side on one row are a pair: left is the
   starting island, right the ending island (see U19).
2. **Grid.** Water (the colour of the picture's outer ring, else blue) and
   nets (reddish pixels) mark tile edges. The pitch is the smallest whose
   comb of lines lines up best with those edges, `R(P) = |mean
   exp(2 pi i x / P)|`, no finer than a 24.5th of the land.
3. **Map.** The starting picture is laid over every map of the assignment
   at every offset; the map and offset where cells of one tile look most
   alike win (`align.score`; `ambiguous` when the runner-up is within 0.01).
4. **Tile looks.** Learned from that picture and map (thumbnail plus colour
   histogram per cell, nearest neighbour). Cells that look like no tile are
   Jeroos (at most 4). Without a map, built-in colour rules are used and
   confidence is halved. A second pass also learns from the picture's own
   cells (never a cell from itself), so an ending picture printed a little
   differently still reads cleanly.
5. **Jeroo direction.** The arrow is the largest saturated blue blob; it
   points to its thinner end. Once a Jeroo with a direction is taught, its
   look is matched by rotation instead.
6. **Taught examples** (user corrections) win over map-learned looks (which
   carry a 0.05 distance penalty once anything is taught) and colour rules
   (0.3). The taught cell itself always reads as taught.

`confidence` per cell is the margin between the nearest and second nearest
tile, `(d2 - d1) / d2`; cells under 0.35 are `uncertain`.

### `llm.assist` (optional, M10)

Params: `{task, model?, dry_run?, key?, confirm?, ...}` where `task` is

- `"rules"`: `data` (PDF, base64), optional `pages` (numbers). Without
  `pages`, only pages whose text holds rule words are sent; a page read by
  OCR is also sent as its picture.
- `"figure"`: `data`, `page`, `map_name`, `map_text` (the `.jev`). The page
  is sent as a picture.
- `"explain"`: `rules` (descriptions), `problems`, `code`. No PDF.

`dry_run` (default `true`) returns `{preview}`: `{model, system, parts:
[{type: "text", text} | {type: "image", bytes}], bytes, digest,
destination}`. Nothing is sent. To send, call again with `dry_run: false`,
`key`, and `confirm` set to the preview's `digest`; a different request
(or no digest) is refused with `-32602`. The reply is

```json
{"task": "rules", "model": "claude-opus-5-5", "digest": "…", "provenance": "llm",
 "rules": [Rule], "dropped": ["suggestion 2: pick_at needs a cell on the island"]}
```

with `goal` (a `MapGoal`, `source: "llm"`) and `notes` for `figure`, and
`explanation: {summary, steps}` for `explain`. Suggested rules always have
`confirmed: false`. The key is never echoed, even inside error messages.
With `JEROO_LLM_MOCK` set to a JSON file of answers keyed by task, no
network call is made (tests).

## Planned

`pdf.analyze`, `tiles.calibrate`,
`verify.run`, `job.cancel`, and the `progress`
notification, as specified in PLAN.md §6. Each gets a full JSON Schema here
when its milestone lands.

# UI commands (UI <-> Rust)

The UI calls these through `ui/src/lib/api.ts`. In the desktop app they are
Tauri commands; in a plain browser the dev server pipes the same JSON to
`jeroo api <cmd>`. Both run `jeroo_core::api`, so replies are identical.

| Command | Args | Reply |
|---|---|---|
| `parse_jsc` | `{source}` | `{ok, error: {span:{line,col}, message} \| null, native, methods:[{name,line,lines}], main_lines, comment_lines, odd_indent_lines, uses_while, uses_if}` |
| `parse_map` | `{map}` | `{ok, error, rows: [24 strings of . N W F]}` |
| `run_sim` | `{source, map}` | the `RunResult` JSON plus `trace_note`; a compile or map error is a rejected call (`"line N: message"`) |
| `core_info` | `{}` | `{version}` |

Project commands (`jeroo_io::api`; in the desktop app through one Tauri
command, `project_api {cmd, args}`). File bytes are base64.

| Command | Args | Reply |
|---|---|---|
| `import_files` | `{project?, files: [{name, data}]}` | `{project, notes: [string]}` |
| `verify_assignment` | `{assignment}` | `VerifyReport {assignment, ok, checks: [{id, status: pass\|warn\|fail\|skip, label, detail?}], line_counts}` |
| `plan_export` | `{project}` | `{ok, files: [{path, bytes, kind, rewritten}], reports: [VerifyReport], extras: [check]}` |
| `export_zip` | `{project, force?}` | `{plan, forced, zip: base64 \| null}`: `zip` is null when refused |
| `export_jsc` | `{assignment, force?}` | `{report, text: string \| null}` |
| `save_project` | `{project}` | `{data: base64}` (a `.jstudio` file) |
| `read_rules` | `{project}` | `{project, notes}`: reads rules from each PDF not read yet (also done by `import_files`) |
| `pdf_page` | `{assignment, page}` | `{page, pages, png, width, height, scale, lines: [{text, bbox}]}`: one page of the assignment's PDF as a PNG (110 dpi) and its text lines, boxes in image pixels; `scale` is pixels per PDF point (figure `bbox` values are points). Engine `pdf.page`. |
| `solve` | `{assignment}` | `Solved {solution: {best, closest, tried, notes}, code, report, verified, to_confirm, tier}` (below) |
| `read_figures` | `{assignment, images?}` | `{assignment, figures}`: reads the island pictures with the assignment's `examples` applied; `assignment` comes back with `figures` (no images) and `figures_from` updated. `import_files` reads pictures for each assignment whose PDF, maps or examples changed. |

Desktop only: `import_paths {project?, paths}` reads files and folders
(recursively, skipping hidden entries) and imports them; `write_file
{path, data}` writes a file the user chose in a save dialog.

### Export gate

`verify_assignment` fails (and export is refused) unless the code compiles,
the assignment has at least one valid map, the code finishes on every map
without crashing, erroring or hitting the step limit, and the Python
reference simulator returns exactly the same result on every map. Removing
comments or converting the layout is a warning (export does it).

Rules (M5): each rule that applies to the target credit tier (the
assignment's `target_tier`, default the highest tier listed; untiered rules
always apply) is a check `rule:<id>`. An unconfirmed rule fails ("Confirm
rule: ..."), so every rule read from a PDF must be confirmed, edited or
deleted before export. A confirmed rule passes or fails by the table above.
Rules above the target tier are `skip`. Pictures (M6) are a `pictures`
check that is `pass`, or `warn` when a cell is uncertain, the map match is
ambiguous or the tiles were read without a map; it never blocks export.
Goals (M7) are a `goal:<map>` check per map: `pass` when the final island
and Jeroos match the map's goal, `fail` with what differs ("no Jeroo ends
at (12, 11)", "flower left at (3, 4)", "facing NORTH instead of WEST"),
`warn` when only cells read with low confidence differ, or when a map has no
goal. With no goal at all there is one `goal` check, `skip`. Extra `.jsc` files
must compile. "Export anyway" writes the same files and returns
`forced: true`.

### Goals and `solve` (M7)

A `MapGoal` is what the lab asks for on one map, built from a start and an
end picture on the same page matched to the same map:

```json
{"map": "MazeFour.jev",
 "start": [{"row": 0, "col": 0, "dir": "EAST", "flowers": null}],
 "end": [{"row": 12, "col": 11, "dir": "WEST"}],
 "flowers": [[3, 4]], "nets": [[5, 5]],
 "ignore": [[12, 11]], "unsure": [], "source": "pictures", "confidence": 0.92}
```

`flowers` and `nets` are the cells that hold one at the end. `ignore` cells
are not compared (the ground under an ending Jeroo cannot be seen).
`unsure` cells were read below the confidence line; a difference there is a
warning, not a failure. Jeroos are compared as a set (any Jeroo may end on
any end pose); `dir: null` means any facing. `source: "user"` goals are kept
when the pictures are read again.

Each candidate's `eval` is `{goal_ok, tier, all_rules, problems, lines,
variants}`. `variants` is `[ok, of]`: how many changed maps (the same map
with a random half of the flowers the goal picks, same goal) it also meets
the goal on, or null when the goal gives no such maps (a maze route).
Candidates are ranked by goal, every rule, credit tier, variants, then
fewest lines.

`solve` plans a program from the goals and the rules (every rule is planned
for as if confirmed) with `jeroo-plan`, then runs the best one through
`verify_assignment`, so both simulators check it. `code` is the exported
text, or null when nothing met the goal; `closest` is then the nearest try
and its problems. `verified` means the gate passed apart from rules still to
confirm (`to_confirm`). When the plan reaches a lower credit tier than the
target, `tier` is that tier, the report is checked at it, and a note says
which rule stood in the way.

`run_sim` sends at most 200,000 trace steps. Past that, `line` events are
dropped first, then the trace is cut; `trace_note` says which, and the final
island and Jeroos stay exact.

### Model assist (M10)

| Command | Args | Reply |
|---|---|---|
| `assist_status` | none | `{enabled, model, has_key, store, store_error}` |
| `assist_settings` | `{enabled?, model?}` | status |
| `assist_set_key` | `{key}` | status (the key is never returned) |
| `assist_clear_key` | none | status |
| `assist_preview` | `{assignment, ask}` | the engine's preview (works while off; no key needed) |
| `assist_run` | `{assignment, ask, digest}` | `Suggestions` (refused while off, without a key, or for a changed request) |
| `assist_accept` | `{assignment, suggestions, rules: [id], goal: bool}` | `{assignment}` |

`ask` is `{task: "rules" | "figure" | "explain", page?, map?, problems?, code?}`.
`Suggestions` is `{task, model, provenance: "llm", rules, known, goal,
explanation, dropped, notes}`; `known` lists suggested rules the assignment
already has. Accepting adds the picked rules unconfirmed and, when `goal`
is true, puts the suggested goal in place with `source: "user"`. Settings
live in `settings.json` in the app's config folder (`%APPDATA%\JerooStudio`,
`~/Library/Application Support/JerooStudio`, `~/.config/jeroo-studio`, or
`JEROO_CONFIG_DIR`); the key is in the OS credential store under service
"Jeroo Studio", never in that file.
