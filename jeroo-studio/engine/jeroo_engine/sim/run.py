"""Reference interpreter (port of crates/jeroo-core/src/interp.rs).

Results are plain dicts shaped exactly like the Rust `RunResult` JSON so
tools/diff_sims.py can compare them field for field.
"""

from __future__ import annotations

import sys
import threading
from dataclasses import dataclass

from .island import Island, in_bounds, parse_jev, resolve, step, JevError, LEFT_OF, RIGHT_OF
from .lang import (
    MAX_JEROOS, And, CompileError, Create, Do, If, Not, Or, Program, Sense, While, parse,
)

DEFAULT_MAX_LINES = 3_000_000
MAX_CALL_DEPTH = 500
I64_MAX = 2**63 - 1


@dataclass(frozen=True)
class RunOptions:
    max_lines: int = DEFAULT_MAX_LINES
    trace: bool = True


class _Stop(Exception):
    pass


class _Crash(_Stop):
    def __init__(self, info: dict) -> None:
        self.info = info


class _Limit(_Stop):
    pass


class _Error(_Stop):
    def __init__(self, line: int, message: str) -> None:
        self.line = line
        self.message = message


class _Machine:
    def __init__(self, prog: Program, island: Island, opts: RunOptions) -> None:
        self.prog = prog
        self.island = island.copy()
        self.jeroos: list[dict] = []
        self.vars: dict[str, int] = {}
        self.warnings: list[dict] = []
        self.lines = 0
        self.opts = opts
        self.trace: list[dict] = []
        self.depth = 0

    # -- helpers
    def emit(self, line: int, event: dict) -> None:
        if self.opts.trace:
            self.trace.append({"line": line, **event})

    def tick(self, line: int, method: str) -> None:
        self.lines += 1
        if self.lines > self.opts.max_lines:
            raise _Limit()
        if self.opts.trace:
            self.trace.append({"line": line, "type": "line", "method": method})

    def pos(self, j: int) -> tuple[int, int]:
        return (self.jeroos[j]["row"], self.jeroos[j]["col"])

    def jeroo_at(self, p) -> int | None:
        for i, s in enumerate(self.jeroos):
            if (s["row"], s["col"]) == p:
                return i
        return None

    def resolve_target(self, target, me, line) -> int:
        if target is None:
            if me is None:
                raise _Error(line, "`self` used outside a method")
            return me
        if target not in self.vars:
            raise _Error(line, f"`{target}` is not a Jeroo")
        return self.vars[target]

    # -- statements
    def block(self, body, me, method) -> None:
        for s in body:
            self.stmt(s, me, method)

    def stmt(self, s, me, method) -> None:
        if isinstance(s, Create):
            self.tick(s.line, method)
            self.create(s.var, s.ctor, s.line)
        elif isinstance(s, Do):
            self.tick(s.line, method)
            j = self.resolve_target(s.target, me, s.line)
            self.action(j, s.action, s.line)
        elif isinstance(s, If):
            for b in s.branches:
                self.tick(b.line, method)
                if self.cond(b.cond, me):
                    self.block(b.body, me, method)
                    return
            if s.else_body is not None:
                self.block(s.else_body, me, method)
        elif isinstance(s, While):
            while True:
                self.tick(s.line, method)
                if not self.cond(s.cond, me):
                    return
                self.block(s.body, me, method)

    def create(self, var, c, line) -> None:
        if c.row < 0 or c.col < 0 or c.row >= 24 or c.col >= 24:
            raise _Error(line, f"Jeroo `{var}` is placed at row {c.row}, column {c.col}, which is off the island (rows and columns run 0 to 23)")
        p = (c.row, c.col)
        cell = self.island.get(p)
        if cell == "net":
            raise _Error(line, f"Jeroo `{var}` is placed on a net at row {c.row}, column {c.col}")
        if cell == "water":
            raise _Error(line, f"Jeroo `{var}` is placed in water at row {c.row}, column {c.col}")
        if self.jeroo_at(p) is not None:
            raise _Error(line, f"Jeroo `{var}` is placed on another Jeroo at row {c.row}, column {c.col}")
        if c.flowers < 0:
            raise _Error(line, "a Jeroo cannot start with a negative number of flowers")
        if len(self.jeroos) >= MAX_JEROOS:
            raise _Error(line, "at most 4 Jeroos are allowed")
        jid = len(self.jeroos)
        self.jeroos.append({"name": var, "row": p[0], "col": p[1], "dir": c.dir, "flowers": c.flowers})
        self.vars[var] = jid
        self.emit(line, {"type": "spawn", "jeroo": jid, "name": var, "at": [p[0], p[1]], "dir": c.dir, "flowers": c.flowers})

    def warn(self, j, kind, line) -> None:
        at = list(self.pos(j))
        self.warnings.append({"jeroo": j, "kind": kind, "line": line, "at": at})
        self.emit(line, {"type": "warn", "jeroo": j, "kind": kind, "at": at})

    def action(self, j, a, line) -> None:
        me = self.jeroos[j]
        name = a.name
        if name == "hop":
            for _ in range(a.n if a.n is not None else 1):
                frm = self.pos(j)
                to = step(frm, me["dir"])
                if not in_bounds(to):
                    cause = "off_island"
                elif self.jeroo_at(to) is not None:
                    cause = "jeroo"
                else:
                    cell = self.island.get(to)
                    cause = "net" if cell == "net" else "water" if cell == "water" else None
                if cause is not None:
                    self.emit(line, {"type": "crash", "jeroo": j, "cause": cause, "at": [to[0], to[1]]})
                    raise _Crash({"jeroo": j, "cause": cause, "line": line, "at": [to[0], to[1]]})
                me["row"], me["col"] = to
                self.emit(line, {"type": "hop", "jeroo": j, "from": [frm[0], frm[1]], "to": [to[0], to[1]]})
        elif name == "turn":
            frm = me["dir"]
            to = LEFT_OF[frm] if a.rel == "LEFT" else RIGHT_OF[frm]
            me["dir"] = to
            self.emit(line, {"type": "turn", "jeroo": j, "from": frm, "to": to})
        elif name == "pick":
            p = self.pos(j)
            if self.island.get(p) == "flower":
                self.island.set(p, "clear")
                me["flowers"] = min(me["flowers"] + 1, I64_MAX)
                self.emit(line, {"type": "pick", "jeroo": j, "at": list(p)})
            else:
                self.warn(j, "pick_no_flower", line)
        elif name == "plant":
            p = self.pos(j)
            if me["flowers"] <= 0:
                self.warn(j, "plant_no_flower", line)
            elif self.island.get(p) == "flower":
                self.warn(j, "plant_on_flower", line)
            else:
                self.island.set(p, "flower")
                me["flowers"] -= 1
                self.emit(line, {"type": "plant", "jeroo": j, "at": list(p)})
        elif name == "toss":
            if me["flowers"] <= 0:
                self.warn(j, "toss_no_flower", line)
            else:
                me["flowers"] -= 1
                target = step(self.pos(j), me["dir"])
                removed = in_bounds(target) and self.island.get(target) == "net"
                if removed:
                    self.island.set(target, "clear")
                self.emit(line, {"type": "toss", "jeroo": j, "target": [target[0], target[1]], "net_removed": removed})
        elif name == "give":
            d = resolve(a.rel, me["dir"])
            other = self.jeroo_at(step(self.pos(j), d))
            if other is None:
                self.warn(j, "give_no_jeroo", line)
            elif me["flowers"] <= 0:
                self.warn(j, "give_no_flower", line)
            else:
                me["flowers"] -= 1
                o = self.jeroos[other]
                o["flowers"] = min(o["flowers"] + 1, I64_MAX)
                self.emit(line, {"type": "give", "from": j, "to": other})
        else:  # call
            m = self.prog.method(a.method)
            if m is None:
                raise _Error(line, f"method `{a.method}` is not defined")
            if self.depth >= MAX_CALL_DEPTH:
                raise _Error(line, f"methods called each other more than {MAX_CALL_DEPTH} levels deep")
            self.depth += 1
            try:
                self.block(m.body, j, m.name)
            finally:
                self.depth -= 1

    # -- conditions
    def cond(self, c, me) -> bool:
        if isinstance(c, Not):
            return not self.cond(c.inner, me)
        if isinstance(c, And):
            return self.cond(c.left, me) and self.cond(c.right, me)
        if isinstance(c, Or):
            return self.cond(c.left, me) or self.cond(c.right, me)
        j = self.resolve_target(c.target, me, c.line)
        return self.sense(j, c)

    def look(self, j, rel):
        d = resolve(rel, self.jeroos[j]["dir"])
        return self.pos(j) if d is None else step(self.pos(j), d)

    def sense(self, j, c: Sense) -> bool:
        s = c.sensor
        if s == "hasFlower":
            return self.jeroos[j]["flowers"] > 0
        if s == "isFacing":
            return self.jeroos[j]["dir"] == c.arg
        p = self.look(j, c.arg)
        if s == "isFlower":
            return self.island.get(p) == "flower"
        if s == "isNet":
            return self.island.get(p) == "net"
        if s == "isWater":
            return self.island.get(p) == "water"
        if s == "isJeroo":
            o = self.jeroo_at(p)
            return in_bounds(p) and o is not None and o != j
        if s == "isClear":
            return in_bounds(p) and self.island.get(p) == "clear" and self.jeroo_at(p) is None
        raise AssertionError(s)


def _run_here(prog: Program, island: Island, opts: RunOptions) -> dict:
    m = _Machine(prog, island, opts)
    try:
        m.block(prog.main, None, "main")
        outcome = {"kind": "finished"}
    except _Crash as e:
        outcome = {"kind": "crashed", **e.info}
    except _Limit:
        outcome = {"kind": "step_limit", "limit": opts.max_lines}
    except _Error as e:
        outcome = {"kind": "error", "line": e.line, "message": e.message}
    return {
        "island": {"cells": m.island.cells},
        "jeroos": m.jeroos,
        "lines_executed": m.lines,
        "outcome": outcome,
        "trace": m.trace,
        "warnings": m.warnings,
    }


# Windows rejects thread stacks of 256 MB or more; 500 nested calls need
# about 1 MB on CPython 3.11+, so 128 MB leaves a wide margin.
_STACK_BYTES = 128 * 1024 * 1024
_RECURSION_LIMIT = 200_000


def run(prog: Program, island: Island, opts: RunOptions = RunOptions()) -> dict:
    """Run on a thread with a large stack so MAX_CALL_DEPTH, not Python's
    recursion limit or the C stack, is what stops deep recursion."""
    box: dict = {}

    def target() -> None:
        try:
            box["r"] = _run_here(prog, island, opts)
        except BaseException as e:  # surfaced below
            box["e"] = e

    old_limit = sys.getrecursionlimit()
    old_stack = threading.stack_size()
    sys.setrecursionlimit(max(old_limit, _RECURSION_LIMIT))
    threading.stack_size(_STACK_BYTES)
    try:
        t = threading.Thread(target=target, name="jeroo-interp")
        t.start()
    finally:
        threading.stack_size(old_stack)
    t.join()
    sys.setrecursionlimit(old_limit)
    if "e" in box:
        raise box["e"]
    return box["r"]


def simulate(code: str, map_text: str, max_lines: int = DEFAULT_MAX_LINES, trace: bool = True) -> dict:
    """Same envelope as `jeroo batch`: compile_error | map_error | result."""
    try:
        island = parse_jev(map_text)
    except JevError as e:
        return {"map_error": str(e)}
    try:
        prog = parse(code)
    except CompileError as e:
        return {"compile_error": e.to_json()}
    return {"result": run(prog, island, RunOptions(max_lines=max_lines, trace=trace))}
