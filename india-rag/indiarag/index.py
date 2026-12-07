"""Build and query the Chroma DB of knowledge cards (dense e5 + BM25, fused with weighted RRF).

Reuses SafeHarbor-RAG's embedder, Chroma helpers and BM25 tokenizer from the repo root."""
from __future__ import annotations

import json
import sys
import time
from functools import cached_property
from pathlib import Path

from rank_bm25 import BM25Okapi

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))  # repo root -> safeharbor package
from safeharbor.embeddings import LocalEmbedder  # noqa: E402
from safeharbor.retriever import bm25_tokenize  # noqa: E402
from safeharbor.store import create_collection, get_all, get_client, ingest  # noqa: E402

COLLECTION = "india_development"


def build_index(cfg: dict, cards: list[dict]) -> dict:
    emb = LocalEmbedder(cfg["embedding"]["model"], batch_size=cfg["embedding"]["batch_size"])
    client = get_client(cfg["paths"]["chroma_dir"])
    col = create_collection(client, COLLECTION, cfg["hnsw"], metadata={"model": cfg["embedding"]["model"]})
    t0 = time.perf_counter()
    vecs = emb.embed_documents([c["text"] for c in cards], show_progress=False)
    t_embed = time.perf_counter() - t0
    t_ingest = ingest(col, [c["id"] for c in cards], [c["text"] for c in cards],
                      [{**c["meta"], "title": c["title"]} for c in cards], vecs)
    return {"cards": len(cards), "embed_s": round(t_embed, 1), "ingest_s": round(t_ingest, 2)}


class Index:
    def __init__(self, cfg: dict, embedder: LocalEmbedder | None = None):
        self.cfg = cfg
        self._emb = embedder
        self.client = get_client(cfg["paths"]["chroma_dir"])
        self.col = self.client.get_collection(COLLECTION)

    @cached_property
    def emb(self) -> LocalEmbedder:
        return self._emb or LocalEmbedder(self.cfg["embedding"]["model"])

    @cached_property
    def _docs(self):
        got = get_all(self.col, ["documents", "metadatas"])
        return got["ids"], got["documents"], got["metadatas"]

    @cached_property
    def _bm25(self):
        return BM25Okapi([bm25_tokenize(d) for d in self._docs[1]])

    def count(self) -> int:
        return self.col.count()

    def search(self, query: str, k: int | None = None, kind: str | None = None, state: str | None = None,
               mode: str | None = None, boost_ids: list[str] | None = None) -> list[dict]:
        """mode: dense | bm25 | hybrid. boost_ids: cards for entities named in the query, fused as a third ranked list."""
        r = self.cfg["retrieval"]
        k = k or r["top_k"]
        mode = mode or r["mode"]
        pool = max(r["candidate_pool"], k)
        where = {k_: v for k_, v in (("kind", kind), ("state", state)) if v}
        where = None if not where else (where if len(where) == 1 else {"$and": [{a: b} for a, b in where.items()]})
        ranks: dict[str, dict] = {}
        if mode in ("dense", "hybrid"):
            qv = self.emb.embed_queries([query])
            res = self.col.query(query_embeddings=qv, n_results=pool, where=where, include=["distances"])
            for i, cid in enumerate(res["ids"][0]):
                ranks.setdefault(cid, {})["dense"] = i + 1
        if mode in ("bm25", "hybrid"):
            ids, _, metas = self._docs
            scores = self._bm25.get_scores(bm25_tokenize(query))
            order = sorted(range(len(ids)), key=lambda i: -scores[i])
            n = 0
            for i in order:
                if scores[i] <= 0 or n >= pool:
                    break
                if (kind and metas[i].get("kind") != kind) or (state and metas[i].get("state") != state):
                    continue
                n += 1
                ranks.setdefault(ids[i], {})["bm25"] = n
        if boost_ids:
            existing = set(self._docs[0])
            n = 0
            for cid in boost_ids:
                i = self._docs[0].index(cid) if cid in existing else None
                if i is None:
                    continue
                m = self._docs[2][i]
                if (kind and m.get("kind") != kind) or (state and m.get("state") != state):
                    continue
                n += 1
                ranks.setdefault(cid, {})["entity"] = n
        kk, w, we = r["rrf_k"], r["bm25_weight"], r.get("entity_weight", 1.0)
        fused = sorted(ranks.items(), key=lambda kv: -(1 / (kk + kv[1].get("dense", 10**6)) + w / (kk + kv[1].get("bm25", 10**6))
                                                     + we / (kk + kv[1].get("entity", 10**6))))[:k]
        ids = [cid for cid, _ in fused]
        if not ids:
            return []
        got = self.col.get(ids=ids, include=["documents", "metadatas"])
        by = {i: (d, m) for i, d, m in zip(got["ids"], got["documents"], got["metadatas"])}
        return [{"id": cid, "title": by[cid][1].get("title"), "kind": by[cid][1].get("kind"), "text": by[cid][0],
                 "ranks": rk} for cid, rk in fused]
