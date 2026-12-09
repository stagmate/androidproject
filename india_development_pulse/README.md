# India Development Pulse

Ask questions about India's development (the economy and incomes, health, education,
infrastructure, jobs and welfare schemes, nationally or by state and district) and get answers
drawn from **data.gov.in**. A local Ollama model answers first; Claude takes over when it doesn't know.

```
question ─► embed (Ollama) ─► search local index of data.gov.in rows
                │
                ├─ relevant rows found ─► local LLM (Ollama, JSON output: answerable? answer, used_rows)
                │                           ├─ answerable  ──────────────► reply  (answered_by: ollama)
                │                           └─ not answerable / error ──┐
                └─ nothing relevant (score < min_score) ────────────────┤
                                                                         ▼
                                    Claude (rows + local attempt + web search limited to data.gov.in)
                                                                         └─► reply (answered_by: claude)
```

"Doesn't know" is decided three ways: the retrieval score is below `retrieval.min_score`, the local
model returns `answerable: false`, or Ollama errors or returns invalid JSON.

## Setup

```bash
cd india_development_pulse
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt

# 1. Ollama (https://ollama.com)
ollama pull llama3.1:8b
ollama pull nomic-embed-text

# 2. Keys (environment only, never in config.yaml)
export DATA_GOV_IN_API_KEY=...   # free: data.gov.in -> sign in -> My Account -> Generate API key
ant auth login                   # or: export ANTHROPIC_API_KEY=...  (console.anthropic.com)

# 3. Pick datasets: add data.gov.in resource IDs to config.yaml -> datasets, then index them
python -m pulse.ingest

# 4. Run it
python -m pulse.server           # http://localhost:8000  (chat page)  ·  POST /api/ask  ·  GET /api/health
```

API:

```bash
curl -X POST localhost:8000/api/ask -H 'content-type: application/json' \
     -d '{"question": "How has Bihar's literacy rate changed since 2011?"}'
# {"answer": "...", "answered_by": "ollama:llama3.1:8b", "escalated": false, "sources": [...]}
```

## Configuration (`config.yaml`)

| Key | Meaning |
|---|---|
| `datasets[].id` | data.gov.in resource ID (the UUID in the dataset's API link). Optional `max_records`, `filters` (`{field: value}`) |
| `retrieval.min_score` | Cosine-similarity floor. Raise it to escalate more often, lower it to keep more on Ollama |
| `claude.enabled` | `false` = fully local; unanswerable questions return "I don't know" |
| `claude.model` / `effort` | Default `claude-opus-5-5`, effort `medium` |
| `claude.web_search` | Lets Claude search the web, limited to `allowed_domains` (default `data.gov.in`) |

`config.yaml` ships with no datasets, so out of the box every question goes to Claude, which searches
data.gov.in itself. Add the development datasets you care about (suggested themes are listed in the file)
so that common questions are answered locally, quickly and at no API cost. Re-run
`python -m pulse.ingest` when datasets are updated.

## Putting it online

The server binds `0.0.0.0:8000`. For a public deployment, put it behind a reverse proxy with HTTPS
(Caddy or nginx) on a VM that can run Ollama (≈8 GB RAM for `llama3.1:8b`; a GPU makes it much faster).
Add rate limiting or auth at the proxy: every escalated question is a paid Claude API call.

## Notes

- On escalation, the question and the matched public data.gov.in rows are sent to the Anthropic API.
  Nothing else leaves the machine; the Ollama path is fully local.
- Server-side refusal fallbacks are enabled (`fallbacks: "default"`), so if Claude declines a
  request, the API retries it on a fallback model in the same call. Remove these two lines from
  `pulse/claude_client.py` if you don't want that.
- Tests run offline with fakes: `python -m pytest -q tests`.
