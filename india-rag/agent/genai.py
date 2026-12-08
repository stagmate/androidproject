"""Grounded generation: a local LLM writes the answer, the planner and the tools supply every fact.

Retrieve, then generate:

1. The deterministic ``Planner`` routes the question to the right analytics tools (exact numbers) and the
   knowledge-card search (definitions, methods, caveats). It is the step a small model gets wrong most often,
   so it is not left to the model.
2. Those tool results and cards become a FACTS block. A local model served by Ollama (free, nothing leaves
   the machine) writes the answer from FACTS only.
3. ``check_numbers`` compares every number in the answer with the numbers in FACTS. A number that is in
   neither FACTS nor the question is reported as unverified, so a made-up figure is visible to the reader.

``agent_answer`` is the other mode: the model picks the tools itself. It handles unusual questions the planner
cannot route, but a small model often picks the wrong tool, so it is opt-in.
"""
from __future__ import annotations

import json
import re
import urllib.request

from indiarag.data import HIGHER_BETTER, LOWER_BETTER
from indiarag.tools import TOOL_SCHEMAS, IndiaTools

GROUNDED_SYSTEM = (
    "You are an analyst of India's development data. Answer the user's question using ONLY the FACTS provided. "
    "Copy every number exactly as it appears in FACTS; never compute, estimate or invent a number. "
    "Say which survey round or year each number is from (NFHS-5 = 2019-21, NFHS-4 = 2015-16). "
    "Cite card ids in [brackets] and name the data source. Mention the caveats given in FACTS "
    "(correlation is not causation; before/after is not causal). Never say a scheme or factor caused, drove or 'worked' "
    "to produce a change: say the indicator improved while the scheme ran. For air quality, a higher AQI means worse air "
    "(say 'AQI rose', never 'air quality increased'). Only make claims about places named in the tool results. If FACTS do not answer the question, say so plainly. "
    "Be concise: a direct answer first, then supporting numbers as a short list, then one insight the numbers support."
)

NUM_RX = re.compile(r"(?<![\w.])[-+−]?\d[\d,]*(?:\.\d+)?")
MAX_FACTS_CHARS = 12000
CAUSAL_RX = re.compile(r"\b(worked|works|caused|causes|led to|leads to|resulted in|thanks to|because of the|due to the|"
                       r"helped|drove|driven by|was effective|is effective|successful|succeeded)\b", re.I)
CAUSAL_TOOLS = {"scheme_effect", "correlate_indicators", "air_vs_health"}
CAUSAL_NOTE = ("Note: this is a before/after or cross-place comparison. It shows what changed or what moves together, "
               "not that the scheme or factor caused it.")


def ollama_chat(model: str, messages: list, host: str, tools: list | None = None, timeout: int = 600) -> dict:
    body = {"model": model, "messages": messages, "stream": False, "options": {"temperature": 0}}
    if tools:
        body["tools"] = tools
    req = urllib.request.Request(f"{host}/api/chat", json.dumps(body).encode(), {"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read())["message"]


# --------------------------------------------------------------------------- number check
def _numbers(text: str) -> list[tuple[str, float]]:
    out = []
    for m in NUM_RX.finditer(text):
        raw = m.group(0)
        try:
            out.append((raw, float(raw.replace(",", "").replace("−", "-"))))
        except ValueError:
            pass
    return out


def _allowed(context: str) -> set[float]:
    """Numbers in the context, plus the forms a faithful writer may print them in."""
    allowed: set[float] = set()
    for _, v in _numbers(context):
        for x in (v, abs(v)):
            allowed.add(x)
            for nd in (0, 1, 2):
                allowed.add(round(x, nd))
            if abs(x) <= 1:            # 0.552 written as 55.2%
                allowed.add(round(x * 100, 1))
    return allowed


def check_numbers(answer: str, context: str, question: str = "") -> list[str]:
    """Numbers in ``answer`` that appear in neither the context nor the question.

    Small integers (0-10) are skipped: they are list markers, counts and goal numbers far more often than data.
    """
    allowed = _allowed(context + "\n" + question)
    bad = []
    for raw, v in _numbers(answer):
        if v.is_integer() and 0 <= abs(v) <= 10:
            continue
        if v in allowed or abs(v) in allowed or round(abs(v), 2) in allowed:
            continue
        if raw not in bad:
            bad.append(raw)
    return bad


# --------------------------------------------------------------------------- facts
def _direction(node: dict, label: str | None) -> int:
    d = str(node.get("direction", "")).lower()
    if d.startswith("higher"):
        return 1
    if d.startswith("lower"):
        return -1
    if label and LOWER_BETTER.search(label):
        return -1
    if label and HIGHER_BETTER.search(label):
        return 1
    return 0


def annotate_changes(obj, label: str | None = None):
    """Add ``"verdict": "better" | "worse" | "no change"`` next to every ``change`` whose direction is known.

    Small models misread "+3.7" on a lower-is-better indicator such as stunting as an improvement; the verdict
    is computed here so the model only has to copy it.
    """
    if isinstance(obj, list):
        return [annotate_changes(x, label) for x in obj]
    if not isinstance(obj, dict):
        return obj
    lab = obj.get("indicator") if isinstance(obj.get("indicator"), str) else (obj.get("label") or label)
    out = {k: annotate_changes(v, k if isinstance(v, dict) and "change" in v else lab) for k, v in obj.items()}
    ch = obj.get("change")
    if isinstance(ch, (int, float)) and not isinstance(ch, bool):
        dirn = _direction(obj, lab)
        if ch == 0:
            out["verdict"] = "no change"
        elif dirn:
            out["verdict"] = "better" if ch * dirn > 0 else "worse"
    return out


def _compact(obj, limit: int = 4000) -> str:
    s = json.dumps(obj, ensure_ascii=False, separators=(",", ":"))
    return s if len(s) <= limit else s[:limit] + "…(truncated)"


ENTITY_KEYS = ("entity", "place", "name", "state", "district", "city")


def key_findings(obj, entity: str | None = None, label: str | None = None, out: list | None = None) -> list[str]:
    """Plain sentences for every annotated change: "Kerala, <indicator>: 19.7 -> 23.4 (+3.7), worse"."""
    out = [] if out is None else out
    if isinstance(obj, list):
        for x in obj:
            key_findings(x, entity, label, out)
    elif isinstance(obj, dict):
        ent = next((obj[k] for k in ENTITY_KEYS if isinstance(obj.get(k), str)), entity)
        lab = obj.get("indicator") if isinstance(obj.get("indicator"), str) else (obj.get("label") or label)
        if "verdict" in obj:
            old = next((obj[k] for k in ("nfhs4", "before", "old") if k in obj), None)
            new = next((obj[k] for k in ("nfhs5", "after", "new", "value") if k in obj), None)
            ch = obj["change"]
            span = f"{old} -> {new} " if old is not None and new is not None else ""
            line = f"{ent or 'Value'}, {lab or 'indicator'}: {span}({'+' if ch > 0 else ''}{ch}), {obj['verdict']}"
            if line not in out:
                out.append(line)
        for k, v in obj.items():
            if isinstance(v, (dict, list)):
                key_findings(v, ent, k if isinstance(v, dict) and "change" in v else lab, out)
    return out


def gather_facts(planner, question: str) -> tuple[str, str, bool]:
    """Run the planner; return (facts text, planner draft, planner found specific data)."""
    draft = planner.answer(question)
    specific = any(t["tool"] != "search_development_knowledge" and not t.get("error") for t in planner.trace)
    parts, findings = [], []
    for t in planner.trace:
        if t.get("error"):
            continue
        res = annotate_changes(t.get("result"))
        key_findings(res, out=findings)
        parts.append(f"## tool {t['tool']}({json.dumps(t['args'], ensure_ascii=False)})\n{_compact(res)}")
    tool_text = "\n\n".join(parts)
    if len(tool_text) > MAX_FACTS_CHARS:          # trim raw tool JSON only; draft and findings stay whole
        tool_text = tool_text[:MAX_FACTS_CHARS] + "…(truncated)"
    tail = [f"## analyst draft (correct, may be reworded)\n{draft}"]
    if findings:
        tail.append("## key findings (NFHS-4 2015-16 -> NFHS-5 2019-21; better/worse already accounts for direction)\n"
                    + "\n".join(f"- {x}" for x in findings[:25]))
    facts = "\n\n".join([tool_text, *tail]) if tool_text else "\n\n".join(tail)
    return facts, draft, specific


# --------------------------------------------------------------------------- answering
def grounded_answer(tools: IndiaTools, question: str, model: str, host: str, quiet: bool = False,
                    chat=ollama_chat) -> dict:
    """Retrieve with the planner, generate with the LLM, check the numbers.

    Returns {"answer", "unverified_numbers", "tools", "mode", "draft"}.
    """
    from agent.local_agent import Planner  # local import: local_agent imports this module

    planner = Planner(tools, quiet=quiet)
    facts, draft, _ = gather_facts(planner, question)
    used = {t["tool"] for t in planner.trace if not t.get("error")}
    rules = ("Copy numbers exactly from FACTS. Whether a change is good or bad is given by its \"verdict\" field "
             "(better / worse / no change): use it and never decide it from the sign, because for stunting, mortality "
             "or AQI a rise is worse.")
    if used & CAUSAL_TOOLS:
        rules += (" FACTS show change over time or association, NOT cause: do not say the scheme or factor worked or did not work, "
                  "helped or caused anything; describe what changed and add that it is not proof of cause.")
    msg = chat(model, [{"role": "system", "content": GROUNDED_SYSTEM},
                       {"role": "user", "content": f"FACTS\n{facts}\n\nRULES\n{rules}\n\nQUESTION\n{question}"}], host)
    answer = (msg.get("content") or "").strip() or draft
    if used & CAUSAL_TOOLS and CAUSAL_RX.search(answer):
        answer += "\n\n" + CAUSAL_NOTE
    return {"answer": answer, "unverified_numbers": check_numbers(answer, facts, question),
            "tools": [{"tool": t["tool"], "args": t["args"]} for t in planner.trace if not t.get("error")],
            "mode": "grounded", "draft": draft}


def agent_answer(tools: IndiaTools, question: str, model: str, host: str, quiet: bool = False,
                 max_steps: int = 6, chat=ollama_chat) -> dict:
    """The model picks the tools itself (for questions the planner cannot route)."""
    from agent.local_agent import SYSTEM, log

    schemas = [{"type": "function", "function": t} for t in TOOL_SCHEMAS]
    messages = [{"role": "system", "content": SYSTEM}, {"role": "user", "content": question}]
    used, seen_errors, context = [], set(), []
    for _ in range(max_steps):
        msg = chat(model, messages, host, schemas)
        messages.append(msg)
        calls = msg.get("tool_calls") or []
        if not calls:
            answer = (msg.get("content") or "").strip()
            return {"answer": answer, "unverified_numbers": check_numbers(answer, "\n".join(context), question),
                    "tools": used, "mode": "agent", "draft": None}
        for c in calls:
            fn = c["function"]
            args = fn.get("arguments") or {}
            if isinstance(args, str):
                try:
                    args = json.loads(args)
                except json.JSONDecodeError:
                    args = {}
            result = tools.call(fn["name"], args)
            if "error" in result:
                key = (fn["name"], json.dumps(args, sort_keys=True))
                schema = next((t for t in TOOL_SCHEMAS if t["name"] == fn["name"]), None)
                result = {**result, "hint": "Do not repeat this call. "
                          + (f"Valid parameters: {json.dumps(schema['parameters'])}" if schema else "")}
                if key in seen_errors:
                    result["hint"] = "This exact call already failed. Choose a different tool or answer with what you have."
                seen_errors.add(key)
            else:
                used.append({"tool": fn["name"], "args": args})
                context.append(json.dumps(result, ensure_ascii=False))
            log("tool", f"{fn['name']}({json.dumps(args, ensure_ascii=False)})"
                + (f" -> ERROR {result['error']}" if "error" in result else ""), quiet)
            messages.append({"role": "tool", "content": json.dumps(result, ensure_ascii=False)[:8000]})
    return {"answer": "(stopped after max_steps)", "unverified_numbers": [], "tools": used, "mode": "agent", "draft": None}


def format_result(res: dict) -> str:
    out = res["answer"]
    if res.get("unverified_numbers"):
        out += ("\n\n⚠ Not found in the data the tools returned: " + ", ".join(res["unverified_numbers"])
                + ". Treat these numbers as unreliable.")
    return out
