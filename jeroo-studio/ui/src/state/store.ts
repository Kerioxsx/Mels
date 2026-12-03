// App state. Playback position lives here; the canvas renderer subscribes
// outside React so animation frames never re-render components.
import { create } from "zustand";
import { parseJsc, parseMap, runSim, type ParseReply } from "../lib/api";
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

  setSource: (s: string) => void;
  loadMap: (text: string, name: string) => Promise<void>;
  loadSource: (text: string, name: string) => void;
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

  setSource: (source) => set({ source }),

  loadSource: (source, sourceName) => {
    set({ source, sourceName, timeline: null, pos: 0, playing: false, anim: null, runError: null });
    void get().lint();
  },

  loadMap: async (text, name) => {
    const r = await parseMap(text);
    if (!r.ok) {
      set({ mapError: `${name}: ${r.error}`, announce: `Map not loaded: ${r.error}` });
      return;
    }
    set({ mapText: text, mapName: name, mapRows: r.rows, mapError: null, timeline: null, pos: 0, playing: false, anim: null });
  },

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
