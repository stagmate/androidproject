// SDG mapping and scoring (distance-to-target, NITI Aayog SDG India Index style).
// Targets are this project's stated assumptions: SDG / national targets where one exists,
// otherwise universal coverage (100%) or elimination (0%).

export const GOALS = [
  { n: 1, name: "No poverty" }, { n: 2, name: "Zero hunger" }, { n: 3, name: "Good health" },
  { n: 4, name: "Quality education" }, { n: 5, name: "Gender equality" }, { n: 6, name: "Clean water & sanitation" },
  { n: 7, name: "Clean energy" }, { n: 8, name: "Decent work" }, { n: 9, name: "Industry & infrastructure" },
  { n: 10, name: "Reduced inequalities" }, { n: 11, name: "Sustainable cities" }, { n: 12, name: "Responsible consumption" },
  { n: 13, name: "Climate action" }, { n: 14, name: "Life below water" }, { n: 15, name: "Life on land" },
  { n: 16, name: "Peace & institutions" }, { n: 17, name: "Partnerships" },
];

// higherIsBetter=true: % coverage style. `src`: "nfhs" (state NFHS-5) or "aqi" (CPCB city mean, by state)
export const INDICATORS = [
  { goal: 1, id: "households_with_any_usual_member_covered_under_a_health_insurance_financing_scheme", short: "Households with health insurance (%)", target: 100, higherIsBetter: true },
  { goal: 2, id: "children_under_5_years_who_are_stunted", short: "Children under 5 stunted (%)", target: 6, higherIsBetter: false },
  { goal: 2, id: "children_under_5_years_who_are_underweight", short: "Children under 5 underweight (%)", target: 1.9, higherIsBetter: false },
  { goal: 2, id: "children_under_5_years_who_are_wasted", short: "Children under 5 wasted (%)", target: 3, higherIsBetter: false },
  { goal: 2, id: "children_age_6_59_months_who_are_anaemic", short: "Children 6–59 months anaemic (%)", target: 14, higherIsBetter: false },
  { goal: 3, id: "under_five_mortality_rate", short: "Under-5 mortality (per 1,000)", target: 25, higherIsBetter: false },
  { goal: 3, id: "neonatal_mortality_rate", short: "Neonatal mortality (per 1,000)", target: 12, higherIsBetter: false },
  { goal: 3, id: "institutional_births", short: "Institutional births (%)", target: 100, higherIsBetter: true },
  { goal: 3, id: "children_age_12_23_months_fully_vaccinated_based_on_information_from_either_vaccination_card", short: "Children 12–23 months fully vaccinated (%)", target: 100, higherIsBetter: true },
  { goal: 3, id: "mothers_who_had_at_least_4_antenatal_care_visits", short: "Mothers with 4+ ANC visits (%)", target: 100, higherIsBetter: true },
  { goal: 4, id: "women_who_are_literate", short: "Women literate (%)", target: 100, higherIsBetter: true },
  { goal: 4, id: "women_with_10_or_more_years_of_schooling", short: "Women with 10+ years of schooling (%)", target: 100, higherIsBetter: true },
  { goal: 5, id: "women_age_20_24_years_married_before_age_18_years", short: "Women 20–24 married before 18 (%)", target: 0, higherIsBetter: false },
  { goal: 5, id: "ever_married_women_age_18_49_years_who_have_ever_experienced_spousal_violence", short: "Ever-married women facing spousal violence (%)", target: 0, higherIsBetter: false },
  { goal: 5, id: "sex_ratio_at_birth_for_children_born_in_the_last_five_years", short: "Sex ratio at birth (F per 1,000 M)", target: 954, higherIsBetter: true },
  { goal: 5, id: "women_having_a_bank_or_savings_account_that_they_themselves_use", short: "Women with own bank account (%)", target: 100, higherIsBetter: true },
  { goal: 6, id: "population_living_in_households_with_an_improved_drinking_water_source", short: "Improved drinking water (%)", target: 100, higherIsBetter: true },
  { goal: 6, id: "population_living_in_households_that_use_an_improved_sanitation_facility", short: "Improved sanitation (%)", target: 100, higherIsBetter: true },
  { goal: 7, id: "population_living_in_households_with_electricity", short: "Households with electricity (%)", target: 100, higherIsBetter: true },
  { goal: 7, id: "households_using_clean_fuel_for_cooking", short: "Clean cooking fuel (%)", target: 100, higherIsBetter: true },
  { goal: 11, id: "aqi_mean", src: "aqi", short: "Mean AQI of monitored cities (latest full year)", target: 50, higherIsBetter: false },
  { goal: 16, id: "children_under_age_5_years_whose_birth_was_registered_with_the_civil_authority", short: "Births registered (%)", target: 100, higherIsBetter: true },
];

/** Datasets on data.gov.in that could fill the uncovered goals (shown in the UI as next steps). */
export const GAPS = {
  8: "PLFS unemployment rate & MGNREGA person-days (state-wise)",
  9: "PMGSY road length, mobile/internet subscribers (TRAI)",
  10: "Household consumption expenditure (HCES) by decile",
  12: "Municipal solid waste processed (CPCB)",
  13: "Disaster deaths, renewable capacity share (MNRE)",
  14: "Coastal water quality, marine fish catch",
  15: "Forest & tree cover (ISFR)",
  17: "Central tax devolution, ODA receipts",
};

export const AQI_YEAR = 2025;
export const AQI_MIN_DAYS = 200;

/**
 * Build {state: {indicatorId: [nfhs5, nfhs4]}} from nfhs_states.json + aqi_cities.json
 * (AQI indicator = rounded mean of the state's cities with >= AQI_MIN_DAYS reports in AQI_YEAR).
 */
export function buildSdgValues(nfhsStates, aqiCities, year = AQI_YEAR) {
  const values = {};
  for (const [s, v] of Object.entries(nfhsStates)) values[s] = Object.fromEntries(Object.entries(v).map(([k, a]) => [k, [a[0], a[1]]]));
  const byState = {};
  for (const c of Object.values(aqiCities)) {
    const y = c.years[year];
    if (c.state && y && y[1] >= AQI_MIN_DAYS) (byState[c.state] ||= []).push(y[0]);
  }
  const avg = (a) => a.reduce((x, y) => x + y, 0) / a.length;
  for (const [s, v] of Object.entries(byState)) if (values[s]) values[s].aqi_mean = [Math.round(avg(v)), null];
  if (values.India) values.India.aqi_mean = [Math.round(avg(Object.values(byState).flat())), null];
  return values;
}

export const CATEGORY = (s) =>
  s >= 100 ? "Achiever" : s >= 65 ? "Front runner" : s >= 50 ? "Performer" : "Aspirant";

/** NITI-style normalisation: 100 at/after target, 0 at worst observed state. */
export function sdgScore(x, { target, worst, higherIsBetter }) {
  if (!Number.isFinite(x)) return null;
  let s = higherIsBetter ? (x - worst) / (target - worst) : (worst - x) / (worst - target);
  if (!Number.isFinite(s)) s = 1;
  return Math.round(Math.max(0, Math.min(1, s)) * 1000) / 10;
}

/**
 * values: {state: {indicatorId: [nfhs5, nfhs4]}} ; returns per-state goal & composite scores.
 * `worst` is fixed from NFHS-5 so the NFHS-4 scores are comparable (progress).
 */
export function scoreStates(values) {
  const states = Object.keys(values).filter((s) => s !== "India");
  const ind = INDICATORS.map((i) => {
    const xs = states.map((s) => values[s][i.id]?.[0]).filter(Number.isFinite);
    const worst = i.higherIsBetter ? Math.min(...xs) : Math.max(...xs);
    return { ...i, worst };
  });
  const result = {};
  for (const s of [...states, "India"]) {
    const per = {};
    for (const i of ind) {
      const [v5, v4] = values[s]?.[i.id] || [];
      per[i.id] = { v5, v4, s5: sdgScore(v5, i), s4: sdgScore(v4, i) };
    }
    const goals = {};
    for (const g of GOALS) {
      const xs = ind.filter((i) => i.goal === g.n);
      if (!xs.length) continue;
      const s5 = xs.map((i) => per[i.id].s5).filter((v) => v !== null);
      const s4 = xs.map((i) => per[i.id].s4).filter((v) => v !== null);
      goals[g.n] = {
        s5: s5.length ? Math.round((s5.reduce((a, b) => a + b, 0) / s5.length) * 10) / 10 : null,
        s4: s4.length === xs.length ? Math.round((s4.reduce((a, b) => a + b, 0) / s4.length) * 10) / 10 : null,
      };
    }
    const gs = Object.values(goals).map((g) => g.s5).filter((v) => v !== null);
    result[s] = { per, goals, composite: Math.round((gs.reduce((a, b) => a + b, 0) / gs.length) * 10) / 10 };
  }
  return { indicators: ind, states: result };
}
