// Python-compatible helpers so the Ask engine gives the same numbers and text as india-rag (Python).

/** Left-to-right sum (what india-rag's jsum does; Python 3.12+ sum() compensates, JS reduce does not). */
export const jsum = (xs) => xs.reduce((a, b) => a + b, 0);
export const fmean = (xs) => jsum(xs) / xs.length;
/** JavaScript Math.round semantics at nd decimals (india-rag's jround). */
export const jround = (x, nd = 0) => { const f = 10 ** nd; return Math.floor(x * f + 0.5) / f; };
export const finite = (x) => typeof x === "number" && Number.isFinite(x);

/** Is x exactly halfway between two nd-decimal numbers? Only then do Python (half-even) and toFixed (half-up) differ. */
function isTie(x, nd) {
  const s = Math.abs(x) * 2 ** (nd + 1);
  return Number.isInteger(s) && s % 2 === 1 && Number.isSafeInteger(s);
}

/** Python's round(x, nd) to a fixed string: correctly rounded, ties to even. */
export function pyFixed(x, nd) {
  if (isTie(x, nd)) {
    const s = Math.abs(x) * 10 ** nd; // exact: a half-integer below 2^53
    let k = Math.floor(s);
    if (k % 2 === 1) k += 1;
    const str = (k / 10 ** nd).toFixed(nd);
    return (x < 0 ? "-" : "") + str;
  }
  const str = x.toFixed(nd);
  return Object.is(x, -0) ? "-" + str : str;
}

/** Python round(x, nd) as a number. */
export const pyRound = (x, nd = 0) => Number(pyFixed(x, nd));
export const r1 = (x) => (finite(x) ? pyRound(x, 1) : null);
export const r3 = (x) => (finite(x) ? pyRound(x, 3) : null);

/** Python f"{x:,.{nd}f}" */
export function pyFormat(x, nd) {
  const s = pyFixed(x, nd);
  const neg = s.startsWith("-");
  const [int, dec] = (neg ? s.slice(1) : s).split(".");
  const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return (neg ? "-" : "") + grouped + (dec !== undefined ? "." + dec : "");
}

/** The planner's f(): n/a for null; whole numbers without decimals at the default precision. */
export function f(v, nd = 1) {
  if (v === null || v === undefined) return "n/a";
  if (Number.isNaN(v)) return "nan";
  if (Number.isInteger(v) && nd === 1) return pyFormat(v, 0);
  return pyFormat(v, nd);
}
export const signed = (v) => (v === null || v === undefined ? "n/a" : v > 0 ? `+${f(v)}` : f(v));

/** Python str() of a JSON number as it appears in config (targets etc.). */
export const pyStr = (v) => (v === null || v === undefined ? "None" : String(v));

export const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\\/-]/g, "\\$&");

/** Python sorted(xs, key, reverse) is stable in both directions; so is Array.prototype.sort. */
export function sortBy(xs, key, reverse = false) {
  return [...xs].sort((a, b) => {
    const ka = key(a), kb = key(b);
    if (ka < kb) return reverse ? 1 : -1;
    if (ka > kb) return reverse ? -1 : 1;
    return 0;
  });
}

// ---------------------------------------------------------------- difflib.get_close_matches
function matchingSize(a, b) {
  const b2j = new Map();
  for (let j = 0; j < b.length; j++) {
    const c = b[j];
    if (!b2j.has(c)) b2j.set(c, []);
    b2j.get(c).push(j);
  }
  const longest = (alo, ahi, blo, bhi) => {
    let besti = alo, bestj = blo, bestsize = 0;
    let j2len = new Map();
    for (let i = alo; i < ahi; i++) {
      const newj2len = new Map();
      for (const j of b2j.get(a[i]) || []) {
        if (j < blo) continue;
        if (j >= bhi) break;
        const k = (j2len.get(j - 1) || 0) + 1;
        newj2len.set(j, k);
        if (k > bestsize) { besti = i - k + 1; bestj = j - k + 1; bestsize = k; }
      }
      j2len = newj2len;
    }
    while (besti > alo && bestj > blo && a[besti - 1] === b[bestj - 1]) { besti--; bestj--; bestsize++; }
    while (besti + bestsize < ahi && bestj + bestsize < bhi && a[besti + bestsize] === b[bestj + bestsize]) bestsize++;
    return [besti, bestj, bestsize];
  };
  let total = 0;
  const queue = [[0, a.length, 0, b.length]];
  while (queue.length) {
    const [alo, ahi, blo, bhi] = queue.pop();
    const [i, j, k] = longest(alo, ahi, blo, bhi);
    if (k) {
      total += k;
      if (alo < i && blo < j) queue.push([alo, i, blo, j]);
      if (i + k < ahi && j + k < bhi) queue.push([i + k, ahi, j + k, bhi]);
    }
  }
  return total;
}

/** difflib SequenceMatcher(None, a, b).ratio() */
export const ratio = (a, b) => (a.length + b.length ? (2 * matchingSize(a, b)) / (a.length + b.length) : 1);

/** difflib.get_close_matches(word, possibilities, n, cutoff) */
export function getCloseMatches(word, possibilities, n = 3, cutoff = 0.6) {
  const res = [];
  for (const x of possibilities) {
    const la = x.length, lb = word.length;
    if ((2 * Math.min(la, lb)) / (la + lb || 1) < cutoff) continue; // real_quick_ratio
    const r = ratio(x, word);
    if (r >= cutoff) res.push([r, x]);
  }
  res.sort((p, q) => (q[0] - p[0]) || (q[1] > p[1] ? 1 : q[1] < p[1] ? -1 : 0));
  return res.slice(0, n).map((p) => p[1]);
}
