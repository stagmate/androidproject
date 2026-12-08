// Grounding helpers for the AI answers, ported from india-rag/agent/genai.py:
// better/worse labels on every NFHS-4 -> NFHS-5 change, plain-English key findings, and the number check that
// flags any number in an answer that the tools did not return.

const NUM_RX = /(?<![\w.])[-+−]?\d[\d,]*(?:\.\d+)?/g;
const ENTITY_KEYS = ["entity", "place", "name", "state", "district", "city"];

export function numbers(text) {
  const out = [];
  for (const m of String(text).matchAll(NUM_RX)) {
    const v = Number(m[0].replace(/,/g, "").replace("−", "-"));
    if (Number.isFinite(v)) out.push([m[0], v]);
  }
  return out;
}

const r = (x, nd) => Math.round(x * 10 ** nd) / 10 ** nd;

function allowed(context) {
  const s = new Set();
  for (const [, v] of numbers(context)) {
    for (const x of [v, Math.abs(v)]) {
      s.add(x);
      for (const nd of [0, 1, 2]) s.add(r(x, nd));
      if (Math.abs(x) <= 1) s.add(r(x * 100, 1)); // 0.552 written as 55.2%
    }
  }
  return s;
}

/** Numbers in `answer` that appear in neither the context nor the question (small integers 0-10 are skipped). */
export function checkNumbers(answer, context, question = "") {
  const ok = allowed(`${context}\n${question}`);
  const bad = [];
  for (const [raw, v] of numbers(answer)) {
    if (Number.isInteger(v) && Math.abs(v) <= 10) continue;
    if (ok.has(v) || ok.has(Math.abs(v)) || ok.has(r(Math.abs(v), 2))) continue;
    if (!bad.includes(raw)) bad.push(raw);
  }
  return bad;
}

function direction(node, label, lower, higher) {
  const d = String(node.direction ?? "").toLowerCase();
  if (d.startsWith("higher")) return 1;
  if (d.startsWith("lower")) return -1;
  if (label && lower.test(label)) return -1;
  if (label && higher.test(label)) return 1;
  return 0;
}

/** Add `verdict: "better" | "worse" | "no change"` next to every numeric `change` whose direction is known. */
export function annotateChanges(obj, lower, higher, label = null) {
  if (Array.isArray(obj)) return obj.map((x) => annotateChanges(x, lower, higher, label));
  if (!obj || typeof obj !== "object") return obj;
  const lab = typeof obj.indicator === "string" ? obj.indicator : (obj.label ?? label);
  const out = {};
  for (const [k, v] of Object.entries(obj)) {
    out[k] = annotateChanges(v, lower, higher, v && typeof v === "object" && !Array.isArray(v) && "change" in v ? k : lab);
  }
  if (typeof obj.change === "number") {
    const dir = direction(obj, lab, lower, higher);
    if (obj.change === 0) out.verdict = "no change";
    else if (dir) out.verdict = obj.change * dir > 0 ? "better" : "worse";
  }
  return out;
}

/** Plain sentences for each annotated change: "Kerala, <indicator>: 19.7 -> 23.4 (+3.7), worse". */
export function keyFindings(obj, entity = null, label = null, out = []) {
  if (Array.isArray(obj)) { for (const x of obj) keyFindings(x, entity, label, out); return out; }
  if (!obj || typeof obj !== "object") return out;
  const ent = ENTITY_KEYS.map((k) => obj[k]).find((v) => typeof v === "string") ?? entity;
  const lab = typeof obj.indicator === "string" ? obj.indicator : (obj.label ?? label);
  if ("verdict" in obj) {
    const old = ["nfhs4", "before", "old"].map((k) => obj[k]).find((v) => v !== undefined);
    const now = ["nfhs5", "after", "new", "value"].map((k) => obj[k]).find((v) => v !== undefined);
    const span = old !== undefined && now !== undefined ? `${old} -> ${now} ` : "";
    const line = `${ent ?? "Value"}, ${lab ?? "indicator"}: ${span}(${obj.change > 0 ? "+" : ""}${obj.change}), ${obj.verdict}`;
    if (!out.includes(line)) out.push(line);
  }
  for (const [k, v] of Object.entries(obj)) {
    if (v && typeof v === "object") keyFindings(v, ent, !Array.isArray(v) && "change" in v ? k : lab, out);
  }
  return out;
}
