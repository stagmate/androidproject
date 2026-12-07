// Scheme -> headline NFHS indicator mapping, shared by the dashboard and the india-rag agent
// (exported to public/data/config.json by scripts/export_config.mjs).

/** @type {{id:string, scheme:string, launched:string, ind:string, label:string, target:number, higher:boolean, note?:string}[]} */
export const SCHEMES = [] = [
  { id: "saubhagya", scheme: "Saubhagya / DDUGJY (household electrification)", launched: "2014/2017", ind: "population_living_in_households_with_electricity", label: "Population in households with electricity (%)", target: 100, higher: true },
  { id: "sbm", scheme: "Swachh Bharat Mission – Gramin", launched: "2014", ind: "population_living_in_households_that_use_an_improved_sanitation_facility", label: "Population using improved sanitation (%)", target: 100, higher: true },
  { id: "ujjwala", scheme: "PM Ujjwala Yojana (LPG connections)", launched: "2016", ind: "households_using_clean_fuel_for_cooking", label: "Households using clean cooking fuel (%)", target: 100, higher: true },
  { id: "pmjay", scheme: "PM-JAY / state health insurance", launched: "2018", ind: "households_with_any_usual_member_covered_under_a_health_insurance_financing_scheme", label: "Households with health insurance (%)", target: 100, higher: true },
  { id: "jandhan", scheme: "PM Jan Dhan Yojana (bank accounts)", launched: "2014", ind: "women_having_a_bank_or_savings_account_that_they_themselves_use", label: "Women with own bank account (%)", target: 100, higher: true, note: "State level only in NFHS-5 district factsheets." },
  { id: "indradhanush", scheme: "Mission Indradhanush (immunisation)", launched: "2014", ind: "children_age_12_23_months_fully_vaccinated_based_on_information_from_either_vaccination_card", label: "Children 12–23 months fully vaccinated (%)", target: 100, higher: true },
  { id: "jsy", scheme: "Janani Suraksha Yojana (institutional delivery)", launched: "2005", ind: "institutional_births", label: "Institutional births (%)", target: 100, higher: true },
  { id: "jjm", scheme: "Jal Jeevan Mission (drinking water)", launched: "2019", ind: "population_living_in_households_with_an_improved_drinking_water_source", label: "Population with improved drinking water (%)", target: 100, higher: true, note: "JJM started in Aug 2019, during NFHS-5 fieldwork, so this mostly reflects earlier programmes." },
  { id: "poshan", scheme: "POSHAN Abhiyaan (nutrition)", launched: "2018", ind: "children_under_5_years_who_are_stunted", label: "Children under 5 stunted (%)", target: 0, higher: false },
  { id: "bbbp", scheme: "Beti Bachao Beti Padhao", launched: "2015", ind: "sex_ratio_at_birth_for_children_born_in_the_last_five_years", label: "Sex ratio at birth (F per 1,000 M)", target: 954, higher: true, note: "District sex ratio at birth rests on small samples, so it is noisy." },
];

/** Share of the baseline gap to target closed between NFHS-4 and NFHS-5, in %; null if already at target. */
export function gapClosed(v4, v5, s) {
  if (!Number.isFinite(v4) || !Number.isFinite(v5)) return null;
  const gap = s.higher ? s.target - v4 : v4 - s.target;
  if (gap <= 0.5) return null; // already at target
  return ((s.higher ? v5 - v4 : v4 - v5) / gap) * 100;
}
