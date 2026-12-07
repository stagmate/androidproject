// Pure helpers for data.gov.in (OGD) API records; shared by server routes and tests.

/**
 * Lower-case keys and strip punctuation so "Modal_Price" and "modal_price" match.
 * @param {Record<string, any>} r
 * @returns {Record<string, any>}
 */
export function normRecord(r) {
  /** @type {Record<string, any>} */
  const out = {};
  for (const [k, v] of Object.entries(r || {})) out[k.toLowerCase().replace(/[^a-z0-9]/g, "")] = v;
  return out;
}

/** @param {Record<string, any>} r @param {string} k @returns {number|null} */
export function pickNum(r, k) {
  const v = r?.[k];
  if (v === null || v === undefined || v === "" || v === "NA") return null;
  const n = Number(String(v).replace(/,/g, ""));
  return Number.isFinite(n) ? n : null;
}

/** "dd/mm/yyyy" or "yyyy-mm-dd" -> "yyyy-mm-dd" */
/** @param {any} s @returns {string|null} */
export function isoDate(s) {
  const t = String(s || "").trim();
  let m = t.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})/);
  if (m) return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  m = t.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
}
