#!/usr/bin/env python
"""Reference local agent: answers questions about India's development data with the india-rag tools.

Two modes:

* ``--llm none``   (default): a deterministic planner. It routes the question to the right tools,
                   runs them and writes a cited answer. No model needed, reproducible on any laptop.
* ``--llm ollama`` : a real tool-calling loop against a local LLM served by Ollama on 127.0.0.1:11434
                   (e.g. ``ollama pull qwen2.5:7b``). The LLM chooses the tools. This is the same
                   protocol Yankee AI uses with the MCP / HTTP tool servers.

    python agent/local_agent.py "How has stunting changed in Bihar?"
    python agent/local_agent.py "Which districts are most like Araria?"
    python agent/local_agent.py --llm ollama --model qwen2.5:7b "Did Ujjwala work in the north-east?"
"""
from __future__ import annotations

import argparse
import json
import os
import re
import sys
import urllib.request
from pathlib import Path

os.environ.setdefault("HF_HUB_DISABLE_PROGRESS_BARS", "1")
os.environ.setdefault("TRANSFORMERS_VERBOSITY", "error")
os.environ.setdefault("HF_HUB_DISABLE_IMPLICIT_TOKEN", "1")
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from indiarag.tools import TOOL_SCHEMAS, IndiaTools  # noqa: E402

SYSTEM = ("You are an analyst of India's development data running on a local machine. Use the tools for every number: "
          "get_indicator, rank_places, biggest_changes, compare_places, sdg_scores, scheme_effect, city_air_quality and the "
          "others return exact values; search_development_knowledge returns definitions, methods and caveats as cards. "
          "Never invent figures. Say which survey round or year each number is from (NFHS-5 = 2019-21, NFHS-4 = 2015-16), "
          "cite card ids in [brackets] and sources by name, and mention caveats (correlation is not causation; before/after "
          "is not causal; district data covers NFHS-5 phase-1 states only). End with one or two insights the numbers support.")

RANK_RX = re.compile(r"\b(top|best|worst|highest|lowest|rank|ranking|which (states?|districts?|cities|city)|most|least|lead|lag)\b", re.I)
CHANGE_RX = re.compile(r"\b(chang|improv|progress|declin|worsen|since nfhs|over time|trend|fastest|biggest (gain|drop|change)|movers?)", re.I)
WHY_RX = re.compile(r"^\s*(what|why|how|explain|define|tell me about|describe)\b", re.I)


def log(step: str, msg: str, quiet=False):
    if not quiet:
        print(f"\033[36m[{step}]\033[0m {msg}", file=sys.stderr, flush=True)


def f(v, nd=1):
    if v is None:
        return "n/a"
    if isinstance(v, float) and v.is_integer() and nd == 1:
        return f"{v:,.0f}"
    return f"{v:,.{nd}f}"


def signed(v):
    return "n/a" if v is None else (f"+{f(v)}" if v > 0 else f(v))


# =========================================================================== deterministic planner
class Planner:
    def __init__(self, tools: IndiaTools, quiet: bool = False):
        self.t = tools
        self.d = tools.data
        self.quiet = quiet
        self.trace: list[dict] = []

    def call(self, name, **args):
        args = {k: v for k, v in args.items() if v is not None}
        res = self.t.call(name, args)
        self.trace.append({"tool": name, "args": args, "error": res.get("error")})
        log("tool", f"{name}({json.dumps(args, ensure_ascii=False)})" + (f" -> ERROR {res['error']}" if "error" in res else ""), self.quiet)
        return res

    # ------------------------------------------------------------------ routing
    def answer(self, q: str) -> str:
        ql = q.lower()
        m = self.d.mentions(q)
        inds = self.d.find_indicators(q)
        states = [s for s in m["state"]]
        districts = [(d, s) for d, s in m["district"] if not states or s in states or d not in states]
        districts = [(d, s) for d, s in districts if d not in states]  # 'Bihar' is not the district
        district_level = bool(re.search(r"\bdistricts?\b", ql))
        air = bool(re.search(r"\b(aqi|air|pollut\w*|smog|pm2\.?5|pm10)\b", ql))
        log("plan", f"states={states} districts={districts[:3]} cities={m['city'][:3]} schemes={m['scheme']} indicators={inds}", self.quiet)

        if re.search(r"\b(similar|like|resembl\w*|peers?)\b", ql) and (districts or m["district"]):
            d, s = (districts or m["district"])[0]
            return self.similar(f"{d}, {s}")
        if "diwali" in ql or "firecracker" in ql or "fireworks" in ql:
            return self.diwali(m["city"][0] if m["city"] else None)
        if re.search(r"\b(inequal|unequal|gini|concentrat|disparit)", ql) and air:
            return self.inequality()
        if air and inds and re.search(r"\b(health|link|correlat|relat|affect|impact)", ql):
            return self.air_health(inds[0])
        if air and re.search(r"\b(health|respirator|ari|lung)", ql):
            return self.air_health("ari")
        if air or (m["city"] and not states and not inds):
            if m["city"] and not (RANK_RX.search(ql) and not re.search(rf"\b{re.escape(m['city'][0].lower())}\b", ql)):
                return self.city(m["city"][0], season=bool(re.search(r"stubble|season|winter|november|october|month", ql)))
            year = re.search(r"\b(20(1[5-9]|2[0-6]))\b", ql)
            return self.aqi_rank(int(year.group(1)) if year else None, "best" if re.search(r"\b(clean|best|least)", ql) else "worst",
                                 states[0] if states else None)
        if re.search(r"\b(sdg|sustainable development|goals?)\b", ql):
            if WHY_RX.search(q) and re.search(r"\b(calculat|comput|method|score[sd]? (are|is) )", ql):
                return self.search(q, kind="method")
            goal = re.search(r"\b(?:sdg|goal)\s*(\d{1,2})\b", ql)
            if RANK_RX.search(ql) and not (states and not re.search(r"which states", ql)):
                return self.sdg_rank(int(goal.group(1)) if goal else None)
            return self.sdg(states[0] if states else "India")
        if m["scheme"] and not (re.search(r"\bcorrelat", ql)):
            return self.scheme(m["scheme"][0], "district" if district_level else "state", states[0] if (states and district_level) else None)
        if re.search(r"\bschemes?\b", ql):
            return self.schemes()
        if re.search(r"\b(correlat\w*|relationship|related|associat\w*|link between|linked)\b", ql) and len(inds) >= 2:
            return self.correlate(inds[0], inds[1], "district" if district_level else "state")
        places = states + [f"{d}, {s}" for d, s in districts]
        if (re.search(r"\b(compare|comparison|versus|vs\.?)\b", ql) or len(places) >= 2) and len(places) >= 2 and inds:
            return self.compare(places, inds)
        if inds and RANK_RX.search(ql) and not (places and not district_level and not re.search(r"which", ql)):
            within = states[0] if (district_level and states) else None
            order = self._order(ql)
            if CHANGE_RX.search(ql):
                return self.movers(inds[0], "district" if district_level else "state", within)
            return self.rank(inds[0], "district" if district_level else "state", order, within)
        if inds and CHANGE_RX.search(ql) and not places:
            return self.movers(inds[0], "district" if district_level else "state", states[0] if (district_level and states) else None)
        if inds and places:
            return self.indicator(places[0], inds)
        if inds and not places:
            return self.indicator("India", inds)
        if places:
            return self.profile(places[0])
        return self.search(q)

    @staticmethod
    def _order(ql):
        if re.search(r"\b(worst|lag|poorest|bottom|weakest)", ql):
            return "worst"
        if re.search(r"\b(lowest|least)\b", ql):
            return "lowest"
        if re.search(r"\b(highest|most)\b", ql):
            return "highest"
        return "best"

    # ------------------------------------------------------------------ composers
    def context(self, q, k=2, **kw):
        r = self.call("search_development_knowledge", query=q, k=k, **kw)
        return r.get("results", [])

    def search(self, q, kind=None):
        hits = self.context(q, k=4, kind=kind)
        if not hits:
            return "I couldn't find anything relevant in the knowledge base. Try naming a state, district, city, indicator or scheme."
        out = [f"From the knowledge base:"]
        for h in hits[:3]:
            body = h["text"].split(". ", 1)[-1]
            out.append(f"- **{h['title']}** [{h['id']}]: {body[:600]}{'…' if len(body) > 600 else ''}")
        return "\n".join(out)

    def indicator(self, place, inds):
        lines = []
        for i in inds[:4]:
            r = self.call("get_indicator", place=place, indicator=i)
            if "error" in r:
                lines.append(f"- {self.d.label(i)}: {r['error']}")
                continue
            line = f"- **{r['indicator']}**: {f(r['nfhs5'])} in NFHS-5 (2019-21)"
            if r["nfhs4"] is not None:
                line += f", {signed(r['change'])} since NFHS-4 (2015-16, {f(r['nfhs4'])})"
            ref = r.get("india_nfhs5") if r["level"] == "state" else r.get("state_nfhs5")
            if ref is not None and r["level"] != "india":
                line += f"; {'India' if r['level'] == 'state' else r['entity'].split(', ')[1]} average {f(ref)}"
            rk = r.get("rank_among_states") or r.get("rank_within_state")
            if rk:
                line += f"; rank {rk['rank']} of {rk['of']}" + (f" districts in {rk['within']}" if rk.get("within") else " states/UTs") + f" ({r['direction']})"
            if r.get("urban_nfhs5") is not None and r["level"] != "district":
                line += f". Urban {f(r['urban_nfhs5'])}, rural {f(r['rural_nfhs5'])}"
            lines.append(line + ".")
            src = r["source"]
        ent = r.get("entity", place)
        insight = self._insight_indicator(r) if "error" not in r else ""
        return f"**{ent}**\n" + "\n".join(lines) + (f"\n\n{insight}" if insight else "") + f"\n\nSource: {src}."

    def _insight_indicator(self, r):
        if r.get("change") is None or r["direction"] == "neutral":
            return ""
        good = (r["change"] > 0) == (r["direction"] == "higher is better")
        if r["change"] == 0:
            return ""
        return f"Insight: {r['entity']} {'improved' if good else 'worsened'} on {r['indicator'].split(' (')[0].lower()} between the two surveys" + (
            "." if good else ", so this is a priority area.")

    def rank(self, ind, level, order, within):
        r = self.call("rank_places", indicator=ind, level=level, order=order, n=10, state=within)
        if "error" in r:
            return r["error"]
        rows = r["results"]
        head = f"**{order.capitalize()} {'districts' + (' in ' + within if within else '') if level == 'district' else 'states/UTs'}: {r['indicator']}** ({r['direction']}; NFHS-5, 2019-21)"
        body = "\n".join(f"{i + 1}. {x['name']}{', ' + x['state'] if level == 'district' and not within else ''}: {f(x['value'])}"
                         + (f" (NFHS-4 {f(x['nfhs4'])})" if x.get("nfhs4") is not None else "") for i, x in enumerate(rows))
        tail = f"\n\nIndia: {f(r['india_nfhs5'])}. {r['count']} {'districts' if level == 'district' else 'states/UTs'} have data."
        if level == "district":
            tail += " District data covers the 21 NFHS-5 phase-1 states/UTs only."
        return head + "\n" + body + tail + f"\n\nSource: {r['source']}."

    def movers(self, ind, level, within):
        r = self.call("biggest_changes", indicator=ind, level=level, n=5, state=within)
        if "error" in r:
            return r["error"]
        fmt = lambda x: f"{x['name']}{', ' + x['state'] if 'state' in x and not within else ''}: {f(x['nfhs4'])} → {f(x['nfhs5'])} ({signed(x['change'])})"  # noqa: E731
        return (f"**Change in {r['indicator']}, NFHS-4 (2015-16) → NFHS-5 (2019-21)**\n"
                f"Most improved:\n" + "\n".join(f"- {fmt(x)}" for x in r["most_improved"]) +
                f"\nLeast improved or worsened:\n" + "\n".join(f"- {fmt(x)}" for x in r["most_worsened"]) +
                f"\n\n{r['improved_count']} of {r['count']} {'districts' if level == 'district' else 'states/UTs'} improved."
                f"\n\nSource: {r['source']}.")

    def compare(self, places, inds):
        r = self.call("compare_places", places=places, indicators=inds[:4])
        if "error" in r:
            return r["error"]
        labels = [self.d.label(self.d.resolve_indicator(i)) for i in inds[:4]]
        lines = [f"**Comparison** (NFHS-5 2019-21; change since NFHS-4 in brackets)"]
        for lab in labels:
            vals = []
            for row in r["rows"]:
                v = row.get(lab)
                vals.append(f"{row['entity']} {f(v['nfhs5'])}" + (f" ({signed(v['change'])})" if v and v['change'] is not None else "") if v else f"{row['entity']} n/a")
            lines.append(f"- {lab}: " + "; ".join(vals))
        return "\n".join(lines) + f"\n\nSource: {r['source']}."

    def correlate(self, x, y, level):
        r = self.call("correlate_indicators", x=x, y=y, level=level)
        if "error" in r:
            return r["error"]
        return (f"**{r['x']}** vs **{r['y']}** across {r['n']} {'districts' if level == 'district' else 'states/UTs'}: "
                f"Pearson r = {f(r['pearson_r'], 2)} ({r['interpretation']}); slope {f(r['slope'], 2)}.\n\n{r['caveat']}\n\nSource: {r['source']}.")

    def sdg(self, state):
        r = self.call("sdg_scores", state=state)
        if "error" in r:
            return r["error"]
        goals = "\n".join(f"- SDG {g['goal']} {g['name']}: {f(g['score'])} ({g['category']})"
                          + (f", NFHS-4 {f(g['score_nfhs4'])}" if g["score_nfhs4"] is not None else "") for g in r["goals"])
        weak = "; ".join(f"{w['indicator']} {f(w['value'])} (target {w['target']}, score {f(w['score'])})" for w in r["weakest_indicators"][:3])
        rank = f", rank {r['rank']} of {r['of']}" if r["rank"] else ""
        ctx = self.context("How the SDG scores are calculated", k=1, kind="method")
        return (f"**{state}: SDG composite {f(r['composite'])} ({r['category']}{rank})**\n{goals}\n\nWeakest indicators: {weak}.\n"
                f"Goals 8-10, 12-15 and 17 have no indicator yet.\n\nMethod: {r['method']} [{ctx[0]['id'] if ctx else 'method:sdg'}]\n\nSource: {r['source']}.")

    def sdg_rank(self, goal):
        r = self.call("sdg_ranking", goal=goal, n=10)
        rows = "\n".join(f"{i + 1}. {x['state']}: {f(x['score'])} ({x['category']})" for i, x in enumerate(r["results"]))
        return f"**SDG {'goal ' + str(goal) if goal else 'composite'} ranking**\n{rows}\n\nIndia: {f(r['india'])}. [method:sdg]\n\nSource: {r['source']}."

    def scheme(self, sid, level, within):
        r = self.call("scheme_effect", scheme=sid, level=level, state=within, n=5)
        if "error" in r:
            return r["error"]
        fmt = lambda x: f"{x['name']}{', ' + x['state'] if 'state' in x and not within else ''} ({f(x['v4'])} → {f(x['v5'])}, {f(x['gap_closed_pct'], 0)}% of gap closed)"  # noqa: E731
        conv = r["convergence"]
        out = [f"**{r['scheme']}** (launched {r['launched']}): {r['indicator']}",
               f"India: {f(r['india']['nfhs4'])} (NFHS-4, 2015-16) → {f(r['india']['nfhs5'])} (NFHS-5, 2019-21), closing {f(r['india']['gap_closed_pct'], 0)}% of the gap to {r['target']}.",
               f"{r['improved']} of {r['n']} {'districts' + (' in ' + within if within else '') if level == 'district' else 'states/UTs'} improved; median gap closed {f(r['median_gap_closed_pct'], 0)}%.",
               "Most gap closed: " + "; ".join(fmt(x) for x in r["top"]) + ".",
               "Least: " + "; ".join(fmt(x) for x in r["bottom"]) + "."]
        if r["lagging"]:
            out.append("Lagging (behind at baseline and gaining slowly): " + ", ".join(x["name"] for x in r["lagging"][:5]) + ".")
        if conv:
            out.append(f"Insight: {'places that started behind gained faster (convergence)' if conv['converging'] else 'places that started behind did not catch up (no convergence)'}; "
                       f"each +10 points of baseline means {signed(conv['slope_per_10pts_baseline'])} points of gain.")
        if r.get("note"):
            out.append(f"Note: {r['note']}")
        out.append(f"{r['caveat']} [method:gap_closed]\n\nSource: {r['source']}.")
        return "\n".join(out)

    def schemes(self):
        r = self.call("scheme_effect")
        rows = sorted(r["schemes"], key=lambda x: -(x["gap_closed_pct"] or -999))
        body = "\n".join(f"- {x['scheme']}: {x['indicator']} {f(x['nfhs4'])} → {f(x['nfhs5'])}, {f(x['gap_closed_pct'], 0)}% of gap closed; {x['states_improved']} states improved"
                         for x in rows)
        return f"**Scheme outcomes, India, NFHS-4 (2015-16) → NFHS-5 (2019-21)**\n{body}\n\nBefore/after comparison, not causal. [method:gap_closed]\n\nSource: {r['source']}."

    def city(self, city, season=False):
        r = self.call("city_air_quality", city=city)
        if "error" in r:
            return r["error"]
        ys = r["years"][-4:]
        rows = "\n".join(f"- {y['year']}{' (to ' + y['partial_year_to'] + ')' if y.get('partial_year_to') else ''}: mean AQI {f(y['mean_aqi'], 0)} ({y['status']}), "
                         f"{f(y['poor_or_worse_pct'], 0)}% of days Poor or worse ({y['days']} days reported)" for y in ys)
        out = [f"**{r['city']} ({r['state']}) air quality**", rows]
        if r["rank_most_polluted"]:
            k = r["rank_most_polluted"]
            out.append(f"Ranked {k['rank']} most polluted of {k['of']} cities in {k['year']}.")
        if r["season"]:
            mm = r["season"]["monthly_mean_2019_2025"]
            worst = max(mm, key=mm.get)
            best = min(mm, key=mm.get)
            out.append(f"Seasonality (2019-2025 average): worst month {worst} (AQI {mm[worst]}), cleanest {best} (AQI {mm[best]}); "
                       f"November is {f(r['season']['nov_over_sep'], 2)}× September." + (" [method:season]" if season else ""))
        if r["diwali"]:
            out.append(f"Around Diwali AQI changes by {signed(r['diwali']['avg_change_pct'])}% on average over {r['diwali']['years']} years (partly seasonal). [method:diwali]")
        out.append(f"\nSource: {r['source']}.")
        return "\n".join(out)

    def aqi_rank(self, year, order, state):
        r = self.call("air_quality_ranking", year=year, order=order, n=10, state=state)
        rows = "\n".join(f"{i + 1}. {x['city']} ({x['state']}): mean AQI {f(x['mean'], 0)}, {f(x['poor_pct'], 0)}% days Poor or worse"
                         for i, x in enumerate(r["results"]))
        return (f"**{'Most' if order == 'worst' else 'Least'} polluted cities {r['year']}{' in ' + state if state else ''}** "
                f"(annual mean AQI; cities with 200+ reported days: {r['cities_with_200_days']})\n{rows}\n\n{r['scale']}.\n\nSource: {r['source']}.")

    def inequality(self):
        r = self.call("air_inequality")
        return (f"**Air pollution inequality, {r['year']}** ({r['cities']} cities)\n"
                f"- Gini of Poor-or-worse days across cities: {f(r['gini_poor_days'], 2)}\n"
                f"- The 10% most affected cities account for {f(r['top10pct_share_of_poor_days_pct'], 0)}% of all Poor-or-worse city-days\n"
                f"- Indo-Gangetic plain mean AQI {f(r['igp_mean_aqi'], 0)} vs {f(r['rest_mean_aqi'], 0)} in the rest of India\n\n"
                f"{r['definition']} [method:inequality]\n\nSource: {r['source']}.")

    def diwali(self, city):
        r = self.call("diwali_effect", city=city, n=10)
        if city:
            per = ", ".join(f"{y}: {signed(v)}%" for y, v in r["per_year_pct"].items() if v is not None)
            return (f"**Diwali effect in {r['city']}**: AQI on Diwali to +2 days is {signed(r['avg_change_pct'])}% vs the week before last, "
                    f"averaged over {r['years']} years.\nPer year: {per}.\n\n{r['method']} [method:diwali]\n\nSource: {r['source']}.")
        rows = "\n".join(f"{i + 1}. {x['city']} ({x['state']}): {signed(x['avg_change_pct'])}% ({x['years']} yrs)" for i, x in enumerate(r["top"]))
        return (f"**Largest average AQI rise around Diwali** ({r['rising']} of {r['cities']} cities rise)\n{rows}\n\n"
                f"Part of the rise is seasonal. Cities with clean baseline air show large % jumps. [method:diwali]\n\nSource: {r['source']}.")

    def air_health(self, ind):
        r = self.call("air_vs_health", indicator=ind)
        if "error" in r:
            return r["error"]
        return (f"**{r['x']} vs {r['y']}** across {r['n']} states: Pearson r = {f(r['pearson_r'], 2)} ({r['interpretation']}); "
                f"+50 AQI ≈ {signed(r['change_per_50_aqi'])} points.\n\n{r['caveat']} [method:aqi_health]\n\nSource: {r['source']}.")

    def similar(self, district):
        r = self.call("similar_districts", district=district, n=5)
        if "error" in r:
            return r["error"]
        me = r["district"]
        rows = "\n".join(f"- {x['district']} ({x['state']}): wellbeing z {f(x['wellbeing_z'], 2)}, distance {f(x['distance'], 2)}" for x in r["similar"])
        best = max(r["similar"], key=lambda x: x["wellbeing_z"])
        return (f"**Districts most like {me['district']} ({me['state']})** on women and child indicators "
                f"(wellbeing z {f(me['wellbeing_z'], 2)}; positive = better than the average district):\n{rows}\n\n"
                f"Insight: {best['district']} has the best outcomes among these peers, so it is a good comparison for what worked.\n"
                f"Indicators: {', '.join(i.split(' (')[0] for i in r['indicators'])}. [method:similar]\n\nSource: {r['source']}.")

    def profile(self, place):
        e = self.d.resolve_entity(place)
        if e and e.level == "district":
            hits = self.context(f"{e.name} district {e.state}", k=1, kind="district", state=e.state)
        else:
            hits = self.context(f"{place} development profile", k=1, kind="state", state=e.name if e and e.level != "india" else None)
        if not hits:
            return self.search(place)
        h = hits[0]
        out = f"**{h['title']}** [{h['id']}]\n{h['text'].split('. ', 1)[-1]}"
        if e and e.level == "state":
            r = self.call("sdg_scores", state=e.name)
            weak = r["weakest_indicators"][0]
            out += f"\n\nInsight: its weakest SDG indicator is {weak['indicator'].lower()} ({f(weak['value'])} vs target {weak['target']})."
        return out


# =========================================================================== Ollama tool loop
def ollama_chat(model: str, messages: list, host: str) -> dict:
    body = json.dumps({"model": model, "messages": messages, "stream": False, "options": {"temperature": 0},
                       "tools": [{"type": "function", "function": t} for t in TOOL_SCHEMAS]}).encode()
    req = urllib.request.Request(f"{host}/api/chat", body, {"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=600) as r:
        return json.loads(r.read())["message"]


def llm_run(tools: IndiaTools, question: str, model: str, host: str, max_steps: int = 8) -> str:
    messages = [{"role": "system", "content": SYSTEM}, {"role": "user", "content": question}]
    for _ in range(max_steps):
        msg = ollama_chat(model, messages, host)
        messages.append(msg)
        calls = msg.get("tool_calls") or []
        if not calls:
            return msg.get("content", "")
        for c in calls:
            fn = c["function"]
            args = fn.get("arguments") or {}
            if isinstance(args, str):
                args = json.loads(args)
            result = tools.call(fn["name"], args)
            log("tool", f"{fn['name']}({json.dumps(args, ensure_ascii=False)})" + (f" -> ERROR {result['error']}" if "error" in result else ""))
            messages.append({"role": "tool", "content": json.dumps(result, ensure_ascii=False)[:8000]})
    return "(stopped after max_steps)"


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("question")
    ap.add_argument("--llm", choices=["none", "ollama"], default="none")
    ap.add_argument("--model", default="qwen2.5:7b")
    ap.add_argument("--ollama-host", default="http://127.0.0.1:11434")
    ap.add_argument("--quiet", action="store_true", help="hide the tool trace")
    a = ap.parse_args()
    tools = IndiaTools()
    if a.llm == "ollama":
        out = llm_run(tools, a.question, a.model, a.ollama_host)
    else:
        out = Planner(tools, a.quiet).answer(a.question)
    print("\n" + out)


if __name__ == "__main__":
    main()
