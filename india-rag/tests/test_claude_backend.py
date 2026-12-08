"""Claude backend, without network: a fake client returns scripted Messages API responses."""
from types import SimpleNamespace as NS

import pytest

from agent import claude_backend as cb
from agent import genai
from indiarag.tools import IndiaTools


@pytest.fixture(scope="module")
def tools():
    return IndiaTools()


def text(t):
    return NS(type="text", text=t)


def tool_use(id_, name, input_):
    return NS(type="tool_use", id=id_, name=name, input=input_)


def resp(*content, stop="end_turn", details=None):
    return NS(content=list(content), stop_reason=stop, stop_details=details)


class FakeClient:
    def __init__(self, responses):
        self.responses = list(responses)
        self.requests = []
        self.beta = NS(messages=NS(create=self._create))

    def _create(self, **kw):
        self.requests.append({**kw, "messages": list(kw["messages"])})  # the SDK serializes at call time
        return self.responses.pop(0)


def test_tool_schemas_convert():
    t = cb.claude_tools()
    assert {"name", "description", "input_schema"} == set(t[0]) and len(t) == len(cb.TOOL_SCHEMAS)


def test_grounded_claude_request_shape_and_number_check(tools):
    fake = FakeClient([resp(text("Bihar stunting fell from 48.3 to 42.9 (NFHS-5); 12.5% of girls are tall."))])
    res = cb.grounded_answer_claude(tools, "How has stunting changed in Bihar?", quiet=True, client=fake)
    req = fake.requests[0]
    assert req["model"] == "claude-opus-5-5" and req["system"] == genai.GROUNDED_SYSTEM
    assert [m["role"] for m in req["messages"]] == ["user"] and "key findings" in req["messages"][0]["content"]
    assert req["fallbacks"] == "default" and req["betas"] == [cb.FALLBACK_BETA]
    assert "temperature" not in req and "tool_choice" not in req       # both rejected by claude-opus-5-5
    assert res["backend"] == "claude" and res["unverified_numbers"] == ["12.5"]


def test_grounded_claude_refusal_shows_facts(tools):
    fake = FakeClient([resp(stop="refusal", details=NS(category="cyber"))])
    res = cb.grounded_answer_claude(tools, "What is Bihar's SDG score?", quiet=True, client=fake)
    assert res["answer"].startswith("Claude declined") and "26.6" in res["answer"]


def test_agent_claude_runs_tools_and_returns_results_in_one_message(tools):
    fake = FakeClient([
        resp(tool_use("t1", "get_indicator", {"place": "Bihar", "indicator": "stunting"}),
             tool_use("t2", "get_indicator", {"place": "Atlantis", "indicator": "stunting"}), stop="tool_use"),
        resp(text("Bihar: 42.9% stunted in NFHS-5 (2019-21), down from 48.3.")),
    ])
    res = cb.agent_answer_claude(tools, "Stunting in Bihar?", quiet=True, client=fake)
    second = fake.requests[1]["messages"]
    assert [m["role"] for m in second] == ["user", "assistant", "user"]
    results = second[2]["content"]
    assert [r["tool_use_id"] for r in results] == ["t1", "t2"]
    assert results[0]["is_error"] is False and results[1]["is_error"] is True and "hint" in results[1]["content"]
    assert res["tools"] == [{"tool": "get_indicator", "args": {"place": "Bihar", "indicator": "stunting"}}]
    assert res["unverified_numbers"] == [] and fake.requests[0]["tools"][0]["input_schema"]


def test_chat_server_claude_without_key_is_a_clear_503(monkeypatch):
    from fastapi.testclient import TestClient

    from server import chat_server

    def no_key(*a, **k):
        raise TypeError("Could not resolve authentication method")

    monkeypatch.setattr(chat_server.claude_backend, "grounded_answer_claude", no_key)
    r = TestClient(chat_server.app).post("/api/ask", json={"question": "Bihar SDG score?", "backend": "claude"})
    assert r.status_code == 503 and "ANTHROPIC_API_KEY" in r.json()["detail"]
