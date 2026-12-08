"""Grounded generation, without a real model: a fake chat function stands in for Ollama."""
import pytest

from agent import genai
from indiarag.tools import IndiaTools


@pytest.fixture(scope="module")
def tools():
    return IndiaTools()


def test_check_numbers_flags_only_invented_values():
    ctx = '{"nfhs5": 42.9, "nfhs4": 48.3, "change": -5.4, "r": -0.552}'
    ok = "Stunting fell from 48.3% to 42.9% (-5.4 points); r = -0.55, i.e. 55.2% in magnitude, over 3 surveys."
    assert genai.check_numbers(ok, ctx) == []
    assert genai.check_numbers("Stunting is 37.1% in Bihar.", ctx) == ["37.1"]
    assert genai.check_numbers("In 2019 it was 42.9.", ctx, question="What changed since 2019?") == []


def test_annotate_changes_uses_direction():
    res = {"rows": [{"entity": "Kerala",
                     "Children under 5 years who are stunted (height-for-age) (%)": {"nfhs5": 23.4, "nfhs4": 19.7, "change": 3.7},
                     "Institutional births (%)": {"nfhs5": 99.8, "nfhs4": 99.8, "change": 0.0}}]}
    out = genai.annotate_changes(res)
    row = out["rows"][0]
    assert row["Children under 5 years who are stunted (height-for-age) (%)"]["verdict"] == "worse"
    assert row["Institutional births (%)"]["verdict"] == "no change"
    lines = genai.key_findings(out)
    assert lines[0].startswith("Kerala, Children under 5 years who are stunted") and lines[0].endswith("(+3.7), worse")


def test_grounded_answer_passes_tool_facts_and_flags_hallucination(tools):
    seen = {}

    def fake_chat(model, messages, host, schemas=None):
        seen["prompt"] = messages[-1]["content"]
        return {"role": "assistant", "content": "Bihar stunting: 48.3 -> 42.9 (NFHS-5). Also 99.9% of girls are tall."}

    res = genai.grounded_answer(tools, "How has stunting changed in Bihar?", "fake", "http://x", quiet=True, chat=fake_chat)
    assert res["mode"] == "grounded"
    assert res["tools"][0]["tool"] == "get_indicator"
    assert "42.9" in seen["prompt"] and "key findings" in seen["prompt"] and "better" in seen["prompt"]
    assert res["unverified_numbers"] == ["99.9"]
    assert "99.9" in genai.format_result(res)


def test_scheme_answer_gets_causal_caveat(tools):
    def fake_chat(model, messages, host, schemas=None):
        assert "NOT cause" in messages[-1]["content"]
        return {"role": "assistant", "content": "Yes, Ujjwala worked."}

    res = genai.grounded_answer(tools, "Did Ujjwala work?", "fake", "http://x", quiet=True, chat=fake_chat)
    assert res["answer"].endswith(genai.CAUSAL_NOTE)


def test_agent_mode_hints_after_bad_arguments(tools):
    calls = []

    def fake_chat(model, messages, host, schemas=None):
        calls.append(messages[-1])
        if len(calls) == 1:
            return {"role": "assistant", "content": "", "tool_calls": [
                {"function": {"name": "get_indicator", "arguments": {"place": "Bihar", "indicator": "stunting", "year": 2019}}}]}
        if len(calls) == 2:
            assert "hint" in calls[-1]["content"]
            return {"role": "assistant", "content": "", "tool_calls": [
                {"function": {"name": "get_indicator", "arguments": {"place": "Bihar", "indicator": "stunting"}}}]}
        return {"role": "assistant", "content": "Bihar: 42.9% (NFHS-5)."}

    res = genai.agent_answer(tools, "stunting in Bihar?", "fake", "http://x", quiet=True, chat=fake_chat)
    assert res["mode"] == "agent" and res["tools"] == [{"tool": "get_indicator", "args": {"place": "Bihar", "indicator": "stunting"}}]
    assert res["unverified_numbers"] == []


def test_chat_server_planner_mode_and_page():
    from fastapi.testclient import TestClient

    from server.chat_server import app

    c = TestClient(app)
    assert "Ask India" in c.get("/").text
    r = c.post("/api/ask", json={"question": "What is Bihar's SDG score?", "mode": "planner"}).json()
    assert r["mode"] == "planner" and "26.6" in r["answer"]
    assert c.post("/api/ask", json={"question": " ", "mode": "planner"}).status_code == 400


def test_facts_keep_the_draft_and_catch_a_misquoted_value(tools, monkeypatch):
    from agent.local_agent import Planner

    monkeypatch.setattr(genai, "MAX_FACTS_CHARS", 200)          # force the tool JSON to be trimmed
    facts, draft, _ = genai.gather_facts(Planner(tools, quiet=True), "Which districts are most like Araria?")
    assert draft in facts and "…(truncated)" in facts
    # Darbhanga's z is -1.298, printed as -1.30; a model that writes -1.29 (seen with qwen2.5:3b) is flagged
    assert "-1.30" in draft and genai.check_numbers("Darbhanga: wellbeing z -1.29", facts) == ["-1.29"]
