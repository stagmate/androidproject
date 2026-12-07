# india-rag evaluation

Retrieval: 42 hand-written questions, gold card ids in `eval/retrieval.yaml`.

| mode | recall@1 | recall@5 | MRR | p50 latency |
|---|---|---|---|---|
| dense | 0.86 | 0.88 | 0.86 | 11.6 ms |
| bm25 | 0.45 | 0.76 | 0.57 | 1.3 ms |
| hybrid | 0.81 | 0.86 | 0.83 | 10.3 ms |
| hybrid+entity | 0.86 | 0.95 | 0.90 | 10.6 ms |

Agent (deterministic planner): 20 questions, expected values computed independently from the raw JSON.

- Correct tool: 100%
- Correct tool and expected value in answer: 100%
- Tool errors: 0

| question | expected tool | ok |
|---|---|---|
| How has stunting changed in Bihar? | get_indicator | yes |
| What is the infant mortality rate in Kerala? | get_indicator | yes |
| Which states have the highest anaemia among women? | rank_places | yes |
| Which districts in Bihar have the worst stunting? | rank_places | yes |
| Which states improved most on institutional births? | biggest_changes | yes |
| Compare Kerala and Uttar Pradesh on stunting | compare_places | yes |
| Is there a correlation between women's literacy and child stunting? | correlate_indicators | yes |
| Did Ujjwala work? | scheme_effect | yes |
| Most polluted cities in 2024 | air_quality_ranking | yes |
| Which cities have the cleanest air? | air_quality_ranking | yes |
| How bad is the air in Delhi? | city_air_quality | yes |
| What is Bihar's SDG score? | sdg_scores | yes |
| Which states rank top on SDG 3? | sdg_ranking | yes |
| How are SDG scores calculated? | search_development_knowledge | yes |
| Which districts are most like Araria? | similar_districts | yes |
| How much does Diwali raise pollution in Delhi? | diwali_effect | yes |
| Is air pollution unequal across cities? | air_inequality | yes |
| Is bad air linked to child respiratory infections? | air_vs_health | yes |
| Which Bihar districts gained most from Swachh Bharat? | scheme_effect | yes |
| Tell me about Odisha | search_development_knowledge | yes |

hybrid+entity misses at rank 1:

- What do the AQI categories like Poor and Severe mean?: wanted method:aqi, got city:Begusarai, city:Buxar, city:Siwan
- Can I get today's mandi prices?: wanted method:live, got district:Himachal Pradesh:Mandi, method:live, city:Mandi Gobindgarh
- How many babies are born in hospitals?: wanted indicator:institutional_births, got indicator:children_born_at_home_who_were_taken_to_a_health_facility_for_a_check, indicator:births_in_a_private_health_facility_that_were_delivered_by_caesarean_section, indicator:sex_ratio_at_birth_for_children_born_in_the_last_five_years
- Toilets and sanitation coverage: wanted indicator:population_living_in_households_that_use_an_improved_sanitation_facility, got scheme:sbm, indicator:population_living_in_households_that_use_an_improved_sanitation_facility, sdg:6
- Child malnutrition in Bihar: wanted state:Bihar, got district:Bihar:Jamui, district:Bihar:Nalanda, district:Bihar:Muzaffarpur
- Araria district indicators: wanted district:Bihar:Araria, got city:Araria, district:Bihar:Araria, district:Bihar:Purnia
