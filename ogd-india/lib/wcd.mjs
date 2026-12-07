// Women & child development indicators used for district clustering (dashboard + india-rag agent).
// good: +1 if higher is better, -1 if lower is better; on: selected by default.
export const WCD_INDICATORS = [
  { id: "sex_ratio_at_birth_for_children_born_in_the_last_five_years", short: "Sex ratio at birth", good: 1, on: true },
  { id: "all_women_age_15_49_years_who_are_anaemic", short: "Women anaemic %", good: -1, on: true },
  { id: "children_age_6_59_months_who_are_anaemic", short: "Children anaemic %", good: -1, on: false },
  { id: "institutional_births", short: "Institutional births %", good: 1, on: true },
  { id: "women_who_are_literate", short: "Women literate %", good: 1, on: true },
  { id: "women_with_10_or_more_years_of_schooling", short: "Women 10+ yrs school %", good: 1, on: false },
  { id: "women_age_20_24_years_married_before_age_18_years", short: "Child marriage %", good: -1, on: true },
  { id: "women_age_15_19_years_who_were_already_mothers_or_pregnant_at_the_time", short: "Teen pregnancy %", good: -1, on: false },
  { id: "children_under_5_years_who_are_stunted", short: "Children stunted %", good: -1, on: true },
  { id: "women_age_15_24_years_who_use_hygienic_methods_of_protection_during_their_menstrual", short: "Hygienic menstrual protection %", good: 1, on: false },
  { id: "mothers_who_had_at_least_4_antenatal_care_visits", short: "4+ ANC visits %", good: 1, on: false },
];
