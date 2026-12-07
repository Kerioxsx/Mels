"""JSON schemas for the model's answers (strict structured output) and
the conversion of each answer into Jeroo Studio's own shapes."""

from __future__ import annotations

from typing import Any

RULE_KINDS = [
    "max_uses",
    "ban_construct",
    "require_construct",
    "single_loop_entry",
    "start_end_positions",
    "stop_at_end",
    "same_code_all_maps",
    "pick_at",
    "plant_at",
    "map_files",
    "max_lines_main",
    "max_lines_method",
    "required_method_name",
    "flower_budget",
    "max_jeroos",
    "custom",
]

NO_VALUE = {"single_loop_entry", "start_end_positions", "stop_at_end", "same_code_all_maps", "custom"}
MAX_ONLY = {"max_lines_main", "max_lines_method", "flower_budget", "max_jeroos"}
ITEM_ONLY = {"ban_construct", "require_construct", "required_method_name"}
CELL = {"pick_at", "plant_at"}
DIRS = ["NORTH", "EAST", "SOUTH", "WEST"]


def _nullable(t: str) -> dict:
    return {"anyOf": [{"type": t}, {"type": "null"}]}


RULES_SCHEMA: dict = {
    "type": "object",
    "properties": {
        "rules": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "kind": {"type": "string", "enum": RULE_KINDS},
                    "item": _nullable("string"),
                    "max": _nullable("integer"),
                    "row": _nullable("integer"),
                    "col": _nullable("integer"),
                    "names": {"type": "array", "items": {"type": "string"}},
                    "tier": _nullable("integer"),
                    "page": _nullable("integer"),
                    "source_text": {"type": "string"},
                    "confidence": {"type": "number"},
                },
                "required": ["kind", "item", "max", "row", "col", "names", "tier", "page", "source_text", "confidence"],
                "additionalProperties": False,
            },
        }
    },
    "required": ["rules"],
    "additionalProperties": False,
}

_JEROOS = {
    "type": "array",
    "items": {
        "type": "object",
        "properties": {
            "row": {"type": "integer"},
            "col": {"type": "integer"},
            "dir": {"anyOf": [{"type": "string", "enum": DIRS}, {"type": "null"}]},
        },
        "required": ["row", "col", "dir"],
        "additionalProperties": False,
    },
}

FIGURE_SCHEMA: dict = {
    "type": "object",
    "properties": {
        "start_jeroos": _JEROOS,
        "end_jeroos": _JEROOS,
        "end_rows": {"type": "array", "items": {"type": "string"}},
        "confidence": {"type": "number"},
        "notes": {"type": "string"},
    },
    "required": ["start_jeroos", "end_jeroos", "end_rows", "confidence", "notes"],
    "additionalProperties": False,
}

EXPLAIN_SCHEMA: dict = {
    "type": "object",
    "properties": {
        "summary": {"type": "string"},
        "steps": {"type": "array", "items": {"type": "string"}},
    },
    "required": ["summary", "steps"],
    "additionalProperties": False,
}

SCHEMAS = {"rules": RULES_SCHEMA, "figure": FIGURE_SCHEMA, "explain": EXPLAIN_SCHEMA}


class BadAnswer(ValueError):
    pass


def _conf(x: Any) -> float:
    try:
        return max(0.0, min(1.0, float(x)))
    except (TypeError, ValueError):
        return 0.5


def rule_value(r: dict) -> Any:
    """The rule's `value` in Jeroo Studio's shape, or raise BadAnswer."""
    kind = r["kind"]
    item, mx = r.get("item"), r.get("max")
    if kind in NO_VALUE:
        return None
    if kind == "max_uses":
        if not item or not isinstance(mx, int) or mx < 0:
            raise BadAnswer("max_uses needs an item and a max")
        return {"item": item, "max": mx}
    if kind in MAX_ONLY:
        if not isinstance(mx, int) or mx < 0:
            raise BadAnswer(f"{kind} needs a max")
        return {"max": mx}
    if kind in ITEM_ONLY:
        if not item:
            raise BadAnswer(f"{kind} needs an item")
        return item
    if kind in CELL:
        row, col = r.get("row"), r.get("col")
        if not (isinstance(row, int) and isinstance(col, int) and 0 <= row < 24 and 0 <= col < 24):
            raise BadAnswer(f"{kind} needs a cell on the island")
        return [row, col]
    if kind == "map_files":
        names = [n for n in r.get("names") or [] if isinstance(n, str) and n.lower().endswith(".jev")]
        if not names:
            raise BadAnswer("map_files needs .jev names")
        return names
    raise BadAnswer(f"unknown kind {kind}")


def to_rules(answer: dict) -> tuple[list[dict], list[str]]:
    """Rules in the shape of rules.json, all unconfirmed and marked as the
    model's; answers that do not fit are dropped with a note."""
    out: list[dict] = []
    dropped: list[str] = []
    for i, r in enumerate(answer.get("rules") or []):
        if not isinstance(r, dict) or r.get("kind") not in RULE_KINDS:
            dropped.append(f"suggestion {i + 1}: unknown kind")
            continue
        try:
            value = rule_value(r)
        except BadAnswer as e:
            dropped.append(f"suggestion {i + 1}: {e}")
            continue
        tier = r.get("tier")
        page = r.get("page")
        out.append(
            {
                "id": f"llm{i + 1}",
                "kind": r["kind"],
                "value": value,
                "tier": tier if tier in (80, 90, 100) else None,
                "source_text": str(r.get("source_text") or "")[:400],
                "page": page if isinstance(page, int) and page > 0 else None,
                "confidence": _conf(r.get("confidence")),
                "confirmed": False,
                "provenance": "llm",
            }
        )
    return out, dropped


def _poses(lst: Any, need_dir: bool) -> list[dict]:
    out = []
    for j in lst or []:
        row, col, d = j.get("row"), j.get("col"), j.get("dir")
        if not (isinstance(row, int) and isinstance(col, int) and 0 <= row < 24 and 0 <= col < 24):
            raise BadAnswer("a Jeroo is off the island")
        if d is not None and d not in DIRS:
            raise BadAnswer("a Jeroo has no compass direction")
        if need_dir and d is None:
            raise BadAnswer("a starting Jeroo needs a direction")
        out.append({"row": row, "col": col, "dir": d})
    return out


def to_goal(answer: dict, map_name: str) -> dict:
    """A MapGoal (jeroo-core goal.rs) with source "llm"."""
    rows = answer.get("end_rows") or []
    if len(rows) != 24 or any(not isinstance(r, str) or len(r) != 24 for r in rows):
        raise BadAnswer("the end picture must be 24 rows of 24 cells")
    start = [dict(p, flowers=None) for p in _poses(answer.get("start_jeroos"), True)]
    end = _poses(answer.get("end_jeroos"), False)
    flowers, nets = [], []
    for r, line in enumerate(rows):
        for c, ch in enumerate(line):
            if ch == "F":
                flowers.append([r, c])
            elif ch == "N":
                nets.append([r, c])
    return {
        "map": map_name,
        "start": start,
        "end": end,
        "flowers": flowers,
        "nets": nets,
        "ignore": [[p["row"], p["col"]] for p in end],
        "unsure": [],
        "source": "llm",
        "confidence": round(_conf(answer.get("confidence")), 2),
    }
