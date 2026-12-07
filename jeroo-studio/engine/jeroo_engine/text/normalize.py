"""Turn raw page text into logical items (headings, bullets, sentences).

The course PDFs (exported from Google Docs) put a zero-width space between
every word, put each bullet glyph on its own line, and wrap long bullets
onto a second line. This module undoes all of that and keeps the page
number of every item so a rule can point back to its source.
"""

from __future__ import annotations

import re
from dataclasses import dataclass

# Bullet glyphs as PDFs deliver them: "·" from base-14 fonts, U+F0B7 and
# U+F0A7 from Word's Symbol and Wingdings bullets.
BULLETS_1 = "●•·‣⁃▪■◆►\uf0b7\uf0a7-*"
BULLETS_2 = "○◦▫□"

_TRANS = str.maketrans({
    "​": "", "‌": "", "‍": "", "﻿": "", "­": "",
    " ": " ", " ": " ", " ": " ",
    "‘": "'", "’": "'", "“": '"', "”": '"',
    "–": "-", "—": "-", "…": "...",
})


# A wrapped line fills most of the text width; shorter lines end a paragraph.
SHORT_LINE = 60


@dataclass
class Item:
    text: str
    page: int  # 1-based
    level: int  # 0 paragraph/heading, 1 bullet, 2 sub-bullet


def clean_line(s: str) -> str:
    s = s.translate(_TRANS)
    return re.sub(r"[ \t]+", " ", s).strip()


def _ends_sentence(s: str) -> bool:
    return bool(re.search(r"[.!?:)\"]$", s))


def items_from_pages(pages: list[str]) -> list[Item]:
    out: list[Item] = []
    for pno, raw in enumerate(pages, start=1):
        lines = [clean_line(l) for l in raw.splitlines()]
        pending_level: int | None = None
        cur: Item | None = None
        last_len = 0  # length of the last physical line added to `cur`

        def flush() -> None:
            nonlocal cur
            if cur and cur.text:
                out.append(cur)
            cur = None

        for line in lines:
            if not line:
                flush()
                continue
            # A bullet glyph alone on a line: the next line is the bullet's text.
            if len(line) == 1 and line in BULLETS_1 + BULLETS_2:
                flush()
                pending_level = 2 if line in BULLETS_2 else 1
                continue
            m = re.match(r"^([" + re.escape(BULLETS_1 + BULLETS_2) + r"])\s+(.*)$", line)
            if m and not re.match(r"^-\s*\d", line):
                flush()
                cur = Item(m.group(2), pno, 2 if m.group(1) in BULLETS_2 else 1)
                continue
            if re.fullmatch(r"\d+\.", line):  # numbered list marker on its own line
                flush()
                pending_level = 1
                continue
            if pending_level is not None:
                flush()
                cur = Item(line, pno, pending_level)
                pending_level = None
                continue
            if cur is None:
                cur = Item(line, pno, 0)
            elif cur.text.endswith("-") and not cur.text.endswith(" -"):
                cur.text = cur.text[:-1] + line  # hyphenated word
            elif last_len < SHORT_LINE and line[:1].isupper():
                flush()  # a short line (caption, heading) is not a wrapped one
                cur = Item(line, pno, 0)
            elif not _ends_sentence(cur.text) or line[:1].islower() or cur.level > 0:
                cur.text = f"{cur.text} {line}"  # soft line break
            else:
                flush()
                cur = Item(line, pno, 0)
            last_len = len(line)
        flush()
    return [Item(re.sub(r"\s+", " ", i.text).strip(), i.page, i.level) for i in out]


def sentences(text: str) -> list[str]:
    """Split a paragraph into sentences (keeps code like hop() intact)."""
    parts = re.split(r"(?<=[.!?])\s+(?=[A-Z\"(])", text)
    return [p.strip() for p in parts if p.strip()]
