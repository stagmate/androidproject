#!/usr/bin/env python
"""Write the Python planner's answers to ogd-india/lib/__tests__/ask_reference.json.

The website's Ask page runs a JavaScript port of the planner with keyword (BM25 + entity) search, so the reference
is produced with retrieval mode "bm25" too. `npm test` in ogd-india then checks that both give the same answers.
"""
import json
import os
import sys
from pathlib import Path

os.environ.setdefault("TRANSFORMERS_VERBOSITY", "error")
ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from agent.local_agent import Planner  # noqa: E402
from indiarag.config import load_config  # noqa: E402
from indiarag.tools import IndiaTools  # noqa: E402

tests = ROOT.parent / "ogd-india" / "lib" / "__tests__"
cfg = load_config()
cfg["retrieval"]["mode"] = "bm25"
tools = IndiaTools(cfg)
out = []
for q in json.loads((tests / "ask_questions.json").read_text()):
    p = Planner(tools, quiet=True)
    try:
        ans = p.answer(q)
    except Exception as e:  # noqa: BLE001
        ans = f"EXCEPTION {type(e).__name__}: {e}"
    out.append({"q": q, "answer": ans, "tools": [t["tool"] for t in p.trace]})
(tests / "ask_reference.json").write_text(json.dumps(out, ensure_ascii=False, indent=1))
print(f"{len(out)} reference answers, {sum(a['answer'].startswith('EXCEPTION') for a in out)} exceptions")
