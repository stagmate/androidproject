#!/usr/bin/env python
"""Build the india-rag Chroma DB from the dashboard data: python scripts/build_index.py"""
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from indiarag.analytics import Analytics  # noqa: E402
from indiarag.cards import build_cards  # noqa: E402
from indiarag.config import load_config  # noqa: E402
from indiarag.data import Data  # noqa: E402
from indiarag.index import build_index  # noqa: E402

cfg = load_config()
data = Data(cfg["paths"]["data_dir"])
cards = build_cards(data, Analytics(data))
stats = build_index(cfg, cards)
(ROOT / "data").mkdir(exist_ok=True)
(ROOT / "data" / "cards.jsonl").write_text("\n".join(json.dumps(c, ensure_ascii=False) for c in cards) + "\n")
print(json.dumps(stats))
