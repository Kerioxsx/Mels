"""Entry point: `python -m jeroo_engine` runs the JSON-RPC loop on stdio."""

from __future__ import annotations

import sys

from . import __version__
from .rpc import INTERNAL_ERROR, INVALID_PARAMS, RpcError, serve

# Capabilities grow milestone by milestone; the UI reads this list.
CAPABILITIES: list[str] = ["ping", "sim.run", "rules.extract", "pdf.text", "pdf.rules", "vision.read", "pdf.page"]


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


def _pdf_data(params: dict) -> bytes:
    import base64

    data = params.get("data")
    if not isinstance(data, str):
        raise RpcError(INVALID_PARAMS, "needs base64 string param `data`")
    try:
        return base64.b64decode(data, validate=True)
    except ValueError as e:
        raise RpcError(INVALID_PARAMS, f"`data` is not base64: {e}") from None


def _pages(params: dict) -> list:
    from .text.extract import pages_text

    try:
        return pages_text(_pdf_data(params), bool(params.get("ocr", True)))
    except ImportError as e:
        raise RpcError(INTERNAL_ERROR, f"PDF support is not installed ({e.name}); install the engine's [pdf] extra") from None
    except RpcError:
        raise
    except Exception as e:  # corrupt or encrypted PDF
        raise RpcError(INVALID_PARAMS, f"cannot read PDF: {e}") from None


def pdf_text(params: dict) -> dict:
    return {"pages": [p.to_json() for p in _pages(params)]}


def rules_extract(params: dict) -> dict:
    from .text.rules import extract

    pages = params.get("pages")
    if pages is None and isinstance(params.get("text"), str):
        pages = [params["text"]]
    if not isinstance(pages, list) or not all(isinstance(p, str) for p in pages):
        raise RpcError(INVALID_PARAMS, "rules.extract needs `text` (string) or `pages` (list of strings)")
    return extract(pages)


def pdf_rules(params: dict) -> dict:
    """Text and rules of one PDF in a single call (used on import)."""
    from .text.rules import extract

    pages = _pages(params)
    out = extract([p.text for p in pages])
    out["pages"] = [{"page": p.page, "source": p.source, "confidence": p.confidence, "notes": p.notes} for p in pages]
    return out


def vision_read(params: dict) -> dict:
    """Island pictures of a PDF, read, aligned to the given maps, with
    taught examples applied. See docs/IPC.md."""
    maps = params.get("maps", {})
    examples = params.get("examples", [])
    if not isinstance(maps, dict) or not all(isinstance(v, str) for v in maps.values()):
        raise RpcError(INVALID_PARAMS, "`maps` must be {file name: .jev text}")
    if not isinstance(examples, list):
        raise RpcError(INVALID_PARAMS, "`examples` must be a list")
    data = _pdf_data(params)
    try:
        from .vision.read import read_figures
    except ImportError as e:
        raise RpcError(INTERNAL_ERROR, f"picture reading needs {e.name}; install the engine's [pdf] extra") from None
    try:
        return read_figures(data, maps, examples, bool(params.get("images", True)))
    except ImportError as e:
        raise RpcError(INTERNAL_ERROR, f"picture reading needs {e.name}; install the engine's [pdf] extra") from None
    except (KeyError, ValueError, TypeError) as e:
        raise RpcError(INVALID_PARAMS, f"bad example or PDF: {e}") from None


def pdf_page(params: dict) -> dict:
    """One page as a PNG plus its text lines with boxes, for the review
    view (rule sentences are highlighted where they appear)."""
    from .text.page import render_page

    page = params.get("page", 1)
    if not isinstance(page, int) or page < 1:
        raise RpcError(INVALID_PARAMS, "`page` must be a page number from 1")
    try:
        return render_page(_pdf_data(params), page, float(params.get("dpi", 110)))
    except ImportError as e:
        raise RpcError(INTERNAL_ERROR, f"PDF support is not installed ({e.name}); install the engine's [pdf] extra") from None
    except IndexError:
        raise RpcError(INVALID_PARAMS, f"the PDF has no page {page}") from None
    except RpcError:
        raise
    except Exception as e:
        raise RpcError(INVALID_PARAMS, f"cannot read PDF: {e}") from None


METHODS = {
    "engine.ping": ping,
    "sim.run": sim_run,
    "pdf.text": pdf_text,
    "rules.extract": rules_extract,
    "pdf.rules": pdf_rules,
    "vision.read": vision_read,
    "pdf.page": pdf_page,
}


def main() -> None:
    # Line-buffered UTF-8 regardless of the Windows console code page.
    sys.stdin.reconfigure(encoding="utf-8")
    sys.stdout.reconfigure(encoding="utf-8", newline="\n")
    serve(METHODS)


if __name__ == "__main__":
    main()
