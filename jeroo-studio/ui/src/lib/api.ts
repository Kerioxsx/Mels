// The UI's single door to the simulator. Inside the desktop app this calls
// the Tauri commands; in a plain browser (dev server, UI tests) it posts to
// the dev-server bridge in vite.config.ts, which runs `jeroo api <cmd>`.
// Both paths run the same Rust code (jeroo_core::api).
import { invoke } from "@tauri-apps/api/core";
import { inDesktopShell } from "./tauri";

export type Dir = "NORTH" | "EAST" | "SOUTH" | "WEST";
export type CellKind = "clear" | "net" | "water" | "flower";
export type Pos = [number, number];

export type CompileError = { span: { line: number; col: number }; message: string };

export type ParseReply = {
  ok: boolean;
  error: CompileError | null;
  native: string | null;
  methods: { name: string; line: number; lines: number }[];
  main_lines: number;
  comment_lines: number[];
  odd_indent_lines: number[];
  uses_while: boolean;
  uses_if: boolean;
};

export type MapReply = { ok: boolean; error: string | null; rows: string[] };

export type CrashCause = "net" | "water" | "jeroo" | "off_island";
export type WarnKind =
  | "plant_no_flower"
  | "plant_on_flower"
  | "pick_no_flower"
  | "toss_no_flower"
  | "give_no_flower"
  | "give_no_jeroo";

export type Event =
  | { type: "spawn"; jeroo: number; name: string; at: Pos; dir: Dir; flowers: number }
  | { type: "hop"; jeroo: number; from: Pos; to: Pos }
  | { type: "turn"; jeroo: number; from: Dir; to: Dir }
  | { type: "pick"; jeroo: number; at: Pos }
  | { type: "plant"; jeroo: number; at: Pos }
  | { type: "toss"; jeroo: number; target: Pos; net_removed: boolean }
  | { type: "give"; from: number; to: number }
  | { type: "warn"; jeroo: number; kind: WarnKind; at: Pos }
  | { type: "crash"; jeroo: number; cause: CrashCause; at: Pos }
  | { type: "line"; method: string };

export type TraceStep = Event & { line: number };

export type JerooState = { name: string; row: number; col: number; dir: Dir; flowers: number };

export type Outcome =
  | { kind: "finished" }
  | { kind: "crashed"; jeroo: number; cause: CrashCause; line: number; at: Pos }
  | { kind: "step_limit"; limit: number }
  | { kind: "error"; line: number; message: string };

export type SimReply = {
  outcome: Outcome;
  island: { cells: CellKind[] };
  jeroos: JerooState[];
  warnings: { jeroo: number; kind: WarnKind; line: number; at: Pos }[];
  lines_executed: number;
  trace: TraceStep[];
  trace_note: string | null;
};

async function call<T>(cmd: string, args: Record<string, unknown>): Promise<T> {
  if (inDesktopShell()) return invoke<T>(cmd, args);
  const res = await fetch(`/__jeroo/api/${cmd}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(args),
  });
  const body = await res.json();
  if (!res.ok || (body && typeof body === "object" && "api_error" in body)) {
    throw new Error(body?.api_error ?? `simulator bridge failed (${res.status})`);
  }
  return body as T;
}

export const parseJsc = (source: string) => call<ParseReply>("parse_jsc", { source });
export const parseMap = (map: string) => call<MapReply>("parse_map", { map });
export const runSim = (source: string, map: string) => call<SimReply>("run_sim", { source, map });

export const CRASH_TEXT: Record<CrashCause, string> = {
  net: "hopped into a net",
  water: "hopped into the water",
  jeroo: "hopped onto another Jeroo",
  off_island: "hopped off the island into the sea",
};

export const WARN_TEXT: Record<WarnKind, string> = {
  plant_no_flower: "plant() with no flowers in the pouch",
  plant_on_flower: "plant() on a cell that already has a flower",
  pick_no_flower: "pick() where there is no flower",
  toss_no_flower: "toss() with no flowers in the pouch",
  give_no_flower: "give() with no flowers in the pouch",
  give_no_jeroo: "give() with no Jeroo in that direction",
};
