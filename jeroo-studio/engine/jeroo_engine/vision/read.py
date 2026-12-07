"""Read the island pictures of a lab PDF.

1. Figures: embedded images that are roughly square and large enough. On
   each row of the page the left picture is the Starting island and the
   right one the Ending island (captions, when present, confirm it).
2. Grid: `grid.find_lattice`.
3. Each Starting picture is aligned to every .jev of the assignment; the
   map that fits best is its map (`tiles.align`). Tile looks are learned
   from it (`tiles.calibrate`); Jeroos are the cells that fit no tile.
4. The paired Ending picture is aligned to the same map and classified
   with the same learned looks.
5. Without a map, or when the user teaches, the user's examples are used.
"""

from __future__ import annotations

import base64
from dataclasses import dataclass

import numpy as np

from . import tiles as T
from .grid import Lattice, find_lattice

MIN_SIDE_PT = 90  # smallest figure considered (points)
LOW_CONF = 0.35


@dataclass
class Fig:
    page: int
    index: int  # order on the page
    xref: int
    bbox: tuple[float, float, float, float]
    role: str  # "start" | "end" | "unknown"
    caption: str
    rgb: np.ndarray


def _open(data: bytes):
    try:
        import pymupdf  # type: ignore
    except ImportError:
        import fitz as pymupdf  # type: ignore
    return pymupdf, pymupdf.open(stream=data, filetype="pdf")


def _rgb(pymupdf, doc, xref: int) -> np.ndarray:
    pix = pymupdf.Pixmap(doc, xref)
    if pix.alpha:
        pix = pymupdf.Pixmap(pix, 0)
    if pix.n != 3:
        pix = pymupdf.Pixmap(pymupdf.csRGB, pix)
    return np.frombuffer(pix.samples, np.uint8).reshape(pix.h, pix.w, pix.n)[:, :, :3].copy()


def find_figures(data: bytes) -> list[Fig]:
    pymupdf, doc = _open(data)
    figs: list[Fig] = []
    for page in doc:
        imgs = []
        for info in page.get_image_info(xrefs=True):
            x0, y0, x1, y1 = info["bbox"]
            w, h = x1 - x0, y1 - y0
            if info.get("xref", 0) <= 0 or min(w, h) < MIN_SIDE_PT or not (0.8 < w / h < 1.25):
                continue
            imgs.append((y0, x0, info))
        imgs.sort(key=lambda t: (round(t[0] / 20), t[1]))
        # Captions: short text lines mentioning "island".
        caps = []
        for b in page.get_text("dict")["blocks"]:
            for ln in b.get("lines", []):
                t = "".join(s["text"] for s in ln["spans"]).replace("​", "").strip()
                if len(t) < 60 and any(w in t.lower() for w in CAPTION_WORDS):
                    caps.append((ln["bbox"], t))
        rows: list[list] = []
        for y0, x0, info in imgs:
            if rows and abs(rows[-1][0][0] - y0) < 20:
                rows[-1].append((y0, x0, info))
            else:
                rows.append([(y0, x0, info)])
        idx = 0
        for row in rows:
            for k, (y0, x0, info) in enumerate(row):
                bbox = tuple(info["bbox"])
                cap = _caption(caps, bbox)
                low = cap.lower()
                role = _role(low) or ("start" if k == 0 and len(row) == 2 else "end" if k == 1 else "unknown")
                figs.append(Fig(page.number + 1, idx, info["xref"], bbox, role, cap, _rgb(pymupdf, doc, info["xref"])))
                idx += 1
        _stacked_pairs([f for f in figs if f.page == page.number + 1])
    return figs


# Caption lines worth reading near a picture ("Starting Screen", "Island 2",
# "Ending position", ...).
CAPTION_WORDS = ("island", "screen", "start", "begin", "before", "end", "final", "finish", "after", "goal")


def _role(caption: str) -> str | None:
    """Start or end from a caption, if it says."""
    if any(w in caption for w in ("start", "begin", "before", "initial")):
        return "start"
    if any(w in caption for w in ("end", "final", "finish", "after", "goal")):
        return "end"
    return None


def _overlap_x(a, b) -> float:
    return min(a[2], b[2]) - max(a[0], b[0])


def _stacked_pairs(page_figs: list) -> None:
    """Two uncaptioned pictures one above the other: the upper one is the
    start, the lower one the end."""
    unknown = [f for f in page_figs if f.role == "unknown"]
    for top in unknown:
        if top.role != "unknown":
            continue
        below = [f for f in unknown if f is not top and f.role == "unknown" and f.bbox[1] > top.bbox[3] - 5
                 and _overlap_x(top.bbox, f.bbox) > 0.5 * (top.bbox[2] - top.bbox[0])]
        if below:
            low = min(below, key=lambda f: f.bbox[1])
            top.role, low.role = "start", "end"


def _end_for(s, figs: list, lats: dict):
    """The ending picture of a start: beside it on the right, else just below."""
    same = [f for f in figs if f.page == s.page and f.role == "end" and (f.index, f.page) in lats]
    right = [f for f in same if abs(f.bbox[1] - s.bbox[1]) < 20 and f.bbox[0] > s.bbox[0]]
    if right:
        return min(right, key=lambda f: f.bbox[0])
    w = s.bbox[2] - s.bbox[0]
    below = [f for f in same if f.bbox[1] > s.bbox[3] - 5 and _overlap_x(s.bbox, f.bbox) > 0.5 * w]
    return min(below, key=lambda f: f.bbox[1]) if below else None


def _caption(caps, bbox) -> str:
    """Nearest caption above (or just below) a figure that overlaps it horizontally."""
    x0, y0, x1, y1 = bbox
    best, best_d = "", 1e9
    for (cx0, cy0, cx1, cy1), t in caps:
        if cx1 < x0 - 10 or cx0 > x1 + 10:
            continue
        d = y0 - cy1 if cy1 <= y0 + 5 else cy0 - y1 + 40
        if 0 <= d < 60 and d < best_d:
            best, best_d = t, d
    return best


def _png(rgb: np.ndarray) -> str:
    try:
        import pymupdf  # type: ignore
    except ImportError:
        import fitz as pymupdf  # type: ignore
    h, w = rgb.shape[:2]
    pix = pymupdf.Pixmap(pymupdf.csRGB, w, h, np.ascontiguousarray(rgb).tobytes(), False)
    return base64.b64encode(pix.tobytes("png")).decode()


def _default_model(rgb: np.ndarray, lat: Lattice, feats: np.ndarray) -> T.Model:
    """Cold start without a map: color rules for the common Jeroo look
    (blue water, red nets, yellow flowers, green ground). Low confidence;
    the user is asked to teach or correct."""
    m = T.Model(source="seed")
    for r in range(lat.rows):
        for c in range(lat.cols):
            px = T.cell_pixels(rgb, lat, r, c, 0.12).reshape(-1, 3).astype(int)
            R, G, B = px[:, 0], px[:, 1], px[:, 2]
            water = ((B > 150) & (R < 100) & (G < 130)).mean()
            red = ((R > G + 60) & (R > B + 50)).mean()
            yellow = ((R > 170) & (G > 140) & (B < 110)).mean()
            if water > 0.8:
                k = "water"
            elif red > 0.35:
                k = "net"
            elif yellow > 0.08:
                k = "flower"
            elif water > 0.08 or ((R > 170) & (G > 170) & (B > 170)).mean() > 0.15:
                m.jeroo.append(feats[r, c])
                continue
            else:
                k = "clear"
            m.add(T.CLASSES.index(k), feats[r, c])
    return m


def _background(rgb: np.ndarray, lat: Lattice, cls: np.ndarray) -> np.ndarray:
    for r in range(lat.rows):
        for c in range(lat.cols):
            if cls[r, c] == T.CLASSES.index("clear"):
                return T.cell_pixels(rgb, lat, r, c)
    return np.full((4, 4, 3), 60, np.uint8)


def _grid_out(fig: Fig, lat: Lattice, al: T.Alignment, cls: np.ndarray, conf: np.ndarray, base_rows: list[str] | None, taught: dict, sprites: list | None = None) -> dict:
    """24x24 result in map coordinates."""
    rows, jeroos, cconf, uncertain = [], [], [], []
    bg = _background(fig.rgb, lat, cls)
    for mr in range(T.SIZE):
        line, crow = [], []
        for mc in range(T.SIZE):
            r, c = mr + al.dr, mc + al.dc
            if not (0 <= r < lat.rows and 0 <= c < lat.cols):
                line.append("?")
                crow.append(0.0)
                uncertain.append([mr, mc])
                continue
            k = int(cls[r, c])
            p = float(conf[r, c])
            t = taught.get((r, c))
            if t is not None and t.startswith("jeroo"):
                k = -1
            if k == -1:
                cpx = T.cell_pixels(fig.rgb, lat, r, c)
                d, dconf = T.sprite_dir(cpx, sprites) if sprites else T.arrow_dir(cpx, bg)
                if t and "_" in t:
                    d, dconf = {"N": "NORTH", "E": "EAST", "S": "SOUTH", "W": "WEST"}[t.split("_")[1][0]], 1.0
                jeroos.append({"row": mr, "col": mc, "dir": d, "confidence": round(min(p, dconf) if t is None else 1.0, 3)})
                # Ground under a Jeroo cannot be seen; use the map's cell.
                line.append(base_rows[mr][mc] if base_rows else ".")
            else:
                line.append(T.CHAR[T.CLASSES[k]])
            crow.append(round(p, 2))
            if p < LOW_CONF:
                uncertain.append([mr, mc])
        rows.append("".join(line))
        cconf.append(crow)
    return {
        "page": fig.page,
        "index": fig.index,
        "role": fig.role,
        "caption": fig.caption,
        "bbox": [round(v, 1) for v in fig.bbox],
        "lattice": lat.to_json(),
        "align": al.to_json(),
        "rows": rows,
        "jeroos": jeroos,
        "confidence": cconf,
        "uncertain": uncertain,
    }


def read_figures(data: bytes, maps: dict[str, str], examples: list[dict] | None = None, images: bool = True) -> dict:
    """All island pictures of a PDF, read and aligned. `maps` is
    {file name: .jev text}; `examples` are taught cells
    [{page, index, r, c, cls}] in picture-lattice coordinates (cls is a tile
    class, or "jeroo_N" / "jeroo_E" / ...)."""
    from ..sim.island import parse_jev  # local import keeps vision optional

    figs = find_figures(data)
    labels: dict[str, tuple[np.ndarray, list[str]]] = {}
    for name, text in maps.items():
        try:
            isl = parse_jev(text)
        except Exception:
            continue
        rows = _rows_of(isl)
        labels[name] = (T.map_labels(rows), rows)
    taught_by_fig: dict[int, dict] = {}
    for e in examples or []:
        taught_by_fig.setdefault((int(e.get("page", 1)), int(e["index"])), {})[(int(e["r"]), int(e["c"]))] = str(e["cls"])

    lats, feats = {}, {}
    out_figs: list[dict] = []
    notes: list[str] = []
    for f in figs:
        try:
            lats[f.index, f.page] = find_lattice(f.rgb)
            feats[f.index, f.page] = T.features(f.rgb, lats[f.index, f.page])
        except ValueError as e:
            notes.append(f"page {f.page} picture {f.index + 1}: {e}")

    # Pair each start with the end picture on its right (same row).
    starts = [f for f in figs if f.role == "start" and (f.index, f.page) in lats]
    used_maps: dict[str, float] = {}
    plan = []
    for s in starts:
        fs = feats[s.index, s.page]
        best = None
        for name, (lab, rows) in labels.items():
            al = T.align(fs, lab)
            if best is None or al.score < best[1].score:
                best = (name, al, lab, rows)
        end = _end_for(s, figs, lats)
        plan.append((s, end, best))
        if best:
            used_maps[best[0]] = min(used_maps.get(best[0], 9), best[1].score)

    done = set()
    for s, end, best in plan:
        group = [s] + ([end] if end is not None and (end.index, end.page) in lats else [])
        model = None
        map_name, base_rows, lab = None, None, None
        if best:
            map_name, al0, lab, base_rows = best
            model, _ = T.calibrate(feats[s.index, s.page], lab, al0)
        sk = (s.index, s.page)
        m = model or _default_model(s.rgb, lats[sk], feats[sk])
        # Examples taught on either picture of the pair count for both.
        for g in group:
            gl, gf = lats[g.index, g.page], feats[g.index, g.page]
            for (r, c), cls in taught_by_fig.get((g.page, g.index), {}).items():
                if 0 <= r < gl.rows and 0 <= c < gl.cols:
                    m.teach(-1 if cls.startswith("jeroo") else T.CLASSES.index(cls), gf[r, c])
        sprites = _sprites(figs, lats, taught_by_fig)
        for f in group:
            key = (f.index, f.page)
            lat, fe = lats[key], feats[key]
            taught = taught_by_fig.get((f.page, f.index), {})
            al = T.align(fe, lab) if lab is not None else _frame_alignment(lat)
            cls_, conf, _ = m.classify(fe, adapt=model is not None)
            for (r, c), cls in taught.items():
                if 0 <= r < lat.rows and 0 <= c < lat.cols:
                    cls_[r, c] = -1 if cls.startswith("jeroo") else T.CLASSES.index(cls)
                    conf[r, c] = 1.0
            o = _grid_out(f, lat, al, cls_, conf, base_rows, taught, sprites)
            o["map"] = map_name
            o["calibrated"] = model is not None
            if images:
                o["image"] = _png(f.rgb)
            out_figs.append(o)
            done.add(key)
    # Pictures that are not part of a start/end pair.
    for f in figs:
        key = (f.index, f.page)
        if key in done or key not in lats:
            continue
        lat, fe = lats[key], feats[key]
        m = _default_model(f.rgb, lat, fe)
        for (r, c), cls in taught_by_fig.get((f.page, f.index), {}).items():
            if 0 <= r < lat.rows and 0 <= c < lat.cols:
                m.teach(-1 if cls.startswith("jeroo") else T.CLASSES.index(cls), fe[r, c])
        cls_, conf, _ = m.classify(fe) if m.ready() else (np.zeros(fe.shape[:2], np.int8), np.zeros(fe.shape[:2], np.float32), None)
        o = _grid_out(f, lat, _frame_alignment(lat), cls_, conf * 0.5, None, taught_by_fig.get((f.page, f.index), {}))
        o["map"] = None
        o["calibrated"] = False
        if images:
            o["image"] = _png(f.rgb)
        out_figs.append(o)
    out_figs.sort(key=lambda o: (o["page"], o["index"]))
    return {"figures": out_figs, "notes": notes}


def _sprites(figs: list[Fig], lats: dict, taught_by_fig: dict) -> list:
    """Every taught Jeroo with a direction, as (dir, cell pixels)."""
    out = []
    for f in figs:
        lat = lats.get((f.index, f.page))
        if lat is None:
            continue
        for (r, c), cls in taught_by_fig.get((f.page, f.index), {}).items():
            if cls.startswith("jeroo_") and 0 <= r < lat.rows and 0 <= c < lat.cols:
                d = {"N": "NORTH", "E": "EAST", "S": "SOUTH", "W": "WEST"}[cls.split("_")[1][0]]
                out.append((d, T.cell_pixels(f.rgb, lat, r, c)))
    return out


def _frame_alignment(lat: Lattice) -> T.Alignment:
    """Without a map: assume a one-cell frame when the lattice is 26 wide."""
    dr = 1 if lat.rows >= 26 else 0
    dc = 1 if lat.cols >= 26 else 0
    return T.Alignment(dr, dc, 0.0, 0.0, True)


def _rows_of(isl) -> list[str]:
    if hasattr(isl, "rows"):
        r = isl.rows() if callable(isl.rows) else isl.rows
        return list(r)
    raise TypeError("unexpected island type")
