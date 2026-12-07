"""Load the dashboard JSON and resolve free-text names (states, districts, cities, indicators)."""
from __future__ import annotations

import difflib
import json
import re
from dataclasses import dataclass
from functools import cached_property
from pathlib import Path

SOURCES = {
    "nfhs5_state": "NFHS-5 (2019-21) state factsheet, MoHFW/IIPS",
    "nfhs5_district": "NFHS-5 (2019-21) district factsheet, MoHFW/IIPS",
    "nfhs4": "NFHS-4 (2015-16), as printed in the NFHS-5 factsheets",
    "aqi": "CPCB daily AQI bulletins (compiled by UrbanEmissions.info)",
    "sdg": "India Development Pulse SDG scoring (NITI Aayog method, project targets)",
}

STATE_ALIASES = {
    "up": "Uttar Pradesh", "mp": "Madhya Pradesh", "tn": "Tamil Nadu", "wb": "West Bengal", "hp": "Himachal Pradesh",
    "ap": "Andhra Pradesh", "jk": "Jammu and Kashmir", "j&k": "Jammu and Kashmir", "jammu kashmir": "Jammu and Kashmir",
    "orissa": "Odisha", "uttaranchal": "Uttarakhand", "nct delhi": "Delhi", "new delhi": "Delhi", "ncr": "Delhi",
    "pondicherry": "Puducherry", "andaman": "Andaman and Nicobar Islands", "a&n islands": "Andaman and Nicobar Islands",
    "dnh": "Dadra and Nagar Haveli and Daman and Diu", "daman": "Dadra and Nagar Haveli and Daman and Diu",
    "all india": "India", "national": "India", "country": "India", "bharat": "India",
}
CITY_ALIASES = {"bangalore": "Bengaluru", "bombay": "Mumbai", "madras": "Chennai", "calcutta": "Kolkata",
                "gurgaon": "Gurugram", "allahabad": "Prayagraj", "mysore": "Mysuru", "poona": "Pune",
                "trivandrum": "Thiruvananthapuram", "cochin": "Kochi", "baroda": "Vadodara", "new delhi": "Delhi"}

# Short names people actually type -> NFHS indicator id
INDICATOR_ALIASES = {
    "stunting": "children_under_5_years_who_are_stunted", "stunted": "children_under_5_years_who_are_stunted",
    "wasting": "children_under_5_years_who_are_wasted", "wasted": "children_under_5_years_who_are_wasted",
    "underweight": "children_under_5_years_who_are_underweight",
    "child anaemia": "children_age_6_59_months_who_are_anaemic", "children anaemic": "children_age_6_59_months_who_are_anaemic",
    "anaemia in children": "children_age_6_59_months_who_are_anaemic", "child anemia": "children_age_6_59_months_who_are_anaemic",
    "women anaemia": "all_women_age_15_49_years_who_are_anaemic", "anaemia in women": "all_women_age_15_49_years_who_are_anaemic",
    "women anemia": "all_women_age_15_49_years_who_are_anaemic", "anaemia": "all_women_age_15_49_years_who_are_anaemic",
    "anemia": "all_women_age_15_49_years_who_are_anaemic",
    "sanitation": "population_living_in_households_that_use_an_improved_sanitation_facility",
    "toilets": "population_living_in_households_that_use_an_improved_sanitation_facility",
    "drinking water": "population_living_in_households_with_an_improved_drinking_water_source",
    "water": "population_living_in_households_with_an_improved_drinking_water_source",
    "electricity": "population_living_in_households_with_electricity", "electrification": "population_living_in_households_with_electricity",
    "clean fuel": "households_using_clean_fuel_for_cooking", "clean cooking fuel": "households_using_clean_fuel_for_cooking",
    "lpg": "households_using_clean_fuel_for_cooking", "cooking fuel": "households_using_clean_fuel_for_cooking",
    "health insurance": "households_with_any_usual_member_covered_under_a_health_insurance_financing_scheme",
    "insurance": "households_with_any_usual_member_covered_under_a_health_insurance_financing_scheme",
    "female literacy": "women_who_are_literate", "women literacy": "women_who_are_literate", "literacy": "women_who_are_literate",
    "male literacy": "men_who_are_literate", "men literacy": "men_who_are_literate",
    "schooling": "women_with_10_or_more_years_of_schooling", "women schooling": "women_with_10_or_more_years_of_schooling",
    "child marriage": "women_age_20_24_years_married_before_age_18_years",
    "sex ratio at birth": "sex_ratio_at_birth_for_children_born_in_the_last_five_years", "srb": "sex_ratio_at_birth_for_children_born_in_the_last_five_years",
    "sex ratio": "sex_ratio_of_the_total_population",
    "institutional births": "institutional_births", "institutional delivery": "institutional_births", "hospital births": "institutional_births",
    "vaccination": "children_age_12_23_months_fully_vaccinated_based_on_information_from_either_vaccination_card",
    "immunisation": "children_age_12_23_months_fully_vaccinated_based_on_information_from_either_vaccination_card",
    "immunization": "children_age_12_23_months_fully_vaccinated_based_on_information_from_either_vaccination_card",
    "infant mortality": "infant_mortality_rate", "imr": "infant_mortality_rate",
    "under five mortality": "under_five_mortality_rate", "under-5 mortality": "under_five_mortality_rate", "u5mr": "under_five_mortality_rate",
    "child mortality": "under_five_mortality_rate", "neonatal mortality": "neonatal_mortality_rate", "nmr": "neonatal_mortality_rate",
    "fertility": "total_fertility_rate", "tfr": "total_fertility_rate",
    "bank account": "women_having_a_bank_or_savings_account_that_they_themselves_use",
    "mobile phone": "women_having_a_mobile_phone_that_they_themselves_use",
    "internet": "women_who_have_ever_used_the_internet", "women internet": "women_who_have_ever_used_the_internet",
    "spousal violence": "ever_married_women_age_18_49_years_who_have_ever_experienced_spousal_violence",
    "domestic violence": "ever_married_women_age_18_49_years_who_have_ever_experienced_spousal_violence",
    "teen pregnancy": "women_age_15_19_years_who_were_already_mothers_or_pregnant_at_the_time",
    "antenatal care": "mothers_who_had_at_least_4_antenatal_care_visits", "anc": "mothers_who_had_at_least_4_antenatal_care_visits",
    "obesity": "women_who_are_overweight_or_obese", "overweight": "women_who_are_overweight_or_obese",
    "hypertension": "elevated_blood_pressure_or_taking_medicine_to_control_blood_pressure",
    "blood pressure": "elevated_blood_pressure_or_taking_medicine_to_control_blood_pressure",
    "diabetes": "blood_sugar_level_high_or_very_high_or_taking_medicine_to_control_blood_sugar",
    "blood sugar": "blood_sugar_level_high_or_very_high_or_taking_medicine_to_control_blood_sugar",
    "tobacco": "men_age_15_years_and_above_who_use_any_kind_of_tobacco",
    "alcohol": "men_age_15_years_and_above_who_consume_alcohol",
    "ari": "prevalence_of_symptoms_of_acute_respiratory_infection_in_the_2_weeks_preceding_the_survey",
    "respiratory infection": "prevalence_of_symptoms_of_acute_respiratory_infection_in_the_2_weeks_preceding_the_survey",
    "diarrhoea": "prevalence_of_diarrhoea_in_the_2_weeks_preceding_the_survey", "diarrhea": "prevalence_of_diarrhoea_in_the_2_weeks_preceding_the_survey",
    "birth registration": "children_under_age_5_years_whose_birth_was_registered_with_the_civil_authority",
    "menstrual hygiene": "women_age_15_24_years_who_use_hygienic_methods_of_protection_during_their_menstrual",
    "caesarean": "births_delivered_by_caesarean_section", "c-section": "births_delivered_by_caesarean_section",
    "unmet need": "total_unmet_need", "family planning": "any_modern_method",
}

LOWER_BETTER = re.compile(r"anaemic|stunted|wasted|underweight|mortality|married before|violence|diarrhoea|"
                          r"acute respiratory|unmet need|tobacco|alcohol|overweight|obese|blood sugar|blood pressure|"
                          r"out-of-pocket|already mothers|adolescent fertility|below normal|high risk waist", re.I)
HIGHER_BETTER = re.compile(r"electricity|drinking-water|drinking water|sanitation|clean fuel|iodized|insurance|literate|"
                           r"schooling|internet|registered|institutional births|vaccinated|received|antenatal|bank|"
                           r"mobile phone|owning|hygienic|breastfed|adequate diet|participate|screening|examination|"
                           r"knowledge|attended|sex ratio at birth|births attended|protected against|postnatal|"
                           r"ever attended|modern method", re.I)


def norm(s: str) -> str:
    return re.sub(r"[^a-z0-9& ]+", " ", str(s).lower()).strip()


def key(s: str) -> str:
    return re.sub(r"[^a-z0-9]", "", str(s).lower())


@dataclass
class Entity:
    level: str          # "india" | "state" | "district" | "city"
    name: str
    state: str | None = None

    def label(self) -> str:
        return self.name if self.level in ("india", "state") else f"{self.name}, {self.state}"


class Data:
    def __init__(self, data_dir: str | Path):
        self.dir = Path(data_dir)

    def _load(self, name):
        return json.loads((self.dir / name).read_text())

    @cached_property
    def config(self) -> dict:
        return self._load("config.json")

    @cached_property
    def indicators(self) -> dict[str, dict]:
        return {i["id"]: i for i in self._load("nfhs_indicators.json")}

    @cached_property
    def states(self) -> dict[str, dict]:
        return self._load("nfhs_states.json")["states"]

    @cached_property
    def districts(self) -> list[dict]:
        return self._load("nfhs_districts.json")["districts"]

    @cached_property
    def aqi(self) -> dict:
        return self._load("aqi_cities.json")

    @cached_property
    def diwali(self) -> dict:
        return self._load("aqi_diwali.json")

    # ------------------------------------------------------------------ directions
    def direction(self, ind: str) -> int:
        """+1 higher is better, -1 lower is better, 0 unknown/neutral."""
        for s in self.config["sdg"]["indicators"]:
            if s["id"] == ind:
                return 1 if s["higherIsBetter"] else -1
        for w in self.config["wcd"]:
            if w["id"] == ind:
                return w["good"]
        label = self.indicators.get(ind, {}).get("label", "")
        if LOWER_BETTER.search(label):
            return -1
        if HIGHER_BETTER.search(label):
            return 1
        return 0

    # ------------------------------------------------------------------ resolution
    @cached_property
    def _state_keys(self):
        m = {key(s): s for s in self.states}
        for a, s in STATE_ALIASES.items():
            m[key(a)] = s
        return m

    @cached_property
    def _district_keys(self):
        m: dict[str, list[dict]] = {}
        for d in self.districts:
            m.setdefault(key(d["district"]), []).append(d)
        return m

    @cached_property
    def _city_keys(self):
        m = {key(c): c for c in self.aqi["cities"]}
        for a, c in CITY_ALIASES.items():
            if c in self.aqi["cities"]:
                m[key(a)] = c
        return m

    def resolve_state(self, text: str) -> str | None:
        k = key(text)
        if k in self._state_keys:
            return self._state_keys[k]
        close = difflib.get_close_matches(k, list(self._state_keys), n=1, cutoff=0.85)
        return self._state_keys[close[0]] if close else None

    def resolve_district(self, text: str, state: str | None = None) -> dict | None:
        t = text
        if "," in text and not state:
            t, st = [x.strip() for x in text.split(",", 1)]
            state = self.resolve_state(st)
        k = key(t)
        cands = self._district_keys.get(k)
        if not cands:
            close = difflib.get_close_matches(k, list(self._district_keys), n=1, cutoff=0.86)
            cands = self._district_keys.get(close[0]) if close else None
        if not cands:
            return None
        if state:
            for c in cands:
                if c["state"] == state:
                    return c
        return cands[0]

    def resolve_city(self, text: str) -> str | None:
        k = key(text)
        if k in self._city_keys:
            return self._city_keys[k]
        close = difflib.get_close_matches(k, list(self._city_keys), n=1, cutoff=0.86)
        return self._city_keys[close[0]] if close else None

    def resolve_entity(self, text: str, prefer: str | None = None) -> Entity | None:
        """prefer: 'state' | 'district' | 'city' when the name is ambiguous (e.g. Delhi)."""
        s = self.resolve_state(text)
        d = None if s and prefer != "district" else self.resolve_district(text)
        c = self.resolve_city(text) if prefer == "city" else None
        if c:
            return Entity("city", c, self.aqi["cities"][c].get("state"))
        if s and prefer != "district":
            return Entity("india" if s == "India" else "state", s)
        if d:
            return Entity("district", d["district"], d["state"])
        if s:
            return Entity("state", s)
        return None

    @cached_property
    def _indicator_tokens(self):
        return {i: set(re.findall(r"[a-z0-9]+", v["label"].lower())) for i, v in self.indicators.items()}

    def resolve_indicator(self, text: str) -> str | None:
        t = text.strip()
        if t in self.indicators:
            return t
        n = norm(t)
        if n in INDICATOR_ALIASES:
            return INDICATOR_ALIASES[n]
        for alias in sorted(INDICATOR_ALIASES, key=len, reverse=True):  # longest alias contained in text
            if re.search(rf"\b{re.escape(alias)}\b", n):
                return INDICATOR_ALIASES[alias]
        toks = set(re.findall(r"[a-z0-9]+", n)) - {"the", "of", "in", "who", "are", "with", "and", "a", "per", "rate"}
        if not toks:
            return None
        best = max(self._indicator_tokens.items(), key=lambda kv: (len(toks & kv[1]) / (len(toks) + 0.25 * len(kv[1]))))
        return best[0] if toks & best[1] else None

    # ------------------------------------------------------------------ mentions in free text
    SCHEME_WORDS = {
        "sbm": r"swachh|sbm|toilet|open defecation", "ujjwala": r"ujjwala|lpg connection", "saubhagya": r"saubhagya|ddugjy|electrif",
        "pmjay": r"pm-?jay|ayushman|health insurance scheme", "jandhan": r"jan ?dhan|pmjdy", "indradhanush": r"indradhanush|immunis|immuniz",
        "jsy": r"janani|jsy", "jjm": r"jal jeevan|jjm|har ghar jal", "poshan": r"poshan|nutrition mission", "bbbp": r"beti bachao|bbbp",
    }

    @cached_property
    def _mention_rx(self):
        def rx(names):
            names = sorted({n for n in names if len(n) >= 4}, key=len, reverse=True)
            return re.compile(r"\b(" + "|".join(re.escape(n) for n in names) + r")\b", re.I) if names else None
        return {
            "state": rx(list(self.states) + [a for a in STATE_ALIASES if len(a) >= 4]),
            "city": rx(list(self.aqi["cities"]) + list(CITY_ALIASES)),
            "district": rx({d["district"] for d in self.districts}),
        }

    def mentions(self, text: str) -> dict:
        """Names found in free text: {'state': [...], 'city': [...], 'district': [(district, state)], 'scheme': [...]}"""
        out = {"state": [], "city": [], "district": [], "scheme": []}
        for m in self._mention_rx["state"].finditer(text):
            st = self.resolve_state(m.group(1))
            if st and st not in out["state"]:
                out["state"].append(st)
        for m in self._mention_rx["city"].finditer(text):
            c = self.resolve_city(m.group(1))
            if c and c not in out["city"]:
                out["city"].append(c)
        for m in self._mention_rx["district"].finditer(text):
            for d in self._district_keys.get(key(m.group(1)), []):
                if (d["district"], d["state"]) not in out["district"]:
                    out["district"].append((d["district"], d["state"]))
        for sid, pat in self.SCHEME_WORDS.items():
            if re.search(pat, text, re.I):
                out["scheme"].append(sid)
        return out

    def find_indicators(self, text: str) -> list[str]:
        """All indicator aliases named in text, in order of appearance (longest alias wins on overlap)."""
        n = norm(text)
        spans = []
        for alias in sorted(INDICATOR_ALIASES, key=len, reverse=True):
            for m in re.finditer(rf"\b{re.escape(alias)}\b", n):
                if not any(a < m.end() and m.start() < b for a, b, _ in spans):
                    spans.append((m.start(), m.end(), INDICATOR_ALIASES[alias]))
        out = []
        for _, _, i in sorted(spans):
            if i not in out:
                out.append(i)
        return out

    def label(self, ind: str) -> str:
        if ind == "aqi_mean":
            return "Mean AQI of monitored cities"
        return self.indicators.get(ind, {}).get("label", ind)
