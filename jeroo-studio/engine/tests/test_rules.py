"""Rule extraction: synthetic sentences and the hand-labeled corpus."""

import json
import warnings
import zipfile
from pathlib import Path

import pytest

from jeroo_engine.text.normalize import items_from_pages
from jeroo_engine.text.numbers import to_int
from jeroo_engine.text.rules import extract, rules_in

HERE = Path(__file__).resolve().parent
CORPUS = HERE.parents[1] / "corpus"
SENTENCES = json.loads((HERE / "data" / "rule_sentences.json").read_text())


def test_numbers():
    assert to_int("twelve") == 12 and to_int("a single") == 1 and to_int("7") == 7


def test_normalize_joins_bullets_and_strips_zero_width():
    raw = "To get 80% credit\n●\nYou​ can​ only use one hop() - having the hop() in another action and\nthen calling it\nStarting island\nEnding island\n"
    items = items_from_pages([raw])
    assert [(i.text, i.level) for i in items] == [
        ("To get 80% credit", 0),
        ("You can only use one hop() - having the hop() in another action and then calling it", 1),
        ("Starting island", 0),
        ("Ending island", 0),
    ]


def test_bullet_variants():
    items = items_from_pages(["\u00b7 Use only one hop()\n\uf0b7 No elif\n\u2023 x\n"])
    assert [i.level for i in items] == [1, 1, 1]


@pytest.mark.parametrize("sentence,expected", SENTENCES, ids=[s[0][:40] for s in SENTENCES])
def test_sentence(sentence, expected):
    got = [[k, v] for k, v in rules_in(sentence)]
    if not expected:
        assert got == []
    else:
        assert got == expected


def test_tiers_and_dedup():
    pages = ["To get 90% credit\n●\nUse only one hop()\nTo get 100% credit\n●\nUse only one hop()\n●\nYou must only ever think hard\n"]
    r = extract(pages)
    assert [(x["kind"], x["tier"]) for x in r["rules"]] == [("max_uses", 90), ("custom", 100)]
    assert r["rules"][1]["confidence"] <= 0.4 and r["uncertain"]


def _key(r):
    return (r["kind"], json.dumps(r["value"], sort_keys=True), r["tier"], r["page"])


def _pdf_bytes(ref: str) -> bytes | None:
    if ":" in ref:
        zname, inner = ref.split(":", 1)
        zp = CORPUS / zname
        return zipfile.ZipFile(zp).read(inner) if zp.exists() else None
    p = CORPUS / ref
    return p.read_bytes() if p.exists() else None


def corpus_labs():
    return sorted(p.parent.name for p in (CORPUS / "expected").glob("*/rules.json"))


def test_corpus_accuracy():
    """At least 95% exact match (kind, value, tier, page) over the labeled corpus."""
    pytest.importorskip("pymupdf" if __import__("importlib").util.find_spec("pymupdf") else "fitz")
    from jeroo_engine.text.extract import pages_text

    tp = total = 0
    seen = 0
    report = []
    for lab in corpus_labs():
        exp = json.loads((CORPUS / "expected" / lab / "rules.json").read_text())
        data = _pdf_bytes(exp["pdf"])
        if data is None:
            continue
        seen += 1
        with warnings.catch_warnings():
            warnings.simplefilter("ignore")
            pages = [p.text for p in pages_text(data)]
        got = {_key(r) for r in extract(pages)["rules"]}
        want = {_key(r) for r in exp["rules"]}
        tp += len(got & want)
        total += len(got | want)
        report.append(f"{lab}: missed {sorted(want - got)} extra {sorted(got - want)}")
    if not seen:
        pytest.skip("corpus PDFs not present")
    acc = tp / total if total else 1.0
    print(f"corpus rule accuracy {acc:.3f} over {seen} labs")
    assert acc >= 0.95, "\n".join(report)
