"""24x24 island, directions and the .jev format (port of island.rs / jev.rs)."""

from __future__ import annotations

SIZE = 24
DIRS = ("NORTH", "EAST", "SOUTH", "WEST")
RELS = ("AHEAD", "LEFT", "RIGHT", "HERE")
DELTA = {"NORTH": (-1, 0), "EAST": (0, 1), "SOUTH": (1, 0), "WEST": (0, -1)}
LEFT_OF = {"NORTH": "WEST", "WEST": "SOUTH", "SOUTH": "EAST", "EAST": "NORTH"}
RIGHT_OF = {v: k for k, v in LEFT_OF.items()}

CHAR_TO_CELL = {".": "clear", "N": "net", "W": "water", "F": "flower"}
CELL_TO_CHAR = {v: k for k, v in CHAR_TO_CELL.items()}


class JevError(ValueError):
    pass


def in_bounds(p: tuple[int, int]) -> bool:
    return 0 <= p[0] < SIZE and 0 <= p[1] < SIZE


def step(p: tuple[int, int], d: str) -> tuple[int, int]:
    dr, dc = DELTA[d]
    return (p[0] + dr, p[1] + dc)


def resolve(rel: str, facing: str):
    if rel == "AHEAD":
        return facing
    if rel == "LEFT":
        return LEFT_OF[facing]
    if rel == "RIGHT":
        return RIGHT_OF[facing]
    return None


class Island:
    __slots__ = ("cells",)

    def __init__(self, cells: list[str] | None = None) -> None:
        self.cells = cells if cells is not None else ["clear"] * (SIZE * SIZE)

    def copy(self) -> "Island":
        return Island(list(self.cells))

    def get(self, p: tuple[int, int]) -> str:
        if in_bounds(p):
            return self.cells[p[0] * SIZE + p[1]]
        return "water"

    def set(self, p: tuple[int, int], c: str) -> None:
        assert in_bounds(p)
        self.cells[p[0] * SIZE + p[1]] = c

    def count(self, c: str) -> int:
        return self.cells.count(c)

    def rows(self) -> list[str]:
        return ["".join(CELL_TO_CHAR[self.cells[r * SIZE + c]] for c in range(SIZE)) for r in range(SIZE)]


def parse_jev(text: str) -> Island:
    if text.startswith("﻿"):
        text = text[1:]
    lines = [l[:-1] if l.endswith("\r") else l for l in text.split("\n")]
    while lines and lines[-1] == "":
        lines.pop()
    if len(lines) != SIZE:
        raise JevError(f"map has {len(lines)} rows; a .jev map must have exactly 24")
    isl = Island()
    for r, line in enumerate(lines):
        for c, ch in enumerate(line[:SIZE]):
            cell = CHAR_TO_CELL.get(ch)
            if cell is None:
                raise JevError(f"unknown character {_char_debug(ch)} at row {r}, column {c}; expected one of . N W F")
            isl.set((r, c), cell)
        if len(line) != SIZE:
            raise JevError(f"row {r} has {len(line)} characters; every row must have exactly 24")
    return isl


def _char_debug(c: str) -> str:
    from .lang import _rust_char_debug

    return _rust_char_debug(c)


def write_jev(isl: Island) -> str:
    return "".join(r + "\n" for r in isl.rows())
