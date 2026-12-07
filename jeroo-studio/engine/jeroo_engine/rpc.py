"""JSON-RPC 2.0 over newline-delimited JSON on stdin/stdout.

One request object per line in, one response object per line out.
Notifications (no "id") get no response. stdout carries protocol only;
diagnostics go to stderr.
"""

from __future__ import annotations

import json
import sys
from typing import Any, Callable, TextIO

PARSE_ERROR = -32700
INVALID_REQUEST = -32600
METHOD_NOT_FOUND = -32601
INVALID_PARAMS = -32602
INTERNAL_ERROR = -32603

Handler = Callable[[dict[str, Any]], Any]


class RpcError(Exception):
    def __init__(self, code: int, message: str, data: Any = None) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.data = data


def _error(id_: Any, code: int, message: str, data: Any = None) -> dict[str, Any]:
    err: dict[str, Any] = {"code": code, "message": message}
    if data is not None:
        err["data"] = data
    return {"jsonrpc": "2.0", "id": id_, "error": err}


def handle_line(line: str, methods: dict[str, Handler]) -> dict[str, Any] | None:
    """Process one line; return the response object, or None for notifications."""
    try:
        req = json.loads(line)
    except json.JSONDecodeError as e:
        return _error(None, PARSE_ERROR, f"parse error: {e.msg}")
    if not isinstance(req, dict) or req.get("jsonrpc") != "2.0" or not isinstance(req.get("method"), str):
        return _error(req.get("id") if isinstance(req, dict) else None, INVALID_REQUEST, "invalid request")
    id_ = req.get("id")
    is_notification = "id" not in req
    params = req.get("params", {})
    if params is None:
        params = {}
    if not isinstance(params, dict):
        return None if is_notification else _error(id_, INVALID_PARAMS, "params must be an object")
    fn = methods.get(req["method"])
    if fn is None:
        return None if is_notification else _error(id_, METHOD_NOT_FOUND, f"method not found: {req['method']}")
    try:
        result = fn(params)
    except RpcError as e:
        return None if is_notification else _error(id_, e.code, e.message, e.data)
    except Exception as e:  # noqa: BLE001 - report, never crash the loop
        print(f"internal error in {req['method']}: {e!r}", file=sys.stderr)
        return None if is_notification else _error(id_, INTERNAL_ERROR, f"internal error: {e}")
    return None if is_notification else {"jsonrpc": "2.0", "id": id_, "result": result}


def serve(methods: dict[str, Handler], stdin: TextIO = sys.stdin, stdout: TextIO = sys.stdout) -> None:
    for line in stdin:
        line = line.strip()
        if not line:
            continue
        resp = handle_line(line, methods)
        if resp is not None:
            try:
                out = json.dumps(resp, separators=(",", ":"))
            except (TypeError, ValueError) as e:  # a handler returned something JSON can't hold
                print(f"unserializable reply: {e!r}", file=sys.stderr)
                out = json.dumps(_error(resp.get("id"), INTERNAL_ERROR, f"internal error: {e}"), separators=(",", ":"))
            stdout.write(out + "\n")
            stdout.flush()
