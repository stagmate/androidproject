#!/usr/bin/env python
"""Write the knowledge cards (cards.json) and name/indicator lexicon (lexicon.json) to ogd-india/lib/ask/
for the website's Ask page (keyword search, no model). Run it after the dashboard data or the cards change.

    python scripts/export_cards.py
"""
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from indiarag.analytics import Analytics  # noqa: E402
from indiarag.cards import build_cards  # noqa: E402
from indiarag.config import load_config  # noqa: E402
from indiarag import data as D  # noqa: E402
from indiarag.data import Data  # noqa: E402

cfg = load_config()
data = Data(cfg["paths"]["data_dir"])
cards = build_cards(data, Analytics(data))
out = ROOT.parent / "ogd-india" / "lib" / "ask" / "cards.json"
out.parent.mkdir(parents=True, exist_ok=True)
rows = [{"id": c["id"], "kind": c["kind"], "title": c["title"], "text": c["text"], "state": c["meta"].get("state")} for c in cards]
out.write_text(json.dumps(rows, ensure_ascii=False, separators=(",", ":")))
lex = {"sources": D.SOURCES, "stateAliases": D.STATE_ALIASES, "cityAliases": D.CITY_ALIASES,
       "indicatorAliases": D.INDICATOR_ALIASES, "schemeWords": D.Data.SCHEME_WORDS,
       "lowerBetter": D.LOWER_BETTER.pattern, "higherBetter": D.HIGHER_BETTER.pattern}
(out.parent / "lexicon.json").write_text(json.dumps(lex, ensure_ascii=False, indent=1))
print(f"{len(rows)} cards -> {out} ({out.stat().st_size // 1024} KB)")
