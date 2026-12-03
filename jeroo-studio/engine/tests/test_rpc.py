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
    assert r["result"]["version"] == "0.1.0"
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
    assert json.loads(p.stdout)["result"]["capabilities"] == ["ping"]
