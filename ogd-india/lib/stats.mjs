// Small, dependency-free statistics helpers used by the dashboards.

export const mean = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : NaN);

export function sd(a) {
  const m = mean(a);
  return Math.sqrt(mean(a.map((x) => (x - m) ** 2)));
}

/** Pearson correlation over pairs where both values are finite. */
export function pearson(xs, ys) {
  const p = xs.map((x, i) => [x, ys[i]]).filter(([x, y]) => Number.isFinite(x) && Number.isFinite(y));
  if (p.length < 3) return { r: NaN, n: p.length };
  const mx = mean(p.map((q) => q[0]));
  const my = mean(p.map((q) => q[1]));
  let sxy = 0, sxx = 0, syy = 0;
  for (const [x, y] of p) {
    sxy += (x - mx) * (y - my);
    sxx += (x - mx) ** 2;
    syy += (y - my) ** 2;
  }
  return { r: sxy / Math.sqrt(sxx * syy), n: p.length };
}

/** Least-squares line y = a + b x. */
export function linfit(xs, ys) {
  const mx = mean(xs), my = mean(ys);
  let sxy = 0, sxx = 0;
  xs.forEach((x, i) => { sxy += (x - mx) * (ys[i] - my); sxx += (x - mx) ** 2; });
  const b = sxx ? sxy / sxx : 0;
  return { a: my - b * mx, b };
}

/** Gini coefficient of non-negative values (0 = perfectly equal). */
export function gini(values) {
  const v = values.filter((x) => Number.isFinite(x) && x >= 0).sort((a, b) => a - b);
  const n = v.length;
  const tot = v.reduce((s, x) => s + x, 0);
  if (!n || !tot) return NaN;
  let cum = 0;
  v.forEach((x, i) => { cum += (2 * (i + 1) - n - 1) * x; });
  return cum / (n * tot);
}

/** Lorenz curve points [{p, l}] for sorted values. */
export function lorenz(values) {
  const v = values.filter((x) => Number.isFinite(x) && x >= 0).sort((a, b) => a - b);
  const tot = v.reduce((s, x) => s + x, 0);
  let c = 0;
  return [{ p: 0, l: 0 }, ...v.map((x, i) => { c += x; return { p: (i + 1) / v.length, l: c / tot }; })];
}

/** Column-wise z-scores. rows: number[][] (no NaN). */
export function standardize(rows) {
  const d = rows[0]?.length ?? 0;
  const mu = [], sig = [];
  for (let j = 0; j < d; j++) {
    const col = rows.map((r) => r[j]);
    mu.push(mean(col));
    sig.push(sd(col) || 1);
  }
  return { z: rows.map((r) => r.map((x, j) => (x - mu[j]) / sig[j])), mu, sig };
}

const dist2 = (a, b) => a.reduce((s, x, i) => s + (x - b[i]) ** 2, 0);

/** Deterministic seeded PRNG (mulberry32). */
export function rng(seed = 42) {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

/** k-means++ with several restarts; returns best {labels, centroids, inertia}. */
export function kmeans(X, k, { restarts = 8, iters = 100, seed = 7 } = {}) {
  const rand = rng(seed);
  let best = null;
  for (let r = 0; r < restarts; r++) {
    const C = [X[Math.floor(rand() * X.length)]];
    while (C.length < k) {
      const d = X.map((x) => Math.min(...C.map((c) => dist2(x, c))));
      const tot = d.reduce((s, v) => s + v, 0);
      let u = rand() * tot, i = 0;
      while (u > d[i] && i < X.length - 1) { u -= d[i]; i++; }
      C.push(X[i]);
    }
    let cents = C.map((c) => [...c]);
    let labels = new Array(X.length).fill(0);
    for (let it = 0; it < iters; it++) {
      let moved = false;
      labels = X.map((x, i) => {
        let bi = 0, bd = Infinity;
        cents.forEach((c, j) => { const dd = dist2(x, c); if (dd < bd) { bd = dd; bi = j; } });
        if (bi !== labels[i]) moved = true;
        return bi;
      });
      cents = cents.map((c, j) => {
        const mem = X.filter((_, i) => labels[i] === j);
        return mem.length ? c.map((_, d) => mean(mem.map((m) => m[d]))) : c;
      });
      if (!moved && it > 0) break;
    }
    const inertia = X.reduce((s, x, i) => s + dist2(x, cents[labels[i]]), 0);
    if (!best || inertia < best.inertia) best = { labels, centroids: cents, inertia };
  }
  return best;
}

/** First two principal components via power iteration on the covariance matrix. */
export function pca2(Z) {
  const d = Z[0].length;
  const cov = Array.from({ length: d }, (_, i) =>
    Array.from({ length: d }, (_, j) => mean(Z.map((r) => r[i] * r[j]))));
  const comps = [];
  const M = cov.map((r) => [...r]);
  const rand = rng(3);
  for (let c = 0; c < Math.min(2, d); c++) {
    let v = Array.from({ length: d }, () => rand() - 0.5);
    let lambda = 0;
    for (let it = 0; it < 300; it++) {
      const w = M.map((row) => row.reduce((s, x, j) => s + x * v[j], 0));
      const norm = Math.hypot(...w) || 1;
      lambda = norm;
      v = w.map((x) => x / norm);
    }
    comps.push({ v, lambda });
    for (let i = 0; i < d; i++) for (let j = 0; j < d; j++) M[i][j] -= lambda * v[i] * v[j];
  }
  const total = cov.reduce((s, r, i) => s + r[i], 0);
  return {
    points: Z.map((r) => comps.map((c) => r.reduce((s, x, j) => s + x * c.v[j], 0))),
    explained: comps.map((c) => c.lambda / total),
    loadings: comps.map((c) => c.v),
  };
}

/** Indices of the n nearest rows to row i (Euclidean). */
export function nearest(Z, i, n = 5) {
  return Z.map((r, j) => [j, dist2(r, Z[i])]).filter(([j]) => j !== i)
    .sort((a, b) => a[1] - b[1]).slice(0, n).map(([j, d]) => ({ index: j, distance: Math.sqrt(d) }));
}
