"""Web server: chat page at / and a JSON API at POST /api/ask.

    uvicorn pulse.server:app --host 0.0.0.0 --port 8000
"""
from __future__ import annotations

import logging
from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field

from .claude_client import ClaudeEscalation
from .config import load_config
from .ollama_client import Ollama
from .pipeline import QAPipeline
from .store import VectorStore

logging.basicConfig(level=logging.INFO)
STATIC = Path(__file__).resolve().parent.parent / "static"


def build_pipeline(cfg: dict) -> QAPipeline:
    o = cfg["ollama"]
    ollama = Ollama(o["host"], o["chat_model"], o["embed_model"], o.get("timeout_s", 120))
    claude = ClaudeEscalation(cfg["claude"]) if cfg.get("claude", {}).get("enabled", True) else None
    return QAPipeline(cfg, ollama, VectorStore.load(cfg["store_dir"]), claude)


cfg = load_config()
pipeline = build_pipeline(cfg)
app = FastAPI(title="India Development Pulse")


class Question(BaseModel):
    question: str = Field(min_length=2, max_length=1000)


@app.get("/")
def index():
    return FileResponse(STATIC / "index.html")


@app.get("/api/health")
def health():
    return {"ollama": pipeline.ollama.healthy(), "indexed_rows": len(pipeline.store),
            "claude_enabled": pipeline.claude is not None}


@app.post("/api/ask")
def ask(q: Question):
    try:
        return pipeline.ask(q.question.strip())
    except Exception as e:
        logging.exception("ask failed")
        raise HTTPException(status_code=502, detail=str(e))


def main() -> None:
    import uvicorn
    s = cfg.get("server", {})
    uvicorn.run(app, host=s.get("host", "0.0.0.0"), port=int(s.get("port", 8000)))


if __name__ == "__main__":
    main()
