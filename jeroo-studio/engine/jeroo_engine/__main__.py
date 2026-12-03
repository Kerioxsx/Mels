"""Entry point: `python -m jeroo_engine` runs the JSON-RPC loop on stdio."""

from __future__ import annotations

import sys

from . import __version__
from .rpc import INVALID_PARAMS, RpcError, serve

# Capabilities grow milestone by milestone; the UI reads this list.
CAPABILITIES: list[str] = ["ping", "sim.run"]


def ping(_params: dict) -> dict:
    return {"version": __version__, "capabilities": CAPABILITIES, "python": sys.version.split()[0]}


def sim_run(params: dict) -> dict:
    """Reference simulation for cross-checking. Same envelope as the Rust
    side: compile_error | map_error | result."""
    from .sim import simulate
    from .sim.run import DEFAULT_MAX_LINES

    code = params.get("code")
    map_text = params.get("map")
    if not isinstance(code, str) or not isinstance(map_text, str):
        raise RpcError(INVALID_PARAMS, "sim.run needs string params `code` and `map`")
    return simulate(code, map_text, int(params.get("max_lines", DEFAULT_MAX_LINES)), bool(params.get("trace", True)))


METHODS = {"engine.ping": ping, "sim.run": sim_run}


def main() -> None:
    # Line-buffered UTF-8 regardless of the Windows console code page.
    sys.stdin.reconfigure(encoding="utf-8")
    sys.stdout.reconfigure(encoding="utf-8", newline="\n")
    serve(METHODS)


if __name__ == "__main__":
    main()
