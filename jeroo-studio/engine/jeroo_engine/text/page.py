"""Render one PDF page for the review view: a PNG and the page's text
lines with their boxes in image pixels (scanned pages have no lines)."""

from __future__ import annotations

import base64

MAX_DPI = 200.0


def render_page(data: bytes, page: int, dpi: float = 110.0) -> dict:
    import pymupdf

    dpi = max(36.0, min(MAX_DPI, dpi))
    doc = pymupdf.open(stream=data, filetype="pdf")
    try:
        if page > doc.page_count:
            raise IndexError(page)
        pg = doc[page - 1]
        scale = dpi / 72.0
        pix = pg.get_pixmap(dpi=int(dpi))
        lines = []
        for block in pg.get_text("dict").get("blocks", []):
            for ln in block.get("lines", []):
                text = "".join(sp.get("text", "") for sp in ln.get("spans", [])).strip()
                if not text:
                    continue
                x0, y0, x1, y1 = ln["bbox"]
                lines.append({"text": text, "bbox": [round(v * scale, 1) for v in (x0, y0, x1, y1)]})
        return {
            "page": page,
            "pages": doc.page_count,
            "png": base64.b64encode(pix.tobytes("png")).decode(),
            "width": pix.width,
            "height": pix.height,
            # Pixels per PDF point: figure boxes (points) times this.
            "scale": scale,
            "lines": lines,
        }
    finally:
        doc.close()
