import io
import json
import subprocess
import sys
from pathlib import Path

from jeroo_engine.__main__ import METHODS
from jeroo_engine.rpc import handle_line, serve

ENGINE_DIR = Path(__file__).resolve().parents[1]


def call(obj):
    return handle_line(json.dumps(obj), METHODS)


def test_ping():
    r = call({"jsonrpc": "2.0", "id": 1, "method": "engine.ping"})
    assert r["id"] == 1
    from jeroo_engine import __version__
    assert r["result"]["version"] == __version__
    assert "ping" in r["result"]["capabilities"]


def test_errors():
    assert handle_line("{not json", METHODS)["error"]["code"] == -32700
    assert call({"jsonrpc": "2.0", "id": 2, "method": "nope"})["error"]["code"] == -32601
    assert call({"id": 3, "method": "engine.ping"})["error"]["code"] == -32600
    assert call({"jsonrpc": "2.0", "id": 4, "method": "engine.ping", "params": [1]})["error"]["code"] == -32602


def test_notification_has_no_response():
    assert call({"jsonrpc": "2.0", "method": "engine.ping"}) is None


def test_serve_loop():
    out = io.StringIO()
    serve(METHODS, io.StringIO('{"jsonrpc":"2.0","id":7,"method":"engine.ping"}\n\n'), out)
    lines = out.getvalue().splitlines()
    assert len(lines) == 1 and json.loads(lines[0])["id"] == 7


def test_subprocess_roundtrip():
    p = subprocess.run(
        [sys.executable, "-m", "jeroo_engine"],
        input='{"jsonrpc":"2.0","id":1,"method":"engine.ping"}\n',
        capture_output=True, text=True, cwd=ENGINE_DIR, timeout=30,
    )
    assert p.returncode == 0, p.stderr
    assert json.loads(p.stdout)["result"]["capabilities"][:2] == ["ping", "sim.run"]


def test_sim_run():
    rows = "\n".join(["." * 24] * 24) + "\n"
    r = call({"jsonrpc": "2.0", "id": 9, "method": "sim.run", "params": {"code": "@@\nj = Jeroo()\nj.hop()\n", "map": rows}})
    res = r["result"]["result"]
    assert res["outcome"] == {"kind": "finished"}
    assert res["jeroos"][0]["col"] == 1
    assert "compile_error" in call({"jsonrpc": "2.0", "id": 10, "method": "sim.run", "params": {"code": "@@\nx.hop()\n", "map": rows}})["result"]
    assert call({"jsonrpc": "2.0", "id": 11, "method": "sim.run", "params": {"code": 1}})["error"]["code"] == -32602


def test_rules_rpc():
    r = call({"jsonrpc": "2.0", "id": 9, "method": "rules.extract", "params": {"text": "To get 90% credit\n●\nUse only one hop()\n"}})
    rule = r["result"]["rules"][0]
    assert (rule["kind"], rule["value"], rule["tier"], rule["confirmed"]) == ("max_uses", {"item": "hop()", "max": 1}, 90, False)
    bad = call({"jsonrpc": "2.0", "id": 10, "method": "rules.extract", "params": {"text": 3}})
    assert bad["error"]["code"] == -32602
    nb64 = call({"jsonrpc": "2.0", "id": 11, "method": "pdf.rules", "params": {"data": "!!"}})
    assert nb64["error"]["code"] == -32602


def test_pdf_rules_rpc():
    import base64

    try:
        import pymupdf
    except ImportError:
        import pytest

        pytest.skip("pymupdf not installed")
    doc = pymupdf.open()
    page = doc.new_page()
    page.insert_text((72, 72), "Island file Test.jev")
    page.insert_text((72, 100), "You may not use a while loop.")
    data = base64.b64encode(doc.tobytes()).decode()
    r = call({"jsonrpc": "2.0", "id": 12, "method": "pdf.rules", "params": {"data": data}})["result"]
    assert [x["kind"] for x in r["rules"]] == ["map_files", "ban_construct"]
    assert r["pages"][0]["source"] == "native"
