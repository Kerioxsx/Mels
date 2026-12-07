"""Build, preview and send an assist request.

`build()` makes the exact request; `preview()` shows it without image
bytes; `send()` calls the Anthropic API (or the mock provider when
JEROO_LLM_MOCK names a file of canned answers, for tests). The API key
comes in as an argument for one call and is never stored or logged."""

from __future__ import annotations

import base64
import hashlib
import json
import os
from typing import Any, Callable

from . import prompts
from .schemas import SCHEMAS

DEFAULT_MODEL = "claude-opus-5-5"
MAX_TOKENS = 16000


class AssistError(RuntimeError):
    pass


def _image(png_b64: str) -> dict:
    return {"type": "image", "source": {"type": "base64", "media_type": "image/png", "data": png_b64}}


def build(task: str, model: str, *, pages: list[dict] | None = None, images: dict[int, str] | None = None,
          map_name: str = "", map_text: str = "", page: int = 0, rules: list[str] | None = None,
          problems: list[str] | None = None, code: str = "") -> dict:
    """The request body (minus credentials). `pages` are {page, text} of
    the pages chosen to send; `images` maps page number to PNG base64."""
    images = images or {}
    content: list[dict] = []
    if task == "rules":
        if not pages:
            raise AssistError("no page text to send")
        for p in pages:
            if p["page"] in images:
                content.append(_image(images[p["page"]]))
            content.append({"type": "text", "text": f"--- page {p['page']} ---\n{p['text'].strip()}"})
        content.append({"type": "text", "text": prompts.RULES_TASK})
    elif task == "figure":
        if page not in images:
            raise AssistError("no page image to send")
        content.append(_image(images[page]))
        content.append({"type": "text", "text": prompts.FIGURE_TASK.format(page=page, map=map_name, map_text=map_text.strip())})
    elif task == "explain":
        content.append({"type": "text", "text": prompts.EXPLAIN_TASK.format(
            rules="\n".join(f"- {r}" for r in rules or []) or "- (none)",
            problems="\n".join(f"- {p}" for p in problems or []) or "- (none)",
            code=code.strip() or "(none)",
        )})
    else:
        raise AssistError(f"unknown task {task!r}")
    return {
        "model": model or DEFAULT_MODEL,
        "max_tokens": MAX_TOKENS,
        "system": prompts.SYSTEM,
        "messages": [{"role": "user", "content": content}],
        "output_config": {"effort": "medium", "format": {"type": "json_schema", "schema": SCHEMAS[task]}},
    }


def digest(req: dict) -> str:
    """Fingerprint of the exact request; the user confirms this one."""
    return hashlib.sha256(json.dumps(req, sort_keys=True).encode()).hexdigest()[:16]


def preview(req: dict) -> dict:
    """What will be sent, readable: text in full, images as page + size."""
    parts = []
    size = 0
    for b in req["messages"][0]["content"]:
        if b["type"] == "text":
            parts.append({"type": "text", "text": b["text"]})
            size += len(b["text"].encode())
        else:
            n = len(base64.b64decode(b["source"]["data"]))
            parts.append({"type": "image", "bytes": n})
            size += n
    return {
        "model": req["model"],
        "system": req["system"],
        "parts": parts,
        "bytes": size + len(req["system"].encode()),
        "digest": digest(req),
        "destination": "api.anthropic.com",
    }


def _mock(task: str) -> dict:
    path = os.environ.get("JEROO_LLM_MOCK", "")
    with open(path, encoding="utf-8") as f:
        canned = json.load(f)
    if task not in canned:
        raise AssistError(f"mock has no answer for {task}")
    ans = canned[task]
    if isinstance(ans, dict) and ans.get("error"):
        raise AssistError(ans["error"])
    return ans


def _call_api(req: dict, key: str) -> dict:
    try:
        import anthropic
    except ImportError as e:
        raise AssistError("the model assist needs the `anthropic` package; install the engine's [llm] extra") from e
    client = anthropic.Anthropic(api_key=key, timeout=180.0)
    try:
        resp = client.beta.messages.create(
            **req,
            betas=["server-side-fallback-2026-07-01"],
            fallbacks="default",
        )
    except anthropic.AuthenticationError:
        raise AssistError("the API key was not accepted") from None
    except anthropic.PermissionDeniedError:
        raise AssistError("the API key may not use this model") from None
    except anthropic.RateLimitError:
        raise AssistError("the API is busy or the key's limit is reached; try again later") from None
    except anthropic.APIStatusError as e:
        raise AssistError(f"the API answered {e.status_code}") from None
    except anthropic.APIConnectionError:
        raise AssistError("cannot reach api.anthropic.com") from None
    if resp.stop_reason == "refusal":
        raise AssistError("the model declined this request")
    if resp.stop_reason == "max_tokens":
        raise AssistError("the answer was cut off")
    text = next((b.text for b in resp.content if b.type == "text"), "")
    try:
        return json.loads(text)
    except json.JSONDecodeError:
        raise AssistError("the answer was not valid JSON") from None


def send(task: str, req: dict, key: str, call: Callable[[dict, str], dict] | None = None) -> dict:
    if os.environ.get("JEROO_LLM_MOCK"):
        return _mock(task)
    if not key:
        raise AssistError("no API key is set")
    return (call or _call_api)(req, key)


def scrub(msg: Any, key: str) -> str:
    """Never echo the key, even inside an error message."""
    s = str(msg)
    return s.replace(key, "[key]") if key else s
