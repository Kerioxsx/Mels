"""Vision (M6): grid finding, self-calibration, Jeroo direction, Teach,
and the 99% cell-accuracy target on the corpus."""

import json
import sys
import warnings
import zipfile
from pathlib import Path

import pytest

pytest.importorskip("numpy")
try:
    import pymupdf  # noqa: F401
except ImportError:
    pytest.importorskip("fitz")

sys.path.insert(0, str(Path(__file__).parent))
import vision_synth as S  # noqa: E402

from jeroo_engine.vision.grid import find_lattice  # noqa: E402
from jeroo_engine.vision.read import read_figures  # noqa: E402

CORPUS = Path(__file__).resolve().parents[2] / "corpus"
FOUR = [(0, 0, "EAST"), (5, 7, "NORTH"), (12, 3, "SOUTH"), (20, 18, "WEST")]


def score(fig, rows, jeroos):
    """(correct cells, wrong cells as (r, c, want, got)) in map coordinates."""
    want_j = {(r, c): d for r, c, d in jeroos}
    got_j = {(j["row"], j["col"]): j["dir"] for j in fig["jeroos"]}
    ok, bad = 0, []
    for r in range(24):
        for c in range(24):
            if (r, c) in want_j:
                good = got_j.get((r, c)) == want_j[(r, c)]
                w = "J" + want_j[(r, c)][0]
            else:
                good = (r, c) not in got_j and fig["rows"][r][c] == rows[r][c]
                w = rows[r][c]
            ok += good
            if not good:
                g = "J" + got_j[(r, c)][0] if (r, c) in got_j else fig["rows"][r][c]
                bad.append((r, c, w, g))
    return ok, bad


@pytest.mark.parametrize("pitch", [9, 12, 14, 17, 22])
def test_grid_any_cell_size(pitch):
    img = S.render(S.random_map(pitch), FOUR, pitch)
    lat = find_lattice(img)
    assert abs(lat.pitch - pitch) < 0.15 and (lat.rows, lat.cols) == (26, 26), lat


def test_grid_without_inner_water():
    rows = [r.replace("W", ".") for r in S.random_map(3)]
    lat = find_lattice(S.render(rows, FOUR, 14))
    assert abs(lat.pitch - 14) < 0.15, lat


def test_course_style_start_and_end():
    rows = S.random_map(11)
    end = [list(r) for r in rows]
    for r in range(24):
        for c in range(24):
            if end[r][c] == "F" and (r + c) % 2 == 0:
                end[r][c] = "."  # picked
    end = ["".join(r) for r in end]
    end_j = [(r + 1, c, d) for r, c, d in FOUR]
    for r, c, _ in end_j:
        assert end[r][c] != "N" or True
    pdf = S.lab_pdf([(S.render(rows, FOUR), S.render(end, end_j))])
    out = read_figures(pdf, {"Test.jev": S.jev(rows)}, images=False)
    start, finish = out["figures"]
    assert start["role"] == "start" and finish["role"] == "end" and start["map"] == "Test.jev"
    assert score(start, rows, FOUR)[1] == []
    # Under a Jeroo the ground can't be seen; the map's cell is reported.
    end_seen = [list(r) for r in end]
    for r, c, _ in end_j:
        end_seen[r][c] = rows[r][c]
    ok, bad = score(finish, ["".join(r) for r in end_seen], end_j)
    assert bad == [], bad


def test_self_calibration_unusual_palette():
    """Tile looks come from the picture + map, not from built-in colors."""
    rows = S.random_map(5)
    img = S.render(rows, FOUR, 13, S.ODD)
    out = read_figures(S.lab_pdf([(img, img)]), {"Odd.jev": S.jev(rows)}, images=False)
    fig = out["figures"][0]
    assert fig["calibrated"] and fig["map"] == "Odd.jev"
    ok, bad = score(fig, rows, FOUR)
    # Tiles and Jeroo positions are all right; black arrows can't be read
    # by the blue-arrow rule, so only directions may be off (taught later).
    assert all(w.startswith("J") and g.startswith("J") for _, _, w, g in bad), bad


def test_picks_the_right_map():
    a, b = S.random_map(21), S.random_map(22)
    pdf = S.lab_pdf([(S.render(b, FOUR), S.render(b, FOUR)), (S.render(a, FOUR), S.render(a, FOUR))])
    out = read_figures(pdf, {"A.jev": S.jev(a), "B.jev": S.jev(b)}, images=False)
    assert [f["map"] for f in out["figures"]] == ["B.jev", "B.jev", "A.jev", "A.jev"]
    assert all(not f["align"]["ambiguous"] for f in out["figures"])


def teach_until_right(pdf, rows, jeroos, maps=None, limit=40):
    """Play the Teach dialog: read, take the first wrong cell, teach its
    true class, repeat. Returns the number of corrections needed."""
    examples = []
    for n in range(limit + 1):
        fig = read_figures(pdf, maps or {}, examples, images=False)["figures"][0]
        ok, bad = score(fig, rows, jeroos)
        if not bad:
            return n
        r, c, want, _ = bad[0]
        dr, dc = fig["align"]["dr"], fig["align"]["dc"]
        cls = {"N": "net", "W": "water", "F": "flower", ".": "clear"}.get(want) or f"jeroo_{want[1]}"
        examples.append({"page": fig["page"], "index": fig["index"], "r": r + dr, "c": c + dc, "cls": cls})
    raise AssertionError(f"still wrong after {limit} corrections: {bad[:5]}")


def test_teach_reaches_100_percent():
    rows = S.random_map(8)
    img = S.render(rows, FOUR, 14, S.ODD)
    pdf = S.lab_pdf([(img, img)])
    first = read_figures(pdf, {}, images=False)["figures"][0]
    before = score(first, rows, FOUR)[0] / 576
    n = teach_until_right(pdf, rows, FOUR)
    print(f"no-map accuracy {before:.3f}; 100% after {n} corrections")
    assert before < 0.9, "the odd palette should defeat the built-in color rules"
    assert n <= 15


def _corpus():
    labs = []
    for p in sorted((CORPUS / "expected").glob("*/figures.json")):
        exp = json.loads(p.read_text())
        zname, inner = exp["pdf"].split(":", 1)
        zp = CORPUS / zname
        if not zp.exists():
            continue
        z = zipfile.ZipFile(zp)
        lab = p.parent.name
        maps = {n.split("/")[1]: z.read(n).decode() for n in z.namelist() if n.startswith(lab + "/") and n.endswith(".jev")}
        labs.append((lab, z.read(inner), maps, exp["figures"]))
    return labs


def test_corpus_cell_accuracy():
    """At least 99% of cells right (Jeroo position and direction included)."""
    labs = _corpus()
    if not labs:
        pytest.skip("corpus not present")
    ok = total = 0
    report = []
    for lab, pdf, maps, figs in labs:
        with warnings.catch_warnings():
            warnings.simplefilter("ignore")
            got = read_figures(pdf, maps, images=False)["figures"]
        for e in figs:
            g = next(x for x in got if x["page"] == e["page"] and x["index"] == e["index"])
            assert g["map"] == e["map"] and g["role"] == e["role"], (lab, e["index"])
            jj = [(j["row"], j["col"], j["dir"]) for j in e["jeroos"]]
            seen = [list(r) for r in e["rows"]]
            n, bad = score(g, ["".join(r) for r in seen], jj)
            ok += n
            total += 576
            if bad:
                report.append(f"{lab} p{e['page']}#{e['index']}: {bad[:6]}")
    acc = ok / total
    print(f"corpus cell accuracy {acc:.4f} over {total // 576} pictures")
    assert acc >= 0.99, "\n".join(report)


def test_corpus_teach_reaches_100_percent():
    labs = _corpus()
    if not labs:
        pytest.skip("corpus not present")
    lab, pdf, maps, figs = next(l for l in labs if l[0] == "Super_Maze")
    e = figs[0]
    n = teach_until_right(pdf, e["rows"], [(j["row"], j["col"], j["dir"]) for j in e["jeroos"]])
    assert n <= 15


def test_vision_rpc():
    import base64

    from jeroo_engine.__main__ import METHODS
    from jeroo_engine.rpc import handle_line

    rows = S.random_map(31)
    pdf = S.lab_pdf([(S.render(rows, FOUR), S.render(rows, FOUR))])
    req = {"jsonrpc": "2.0", "id": 1, "method": "vision.read", "params": {"data": base64.b64encode(pdf).decode(), "maps": {"M.jev": S.jev(rows)}}}
    r = handle_line(json.dumps(req), METHODS)["result"]
    assert len(r["figures"]) == 2 and r["figures"][0]["map"] == "M.jev"
    assert r["figures"][0]["image"].startswith("iVBOR")  # PNG for the overlay
    assert len(r["figures"][0]["confidence"]) == 24
    bad = handle_line(json.dumps({**req, "params": {**req["params"], "maps": [1]}}), METHODS)
    assert bad["error"]["code"] == -32602


@pytest.mark.parametrize("captions", [("Starting Screen - Example (No Points)", "Ending Screen - Example (No Points)"), None])
def test_start_above_end(captions):
    """Midterm-sheet layout: the ending picture is below the starting one,
    captioned "Starting Screen" / "Ending Screen", or not captioned at all."""
    rows = S.random_map(31)
    end_j = [(r + 1, c, d) for r, c, d in FOUR]
    pdf = S.stacked_pdf(S.render(rows, FOUR), S.render(rows, end_j), captions)
    out = read_figures(pdf, {"KONG1.jev": S.jev(rows)}, images=False)
    start, finish = out["figures"]
    assert (start["role"], finish["role"]) == ("start", "end")
    assert start["map"] == finish["map"] == "KONG1.jev"
    assert start["align"]["score"] < 0.3 and finish["align"]["score"] < 0.3
