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

`run_sim` sends at most 200,000 trace steps. Past that, `line` events are
dropped first, then the trace is cut; `trace_note` says which, and the final
island and Jeroos stay exact.
