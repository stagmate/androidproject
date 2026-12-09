"""Tiny on-disk vector store: vectors.npy + passages.jsonl. Enough for tens of thousands of rows."""
from __future__ import annotations

import json
from pathlib import Path

import numpy as np


class VectorStore:
    def __init__(self, vectors: np.ndarray | None = None, passages: list[dict] | None = None):
        self.vectors = vectors if vectors is not None else np.zeros((0, 0), dtype=np.float32)
        self.passages = passages or []

    def __len__(self) -> int:
        return len(self.passages)

    @staticmethod
    def _normalize(v: np.ndarray) -> np.ndarray:
        n = np.linalg.norm(v, axis=1, keepdims=True)
        return v / np.where(n == 0, 1, n)

    def add(self, vectors: list[list[float]], passages: list[dict]) -> None:
        v = self._normalize(np.asarray(vectors, dtype=np.float32))
        self.vectors = v if len(self) == 0 else np.vstack([self.vectors, v])
        self.passages.extend(passages)

    def search(self, query_vec: list[float], k: int) -> list[tuple[float, dict]]:
        if len(self) == 0:
            return []
        q = self._normalize(np.asarray([query_vec], dtype=np.float32))[0]
        scores = self.vectors @ q
        top = np.argsort(-scores)[:k]
        return [(float(scores[i]), self.passages[i]) for i in top]

    def save(self, directory: str | Path) -> None:
        d = Path(directory)
        d.mkdir(parents=True, exist_ok=True)
        np.save(d / "vectors.npy", self.vectors)
        with open(d / "passages.jsonl", "w") as f:
            for p in self.passages:
                f.write(json.dumps(p, ensure_ascii=False) + "\n")

    @classmethod
    def load(cls, directory: str | Path) -> "VectorStore":
        d = Path(directory)
        if not (d / "vectors.npy").exists():
            return cls()
        with open(d / "passages.jsonl") as f:
            passages = [json.loads(line) for line in f]
        return cls(np.load(d / "vectors.npy"), passages)
