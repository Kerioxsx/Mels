// App state. Playback position lives here; the canvas renderer subscribes
// outside React so animation frames never re-render components.
import { create } from "zustand";
import {
  importFiles, importPaths, parseJsc, readFigures, runSim, saveProjectFile, solveAssignment, verifyAssignment,
  type Assignment, type Example, type Figure, type Imported, type InFile, type ParseReply, type Project, type Rule, type Solved, type VerifyReport,
} from "../lib/api";
import { b64ToText, saveBytes, textToB64 } from "../lib/files";
import { Timeline, describe } from "../sim/model";
import { stepDuration, type Anim } from "../sim/render";
import { systemPrefersReduced, type MotionLevel } from "../motion/tokens";
import demoJsc from "../demo/demo.jsc?raw";
import demoJev from "../demo/demo.jev?raw";

export const SPEEDS = [0.25, 0.5, 1, 2, 4, 8, 16] as const;
/** Actions per second at 1x. */
export const BASE_RATE = 4;

type State = {
  source: string;
  sourceName: string;
  mapText: string;
  mapName: string;
  mapRows: string[];
  mapError: string | null;
  parse: ParseReply | null;
  timeline: Timeline | null;
  ranSource: string | null;
  runError: { line: number | null; message: string } | null;
  running: boolean;
  pos: number;
  anim: Anim | null;
  playing: boolean;
  speedIdx: number;
  loop: boolean;
  ghosts: boolean;
  motion: MotionLevel;
  motionFromSystem: boolean;
  announce: string;

  // project
  project: Project | null;
  active: string | null;
  activeMap: string | null;
  reports: Record<string, VerifyReport | "checking" | undefined>;
  toasts: Toast[];
  exportOpen: boolean;
  importing: boolean;
  picturesOpen: boolean;
  /** Pictures of the active assignment with images, as last read. */
  pictures: Figure[] | null;
  picturesBusy: boolean;
  picturesError: string | null;
  /** Last planner result, for the assignment it was made for. */
  solved: { assignment: string; result: Solved } | null;
  solving: boolean;
  /** Editor text before "Use this code", for Undo. */
  beforeSolve: { assignment: string; source: string } | null;

  importInFiles: (files: InFile[]) => Promise<void>;
  importDesktopPaths: (paths: string[]) => Promise<void>;
  select: (name: string) => void;
  selectMap: (name: string) => void;
  verifyActive: () => Promise<void>;
  /** Change the active assignment's rules or target tier, then re-verify. */
  editRules: (fn: (rules: Rule[]) => Rule[], targetTier?: number | null) => void;
  saveProject: () => Promise<void>;
  setExportOpen: (v: boolean) => void;
  setPicturesOpen: (v: boolean) => void;
  /** Read the active assignment's pictures again (with images). */
  loadPictures: () => Promise<void>;
  /** Add or replace a taught cell, then read the pictures again. */
  teachPicture: (ex: Example) => Promise<void>;
  /** Remove every taught cell of the active assignment. */
  forgetTeaching: () => Promise<void>;
  /** Plan code for the active assignment from its goals and rules. */
  solveActive: () => Promise<void>;
  /** Put the planned code in the editor (Undo restores the old text). */
  useSolved: () => void;
  undoSolved: () => void;
  dismissSolved: () => void;
  toast: (text: string, tone?: Toast["tone"], detail?: string[]) => void;
  dismissToast: (id: number) => void;

  setSource: (s: string) => void;
  lint: () => Promise<void>;
  run: () => Promise<void>;
  play: () => void;
  pause: () => void;
  toggle: () => void;
  stepBy: (d: number) => void;
  seek: (pos: number) => void;
  jumpToCrash: () => void;
  setSpeed: (i: number) => void;
  setLoop: (v: boolean) => void;
  setGhosts: (v: boolean) => void;
  setMotion: (m: MotionLevel | "system") => void;
};

export type Toast = { id: number; text: string; tone: "info" | "ok" | "bad"; detail?: string[] };
let toastId = 0;
let verifyTimer = 0;

export const activeAssignment = (s: { project: Project | null; active: string | null }): Assignment | null =>
  s.project?.assignments.find((a) => a.name === s.active) ?? null;

export const sortedAssignments = (p: Project | null): Assignment[] =>
  p ? [...p.assignments].sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()) || (a.name < b.name ? -1 : 1)) : [];

const sortedMaps = (a: Assignment) => [...a.maps].sort((x, y) => (x.name < y.name ? -1 : 1));
const rowsOf = (text: string) => text.replace(/\r\n/g, "\n").trim().split("\n");

const names = (t: Timeline | null, pos: number) => (t ? t.worldAt(pos).jeroos.map((j) => j?.name) : []);

export const useStore = create<State>((set, get) => ({
  source: demoJsc,
  sourceName: "demo.jsc",
  mapText: demoJev,
  mapName: "demo.jev",
  mapRows: demoJev.trim().split(/\r?\n/),
  mapError: null,
  parse: null,
  timeline: null,
  ranSource: null,
  runError: null,
  running: false,
  pos: 0,
  anim: null,
  playing: false,
  speedIdx: 2,
  loop: false,
  ghosts: true,
  motion: systemPrefersReduced() ? "reduced" : "full",
  motionFromSystem: true,
  announce: "",

  project: null,
  active: null,
  activeMap: null,
  reports: {},
  toasts: [],
  exportOpen: false,
  importing: false,
  picturesOpen: false,
  pictures: null,
  picturesBusy: false,
  picturesError: null,
  solved: null,
  solving: false,
  beforeSolve: null,

  setSource: (source) => {
    const { project, active } = get();
    const a = activeAssignment(get());
    if (!project || !a) return set({ source });
    const code = { name: a.code?.name ?? `${a.name}.jsc`, data: textToB64(source), modified: null };
    const assignments = project.assignments.map((x) => (x.name === active ? { ...x, code } : x));
    set({ source, project: { ...project, assignments }, reports: { ...get().reports, [a.name]: undefined } });
    window.clearTimeout(verifyTimer);
    verifyTimer = window.setTimeout(() => void get().verifyActive(), 900);
  },

  importInFiles: async (files) => {
    if (!files.length) return;
    set({ importing: true });
    try {
      applyImported(await importFiles(get().project, files));
    } catch (e) {
      get().toast(`Import failed: ${e instanceof Error ? e.message : e}`, "bad");
    } finally {
      set({ importing: false });
    }
  },

  importDesktopPaths: async (paths) => {
    if (!paths.length) return;
    set({ importing: true });
    try {
      applyImported(await importPaths(get().project, paths));
    } catch (e) {
      get().toast(`Import failed: ${e instanceof Error ? e.message : e}`, "bad");
    } finally {
      set({ importing: false });
    }
  },

  select: (name) => {
    const a = get().project?.assignments.find((x) => x.name === name);
    if (!a) return;
    const map = sortedMaps(a)[0] ?? null;
    const source = a.code ? b64ToText(a.code.data) : "@PYTHON\n@@\n";
    set({
      active: name,
      activeMap: map?.name ?? null,
      source,
      sourceName: `${a.name}.jsc`,
      ...(map ? { mapText: b64ToText(map.data), mapName: map.name, mapRows: rowsOf(b64ToText(map.data)), mapError: null } : {}),
      timeline: null,
      ranSource: null,
      runError: null,
      pos: 0,
      playing: false,
      anim: null,
      parse: null,
      pictures: null,
      solved: get().solved?.assignment === name ? get().solved : null,
      announce: `Opened ${name}.`,
    });
    void get().lint();
    if (!get().reports[name]) void get().verifyActive();
  },

  selectMap: (name) => {
    const a = activeAssignment(get());
    const m = a?.maps.find((x) => x.name === name);
    if (!m) return;
    const text = b64ToText(m.data);
    set({ activeMap: name, mapText: text, mapName: name, mapRows: rowsOf(text), timeline: null, pos: 0, playing: false, anim: null });
  },

  editRules: (fn, targetTier) => {
    const { project, active } = get();
    const a = activeAssignment(get());
    if (!project || !a) return;
    const next: Assignment = { ...a, rules: fn(a.rules ?? []) };
    if (targetTier !== undefined) next.target_tier = targetTier;
    const assignments = project.assignments.map((x) => (x.name === active ? next : x));
    set({ project: { ...project, assignments } });
    window.clearTimeout(verifyTimer);
    verifyTimer = window.setTimeout(() => void get().verifyActive(), 250);
  },

  verifyActive: async () => {
    const a = activeAssignment(get());
    if (!a) return;
    set({ reports: { ...get().reports, [a.name]: "checking" } });
    try {
      const r = await verifyAssignment(a);
      // Ignore results for code that changed meanwhile.
      const now = activeAssignment(get());
      if (now?.code?.data === a.code?.data && now?.rules === a.rules && now?.target_tier === a.target_tier) set({ reports: { ...get().reports, [a.name]: r } });
    } catch (e) {
      set({ reports: { ...get().reports, [a.name]: undefined } });
      get().toast(`Could not verify ${a.name}: ${e instanceof Error ? e.message : e}`, "bad");
    }
  },

  saveProject: async () => {
    const p = get().project;
    if (!p) return get().toast("Nothing to save yet: open some assignments first.", "info");
    try {
      const { data } = await saveProjectFile(p);
      const where = await saveBytes("Jeroo Studio project.jstudio", data, "jstudio");
      if (where) get().toast(`Saved project to ${where}`, "ok");
    } catch (e) {
      get().toast(`Save failed: ${e instanceof Error ? e.message : e}`, "bad");
    }
  },

  setExportOpen: (exportOpen) => set({ exportOpen }),

  setPicturesOpen: (picturesOpen) => {
    set({ picturesOpen });
    if (picturesOpen) void get().loadPictures();
  },

  loadPictures: async () => {
    const a = activeAssignment(get());
    if (!a?.pdf) return set({ pictures: [], picturesError: null });
    await readPictures(a);
  },

  teachPicture: async (ex) => {
    const a = activeAssignment(get());
    if (!a) return;
    const same = (e: Example) => e.page === ex.page && e.index === ex.index && e.r === ex.r && e.c === ex.c;
    await readPictures({ ...a, examples: [...(a.examples ?? []).filter((e) => !same(e)), ex] });
  },

  forgetTeaching: async () => {
    const a = activeAssignment(get());
    if (a) await readPictures({ ...a, examples: [] });
  },

  solveActive: async () => {
    const a = activeAssignment(get());
    if (!a || get().solving) return;
    set({ solving: true, announce: `Planning code for ${a.name}…` });
    try {
      const result = await solveAssignment(a);
      if (get().active !== a.name) return set({ solving: false });
      const best = result.solution.best;
      const msg = best && result.verified ? `Found code for ${a.name}${result.tier ? ` (${result.tier}% credit)` : ""}.` : `No code found for ${a.name} that meets the goal.`;
      set({ solved: { assignment: a.name, result }, solving: false, announce: msg });
    } catch (e) {
      set({ solving: false });
      get().toast(`Could not plan ${a.name}: ${e instanceof Error ? e.message : e}`, "bad");
    }
  },

  useSolved: () => {
    const { solved, active, source } = get();
    const code = solved?.result.code;
    if (!solved || !code || solved.assignment !== active) return;
    set({ beforeSolve: { assignment: solved.assignment, source } });
    get().setSource(code);
    void get().lint();
    get().toast("Planned code is in the editor.", "ok");
  },

  undoSolved: () => {
    const b = get().beforeSolve;
    if (!b || b.assignment !== get().active) return;
    get().setSource(b.source);
    set({ beforeSolve: null });
    void get().lint();
    get().toast("Your code is back.", "info");
  },

  dismissSolved: () => set({ solved: null }),

  toast: (text, tone = "info", detail) => {
    const id = ++toastId;
    set({ toasts: [...get().toasts, { id, text, tone, detail }].slice(-4), announce: text });
    window.setTimeout(() => get().dismissToast(id), tone === "bad" ? 9000 : 6000);
  },
  dismissToast: (id) => set({ toasts: get().toasts.filter((t) => t.id !== id) }),

  lint: async () => {
    const src = get().source;
    try {
      const parse = await parseJsc(src);
      if (get().source === src) set({ parse });
    } catch {
      /* bridge unavailable: lint stays quiet, Run reports the problem */
    }
  },

  run: async () => {
    const { source, mapText } = get();
    set({ running: true, playing: false, anim: null });
    void get().lint();
    try {
      const reply = await runSim(source, mapText);
      const timeline = new Timeline(get().mapRows, reply);
      const o = reply.outcome;
      const runError = o.kind === "error" ? { line: o.line, message: o.message } : null;
      set({ timeline, ranSource: source, runError, pos: 0, running: false, announce: "Run ready, playing." });
      if (timeline.length) get().play();
    } catch (e) {
      const msg = String(e instanceof Error ? e.message : e);
      const m = /^line (\d+): (.*)$/s.exec(msg);
      set({
        running: false,
        timeline: null,
        runError: m ? { line: Number(m[1]), message: m[2] } : { line: null, message: msg },
        announce: `Cannot run: ${msg}`,
      });
    }
  },

  play: () => {
    const { timeline, pos } = get();
    if (!timeline || !timeline.length) return;
    if (pos >= timeline.length) set({ pos: 0, anim: null });
    set({ playing: true });
    startPlayer();
  },
  pause: () => {
    const t = get().timeline;
    set({ playing: false, announce: t ? `Paused at step ${get().pos} of ${t.length}.` : "" });
  },
  toggle: () => (get().playing ? get().pause() : get().play()),

  stepBy: (d) => {
    const { timeline, pos, motion, speedIdx } = get();
    if (!timeline) return;
    const next = Math.max(0, Math.min(timeline.length, pos + d));
    if (next === pos) return;
    const rate = BASE_RATE * SPEEDS[speedIdx];
    const anim = d === 1 ? { index: pos, start: performance.now(), dur: stepDuration(Math.min(rate, BASE_RATE), motion) } : null;
    const s = timeline.steps[d === 1 ? pos : next];
    set({ playing: false, pos: next, anim, announce: s ? `Step ${next}: ${describe(s, names(timeline, next) as string[])}` : "" });
  },

  seek: (p) => {
    const t = get().timeline;
    if (!t) return;
    set({ pos: Math.max(0, Math.min(t.length, Math.round(p))), anim: null });
  },

  jumpToCrash: () => {
    const t = get().timeline;
    const i = t?.crashIndex();
    if (t && i != null) set({ playing: false, pos: i + 1, anim: null, announce: describe(t.steps[i], names(t, i + 1) as string[]) });
  },

  setSpeed: (i) => set({ speedIdx: Math.max(0, Math.min(SPEEDS.length - 1, i)) }),
  setLoop: (loop) => set({ loop }),
  setGhosts: (ghosts) => set({ ghosts }),
  setMotion: (m) =>
    m === "system"
      ? set({ motion: systemPrefersReduced() ? "reduced" : "full", motionFromSystem: true })
      : set({ motion: m, motionFromSystem: false }),
}));

// --- player loop -----------------------------------------------------------
let rafId = 0;
let last = 0;
let carry = 0;

function startPlayer() {
  if (rafId) return;
  last = performance.now();
  carry = 0;
  rafId = requestAnimationFrame(tick);
}

function tick(now: number) {
  rafId = 0;
  const st = useStore.getState();
  const t = st.timeline;
  if (!st.playing || !t) return;
  const rate = BASE_RATE * SPEEDS[st.speedIdx];
  const dur = stepDuration(rate, st.motion);
  // Let the current animation finish before the next step starts.
  const busy = st.anim && now - st.anim.start < st.anim.dur;
  carry += ((now - last) / 1000) * rate;
  last = now;
  if (!busy && carry >= 1) {
    const n = Math.min(Math.floor(carry), t.length - st.pos);
    carry -= Math.floor(carry);
    const pos = st.pos + n;
    // One step per frame animates; several per frame jump.
    const anim = n === 1 && dur > 0 ? { index: st.pos, start: now, dur } : null;
    useStore.setState({ pos, anim });
    if (pos >= t.length) {
      if (st.loop) useStore.setState({ pos: 0, anim: null });
      else {
        const o = t.outcome;
        const msg =
          o.kind === "finished" ? "Finished." : o.kind === "crashed" ? "Crashed." : o.kind === "step_limit" ? "Stopped at the step limit." : "Stopped with an error.";
        useStore.setState({ playing: false, announce: msg });
        return;
      }
    }
  } else if (busy) {
    carry = Math.min(carry, 1);
  }
  rafId = requestAnimationFrame(tick);
}

// Follow the OS reduced-motion setting until the user picks one.
if (typeof matchMedia !== "undefined") {
  matchMedia("(prefers-reduced-motion: reduce)").addEventListener("change", (e) => {
    if (useStore.getState().motionFromSystem) useStore.setState({ motion: e.matches ? "reduced" : "full" });
  });
}

let picturesSeq = 0;
/** Read pictures for `a` (which may carry new examples) and store the result. */
async function readPictures(a: Assignment) {
  const seq = ++picturesSeq;
  const st = useStore.getState();
  useStore.setState({ picturesBusy: true, picturesError: null });
  try {
    const r = await readFigures(a, true);
    if (seq !== picturesSeq) return;
    const now = useStore.getState();
    const project = now.project;
    if (!project) return;
    const assignments = project.assignments.map((x) => (x.name === a.name ? { ...x, examples: r.assignment.examples, figures: r.assignment.figures, figures_from: r.assignment.figures_from, figures_note: r.assignment.figures_note } : x));
    useStore.setState({ project: { ...project, assignments }, pictures: r.figures, picturesBusy: false, reports: { ...now.reports, [a.name]: undefined } });
    void useStore.getState().verifyActive();
  } catch (e) {
    if (seq !== picturesSeq) return;
    const msg = String(e instanceof Error ? e.message : e);
    useStore.setState({ picturesBusy: false, picturesError: msg });
    st.toast(`Could not read the pictures: ${msg}`, "bad");
  }
}

function applyImported(imp: Imported) {
  const st = useStore.getState();
  const before = new Set(st.project?.assignments.map((a) => a.name) ?? []);
  useStore.setState({ project: imp.project });
  const added = sortedAssignments(imp.project).filter((a) => !before.has(a.name));
  const target = added[0]?.name ?? st.active ?? sortedAssignments(imp.project)[0]?.name;
  // Re-open the active assignment if its files changed, or open the first new one.
  if (target) useStore.getState().select(target);
  const n = imp.project.assignments.length;
  st.toast(`${n} assignment${n === 1 ? "" : "s"} open${added.length ? `, ${added.length} new` : ""}`, "ok", imp.notes);
}
