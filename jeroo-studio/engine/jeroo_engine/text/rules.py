"""Deterministic rule extraction from lab-sheet text.

Input is page text (one string per page). Output is a list of `Rule`
dicts plus `uncertain` sentences. Rules carry the credit tier they were
listed under ("To get 90% credit ..."), the sentence they came from, the
page, and a confidence. Nothing here is trusted until the user confirms it.

Rule kinds and value shapes (see docs/IPC.md):
  max_uses             {"item": "hop()", "max": 1}   counted in source, through method calls
  ban_construct        "while" | "if" | "elif" | "else"
  require_construct    "while" | "if"
  single_loop_entry    null    the loop may only be started once
  start_end_positions  null    start and stop where the pictures show
  stop_at_end          null    program stops when the goal is reached
  same_code_all_maps   null    one program must work on every map
  pick_at / plant_at   [row, col]
  map_files            ["A.jev", ...]
  max_lines_main       {"max": n}
  max_lines_method     {"max": n}
  required_method_name "name"
  flower_budget        {"max": n}
  max_jeroos           {"max": n}
  custom               null    a sentence that reads like a rule but matched no pattern
"""

from __future__ import annotations

import re
from typing import Any

from .normalize import Item, items_from_pages, sentences
from .numbers import NUM, to_int

CONSTRUCTS = ("while", "if", "elif", "else")
RELS = ("HERE", "AHEAD", "LEFT", "RIGHT")
DIRS = ("NORTH", "EAST", "SOUTH", "WEST")

# One mention of a countable thing, in student phrasing. Order matters:
# the first alternative that matches at a position wins.
_ITEM = re.compile(
    r"""
    (?P<sensor>\b(?:self\.)?(?P<sname>isFlower|isNet|isWater|isClear|isJeroo|isFacing|hasFlower)\s*\(\s*(?P<sarg>[A-Za-z]*)\s*\))
  | (?P<turn>\b(?:self\.)?turn\s*\(\s*(?P<targ>left|right)\s*\))
  | (?P<act>\b(?:self\.)?(?P<aname>hop|pick|plant|toss|give)\s*\([^)]*\)(?:\s+(?:actions?|statements?|methods?|calls?))?)
  | (?P<actword>\b(?P<awname>hops?|picks?|plants?|tosses|toss)\b(?=\s+(?:actions?|statements?|calls?)\b))
  | (?P<while>\bwhile(?:\s+(?:loops?|statements?))?\b|\bloops?\b)
  | (?P<elif>\belifs?\b|\belse[\s-]if\b)
  | (?P<else>\belses?\b(?!\s*if))
  | (?P<if>\bif(?:\s+(?:statements?|blocks?))\b|\bif\b(?=\s*(?:,|\.|$|\)|"|'|or\b|and\b)))
    """,
    re.IGNORECASE | re.VERBOSE,
)


def _item_key(m: re.Match) -> str:
    if m.group("sensor"):
        name = {n.lower(): n for n in ("isFlower", "isNet", "isWater", "isClear", "isJeroo", "isFacing", "hasFlower")}[m.group("sname").lower()]
        arg = m.group("sarg").upper()
        return f"{name}({arg})"
    if m.group("turn"):
        return f"turn({m.group('targ').upper()})"
    if m.group("act"):
        return f"{m.group('aname').lower()}()"
    if m.group("actword"):
        w = m.group("awname").lower()
        return {"hops": "hop()", "picks": "pick()", "plants": "plant()", "tosses": "toss()"}.get(w, w + "()")
    for k in ("while", "elif", "else", "if"):
        if m.group(k):
            return k
    raise AssertionError


_LIMIT_BEFORE = re.compile(
    r"(?P<lead>at most|no more than|a maximum of|maximum of|up to|fewer than|less than|only|just|exactly|at least|more than)?\s*"
    r"(?:use\s+)?(?:only\s+)?(?P<num>" + NUM + r")\s+(?:single\s+)?(?:(?:self\.)?|the\s+)?$",
    re.IGNORECASE,
)
_LIMIT_WORDS = re.compile(r"\b(only|at most|no more than|maximum|up to|fewer than|less than|single|just|exactly|limit)\b", re.I)
_TIMES_AFTER = re.compile(r"^\s*(?:at most|no more than|only|up to)\s+(?P<num>" + NUM + r")\s+times?", re.I)
_BAN_SPAN = re.compile(
    r"\b(?:without(?:\s+using)?|may not use|must not use|do not use|don't use|cannot use|can't use|can not use|"
    r"(?:are |is )?not allowed to use|not use|no)\b(?P<span>[^.;:,]*)",
    re.IGNORECASE,
)
_REQUIRE = re.compile(
    r"\b(?:must|should|need to|have to|has to)\s+(?:use|include|contain)\s+(?:an?\s+|at least one\s+)?(?P<what>while(?:\s+loop)?|if(?:\s+statement)?)\b"
    r"|^\s*use\s+an?\s+(?P<what2>while loop|if statement)\b",
    re.IGNORECASE,
)

TIER = re.compile(r"\bto (?:get|earn|receive)\s+(\d{2,3})\s*%", re.I)
TRIGGER = re.compile(
    r"\b(must|only|at most|no more than|cannot|can't|may not|not allowed|without|maximum|at least|required|limit(?:ed)?|fewer than)\b",
    re.I,
)

Rule = dict[str, Any]


def _limits(text: str) -> list[tuple[str, Any]]:
    """Usage limits, bans and requirements on countable items."""
    out: list[tuple[str, Any]] = []
    banned_spans: list[tuple[int, int]] = []
    for b in _BAN_SPAN.finditer(text):
        span = b.group("span")
        lead = b.group(0)[: len(b.group(0)) - len(span)].strip().lower()
        if lead == "no" and not re.match(r"\s*(?:elifs?|elses?|while|if statements?|loops?)\b", span, re.I):
            continue
        banned_spans.append((b.start("span"), b.end("span")))

    has_limit_word = bool(_LIMIT_WORDS.search(text))
    for m in _ITEM.finditer(text):
        key = _item_key(m)
        if any(s <= m.start() < e for s, e in banned_spans):
            if key in CONSTRUCTS:
                out.append(("ban_construct", key))
            else:
                out.append(("max_uses", {"item": key, "max": 0}))
            continue
        before = text[max(0, m.start() - 48) : m.start()]
        lm = _LIMIT_BEFORE.search(before)
        if lm:
            lead = (lm.group("lead") or "").lower()
            n = to_int(lm.group("num"))
            if lm.group("num").lower() in ("a", "an") and not lead:
                continue  # "used in a while" is prose, not a count
            if lead == "more than":
                continue  # "counts as using more than one hop()" is commentary
            if lead == "at least":
                if key in ("while", "if"):
                    out.append(("require_construct", key))
                continue
            if lead in ("fewer than", "less than"):
                n -= 1
            if lead or has_limit_word:
                out.append(("max_uses", {"item": key, "max": n}))
            continue
        tm = _TIMES_AFTER.match(text[m.end() :])
        if tm:
            out.append(("max_uses", {"item": key, "max": to_int(tm.group("num"))}))
    for r in _REQUIRE.finditer(text):
        what = (r.group("what") or r.group("what2")).split()[0].lower()
        out.append(("require_construct", what))
    return out


_PATTERNS: list[tuple[str, re.Pattern, Any]] = [
    ("single_loop_entry", re.compile(r"\b(?:only\s+)?start (?:the|your|that) (?:while\s+)?loop (?:only\s+)?(?:one time|once)\b", re.I), None),
    (
        "start_end_positions",
        re.compile(
            r"\b(?:must|should|need to|have to)\b.*\b(?:start(?:ing)?\s+and\s+(?:stop|end)(?:ing|s)?)\b.*\bpositions?\b"
            r"|\b(?:must|should|need to|have to)\s+(?:start|begin)\s+and\s+(?:stop|end)\s+(?:in|at)\b",
            re.I,
        ),
        None,
    ),
    (
        "stop_at_end",
        re.compile(r"\b(?:must|should|needs? to|has to)\s+stop(?:\s+(?:executing|running))?\s+(?:when|once|as soon as|after)\b", re.I),
        None,
    ),
    (
        "same_code_all_maps",
        re.compile(r"\b(?:same|exact same|same exact|identical)\s+(?:code|program|solution)\b.*\b(?:work|solve|run)", re.I),
        None,
    ),
]

_PICK_AT = re.compile(r"\b(pick|plant)(?:\s+up)?\s+(?:the|a)\s+flower\s+(?:at|in|on)\s+(?:location\s+|cell\s+|position\s+)?\(?\s*(\d+)\s*,\s*(\d+)\s*\)?", re.I)
_JEV = re.compile(r"\b[\w\-]+\.jev\b", re.I)
_MAIN_LINES = re.compile(
    r"\bmain\b[^.]*?\b(?:at most|no more than|fewer than|less than|only|a maximum of|up to|maximum of)?\s*(?P<num>" + NUM + r")\s+(?:or (?:fewer|less)\s+)?(?:lines|statements)\b"
    r"(?:\s+or\s+(?:fewer|less))?",
    re.I,
)
_METHOD_LINES = re.compile(
    r"\b(?:each|every|any|all|your)\s+(?:actions?|methods?|functions?)\b[^.]*?\b(?:at most|no more than|fewer than|less than|only|a maximum of|up to)?\s*(?P<num>" + NUM + r")\s+(?:or (?:fewer|less)\s+)?(?:lines|statements)\b",
    re.I,
)
_NAME = re.compile(
    r"\b(?:name|call)\s+(?:the|your|this|that)\s+(?:method|action|function)\s+[\"']?(?P<n1>[A-Za-z_]\w*)"
    r"|\b(?:method|action|function)\s+(?:must|should)\s+be\s+(?:named|called)\s+[\"']?(?P<n2>[A-Za-z_]\w*)"
    r"|\b(?:method|action|function)\s+(?:named|called)\s+[\"']?(?P<n3>[A-Za-z_]\w*)",
    re.I,
)
_FLOWERS = re.compile(r"\b(?:at most|no more than|only|up to|a maximum of)\s+(?P<num>" + NUM + r")\s+flowers?\b", re.I)
_JEROOS = re.compile(r"\b(?:at most|no more than|only|up to|a maximum of)\s+(?:use\s+)?(?P<num>" + NUM + r")\s+jeroos?\b", re.I)


def _lines_value(m: re.Match) -> int:
    n = to_int(m.group("num"))
    lead = m.group(0).lower()
    if re.search(r"\b(?:fewer|less) than\b", lead):
        n -= 1
    return n


def rules_in(text: str) -> list[tuple[str, Any]]:
    """All rules found in one sentence or bullet, in order, no duplicates."""
    found: list[tuple[str, Any]] = []
    for kind, pat, val in _PATTERNS:
        if pat.search(text):
            found.append((kind, val))
    found += _limits(text)
    for m in _PICK_AT.finditer(text):
        found.append((f"{m.group(1).lower()}_at", [int(m.group(2)), int(m.group(3))]))
    jevs = _JEV.findall(text)
    if jevs:
        found.append(("map_files", jevs))
    for m in _MAIN_LINES.finditer(text):
        found.append(("max_lines_main", {"max": _lines_value(m)}))
    if not any(k == "max_lines_main" for k, _ in found):
        for m in _METHOD_LINES.finditer(text):
            found.append(("max_lines_method", {"max": _lines_value(m)}))
    for m in _NAME.finditer(text):
        found.append(("required_method_name", m.group("n1") or m.group("n2") or m.group("n3")))
    for m in _FLOWERS.finditer(text):
        found.append(("flower_budget", {"max": to_int(m.group("num"))}))
    for m in _JEROOS.finditer(text):
        found.append(("max_jeroos", {"max": to_int(m.group("num"))}))
    # A loop limit counts while loops; drop a duplicate "loop" read.
    out: list[tuple[str, Any]] = []
    for r in found:
        if r not in out:
            out.append(r)
    return out


def extract(pages: list[str]) -> dict:
    """Rules from page texts. Returns {rules, uncertain}."""
    return extract_items(items_from_pages(pages))


def extract_items(items: list[Item]) -> dict:
    rules: list[Rule] = []
    uncertain: list[dict] = []
    tier: int | None = None
    seen: dict[tuple, Rule] = {}

    def add(kind: str, value: Any, it: Item, conf: float) -> None:
        key = (kind, repr(value))
        prev = seen.get(key)
        if prev is not None:
            # Listed again (e.g. repeated in a higher tier): keep the lowest tier.
            if prev["tier"] is not None and (tier is None or tier < prev["tier"]):
                prev["tier"] = tier
            return
        r: Rule = {
            "id": f"r{len(rules) + 1}",
            "kind": kind,
            "value": value,
            "tier": tier,
            "source_text": it.text,
            "page": it.page,
            "confidence": conf,
            "confirmed": False,
        }
        seen[key] = r
        rules.append(r)

    for it in items:
        tm = TIER.search(it.text)
        if tm and it.level == 0 and len(it.text) < 80:
            tier = int(tm.group(1))
            continue
        if it.level == 0:
            tier = None
        is_bullet = it.level > 0
        # Bullets are read whole; paragraphs sentence by sentence so each
        # rule quotes only its own sentence.
        parts = [it] if is_bullet else [Item(s, it.page, 0) for s in sentences(it.text)]
        found = []
        for part in parts:
            for kind, value in rules_in(part.text):
                found.append(kind)
                conf = 0.95 if kind == "map_files" else 0.9 if is_bullet else 0.75
                add(kind, value, part, conf)
        if not found and is_bullet and TRIGGER.search(it.text):
            add("custom", None, it, 0.3)
            uncertain.append({"text": it.text, "page": it.page, "reason": "reads like a rule but matched no pattern"})
    return {"rules": rules, "uncertain": uncertain}
