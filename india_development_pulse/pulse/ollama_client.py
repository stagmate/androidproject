"""Thin wrapper over the Ollama REST API (/api/embed and /api/chat)."""
from __future__ import annotations

import json

import requests


class Ollama:
    def __init__(self, host: str, chat_model: str, embed_model: str, timeout_s: int = 120):
        self.host = host.rstrip("/")
        self.chat_model = chat_model
        self.embed_model = embed_model
        self.timeout = timeout_s

    def embed(self, texts: list[str], batch: int = 64) -> list[list[float]]:
        out: list[list[float]] = []
        for i in range(0, len(texts), batch):
            r = requests.post(f"{self.host}/api/embed",
                              json={"model": self.embed_model, "input": texts[i:i + batch]},
                              timeout=self.timeout)
            r.raise_for_status()
            out.extend(r.json()["embeddings"])
        return out

    def chat_json(self, system: str, user: str, schema: dict) -> dict:
        """Chat with output constrained to a JSON schema (Ollama structured outputs)."""
        r = requests.post(f"{self.host}/api/chat", json={
            "model": self.chat_model,
            "stream": False,
            "format": schema,
            "options": {"temperature": 0},
            "messages": [{"role": "system", "content": system}, {"role": "user", "content": user}],
        }, timeout=self.timeout)
        r.raise_for_status()
        return json.loads(r.json()["message"]["content"])

    def healthy(self) -> bool:
        try:
            return requests.get(f"{self.host}/api/tags", timeout=5).ok
        except requests.RequestException:
            return False
