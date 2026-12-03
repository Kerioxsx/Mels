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

## Planned

`pdf.analyze`, `rules.extract`, `figures.read`, `tiles.calibrate`,
`plan.solve`, `verify.run`, `llm.assist`, `job.cancel`, and the `progress`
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

Desktop only: `import_paths {project?, paths}` reads files and folders
(recursively, skipping hidden entries) and imports them; `write_file
{path, data}` writes a file the user chose in a save dialog.

### Export gate

`verify_assignment` fails (and export is refused) unless the code compiles,
the assignment has at least one valid map, the code finishes on every map
without crashing, erroring or hitting the step limit, and the Python
reference simulator returns exactly the same result on every map. Removing
comments or converting the layout is a warning (export does it). The goal
check is skipped until PDF analysis exists (M5 to M7). Extra `.jsc` files
must compile. "Export anyway" writes the same files and returns
`forced: true`.

`run_sim` sends at most 200,000 trace steps. Past that, `line` events are
dropped first, then the trace is cut; `trace_note` says which, and the final
island and Jeroos stay exact.
