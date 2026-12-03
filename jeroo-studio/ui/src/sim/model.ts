// Playback model: turns a run's trace into a timeline of action events and
// can rebuild the world at any point. Every SNAP_EVERY events a snapshot is
// kept, so scrubbing anywhere costs at most SNAP_EVERY event applications.
import type { CellKind, Dir, Event, JerooState, Outcome, SimReply, TraceStep } from "../lib/api";

export const SIZE = 24;
const SNAP_EVERY = 256;

export const CELL = { clear: 0, net: 1, water: 2, flower: 3 } as const;
export type CellCode = (typeof CELL)[keyof typeof CELL];
const CODE: Record<CellKind, CellCode> = CELL;

export type World = { cells: Uint8Array; jeroos: JerooState[] };
export type ActionStep = Exclude<TraceStep, { type: "line" }>;

export const LEFT: Record<Dir, Dir> = { NORTH: "WEST", WEST: "SOUTH", SOUTH: "EAST", EAST: "NORTH" };
export const DIR_ANGLE: Record<Dir, number> = { NORTH: 0, EAST: 90, SOUTH: 180, WEST: 270 };
export const DELTA: Record<Dir, [number, number]> = { NORTH: [-1, 0], EAST: [0, 1], SOUTH: [1, 0], WEST: [0, -1] };

export function islandFromRows(rows: string[]): Uint8Array {
  const cells = new Uint8Array(SIZE * SIZE);
  const map: Record<string, CellCode> = { ".": 0, N: 1, W: 2, F: 3 };
  rows.forEach((row, r) => [...row].forEach((ch, c) => (cells[r * SIZE + c] = map[ch] ?? 0)));
  return cells;
}

export const cloneWorld = (w: World): World => ({
  cells: w.cells.slice(),
  jeroos: w.jeroos.map((j) => ({ ...j })),
});

export function apply(w: World, e: Event): void {
  const at = (p: [number, number]) => p[0] * SIZE + p[1];
  switch (e.type) {
    case "spawn":
      w.jeroos[e.jeroo] = { name: e.name, row: e.at[0], col: e.at[1], dir: e.dir, flowers: e.flowers };
      break;
    case "hop":
      w.jeroos[e.jeroo].row = e.to[0];
      w.jeroos[e.jeroo].col = e.to[1];
      break;
    case "turn":
      w.jeroos[e.jeroo].dir = e.to;
      break;
    case "pick":
      w.cells[at(e.at)] = CELL.clear;
      w.jeroos[e.jeroo].flowers += 1;
      break;
    case "plant":
      w.cells[at(e.at)] = CELL.flower;
      w.jeroos[e.jeroo].flowers -= 1;
      break;
    case "toss":
      w.jeroos[e.jeroo].flowers -= 1;
      if (e.net_removed) w.cells[at(e.target)] = CELL.clear;
      break;
    case "give":
      w.jeroos[e.from].flowers -= 1;
      w.jeroos[e.to].flowers += 1;
      break;
    default:
      break; // warn, crash, line: no change to the world
  }
}

export type Mark = { index: number; kind: "crash" | "warn" | "flower" | "net" };

export class Timeline {
  readonly steps: ActionStep[];
  readonly marks: Mark[];
  readonly outcome: Outcome;
  readonly note: string | null;
  private readonly snaps: World[] = [];
  private readonly final: World;
  private readonly truncated: boolean;

  constructor(rows: string[], run: SimReply) {
    this.steps = run.trace.filter((s): s is ActionStep => s.type !== "line");
    this.outcome = run.outcome;
    this.note = run.trace_note;
    this.truncated = !!run.trace_note && run.trace_note.includes("first");
    const w: World = { cells: islandFromRows(rows), jeroos: [] };
    this.marks = [];
    this.steps.forEach((s, i) => {
      if (i % SNAP_EVERY === 0) this.snaps.push(cloneWorld(w));
      apply(w, s);
      if (s.type === "crash") this.marks.push({ index: i, kind: "crash" });
      else if (s.type === "warn") this.marks.push({ index: i, kind: "warn" });
      else if (s.type === "pick" || s.type === "plant") this.marks.push({ index: i, kind: "flower" });
      else if (s.type === "toss" && s.net_removed) this.marks.push({ index: i, kind: "net" });
    });
    this.final = this.truncated
      ? { cells: Uint8Array.from(run.island.cells.map((c) => CODE[c])), jeroos: run.jeroos.map((j) => ({ ...j })) }
      : w;
  }

  get length(): number {
    return this.steps.length;
  }

  /** The world after the first `pos` steps (0 = before any step). */
  worldAt(pos: number): World {
    pos = Math.max(0, Math.min(this.length, pos));
    if (pos === this.length) return cloneWorld(this.final);
    const k = Math.floor(pos / SNAP_EVERY);
    const w = cloneWorld(this.snaps[k]);
    for (let i = k * SNAP_EVERY; i < pos; i++) apply(w, this.steps[i]);
    return w;
  }

  crashIndex(): number | null {
    const m = this.marks.find((x) => x.kind === "crash");
    return m ? m.index : null;
  }
}

export function describe(s: ActionStep, names: string[]): string {
  const n = (id: number) => names[id] ?? `Jeroo ${id + 1}`;
  const where = (p: [number, number]) => `row ${p[0]}, column ${p[1]}`;
  switch (s.type) {
    case "spawn":
      return `${s.name} appears at ${where(s.at)} facing ${s.dir} with ${s.flowers} flower${s.flowers === 1 ? "" : "s"}`;
    case "hop":
      return `${n(s.jeroo)} hops to ${where(s.to)}`;
    case "turn":
      return `${n(s.jeroo)} turns to face ${s.to}`;
    case "pick":
      return `${n(s.jeroo)} picks a flower at ${where(s.at)}`;
    case "plant":
      return `${n(s.jeroo)} plants a flower at ${where(s.at)}`;
    case "toss":
      return s.net_removed ? `${n(s.jeroo)} tosses a flower and disables a net at ${where(s.target)}` : `${n(s.jeroo)} tosses a flower`;
    case "give":
      return `${n(s.from)} gives a flower to ${n(s.to)}`;
    case "warn":
      return `Warning: ${n(s.jeroo)} at ${where(s.at)}`;
    case "crash":
      return `${n(s.jeroo)} crashed at ${where(s.at)}`;
  }
}
