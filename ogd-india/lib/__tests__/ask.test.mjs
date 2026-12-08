// The Ask page's JavaScript planner must give the same answers as india-rag's Python planner.
// Reference: india-rag/scripts/export_ask_reference.py (Python, keyword retrieval). Regenerate it after changing either side.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { loadEngine } from "../ask/node-load.mjs";
import { f, getCloseMatches, pyRound } from "../ask/py.mjs";

const engine = loadEngine();
const ref = JSON.parse(readFileSync(new URL("./ask_reference.json", import.meta.url), "utf8"));

test("python-compatible rounding and formatting", () => {
  assert.equal(pyRound(0.25, 1), 0.2); // ties to even, like Python round()
  assert.equal(pyRound(0.35, 1), 0.3); // 0.35 is stored just below .35
  assert.equal(f(208.5, 0), "208");
  assert.equal(f(1020), "1,020");
  assert.equal(f(-5.4), "-5.4");
  assert.deepEqual(getCloseMatches("telengana", ["telangana", "kerala"], 1, 0.85), ["telangana"]);
});

for (const r of ref) {
  test(`same answer as Python: ${r.q}`, () => {
    const a = engine.ask(r.q);
    assert.deepEqual(a.trace.map((t) => t.tool), r.tools);
    assert.equal(a.answer, r.answer);
  });
}
