"""Build the static JSON files served by the web app (public/data/).

Inputs (downloaded by scripts/fetch_sources.sh into data-raw/):
  - NFHS-5 state & district factsheets (CSV conversion by pratapvardhan/NFHS-5, CC BY 4.0;
    original: MoHFW / IIPS, also published on data.gov.in)
  - CPCB daily AQI bulletins 2015-2026 (compiled by urbanemissions-info/AQI_bulletins, GODL)
  - District boundaries (geohacker/india) -> district centroids for mandi distances

Run:  python scripts/build_data.py
"""
from __future__ import annotations

import json
import re
import sys
from collections import Counter, defaultdict
from pathlib import Path

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
RAW = ROOT / "data-raw"
OUT = ROOT / "public" / "data"
sys.path.insert(0, str(HERE))
from city_states import city_state_map  # noqa: E402

# ---------------------------------------------------------------- state names
STATE_ALIASES = {
    "nct delhi": "Delhi", "nct of delhi": "Delhi", "delhi": "Delhi",
    "orissa": "Odisha", "uttaranchal": "Uttarakhand",
    "jammu & kashmir": "Jammu and Kashmir", "jammu and kashmir": "Jammu and Kashmir",
    "andaman & nicobar islands": "Andaman and Nicobar Islands",
    "andaman and nicobar island": "Andaman and Nicobar Islands",
    "andaman and nicobar": "Andaman and Nicobar Islands",
    "andaman and nicobar islands": "Andaman and Nicobar Islands",
    "dadra & nagar haveli and daman & diu": "Dadra and Nagar Haveli and Daman and Diu",
    "dadra and nagar haveli": "Dadra and Nagar Haveli and Daman and Diu",
    "daman and diu": "Dadra and Nagar Haveli and Daman and Diu",
}


def canon_state(s: str) -> str:
    k = re.sub(r"\s+", " ", str(s).strip().lower())
    return STATE_ALIASES.get(k, str(s).strip())


def key(s: str) -> str:
    return re.sub(r"[^a-z]", "", str(s).lower())


# ---------------------------------------------------------------- NFHS labels
def clean_label(raw: str) -> str:
    s = re.sub(r"^\d+\.\s*", "", raw.strip())
    s = re.sub(r"(?<=[A-Za-z\)])\d+(,\s?\d+)*(?=\s|$)", "", s)
    return re.sub(r"\s+", " ", s).strip()


def slug(s: str) -> str:
    s = re.sub(r"\(.*?\)", "", s.lower())
    words = re.findall(r"[a-z0-9]+", s)
    return "_".join(words[:14])


def label_ids(labels: list[str]) -> dict[str, str]:
    """raw label -> stable id (dedupe repeats like the women/men blood-sugar rows)."""
    seen: Counter = Counter()
    out = {}
    for raw in labels:
        lab = clean_label(raw)
        seen[lab] += 1
        out[raw] = slug(lab) + ("_men" if seen[lab] == 2 else "")
    dupes = [k for k, v in Counter(out.values()).items() if v > 1]
    assert not dupes, f"indicator id collision: {dupes}"
    return out


def num(x):
    try:
        v = float(x)
        return None if np.isnan(v) else round(v, 2)
    except (TypeError, ValueError):
        return None


def build_nfhs():
    st = pd.read_csv(RAW / "NFHS-5-States.csv")
    dt = pd.read_csv(RAW / "NFHS-5-Districts.csv")

    indicators: dict[str, dict] = {}

    def register(raw_labels):
        ids = label_ids(raw_labels)
        for raw, i in ids.items():
            lab = clean_label(raw)
            if i.endswith("_men") and "men" not in lab.lower().split():
                lab += " — men"
            indicators.setdefault(i, {"id": i, "label": lab})
        return ids

    s_ids = register(list(dict.fromkeys(st.indicator)))
    d_ids = register(list(dict.fromkeys(dt.Indicator)))

    states = {}
    for name, g in st.groupby("state", sort=False):
        c = "India" if name == "India" else canon_state(name)
        vals = {}
        for _, r in g.iterrows():
            vals[s_ids[r.indicator]] = [num(r.nfhs5_total), num(r.nfhs4_total),
                                        num(r.nfhs5_urban), num(r.nfhs5_rural)]
        states[c] = vals

    districts = []
    for (s, d), g in dt.groupby(["State", "District"], sort=False):
        vals = {d_ids[r.Indicator]: [num(r["NFHS-5"]), num(r["NFHS-4"])] for _, r in g.iterrows()}
        districts.append({"state": canon_state(s), "district": d, "v": vals})

    s_set = {i for i in s_ids.values()}
    d_set = {i for i in d_ids.values()}
    inds = [{**v, "state": v["id"] in s_set, "district": v["id"] in d_set} for v in indicators.values()]
    write("nfhs_indicators.json", inds)
    write("nfhs_states.json", {"columns": ["nfhs5", "nfhs4", "urban5", "rural5"], "states": states})
    write("nfhs_districts.json", {"columns": ["nfhs5", "nfhs4"], "districts": districts})
    return indicators


# ---------------------------------------------------------------- geography
def polygon_centroid(geom):
    rings = []
    if geom["type"] == "Polygon":
        rings = [geom["coordinates"][0]]
    elif geom["type"] == "MultiPolygon":
        rings = [p[0] for p in geom["coordinates"]]
    best, tot = None, 0.0
    cx = cy = 0.0
    for ring in rings:
        a = np.array(ring)
        x, y = a[:, 0], a[:, 1]
        cross = x[:-1] * y[1:] - x[1:] * y[:-1]
        area = cross.sum() / 2
        if abs(area) < 1e-12:
            continue
        cx += ((x[:-1] + x[1:]) * cross).sum() / 6
        cy += ((y[:-1] + y[1:]) * cross).sum() / 6
        tot += area
    if tot == 0:
        return None
    return round(cy / tot, 4), round(cx / tot, 4)


def build_geo():
    g = json.load(open(RAW / "india_district.geojson"))
    rows = []
    for f in g["features"]:
        p = f["properties"]
        c = polygon_centroid(f["geometry"])
        if not c:
            continue
        aliases = [a for a in (p.get("VARNAME_2") or "").split("|") if a]
        rows.append({"state": canon_state(p["NAME_1"]), "district": p["NAME_2"],
                     "aliases": aliases, "lat": c[0], "lon": c[1]})
    write("district_centroids.json", rows)
    return rows


# ---------------------------------------------------------------- AQI
DIWALI = {  # Lakshmi Puja dates
    2015: "2015-11-11", 2016: "2016-10-30", 2017: "2017-10-19", 2018: "2018-11-07",
    2019: "2019-10-27", 2020: "2020-11-14", 2021: "2021-11-04", 2022: "2022-10-24",
    2023: "2023-11-12", 2024: "2024-10-31", 2025: "2025-10-20",
}


def build_aqi(geo):
    base = Path("/home/user/urbanemissions-info/aqi_bulletins/data/Processed")
    src = RAW if (RAW / "aqi_2015_2025.csv").exists() else base
    a = pd.read_csv(src / ("aqi_2015_2025.csv" if src == RAW else "AllIndiaBulletinsMaster2025_openrefined.csv"))
    b = pd.read_csv(src / ("aqi_2026.csv" if src == RAW else "AllIndiaBulletins_2026.csv"))
    b = b.rename(columns={"City": "city", "No. Stations": "no_stations", "Air Quality": "aqi_category",
                          "Index Value": "aqi", "Prominent Pollutant": "prominent_pollutant"})
    df = pd.concat([a, b], ignore_index=True)
    df["date"] = pd.to_datetime(df["date"], errors="coerce")
    df["aqi"] = pd.to_numeric(df["aqi"], errors="coerce")
    df = df.dropna(subset=["date", "aqi", "city"])
    df = df[(df.aqi > 0) & (df.aqi <= 500)]
    df["city"] = df["city"].str.strip().str.replace(r"\s+", " ", regex=True).str.replace(r"(\S)\(", r"\1 (", regex=True)
    # unify case variants ("ambernath" / "Ambernath"): keep the most common spelling
    forms = df.groupby(df.city.str.lower()).city.agg(lambda s: s.value_counts().index[0])
    df["city"] = df.city.str.lower().map(forms)
    df = df.drop_duplicates(["city", "date"])

    # city -> state
    manual = city_state_map()
    by_key = {}
    for r in geo:
        for n in [r["district"], *r["aliases"]]:
            by_key.setdefault(key(n), r["state"])
    manual_k = {key(k): v for k, v in manual.items()}
    city_state = {}
    for c in df.city.unique():
        st = manual.get(c) or manual_k.get(key(c)) or by_key.get(key(c))
        if key(c) == "delhi":
            st = "Delhi"
        city_state[c] = st

    df["year"] = df.date.dt.year
    df["month"] = df.date.dt.month
    last_date = df.date.max().strftime("%Y-%m-%d")

    # per city-year summary
    cy = df.groupby(["city", "year"]).agg(mean=("aqi", "mean"), days=("aqi", "size"),
                                           poor=("aqi", lambda s: (s > 200).mean()),
                                           severe=("aqi", lambda s: (s > 400).mean()),
                                           good=("aqi", lambda s: (s <= 50).mean())).reset_index()
    cities = {}
    for c, g in cy.groupby("city"):
        cities[c] = {
            "state": city_state.get(c),
            "years": {int(r.year): [round(r["mean"], 1), int(r.days), round(r.poor, 3),
                                    round(r.severe, 3), round(r.good, 3)] for _, r in g.iterrows()},
        }
    # monthly mean per city-year
    cm = df.groupby(["city", "year", "month"]).aqi.mean().round(1)
    for (c, y, m), v in cm.items():
        cities[c].setdefault("months", {}).setdefault(int(y), [None] * 12)[m - 1] = float(v)

    # Diwali event windows: day offsets -14..+14
    diwali = defaultdict(dict)
    idx = df.set_index(["city", "date"]).aqi
    for y, d in DIWALI.items():
        d0 = pd.Timestamp(d)
        win = df[(df.date >= d0 - pd.Timedelta(days=14)) & (df.date <= d0 + pd.Timedelta(days=14))]
        for c, g in win.groupby("city"):
            arr = [None] * 29
            for _, r in g.iterrows():
                arr[(r.date - d0).days + 14] = int(r.aqi)
            if sum(v is not None for v in arr) >= 20:
                diwali[c][y] = arr

    write("aqi_cities.json", {"lastDate": last_date, "diwali": DIWALI, "cities": cities})
    write("aqi_diwali.json", diwali)

    # per-city daily series (loaded on demand)
    ddir = OUT / "aqi_daily"
    ddir.mkdir(parents=True, exist_ok=True)
    for c, g in df.sort_values("date").groupby("city"):
        write(f"aqi_daily/{city_slug(c)}.json",
              {"city": c, "d": g.date.dt.strftime("%Y-%m-%d").tolist(), "aqi": g.aqi.astype(int).tolist()},
              quiet=True)
    unmatched = sorted(c for c, s in city_state.items() if not s)
    print(f"AQI: {len(cities)} cities, {len(df)} rows, last {last_date}, unmatched states: {unmatched}")


def city_slug(c: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", c.lower()).strip("-")


def write(name, obj, quiet=False):
    p = OUT / name
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(json.dumps(obj, separators=(",", ":"), ensure_ascii=False))
    if not quiet:
        print(f"wrote {p.relative_to(ROOT)} ({p.stat().st_size/1024:.0f} KB)")


if __name__ == "__main__":
    build_nfhs()
    geo = build_geo()
    build_aqi(geo)
