// Original tile art. Every cell type has its own shape or pattern (speckle,
// waves, crosshatch, petals) so the map reads without relying on color.
import { CELL, type CellCode } from "./model";

export type Palette = Record<
  | "land" | "landDot" | "water" | "waterLine" | "net" | "netLine" | "petal" | "core"
  | "grid" | "label" | "crash" | "warn" | "ghost" | "shadow",
  string
> & { jeroo: string[]; jerooInk: string[] };

const cssVar = (s: CSSStyleDeclaration, name: string, fallback: string) =>
  s.getPropertyValue(name).trim() || fallback;

export function readPalette(): Palette {
  const s = getComputedStyle(document.documentElement);
  const v = (n: string, f: string) => cssVar(s, n, f);
  return {
    land: v("--tile-land", "#3b4a35"),
    landDot: v("--tile-land-dot", "#4b5c43"),
    water: v("--tile-water", "#1d3b66"),
    waterLine: v("--tile-water-line", "#3f6aa6"),
    net: v("--tile-net", "#2a2633"),
    netLine: v("--tile-net-line", "#a49bb8"),
    petal: v("--flower-petal", "#f9a8d4"),
    core: v("--flower-core", "#fde047"),
    grid: v("--tile-grid", "rgba(0,0,0,.18)"),
    label: v("--text-dim", "#a3a8c3"),
    crash: v("--bad", "#f87171"),
    warn: v("--warn", "#fbbf24"),
    ghost: v("--text", "#e8eaf6"),
    shadow: v("--tile-shadow", "rgba(0,0,0,.28)"),
    jeroo: [1, 2, 3, 4].map((i) => v(`--jeroo-${i}`, ["#f59e0b", "#38bdf8", "#a78bfa", "#34d399"][i - 1])),
    jerooInk: [1, 2, 3, 4].map((i) => v(`--jeroo-${i}-ink`, "#1b1530")),
  };
}

// Cheap deterministic hash so speckles never move between frames.
const hash = (r: number, c: number, k: number) => {
  let h = (r * 73856093) ^ (c * 19349663) ^ (k * 83492791);
  h = (h ^ (h >>> 13)) * 1274126177;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

export function drawTile(g: CanvasRenderingContext2D, kind: CellCode, x: number, y: number, s: number, r: number, c: number, p: Palette) {
  if (kind === CELL.water) {
    g.fillStyle = p.water;
    g.fillRect(x, y, s, s);
    g.strokeStyle = p.waterLine;
    g.lineWidth = Math.max(1, s * 0.06);
    g.lineCap = "round";
    for (const fy of [0.36, 0.7]) {
      const yy = y + s * fy;
      const shift = hash(r, c, fy * 10) * 0.2;
      g.beginPath();
      g.moveTo(x + s * (0.12 + shift), yy);
      g.quadraticCurveTo(x + s * (0.3 + shift), yy - s * 0.12, x + s * (0.48 + shift), yy);
      g.quadraticCurveTo(x + s * (0.66 + shift), yy + s * 0.12, x + s * (0.84 + shift * 0.5), yy);
      g.stroke();
    }
    return;
  }
  g.fillStyle = p.land;
  g.fillRect(x, y, s, s);
  g.fillStyle = p.landDot;
  for (let k = 0; k < 4; k++) {
    const dx = hash(r, c, k), dy = hash(c, r, k + 7);
    g.beginPath();
    g.arc(x + s * (0.12 + dx * 0.76), y + s * (0.12 + dy * 0.76), Math.max(0.8, s * 0.04), 0, Math.PI * 2);
    g.fill();
  }
  if (kind === CELL.net) drawNet(g, x, y, s, p, 1);
  if (kind === CELL.flower) drawFlower(g, x + s / 2, y + s / 2, s, p, 1);
}

export function drawNet(g: CanvasRenderingContext2D, x: number, y: number, s: number, p: Palette, alpha: number) {
  g.save();
  g.globalAlpha *= alpha;
  const inset = s * 0.08;
  g.fillStyle = p.net;
  roundRect(g, x + inset, y + inset, s - 2 * inset, s - 2 * inset, s * 0.14);
  g.fill();
  g.clip();
  g.strokeStyle = p.netLine;
  g.lineWidth = Math.max(1, s * 0.055);
  const step = s / 4;
  g.beginPath();
  for (let k = -4; k <= 8; k++) {
    g.moveTo(x + k * step, y);
    g.lineTo(x + k * step + s, y + s);
    g.moveTo(x + k * step + s, y);
    g.lineTo(x + k * step, y + s);
  }
  g.stroke();
  g.restore();
}

export function drawFlower(g: CanvasRenderingContext2D, cx: number, cy: number, s: number, p: Palette, scale: number) {
  if (scale <= 0) return;
  const pr = s * 0.13 * scale;
  const ring = s * 0.16 * scale;
  g.fillStyle = p.petal;
  for (let k = 0; k < 5; k++) {
    const a = (k / 5) * Math.PI * 2 - Math.PI / 2;
    g.beginPath();
    g.arc(cx + Math.cos(a) * ring, cy + Math.sin(a) * ring, pr, 0, Math.PI * 2);
    g.fill();
  }
  g.fillStyle = p.core;
  g.beginPath();
  g.arc(cx, cy, s * 0.1 * scale, 0, Math.PI * 2);
  g.fill();
}

export function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

/** A Jeroo: round body, two ears and a snout toward its heading, and the
 * first letter of its name upright in the middle. */
export function drawJeroo(
  g: CanvasRenderingContext2D,
  cx: number, cy: number, s: number, angleDeg: number,
  id: number, name: string, flowers: number, p: Palette,
  opts: { sx?: number; sy?: number; alpha?: number; ghost?: boolean } = {},
) {
  const { sx = 1, sy = 1, alpha = 1, ghost = false } = opts;
  const body = p.jeroo[id % 4];
  const ink = p.jerooInk[id % 4];
  g.save();
  g.globalAlpha *= alpha;
  g.translate(cx, cy);
  g.scale(1.18, 1.18);
  if (ghost) {
    g.setLineDash([s * 0.12, s * 0.1]);
    g.strokeStyle = p.ghost;
    g.globalAlpha *= 0.45;
    g.lineWidth = Math.max(1, s * 0.05);
    g.beginPath();
    g.arc(0, 0, s * 0.34, 0, Math.PI * 2);
    g.stroke();
    g.restore();
    return;
  }
  g.save();
  g.rotate((angleDeg * Math.PI) / 180);
  g.scale(sx, sy);
  // ears
  g.fillStyle = body;
  g.strokeStyle = ink;
  g.lineWidth = Math.max(1, s * 0.045);
  for (const side of [-1, 1]) {
    g.beginPath();
    g.ellipse(side * s * 0.17, -s * 0.3, s * 0.07, s * 0.15, side * 0.35, 0, Math.PI * 2);
    g.fill();
    g.stroke();
  }
  // snout
  g.beginPath();
  g.moveTo(-s * 0.13, -s * 0.2);
  g.quadraticCurveTo(0, -s * 0.52, s * 0.13, -s * 0.2);
  g.closePath();
  g.fill();
  g.stroke();
  // body
  g.beginPath();
  g.ellipse(0, s * 0.02, s * 0.3, s * 0.32, 0, 0, Math.PI * 2);
  g.fill();
  g.stroke();
  // nose dot shows heading even at small sizes
  g.fillStyle = ink;
  g.beginPath();
  g.arc(0, -s * 0.42, Math.max(1, s * 0.045), 0, Math.PI * 2);
  g.fill();
  g.restore();
  // letter stays upright
  g.fillStyle = ink;
  g.font = `700 ${Math.round(s * 0.34)}px Inter Variable, Inter, system-ui, sans-serif`;
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText((name[0] ?? "?").toUpperCase(), 0, s * 0.04);
  if (flowers > 0) {
    const bx = s * 0.3, by = s * 0.3, br = s * 0.17;
    g.fillStyle = p.core;
    g.strokeStyle = ink;
    g.beginPath();
    g.arc(bx, by, br, 0, Math.PI * 2);
    g.fill();
    g.stroke();
    g.fillStyle = ink;
    g.font = `700 ${Math.round(s * (flowers > 99 ? 0.13 : 0.2))}px Inter Variable, Inter, system-ui, sans-serif`;
    g.fillText(flowers > 999 ? "999+" : String(flowers), bx, by + s * 0.01);
  }
  g.restore();
}
