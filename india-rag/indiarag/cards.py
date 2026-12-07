"""Generate the knowledge documents ("cards") that are embedded for retrieval.

Cards carry context: definitions, methods, caveats and short factual summaries for every
state, district, city, indicator, scheme and SDG goal. Numbers in cards are produced by the
same Analytics code the tools use, so retrieval and tools never disagree.
"""
from __future__ import annotations

from .analytics import Analytics, aqi_status, category, finite
from .data import SOURCES, Data, Entity

KEY_STATE_INDICATORS = [
    "children_under_5_years_who_are_stunted", "children_age_6_59_months_who_are_anaemic",
    "all_women_age_15_49_years_who_are_anaemic", "infant_mortality_rate", "institutional_births",
    "children_age_12_23_months_fully_vaccinated_based_on_information_from_either_vaccination_card",
    "women_who_are_literate", "women_age_20_24_years_married_before_age_18_years",
    "sex_ratio_at_birth_for_children_born_in_the_last_five_years",
    "population_living_in_households_that_use_an_improved_sanitation_facility",
    "households_using_clean_fuel_for_cooking", "population_living_in_households_with_electricity",
    "households_with_any_usual_member_covered_under_a_health_insurance_financing_scheme",
    "women_having_a_bank_or_savings_account_that_they_themselves_use", "total_fertility_rate",
]
KEY_DISTRICT_INDICATORS = [
    "children_under_5_years_who_are_stunted", "all_women_age_15_49_years_who_are_anaemic",
    "institutional_births", "women_who_are_literate", "women_age_20_24_years_married_before_age_18_years",
    "sex_ratio_at_birth_for_children_born_in_the_last_five_years",
    "population_living_in_households_that_use_an_improved_sanitation_facility",
    "households_using_clean_fuel_for_cooking",
    "children_age_12_23_months_fully_vaccinated_based_on_information_from_either_vaccination_card",
]

METHODS = [
    ("method:nfhs", "About NFHS-5 and NFHS-4 data",
     "The National Family Health Survey (NFHS) is India's large household survey on health, nutrition and family welfare, run by "
     "the Ministry of Health and Family Welfare with IIPS Mumbai. NFHS-5 fieldwork ran 2019-21 (phase 1 in 2019-20, phase 2 in "
     "2020-21, partly after COVID-19 began); NFHS-4 ran 2015-16. Factsheets report indicators for India, 36 states/UTs and districts, "
     "with urban and rural splits for states. District data here covers the 341 districts of the 21 phase-1 states/UTs "
     "(Andhra Pradesh, Assam, Bihar, Gujarat, Karnataka, Kerala, Maharashtra, Telangana, West Bengal and smaller states/UTs); "
     "phase-2 states such as Uttar Pradesh, Madhya Pradesh, Rajasthan and Tamil Nadu have state-level data only. "
     "Survey estimates have sampling error; district values, especially sex ratio at birth, are noisy."),
    ("method:aqi", "About the air quality (AQI) data",
     "City AQI comes from the Central Pollution Control Board (CPCB) daily AQI bulletins from May 2015 to October 2026, compiled by "
     "UrbanEmissions.info: one average AQI per city per day across its monitoring stations, about 543,000 city-days for 331 cities. "
     "India's AQI categories are 0-50 Good, 51-100 Satisfactory, 101-200 Moderate, 201-300 Poor, 301-400 Very poor and above 400 Severe. "
     "Yearly statistics only count cities with at least 200 reported days in that year. The number of monitored cities grew sharply "
     "over time, so national averages across years mix different sets of cities. Monitors are urban; rural exposure is not measured."),
    ("method:sdg", "How the SDG scores are calculated",
     "The SDG tracker maps 22 state-level indicators (21 from NFHS-5 plus mean city AQI) to 9 of the 17 Sustainable Development Goals: "
     "SDG 1, 2, 3, 4, 5, 6, 7, 11 and 16. Following the NITI Aayog SDG India Index method, each indicator is normalised to 0-100: "
     "100 when the target is met and 0 for the worst-performing state, linear in between and capped. A goal score is the mean of its "
     "indicator scores; the composite is the mean of the goal scores. Categories: Achiever 100, Front runner 65-99, Performer 50-64, "
     "Aspirant below 50. Targets are this project's assumptions: SDG or national targets where they exist (stunting 6%, underweight 1.9%, "
     "under-5 mortality 25, neonatal mortality 12, child anaemia 14%, sex ratio at birth 954) and otherwise 100% coverage or 0% prevalence, "
     "and AQI 50. They are not official NITI Aayog scores. Progress compares NFHS-4 and NFHS-5 scores against the same NFHS-5 worst state, "
     "only for goals whose indicators were all measured in NFHS-4."),
    ("method:gap_closed", "Scheme effectiveness: gap closed and catch-up patterns",
     "Scheme effectiveness compares each scheme's headline NFHS indicator between NFHS-4 (2015-16) and NFHS-5 (2019-21). "
     "Gap closed = improvement divided by the distance to target at baseline, in percent, so places that started far behind are not "
     "penalised; it is undefined when the baseline was already within 0.5 points of target. Places are grouped by baseline (split at the "
     "median NFHS-4 value) and gain (split at the mean gain): Catching up = behind and improving fast; Lagging = behind and improving slowly; "
     "Pulling ahead = ahead and improving fast; Plateauing = ahead and improving slowly. A negative slope of gain on baseline means "
     "convergence (laggards catching up). This is a before/after comparison, not causal evidence."),
    ("method:diwali", "How the Diwali effect on air quality is measured",
     "For each city and year, mean AQI on Diwali day and the two following days is compared with mean AQI from 14 to 8 days before Diwali, "
     "in percent (at least 4 pre days and 2 post days needed; cities need 3 or more years). Diwali (Lakshmi Puja) dates used: "
     "2015-11-11, 2016-10-30, 2017-10-19, 2018-11-07, 2019-10-27, 2020-11-14, 2021-11-04, 2022-10-24, 2023-11-12, 2024-10-31, 2025-10-20. "
     "Air also worsens through October-November because of crop-residue burning, cooler temperatures and calmer winds, so part of the "
     "measured rise is seasonal and not caused by fireworks alone."),
    ("method:season", "Stubble-burning season and the post-monsoon spike",
     "Each city's monthly AQI profile is the 2019-2025 average for each month (a month needs 3 or more years). The November-to-September "
     "ratio measures the post-monsoon jump. It is largest in the Indo-Gangetic plain (Punjab, Haryana, Delhi, Chandigarh, Uttar Pradesh, "
     "Bihar), where paddy-stubble burning in Punjab and Haryana, winter temperature inversions and low wind trap pollution."),
    ("method:inequality", "Air pollution inequality: Gini and Lorenz curve",
     "Inequality of bad air is measured on Poor-or-worse days (city AQI above 200) per city in a year. The Gini coefficient is 0 when "
     "every city has the same number of such days and approaches 1 when they are concentrated in one city. The share of all Poor+ days "
     "falling in the 10% most affected cities is also reported, and mean AQI of Indo-Gangetic plain cities is compared with the rest of India."),
    ("method:aqi_health", "Air quality and health indicators",
     "For each state, the mean AQI of its monitored cities in 2019-2021 (cities with at least 150 reported days per year), matching the "
     "NFHS-5 fieldwork period, is correlated with NFHS-5 indicators such as children with acute respiratory infection (ARI) symptoms, "
     "child and women anaemia, stunting and clean cooking fuel. Correlation across states is not causation: poverty, solid-fuel cooking "
     "and climate move with air pollution, and city monitors do not represent rural areas."),
    ("method:similar", "Similar districts and the women and child development lens",
     "Districts are compared on z-scores of women and child indicators: sex ratio at birth, women's anaemia, institutional births, women's "
     "literacy, child marriage and child stunting by default. Similar districts are the nearest by Euclidean distance on these z-scores. "
     "A wellbeing z-score averages the direction-adjusted z-scores (positive = better than the average district). The dashboard also groups "
     "districts with k-means clustering."),
    ("method:live", "Live data from the data.gov.in API",
     "Two live feeds come from the Open Government Data Platform India API: current daily mandi (wholesale market) prices from Agmarknet, "
     "in rupees per quintal with minimum, maximum and modal prices, and CPCB real-time pollutant readings per monitoring station. They "
     "need a data.gov.in API key (DATA_GOV_IN_API_KEY) and internet access."),
    ("method:sources", "Data sources and licences",
     "Sources: NFHS-5 factsheets (MoHFW/IIPS; CSV conversion by pratapvardhan/NFHS-5, CC BY 4.0), CPCB daily AQI bulletins (compiled by "
     "UrbanEmissions.info, Government Open Data License - India), district boundaries from geohacker/india, and live data from data.gov.in. "
     "All analysis is exploratory; check the original sources before relying on it."),
]


def _fmt(v, nd=1):
    if not finite(v):
        return "n/a"
    return f"{v:,.{nd}f}".rstrip("0").rstrip(".") if nd else f"{v:,.0f}"


def _chg(v5, v4):
    if not (finite(v5) and finite(v4)):
        return ""
    d = v5 - v4
    return f" (NFHS-4: {_fmt(v4)}, change {'+' if d >= 0 else ''}{_fmt(d)})"


def build_cards(data: Data, an: Analytics) -> list[dict]:
    cards: list[dict] = []

    def add(cid, kind, title, text, **meta):
        cards.append({"id": cid, "kind": kind, "title": title, "text": f"{title}. {text}",
                      "meta": {"kind": kind, **{k: v for k, v in meta.items() if v is not None}}})

    for cid, title, text in METHODS:
        add(cid, "method", title, text)

    sdg = an.sdg_all()
    ranking = sorted(((s, v["composite"]) for s, v in sdg["states"].items() if s != "India"), key=lambda x: -x[1])
    rank_of = {s: i + 1 for i, (s, _) in enumerate(ranking)}
    goal_names = {g["n"]: g["name"] for g in data.config["sdg"]["goals"]}

    # ---------------------------------------------------------------- indicators
    for iid, ind in data.indicators.items():
        india = data.states["India"].get(iid)
        dirn = data.direction(iid)
        parts = [f"Survey indicator from NFHS-5 (2019-21), id {iid}."]
        if india:
            parts.append(f"India: {_fmt(india[0])}{_chg(india[0], india[1])}; urban {_fmt(india[2])}, rural {_fmt(india[3])}.")
        if ind["state"]:
            r = an.rank(iid, "state", "best" if dirn else "highest", 3)
            w = an.rank(iid, "state", "worst" if dirn else "lowest", 3)
            lab = ("best" if dirn else "highest", "worst" if dirn else "lowest")
            parts.append(f"{lab[0].capitalize()} states: " + ", ".join(f"{x['name']} {_fmt(x['value'])}" for x in r["results"]) + ". "
                         f"{lab[1].capitalize()} states: " + ", ".join(f"{x['name']} {_fmt(x['value'])}" for x in w["results"]) + ".")
        parts.append({1: "Higher values are better.", -1: "Lower values are better.", 0: ""}[dirn])
        parts.append("Available for " + ("states and districts." if ind["state"] and ind["district"] else "states only." if ind["state"] else "districts only."))
        add(f"indicator:{iid}", "indicator", ind["label"], " ".join(p for p in parts if p), indicator=iid)

    # ---------------------------------------------------------------- SDG goals
    for g in data.config["sdg"]["goals"]:
        n = g["n"]
        inds = [i for i in data.config["sdg"]["indicators"] if i["goal"] == n]
        if not inds:
            add(f"sdg:{n}", "sdg_goal", f"SDG {n} {g['name']}",
                f"No indicator is tracked yet for SDG {n} ({g['name']}). A candidate open dataset: {data.config['sdg']['gaps'].get(str(n), 'n/a')}.", goal=n)
            continue
        rows = sorted(((s, v["goals"][n]["s5"]) for s, v in sdg["states"].items() if s != "India" and v["goals"].get(n, {}).get("s5") is not None), key=lambda x: -x[1])
        add(f"sdg:{n}", "sdg_goal", f"SDG {n} {g['name']}",
            f"Indicators: " + "; ".join(f"{i['short']} (target {i['target']})" for i in inds) + ". "
            f"India score {_fmt(sdg['states']['India']['goals'][n]['s5'])} ({category(sdg['states']['India']['goals'][n]['s5'])}). "
            f"Top states: " + ", ".join(f"{s} {_fmt(v)}" for s, v in rows[:3]) + ". Bottom states: " + ", ".join(f"{s} {_fmt(v)}" for s, v in rows[-3:]) + ".",
            goal=n)

    # ---------------------------------------------------------------- schemes
    for s in data.config["schemes"]:
        e = an.scheme_effect(s["id"], "state", 3)
        add(f"scheme:{s['id']}", "scheme", s["scheme"],
            f"Launched {s['launched']}. Headline outcome tracked: {s['label']} (target {s['target']}). "
            f"India moved from {_fmt(e['india']['nfhs4'])} in NFHS-4 to {_fmt(e['india']['nfhs5'])} in NFHS-5, closing "
            f"{_fmt(e['india']['gap_closed_pct'], 0)}% of the gap to target. {e['improved']} of {e['n']} states improved; median gap closed "
            f"{_fmt(e['median_gap_closed_pct'], 0)}%. Largest gap closed: " + ", ".join(f"{r['name']} {_fmt(r['gap_closed_pct'], 0)}%" for r in e["top"]) +
            ". Smallest: " + ", ".join(f"{r['name']} {_fmt(r['gap_closed_pct'], 0)}%" for r in e["bottom"]) + ". "
            + ("States are converging (laggards gaining faster). " if e["convergence"] and e["convergence"]["converging"] else "States are not converging. ")
            + (s.get("note") or ""), scheme=s["id"])

    # ---------------------------------------------------------------- states (+ India)
    ly = an.last_full_year()
    city_rows = an._city_year(ly)
    schemes_by_state = {s["id"]: an.scheme_effect(s["id"], "state", 50) for s in data.config["schemes"]}
    for st, vals in data.states.items():
        ent = Entity("india" if st == "India" else "state", st)
        lines = []
        for iid in KEY_STATE_INDICATORS:
            v = vals.get(iid)
            if v and finite(v[0]):
                lines.append(f"{data.label(iid)}: {_fmt(v[0])}{_chg(v[0], v[1])}")
        sv = sdg["states"][st]
        gs = sorted(((n, g["s5"]) for n, g in sv["goals"].items() if g["s5"] is not None), key=lambda x: x[1])
        sdg_txt = (f"SDG composite score {_fmt(sv['composite'])} ({category(sv['composite'])})"
                   + (f", rank {rank_of[st]} of {len(ranking)} states/UTs" if st in rank_of else "")
                   + f"; strongest goal SDG {gs[-1][0]} {goal_names[gs[-1][0]]} ({_fmt(gs[-1][1])}), weakest SDG {gs[0][0]} {goal_names[gs[0][0]]} ({_fmt(gs[0][1])}).")
        cities = [r for r in city_rows if r["state"] == st] if st != "India" else city_rows
        aqi_txt = ""
        if cities:
            worst = max(cities, key=lambda r: r["mean"])
            aqi_txt = (f" Air quality {ly}: {len(cities)} monitored cities, average of city means {_fmt(sum(r['mean'] for r in cities) / len(cities), 0)}; "
                       f"most polluted {worst['city']} (mean AQI {_fmt(worst['mean'], 0)}, {aqi_status(worst['mean'])}).")
        sch = []
        if st != "India":
            for sid, e in schemes_by_state.items():
                row = next((r for r in e["top"] + e["bottom"] if r["name"] == st), None)
                if row and row["gap_closed_pct"] is not None:
                    sch.append((row["gap_closed_pct"], an.scheme(sid)["scheme"].split(" (")[0]))
        sch_txt = ""
        if sch:
            sch.sort()
            sch_txt = f" Schemes: largest gap closed for {sch[-1][1]} ({_fmt(sch[-1][0], 0)}%), smallest for {sch[0][1]} ({_fmt(sch[0][0], 0)}%)."
        add(f"state:{st}", "state", f"{st}: development profile",
            ("National averages. " if st == "India" else "") + "NFHS-5 (2019-21): " + "; ".join(lines) + ". " + sdg_txt + aqi_txt + sch_txt,
            state=st)

    # ---------------------------------------------------------------- districts
    wcd_on = [w["id"] for w in data.config["wcd"] if w["on"]]
    for d in data.districts:
        lines = []
        for iid in KEY_DISTRICT_INDICATORS:
            v = d["v"].get(iid)
            if v and finite(v[0]):
                lines.append(f"{data.label(iid)}: {_fmt(v[0])}{_chg(v[0], v[1])}")
        ent = Entity("district", d["district"], d["state"])
        sim = an.similar_districts(ent, 3, wcd_on) if all(finite((d["v"].get(i) or [None])[0]) for i in wcd_on) else None
        sim_txt = ""
        if sim and "similar" in sim:
            sim_txt = (f" Women and child wellbeing z-score {_fmt(sim['district']['wellbeing_z'], 2)} (positive = better than average district). "
                       "Most similar districts: " + ", ".join(f"{x['district']} ({x['state']})" for x in sim["similar"]) + ".")
        add(f"district:{d['state']}:{d['district']}", "district", f"{d['district']} district, {d['state']}",
            "NFHS-5 (2019-21) district factsheet: " + "; ".join(lines) + "." + sim_txt, state=d["state"], district=d["district"])

    # ---------------------------------------------------------------- cities
    for c, v in data.aqi["cities"].items():
        info = an.aqi_city(c)
        ys = info["years"]
        if not ys:
            continue
        recent = [y for y in ys if y["days"] >= 200][-3:] or ys[-1:]
        txt = ("Annual mean AQI: " + "; ".join(f"{y['year']}{' (to ' + y['partial_year_to'] + ')' if y.get('partial_year_to') else ''} {_fmt(y['mean_aqi'], 0)} ({y['status']}, {_fmt(y['poor_or_worse_pct'], 0)}% of days Poor or worse)" for y in recent) + ".")
        if info["rank_most_polluted"]:
            r = info["rank_most_polluted"]
            txt += f" Ranked {r['rank']} most polluted of {r['of']} cities in {r['year']}."
        if info["diwali"]:
            txt += f" Around Diwali, AQI changes by {_fmt(info['diwali']['avg_change_pct'], 0)}% on average ({info['diwali']['years']} years)."
        if info["season"]:
            m = info["season"]["monthly_mean_2019_2025"]
            worst_m = max(m, key=m.get)
            txt += f" Seasonal pattern 2019-2025: worst month {worst_m} (AQI {m[worst_m]}), November is {_fmt(info['season']['nov_over_sep'], 2)} times September."
        txt += f" Data from {ys[0]['year']} to {ys[-1]['year']}."
        add(f"city:{c}", "city", f"{c} air quality ({v.get('state') or 'state unknown'})", txt, state=v.get("state"), city=c)
    return cards
