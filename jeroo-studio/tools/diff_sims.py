#!/usr/bin/env python3
"""Differential test: the Rust simulator (jeroo-core, via `jeroo batch`) and
the Python reference simulator (engine/jeroo_engine/sim) must produce
identical results on thousands of random maps and programs.

Each case is run twice on both sides:
  * with the full event trace and a short line limit (trace equality), and
  * without the trace and a longer line limit (long-run behaviour).
Everything is compared: compile errors (line, column, message), map errors,
outcome (finish, crash cause and cell, step limit, runtime error text),
final island, Jeroo poses and pouches, warnings, executed-line count, trace.

Usage:
  python tools/diff_sims.py [--cases 10000] [--seed 1] [--jeroo PATH] [--jobs N]
Exit status 1 on any mismatch; the failing cases are written to
diff_sims_failures.jsonl for replay.
"""

from __future__ import annotations

import argparse
import json
import os
import random
import subprocess
import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "engine"))

from jeroo_engine.sim import simulate  # noqa: E402

TRACE_LINES = 400
LONG_LINES = 5000

DIRS = ["NORTH", "EAST", "SOUTH", "WEST"]
REL3 = ["AHEAD", "LEFT", "RIGHT"]

# ------------------------------------------------------------------ maps


def gen_map(rng: random.Random) -> str:
    style = rng.random()
    if style < 0.1:
        return ("." * 24 + "\n") * 24
    p_net, p_water, p_flower = rng.choice([(0.1, 0.05, 0.1), (0.25, 0.1, 0.15), (0.05, 0.3, 0.05), (0.0, 0.0, 0.4)])
    rows = []
    for _ in range(24):
        row = []
        for _ in range(24):
            x = rng.random()
            row.append("N" if x < p_net else "W" if x < p_net + p_water else "F" if x < p_net + p_water + p_flower else ".")
        rows.append("".join(row))
    text = "\n".join(rows) + "\n"
    if rng.random() < 0.1:
        text = text.replace("\n", "\r\n")
    if rng.random() < 0.02:  # map errors
        r = rng.randrange(24)
        rows[r] = rows[r][:5] + rng.choice(["J", "", "..", " "]) + rows[r][6:]
        text = "\n".join(rows) + "\n"
    return text


def open_cells(map_text: str) -> list[tuple[int, int]]:
    rows = [l.rstrip("\r") for l in map_text.split("\n")[:24]]
    return [(r, c) for r, row in enumerate(rows) for c, ch in enumerate(row) if ch in ".F"]


# ------------------------------------------------------------------ programs


class Gen:
    def __init__(self, rng: random.Random, methods: list[str], indent: str) -> None:
        self.rng = rng
        self.methods = methods
        self.indent = indent

    def sensor(self, target: str) -> str:
        r = self.rng
        k = r.randrange(7)
        if k == 0:
            s = "hasFlower()"
        elif k == 1:
            s = f"isFacing({r.choice(DIRS)})"
        elif k == 2:
            s = f"isFlower({r.choice(REL3 + ['HERE'])})"
        else:
            s = f"{['isNet', 'isWater', 'isJeroo', 'isClear'][k - 3]}({r.choice(REL3)})"
        return f"{target}.{s}"

    def cond(self, target: str, depth: int = 0) -> str:
        r = self.rng
        x = r.random()
        if depth > 2 or x < 0.45:
            return self.sensor(target)
        if x < 0.6:
            inner = self.cond(target, depth + 1)
            return f"not {inner}" if r.random() < 0.5 or " " not in inner else f"not ({inner})"
        op = r.choice(["and", "or"])
        a, b = self.cond(target, depth + 1), self.cond(target, depth + 1)
        if r.random() < 0.4:
            return f"({a}) {op} ({b})"
        return f"{a} {op} {b}"

    def action(self, target: str) -> str:
        r = self.rng
        k = r.random()
        if k < 0.3:
            return f"{target}.hop()"
        if k < 0.38:
            return f"{target}.hop({r.randint(1, 4)})"
        if k < 0.55:
            return f"{target}.turn({r.choice(['LEFT', 'RIGHT'])})"
        if k < 0.63:
            return f"{target}.pick()"
        if k < 0.71:
            return f"{target}.plant()"
        if k < 0.77:
            return f"{target}.toss()"
        if k < 0.82:
            return f"{target}.give({r.choice(REL3)})"
        if self.methods:
            return f"{target}.{r.choice(self.methods)}()"
        return f"{target}.hop()"

    def body(self, target: str, depth: int, n: int | None = None) -> list[str]:
        r = self.rng
        pad = self.indent * depth
        out: list[str] = []
        for _ in range(n or r.randint(1, 4)):
            x = r.random()
            if depth < 4 and x < 0.15:
                out.append(f"{pad}while {self.cond(target)}:")
                out += self.body(target, depth + 1, r.randint(1, 3))
            elif depth < 4 and x < 0.2:
                # A loop shape that usually terminates.
                out.append(f"{pad}while {target}.isClear(AHEAD):")
                out.append(f"{pad}{self.indent}{target}.hop()")
            elif depth < 4 and x < 0.35:
                out.append(f"{pad}if {self.cond(target)}:")
                out += self.body(target, depth + 1, r.randint(1, 2))
                for _ in range(r.choice([0, 0, 1, 2])):
                    out.append(f"{pad}elif {self.cond(target)}:")
                    out += self.body(target, depth + 1, r.randint(1, 2))
                if r.random() < 0.4:
                    out.append(f"{pad}else:")
                    out += self.body(target, depth + 1, r.randint(1, 2))
            else:
                out.append(pad + self.action(target))
            if r.random() < 0.05:
                out.append(f"{pad}# note")
            if r.random() < 0.05:
                out.append("")
        return out


def ctor(rng: random.Random, cells: list[tuple[int, int]]) -> str:
    if cells and rng.random() < 0.9:
        r, c = rng.choice(cells)
    else:
        r, c = rng.randint(0, 25), rng.randint(0, 25)
    d = rng.choice(DIRS)
    f = rng.choice([0, 0, 1, 2, 5, 13])
    form = rng.random()
    if form < 0.05:
        return "Jeroo()"
    if form < 0.1:
        return f"Jeroo({f})"
    if form < 0.2:
        return f"Jeroo({r}, {c})"
    if form < 0.4:
        return f"Jeroo({r}, {c}, {d})"
    if form < 0.5:
        return f"Jeroo({r}, {c}, {f})"
    return f"Jeroo({r}, {c}, {d}, {f})"


def gen_program(rng: random.Random, map_text: str) -> str:
    cells = open_cells(map_text)
    nm = rng.randint(0, 4)
    names = [rng.choice(["solve", "go", "walk", "harvest", "hopPlant", "turnAround", "step"]) + str(i) for i in range(nm)]
    indent = "    " if rng.random() < 0.9 else rng.choice(["  ", "   ", "        "])
    g = Gen(rng, names, indent)
    methods = []
    for n in names:
        methods.append([f"def {n}(self):"] + g.body("self", 1))
    nj = rng.choice([1, 1, 1, 2, 2, 3, 4])
    jnames = ["a", "b", "c", "d"][:nj]
    main: list[str] = []
    for j in jnames:
        main.append(f"{j} = {ctor(rng, cells)}")
    for _ in range(rng.randint(1, 4)):
        j = rng.choice(jnames)
        x = rng.random()
        if x < 0.15:
            main += Gen(rng, names, indent).body(j, 0, 1)
        elif names and x < 0.75:
            main.append(f"{j}.{rng.choice(names)}()")
        else:
            main.append(g.action(j))
    layout = rng.random()
    if layout < 0.8:
        text = "@PYTHON\n" + "\n\n".join("\n".join(m) for m in methods) + ("\n" if methods else "") + "@@\n" + "\n".join(main) + "\n"
    elif layout < 0.92:
        text = "def main():\n" + "\n".join(indent + l if l else l for l in main) + "\n\n" + "\n\n".join("\n".join(m) for m in methods) + "\n"
        if rng.random() < 0.3:
            text += "\nmain()\n"
    else:
        text = "\n\n".join("\n".join(m) for m in methods) + "\n" + "\n".join(main) + "\n"
    if rng.random() < 0.05:
        text = text.replace("\n", "\r\n")
    if rng.random() < 0.25:
        for _ in range(rng.choice([1, 1, 2])):
            text = mutate(rng, text)
    return text


TARGETED = [
    (":", ""), ("(", ""), (")", ""), ("if ", "fi "), ("elif ", "else if "), ("while ", "for "),
    ("self.", ""), ("self.", "x."), ("(self)", "()"), ("(self)", "(self, n)"), (".hop()", ".fly()"),
    (".hop()", ".isClear(AHEAD)"), ("isClear(", "hop("), ("(AHEAD)", "(HERE)"), ("(LEFT)", "(UP)"),
    ("EAST", "east"), (" and ", " && "), (" or ", " || "), (" not ", " ! "), ("Jeroo(", "Jeroo(1, 2, 3, 4, "),
    ("@@", ""), ("@PYTHON", "@python"), (" = Jeroo", " == Jeroo"), ("def ", "def hop"), ("hop()", "hop(0)"),
    ("()", "(1)"), (", ", " "), ("    ", "\t"), ("main", "self"), ("\n", "\n    "),
    ("a.is", "self.is"), ("a.", "self."), ("b.", "a."), ("while a.", "while self."), ("if a.", "if a.hop() or a."),
]


def mutate(rng: random.Random, text: str) -> str:
    if rng.random() < 0.6:
        old, new = rng.choice(TARGETED)
        spots = [i for i in range(len(text)) if text.startswith(old, i)]
        if spots:
            i = rng.choice(spots)
            return text[:i] + new + text[i + len(old):]
        if rng.random() < 0.5:
            # Extra Jeroos / statements that trip the static checks.
            return text + rng.choice(["e = Jeroo()\nf = Jeroo()\ng = Jeroo()\nh = Jeroo()\ni = Jeroo()\n", "a = Jeroo()\n", "z.hop()\n", "a.nothing()\n", "self.hop()\n"])
    lines = text.split("\n")
    k = rng.randrange(6)
    i = rng.randrange(len(lines))
    if k == 0 and text:
        p = rng.randrange(len(text))
        return text[:p] + text[p + 1:]
    if k == 1:
        p = rng.randrange(len(text) + 1)
        return text[:p] + rng.choice(list(":()., =#\t;-x9@é")) + text[p:]
    if k == 2:
        lines.insert(i, lines[i])
    elif k == 3:
        lines[i] = lines[i].lstrip()
    elif k == 4:
        lines[i] = "  " + lines[i]
    else:
        j = rng.randrange(len(lines))
        lines[i], lines[j] = lines[j], lines[i]
    return "\n".join(lines)


def gen_case(seed: int) -> dict:
    rng = random.Random(seed)
    m = gen_map(rng)
    return {"seed": seed, "code": gen_program(rng, m), "map": m}


# ------------------------------------------------------------------ running


def rust_batch(jeroo: str, cases: list[dict], max_lines: int, trace: bool) -> list[dict]:
    args = [jeroo, "batch", "--max-lines", str(max_lines)] + (["--trace"] if trace else [])
    payload = "".join(json.dumps({"code": c["code"], "map": c["map"]}) + "\n" for c in cases)
    p = subprocess.run(args, input=payload, capture_output=True, text=True, encoding="utf-8")
    if p.returncode != 0:
        raise SystemExit(f"jeroo batch failed: {p.stderr}")
    out = [json.loads(l) for l in p.stdout.splitlines()]
    if len(out) != len(cases):
        raise SystemExit(f"jeroo batch returned {len(out)} results for {len(cases)} cases")
    return out


def py_chunk(args: tuple[list[dict], int, bool]) -> list[dict]:
    cases, max_lines, trace = args
    return [simulate(c["code"], c["map"], max_lines=max_lines, trace=trace) for c in cases]


def first_difference(a, b, path: str = "") -> str:
    if type(a) is not type(b):
        return f"{path}: {a!r} != {b!r}"
    if isinstance(a, dict):
        for k in sorted(set(a) | set(b)):
            if k not in a or k not in b:
                return f"{path}.{k}: missing on {'rust' if k not in a else 'python'} side"
            d = first_difference(a[k], b[k], f"{path}.{k}")
            if d:
                return d
        return ""
    if isinstance(a, list):
        for i, (x, y) in enumerate(zip(a, b)):
            d = first_difference(x, y, f"{path}[{i}]")
            if d:
                return d
        if len(a) != len(b):
            return f"{path}: length {len(a)} != {len(b)}"
        return ""
    return "" if a == b else f"{path}: rust {a!r} != python {b!r}"


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--cases", type=int, default=10000)
    ap.add_argument("--seed", type=int, default=1)
    ap.add_argument("--jeroo", default=str(ROOT / "target" / "release" / ("jeroo.exe" if os.name == "nt" else "jeroo")))
    ap.add_argument("--jobs", type=int, default=os.cpu_count() or 2)
    ap.add_argument("--replay", help="JSONL file of cases (code, map) to compare instead of generating")
    a = ap.parse_args()

    if a.replay:
        cases = [json.loads(l) for l in Path(a.replay).read_text(encoding="utf-8").splitlines() if l.strip()]
    else:
        cases = [gen_case(a.seed * 1_000_003 + i) for i in range(a.cases)]
    chunk = max(1, len(cases) // (a.jobs * 4))
    chunks = [cases[i:i + chunk] for i in range(0, len(cases), chunk)]

    failures = []
    stats: dict[str, int] = {}
    with ProcessPoolExecutor(max_workers=a.jobs) as pool:
        for max_lines, trace in ((TRACE_LINES, True), (LONG_LINES, False)):
            rust = rust_batch(a.jeroo, cases, max_lines, trace)
            py = [r for part in pool.map(py_chunk, [(c, max_lines, trace) for c in chunks]) for r in part]
            for case, r, p in zip(cases, rust, py):
                if not trace:
                    kind = next(iter(r))
                    key = kind if kind != "result" else "result:" + r["result"]["outcome"]["kind"]
                    stats[key] = stats.get(key, 0) + 1
                d = first_difference(r, p)
                if d:
                    failures.append((case, f"{'trace' if trace else 'long'} run: {d}"))

    print(f"{len(cases)} cases x 2 runs, {len(failures)} mismatches")
    for k in sorted(stats):
        print(f"  {k:<22} {stats[k]}")
    if failures:
        with open("diff_sims_failures.jsonl", "w", encoding="utf-8") as f:
            for case, why in failures:
                f.write(json.dumps({**case, "why": why}) + "\n")
        for case, why in failures[:10]:
            print(f"\n--- seed {case.get('seed')}: {why}\n{case['code']}")
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
