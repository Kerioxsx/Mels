// Draws the island on a <canvas>. Tiles live on an offscreen layer that is
// patched cell by cell; Jeroos and effects are drawn on top each frame. The
// loop only runs while something moves, so an idle island costs nothing.
import { duration, easeInOut, easeOut, springAt, type MotionLevel } from "../motion/tokens";
import { CELL, DIR_ANGLE, SIZE, type ActionStep, type Timeline, type World } from "./model";
import type { Dir } from "../lib/api";
import { drawFlower, drawJeroo, drawNet, drawTile, readPalette, type Palette } from "./tiles";

export type Anim = { index: number; start: number; dur: number };
export type View = { pos: number; anim: Anim | null; motion: MotionLevel; ghosts: boolean; goal?: boolean };
/** What the lab asks for on this map (M7 goal), drawn as dashed targets. */
export type GoalOverlay = {
  end: { row: number; col: number; dir: Dir | null }[];
  flowers: [number, number][];
  nets: [number, number][];
  ignore: [number, number][];
};

declare global {
  interface Window {
    __jerooStats?: { frames: number; drawMs: number; worst: number };
  }
}

/** Cells where a world differs from the goal: a flower or net where the
 * goal has none (or the other way round), or an end pose with no Jeroo. */
export function goalMisses(g: GoalOverlay, w: World): [number, number][] {
  const key = (r: number, c: number) => r * SIZE + c;
  const ignore = new Set(g.ignore.map(([r, c]) => key(r, c)));
  const want = new Set(g.flowers.map(([r, c]) => key(r, c)));
  const nets = new Set(g.nets.map(([r, c]) => key(r, c)));
  const out: [number, number][] = [];
  for (let k = 0; k < SIZE * SIZE; k++) {
    if (ignore.has(k)) continue;
    const cell = w.cells[k];
    if ((cell === CELL.flower) !== want.has(k) || (cell === CELL.net) !== nets.has(k)) out.push([Math.floor(k / SIZE), k % SIZE]);
  }
  for (const e of g.end) {
    if (!w.jeroos.some((j) => j && j.row === e.row && j.col === e.col && (!e.dir || j.dir === e.dir))) out.push([e.row, e.col]);
  }
  return out;
}

export class IslandRenderer {
  private g: CanvasRenderingContext2D;
  private layer = document.createElement("canvas");
  private lg: CanvasRenderingContext2D;
  private drawn: Uint8Array | null = null;
  private palette: Palette = readPalette();
  private timeline: Timeline | null = null;
  private rows: Uint8Array | null = null;
  private view: View = { pos: 0, anim: null, motion: "full", ghosts: true };
  private cache = new Map<number, World>();
  private raf = 0;
  private s = 0; // cell size in device pixels
  private label = 0; // label gutter in device pixels
  private dpr = 1;
  private shakeUntil = 0;
  private animIndex = -1;
  private goal: GoalOverlay | null = null;

  constructor(private canvas: HTMLCanvasElement) {
    this.g = canvas.getContext("2d")!;
    this.lg = this.layer.getContext("2d")!;
    window.__jerooStats ??= { frames: 0, drawMs: 0, worst: 0 };
  }

  setIsland(cells: Uint8Array) {
    this.rows = cells;
    this.cache.clear();
    this.kick();
  }

  setTimeline(t: Timeline | null) {
    this.timeline = t;
    this.cache.clear();
    this.kick();
  }

  setGoal(goal: GoalOverlay | null) {
    this.goal = goal;
    this.kick();
  }

  setView(v: View) {
    const startedCrash =
      v.anim && v.anim !== this.view.anim && this.timeline?.steps[v.anim.index]?.type === "crash";
    this.view = v;
    if (startedCrash && v.motion === "full") this.shakeUntil = v.anim!.start + v.anim!.dur + 260;
    this.kick();
  }

  refreshPalette() {
    this.palette = readPalette();
    this.drawn = null;
    this.kick();
  }

  resize(cssWidth: number, cssHeight: number) {
    this.dpr = Math.min(window.devicePixelRatio || 1, 3);
    const side = Math.max(120, Math.min(cssWidth, cssHeight));
    const px = Math.floor(side * this.dpr);
    this.label = Math.round(Math.max(14 * this.dpr, px * 0.04));
    // A small margin on the right and bottom leaves room for crash markers.
    const pad = Math.round(this.label * 0.6);
    this.s = Math.floor((px - this.label - pad) / SIZE);
    const total = this.label + this.s * SIZE + pad;
    this.canvas.width = this.canvas.height = total;
    this.canvas.style.width = this.canvas.style.height = `${total / this.dpr}px`;
    this.layer.width = this.layer.height = total;
    this.drawn = null;
    this.kick();
  }

  /** Cell under a CSS-pixel point, or null. */
  cellAt(cssX: number, cssY: number): [number, number] | null {
    const x = cssX * this.dpr - this.label, y = cssY * this.dpr - this.label;
    const c = Math.floor(x / this.s), r = Math.floor(y / this.s);
    return r >= 0 && c >= 0 && r < SIZE && c < SIZE ? [r, c] : null;
  }

  destroy() {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
  }

  private kick() {
    if (!this.raf) this.raf = requestAnimationFrame(this.frame);
  }

  private world(pos: number): World {
    let w = this.cache.get(pos);
    if (!w) {
      w = this.timeline
        ? this.timeline.worldAt(pos)
        : { cells: this.rows ?? new Uint8Array(SIZE * SIZE), jeroos: [] };
      if (this.cache.size > 8) this.cache.clear();
      this.cache.set(pos, w);
    }
    return w;
  }

  private frame = (now: number) => {
    this.raf = 0;
    if (!this.s) return;
    const t0 = performance.now();
    const more = this.draw(now);
    const dt = performance.now() - t0;
    const st = window.__jerooStats!;
    st.frames++;
    st.drawMs += dt;
    st.worst = Math.max(st.worst, dt);
    if (more) this.kick();
  };

  private patchLayer(cells: Uint8Array) {
    const { lg, s, label: L, palette: p } = this;
    if (!this.drawn) {
      lg.clearRect(0, 0, this.layer.width, this.layer.height);
      lg.fillStyle = p.label;
      lg.font = `500 ${Math.round(Math.min(L * 0.62, s * 0.55))}px JetBrains Mono, ui-monospace, monospace`;
      lg.textAlign = "center";
      lg.textBaseline = "middle";
      const every = s < 14 * this.dpr ? 2 : 1;
      for (let i = 0; i < SIZE; i += every) {
        lg.fillText(String(i), L + i * s + s / 2, L / 2);
        lg.fillText(String(i), L / 2, L + i * s + s / 2);
      }
    }
    for (let r = 0; r < SIZE; r++)
      for (let c = 0; c < SIZE; c++) {
        const k = r * SIZE + c;
        if (this.drawn && this.drawn[k] === cells[k]) continue;
        const x = L + c * s, y = L + r * s;
        drawTile(lg, cells[k] as 0, x, y, s, r, c, p);
        lg.strokeStyle = p.grid;
        lg.lineWidth = 1;
        lg.strokeRect(x + 0.5, y + 0.5, s - 1, s - 1);
      }
    this.drawn = cells.slice();
  }

  private center(r: number, c: number): [number, number] {
    return [this.label + c * this.s + this.s / 2, this.label + r * this.s + this.s / 2];
  }

  /** Returns true while another frame is needed. */
  private draw(now: number): boolean {
    const { g, s, palette: p, view } = this;
    const tl = this.timeline;
    let anim = view.anim;
    let progress = 1;
    if (anim && view.motion !== "off" && anim.dur > 0) {
      progress = Math.min(1, (now - anim.start) / anim.dur);
      if (progress >= 1) anim = null;
    } else anim = null;
    const step: ActionStep | null = anim && tl ? tl.steps[anim.index] : null;
    this.animIndex = step ? anim!.index : -1;
    // While animating step i we show the world before it and draw the change.
    const base = this.world(step ? anim!.index : view.pos);
    this.patchLayer(base.cells);

    g.save();
    g.clearRect(0, 0, this.canvas.width, this.canvas.height);
    const shaking = now < this.shakeUntil && view.motion === "full";
    if (shaking) {
      const k = (this.shakeUntil - now) / 500;
      g.translate(Math.sin(now / 18) * s * 0.12 * k, Math.cos(now / 23) * s * 0.06 * k);
    }
    g.drawImage(this.layer, 0, 0);

    // Final-position ghosts help students see where a run ends.
    if (tl && view.ghosts && view.pos < tl.length) {
      const end = this.world(tl.length);
      end.jeroos.forEach((j, id) => {
        if (!j) return;
        const [x, y] = this.center(j.row, j.col);
        drawJeroo(g, x, y, s, 0, id, j.name, 0, p, { ghost: true });
      });
    }

    if (this.goal && view.goal) this.drawGoal(tl && !step && view.pos >= tl.length ? base : null);

    if (step) this.drawStepTiles(step, progress);
    base.jeroos.forEach((j, id) => {
      if (!j) return;
      this.drawOneJeroo(id, j.row, j.col, DIR_ANGLE[j.dir], j.name, j.flowers, step, progress, view.motion);
    });
    if (step?.type === "spawn") {
      const e = step;
      const sc = view.motion === "full" ? springAt((progress * anim!.dur) / 1000 + 0.02) : progress;
      const [x, y] = this.center(e.at[0], e.at[1]);
      drawJeroo(g, x, y, s, DIR_ANGLE[e.dir], e.jeroo, e.name, e.flowers, p, { sx: sc, sy: sc, alpha: Math.min(1, progress * 2) });
    }
    if (step) this.drawStepOverlay(step, progress, view.motion);

    if (tl && tl.outcome.kind === "crashed" && view.pos >= tl.length && !step) this.drawCrashMarker(tl.outcome.at, 1);
    g.restore();
    return !!anim || shaking;
  }

  /** Dashed targets for the goal; red outlines where `end` misses it. */
  private drawGoal(end: World | null) {
    const { g, s, palette: p } = this;
    const goal = this.goal!;
    g.save();
    g.setLineDash([Math.max(2, s * 0.14), Math.max(2, s * 0.1)]);
    g.lineWidth = Math.max(1.5, s * 0.07);
    g.strokeStyle = p.ghost;
    g.globalAlpha = 0.85;
    for (const [r, c] of goal.flowers) {
      const [x, y] = this.center(r, c);
      g.beginPath();
      g.arc(x, y, s * 0.3, 0, Math.PI * 2);
      g.stroke();
    }
    for (const e of goal.end) {
      const [x, y] = this.center(e.row, e.col);
      g.strokeRect(x - s * 0.42, y - s * 0.42, s * 0.84, s * 0.84);
      if (e.dir) {
        // A small arrow inside the target shows the facing asked for.
        const a = ((DIR_ANGLE[e.dir] - 90) * Math.PI) / 180;
        g.setLineDash([]);
        g.beginPath();
        g.moveTo(x - Math.cos(a) * s * 0.2, y - Math.sin(a) * s * 0.2);
        g.lineTo(x + Math.cos(a) * s * 0.24, y + Math.sin(a) * s * 0.24);
        g.lineTo(x + Math.cos(a + 2.5) * s * 0.12, y + Math.sin(a + 2.5) * s * 0.12);
        g.moveTo(x + Math.cos(a) * s * 0.24, y + Math.sin(a) * s * 0.24);
        g.lineTo(x + Math.cos(a - 2.5) * s * 0.12, y + Math.sin(a - 2.5) * s * 0.12);
        g.stroke();
        g.setLineDash([Math.max(2, s * 0.14), Math.max(2, s * 0.1)]);
      }
    }
    if (end) {
      g.setLineDash([]);
      g.globalAlpha = 1;
      g.strokeStyle = p.crash;
      g.lineWidth = Math.max(2, s * 0.1);
      for (const [r, c] of goalMisses(goal, end)) {
        const [x, y] = this.center(r, c);
        g.strokeRect(x - s / 2 + g.lineWidth / 2, y - s / 2 + g.lineWidth / 2, s - g.lineWidth, s - g.lineWidth);
      }
    }
    g.restore();
  }

  private drawStepTiles(e: ActionStep, t: number) {
    const { g, s, palette: p } = this;
    const cover = (r: number, c: number) => {
      const [x, y] = this.center(r, c);
      drawTile(g, CELL.clear, x - s / 2, y - s / 2, s, r, c, p);
    };
    if (e.type === "pick") {
      cover(e.at[0], e.at[1]);
      const [x, y] = this.center(e.at[0], e.at[1]);
      drawFlower(g, x, y - s * 0.3 * easeOut(t), s, p, 1 - easeOut(t));
    } else if (e.type === "toss" && e.net_removed) {
      const [x, y] = this.center(e.target[0], e.target[1]);
      if (t > 0.6) {
        cover(e.target[0], e.target[1]);
        drawNet(g, x - s / 2, y - s / 2, s, p, 1 - (t - 0.6) / 0.4);
      }
    }
  }

  private drawOneJeroo(
    id: number, row: number, col: number, angle: number, name: string, flowers: number,
    e: ActionStep | null, t: number, motion: MotionLevel,
  ) {
    const { g, s, palette: p } = this;
    let [x, y] = this.center(row, col);
    let sx = 1, sy = 1, lift = 0;
    const full = motion === "full";
    if (e && "jeroo" in e && e.jeroo === id) {
      if (e.type === "hop" && motion === "reduced") {
        // Reduced motion: cross-fade between cells instead of travelling.
        const [x2, y2] = this.center(e.to[0], e.to[1]);
        drawJeroo(g, x, y, s, angle, id, name, flowers, p, { alpha: 1 - t });
        drawJeroo(g, x2, y2, s, angle, id, name, flowers, p, { alpha: t });
        return;
      } else if (e.type === "hop") {
        const [x2, y2] = this.center(e.to[0], e.to[1]);
        const k = full ? easeInOut(t) : t;
        x += (x2 - x) * k;
        y += (y2 - y) * k;
        if (full) {
          lift = Math.sin(Math.PI * t) * s * 0.32;
          const squash = Math.max(0, 1 - Math.min(t, 1 - t) * 6) * 0.14;
          sx = 1 + squash;
          sy = 1 - squash;
        }
      } else if (e.type === "turn") {
        let d = DIR_ANGLE[e.to] - DIR_ANGLE[e.from];
        if (d > 180) d -= 360;
        if (d < -180) d += 360;
        // Reduced motion snaps halfway through instead of rotating.
        const k = full ? springAt(t * 0.42) : t < 0.5 ? 0 : 1;
        angle = DIR_ANGLE[e.from] + d * (t >= 1 ? 1 : k);
      } else if (e.type === "warn" && full) {
        angle += Math.sin(t * Math.PI * 4) * 10 * (1 - t);
      } else if (e.type === "crash") {
        const [tx, ty] = this.center(e.at[0], e.at[1]);
        const k = full ? Math.sin(Math.PI * Math.min(1, t * 1.6)) * 0.38 : 0;
        x += (tx - x) * k;
        y += (ty - y) * k;
      } else if (e.type === "pick" && full) {
        const b = Math.sin(Math.PI * t) * 0.08;
        sx = 1 + b;
        sy = 1 + b;
      }
    }
    if (lift > 0) {
      g.fillStyle = p.shadow;
      g.beginPath();
      g.ellipse(x, y + s * 0.3, s * 0.26 * (1 - lift / s), s * 0.08, 0, 0, Math.PI * 2);
      g.fill();
    }
    drawJeroo(g, x, y - lift, s, angle, id, name, flowers, p, { sx, sy });
  }

  private drawStepOverlay(e: ActionStep, t: number, motion: MotionLevel) {
    const { g, s, palette: p } = this;
    const full = motion === "full";
    if (e.type === "plant") {
      const [x, y] = this.center(e.at[0], e.at[1]);
      const sc = full ? springAt(t * 0.5, { stiffness: 260, damping: 14 }) : t;
      drawFlower(g, x, y, s, p, Math.max(0, sc));
      if (full) {
        g.fillStyle = p.petal;
        g.globalAlpha = 1 - t;
        for (let k = 0; k < 6; k++) {
          const a = (k / 6) * Math.PI * 2;
          const d = s * (0.3 + 0.35 * easeOut(t));
          g.beginPath();
          g.arc(x + Math.cos(a) * d, y + Math.sin(a) * d, s * 0.04, 0, Math.PI * 2);
          g.fill();
        }
        g.globalAlpha = 1;
      }
    } else if (e.type === "toss") {
      const before = this.world(this.animIndex);
      const j = before.jeroos[e.jeroo];
      if (!j) return;
      const [x1, y1] = this.center(j.row, j.col);
      const [x2, y2] = this.center(e.target[0], e.target[1]);
      const k = Math.min(1, t / 0.7);
      const arc = full ? Math.sin(Math.PI * k) * s * 0.5 : 0;
      if (t < 0.75) drawFlower(g, x1 + (x2 - x1) * k, y1 + (y2 - y1) * k - arc, s * 0.7, p, 1);
    } else if (e.type === "give") {
      const before = this.world(this.animIndex);
      const a = before.jeroos[e.from], b = before.jeroos[e.to];
      if (!a || !b) return;
      const [x1, y1] = this.center(a.row, a.col);
      const [x2, y2] = this.center(b.row, b.col);
      const k = easeInOut(t);
      drawFlower(g, x1 + (x2 - x1) * k, y1 + (y2 - y1) * k - (full ? Math.sin(Math.PI * t) * s * 0.4 : 0), s * 0.6, p, 1);
    } else if (e.type === "warn") {
      const [x, y] = this.center(e.at[0], e.at[1]);
      g.globalAlpha = 1 - Math.max(0, t - 0.6) / 0.4;
      g.fillStyle = p.warn;
      g.beginPath();
      g.arc(x + s * 0.32, y - s * 0.42 - (full ? easeOut(t) * s * 0.15 : 0), s * 0.18, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = "#1b1530";
      g.font = `800 ${Math.round(s * 0.26)}px Inter Variable, Inter, system-ui, sans-serif`;
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillText("!", x + s * 0.32, y - s * 0.41 - (full ? easeOut(t) * s * 0.15 : 0));
      g.globalAlpha = 1;
    } else if (e.type === "crash") {
      this.drawCrashMarker(e.at, t);
      if (full) {
        const [x, y] = this.center(clamp(e.at[0]), clamp(e.at[1]));
        g.strokeStyle = p.crash;
        g.globalAlpha = 1 - t;
        g.lineWidth = s * 0.08;
        g.beginPath();
        g.arc(x, y, s * (0.3 + t * 0.9), 0, Math.PI * 2);
        g.stroke();
        g.globalAlpha = 1;
      }
    }
  }

  /** A red X on the cell the Jeroo tried to enter. For an off-island crash
   * it draws a red bar on the island edge where the Jeroo left, with a
   * chevron pointing out to sea, so the Jeroo itself stays visible. */
  private drawCrashMarker(at: [number, number], t: number) {
    const { g, s, palette: p } = this;
    const off = at[0] < 0 || at[1] < 0 || at[0] >= SIZE || at[1] >= SIZE;
    const [x, y] = this.center(clamp(at[0]), clamp(at[1]));
    const k = easeOut(Math.min(1, t * 1.5));
    g.save();
    g.strokeStyle = p.crash;
    g.lineWidth = Math.max(2, s * 0.11);
    g.lineCap = "round";
    g.beginPath();
    if (off) {
      const dx = Math.sign(at[1] - clamp(at[1])), dy = Math.sign(at[0] - clamp(at[0]));
      const ex = x + dx * s * 0.5, ey = y + dy * s * 0.5; // edge midpoint
      const half = s * 0.45 * k;
      g.moveTo(ex - Math.abs(dy) * half, ey - Math.abs(dx) * half);
      g.lineTo(ex + Math.abs(dy) * half, ey + Math.abs(dx) * half);
      g.stroke();
      // chevron just outside the edge (lands in the label gutter or margin)
      const cx = ex + dx * s * 0.28, cy = ey + dy * s * 0.28, w = s * 0.18 * k;
      g.lineWidth = Math.max(1.5, s * 0.07);
      g.beginPath();
      g.moveTo(cx - dx * w - Math.abs(dy) * w, cy - dy * w - Math.abs(dx) * w);
      g.lineTo(cx, cy);
      g.lineTo(cx - dx * w + Math.abs(dy) * w, cy - dy * w + Math.abs(dx) * w);
      g.stroke();
    } else {
      const d = s * 0.26 * k;
      g.moveTo(x - d, y - d);
      g.lineTo(x + d, y + d);
      g.moveTo(x + d, y - d);
      g.lineTo(x - d, y + d);
      g.stroke();
    }
    g.restore();
  }
}

const clamp = (v: number) => Math.max(0, Math.min(SIZE - 1, v));

export const stepDuration = (rate: number, motion: MotionLevel): number =>
  motion === "off" ? 0 : motion === "reduced" ? Math.min(duration.fast, 600 / rate) : Math.min(duration.slow * 0.7, (1000 / rate) * 0.88);
