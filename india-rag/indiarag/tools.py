"""Agent-facing tools: the contract between the india-rag data/index and Yankee AI.

Exposed over the same two local transports as SafeHarbor-RAG:
  * MCP (stdio)                         -> server/mcp_server.py
  * OpenAI-style function-calling HTTP  -> server/http_tool_server.py (127.0.0.1 only)

Numbers come from exact analytics tools; context, definitions and caveats come from retrieval.
Every result carries a `source`, and retrieval hits carry a card `id` to cite.
"""
from __future__ import annotations

import os
import re
import time
from functools import cached_property

from .analytics import Analytics
from .config import load_config
from .data import Data, Entity

LEVELS = ["state", "district"]

TOOL_SCHEMAS = [
    {"name": "search_development_knowledge",
     "description": ("Search the local knowledge base about India's development data: indicator definitions, methods "
                     "(SDG scoring, scheme gap-closed, Diwali/season AQI analysis), scheme summaries, and profile cards for every "
                     "state, NFHS-5 district and AQI city. Use for 'what/why/how' questions and context. Returns cited cards."),
     "parameters": {"type": "object", "properties": {
         "query": {"type": "string"},
         "k": {"type": "integer", "default": 5, "minimum": 1, "maximum": 15},
         "kind": {"type": "string", "enum": ["method", "indicator", "scheme", "sdg_goal", "state", "district", "city"],
                  "description": "Optional filter on card type."},
         "state": {"type": "string", "description": "Optional filter: only cards about this state."}},
         "required": ["query"]}},
    {"name": "get_indicator",
     "description": ("Exact NFHS-5 value of one indicator for India, a state or a district, with the NFHS-4 value, the change, "
                     "urban/rural split (states), the national value and the rank. Indicator can be a short name like 'stunting', "
                     "'sanitation', 'child marriage', 'women anaemia', 'institutional births', 'infant mortality'."),
     "parameters": {"type": "object", "properties": {
         "place": {"type": "string", "description": "India, a state (e.g. 'Bihar') or a district ('Patna' or 'Aurangabad, Bihar')."},
         "indicator": {"type": "string"}}, "required": ["place", "indicator"]}},
    {"name": "rank_places",
     "description": "Rank states, or districts (optionally within one state), by an NFHS-5 indicator. order: best, worst, highest or lowest.",
     "parameters": {"type": "object", "properties": {
         "indicator": {"type": "string"}, "level": {"type": "string", "enum": LEVELS, "default": "state"},
         "order": {"type": "string", "enum": ["best", "worst", "highest", "lowest"], "default": "best"},
         "n": {"type": "integer", "default": 10, "minimum": 1, "maximum": 50},
         "state": {"type": "string", "description": "For level=district: only districts in this state."}},
         "required": ["indicator"]}},
    {"name": "biggest_changes",
     "description": "States or districts with the largest improvements and declines in an indicator from NFHS-4 (2015-16) to NFHS-5 (2019-21).",
     "parameters": {"type": "object", "properties": {
         "indicator": {"type": "string"}, "level": {"type": "string", "enum": LEVELS, "default": "state"},
         "n": {"type": "integer", "default": 5, "minimum": 1, "maximum": 30}, "state": {"type": "string"}},
         "required": ["indicator"]}},
    {"name": "compare_places",
     "description": "Side-by-side NFHS-5 and NFHS-4 values for several places and indicators.",
     "parameters": {"type": "object", "properties": {
         "places": {"type": "array", "items": {"type": "string"}, "minItems": 2, "maxItems": 8},
         "indicators": {"type": "array", "items": {"type": "string"}, "minItems": 1, "maxItems": 8}},
         "required": ["places", "indicators"]}},
    {"name": "correlate_indicators",
     "description": "Pearson correlation and slope between two NFHS-5 indicators across states or districts (an insight tool, not causal).",
     "parameters": {"type": "object", "properties": {
         "x": {"type": "string"}, "y": {"type": "string"}, "level": {"type": "string", "enum": LEVELS, "default": "state"}},
         "required": ["x", "y"]}},
    {"name": "sdg_scores",
     "description": "SDG scores for India or a state: composite, category, rank, every goal score (and NFHS-4 score), weakest indicators.",
     "parameters": {"type": "object", "properties": {"state": {"type": "string", "default": "India"}}}},
    {"name": "sdg_ranking",
     "description": "Rank states by SDG composite score, or by one goal's score (goal = 1-17).",
     "parameters": {"type": "object", "properties": {
         "goal": {"type": "integer", "minimum": 1, "maximum": 17}, "n": {"type": "integer", "default": 10}}}},
    {"name": "scheme_effect",
     "description": ("Effect of a government scheme on its headline outcome, NFHS-4 to NFHS-5: India change, % of gap to target closed, "
                     "states/districts improved, convergence, top/bottom/lagging places. Omit scheme for an overview of all 10 schemes. "
                     "Schemes: sbm (Swachh Bharat), ujjwala, saubhagya, pmjay, jandhan, indradhanush, jsy, jjm (Jal Jeevan), poshan, bbbp."),
     "parameters": {"type": "object", "properties": {
         "scheme": {"type": "string"}, "level": {"type": "string", "enum": LEVELS, "default": "state"},
         "state": {"type": "string", "description": "For level=district: only this state's districts."},
         "n": {"type": "integer", "default": 5}}}},
    {"name": "city_air_quality",
     "description": "A city's AQI history: yearly mean AQI, % Poor-or-worse days, rank among cities, Diwali effect, monthly seasonal profile.",
     "parameters": {"type": "object", "properties": {"city": {"type": "string"}}, "required": ["city"]}},
    {"name": "air_quality_ranking",
     "description": "Most (order=worst) or least (order=best) polluted cities by annual mean AQI in a year (default: last full year), optionally within a state.",
     "parameters": {"type": "object", "properties": {
         "year": {"type": "integer"}, "order": {"type": "string", "enum": ["worst", "best"], "default": "worst"},
         "n": {"type": "integer", "default": 10}, "state": {"type": "string"}}}},
    {"name": "air_inequality",
     "description": "How unequally bad-air days are spread across cities in a year (Gini, top-10% share) and Indo-Gangetic plain vs rest of India.",
     "parameters": {"type": "object", "properties": {"year": {"type": "integer"}}}},
    {"name": "diwali_effect",
     "description": "AQI change around Diwali for a city (per year) or, without city, the cities with the largest average rise.",
     "parameters": {"type": "object", "properties": {"city": {"type": "string"}, "n": {"type": "integer", "default": 10}}}},
    {"name": "air_vs_health",
     "description": "Correlation across states between mean city AQI (2019-21) and an NFHS-5 indicator such as ARI symptoms, child anaemia, stunting.",
     "parameters": {"type": "object", "properties": {"indicator": {"type": "string", "default": "ari"}}}},
    {"name": "similar_districts",
     "description": "Districts most similar to a given district on women and child indicators, with a wellbeing z-score.",
     "parameters": {"type": "object", "properties": {
         "district": {"type": "string", "description": "e.g. 'Araria' or 'Aurangabad, Bihar'"},
         "n": {"type": "integer", "default": 5}}, "required": ["district"]}},
    {"name": "list_indicators",
     "description": "Find indicator ids and labels matching words, and say which are available at state/district level.",
     "parameters": {"type": "object", "properties": {"query": {"type": "string"}}}},
    {"name": "live_mandi_prices",
     "description": "Live wholesale mandi prices (Rs/quintal) for a state and optional commodity from data.gov.in. Needs DATA_GOV_IN_API_KEY and internet.",
     "parameters": {"type": "object", "properties": {"state": {"type": "string"}, "commodity": {"type": "string"}}, "required": ["state"]}},
    {"name": "live_air_quality",
     "description": "Live CPCB station pollutant readings from data.gov.in, optionally for one state. Needs DATA_GOV_IN_API_KEY and internet.",
     "parameters": {"type": "object", "properties": {"state": {"type": "string"}, "n": {"type": "integer", "default": 10}}}},
    {"name": "index_stats",
     "description": "Describe the knowledge base, datasets and coverage.",
     "parameters": {"type": "object", "properties": {}}},
]


class ToolError(ValueError):
    pass


class IndiaTools:
    def __init__(self, cfg: dict | None = None, index=None):
        self.cfg = cfg or load_config()
        self.data = Data(self.cfg["paths"]["data_dir"])
        self.an = Analytics(self.data)
        self._index = index

    @cached_property
    def index(self):
        if self._index is None:
            from .index import Index
            self._index = Index(self.cfg)
        return self._index

    # ------------------------------------------------------------------ resolution helpers
    def _ind(self, text: str) -> str:
        i = self.data.resolve_indicator(text or "")
        if not i:
            raise ToolError(f"Unknown indicator '{text}'. Try list_indicators.")
        return i

    def _place(self, text: str, prefer: str | None = None) -> Entity:
        e = self.data.resolve_entity(text or "", prefer)
        if not e:
            raise ToolError(f"Unknown place '{text}'. Use India, a state/UT, or an NFHS-5 phase-1 district.")
        return e

    def _state(self, text: str | None) -> str | None:
        if not text:
            return None
        s = self.data.resolve_state(text)
        if not s:
            raise ToolError(f"Unknown state '{text}'.")
        return s

    def _city(self, text: str) -> str:
        c = self.data.resolve_city(text or "")
        if not c:
            raise ToolError(f"No AQI data for city '{text}'.")
        return c

    def _scheme(self, text: str) -> str:
        ids = [s["id"] for s in self.data.config["schemes"]]
        t = (text or "").strip().lower()
        if t in ids:
            return t
        found = self.data.mentions(text)["scheme"]
        if found:
            return found[0]
        for s in self.data.config["schemes"]:
            if t and t in s["scheme"].lower():
                return s["id"]
        raise ToolError(f"Unknown scheme '{text}'. Known: {', '.join(ids)}")

    def boost_ids(self, query: str) -> list[str]:
        m = self.data.mentions(query)
        dists = [f"district:{st}:{d}" for d, st in m["district"] if st in m["state"] or not m["state"]]
        cities = [f"city:{c}" for c in m["city"]]
        # a name can be both a city and a district (Araria, Mandi): the word "district" decides which comes first
        ids = [f"state:{s}" for s in m["state"]] + (dists + cities if re.search(r"\bdistricts?\b", query, re.I) else cities + dists)
        ids += [f"scheme:{s}" for s in m["scheme"]]
        return ids

    # ------------------------------------------------------------------ tools
    def search_development_knowledge(self, query: str, k: int = 5, kind: str | None = None, state: str | None = None) -> dict:
        t0 = time.perf_counter()
        st = self._state(state) if state else None
        boost = self.boost_ids(query) if self.cfg["retrieval"].get("entity_boost", True) else None
        hits = self.index.search(query, k=k, kind=kind, state=st, boost_ids=boost)
        return {"query": query, "results": [{"id": h["id"], "title": h["title"], "kind": h["kind"], "text": h["text"]} for h in hits],
                "latency_ms": round((time.perf_counter() - t0) * 1000, 1), "cite_as": "card id in [brackets]"}

    def get_indicator(self, place: str, indicator: str) -> dict:
        e = self._place(place)
        if e.level == "city":
            raise ToolError("Cities have AQI data only; use city_air_quality.")
        return self.an.get_indicator(e, self._ind(indicator))

    def rank_places(self, indicator: str, level: str = "state", order: str = "best", n: int = 10, state: str | None = None) -> dict:
        return self.an.rank(self._ind(indicator), level, order, n, self._state(state))

    def biggest_changes(self, indicator: str, level: str = "state", n: int = 5, state: str | None = None) -> dict:
        return self.an.movers(self._ind(indicator), level, n, self._state(state))

    def compare_places(self, places: list[str], indicators: list[str]) -> dict:
        return self.an.compare([self._place(p) for p in places], [self._ind(i) for i in indicators])

    def correlate_indicators(self, x: str, y: str, level: str = "state") -> dict:
        return self.an.correlate(self._ind(x), self._ind(y), level)

    def sdg_scores(self, state: str = "India") -> dict:
        return self.an.sdg_scores(self._state(state) or "India")

    def sdg_ranking(self, goal: int | None = None, n: int = 10) -> dict:
        return self.an.sdg_ranking(goal, n)

    def scheme_effect(self, scheme: str | None = None, level: str = "state", state: str | None = None, n: int = 5) -> dict:
        if not scheme:
            return self.an.schemes_overview()
        return self.an.scheme_effect(self._scheme(scheme), level, n, self._state(state))

    def city_air_quality(self, city: str) -> dict:
        return self.an.aqi_city(self._city(city))

    def air_quality_ranking(self, year: int | None = None, order: str = "worst", n: int = 10, state: str | None = None) -> dict:
        return self.an.aqi_ranking(year, order, n, self._state(state))

    def air_inequality(self, year: int | None = None) -> dict:
        return self.an.aqi_inequality(year)

    def diwali_effect(self, city: str | None = None, n: int = 10) -> dict:
        return self.an.diwali_effect(self._city(city) if city else None, n)

    def air_vs_health(self, indicator: str = "ari") -> dict:
        return self.an.aqi_health(self._ind(indicator))

    def similar_districts(self, district: str, n: int = 5) -> dict:
        e = self._place(district, prefer="district")
        if e.level != "district":
            d = self.data.resolve_district(district)
            if not d:
                raise ToolError(f"'{district}' is not an NFHS-5 phase-1 district.")
            e = Entity("district", d["district"], d["state"])
        return self.an.similar_districts(e, n)

    def list_indicators(self, query: str | None = None) -> dict:
        items = self.data.indicators.values()
        if query:
            words = set(re.findall(r"[a-z0-9]+", query.lower()))
            items = [i for i in items if words & set(re.findall(r"[a-z0-9]+", i["label"].lower()))]
        return {"indicators": [{"id": i["id"], "label": i["label"], "state": i["state"], "district": i["district"]} for i in list(items)[:40]]}

    def live_mandi_prices(self, state: str, commodity: str | None = None) -> dict:
        from .live import mandi
        return mandi(self._state(state), commodity)

    def live_air_quality(self, state: str | None = None, n: int = 10) -> dict:
        from .live import air
        return air(self._state(state), n)

    def index_stats(self) -> dict:
        from collections import Counter
        kinds = Counter(m.get("kind") for m in self.index._docs[2])
        return {"cards": self.index.count(), "by_kind": dict(kinds), "embedding_model": self.cfg["embedding"]["model"],
                "retrieval": {k: self.cfg["retrieval"][k] for k in ("mode", "top_k", "entity_boost")},
                "coverage": {"nfhs_states": len(self.data.states) - 1, "nfhs_districts": len(self.data.districts),
                             "nfhs_indicators": len(self.data.indicators), "aqi_cities": len(self.data.aqi["cities"]),
                             "aqi_last_date": self.data.aqi["lastDate"], "schemes": len(self.data.config["schemes"])},
                "live_tools_enabled": bool(os.environ.get(self.cfg["live"]["enabled_if_env"]))}

    # ------------------------------------------------------------------ dispatch
    def names(self) -> list[str]:
        return [t["name"] for t in TOOL_SCHEMAS]

    def call(self, name: str, args: dict | None = None) -> dict:
        if name not in self.names():
            return {"error": f"unknown tool {name}", "tools": self.names()}
        try:
            return getattr(self, name)(**(args or {}))
        except ToolError as e:
            return {"error": str(e)}
        except TypeError as e:
            return {"error": f"bad arguments for {name}: {e}"}
