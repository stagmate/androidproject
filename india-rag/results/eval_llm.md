# india-rag: generative answers (grounded mode)

20 end-to-end questions from `scripts/evaluate.py`; expected values computed from the raw JSON. CPU only (4 cores), Ollama, temperature 0.

| model | expected value in answer | answers with an unverified number | p50 latency |
|---|---|---|---|
| qwen2.5:3b | 85% | 1 of 20 | 34.1 s |
| qwen2.5:7b | 90% | 0 of 20 | 71.4 s |

qwen2.5:3b, answers to check:

- How bad is the air in Delhi?: missing 201
- Which states rank top on SDG 3?: missing SDG goal 3
- How are SDG scores calculated?: missing [method:sdg]
- Which districts are most like Araria?: unverified -1.29

qwen2.5:7b, answers to check:

- Which states rank top on SDG 3?: missing SDG goal 3
- Which Bihar districts gained most from Swachh Bharat?: missing Bihar

## Reading the misses (checked by hand)

None of the misses is a wrong number given as fact. The only number error is the one the check flagged.

| question | model | what happened |
|---|---|---|
| Which districts are most like Araria? | 3b | **Real misquote, caught**: wrote Darbhanga's z as -1.29; the facts say -1.30 (raw -1.298). Flagged as unverified. |
| How bad is the air in Delhi? | 3b | Eval rounding, not the model: raw 2025 mean AQI is 200.5; the planner prints 200 (round-half-even), the eval expects 201. The model copied 200. |
| Which states rank top on SDG 3? | 3b, 7b | Correct ranking and scores; the answer says "SDG 3", not the exact phrase "SDG goal 3" the check looks for. The 3b insight ("health and education") overreaches. |
| How are SDG scores calculated? | 3b | Correct explanation; left out the card citation `[method:sdg]`. |
| Which Bihar districts gained most from Swachh Bharat? | 7b | Correct districts and numbers; did not repeat the word "Bihar". |

Spot checks outside this set found the free-text "insight" line is where small models go wrong (direction of change, causal
claims). The better/worse labels, key findings and the causal caveat were added for that; the 7b model handles them, the 3b
model still sometimes writes an insight that does not follow from the numbers.
