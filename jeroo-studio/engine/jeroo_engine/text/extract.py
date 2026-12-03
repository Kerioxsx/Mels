"""PDF page text: native text from PyMuPDF, OCR for scanned pages.

A page counts as scanned when it has under ~40 characters of real text but
an image that covers a large part of the page. Such pages are rendered at
300 dpi and read with RapidOCR (imported lazily; when it is not installed
the page is flagged instead of failing).
"""

from __future__ import annotations

import re
from dataclasses import asdict, dataclass, field

from .normalize import clean_line

SCANNED_MAX_CHARS = 40
SCANNED_MIN_IMAGE_AREA = 0.25  # fraction of the page
OCR_DPI = 300


@dataclass
class PageText:
    page: int  # 1-based
    text: str
    source: str  # "native" | "ocr" | "none"
    confidence: float = 1.0
    notes: list[str] = field(default_factory=list)

    def to_json(self) -> dict:
        return asdict(self)


def _open(data: bytes):
    try:
        import pymupdf  # type: ignore
    except ImportError:  # older wheels only ship the fitz name
        import fitz as pymupdf  # type: ignore
    return pymupdf.open(stream=data, filetype="pdf")


def _native(page) -> str:
    """Text in reading order: blocks sorted top-to-bottom, left-to-right."""
    d = page.get_text("dict")
    blocks = [b for b in d.get("blocks", []) if b.get("type") == 0]
    blocks.sort(key=lambda b: (round(b["bbox"][1], 1), b["bbox"][0]))
    lines: list[str] = []
    for b in blocks:
        for ln in b.get("lines", []):
            lines.append("".join(s.get("text", "") for s in ln.get("spans", [])))
        lines.append("")
    return "\n".join(lines)


def _image_fraction(page) -> float:
    area = page.rect.width * page.rect.height or 1.0
    best = 0.0
    for info in page.get_image_info():
        x0, y0, x1, y1 = info["bbox"]
        best = max(best, (x1 - x0) * (y1 - y0) / area)
    return best


def real_chars(text: str) -> int:
    return len(re.sub(r"\s", "", clean_line(text)))


_ocr_engine = None


def _ocr(page) -> tuple[str, float]:
    global _ocr_engine
    if _ocr_engine is None:
        from rapidocr_onnxruntime import RapidOCR  # type: ignore

        _ocr_engine = RapidOCR()
    import numpy as np  # type: ignore

    pix = page.get_pixmap(dpi=OCR_DPI)
    img = np.frombuffer(pix.samples, dtype=np.uint8).reshape(pix.height, pix.width, pix.n)
    if pix.n == 4:
        img = img[:, :, :3]
    result, _ = _ocr_engine(img)
    if not result:
        return "", 0.0
    # result: [[box, text, score], ...]; order by line (top y) then x.
    rows = sorted(result, key=lambda r: (round(min(p[1] for p in r[0]) / 20), min(p[0] for p in r[0])))
    text = "\n".join(r[1] for r in rows)
    conf = sum(float(r[2]) for r in rows) / len(rows)
    return text, conf


def pages_text(data: bytes, ocr: bool = True) -> list[PageText]:
    doc = _open(data)
    out: list[PageText] = []
    for page in doc:
        text = _native(page)
        pno = page.number + 1
        if real_chars(text) >= SCANNED_MAX_CHARS or _image_fraction(page) < SCANNED_MIN_IMAGE_AREA:
            out.append(PageText(pno, text, "native"))
            continue
        if not ocr:
            out.append(PageText(pno, text, "native", 1.0, ["looks scanned; OCR is off"]))
            continue
        try:
            otext, conf = _ocr(page)
        except ImportError:
            out.append(PageText(pno, text, "none", 0.0, ["looks scanned, but OCR is not installed (rapidocr-onnxruntime)"]))
            continue
        out.append(PageText(pno, otext, "ocr", round(conf, 3)))
    return out
