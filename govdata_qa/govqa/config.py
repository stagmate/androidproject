from __future__ import annotations

import os
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parent.parent


def load_config(path: str | os.PathLike | None = None) -> dict:
    path = Path(path or os.environ.get("GOVQA_CONFIG", ROOT / "config.yaml"))
    with open(path) as f:
        cfg = yaml.safe_load(f)
    store = Path(cfg.get("store_dir", "data/index"))
    cfg["store_dir"] = str(store if store.is_absolute() else ROOT / store)
    return cfg
