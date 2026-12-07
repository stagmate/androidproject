// Holt's linear (double exponential) smoothing for short price forecasts.

/**
 * Fit Holt's method by grid-searching alpha/beta on one-step-ahead SSE.
 * @param {number[]} y  observations, oldest first (at least 3)
 * @param {number} h    horizon
 */
export function holtForecast(y, h = 7) {
  if (y.length < 3) return null;
  let best = null;
  for (let a = 0.1; a <= 0.91; a += 0.1) {
    for (let b = 0.05; b <= 0.51; b += 0.05) {
      let level = y[0], trend = y[1] - y[0], sse = 0;
      const resid = [];
      for (let t = 1; t < y.length; t++) {
        const pred = level + trend;
        const e = y[t] - pred;
        resid.push(e);
        sse += e * e;
        const prev = level;
        level = a * y[t] + (1 - a) * (level + trend);
        trend = b * (level - prev) + (1 - b) * trend;
      }
      if (!best || sse < best.sse) best = { a, b, level, trend, sse, resid };
    }
  }
  const sigma = Math.sqrt(best.sse / Math.max(1, y.length - 2));
  const points = Array.from({ length: h }, (_, i) => {
    const k = i + 1;
    const f = best.level + k * best.trend;
    const band = 1.28 * sigma * Math.sqrt(k); // ~80% interval
    return { step: k, value: Math.max(0, f), lo: Math.max(0, f - band), hi: f + band };
  });
  return { alpha: +best.a.toFixed(2), beta: +best.b.toFixed(2), sigma, points };
}

/** Robust z-score of the last value against the previous window (median/MAD). */
export function lastValueAnomaly(y, window = 14) {
  if (y.length < 6) return null;
  const hist = y.slice(-window - 1, -1);
  const med = [...hist].sort((a, b) => a - b)[Math.floor(hist.length / 2)];
  const mad = [...hist.map((x) => Math.abs(x - med))].sort((a, b) => a - b)[Math.floor(hist.length / 2)] || 1;
  const z = (0.6745 * (y[y.length - 1] - med)) / mad;
  return { z, median: med, flagged: Math.abs(z) > 3.5 };
}
