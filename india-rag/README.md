# india-rag: ask questions about India's development data, locally

A local retrieval + analytics layer for **Yankee AI** (or any MCP / function-calling agent). It answers questions about
health, nutrition, gender, SDG progress, government schemes and air quality across India, with **exact numbers from tools** and
**explanations from retrieved knowledge cards**, each answer cited to its source.

It uses the same data as the [India Development Pulse dashboards](../ogd-india) (`ogd-india/public/data`), so the dashboards and
the agent always agree. The SDG scores and the scheme "gap closed" values are ported from the dashboard's JavaScript, and a test
checks that the two match exactly.

| Data | Coverage |
|---|---|
| NFHS-5 (2019-21) with NFHS-4 (2015-16) | 133 indicators × 36 states/UTs + India; 341 districts (phase-1 states only) |
| CPCB daily AQI bulletins (UrbanEmissions.info) | 331 cities, 2015 to 2026-10-25 |
| SDG scores (NITI Aayog method) | 9 of 17 goals, 22 indicators |
| Scheme outcomes | 10 schemes, before/after NFHS-4 → NFHS-5 |
| Live (optional) | data.gov.in mandi prices and CPCB real-time AQI, only if `DATA_GOV_IN_API_KEY` is set |

## How it works

```
question ─► agent (Yankee AI / local_agent.py)
              ├─ search_development_knowledge ─► 880 knowledge cards in Chroma
              │      dense e5-small-v2 + BM25 + entity boost, fused with weighted RRF
              └─ 17 analytics tools ─► exact values computed from the JSON
                    get_indicator, rank_places, biggest_changes, compare_places, correlate_indicators,
                    sdg_scores, sdg_ranking, scheme_effect, city_air_quality, air_quality_ranking,
                    air_inequality, diwali_effect, air_vs_health, similar_districts, list_indicators,
                    live_mandi_prices, live_air_quality, index_stats
```

Numbers never come from the vector search. An LLM that paraphrases a retrieved table can get a number wrong; a tool cannot.
The cards (methods, indicators, SDG goals, schemes, state/district/city profiles) give definitions, caveats and context.

## Quick start

From the repo root (uses the SafeHarbor embedder and Chroma helpers in `safeharbor/`):

```bash
python -m venv .venv && source .venv/bin/activate
pip install torch --index-url https://download.pytorch.org/whl/cpu
pip install -r requirements.txt

cd india-rag
python scripts/build_index.py          # ~40 s on a CPU: builds data/chroma and data/cards.jsonl
pytest -q                              # parity with the dashboard JS, MCP + HTTP servers, planner
python scripts/evaluate.py             # writes results/eval.md

python agent/local_agent.py "How has stunting changed in Bihar?"
python agent/local_agent.py "Which districts are most like Araria?"
python agent/local_agent.py "Did Ujjwala work?"

# Website Ask page (ogd-india/app/ask) runs a JavaScript port of this planner with keyword search.
# After changing cards, the planner or the data, refresh its files and the parity reference:
python scripts/export_cards.py && python scripts/export_ask_reference.py
(cd ../ogd-india && npm test)
```

The parity test needs Node.js 18+, because it runs the dashboard's own JavaScript.

After the dashboard data changes (`cd ../ogd-india && npm run data`), run `build_index.py` again.

## Connect to Yankee AI

| Transport | Start | Notes |
|---|---|---|
| **MCP (stdio)**, recommended | the agent host launches `python server/mcp_server.py` | No network port. |
| **HTTP, OpenAI function-calling** | `python server/http_tool_server.py` | Binds to 127.0.0.1:8766 only. `GET /v1/tools`, `POST /v1/tools/{name}` with `{"arguments": {...}}`, `GET /health`. |

MCP configuration:

```json
{
  "mcpServers": {
    "india-development": {
      "command": "/abs/path/to/.venv/bin/python",
      "args": ["/abs/path/to/india-rag/server/mcp_server.py"],
      "env": {"DATA_GOV_IN_API_KEY": "optional: enables the two live tools"}
    }
  }
}
```

A suggested system prompt is `SYSTEM` in `agent/local_agent.py`. In short: use tools for every number, name the survey round,
cite card ids, and state caveats.

## The local agent

`agent/local_agent.py` is a reference agent:

- `--llm none` (default) is a deterministic planner. It routes the question to the right tools and writes a cited answer with no
  model at all.
- `--llm ollama --model qwen2.5:7b` is a real tool-calling loop against a local Ollama model, using the same tool schemas Yankee AI sees.

Example (`--llm none`):

```
$ python agent/local_agent.py "Which districts in Bihar have the worst stunting?"
[tool] rank_places({"indicator": "stunting", "level": "district", "order": "worst", "n": 10, "state": "Bihar"})
**Worst districts in Bihar: Children under 5 years who are stunted (height-for-age) (%)** (lower is better; NFHS-5, 2019-21)
1. Sitamarhi: 54.2 (NFHS-4 57.3)
2. Sheikhpura: 53.6 (NFHS-4 46.4)
...
```

## Evaluation

See `results/eval.md`. On 42 hand-written retrieval questions:

| mode | recall@1 | recall@5 | MRR |
|---|---|---|---|
| dense | 0.86 | 0.88 | 0.86 |
| BM25 | 0.45 | 0.76 | 0.57 |
| hybrid | 0.81 | 0.86 | 0.83 |
| **hybrid + entity boost** (default) | **0.86** | **0.95** | **0.90** |

Search takes about 11 ms (p50) on a CPU.

On 20 end-to-end questions, the planner called the right tool for 20 of 20, and the expected value was in the answer for 20 of 20.
The expected values are computed independently from the raw JSON.

## Limitations

- **Old survey data.** NFHS-5 dates from 2019-21. "Change" means NFHS-4 → NFHS-5. District data covers only the 21 phase-1
  states/UTs and uses 2019 district boundaries.
- **Not causal.** Scheme effects are before/after comparisons. Correlations across states cannot show causation, and the tools
  say so in their output.
- **Our targets.** SDG targets are this project's assumptions, set on the NITI Aayog method. Only 9 of 17 goals have an indicator.
- **AQI coverage.** AQI is the CPCB index, not concentration. The number of cities rises over time, so rankings use cities with
  200 or more reported days. 2026 is a partial year.
- **Small question sets.** The evaluation questions are few and written by the author. Real users will phrase things differently.
- **Planner vs LLM.** The deterministic planner covers the question types above. Open-ended questions need the LLM mode or
  Yankee AI itself. The Ollama mode has not been tested here: no model was available in the build environment.
