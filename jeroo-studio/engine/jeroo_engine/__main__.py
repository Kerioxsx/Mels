"""Entry point: `python -m jeroo_engine` runs the JSON-RPC loop on stdio."""

from __future__ import annotations

import sys

from . import __version__
from .rpc import serve

# Capabilities grow milestone by milestone; the UI reads this list.
CAPABILITIES: list[str] = ["ping"]


def ping(_params: dict) -> dict:
    return {"version": __version__, "capabilities": CAPABILITIES, "python": sys.version.split()[0]}


METHODS = {"engine.ping": ping}


def main() -> None:
    # Line-buffered UTF-8 regardless of the Windows console code page.
    sys.stdin.reconfigure(encoding="utf-8")
    sys.stdout.reconfigure(encoding="utf-8", newline="\n")
    serve(METHODS)


if __name__ == "__main__":
    main()
