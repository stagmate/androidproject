"""Routing: retrieve -> try Ollama -> escalate to Claude when the local model doesn't know."""
from __future__ import annotations

import logging

from .ollama_client import Ollama
from .store import VectorStore

log = logging.getLogger("pulse")

LOCAL_SYSTEM = (
    "You are India Development Pulse. You answer questions about India's development indicators using ONLY the numbered data.gov.in rows provided. "
    "Set answerable=true only if the rows contain the facts needed to answer fully and exactly. "
    "If the rows are unrelated, incomplete, or you would have to guess, set answerable=false and "
    "leave answer empty. Cite the row numbers you used in used_rows."
)

LOCAL_SCHEMA = {
    "type": "object",
    "properties": {
        "answerable": {"type": "boolean"},
        "answer": {"type": "string"},
        "used_rows": {"type": "array", "items": {"type": "integer"}},
    },
    "required": ["answerable", "answer", "used_rows"],
}


class QAPipeline:
    def __init__(self, cfg: dict, ollama: Ollama, store: VectorStore, claude=None):
        self.cfg = cfg
        self.ollama = ollama
        self.store = store
        self.claude = claude  # ClaudeEscalation or None when disabled

    def ask(self, question: str) -> dict:
        r = self.cfg.get("retrieval", {})
        hits = []
        if len(self.store):
            qvec = self.ollama.embed([question])[0]
            hits = self.store.search(qvec, int(r.get("top_k", 8)))
        relevant = [(s, p) for s, p in hits if s >= float(r.get("min_score", 0.45))]
        rows = [p["text"] for _, p in relevant]

        local, reason = None, "no relevant local data"
        if relevant:
            try:
                numbered = "\n".join(f"{i + 1}. {t}" for i, t in enumerate(rows))
                local = self.ollama.chat_json(LOCAL_SYSTEM, f"Rows:\n{numbered}\n\nQuestion: {question}",
                                              LOCAL_SCHEMA)
            except Exception as e:  # Ollama down or returned bad JSON: escalate rather than fail
                log.warning("local model failed: %s", e)
                reason = f"local model error: {e}"
            if local and local.get("answerable") and local.get("answer", "").strip():
                used = [i for i in local.get("used_rows", []) if 1 <= i <= len(relevant)] or \
                       list(range(1, len(relevant) + 1))
                return {
                    "answer": local["answer"].strip(),
                    "answered_by": f"ollama:{self.ollama.chat_model}",
                    "escalated": False,
                    "sources": [_source(relevant[i - 1][1]) for i in used],
                }
            if local:
                reason = "local model said it could not answer"

        if not self.claude:
            return {"answer": "I don't know - the local data doesn't cover this question.",
                    "answered_by": f"ollama:{self.ollama.chat_model}", "escalated": False,
                    "reason": reason, "sources": []}

        log.info("escalating to Claude: %s", reason)
        out = self.claude.answer(question, rows, (local or {}).get("answer") or None)
        return {"answer": out["answer"], "answered_by": f"claude:{out['model']}", "escalated": True,
                "reason": reason,
                "sources": [_source(p) for _, p in relevant] + out["sources"]}


def _source(p: dict) -> dict:
    return {"title": p.get("dataset_title"),
            "url": f"https://data.gov.in/resource/{p.get('resource_id')}", "row": p.get("text")}
