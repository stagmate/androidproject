"""Download the configured data.gov.in datasets and index them with Ollama embeddings.

    python -m pulse.ingest
"""
from __future__ import annotations

import argparse

from .config import load_config
from .datagov import fetch_dataset, record_to_text
from .ollama_client import Ollama
from .store import VectorStore


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--config")
    args = ap.parse_args()
    cfg = load_config(args.config)
    o = cfg["ollama"]
    ollama = Ollama(o["host"], o["chat_model"], o["embed_model"], o.get("timeout_s", 120))
    store = VectorStore()
    if not cfg.get("datasets"):
        print("No datasets in config.yaml: add data.gov.in resource IDs under `datasets` to index them. "
              "Until then every question is answered by Claude.")
    for d in cfg["datasets"]:
        ds = fetch_dataset(d["id"], max_records=int(d.get("max_records", 1000)), filters=d.get("filters"))
        print(f"{ds.title}: {len(ds.records)} of {ds.total} records")
        texts = [record_to_text(ds, rec) for rec in ds.records]
        passages = [{"text": t, "resource_id": ds.resource_id, "dataset_title": ds.title} for t in texts]
        store.add(ollama.embed(texts), passages)
    store.save(cfg["store_dir"])
    print(f"Indexed {len(store)} rows -> {cfg['store_dir']}")


if __name__ == "__main__":
    main()
