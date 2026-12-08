#!/usr/bin/env python
"""Evaluate the generative (LLM) answers on the same 20 end-to-end questions as scripts/evaluate.py.

For each question and model, in grounded mode (planner retrieves, LLM writes):
  * value: every expected value (computed straight from the raw JSON) appears in the LLM's answer
  * unverified: numbers in the answer that are not in the facts the tools returned (possible hallucinations)
  * latency on this machine

Needs a running Ollama (127.0.0.1:11434) with the models pulled.

    python scripts/evaluate_llm.py --models qwen2.5:3b qwen2.5:7b     # writes results/eval_llm.{json,md}
"""
from __future__ import annotations

import argparse
import json
import os
import statistics
import sys
import time
from pathlib import Path

os.environ.setdefault("HF_HUB_DISABLE_PROGRESS_BARS", "1")
os.environ.setdefault("TRANSFORMERS_VERBOSITY", "error")
ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "scripts"))

from agent.genai import grounded_answer  # noqa: E402
from evaluate import independent_expectations  # noqa: E402
from indiarag.tools import IndiaTools  # noqa: E402


def run(tools, cases, model, host):
    rows = []
    for c in cases:
        t0 = time.perf_counter()
        try:
            r = grounded_answer(tools, c["q"], model, host, quiet=True)
            ans, bad = r["answer"], r["unverified_numbers"]
        except Exception as e:  # noqa: BLE001
            ans, bad = f"EXCEPTION {type(e).__name__}: {e}", []
        s = time.perf_counter() - t0
        rows.append({"q": c["q"], "expect": c["expect"], "value_ok": all(e in ans for e in c["expect"]),
                     "missing": [e for e in c["expect"] if e not in ans], "unverified": bad, "s": round(s, 1),
                     "answer": ans})
        print(f"[{model}] {'ok ' if rows[-1]['value_ok'] else 'MISS'} {len(bad)} unverified {s:5.1f}s  {c['q']}", flush=True)
    n = len(rows)
    return {"n": n, "value_accuracy": round(sum(r["value_ok"] for r in rows) / n, 3),
            "answers_with_unverified": sum(bool(r["unverified"]) for r in rows),
            "p50_s": round(statistics.median(r["s"] for r in rows), 1), "rows": rows}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--models", nargs="+", default=["qwen2.5:7b"])
    ap.add_argument("--ollama-host", default="http://127.0.0.1:11434")
    a = ap.parse_args()
    tools = IndiaTools()
    cases = independent_expectations(Path(tools.cfg["paths"]["data_dir"]))
    res = {m: run(tools, cases, m, a.ollama_host) for m in a.models}
    out = ROOT / "results"
    (out / "eval_llm.json").write_text(json.dumps(res, indent=1, ensure_ascii=False))
    md = ["# india-rag: generative answers (grounded mode)\n",
          f"{len(cases)} end-to-end questions from `scripts/evaluate.py`; expected values computed from the raw JSON. "
          "CPU only (4 cores), Ollama, temperature 0.\n",
          "| model | expected value in answer | answers with an unverified number | p50 latency |", "|---|---|---|---|"]
    md += [f"| {m} | {r['value_accuracy']:.0%} | {r['answers_with_unverified']} of {r['n']} | {r['p50_s']} s |" for m, r in res.items()]
    for m, r in res.items():
        issues = [x for x in r["rows"] if not x["value_ok"] or x["unverified"]]
        if issues:
            md += [f"\n{m}, answers to check:\n"]
            md += [f"- {x['q']}: " + "; ".join(filter(None, [f"missing {', '.join(x['missing'])}" if x["missing"] else "",
                                                           f"unverified {', '.join(x['unverified'])}" if x["unverified"] else ""]))
                   for x in issues]
    (out / "eval_llm.md").write_text("\n".join(md) + "\n")
    print("\n".join(md))


if __name__ == "__main__":
    main()
