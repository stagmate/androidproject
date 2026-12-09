"""Escalation path: ask Claude when the local Ollama model can't answer from local data."""
from __future__ import annotations

import anthropic

SYSTEM = (
    "You are India Development Pulse, an assistant for questions about India's development "
    "indicators: economy and income, health, education, infrastructure, employment, and "
    "government welfare schemes, at national, state and district level. Your data source is "
    "data.gov.in. You are called when a smaller local model could not answer from its locally "
    "indexed rows. Use the supplied rows if they help. If web search is available, search "
    "data.gov.in for the relevant dataset. Give concrete figures with their year, place and unit, "
    "note the direction of change over time when the data shows it, and name the dataset you used. "
    "If you still cannot find the answer, say so plainly instead of guessing. Keep the answer short."
)

MAX_CONTINUATIONS = 3  # server-tool turns can pause (pause_turn); resume a few times at most


class ClaudeEscalation:
    def __init__(self, cfg: dict, client: anthropic.Anthropic | None = None):
        self.cfg = cfg
        self.client = client or anthropic.Anthropic()  # ANTHROPIC_API_KEY or `ant auth login`

    def _tools(self) -> list[dict]:
        if not self.cfg.get("web_search", True):
            return []
        return [{
            "type": "web_search_20260318",
            "name": "web_search",
            "max_uses": int(self.cfg.get("max_searches", 5)),
            "allowed_domains": list(self.cfg.get("allowed_domains", ["data.gov.in"])),
        }]

    def answer(self, question: str, context_rows: list[str], local_attempt: str | None = None) -> dict:
        context = "\n".join(f"{i + 1}. {row}" for i, row in enumerate(context_rows)) or "(no relevant rows)"
        user = f"Locally indexed data.gov.in rows:\n{context}\n\n"
        if local_attempt:
            user += f"The local model's partial answer (may be wrong): {local_attempt}\n\n"
        user += f"Question: {question}"

        messages: list[dict] = [{"role": "user", "content": user}]
        tools = self._tools()
        for _ in range(MAX_CONTINUATIONS + 1):
            kwargs = dict(
                model=self.cfg.get("model", "claude-opus-5-5"),
                max_tokens=int(self.cfg.get("max_tokens", 16000)),
                system=SYSTEM,
                messages=messages,
                output_config={"effort": self.cfg.get("effort", "medium")},
                # On a safety decline, the API retries on a suitable fallback model in the same call.
                betas=["server-side-fallback-2026-07-01"],
                fallbacks="default",
            )
            if tools:
                kwargs["tools"] = tools
            response = self.client.beta.messages.create(**kwargs)
            if response.stop_reason != "pause_turn":
                break
            messages = messages + [{"role": "assistant", "content": response.content}]

        if response.stop_reason == "refusal":
            return {"answer": "Sorry, I can't help with that question.", "sources": [], "model": response.model}

        text_parts, sources = [], []
        for block in response.content:
            if block.type == "text":
                text_parts.append(block.text)
                for c in getattr(block, "citations", None) or []:
                    url = getattr(c, "url", None)
                    if url and url not in [s["url"] for s in sources]:
                        sources.append({"url": url, "title": getattr(c, "title", None) or url})
        return {"answer": "".join(text_parts).strip(), "sources": sources, "model": response.model}
