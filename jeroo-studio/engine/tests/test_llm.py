import base64
import json
import sys
import types

import pytest

from jeroo_engine.__main__ import METHODS
from jeroo_engine.llm import client
from jeroo_engine.llm.schemas import RULES_SCHEMA, to_goal, to_rules
from jeroo_engine.rpc import handle_line

KEY = "sk-ant-test-0123456789abcdef"


def call(method, params):
    return handle_line(json.dumps({"jsonrpc": "2.0", "id": 1, "method": method, "params": params}), METHODS)


def explain_params(**kw):
    return {"task": "explain", "rules": ["No while"], "problems": ["while is used on line 3"], "code": "@PYTHON\n@@\n", **kw}


@pytest.fixture
def mock(tmp_path, monkeypatch):
    def put(answers):
        f = tmp_path / "mock.json"
        f.write_text(json.dumps(answers))
        monkeypatch.setenv("JEROO_LLM_MOCK", str(f))
    return put


def test_preview_is_the_request_and_sending_needs_its_digest(mock):
    mock({"explain": {"summary": "It uses a loop.", "steps": ["Remove the while."]}})
    pre = call("llm.assist", explain_params(dry_run=True))["result"]["preview"]
    assert pre["destination"] == "api.anthropic.com"
    assert pre["model"] == client.DEFAULT_MODEL
    assert "while is used on line 3" in pre["parts"][0]["text"]
    # Without the digest (or with a stale one) nothing is sent.
    assert call("llm.assist", explain_params(dry_run=False, key=KEY))["error"]["code"] == -32602
    assert call("llm.assist", explain_params(dry_run=False, key=KEY, confirm="0" * 16))["error"]["code"] == -32602
    r = call("llm.assist", explain_params(dry_run=False, key=KEY, confirm=pre["digest"]))["result"]
    assert r["provenance"] == "llm" and r["explanation"]["steps"] == ["Remove the while."]
    assert KEY not in json.dumps(r)


def test_rule_answers_become_unconfirmed_llm_rules_and_bad_ones_are_dropped():
    rules, dropped = to_rules({"rules": [
        {"kind": "ban_construct", "item": "while", "max": None, "row": None, "col": None, "names": [],
         "tier": 90, "page": 1, "source_text": "Do not use a while loop.", "confidence": 0.9},
        {"kind": "max_uses", "item": "hop", "max": None, "row": None, "col": None, "names": [],
         "tier": None, "page": 1, "source_text": "", "confidence": 2},
        {"kind": "pick_at", "item": None, "max": None, "row": 3, "col": 40, "names": [],
         "tier": None, "page": None, "source_text": "", "confidence": 0.5},
        {"kind": "rm -rf", "item": None},
    ]})
    assert rules == [{
        "id": "llm1", "kind": "ban_construct", "value": "while", "tier": 90,
        "source_text": "Do not use a while loop.", "page": 1, "confidence": 0.9,
        "confirmed": False, "provenance": "llm",
    }]
    assert len(dropped) == 3


def test_figure_answer_becomes_an_llm_goal():
    rows = ["." * 24] * 24
    rows[2] = "F" + "." * 23
    g = to_goal({"start_jeroos": [{"row": 0, "col": 0, "dir": "EAST"}],
                 "end_jeroos": [{"row": 0, "col": 5, "dir": None}],
                 "end_rows": rows, "confidence": 0.7, "notes": ""}, "m.jev")
    assert g["source"] == "llm" and g["flowers"] == [[2, 0]] and g["end"][0]["dir"] is None
    assert g["start"][0]["flowers"] is None


def test_errors_never_echo_the_key(mock):
    mock({"explain": {"error": f"bad key {KEY}"}})
    pre = call("llm.assist", explain_params())["result"]["preview"]
    r = call("llm.assist", explain_params(dry_run=False, key=KEY, confirm=pre["digest"]))
    assert "error" in r and KEY not in json.dumps(r) and "[key]" in r["error"]["message"]


def test_real_call_shape_uses_structured_output_and_fallbacks(monkeypatch):
    """The request the SDK gets, with a fake `anthropic` module (no network)."""
    seen = {}

    class Block:
        type = "text"
        text = json.dumps({"summary": "s", "steps": []})

    class Resp:
        stop_reason = "end_turn"
        content = [Block()]

    class Msgs:
        def create(self, **kw):
            seen.update(kw)
            return Resp()

    class Fake:
        def __init__(self, api_key, timeout):
            seen["api_key"] = api_key
            self.beta = types.SimpleNamespace(messages=Msgs())

    fake = types.ModuleType("anthropic")
    fake.Anthropic = Fake
    for name in ("AuthenticationError", "PermissionDeniedError", "RateLimitError", "APIStatusError", "APIConnectionError"):
        setattr(fake, name, type(name, (Exception,), {}))
    monkeypatch.setitem(sys.modules, "anthropic", fake)
    monkeypatch.delenv("JEROO_LLM_MOCK", raising=False)
    req = client.build("explain", "", rules=[], problems=[], code="")
    assert client.send("explain", req, KEY) == {"summary": "s", "steps": []}
    assert seen["api_key"] == KEY
    assert seen["model"] == "claude-opus-5-5"
    assert seen["output_config"]["format"]["type"] == "json_schema"
    assert seen["fallbacks"] == "default" and "thinking" not in seen and "tool_choice" not in seen


def test_no_key_is_an_error_not_a_call(monkeypatch):
    monkeypatch.delenv("JEROO_LLM_MOCK", raising=False)
    with pytest.raises(client.AssistError):
        client.send("explain", client.build("explain", ""), "")


def test_rules_schema_is_strict():
    item = RULES_SCHEMA["properties"]["rules"]["items"]
    assert item["additionalProperties"] is False
    assert set(item["required"]) == set(item["properties"])


def test_only_rule_pages_are_sent_and_scanned_pages_go_as_pictures(mock):
    pymupdf = pytest.importorskip("pymupdf")
    doc = pymupdf.open()
    doc.new_page().insert_text((40, 60), "Jeroo history and a story about islands.", fontsize=11)
    doc.new_page().insert_text((40, 60), "For 90% credit you must not use a while loop.", fontsize=11)
    data = base64.b64encode(doc.tobytes()).decode()
    pre = call("llm.assist", {"task": "rules", "data": data})["result"]["preview"]
    texts = [p["text"] for p in pre["parts"] if p["type"] == "text"]
    assert any("--- page 2 ---" in t for t in texts)
    assert not any("--- page 1 ---" in t for t in texts)
    assert not any(p["type"] == "image" for p in pre["parts"])
    mock({"rules": {"rules": [{"kind": "ban_construct", "item": "while", "max": None, "row": None, "col": None,
                               "names": [], "tier": 90, "page": 2, "source_text": "must not use a while loop",
                               "confidence": 0.8}]}})
    r = call("llm.assist", {"task": "rules", "data": data, "dry_run": False, "key": KEY, "confirm": pre["digest"]})
    assert r["result"]["rules"][0]["provenance"] == "llm"
