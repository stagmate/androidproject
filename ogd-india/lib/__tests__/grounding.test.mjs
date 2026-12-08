// Grounding helpers for the Claude answers (mirror india-rag/tests/test_genai.py).
import assert from "node:assert/strict";
import test from "node:test";
import { annotateChanges, checkNumbers, keyFindings } from "../ask/grounding.mjs";
import { loadEngine } from "../ask/node-load.mjs";

test("checkNumbers flags only invented values", () => {
  const ctx = '{"nfhs5": 42.9, "nfhs4": 48.3, "change": -5.4, "r": -0.552}';
  assert.deepEqual(checkNumbers("Fell from 48.3% to 42.9% (-5.4 points); r = -0.55, 55.2% in magnitude, over 3 surveys.", ctx), []);
  assert.deepEqual(checkNumbers("Stunting is 37.1% in Bihar.", ctx), ["37.1"]);
  assert.deepEqual(checkNumbers("In 2019 it was 42.9.", ctx, "What changed since 2019?"), []);
  assert.deepEqual(checkNumbers("Darbhanga: z -1.29", '"wellbeing_z":-1.298'), ["-1.29"]);
});

test("annotateChanges labels direction and keyFindings reads it", () => {
  const { tools } = loadEngine();
  const res = annotateChanges(tools.call("compare_places", { places: ["Kerala", "Uttar Pradesh"], indicators: ["stunting", "institutional births"] }),
    tools.data.LOWER_BETTER, tools.data.HIGHER_BETTER);
  const lines = keyFindings(res);
  assert.ok(lines.some((l) => l.startsWith("Kerala, Children under 5 years who are stunted") && l.endsWith("(+3.7), worse")), lines.join("\n"));
  assert.ok(lines.some((l) => l.startsWith("Kerala, Institutional births") && l.endsWith("no change")));
  assert.ok(lines.some((l) => l.startsWith("Uttar Pradesh, Institutional births") && l.endsWith("better")));
});
