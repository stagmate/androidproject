"""Exact analytics over the dashboard data. Each function returns plain dicts with a `source` field.

These are Python ports of the dashboard's JavaScript (ogd-india/lib/*.mjs and app/*/page.tsx);
tests/test_parity.py checks the SDG and scheme numbers against the JavaScript itself.
"""
from __future__ import annotations

import math
from functools import reduce

from .data import SOURCES, Data, Entity


def jsum(xs) -> float:
    """Left-to-right float addition, like JS reduce((a, b) => a + b, 0). (Python 3.12+ sum() compensates.)"""
    return reduce(lambda a, b: a + b, xs, 0.0)


def fmean(xs) -> float:
    xs = list(xs)
    return jsum(xs) / len(xs)


def jround(x: float, nd: int = 0) -> float:
    """JavaScript Math.round semantics (half up), optionally at nd decimals."""
    f = 10 ** nd
    return math.floor(x * f + 0.5) / f


def finite(x) -> bool:
    return isinstance(x, (int, float)) and not (isinstance(x, float) and (math.isnan(x) or math.isinf(x)))


def r1(x):
    return None if not finite(x) else round(x, 1)


# ============================================================================ NFHS indicators
class Analytics:
    def __init__(self, data: Data):
        self.d = data

    # ------------------------------------------------------------------ helpers
    def _state_val(self, state: str, ind: str):
        v = self.d.states.get(state, {}).get(ind)
        return v if v else [None, None, None, None]

    def _rank(self, ind: str, state: str) -> dict | None:
        dirn = self.d.direction(ind)
        vals = [(s, v[ind][0]) for s, v in self.d.states.items() if s != "India" and finite(v.get(ind, [None])[0])]
        if not vals or state not in dict(vals):
            return None
        rev = dirn >= 0  # rank 1 = best (or highest when direction unknown)
        order = sorted(vals, key=lambda x: x[1], reverse=rev)
        pos = [s for s, _ in order].index(state) + 1
        return {"rank": pos, "of": len(order), "basis": "best first" if dirn else "highest first"}

    # ------------------------------------------------------------------ tools
    def get_indicator(self, ent: Entity, ind: str) -> dict:
        label = self.d.label(ind)
        dirn = self.d.direction(ind)
        if ent.level in ("state", "india"):
            v5, v4, u5, r5 = self._state_val(ent.name, ind)
            india = self._state_val("India", ind)[0]
            return {"entity": ent.label(), "level": ent.level, "indicator": label, "indicator_id": ind,
                    "nfhs5": v5, "nfhs4": v4, "change": r1(v5 - v4) if finite(v5) and finite(v4) else None,
                    "urban_nfhs5": u5, "rural_nfhs5": r5, "india_nfhs5": india,
                    "direction": {1: "higher is better", -1: "lower is better", 0: "neutral"}[dirn],
                    "rank_among_states": self._rank(ind, ent.name) if ent.level == "state" else None,
                    "source": f"{SOURCES['nfhs5_state']}; {SOURCES['nfhs4']}"}
        if ent.level == "district":
            d = next(x for x in self.d.districts if x["district"] == ent.name and x["state"] == ent.state)
            v5, v4 = (d["v"].get(ind) or [None, None])[:2]
            st = self._state_val(ent.state, ind)[0]
            peers = [x["v"][ind][0] for x in self.d.districts if x["state"] == ent.state and finite((x["v"].get(ind) or [None])[0])]
            rank = None
            if finite(v5) and peers:
                rev = dirn >= 0
                order = sorted(peers, reverse=rev)
                rank = {"rank": order.index(v5) + 1, "of": len(order), "within": ent.state}
            return {"entity": ent.label(), "level": "district", "indicator": label, "indicator_id": ind,
                    "nfhs5": v5, "nfhs4": v4, "change": r1(v5 - v4) if finite(v5) and finite(v4) else None,
                    "state_nfhs5": st, "direction": {1: "higher is better", -1: "lower is better", 0: "neutral"}[dirn],
                    "rank_within_state": rank, "source": f"{SOURCES['nfhs5_district']}; {SOURCES['nfhs4']}"}
        raise ValueError("NFHS indicators exist for India, states and districts, not cities")

    def rank(self, ind: str, level: str = "state", order: str = "best", n: int = 10, state: str | None = None) -> dict:
        dirn = self.d.direction(ind)
        if level == "state":
            rows = [{"name": s, "value": v[ind][0], "nfhs4": v[ind][1]} for s, v in self.d.states.items()
                    if s != "India" and v.get(ind) and finite(v[ind][0])]
        else:
            rows = [{"name": x["district"], "state": x["state"], "value": x["v"][ind][0], "nfhs4": x["v"][ind][1]}
                    for x in self.d.districts if (not state or x["state"] == state) and x["v"].get(ind) and finite(x["v"][ind][0])]
        if order in ("best", "worst") and dirn == 0:
            order = "highest" if order == "best" else "lowest"
        desc = {"best": dirn > 0, "worst": dirn < 0, "highest": True, "lowest": False}[order]
        rows.sort(key=lambda r: r["value"], reverse=desc)
        return {"indicator": self.d.label(ind), "indicator_id": ind, "level": level, "order": order,
                "direction": {1: "higher is better", -1: "lower is better", 0: "neutral"}[dirn],
                "within": state, "count": len(rows), "results": rows[:n],
                "india_nfhs5": self._state_val("India", ind)[0],
                "source": SOURCES["nfhs5_state" if level == "state" else "nfhs5_district"]}

    def movers(self, ind: str, level: str = "state", n: int = 10, state: str | None = None) -> dict:
        """Biggest improvements and declines from NFHS-4 to NFHS-5 (direction-aware)."""
        dirn = self.d.direction(ind) or 1
        if level == "state":
            src = [(s, None, v.get(ind)) for s, v in self.d.states.items() if s != "India"]
        else:
            src = [(x["district"], x["state"], x["v"].get(ind)) for x in self.d.districts if not state or x["state"] == state]
        rows = [{"name": nm, **({"state": st} if st else {}), "nfhs4": v[1], "nfhs5": v[0], "change": r1(v[0] - v[1]),
                 "improvement": r1((v[0] - v[1]) * dirn)} for nm, st, v in src if v and finite(v[0]) and finite(v[1])]
        rows.sort(key=lambda r: r["improvement"], reverse=True)
        return {"indicator": self.d.label(ind), "level": level, "within": state, "count": len(rows),
                "most_improved": rows[:n], "most_worsened": rows[::-1][:n],
                "improved_count": sum(r["improvement"] > 0 for r in rows),
                "source": f"{SOURCES['nfhs5_state' if level == 'state' else 'nfhs5_district']}; {SOURCES['nfhs4']}"}

    def compare(self, ents: list[Entity], inds: list[str]) -> dict:
        table = []
        for e in ents:
            row = {"entity": e.label()}
            for i in inds:
                try:
                    g = self.get_indicator(e, i)
                    row[self.d.label(i)] = {"nfhs5": g["nfhs5"], "nfhs4": g["nfhs4"], "change": g["change"]}
                except (ValueError, StopIteration):
                    row[self.d.label(i)] = None
            table.append(row)
        return {"rows": table, "source": f"{SOURCES['nfhs5_state']}; {SOURCES['nfhs5_district']}"}

    def correlate(self, x: str, y: str, level: str = "state") -> dict:
        pts = []
        if level == "state":
            for s, v in self.d.states.items():
                if s != "India" and finite((v.get(x) or [None])[0]) and finite((v.get(y) or [None])[0]):
                    pts.append((s, v[x][0], v[y][0]))
        else:
            for dd in self.d.districts:
                a, b = (dd["v"].get(x) or [None])[0], (dd["v"].get(y) or [None])[0]
                if finite(a) and finite(b):
                    pts.append((f"{dd['district']}, {dd['state']}", a, b))
        r = pearson([p[1] for p in pts], [p[2] for p in pts])
        a, b = linfit([p[1] for p in pts], [p[2] for p in pts]) if len(pts) > 2 else (None, None)
        return {"x": self.d.label(x), "y": self.d.label(y), "level": level, "n": len(pts), "pearson_r": r3(r),
                "slope": r3(b), "interpretation": interpret_r(r),
                "caveat": "Correlation across places is not causation; income, region and survey error confound it.",
                "source": SOURCES["nfhs5_state" if level == "state" else "nfhs5_district"]}

    # ------------------------------------------------------------------ SDG
    def sdg_values(self) -> dict:
        cfg = self.d.config["sdg"]
        year, min_days = cfg["aqiYear"], cfg["aqiMinDays"]
        values = {s: {k: [a[0], a[1]] for k, a in v.items()} for s, v in self.d.states.items()}
        by_state: dict[str, list[float]] = {}
        for c in self.d.aqi["cities"].values():
            y = c["years"].get(str(year))
            if c.get("state") and y and y[1] >= min_days:
                by_state.setdefault(c["state"], []).append(y[0])
        for s, v in by_state.items():
            if s in values:
                values[s]["aqi_mean"] = [jround(fmean(v)), None]
        if "India" in values:
            values["India"]["aqi_mean"] = [jround(fmean([x for v in by_state.values() for x in v])), None]
        return values

    def sdg_all(self) -> dict:
        return score_states(self.sdg_values(), self.d.config["sdg"])

    def sdg_scores(self, state: str) -> dict:
        res = self.sdg_all()
        cfg = self.d.config["sdg"]
        st = res["states"][state]
        names = {g["n"]: g["name"] for g in cfg["goals"]}
        ranking = sorted(((s, v["composite"]) for s, v in res["states"].items() if s != "India"), key=lambda x: -x[1])
        goals = [{"goal": n, "name": names[n], "score": g["s5"], "score_nfhs4": g["s4"], "category": category(g["s5"])}
                 for n, g in sorted(st["goals"].items())]
        inds = [{"goal": i["goal"], "indicator": i["short"], "value": st["per"][i["id"]]["v5"], "nfhs4": st["per"][i["id"]]["v4"],
                 "target": i["target"], "score": st["per"][i["id"]]["s5"]} for i in res["indicators"]]
        return {"state": state, "composite": st["composite"], "category": category(st["composite"]),
                "rank": None if state == "India" else [s for s, _ in ranking].index(state) + 1, "of": len(ranking),
                "goals": goals, "weakest_indicators": sorted([i for i in inds if i["score"] is not None], key=lambda i: i["score"])[:5],
                "uncovered_goals": {int(k): v for k, v in cfg["gaps"].items()},
                "method": "Indicator score = distance to target, 100 at target and 0 at the worst state (NITI Aayog SDG India Index method); goal = mean of its indicators; composite = mean of goals.",
                "source": SOURCES["sdg"]}

    def sdg_ranking(self, goal: int | None = None, n: int = 36) -> dict:
        res = self.sdg_all()
        key = (lambda v: v["composite"]) if goal is None else (lambda v: (v["goals"].get(goal) or {}).get("s5"))
        rows = [{"state": s, "score": key(v), "category": category(key(v))} for s, v in res["states"].items()
                if s != "India" and key(v) is not None]
        rows.sort(key=lambda r: -r["score"])
        return {"goal": goal, "results": rows[:n], "india": key(res["states"]["India"]), "source": SOURCES["sdg"]}

    # ------------------------------------------------------------------ schemes
    def scheme(self, sid: str) -> dict:
        for s in self.d.config["schemes"]:
            if s["id"] == sid:
                return s
        raise KeyError(sid)

    def scheme_effect(self, sid: str, level: str = "state", n: int = 5, state: str | None = None) -> dict:
        s = self.scheme(sid)
        ind = s["ind"]
        if level == "state":
            rows = [{"name": nm, "v4": v[ind][1], "v5": v[ind][0]} for nm, v in self.d.states.items()
                    if nm != "India" and v.get(ind) and finite(v[ind][0]) and finite(v[ind][1])]
        else:
            rows = [{"name": x["district"], "state": x["state"], "v4": x["v"][ind][1], "v5": x["v"][ind][0]}
                    for x in self.d.districts if (not state or x["state"] == state)
                    and x["v"].get(ind) and finite(x["v"][ind][0]) and finite(x["v"][ind][1])]
        for r in rows:
            r["gain"] = r1((r["v5"] - r["v4"]) * (1 if s["higher"] else -1))
            g = gap_closed(r["v4"], r["v5"], s)
            r["gap_closed_pct"] = None if g is None else r1(g)
        gains_raw = [(r["v5"] - r["v4"]) * (1 if s["higher"] else -1) for r in rows]
        gaps = sorted(g for g in (gap_closed(r["v4"], r["v5"], s) for r in rows) if g is not None)
        med_gap = gaps[len(gaps) // 2] if gaps else None
        avg_gain = fmean(gains_raw) if rows else None
        bases = sorted(r["v4"] for r in rows)
        med_base = bases[len(bases) // 2] if bases else None
        for r, g in zip(rows, gains_raw):
            behind = r["v4"] < med_base if s["higher"] else r["v4"] > med_base
            fast = g >= avg_gain
            r["pattern"] = ("Catching up" if fast else "Lagging") if behind else ("Pulling ahead" if fast else "Plateauing")
        _, slope = linfit([r["v4"] for r in rows], gains_raw) if len(rows) > 2 else (None, None)
        india = self.d.states["India"].get(ind)
        ranked = sorted([r for r in rows if r["gap_closed_pct"] is not None], key=lambda r: -r["gap_closed_pct"])
        counts = {}
        for r in rows:
            counts[r["pattern"]] = counts.get(r["pattern"], 0) + 1
        return {"scheme": s["scheme"], "launched": s["launched"], "indicator": s["label"], "target": s["target"],
                "level": level, "within": state, "n": len(rows),
                "india": {"nfhs4": india[1], "nfhs5": india[0], "gap_closed_pct": r1(gap_closed(india[1], india[0], s))} if india else None,
                "improved": sum(g > 0 for g in gains_raw), "median_gap_closed_pct": r1(med_gap),
                "convergence": None if slope is None else {"slope_per_10pts_baseline": r1(slope * 10), "converging": slope < 0},
                "patterns": counts, "top": ranked[:n], "bottom": ranked[::-1][:n],
                "lagging": [r for r in rows if r["pattern"] == "Lagging"][:n] if level == "state" else
                sorted([r for r in rows if r["pattern"] == "Lagging"], key=lambda r: r["gain"])[:n],
                "note": s.get("note"),
                "caveat": "Before/after comparison, not causal: incomes and overlapping schemes also move these outcomes.",
                "source": f"{SOURCES['nfhs5_state' if level == 'state' else 'nfhs5_district']}; {SOURCES['nfhs4']}"}

    def schemes_overview(self) -> dict:
        out = []
        for s in self.d.config["schemes"]:
            v = self.d.states["India"].get(s["ind"])
            sts = [x[s["ind"]] for nm, x in self.d.states.items() if nm != "India" and x.get(s["ind"]) and finite(x[s["ind"]][1])]
            out.append({"id": s["id"], "scheme": s["scheme"], "indicator": s["label"], "nfhs4": v[1], "nfhs5": v[0],
                        "gap_closed_pct": r1(gap_closed(v[1], v[0], s)),
                        "states_improved": f"{sum((a[0] > a[1]) if s['higher'] else (a[0] < a[1]) for a in sts)}/{len(sts)}"})
        return {"schemes": out, "source": f"{SOURCES['nfhs5_state']}; {SOURCES['nfhs4']}"}

    # ------------------------------------------------------------------ air quality
    MIN_DAYS = 200

    def _city_year(self, year: int):
        out = []
        for c, v in self.d.aqi["cities"].items():
            y = v["years"].get(str(year))
            if y and y[1] >= self.MIN_DAYS:
                out.append({"city": c, "state": v.get("state"), "mean": y[0], "days": y[1], "poor_pct": r1(y[2] * 100),
                            "severe_pct": r1(y[3] * 100), "good_pct": r1(y[4] * 100), "poor_days": jround(y[2] * y[1])})
        return out

    def last_full_year(self) -> int:
        return int(self.d.aqi["lastDate"][:4]) - (0 if self.d.aqi["lastDate"][5:] >= "12-31" else 1)

    def aqi_ranking(self, year: int | None = None, order: str = "worst", n: int = 10, state: str | None = None) -> dict:
        year = year or self.last_full_year()
        rows = [r for r in self._city_year(year) if not state or r["state"] == state]
        rows.sort(key=lambda r: r["mean"], reverse=order == "worst")
        return {"year": year, "order": order, "within": state, "cities_with_200_days": len(rows), "results": rows[:n],
                "scale": "CPCB AQI: 0-50 Good, 51-100 Satisfactory, 101-200 Moderate, 201-300 Poor, 301-400 Very poor, 401+ Severe",
                "source": SOURCES["aqi"]}

    def aqi_city(self, city: str) -> dict:
        c = self.d.aqi["cities"][city]
        last = self.d.aqi["lastDate"]
        years = [{"year": int(y), "mean_aqi": v[0], "days": v[1], "poor_or_worse_pct": r1(v[2] * 100),
                  "severe_pct": r1(v[3] * 100), "good_pct": r1(v[4] * 100), "status": aqi_status(v[0]),
                  **({"partial_year_to": last} if y == last[:4] and last[5:] < "12-31" else {})}
                 for y, v in sorted(c["years"].items())]
        ly = self.last_full_year()
        ranked = sorted(self._city_year(ly), key=lambda r: -r["mean"])
        pos = next((i + 1 for i, r in enumerate(ranked) if r["city"] == city), None)
        dw = self.diwali_effect(city)
        season = self.season(city)
        return {"city": city, "state": c.get("state"), "years": years,
                "rank_most_polluted": {"year": ly, "rank": pos, "of": len(ranked)} if pos else None,
                "diwali": {k: dw[k] for k in ("avg_change_pct", "years")} if dw.get("avg_change_pct") is not None else None,
                "season": season, "source": SOURCES["aqi"]}

    def aqi_inequality(self, year: int | None = None) -> dict:
        year = year or self.last_full_year()
        rows = self._city_year(year)
        igp = set(self.d.config["regions"]["igp"])
        pdays = sorted((r["poor_days"] for r in rows), reverse=True)
        tot = sum(pdays)
        top = math.ceil(len(pdays) * 0.1)
        a = [r["mean"] for r in rows if r["state"] in igp]
        b = [r["mean"] for r in rows if r["state"] not in igp]
        return {"year": year, "cities": len(rows), "gini_poor_days": r3(gini([r["poor_days"] for r in rows])),
                "top10pct_share_of_poor_days_pct": r1(sum(pdays[:top]) / tot * 100) if tot else None,
                "igp_mean_aqi": jround(fmean(a)) if a else None, "rest_mean_aqi": jround(fmean(b)) if b else None,
                "igp_states": sorted(igp), "definition": "Poor+ day = city AQI > 200. Gini 0 = spread evenly, 1 = all in one city.",
                "source": SOURCES["aqi"]}

    def diwali_effect(self, city: str | None = None, n: int = 10) -> dict:
        def uplift(arr):
            pre = [v for v in arr[0:7] if v is not None]
            post = [v for v in arr[14:17] if v is not None]
            return (fmean(post) - fmean(pre)) / fmean(pre) * 100 if len(pre) >= 4 and len(post) >= 2 else None
        if city:
            ys = self.d.diwali.get(city, {})
            per = {int(y): r1(uplift(a)) for y, a in ys.items()}
            vals = [v for v in per.values() if v is not None]
            return {"city": city, "avg_change_pct": r1(fmean(vals)) if vals else None, "years": len(vals),
                    "per_year_pct": per, "diwali_dates": self.d.aqi["diwali"],
                    "method": "Mean AQI on Diwali to +2 days vs days -14 to -8; part of the rise is seasonal (Oct-Nov worsening).",
                    "source": SOURCES["aqi"]}
        rows = []
        for c, ys in self.d.diwali.items():
            ups = [u for u in (uplift(a) for a in ys.values()) if u is not None]
            if len(ups) >= 3:
                rows.append({"city": c, "state": self.d.aqi["cities"].get(c, {}).get("state"), "avg_change_pct": r1(fmean(ups)), "years": len(ups)})
        rows.sort(key=lambda r: -r["avg_change_pct"])
        return {"cities": len(rows), "rising": sum(r["avg_change_pct"] > 0 for r in rows), "top": rows[:n],
                "source": SOURCES["aqi"]}

    def season(self, city: str) -> dict | None:
        yrs = range(2019, 2026)
        months = self.d.aqi["cities"][city].get("months", {})
        clim = []
        for m in range(12):
            v = [months[str(y)][m] for y in yrs if str(y) in months and finite(months[str(y)][m])]
            clim.append(int(jround(fmean(v))) if len(v) >= 3 else None)
        if any(v is None for v in clim):
            return None
        return {"monthly_mean_2019_2025": dict(zip(["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"], clim)),
                "nov_over_sep": r3(clim[10] / clim[8])}

    def aqi_health(self, ind: str) -> dict:
        by_state: dict[str, list[float]] = {}
        for c in self.d.aqi["cities"].values():
            if not c.get("state"):
                continue
            v = [c["years"][str(y)][0] for y in (2019, 2020, 2021) if str(y) in c["years"] and c["years"][str(y)][1] >= 150]
            if v:
                by_state.setdefault(c["state"], []).append(fmean(v))
        pts = [(s, jround(fmean(v)), self.d.states.get(s, {}).get(ind, [None])[0]) for s, v in by_state.items()]
        pts = [p for p in pts if finite(p[2])]
        r = pearson([p[1] for p in pts], [p[2] for p in pts])
        _, b = linfit([p[1] for p in pts], [p[2] for p in pts])
        return {"x": "State mean AQI 2019-21 (monitored cities)", "y": self.d.label(ind), "n": len(pts), "pearson_r": r3(r),
                "change_per_50_aqi": r3(b * 50), "interpretation": interpret_r(r), "points": [{"state": s, "aqi": a, "value": v} for s, a, v in pts],
                "caveat": "City monitors do not represent rural exposure; poverty and cooking fuel confound the link.",
                "source": f"{SOURCES['aqi']}; {SOURCES['nfhs5_state']}"}

    # ------------------------------------------------------------------ similar districts
    def similar_districts(self, ent: Entity, n: int = 5, inds: list[str] | None = None) -> dict:
        wcd = self.d.config["wcd"]
        inds = inds or [w["id"] for w in wcd if w["on"]]
        rows = [(x["district"], x["state"], [(x["v"].get(i) or [None])[0] for i in inds]) for x in self.d.districts]
        rows = [r for r in rows if all(finite(v) for v in r[2])]
        cols = list(zip(*[r[2] for r in rows]))
        mu = [fmean(c) for c in cols]
        sd = [math.sqrt(fmean([(v - m) ** 2 for v in c])) or 1 for c, m in zip(cols, mu)]
        z = [[(v - m) / s for v, m, s in zip(r[2], mu, sd)] for r in rows]
        idx = next((i for i, r in enumerate(rows) if r[0] == ent.name and r[1] == ent.state), None)
        if idx is None:
            return {"error": f"{ent.label()} has missing values for the chosen indicators"}
        dist = sorted(((math.dist(z[idx], zz), j) for j, zz in enumerate(z) if j != idx))[:n]
        goods = {w["id"]: w["good"] for w in wcd}
        well = lambda zz: fmean([v * goods.get(i, 1) for v, i in zip(zz, inds)])  # noqa: E731
        labels = [self.d.label(i) for i in inds]
        fmt = lambda j: {"district": rows[j][0], "state": rows[j][1], "wellbeing_z": r3(well(z[j])),  # noqa: E731
                         "values": dict(zip(labels, rows[j][2]))}
        return {"district": fmt(idx), "similar": [{**fmt(j), "distance": r3(dd)} for dd, j in dist],
                "indicators": labels, "method": "Euclidean distance on z-scores of the indicators across districts.",
                "source": SOURCES["nfhs5_district"]}


# ============================================================================ pure functions
def pearson(xs, ys):
    p = [(x, y) for x, y in zip(xs, ys) if finite(x) and finite(y)]
    if len(p) < 3:
        return float("nan")
    mx, my = fmean(a for a, _ in p), fmean(b for _, b in p)
    sxy = jsum((a - mx) * (b - my) for a, b in p)
    sxx = jsum((a - mx) ** 2 for a, _ in p)
    syy = jsum((b - my) ** 2 for _, b in p)
    return sxy / math.sqrt(sxx * syy)


def linfit(xs, ys):
    mx, my = fmean(xs), fmean(ys)
    sxx = jsum((x - mx) ** 2 for x in xs)
    b = jsum((x - mx) * (y - my) for x, y in zip(xs, ys)) / sxx if sxx else 0.0
    return my - b * mx, b


def gini(values):
    v = sorted(x for x in values if finite(x) and x >= 0)
    n, tot = len(v), sum(v)
    if not n or not tot:
        return float("nan")
    return sum((2 * (i + 1) - n - 1) * x for i, x in enumerate(v)) / (n * tot)


def r3(x):
    return None if not finite(x) else round(x, 3)


def interpret_r(r):
    if not finite(r):
        return "not enough data"
    a = abs(r)
    s = "very weak" if a < 0.2 else "weak" if a < 0.4 else "moderate" if a < 0.6 else "strong"
    return f"{s} {'positive' if r > 0 else 'negative'} association"


def aqi_status(v):
    return ("Good" if v <= 50 else "Satisfactory" if v <= 100 else "Moderate" if v <= 200 else
            "Poor" if v <= 300 else "Very poor" if v <= 400 else "Severe")


def category(s):
    if s is None:
        return None
    return "Achiever" if s >= 100 else "Front runner" if s >= 65 else "Performer" if s >= 50 else "Aspirant"


def gap_closed(v4, v5, s):
    if not finite(v4) or not finite(v5):
        return None
    gap = s["target"] - v4 if s["higher"] else v4 - s["target"]
    if gap <= 0.5:
        return None
    return ((v5 - v4) if s["higher"] else (v4 - v5)) / gap * 100


def sdg_score(x, target, worst, higher):
    if not finite(x):
        return None
    try:
        s = (x - worst) / (target - worst) if higher else (worst - x) / (worst - target)
    except ZeroDivisionError:
        s = 1.0
    return jround(max(0.0, min(1.0, s)) * 1000) / 10


def score_states(values: dict, cfg: dict) -> dict:
    """Port of scoreStates() in ogd-india/lib/sdg.mjs."""
    states = [s for s in values if s != "India"]
    inds = []
    for i in cfg["indicators"]:
        xs = [values[s].get(i["id"], [None])[0] for s in states]
        xs = [x for x in xs if finite(x)]
        inds.append({**i, "worst": min(xs) if i["higherIsBetter"] else max(xs)})
    result = {}
    for s in states + ["India"]:
        per = {}
        for i in inds:
            v = values.get(s, {}).get(i["id"]) or [None, None]
            per[i["id"]] = {"v5": v[0], "v4": v[1], "s5": sdg_score(v[0], i["target"], i["worst"], i["higherIsBetter"]),
                            "s4": sdg_score(v[1], i["target"], i["worst"], i["higherIsBetter"])}
        goals = {}
        for g in cfg["goals"]:
            xs = [i for i in inds if i["goal"] == g["n"]]
            if not xs:
                continue
            s5 = [per[i["id"]]["s5"] for i in xs if per[i["id"]]["s5"] is not None]
            s4 = [per[i["id"]]["s4"] for i in xs if per[i["id"]]["s4"] is not None]
            goals[g["n"]] = {"s5": jround(jsum(s5) / len(s5) * 10) / 10 if s5 else None,
                             "s4": jround(jsum(s4) / len(s4) * 10) / 10 if len(s4) == len(xs) else None}
        gs = [g["s5"] for g in goals.values() if g["s5"] is not None]
        result[s] = {"per": per, "goals": goals, "composite": jround(jsum(gs) / len(gs) * 10) / 10}
    return {"indicators": inds, "states": result}
