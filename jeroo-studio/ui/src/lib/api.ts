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
  swap_hint?: SwapHint;
};

export type SwapHint = { message: string; fixed: string; changes: [number, string, string][] };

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

// ---------------------------------------------------------------------------
// Projects (jeroo_io::api). Bytes travel as base64.

export type Stamp = { year: number; month: number; day: number; hour: number; minute: number; second: number };
export type FileEntry = { name: string; data: string; modified?: Stamp | null };
export type Rule = {
  id: string;
  kind: string;
  value: unknown;
  tier: number | null;
  source_text: string;
  page: number | null;
  confidence: number;
  confirmed: boolean;
  /** "llm" for a model suggestion (optional assist); absent otherwise. */
  provenance?: string;
};
export type Assignment = {
  name: string;
  pdf: FileEntry | null;
  maps: FileEntry[];
  code: FileEntry | null;
  rules?: Rule[];
  target_tier?: number | null;
  rules_from?: string | null;
  rules_note?: string | null;
  figures?: Figure[];
  examples?: Example[];
  figures_from?: string | null;
  figures_note?: string | null;
  goals?: MapGoal[];
  /** Set when it came from a teacher's assignment file (M15). */
  classroom?: ClassInfo | null;
};
/** A classroom assignment: who it is from, when it is due. */
export type ClassInfo = {
  id: string;
  title: string;
  teacher: string;
  due?: string | null;
  notes: string;
  published: string;
  submitted?: string | null;
  /** The teacher's own copy (this project published it). */
  mine?: boolean;
};
/** What the lab asks for on one map (M7). Cells are [row, col]. */
export type MapGoal = {
  map: string;
  start: { row: number; col: number; dir: Dir; flowers?: number | null }[];
  end: { row: number; col: number; dir?: Dir | null }[];
  flowers: [number, number][];
  nets: [number, number][];
  ignore: [number, number][];
  unsure: [number, number][];
  source: string;
  confidence: number;
};
export type PlanEval = {
  goal_ok: boolean;
  tier: number | null;
  all_rules: boolean;
  problems: string[];
  lines: number;
  /** Changed maps (flowers moved) it also meets the goal on: [ok, of]. */
  variants: [number, number] | null;
};
export type PlanCandidate = { code: string; how: string; eval: PlanEval };
/** Reply of `solve`: the planned program and the export gate's report on it. */
export type Solved = {
  solution: { best: PlanCandidate | null; closest: PlanCandidate | null; tried: number; notes: string[] };
  code: string | null;
  report: VerifyReport | null;
  verified: boolean;
  to_confirm: number;
  tier: number | null;
};
/** An island picture read from the lab PDF (M6). */
export type Figure = {
  page: number;
  index: number;
  role: "start" | "end" | "unknown";
  caption: string;
  map: string | null;
  rows: string[];
  jeroos: { row: number; col: number; dir: Dir; confidence: number }[];
  confidence: number[][];
  uncertain: [number, number][];
  calibrated: boolean;
  /** Map cell (r, c) is picture cell (r + dr, c + dc). */
  align: { dr: number; dc: number; score: number; margin: number; ambiguous: boolean };
  /** Grid in image pixels. */
  lattice: { pitch: number; ox: number; oy: number; cols: number; rows: number; confidence: number };
  bbox: number[];
  /** base64 PNG; sent to the UI, never stored. */
  image?: string;
};
export type PicClass = "clear" | "net" | "water" | "flower" | "jeroo_N" | "jeroo_E" | "jeroo_S" | "jeroo_W";
/** A taught cell, in picture-grid coordinates. */
export type Example = { page: number; index: number; r: number; c: number; cls: PicClass };
export type Project = { format: string; version: number; assignments: Assignment[]; extras: FileEntry[] };
export type InFile = { name: string; data: string };
export type Imported = { project: Project; notes: string[] };

export type CheckStatus = "pass" | "warn" | "fail" | "skip";
export type Check = { id: string; status: CheckStatus; label: string; detail?: string };
export type VerifyReport = { assignment: string; ok: boolean; checks: Check[]; line_counts: Record<string, number> };
export type ExportFile = { path: string; bytes: number; kind: "pdf" | "map" | "code" | "extra"; rewritten: boolean };
export type ExportPlan = { ok: boolean; files: ExportFile[]; reports: VerifyReport[]; extras: Check[] };

async function projectCall<T>(cmd: string, args: Record<string, unknown>): Promise<T> {
  if (inDesktopShell()) return invoke<T>("project_api", { cmd, args });
  return call<T>(cmd, args);
}

export const importFiles = (project: Project | null, files: InFile[]) => projectCall<Imported>("import_files", { project, files });
export const verifyAssignment = (assignment: Assignment) => projectCall<VerifyReport>("verify_assignment", { assignment });
export const planExport = (project: Project) => projectCall<ExportPlan>("plan_export", { project });
export const exportZip = (project: Project, force: boolean) =>
  projectCall<{ plan: ExportPlan; forced: boolean; zip: string | null }>("export_zip", { project, force });
export const exportJsc = (assignment: Assignment, force: boolean) =>
  projectCall<{ report: VerifyReport; text: string | null }>("export_jsc", { assignment, force });
export const readFigures = (assignment: Assignment, images = true) =>
  projectCall<{ assignment: Assignment; figures: Figure[] }>("read_figures", { assignment, images });
export const readRules = (project: Project) => projectCall<{ project: Project; notes: string[] }>("read_rules", { project });
/** One PDF page as a PNG with its text lines (boxes in image pixels). */
export type PdfPage = { page: number; pages: number; png: string; width: number; height: number; scale: number; lines: { text: string; bbox: [number, number, number, number] }[] };
export const pdfPage = (assignment: Assignment, page: number) => projectCall<PdfPage>("pdf_page", { assignment, page });
export const solveAssignment = (assignment: Assignment) => projectCall<Solved>("solve", { assignment });
// Optional model assist (M10). The key never comes back from these calls.
export type AssistStatus = { enabled: boolean; model: string; has_key: boolean; store: "os" | "test"; store_error: string | null };
export type AssistTask = "rules" | "figure" | "explain";
export type AssistAsk = { task: AssistTask; page?: number; map?: string; problems?: string[]; code?: string };
export type AssistPreview = {
  model: string;
  system: string;
  parts: ({ type: "text"; text: string } | { type: "image"; bytes: number })[];
  bytes: number;
  digest: string;
  destination: string;
};
export type Suggestions = {
  task: AssistTask;
  model: string;
  provenance: "llm";
  rules: Rule[];
  known: string[];
  goal: MapGoal | null;
  explanation: { summary: string; steps: string[] } | null;
  dropped: string[];
  notes: string;
};
export const assistStatus = () => projectCall<AssistStatus>("assist_status", {});
export const assistSettings = (s: { enabled?: boolean; model?: string }) => projectCall<AssistStatus>("assist_settings", s);
export const assistSetKey = (key: string) => projectCall<AssistStatus>("assist_set_key", { key });
export const assistClearKey = () => projectCall<AssistStatus>("assist_clear_key", {});
export const assistPreview = (assignment: Assignment, ask: AssistAsk) => projectCall<AssistPreview>("assist_preview", { assignment, ask });
export const assistRun = (assignment: Assignment, ask: AssistAsk, digest: string) =>
  projectCall<Suggestions>("assist_run", { assignment, ask, digest });
export const assistAccept = (assignment: Assignment, suggestions: Suggestions, rules: string[], goal: boolean) =>
  projectCall<{ assignment: Assignment }>("assist_accept", { assignment, suggestions, rules, goal });
export const saveProjectFile = (project: Project) => projectCall<{ data: string }>("save_project", { project });
/** Desktop only: read dropped or picked paths (files and folders). */
export const importPaths = (project: Project | null, paths: string[]) => invoke<Imported>("import_paths", { project, paths });

// Classroom (M15): assignment files out, submissions in, checked here.
export type PublishMeta = { title: string; teacher: string; due?: string | null; notes: string; starter_code: boolean };
export type OutFile = { name: string; data: string };
export type GradeRow = {
  file: string;
  student: string;
  title: string;
  submitted: string;
  status: "pass" | "fail" | "no_assignment" | "unreadable";
  problems: string[];
  checks_passed: number;
  checks_total: number;
  main_lines: number | null;
  code: string;
};
export const classroomPublish = (assignment: Assignment, meta: PublishMeta) =>
  projectCall<{ file: OutFile; assignment: Assignment }>("classroom_publish", { assignment, meta });
export const classroomSubmit = (assignment: Assignment, student: string) =>
  projectCall<{ file: OutFile; assignment: Assignment }>("classroom_submit", { assignment, student });
export const classroomGrade = (project: Project, files: InFile[]) => projectCall<{ rows: GradeRow[] }>("classroom_grade", { project, files });
export const classroomCsv = (rows: GradeRow[]) => projectCall<{ csv: string }>("classroom_csv", { rows });
