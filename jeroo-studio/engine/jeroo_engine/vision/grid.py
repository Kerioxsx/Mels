"""Grid detection.

Water only meets land on a cell boundary, so the positions where the
water mask changes along rows (and columns) all sit on one lattice
x = o + k*P. The lattice is found by the circular alignment of those
positions: R(P) = |mean(exp(2*pi*i*x/P))| is 1 when every change sits on
the comb. Divisors of the true pitch align too, so among well-aligned
pitches the smallest one whose texture also repeats (autocorrelation) is
taken: tiles are copies of one sprite, so the image repeats every cell.
The course pictures draw a one-cell water frame around the 24x24 island,
so the lattice is usually 26x26.
"""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np

MIN_PITCH = 6.0
MAX_PITCH = 80.0
BORDER = 2  # JPEG artifacts in the outermost pixels


@dataclass
class Lattice:
    pitch: float
    ox: float  # x of the left edge of cell column 0
    oy: float
    cols: int
    rows: int
    confidence: float

    def cell_box(self, r: int, c: int) -> tuple[int, int, int, int]:
        x0 = self.ox + c * self.pitch
        y0 = self.oy + r * self.pitch
        return int(round(x0)), int(round(y0)), int(round(x0 + self.pitch)), int(round(y0 + self.pitch))

    def to_json(self) -> dict:
        return {k: (round(float(v), 3) if isinstance(v, (float, np.floating)) else int(v)) for k, v in self.__dict__.items()}


def frame_color(rgb: np.ndarray) -> np.ndarray | None:
    """The water frame's color: the dominant color of the picture's outer
    ring, if one color clearly dominates it."""
    h, w = rgb.shape[:2]
    k = max(3, min(h, w) // 40)
    ring = np.concatenate([
        rgb[BORDER:k, BORDER:-BORDER].reshape(-1, 3), rgb[-k:-BORDER, BORDER:-BORDER].reshape(-1, 3),
        rgb[BORDER:-BORDER, BORDER:k].reshape(-1, 3), rgb[BORDER:-BORDER, -k:-BORDER].reshape(-1, 3),
    ]).astype(np.float32)
    med = np.median(ring, axis=0)
    close = np.sqrt(((ring - med) ** 2).sum(1)) < 60
    return med if close.mean() > 0.6 else None


def water_mask(rgb: np.ndarray) -> np.ndarray:
    """Water: the frame's color when the picture has a frame, else Jeroo blue."""
    fc = frame_color(rgb)
    if fc is not None:
        return np.sqrt(((rgb[..., :3].astype(np.float32) - fc) ** 2).sum(-1)) < 70
    r, g, b = (rgb[..., i].astype(np.int16) for i in range(3))
    return (b > 150) & (r < 100) & (g < 100)


def net_mask(rgb: np.ndarray) -> np.ndarray:
    """Cells drawn as nets: mostly red-and-white checks. A 7x7 box blur of
    "red" makes the checks one blob that fills the cell."""
    r, g, b = (rgb[..., i].astype(np.int16) for i in range(3))
    red = ((r > g + 60) & (r > b + 50)).astype(np.float32)
    k = 7
    pad = np.pad(red, k // 2, mode="edge")
    c = pad.cumsum(0).cumsum(1)
    c = np.pad(c, ((1, 0), (1, 0)))
    box = (c[k:, k:] - c[:-k, k:] - c[k:, :-k] + c[:-k, :-k]) / (k * k)
    return box > 0.3


def _changes(mask: np.ndarray, axis: int) -> np.ndarray:
    """Positions (pixel edges) where the mask flips along an axis."""
    d = np.diff(mask.astype(np.int8), axis=axis) != 0
    pos = np.nonzero(d)[axis].astype(np.float64) + 1.0
    n = mask.shape[axis]
    return pos[(pos > BORDER) & (pos < n - BORDER)]


def _land_extent(water: np.ndarray, axis: int) -> int:
    land = (~water)[BORDER:-BORDER, BORDER:-BORDER].mean(axis=axis)
    idx = np.nonzero(land > 0.3)[0]
    return int(idx[-1] - idx[0] + 1) if len(idx) else 0


def _alignment(pos: np.ndarray, pitch: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """R and phase (offset in px) of positions against combs of each pitch.
    Positions are whole pixels, so they are counted first."""
    vals, counts = np.unique(pos, return_counts=True)
    ang = 2 * np.pi * vals[None, :] / pitch[:, None]
    z = (np.exp(1j * ang) * counts[None, :]).sum(axis=1) / counts.sum()
    off = (np.angle(z) / (2 * np.pi)) % 1.0 * pitch
    return np.abs(z), off


def _autocorr(gray: np.ndarray, axis: int) -> np.ndarray:
    x = gray.astype(np.float64)
    x = x - x.mean(axis=axis, keepdims=True)
    n = x.shape[axis]
    f = np.fft.rfft(x, n=2 * n, axis=axis)
    ac = np.fft.irfft(f * np.conj(f), axis=axis).take(range(n), axis=axis).mean(axis=1 - axis)
    return ac / ac[0] if ac[0] > 0 else np.zeros(n)


def _ac_at(ac: np.ndarray, p: float) -> float:
    i = int(np.floor(p))
    if i + 1 >= len(ac):
        return 0.0
    t = p - i
    return float(max(ac[i] * (1 - t) + ac[i + 1] * t, ac[int(round(p))]))


def find_lattice(rgb: np.ndarray) -> Lattice:
    rgb = rgb[..., :3]
    h, w = rgb.shape[:2]
    water = water_mask(rgb)
    nets = net_mask(rgb)
    xs = np.concatenate([_changes(water, 1), _changes(nets, 1)])
    ys = np.concatenate([_changes(water, 0), _changes(nets, 0)])
    if len(xs) < 4 or len(ys) < 4:
        raise ValueError("no tile edges found: is this an island picture?")
    # An island is at most 24 cells across.
    min_p = min(_land_extent(water, 0), _land_extent(water, 1)) / 24.5
    pitches = np.arange(MIN_PITCH, min(MAX_PITCH, min(h, w) / 4), 0.02)
    rx, offx = _alignment(xs, pitches)
    ry, offy = _alignment(ys, pitches)
    r = np.minimum(rx, ry)
    # Local maxima of the alignment that are close to the best, smallest
    # first; divisors of the true pitch align as well, so the island-size
    # bound and then texture repetition pick between them.
    best = r.max()
    peaks = [i for i in range(1, len(r) - 1) if r[i] >= r[i - 1] and r[i] >= r[i + 1] and r[i] >= 0.8 * best]
    ok = [i for i in peaks if pitches[i] >= min_p] or peaks
    gray = rgb.mean(axis=2)
    acx, acy = _autocorr(gray, 1), _autocorr(gray, 0)
    chosen = ok[0] if ok else int(np.argmax(r))
    # Prefer a pitch whose texture repeats, unless it is the island bound
    # that already decided (smallest candidate within 25% of the bound).
    if ok and pitches[ok[0]] > 1.25 * min_p:
        for i in ok:
            if min(_ac_at(acx, pitches[i]), _ac_at(acy, pitches[i])) >= 0.35:
                chosen = i
                break
    p = float(pitches[chosen])
    ox, oy = float(offx[chosen]), float(offy[chosen])
    # Start at the first cell that is at least 60% inside the image.
    ox = ox % p
    oy = oy % p
    if ox > 0.4 * p:
        ox -= p
    if oy > 0.4 * p:
        oy -= p
    cols = int(np.floor((w - ox) / p + 0.4))
    rows = int(np.floor((h - oy) / p + 0.4))
    return Lattice(p, ox, oy, cols, rows, round(float(r[chosen]), 3))
