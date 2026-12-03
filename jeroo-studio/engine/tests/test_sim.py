"""Reference simulator tests. The course's real solutions must reach the PDF
end states, and the trace must equal the Rust golden trace byte for byte."""

import json
from pathlib import Path

import pytest

from jeroo_engine.sim import simulate
from jeroo_engine.sim.island import Island, parse_jev, write_jev, JevError
from jeroo_engine.sim.lang import CompileError, parse
from jeroo_engine.sim.run import RunOptions, run

FIX = Path(__file__).resolve().parents[2] / "crates" / "jeroo-core" / "tests" / "fixtures"


def fx(name: str) -> str:
    return (FIX / name).read_text(encoding="utf-8")


def lab(code: str, map_name: str) -> dict:
    r = simulate(fx(code), fx(map_name))
    assert "result" in r, r
    return r["result"]


def end(r: dict):
    assert r["outcome"] == {"kind": "finished"}, r["outcome"]
    j = r["jeroos"][0]
    return j["row"], j["col"], j["dir"]


def test_maps_roundtrip():
    for m in ["RealMaze.jev", "RealMaze2.jev", "SuperMaze.jev", "MazeFour.jev", "Harvester2a.jev", "Harvester2b.jev", "Beautify.jev"]:
        assert write_jev(parse_jev(fx(m))) == fx(m).replace("\r\n", "\n")


def test_real_maze_both_maps():
    assert end(lab("Real_Maze.jsc", "RealMaze.jev"))[:2] == (9, 16)
    assert end(lab("Real_Maze.jsc", "RealMaze2.jev"))[:2] == (6, 17)


def test_maze_four():
    r = lab("Maze_Four.jsc", "MazeFour.jev")
    assert end(r) == (12, 11, "WEST")
    assert r["island"]["cells"] == parse_jev(fx("MazeFour.jev")).cells


def test_super_maze():
    assert end(lab("Super_Maze.jsc", "SuperMaze.jev")) == (14, 14, "EAST")


def test_harvester_both_fields():
    for m in ["Harvester2a.jev", "Harvester2b.jev"]:
        r = lab("Harvester.jsc", m)
        assert end(r) == (23, 0, "WEST")
        assert r["island"]["cells"].count("flower") == 0
        assert r["jeroos"][0]["flowers"] == parse_jev(fx(m)).count("flower")
        assert r["warnings"] == []


def test_uploaded_beautify_crashes_column_first():
    r = lab("Beautify_def_main.jsc", "Beautify.jev")
    assert r["outcome"]["kind"] == "crashed"
    assert r["outcome"]["cause"] == "off_island"


def test_golden_trace_matches_rust():
    r = lab("Real_Maze.jsc", "RealMaze.jev")
    actions = [s for s in r["trace"] if s["type"] != "line"]
    golden = json.loads(fx("golden/real_maze_trace.json"))
    assert actions == golden


def go(src_main: str, methods: str = "", isl: Island | None = None, **kw) -> dict:
    prog = parse(f"@PYTHON\n{methods}@@\n{src_main}")
    return run(prog, isl or Island(), RunOptions(**kw))


def test_crashes():
    isl = Island()
    isl.set((0, 1), "net")
    r = go("j = Jeroo()\nj.hop()\n", isl=isl)
    assert r["outcome"] == {"kind": "crashed", "jeroo": 0, "cause": "net", "line": 4, "at": [0, 1]}
    r = go("j = Jeroo(0, 0, NORTH)\nj.hop()\n")
    assert r["outcome"]["cause"] == "off_island"
    r = go("a = Jeroo(0, 0)\nb = Jeroo(0, 2)\na.hop(2)\n")
    assert r["outcome"]["cause"] == "jeroo" and r["jeroos"][0]["col"] == 1


def test_edge_reads_as_water():
    m = "def t(self):\n    if self.isWater(AHEAD) and not self.isClear(AHEAD):\n        self.plant()\n"
    r = go("j = Jeroo(0, 0, NORTH, 1)\nj.t()\n", m)
    assert r["jeroos"][0]["flowers"] == 0


def test_step_limit_and_recursion():
    r = go("j = Jeroo(5, 5)\nj.spin()\n", "def spin(self):\n    while self.isClear(AHEAD):\n        self.turn(LEFT)\n", max_lines=1000, trace=False)
    assert r["outcome"] == {"kind": "step_limit", "limit": 1000}
    assert r["lines_executed"] == 1001
    r = go("j = Jeroo(5, 5)\nj.r()\n", "def r(self):\n    self.turn(LEFT)\n    self.r()\n")
    assert r["outcome"]["kind"] == "error"
    assert "500 levels" in r["outcome"]["message"]


def test_huge_constructor_does_not_wrap():
    r = go("j = Jeroo(4294967296, 0)\n")
    assert r["outcome"]["kind"] == "error"


def test_compile_errors_match_rust_wording():
    with pytest.raises(CompileError) as e:
        parse("@PYTHON\ndef a(self):\n    while self.isClear(AHEAD)\n        self.hop()\n@@\n")
    assert str(e.value) == "line 3: missing colon after `while` condition"
    with pytest.raises(CompileError) as e:
        parse("@@\nx = Jeroo(\n")
    assert (e.value.line, e.value.message) == (3, "missing `)` before end of file")


def test_map_errors():
    rows = ["." * 24] * 24
    rows[3] = "." * 7 + "J" + "." * 16
    with pytest.raises(JevError, match=r"unknown character 'J' at row 3, column 7"):
        parse_jev("\n".join(rows))
