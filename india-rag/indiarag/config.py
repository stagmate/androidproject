from __future__ import annotations

from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parent.parent


def load_config(path: str | Path | None = None) -> dict:
    p = Path(path) if path else ROOT / "config.yaml"
    cfg = yaml.safe_load(p.read_text())
    for k, v in cfg["paths"].items():
        cfg["paths"][k] = str((p.parent / v).resolve())
    return cfg
