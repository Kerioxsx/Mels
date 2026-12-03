// Motion tokens (docs/PLAN.md §9.2). Canvas animation and CSS read these.
export const duration = { fast: 120, base: 240, slow: 480 } as const;
export const stagger = 40;
export const spring = {
  soft: { stiffness: 170, damping: 22 },
  snappy: { stiffness: 380, damping: 30 },
} as const;

export type MotionLevel = "full" | "reduced" | "off";

export const systemPrefersReduced = (): boolean =>
  typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/** cubic-bezier(.22, 1, .36, 1), the same curve as --ease-out. */
export function easeOut(t: number): number {
  return bezier(0.22, 1, 0.36, 1, t);
}

export function easeInOut(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

/** Damped spring from 0 to 1, sampled at time t (seconds). */
export function springAt(t: number, s: { stiffness: number; damping: number } = spring.snappy): number {
  const w0 = Math.sqrt(s.stiffness);
  const zeta = s.damping / (2 * w0);
  if (zeta >= 1) return 1 - (1 + w0 * t) * Math.exp(-w0 * t);
  const wd = w0 * Math.sqrt(1 - zeta * zeta);
  return 1 - Math.exp(-zeta * w0 * t) * (Math.cos(wd * t) + ((zeta * w0) / wd) * Math.sin(wd * t));
}

function bezier(x1: number, y1: number, x2: number, y2: number, x: number): number {
  // Solve for t with Newton steps, then evaluate y(t).
  const cx = 3 * x1, bx = 3 * (x2 - x1) - cx, ax = 1 - cx - bx;
  const cy = 3 * y1, by = 3 * (y2 - y1) - cy, ay = 1 - cy - by;
  let t = x;
  for (let i = 0; i < 6; i++) {
    const fx = ((ax * t + bx) * t + cx) * t - x;
    const d = (3 * ax * t + 2 * bx) * t + cx;
    if (Math.abs(d) < 1e-6) break;
    t -= fx / d;
  }
  t = Math.max(0, Math.min(1, t));
  return ((ay * t + by) * t + cy) * t;
}
