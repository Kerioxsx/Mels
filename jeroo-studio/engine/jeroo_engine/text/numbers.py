"""Number words: "one", "twelve", "a single" -> int."""

from __future__ import annotations

WORDS = {
    "zero": 0, "no": 0, "a": 1, "an": 1, "single": 1, "a single": 1, "one": 1, "once": 1,
    "two": 2, "twice": 2, "three": 3, "four": 4, "five": 5, "six": 6, "seven": 7, "eight": 8,
    "nine": 9, "ten": 10, "eleven": 11, "twelve": 12, "thirteen": 13, "fourteen": 14,
    "fifteen": 15, "sixteen": 16, "seventeen": 17, "eighteen": 18, "nineteen": 19, "twenty": 20,
    "thirty": 30, "forty": 40, "fifty": 50,
}

# Regex alternation for a count, longest first so "a single" beats "a".
NUM = r"(?:\d+|a single|" + "|".join(sorted((w for w in WORDS if w not in ("no", "once", "twice", "a single")), key=len, reverse=True)) + r")"


def to_int(s: str) -> int:
    s = s.strip().lower()
    if s.isdigit():
        return int(s)
    return WORDS[s]
