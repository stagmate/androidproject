#!/usr/bin/env python
"""Evaluate india-rag.

1. Retrieval: recall@1, recall@5 and MRR on eval/retrieval.yaml for dense, BM25, hybrid and hybrid + entity boost.
2. Agent (deterministic planner): for each question, did it call the expected tool, and does the answer contain
   the expected value? Expected values are computed here straight from the raw JSON files, not through
   indiarag.analytics, so the check is independent of the code under test.

    python scripts/evaluate.py            # writes results/eval.json and results/eval.md
"""
from __future__ import annotations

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

import yaml  # noqa: E402

from agent.local_agent import Planner  # noqa: E402
from indiarag.tools import IndiaTools  # noqa: E402

STUNT = "children_under_5_years_who_are_stunted"
IMR = "infant_mortality_rate"
ANAEMIA = "all_women_age_15_49_years_who_are_anaemic"
INST = "institutional_births"
LIT = "women_who_are_literate"
FUEL = "households_using_clean_fuel_for_cooking"


def independent_expectations(data_dir: Path) -> list[dict]:
    st = json.loads((data_dir / "nfhs_states.json").read_text())["states"]
    dist = json.loads((data_dir / "nfhs_districts.json").read_text())["districts"]
    aqi = json.loads((data_dir / "aqi_cities.json").read_text())["cities"]
    states = {k: v for k, v in st.items() if k != "India"}

    def col(ind, i=0):
        return {k: v[ind][i] for k, v in states.items() if ind in v and v[ind][i] is not None}

    def city_year(y):
        return {c: v["years"][str(y)][0] for c, v in aqi.items() if str(y) in v["years"] and v["years"][str(y)][1] >= 200}

    anaemia = col(ANAEMIA)
    bihar_d = {d["district"]: d["v"][STUNT][0] for d in dist if d["state"] == "Bihar" and d["v"].get(STUNT, [None])[0] is not None}
    inst_gain = {k: v[INST][0] - v[INST][1] for k, v in states.items() if v.get(INST) and None not in v[INST][:2]}
    lit, stu = col(LIT), col(STUNT)
    common = sorted(set(lit) & set(stu))
    r = statistics.correlation([lit[s] for s in common], [stu[s] for s in common])
    f4, f5 = st["India"][FUEL][1], st["India"][FUEL][0]
    y24, y25 = city_year(2024), city_year(2025)

    return [
        {"q": "How has stunting changed in Bihar?", "tool": "get_indicator",
         "expect": [f"{st['Bihar'][STUNT][0]:g}", f"{st['Bihar'][STUNT][1]:g}"]},
        {"q": "What is the infant mortality rate in Kerala?", "tool": "get_indicator", "expect": [f"{st['Kerala'][IMR][0]:g}"]},
        {"q": "Which states have the highest anaemia among women?", "tool": "rank_places", "expect": [max(anaemia, key=anaemia.get)]},
        {"q": "Which districts in Bihar have the worst stunting?", "tool": "rank_places", "expect": [max(bihar_d, key=bihar_d.get)]},
        {"q": "Which states improved most on institutional births?", "tool": "biggest_changes", "expect": [max(inst_gain, key=inst_gain.get)]},
        {"q": "Compare Kerala and Uttar Pradesh on stunting", "tool": "compare_places",
         "expect": [f"{st['Kerala'][STUNT][0]:g}", f"{st['Uttar Pradesh'][STUNT][0]:g}"]},
        {"q": "Is there a correlation between women's literacy and child stunting?", "tool": "correlate_indicators", "expect": [f"{r:.2f}"]},
        {"q": "Did Ujjwala work?", "tool": "scheme_effect", "expect": [f"{round(100 * (f5 - f4) / (100 - f4))}%"]},
        {"q": "Most polluted cities in 2024", "tool": "air_quality_ranking", "expect": [max(y24, key=y24.get)]},
        {"q": "Which cities have the cleanest air?", "tool": "air_quality_ranking", "expect": [min(y25, key=y25.get)]},
        {"q": "How bad is the air in Delhi?", "tool": "city_air_quality", "expect": [f"{int(aqi['Delhi']['years']['2025'][0] + 0.5)}"]},
        {"q": "What is Bihar's SDG score?", "tool": "sdg_scores", "expect": ["Bihar"]},
        {"q": "Which states rank top on SDG 3?", "tool": "sdg_ranking", "expect": ["SDG goal 3"]},
        {"q": "How are SDG scores calculated?", "tool": "search_development_knowledge", "expect": ["[method:sdg]"]},
        {"q": "Which districts are most like Araria?", "tool": "similar_districts", "expect": ["Araria"]},
        {"q": "How much does Diwali raise pollution in Delhi?", "tool": "diwali_effect", "expect": ["Delhi"]},
        {"q": "Is air pollution unequal across cities?", "tool": "air_inequality", "expect": ["Gini"]},
        {"q": "Is bad air linked to child respiratory infections?", "tool": "air_vs_health", "expect": ["Pearson r"]},
        {"q": "Which Bihar districts gained most from Swachh Bharat?", "tool": "scheme_effect", "expect": ["Bihar"]},
        {"q": "Tell me about Odisha", "tool": "search_development_knowledge", "expect": ["[state:Odisha]"]},
    ]


def eval_retrieval(tools: IndiaTools, gold: list[dict]) -> dict:
    idx = tools.index
    configs = {"dense": dict(mode="dense"), "bm25": dict(mode="bm25"), "hybrid": dict(mode="hybrid"),
               "hybrid+entity": dict(mode="hybrid", boost=True)}
    out = {}
    for name, c in configs.items():
        r1 = r5 = mrr = 0.0
        lat = []
        misses = []
        for g in gold:
            t0 = time.perf_counter()
            hits = idx.search(g["q"], k=5, mode=c["mode"], boost_ids=tools.boost_ids(g["q"]) if c.get("boost") else None)
            lat.append((time.perf_counter() - t0) * 1000)
            ids = [h["id"] for h in hits]
            rank = next((i + 1 for i, x in enumerate(ids) if x in g["gold"]), None)
            r1 += rank == 1
            r5 += rank is not None
            mrr += 1 / rank if rank else 0
            if rank != 1:
                misses.append({"q": g["q"], "gold": g["gold"], "got": ids[:3]})
        n = len(gold)
        out[name] = {"recall@1": round(r1 / n, 3), "recall@5": round(r5 / n, 3), "mrr": round(mrr / n, 3),
                     "p50_ms": round(statistics.median(lat), 1), "misses": misses}
    return out


def eval_agent(tools: IndiaTools, cases: list[dict]) -> dict:
    rows = []
    for c in cases:
        p = Planner(tools, quiet=True)
        t0 = time.perf_counter()
        try:
            ans = p.answer(c["q"])
        except Exception as e:  # noqa: BLE001
            ans = f"EXCEPTION {type(e).__name__}: {e}"
        ms = (time.perf_counter() - t0) * 1000
        called = [t["tool"] for t in p.trace]
        tool_ok = c["tool"] in called
        val_ok = all(e in ans for e in c["expect"])
        errors = [t for t in p.trace if t["error"]]
        rows.append({"q": c["q"], "expected_tool": c["tool"], "called": called, "tool_ok": tool_ok,
                     "expect": c["expect"], "value_ok": val_ok, "tool_errors": len(errors), "ms": round(ms, 1),
                     "answer_head": ans[:300]})
    n = len(rows)
    return {"n": n, "tool_accuracy": round(sum(r["tool_ok"] for r in rows) / n, 3),
            "answer_accuracy": round(sum(r["tool_ok"] and r["value_ok"] for r in rows) / n, 3),
            "tool_errors": sum(r["tool_errors"] for r in rows), "rows": rows}


def main():
    tools = IndiaTools()
    gold = yaml.safe_load((ROOT / "eval" / "retrieval.yaml").read_text())
    ret = eval_retrieval(tools, gold)
    agent = eval_agent(tools, independent_expectations(Path(tools.cfg["paths"]["data_dir"])))
    res = {"retrieval_questions": len(gold), "retrieval": ret, "agent": agent,
           "embedding": tools.cfg["embedding"]["model"], "cards": tools.index_stats().get("cards")}
    out = ROOT / "results"
    out.mkdir(exist_ok=True)
    (out / "eval.json").write_text(json.dumps(res, indent=1, ensure_ascii=False))

    md = [f"# india-rag evaluation\n", f"Retrieval: {len(gold)} hand-written questions, gold card ids in `eval/retrieval.yaml`.\n",
          "| mode | recall@1 | recall@5 | MRR | p50 latency |", "|---|---|---|---|---|"]
    md += [f"| {k} | {v['recall@1']:.2f} | {v['recall@5']:.2f} | {v['mrr']:.2f} | {v['p50_ms']} ms |" for k, v in ret.items()]
    md += [f"\nAgent (deterministic planner): {agent['n']} questions, expected values computed independently from the raw JSON.\n",
           f"- Correct tool: {agent['tool_accuracy']:.0%}", f"- Correct tool and expected value in answer: {agent['answer_accuracy']:.0%}",
           f"- Tool errors: {agent['tool_errors']}\n", "| question | expected tool | ok |", "|---|---|---|"]
    md += [f"| {r['q']} | {r['expected_tool']} | {'yes' if r['tool_ok'] and r['value_ok'] else 'NO: ' + ','.join(r['called'])} |" for r in agent["rows"]]
    misses = ret["hybrid+entity"]["misses"]
    if misses:
        md += ["\nhybrid+entity misses at rank 1:\n"] + [f"- {m['q']}: wanted {m['gold'][0]}, got {', '.join(m['got'])}" for m in misses]
    (out / "eval.md").write_text("\n".join(md) + "\n")
    print("\n".join(md))


if __name__ == "__main__":
    main()
