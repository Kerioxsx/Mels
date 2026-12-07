"""Synthetic island pictures for vision tests (no course art involved).

`render` draws a 24x24 map plus Jeroos as tile sprites inside a one-cell
water frame, in a given palette, at a given cell size. Each tile class is
one sprite repeated, like the real renders. `lab_pdf` puts Starting and
Ending pictures with captions on a PDF page.
"""

from __future__ import annotations

import random

import numpy as np

COURSE = {
    "water": (0, 4, 240), "ground": (40, 90, 40), "ground2": (70, 120, 60),
    "net": (230, 30, 30), "net2": (255, 255, 255), "flower": (240, 200, 30), "arrow": (20, 70, 235),
}
ODD = {
    "water": (120, 40, 160), "ground": (220, 200, 150), "ground2": (200, 180, 130),
    "net": (90, 90, 90), "net2": (200, 200, 200), "flower": (240, 120, 0), "arrow": (20, 20, 20),
}
DIRS = ("NORTH", "EAST", "SOUTH", "WEST")


def _ground(p: int, pal: dict) -> np.ndarray:
    rng = np.random.default_rng(7)
    t = np.where(rng.random((p, p)) < 0.35, 1, 0)[..., None]
    return np.where(t, np.array(pal["ground2"]), np.array(pal["ground"])).astype(np.uint8)


def _sprite(kind: str, p: int, pal: dict, d: str = "EAST") -> np.ndarray:
    if kind == "water":
        return np.full((p, p, 3), pal["water"], np.uint8)
    if kind == "net":
        y, x = np.mgrid[0:p, 0:p]
        lines = (x % 3 == 0) | (y % 3 == 0)
        return np.where(lines[..., None], np.array(pal["net2"]), np.array(pal["net"])).astype(np.uint8)
    s = _ground(p, pal)
    c = p // 2
    if kind == "flower":
        r = max(2, p // 4)
        y, x = np.mgrid[0:p, 0:p]
        petal = ((abs(x - c) <= r // 2) & (abs(y - c) <= r)) | ((abs(y - c) <= r // 2) & (abs(x - c) <= r))
        s[petal] = pal["flower"]
    if kind == "jeroo":
        # Arrow pointing east: a shaft and a triangular head; then rotate.
        a = np.zeros((p, p), bool)
        sh = max(1, p // 6)
        a[c - sh : c + sh + 1, 1 : p // 2 + 1] = True
        for i in range(p // 2, p - 1):
            half = int(round((p - 2 - i) * 0.9))
            a[max(0, c - half) : c + half + 1, i] = True
        k = DIRS.index(d) - 1  # quarter turns clockwise from EAST
        a = np.rot90(a, k=-k)
        s[a] = pal["arrow"]
    return s


def render(rows: list[str], jeroos: list[tuple[int, int, str]], pitch: int = 14, pal: dict = COURSE) -> np.ndarray:
    n = 26
    img = np.zeros((n * pitch, n * pitch, 3), np.uint8)
    names = {".": "clear", "N": "net", "W": "water", "F": "flower"}
    jmap = {(r, c): d for r, c, d in jeroos}
    for r in range(n):
        for c in range(n):
            mr, mc = r - 1, c - 1
            if 0 <= mr < 24 and 0 <= mc < 24:
                kind = "jeroo" if (mr, mc) in jmap else names[rows[mr][mc]]
                sp = _sprite(kind, pitch, pal, jmap.get((mr, mc), "EAST"))
            else:
                sp = _sprite("water", pitch, pal)
            img[r * pitch : (r + 1) * pitch, c * pitch : (c + 1) * pitch] = sp
    return img


def random_map(seed: int) -> list[str]:
    rnd = random.Random(seed)
    rows = []
    for r in range(24):
        line = []
        for c in range(24):
            x = rnd.random()
            line.append("N" if x < 0.2 else "F" if x < 0.32 else "W" if x < 0.36 else ".")
        rows.append("".join(line))
    return rows


def jev(rows: list[str]) -> str:
    return "\n".join(rows) + "\n"


def _pix(img: np.ndarray, jpeg: int | None):
    try:
        import pymupdf
    except ImportError:
        import fitz as pymupdf
    h, w = img.shape[:2]
    pix = pymupdf.Pixmap(pymupdf.csRGB, w, h, np.ascontiguousarray(img).tobytes(), False)
    return pix.tobytes("jpg", jpg_quality=jpeg) if jpeg else pix.tobytes("png")


def lab_pdf(pairs: list[tuple[np.ndarray, np.ndarray]], jpeg: int | None = 90) -> bytes:
    """One page per (start, end) pair, captioned like the course sheets."""
    try:
        import pymupdf
    except ImportError:
        import fitz as pymupdf
    doc = pymupdf.open()
    for start, end in pairs:
        page = doc.new_page()
        page.insert_text((50, 60), "Starting island")
        page.insert_text((320, 60), "Ending island")
        page.insert_image(pymupdf.Rect(43, 73, 302, 332), stream=_pix(start, jpeg))
        page.insert_image(pymupdf.Rect(313, 73, 572, 332), stream=_pix(end, jpeg))
    return doc.tobytes()


def stacked_pdf(start: np.ndarray, end: np.ndarray, captions: tuple[str, str] | None = ("Starting Screen - Example (No Points)", "Ending Screen - Example (No Points)"), jpeg: int | None = 90) -> bytes:
    """Start above end in one column, like the midterm challenge sheet, with
    a text box to the right. `captions=None` leaves the pictures unlabelled."""
    try:
        import pymupdf
    except ImportError:
        import fitz as pymupdf
    doc = pymupdf.open()
    page = doc.new_page(width=612, height=792)
    page.insert_text((40, 40), "Description: create two Jeroos in the locations shown below.")
    if captions:
        page.insert_text((45, 70), captions[0])
        page.insert_text((45, 412), captions[1])
    page.insert_image(pymupdf.Rect(40, 78, 360, 398), stream=_pix(start, jpeg))
    page.insert_image(pymupdf.Rect(40, 420, 360, 740), stream=_pix(end, jpeg))
    page.insert_text((380, 100), "Files Needed: KONG1.jev - KONG8.jev")
    page.insert_text((380, 130), "Grading: first island 70, first two islands 75")
    return doc.tobytes()
