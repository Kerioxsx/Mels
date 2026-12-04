"""Tile features, alignment to a .jev map, and classification.

No tile art is bundled. Appearance is learned from the picture itself:
the Starting picture shows exactly the .jev map (plus the Jeroos), so once
the picture is aligned to the map every cell is a labeled example of how
that course draws clear ground, nets, water and flowers. Cells that match
no learned tile are Jeroos; their direction comes from the arrow's shape.
A user can also teach examples (the Teach dialog), which are used the
same way.
"""

from __future__ import annotations

from dataclasses import dataclass, field

import numpy as np

from .grid import Lattice

CLASSES = ("clear", "net", "water", "flower")
CHAR = {"clear": ".", "net": "N", "water": "W", "flower": "F"}
FROM_CHAR = {v: k for k, v in CHAR.items()}
DIRS = ("NORTH", "EAST", "SOUTH", "WEST")
THUMB = 6
SIZE = 24


def cell_pixels(rgb: np.ndarray, lat: Lattice, r: int, c: int, inset: float = 0.0) -> np.ndarray:
    x0, y0, x1, y1 = lat.cell_box(r, c)
    h, w = rgb.shape[:2]
    dx, dy = int(round((x1 - x0) * inset)), int(round((y1 - y0) * inset))
    x0, y0, x1, y1 = max(0, x0 + dx), max(0, y0 + dy), min(w, x1 - dx), min(h, y1 - dy)
    if x1 <= x0 or y1 <= y0:
        return np.zeros((1, 1, 3), np.uint8)
    return rgb[y0:y1, x0:x1, :3]


def _thumb(px: np.ndarray, n: int = THUMB) -> np.ndarray:
    """Block means on an n x n grid (blocks at least one pixel)."""
    h, w = px.shape[:2]
    ys = np.minimum(np.linspace(0, h, n + 1).astype(int)[:-1], h - 1)
    xs = np.minimum(np.linspace(0, w, n + 1).astype(int)[:-1], w - 1)
    a = px.astype(np.float32)
    rs = np.add.reduceat(a, ys, axis=0)
    rs = np.add.reduceat(rs, xs, axis=1)
    cy = np.diff(np.append(ys, h)).clip(min=1)
    cx = np.diff(np.append(xs, w)).clip(min=1)
    # reduceat on repeated indices returns the element itself, not a sum
    cy = np.where(np.diff(np.append(ys, h)) == 0, 1, cy)
    cx = np.where(np.diff(np.append(xs, w)) == 0, 1, cx)
    return rs / (cy[:, None, None] * cx[None, :, None])


def features(rgb: np.ndarray, lat: Lattice) -> np.ndarray:
    """[rows, cols, F]: a coarse thumbnail plus a color histogram of each
    cell's inner part (edges dropped so a pixel of misalignment is harmless)."""
    f = np.zeros((lat.rows, lat.cols, THUMB * THUMB * 3 + 27), np.float32)
    for r in range(lat.rows):
        for c in range(lat.cols):
            px = cell_pixels(rgb, lat, r, c, inset=0.12)
            t = _thumb(px).reshape(-1) / 255.0
            q = (px.reshape(-1, 3) // 86).astype(int)
            hist = np.bincount(q[:, 0] * 9 + q[:, 1] * 3 + q[:, 2], minlength=27).astype(np.float32)
            hist /= max(1.0, hist.sum())
            f[r, c] = np.concatenate([t * 0.5, hist * 2.0])
    return f


def map_labels(rows: list[str]) -> np.ndarray:
    """24x24 class indices from `. N W F` rows."""
    return np.array([[CLASSES.index(FROM_CHAR[ch]) for ch in row] for row in rows], dtype=np.int8)


def _window_labels(labels: np.ndarray, lat_rows: int, lat_cols: int, dr: int, dc: int) -> np.ndarray:
    """Labels for every picture cell when picture cell (r, c) shows map cell
    (r - dr, c - dc). Cells off the map are water (the frame)."""
    out = np.full((lat_rows, lat_cols), CLASSES.index("water"), np.int8)
    r0, r1 = max(0, dr), min(lat_rows, dr + SIZE)
    c0, c1 = max(0, dc), min(lat_cols, dc + SIZE)
    if r1 > r0 and c1 > c0:
        out[r0:r1, c0:c1] = labels[r0 - dr : r1 - dr, c0 - dc : c1 - dc]
    return out


def _spread(feats: np.ndarray, lab: np.ndarray) -> float:
    """How well labels fit appearance: mean distance of each cell to its
    class centroid, each distance capped so a few Jeroo cells don't decide."""
    total, n = 0.0, 0
    for k in range(len(CLASSES)):
        m = lab == k
        if not m.any():
            continue
        x = feats[m]
        d = np.sqrt(((x - x.mean(0)) ** 2).sum(1))
        total += np.minimum(d, 1.0).sum()
        n += len(x)
    return total / max(1, n)


@dataclass
class Alignment:
    dr: int
    dc: int
    score: float  # mean spread (lower is better)
    margin: float  # second best minus best
    ambiguous: bool

    def to_json(self) -> dict:
        return {"dr": int(self.dr), "dc": int(self.dc), "score": round(float(self.score), 4), "margin": round(float(self.margin), 4), "ambiguous": bool(self.ambiguous)}


def align(feats: np.ndarray, labels: np.ndarray) -> Alignment:
    """Best window offset of the 24x24 map inside the picture's lattice."""
    rows, cols = feats.shape[:2]
    results = []
    for dr in range(min(0, rows - SIZE) - 2, max(0, rows - SIZE) + 3):
        for dc in range(min(0, cols - SIZE) - 2, max(0, cols - SIZE) + 3):
            lab = _window_labels(labels, rows, cols, dr, dc)
            results.append((_spread(feats, lab), dr, dc))
    results.sort()
    best, second = results[0], results[1]
    margin = second[0] - best[0]
    return Alignment(int(best[1]), int(best[2]), float(best[0]), float(margin), bool(margin < 0.01))


@dataclass
class Model:
    """Learned tile looks: example features per class, plus Jeroo sprites."""

    examples: dict[int, list[np.ndarray]] = field(default_factory=dict)
    jeroo: list[np.ndarray] = field(default_factory=list)
    # Taught Jeroo sprites with their direction: (dir, cell pixels).
    sprites: list[tuple[str, np.ndarray]] = field(default_factory=list)
    # Where the examples came from: "seed" (color rules), "map" (self-
    # calibration) or "taught" (the user). Taught examples win over the
    # others: those get a distance penalty once anything is taught.
    source: str = "map"
    taught: list[tuple[int, np.ndarray]] = field(default_factory=list)

    def add(self, k: int, f: np.ndarray) -> None:
        self.examples.setdefault(k, []).append(f)

    def teach(self, k: int, f: np.ndarray) -> None:
        """A user example; k = -1 for a Jeroo."""
        self.taught.append((k, f))

    def ready(self) -> bool:
        return len(self.examples) + len({k for k, _ in self.taught}) >= 2

    def _arrays(self) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
        xs, ys, pen = [], [], []
        p = ({"seed": 0.3, "map": 0.05}.get(self.source, 0.0)) if self.taught else 0.0
        for k, fs in self.examples.items():
            # Many identical examples add nothing; keep a sample.
            step = max(1, len(fs) // 60)
            for f in fs[::step]:
                xs.append(f)
                ys.append(k)
                pen.append(p)
        for f in self.jeroo:
            xs.append(f)
            ys.append(-1)
            pen.append(p)
        for k, f in self.taught:
            xs.append(f)
            ys.append(k)
            pen.append(0.0)
        return np.array(xs), np.array(ys), np.array(pen, np.float32)

    def classify(self, feats: np.ndarray, adapt: bool = False) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
        """(classes [-1 = Jeroo], confidence 0..1, distance to nearest example).

        adapt: a second pass that also learns from this picture's own cells
        (labelled by the first pass), so a picture printed a little
        differently from the one the examples came from still reads with
        confidence. A cell never counts as an example for itself."""
        X, Y, P = self._arrays()
        f = feats.reshape(-1, feats.shape[-1])
        d = _dist(f, X) + P[None, :]
        cls, conf, best = _nearest(d, Y)
        if adapt and len(f) > 1:
            pen = {"seed": 0.3, "map": 0.05}.get(self.source, 0.0) if self.taught else 0.0
            own = _dist(f, f) + pen
            np.fill_diagonal(own, np.inf)
            cls, conf, best = _nearest(np.concatenate([d, own], 1), np.concatenate([Y, cls]))
        shape = feats.shape[:2]
        return cls.reshape(shape), conf.reshape(shape), best.reshape(shape).astype(np.float32)


def _dist(a: np.ndarray, b: np.ndarray) -> np.ndarray:
    return np.sqrt(np.maximum((a * a).sum(1)[:, None] + (b * b).sum(1)[None, :] - 2 * a @ b.T, 0))


def _nearest(d: np.ndarray, Y: np.ndarray) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    labels = sorted(set(Y.tolist()))
    per = np.stack([d[:, Y == k].min(1) for k in labels], axis=1)  # [cells, classes]
    order = np.argsort(per, axis=1)
    n = np.arange(len(d))
    best = per[n, order[:, 0]]
    second = per[n, order[:, 1]] if per.shape[1] > 1 else best + 1.0
    cls = np.array(labels)[order[:, 0]].astype(np.int8)
    conf = np.clip((second - best) / (second + 1e-6), 0, 1).astype(np.float32)
    return cls, conf, best


def calibrate(feats: np.ndarray, labels: np.ndarray, al: Alignment) -> tuple[Model, list[tuple[int, int]]]:
    """Learn tile looks from an aligned Starting picture. Returns the model
    and the picture cells that look like none of the tiles (Jeroos)."""
    rows, cols = feats.shape[:2]
    lab = _window_labels(labels, rows, cols, al.dr, al.dc)
    cents = {k: feats[lab == k].mean(0) for k in range(len(CLASSES)) if (lab == k).any()}
    dist = np.zeros((rows, cols), np.float32)
    for r in range(rows):
        for c in range(cols):
            dist[r, c] = np.sqrt(((feats[r, c] - cents[int(lab[r, c])]) ** 2).sum())
    # Outliers: far from their own class, and the start picture has at most 4 Jeroos.
    thr = max(0.25, float(np.median(dist) + 6 * (np.percentile(dist, 90) - np.median(dist))))
    cand = sorted(((dist[r, c], r, c) for r in range(rows) for c in range(cols) if dist[r, c] > thr), reverse=True)[:4]
    odd = {(r, c) for _, r, c in cand}
    model = Model()
    for r in range(rows):
        for c in range(cols):
            if (r, c) not in odd:
                model.add(int(lab[r, c]), feats[r, c])
    for _, r, c in cand:
        model.jeroo.append(feats[r, c])
    return model, [(r, c) for _, r, c in cand]


def _largest_blob(m: np.ndarray) -> np.ndarray:
    """Largest 4-connected component of a mask."""
    h, w = m.shape
    seen = np.zeros_like(m, dtype=bool)
    best: list[tuple[int, int]] = []
    for y0 in range(h):
        for x0 in range(w):
            if not m[y0, x0] or seen[y0, x0]:
                continue
            comp, stack = [], [(y0, x0)]
            seen[y0, x0] = True
            while stack:
                y, x = stack.pop()
                comp.append((y, x))
                for ny, nx in ((y + 1, x), (y - 1, x), (y, x + 1), (y, x - 1)):
                    if 0 <= ny < h and 0 <= nx < w and m[ny, nx] and not seen[ny, nx]:
                        seen[ny, nx] = True
                        stack.append((ny, nx))
            if len(comp) > len(best):
                best = comp
    out = np.zeros_like(m, dtype=bool)
    for y, x in best:
        out[y, x] = True
    return out


def arrow_dir(px: np.ndarray, background: np.ndarray | None = None) -> tuple[str, float]:
    """Direction of a Jeroo arrow in a cell. The arrow is the cell's largest
    saturated-blue blob (on plain ground or on a flower). It is longer
    along the way it points, and its tip tapers while its tail ends square,
    so it points toward its thinner end."""
    px = px.astype(np.int16)
    r, g, b = px[..., 0], px[..., 1], px[..., 2]
    m = _largest_blob((b - np.maximum(r, g)) > 80)
    if m.sum() < 4:
        return "EAST", 0.0
    ys, xs = np.nonzero(m)
    wspan, hspan = xs.max() - xs.min() + 1, ys.max() - ys.min() + 1
    if wspan >= hspan:  # horizontal: heights of the columns at each end
        prof = m.sum(0)[xs.min() : xs.max() + 1]
        names = ("WEST", "EAST")
    else:
        prof = m.sum(1)[ys.min() : ys.max() + 1]
        names = ("NORTH", "SOUTH")
    k = 2 if len(prof) >= 6 else 1
    start, end = float(prof[:k].mean()), float(prof[-k:].mean())
    if start == end:
        return names[1], 0.0
    d = names[1] if end < start else names[0]
    return d, float(np.clip(abs(start - end) / max(start, end), 0, 1))


def _rot(px: np.ndarray, quarter_turns_cw: int) -> np.ndarray:
    return np.rot90(px, k=-quarter_turns_cw, axes=(0, 1))


def sprite_dir(px: np.ndarray, sprites: list[tuple[str, np.ndarray]]) -> tuple[str, float]:
    """Direction by matching taught sprites turned to all four directions."""
    t = _thumb(px, 8).reshape(-1)
    scores = []
    for d0, sp in sprites:
        i0 = DIRS.index(d0)
        for q in range(4):
            cand = _thumb(_rot(sp, q), 8).reshape(-1)
            scores.append((float(np.abs(t - cand).mean()), DIRS[(i0 + q) % 4]))
    scores.sort()
    best = scores[0]
    other = next((s for s in scores if s[1] != best[1]), (best[0] + 50, ""))
    return best[1], float(np.clip((other[0] - best[0]) / (other[0] + 1e-6), 0, 1))
