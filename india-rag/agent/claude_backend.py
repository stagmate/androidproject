"""Claude (Anthropic API) backend for india-rag: the same two modes as the Ollama backend in agent/genai.py.

* ``grounded_answer_claude``: the planner retrieves, Claude writes the answer from the FACTS, every number in the
  answer is checked against the tool output (reuses genai.grounded_answer with a Claude chat function).
* ``agent_answer_claude``: Claude picks and calls the india-rag tools itself (Messages API tool use, manual loop so
  each call is logged, bad arguments get a hint, and tool output feeds the number check).

Credentials: the SDK reads ANTHROPIC_API_KEY (or an ``ant auth login`` profile). Unlike Ollama, the question and the
facts are sent to Anthropic's API; the data is public OGD data, but the questions leave the machine.

Settings (environment): INDIARAG_CLAUDE_MODEL (default claude-opus-5-5), INDIARAG_CLAUDE_EFFORT (default medium).
"""
from __future__ import annotations

import json
import os

import anthropic

from agent import genai
from indiarag.tools import TOOL_SCHEMAS, IndiaTools

DEFAULT_MODEL = os.environ.get("INDIARAG_CLAUDE_MODEL", "claude-opus-5-5")
EFFORT = os.environ.get("INDIARAG_CLAUDE_EFFORT", "medium")      # low | medium | high | xhigh | max
FALLBACK_BETA = "server-side-fallback-2026-07-01"


def _client() -> anthropic.Anthropic:
    return anthropic.Anthropic()


def claude_tools() -> list[dict]:
    """india-rag's OpenAI-style schemas in Messages API form."""
    return [{"name": t["name"], "description": t["description"], "input_schema": t["parameters"]} for t in TOOL_SCHEMAS]


def _create(client, model: str, system: str, messages: list, tools: list | None = None):
    kwargs = dict(model=model, max_tokens=16000, system=system, messages=messages,
                  output_config={"effort": EFFORT},
                  cache_control={"type": "ephemeral"},         # tools + system prompt are the same on every call
                  # on a safety refusal, re-run the request on a fallback model inside the same call
                  betas=[FALLBACK_BETA], fallbacks="default")
    if tools:
        kwargs["tools"] = tools
    return client.beta.messages.create(**kwargs)


def _text(response) -> str:
    return "\n".join(b.text for b in response.content if b.type == "text").strip()


def _refusal_note(response) -> str:
    cat = getattr(getattr(response, "stop_details", None), "category", None)
    return f"Claude declined to answer this question{f' ({cat})' if cat else ''}."


class ClaudeChat:
    """A ``chat`` function for genai.grounded_answer: Ollama-style messages in, {"content": text} out."""

    def __init__(self, client=None):
        self.client = client or _client()
        self.last = None

    def __call__(self, model, messages, host=None, schemas=None):
        system = "\n\n".join(m["content"] for m in messages if m["role"] == "system")
        convo = [{"role": m["role"], "content": m["content"]} for m in messages if m["role"] != "system"]
        self.last = _create(self.client, model, system, convo)
        if self.last.stop_reason == "refusal":
            return {"role": "assistant", "content": ""}      # grounded_answer then shows the planner's facts
        return {"role": "assistant", "content": _text(self.last)}


def grounded_answer_claude(tools: IndiaTools, question: str, model: str | None = None, quiet: bool = False,
                           client=None) -> dict:
    chat = ClaudeChat(client)
    res = genai.grounded_answer(tools, question, model or DEFAULT_MODEL, host=None, quiet=quiet, chat=chat)
    res["backend"] = "claude"
    if chat.last is not None and chat.last.stop_reason == "refusal":
        res["answer"] = f"{_refusal_note(chat.last)} The facts the tools returned:\n\n{res['answer']}"
    return res


def agent_answer_claude(tools: IndiaTools, question: str, model: str | None = None, quiet: bool = False,
                        max_steps: int = 8, client=None) -> dict:
    """Claude chooses the tools. Manual loop: every tool call is logged and its output kept for the number check."""
    from agent.local_agent import SYSTEM, log

    client = client or _client()
    model = model or DEFAULT_MODEL
    schemas = claude_tools()
    messages = [{"role": "user", "content": question}]
    used, context = [], []
    for _ in range(max_steps):
        response = _create(client, model, SYSTEM, messages, schemas)
        if response.stop_reason == "refusal":
            return {"answer": _refusal_note(response), "unverified_numbers": [], "tools": used,
                    "mode": "agent", "backend": "claude", "draft": None}
        messages.append({"role": "assistant", "content": response.content})   # keep thinking blocks as returned
        if response.stop_reason == "pause_turn":
            continue
        calls = [b for b in response.content if b.type == "tool_use"]
        if not calls:
            answer = _text(response)
            if response.stop_reason == "max_tokens":
                answer += "\n\n(Answer cut off at the output limit.)"
            return {"answer": answer, "unverified_numbers": genai.check_numbers(answer, "\n".join(context), question),
                    "tools": used, "mode": "agent", "backend": "claude", "draft": None}
        results = []
        for c in calls:                                      # all results go back in one user message
            args = c.input if isinstance(c.input, dict) else {}
            result = tools.call(c.name, args)
            ok = "error" not in result
            if ok:
                used.append({"tool": c.name, "args": args})
                context.append(json.dumps(result, ensure_ascii=False))
            else:
                schema = next((t for t in TOOL_SCHEMAS if t["name"] == c.name), None)
                if schema:
                    result = {**result, "hint": f"Valid parameters: {json.dumps(schema['parameters'])}"}
            log("tool", f"{c.name}({json.dumps(args, ensure_ascii=False)})" + ("" if ok else f" -> ERROR {result['error']}"), quiet)
            results.append({"type": "tool_result", "tool_use_id": c.id,
                            "content": json.dumps(result, ensure_ascii=False)[:20000], "is_error": not ok})
        messages.append({"role": "user", "content": results})
    return {"answer": "(stopped after max_steps)", "unverified_numbers": [], "tools": used, "mode": "agent",
            "backend": "claude", "draft": None}
