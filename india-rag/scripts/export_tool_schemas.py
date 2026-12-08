#!/usr/bin/env python
"""Export india-rag's tool schemas (Messages API form) for the tools the website's JavaScript port implements.

    python scripts/export_tool_schemas.py     # writes ../ogd-india/lib/ask/tool_schemas.json
"""
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from indiarag.tools import TOOL_SCHEMAS  # noqa: E402

js = (ROOT.parent / "ogd-india" / "lib" / "ask" / "tools.mjs").read_text()
names = re.findall(r'"(\w+)"', re.search(r"static NAMES = \[(.*?)\];", js, re.S).group(1))
out = [{"name": t["name"], "description": t["description"], "input_schema": t["parameters"]}
       for t in TOOL_SCHEMAS if t["name"] in names]
missing = set(names) - {t["name"] for t in out}
assert not missing, f"no Python schema for {missing}"
dest = ROOT.parent / "ogd-india" / "lib" / "ask" / "tool_schemas.json"
dest.write_text(json.dumps(out, indent=1, ensure_ascii=False) + "\n")
print(f"{len(out)} tool schemas -> {dest}")
