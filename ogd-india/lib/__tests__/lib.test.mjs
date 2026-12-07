import test from "node:test";
import assert from "node:assert/strict";
import { gini, pearson, kmeans, pca2, standardize, lorenz, nearest } from "../stats.mjs";
import { holtForecast, lastValueAnomaly } from "../forecast.mjs";
import { haversineKm, districtIndex } from "../geo.mjs";
import { normRecord, pickNum } from "../ogd-core.mjs";
import { sdgScore } from "../sdg.mjs";
import fs from "node:fs";

test("gini of equal values is 0, concentrated is high", () => {
  assert.equal(gini([5, 5, 5, 5]), 0);
  assert.ok(gini([0, 0, 0, 100]) > 0.7);
});

test("lorenz ends at (1,1)", () => {
  const l = lorenz([1, 2, 3]);
  assert.deepEqual(l.at(-1), { p: 1, l: 1 });
});

test("pearson detects perfect correlation and skips NaN", () => {
  assert.ok(Math.abs(pearson([1, 2, 3, 4, NaN], [2, 4, 6, 8, 1]).r - 1) < 1e-12);
});

test("kmeans separates two obvious blobs", () => {
  const X = [[0, 0], [0.1, 0], [0, 0.1], [10, 10], [10.1, 10], [10, 10.1]];
  const { labels } = kmeans(X, 2);
  assert.equal(new Set(labels.slice(0, 3)).size, 1);
  assert.equal(new Set(labels.slice(3)).size, 1);
  assert.notEqual(labels[0], labels[3]);
});

test("pca2 first component explains a line", () => {
  const { z } = standardize([[1, 2], [2, 4], [3, 6.1], [4, 8]]);
  const { explained } = pca2(z);
  assert.ok(explained[0] > 0.99);
});

test("nearest excludes self", () => {
  const n = nearest([[0], [1], [5]], 0, 1);
  assert.equal(n[0].index, 1);
});

test("holt forecast follows a linear trend", () => {
  const y = Array.from({ length: 20 }, (_, i) => 100 + 5 * i);
  const f = holtForecast(y, 7);
  assert.ok(Math.abs(f.points[0].value - 200) < 2);
  assert.ok(Math.abs(f.points[6].value - 230) < 5);
});

test("anomaly flags a spike", () => {
  const y = [10, 11, 10, 9, 10, 11, 10, 10, 9, 10, 30];
  assert.equal(lastValueAnomaly(y).flagged, true);
});

test("haversine Delhi-Mumbai ~1150 km", () => {
  const d = haversineKm({ lat: 28.61, lon: 77.21 }, { lat: 19.08, lon: 72.88 });
  assert.ok(d > 1100 && d < 1200);
});

test("district index resolves modern names and Telangana", () => {
  const rows = JSON.parse(fs.readFileSync(new URL("../../public/data/district_centroids.json", import.meta.url)));
  const find = districtIndex(rows);
  assert.ok(find("Karnataka", "Bengaluru"));
  assert.ok(find("Haryana", "Gurugram"));
  assert.ok(find("Telangana", "Warangal"));
  assert.ok(find("Uttar Pradesh", "Prayagraj"));
});

test("OGD record normalisation handles both casings", () => {
  const a = normRecord({ State: "Kerala", Modal_Price: "2500", Arrival_Date: "01/12/2026" });
  const b = normRecord({ state: "Kerala", modal_price: "2500", arrival_date: "01/12/2026" });
  assert.deepEqual(a, b);
  assert.equal(pickNum({ modalprice: "2,500" }, "modalprice"), 2500);
});

test("sdg score is 100 at target and 0 at worst", () => {
  assert.equal(sdgScore(100, { target: 100, worst: 40, higherIsBetter: true }), 100);
  assert.equal(sdgScore(40, { target: 100, worst: 40, higherIsBetter: true }), 0);
  assert.equal(sdgScore(10, { target: 6, worst: 46, higherIsBetter: false }), 90);
  assert.equal(sdgScore(5, { target: 6, worst: 46, higherIsBetter: false }), 100);
});
