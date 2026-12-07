import base64
import json

import pytest

pymupdf = pytest.importorskip("pymupdf")

from jeroo_engine.__main__ import METHODS
from jeroo_engine.rpc import handle_line


def _pdf() -> bytes:
    doc = pymupdf.open()
    page = doc.new_page(width=300, height=200)
    page.insert_text((20, 40), "Use only one hop() in your code.", fontsize=11)
    page.insert_text((20, 80), "Second line", fontsize=11)
    doc.new_page()
    out = doc.tobytes()
    doc.close()
    return out


def call(method, params):
    return handle_line(json.dumps({"jsonrpc": "2.0", "id": 1, "method": method, "params": params}), METHODS)


def test_page_renders_with_text_lines():
    r = call("pdf.page", {"data": base64.b64encode(_pdf()).decode(), "page": 1, "dpi": 72})["result"]
    assert r["pages"] == 2 and r["width"] == 300 and r["height"] == 200
    assert r["scale"] == 1.0
    assert base64.b64decode(r["png"]).startswith(b"\x89PNG")
    texts = [l["text"] for l in r["lines"]]
    assert "Use only one hop() in your code." in texts
    x0, y0, x1, y1 = r["lines"][texts.index("Second line")]["bbox"]
    assert 15 < x0 < 25 and 60 < y0 < 85 and y1 > y0


def test_missing_page_is_a_param_error():
    r = call("pdf.page", {"data": base64.b64encode(_pdf()).decode(), "page": 9})
    assert r["error"]["code"] == -32602
