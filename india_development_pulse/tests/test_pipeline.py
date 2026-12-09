"""Offline tests: Ollama, data.gov.in and Claude are all faked."""
from types import SimpleNamespace

from pulse.datagov import Dataset, record_to_text
from pulse.pipeline import QAPipeline
from pulse.store import VectorStore

CFG = {"retrieval": {"top_k": 3, "min_score": 0.5}}


class FakeOllama:
    chat_model = "fake"

    def __init__(self, reply=None, fail=False):
        self.reply, self.fail, self.calls = reply, fail, 0

    def embed(self, texts):
        # "literacy" questions/rows -> [1,0]; anything else -> [0,1]
        return [[1.0, 0.0] if "literacy" in t.lower() else [0.0, 1.0] for t in texts]

    def chat_json(self, system, user, schema):
        self.calls += 1
        if self.fail:
            raise ConnectionError("ollama down")
        return self.reply


class FakeClaude:
    def __init__(self):
        self.calls = []

    def answer(self, question, rows, local_attempt=None):
        self.calls.append((question, rows, local_attempt))
        return {"answer": "from claude", "sources": [{"url": "https://data.gov.in/x", "title": "x"}],
                "model": "claude-opus-5-5"}


def make_store():
    s = VectorStore()
    s.add([[1.0, 0.0]], [{"text": "[Literacy rate by state] State: Kerala; Year: 2011; Literacy rate (%): 94.0",
                          "resource_id": "r1", "dataset_title": "Literacy rate by state"}])
    return s


def test_local_answer_when_model_knows():
    o = FakeOllama({"answerable": True, "answer": "94.0%", "used_rows": [1]})
    c = FakeClaude()
    out = QAPipeline(CFG, o, make_store(), c).ask("Literacy rate of Kerala in 2011?")
    assert out["escalated"] is False and out["answer"] == "94.0%"
    assert out["sources"][0]["url"].endswith("/r1") and not c.calls


def test_escalates_when_model_says_unanswerable():
    o = FakeOllama({"answerable": False, "answer": "", "used_rows": []})
    c = FakeClaude()
    out = QAPipeline(CFG, o, make_store(), c).ask("Literacy rate trend in Kerala since 1951?")
    assert out["escalated"] and out["answer"] == "from claude"
    assert c.calls[0][1] == [make_store().passages[0]["text"]]  # Claude gets the local rows


def test_escalates_without_calling_llm_when_nothing_relevant():
    o = FakeOllama({"answerable": True, "answer": "made up", "used_rows": [1]})
    c = FakeClaude()
    out = QAPipeline(CFG, o, make_store(), c).ask("Infant mortality rate in Assam?")
    assert out["escalated"] and o.calls == 0 and c.calls[0][1] == []


def test_escalates_when_ollama_errors():
    c = FakeClaude()
    out = QAPipeline(CFG, FakeOllama(fail=True), make_store(), c).ask("literacy?")
    assert out["escalated"] and "error" in out["reason"]


def test_no_claude_returns_dont_know():
    o = FakeOllama({"answerable": False, "answer": "", "used_rows": []})
    out = QAPipeline(CFG, o, make_store(), None).ask("literacy?")
    assert out["escalated"] is False and "don't know" in out["answer"]


def test_record_to_text_uses_field_names_and_skips_blanks():
    ds = Dataset("r", "Prices", "", [], {"modal_price": "Modal Price"})
    assert record_to_text(ds, {"modal_price": "10", "x": "", "y": "NA"}) == "[Prices] Modal Price: 10"


def test_store_roundtrip(tmp_path):
    s = make_store()
    s.save(tmp_path)
    s2 = VectorStore.load(tmp_path)
    assert len(s2) == 1 and s2.search([1, 0], 1)[0][0] > 0.99


def test_claude_client_resumes_pause_turn_and_collects_citations():
    from pulse.claude_client import ClaudeEscalation

    cite = SimpleNamespace(url="https://data.gov.in/d", title="D")
    paused = SimpleNamespace(stop_reason="pause_turn", content=[], model="m")
    done = SimpleNamespace(stop_reason="end_turn", model="m",
                           content=[SimpleNamespace(type="text", text="42", citations=[cite])])
    calls = []

    class FakeMessages:
        def create(self, **kw):
            calls.append(kw)
            return paused if len(calls) == 1 else done

    client = SimpleNamespace(beta=SimpleNamespace(messages=FakeMessages()))
    out = ClaudeEscalation({"model": "claude-opus-5-5"}, client=client).answer("q", ["row"])
    assert out == {"answer": "42", "sources": [{"url": "https://data.gov.in/d", "title": "D"}], "model": "m"}
    assert len(calls) == 2 and calls[1]["messages"][-1]["role"] == "assistant"
    assert calls[0]["tools"][0]["allowed_domains"] == ["data.gov.in"]
    assert calls[0]["fallbacks"] == "default"
