"""Optional live tools: data.gov.in mandi prices and CPCB real-time AQI.

Off unless DATA_GOV_IN_API_KEY is set. Mirrors ogd-india/lib/ogd.ts (same resource IDs and the
same field handling, including the avg_value / pollutant_avg naming difference)."""
from __future__ import annotations

import json
import os
import re
import urllib.parse
import urllib.request

BASE = "https://api.data.gov.in/resource/"
MANDI = os.environ.get("MANDI_RESOURCE_ID", "9ef84268-d588-465a-a308-a864a43d0070")
MANDI_HISTORY = os.environ.get("MANDI_HISTORY_RESOURCE_ID", "35985678-0d79-46b4-9ed6-6f13308a1d24")
AQI = os.environ.get("AQI_RESOURCE_ID", "3b01bcb8-0b14-4abf-b6f2-c1bfd384ba69")
SOURCE = "data.gov.in (Open Government Data Platform India), live"


def _key():
    k = os.environ.get("DATA_GOV_IN_API_KEY")
    if not k:
        raise RuntimeError("Live tools need DATA_GOV_IN_API_KEY in the environment (free key from data.gov.in -> My Account).")
    return k


def norm(r: dict) -> dict:
    return {re.sub(r"[^a-z0-9]", "", k.lower()): v for k, v in r.items()}


def num(v):
    try:
        return float(str(v).replace(",", ""))
    except (TypeError, ValueError):
        return None


def fetch(resource: str, filters: dict, limit: int = 1000, offset: int = 0) -> dict:
    def go(suffix):
        q = {"api-key": _key(), "format": "json", "limit": limit, "offset": offset}
        q.update({f"filters[{k}{suffix}]": v for k, v in filters.items() if v})
        with urllib.request.urlopen(BASE + resource + "?" + urllib.parse.urlencode(q), timeout=25) as r:
            j = json.loads(r.read())
        return {"records": [norm(x) for x in j.get("records", [])], "total": int(j.get("total") or 0)}
    first = go(".keyword")
    return first if first["records"] or not filters else go("")


def mandi(state: str, commodity: str | None = None) -> dict:
    try:
        res = fetch(MANDI, {"state": state, "commodity": commodity or ""})
        source = "today"
        recs = res["records"]
        if not recs:
            h = fetch(MANDI_HISTORY, {"State": state, "Commodity": commodity or ""}, limit=1)
            recs = fetch(MANDI_HISTORY, {"State": state, "Commodity": commodity or ""}, offset=max(0, h["total"] - 1000))["records"]
            source = "latest history"
        rows = [{"market": r.get("market"), "district": r.get("district"), "commodity": r.get("commodity"), "variety": r.get("variety"),
                 "date": r.get("arrivaldate"), "min": num(r.get("minprice")), "max": num(r.get("maxprice")), "modal": num(r.get("modalprice"))}
                for r in recs]
        rows = [r for r in rows if r["modal"] is not None]
        rows.sort(key=lambda r: (r["date"] or "", r["modal"]), reverse=True)
        return {"state": state, "commodity": commodity, "data": source, "unit": "Rs per quintal", "count": len(rows),
                "rows": rows[:40], "source": SOURCE}
    except Exception as e:  # network, key, or API errors are reported to the agent, not raised
        return {"error": f"live mandi prices unavailable: {e}"}


def air(state: str | None = None, n: int = 10) -> dict:
    try:
        recs = fetch(AQI, {"state": state or ""}, limit=4000)["records"]
        st: dict = {}
        for r in recs:
            k = (r.get("city"), r.get("station"))
            s = st.setdefault(k, {"state": r.get("state"), "city": r.get("city"), "station": r.get("station"),
                                  "updated": r.get("lastupdate"), "pollutants": {}})
            avg_key = next((f for f in ("pollutantavg", "avgvalue") if f in r), None) or next((f for f in r if "avg" in f), None)
            s["pollutants"][str(r.get("pollutantid", "")).upper()] = num(r.get(avg_key)) if avg_key else None
        rows = sorted((s for s in st.values() if s["pollutants"].get("PM2.5") is not None), key=lambda s: -s["pollutants"]["PM2.5"])
        return {"state": state, "stations": len(st), "highest_pm25": rows[:n], "source": SOURCE}
    except Exception as e:
        return {"error": f"live air quality unavailable: {e}"}
