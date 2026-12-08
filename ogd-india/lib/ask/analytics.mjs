// Port of india-rag/indiarag/analytics.py: exact analytics over the dashboard data.
import { finite, fmean, jround, jsum, r1, r3, sortBy } from "./py.mjs";

export class ToolError extends Error {}

const DIRS = { 1: "higher is better", "-1": "lower is better", 0: "neutral" };
const at0 = (a) => (a ? a[0] : null) ?? null;

export class Analytics {
  constructor(data) {
    this.d = data;
    this.MIN_DAYS = 200;
  }
  get S() { return this.d.SOURCES; }

  stateVal(state, ind) {
    const v = this.d.states[state]?.[ind];
    return v && v.length ? v : [null, null, null, null];
  }

  rankOf(ind, state) {
    const dirn = this.d.direction(ind);
    const vals = Object.entries(this.d.states)
      .filter(([s, v]) => s !== "India" && finite(at0(v[ind])))
      .map(([s, v]) => [s, v[ind][0]]);
    if (!vals.length || !vals.some(([s]) => s === state)) return null;
    const order = sortBy(vals, (x) => x[1], dirn >= 0);
    return { rank: order.findIndex(([s]) => s === state) + 1, of: order.length, basis: dirn ? "best first" : "highest first" };
  }

  getIndicator(ent, ind) {
    const label = this.d.label(ind);
    const dirn = this.d.direction(ind);
    if (ent.level === "state" || ent.level === "india") {
      const [v5, v4, u5, rr5] = this.stateVal(ent.name, ind);
      return {
        entity: ent.label(), level: ent.level, indicator: label, indicator_id: ind,
        nfhs5: v5 ?? null, nfhs4: v4 ?? null, change: finite(v5) && finite(v4) ? r1(v5 - v4) : null,
        urban_nfhs5: u5 ?? null, rural_nfhs5: rr5 ?? null, india_nfhs5: this.stateVal("India", ind)[0] ?? null,
        direction: DIRS[dirn], rank_among_states: ent.level === "state" ? this.rankOf(ind, ent.name) : null,
        source: `${this.S.nfhs5_state}; ${this.S.nfhs4}`,
      };
    }
    if (ent.level === "district") {
      const d = this.d.districts.find((x) => x.district === ent.name && x.state === ent.state);
      if (!d) throw new ToolError(`No district ${ent.label()}`);
      const [v5, v4] = d.v[ind] || [null, null];
      const st = this.stateVal(ent.state, ind)[0];
      const peers = this.d.districts.filter((x) => x.state === ent.state && finite(at0(x.v[ind]))).map((x) => x.v[ind][0]);
      let rank = null;
      if (finite(v5) && peers.length) {
        const order = sortBy(peers, (x) => x, dirn >= 0);
        rank = { rank: order.indexOf(v5) + 1, of: order.length, within: ent.state };
      }
      return {
        entity: ent.label(), level: "district", indicator: label, indicator_id: ind,
        nfhs5: v5 ?? null, nfhs4: v4 ?? null, change: finite(v5) && finite(v4) ? r1(v5 - v4) : null,
        state_nfhs5: st ?? null, direction: DIRS[dirn], rank_within_state: rank,
        source: `${this.S.nfhs5_district}; ${this.S.nfhs4}`,
      };
    }
    throw new ToolError("NFHS indicators exist for India, states and districts, not cities");
  }

  rank(ind, level = "state", order = "best", n = 10, state = null) {
    const dirn = this.d.direction(ind);
    let rows;
    if (level === "state") {
      rows = Object.entries(this.d.states).filter(([s, v]) => s !== "India" && v[ind] && finite(v[ind][0]))
        .map(([s, v]) => ({ name: s, value: v[ind][0], nfhs4: v[ind][1] }));
    } else {
      rows = this.d.districts.filter((x) => (!state || x.state === state) && x.v[ind] && finite(x.v[ind][0]))
        .map((x) => ({ name: x.district, state: x.state, value: x.v[ind][0], nfhs4: x.v[ind][1] }));
    }
    if ((order === "best" || order === "worst") && dirn === 0) order = order === "best" ? "highest" : "lowest";
    const descMap = { best: dirn > 0, worst: dirn < 0, highest: true, lowest: false };
    if (!(order in descMap)) throw new ToolError(`order must be best, worst, highest or lowest`);
    rows = sortBy(rows, (r) => r.value, descMap[order]);
    return {
      indicator: this.d.label(ind), indicator_id: ind, level, order, direction: DIRS[dirn], within: state,
      count: rows.length, results: rows.slice(0, n), india_nfhs5: this.stateVal("India", ind)[0] ?? null,
      source: this.S[level === "state" ? "nfhs5_state" : "nfhs5_district"],
    };
  }

  movers(ind, level = "state", n = 10, state = null) {
    const dirn = this.d.direction(ind) || 1;
    const src = level === "state"
      ? Object.entries(this.d.states).filter(([s]) => s !== "India").map(([s, v]) => [s, null, v[ind]])
      : this.d.districts.filter((x) => !state || x.state === state).map((x) => [x.district, x.state, x.v[ind]]);
    let rows = src.filter(([, , v]) => v && finite(v[0]) && finite(v[1])).map(([nm, st, v]) => ({
      name: nm, ...(st ? { state: st } : {}), nfhs4: v[1], nfhs5: v[0], change: r1(v[0] - v[1]), improvement: r1((v[0] - v[1]) * dirn),
    }));
    rows = sortBy(rows, (r) => r.improvement, true);
    return {
      indicator: this.d.label(ind), level, within: state, count: rows.length,
      most_improved: rows.slice(0, n), most_worsened: [...rows].reverse().slice(0, n),
      improved_count: rows.filter((r) => r.improvement > 0).length,
      source: `${this.S[level === "state" ? "nfhs5_state" : "nfhs5_district"]}; ${this.S.nfhs4}`,
    };
  }

  compare(ents, inds) {
    const rows = ents.map((e) => {
      const row = { entity: e.label() };
      for (const i of inds) {
        try {
          const g = this.getIndicator(e, i);
          row[this.d.label(i)] = { nfhs5: g.nfhs5, nfhs4: g.nfhs4, change: g.change };
        } catch (err) {
          if (!(err instanceof ToolError)) throw err;
          row[this.d.label(i)] = null;
        }
      }
      return row;
    });
    return { rows, source: `${this.S.nfhs5_state}; ${this.S.nfhs5_district}` };
  }

  correlate(x, y, level = "state") {
    const pts = [];
    if (level === "state") {
      for (const [s, v] of Object.entries(this.d.states)) {
        if (s !== "India" && finite(at0(v[x])) && finite(at0(v[y]))) pts.push([s, v[x][0], v[y][0]]);
      }
    } else {
      for (const dd of this.d.districts) {
        const a = at0(dd.v[x]), b = at0(dd.v[y]);
        if (finite(a) && finite(b)) pts.push([`${dd.district}, ${dd.state}`, a, b]);
      }
    }
    const r = pearson(pts.map((p) => p[1]), pts.map((p) => p[2]));
    const b = pts.length > 2 ? linfit(pts.map((p) => p[1]), pts.map((p) => p[2]))[1] : null;
    return {
      x: this.d.label(x), y: this.d.label(y), level, n: pts.length, pearson_r: r3(r), slope: r3(b), interpretation: interpretR(r),
      caveat: "Correlation across places is not causation; income, region and survey error confound it.",
      source: this.S[level === "state" ? "nfhs5_state" : "nfhs5_district"],
    };
  }

  // ---------------------------------------------------------------- SDG
  sdgValues() {
    const cfg = this.d.config.sdg;
    const values = {};
    for (const [s, v] of Object.entries(this.d.states)) {
      values[s] = {};
      for (const [k, a] of Object.entries(v)) values[s][k] = [a[0], a[1]];
    }
    const byState = new Map();
    for (const c of Object.values(this.d.aqi.cities)) {
      const y = c.years[String(cfg.aqiYear)];
      if (c.state && y && y[1] >= cfg.aqiMinDays) {
        if (!byState.has(c.state)) byState.set(c.state, []);
        byState.get(c.state).push(y[0]);
      }
    }
    for (const [s, v] of byState) if (s in values) values[s].aqi_mean = [jround(fmean(v)), null];
    if ("India" in values) values.India.aqi_mean = [jround(fmean([...byState.values()].flat())), null];
    return values;
  }

  sdgAll() {
    if (!this._sdg) this._sdg = scoreStates(this.sdgValues(), this.d.config.sdg);
    return this._sdg;
  }

  sdgScores(state) {
    const res = this.sdgAll();
    const cfg = this.d.config.sdg;
    const st = res.states[state];
    const names = Object.fromEntries(cfg.goals.map((g) => [g.n, g.name]));
    const ranking = sortBy(Object.entries(res.states).filter(([s]) => s !== "India").map(([s, v]) => [s, v.composite]), (x) => -x[1]);
    const goals = [...st.goals.entries()].sort((a, b) => a[0] - b[0])
      .map(([n, g]) => ({ goal: n, name: names[n], score: g.s5, score_nfhs4: g.s4, category: category(g.s5) }));
    const inds = res.indicators.map((i) => ({
      goal: i.goal, indicator: i.short, value: st.per[i.id].v5, nfhs4: st.per[i.id].v4, target: i.target, score: st.per[i.id].s5,
    }));
    return {
      state, composite: st.composite, category: category(st.composite),
      rank: state === "India" ? null : ranking.findIndex(([s]) => s === state) + 1, of: ranking.length,
      goals, weakest_indicators: sortBy(inds.filter((i) => i.score !== null), (i) => i.score).slice(0, 5),
      uncovered_goals: cfg.gaps,
      method: "Indicator score = distance to target, 100 at target and 0 at the worst state (NITI Aayog SDG India Index method); goal = mean of its indicators; composite = mean of goals.",
      source: this.S.sdg,
    };
  }

  sdgRanking(goal = null, n = 36) {
    const res = this.sdgAll();
    const k = goal === null ? (v) => v.composite : (v) => v.goals.get(goal)?.s5 ?? null;
    let rows = Object.entries(res.states).filter(([s, v]) => s !== "India" && k(v) !== null)
      .map(([s, v]) => ({ state: s, score: k(v), category: category(k(v)) }));
    rows = sortBy(rows, (r) => -r.score);
    return { goal, results: rows.slice(0, n), india: k(res.states.India), source: this.S.sdg };
  }

  // ---------------------------------------------------------------- schemes
  scheme(sid) {
    const s = this.d.config.schemes.find((x) => x.id === sid);
    if (!s) throw new ToolError(`Unknown scheme ${sid}`);
    return s;
  }

  schemeEffect(sid, level = "state", n = 5, state = null) {
    const s = this.scheme(sid);
    const ind = s.ind;
    const sign = s.higher ? 1 : -1;
    const rows = level === "state"
      ? Object.entries(this.d.states).filter(([nm, v]) => nm !== "India" && v[ind] && finite(v[ind][0]) && finite(v[ind][1]))
        .map(([nm, v]) => ({ name: nm, v4: v[ind][1], v5: v[ind][0] }))
      : this.d.districts.filter((x) => (!state || x.state === state) && x.v[ind] && finite(x.v[ind][0]) && finite(x.v[ind][1]))
        .map((x) => ({ name: x.district, state: x.state, v4: x.v[ind][1], v5: x.v[ind][0] }));
    for (const r of rows) {
      r.gain = r1((r.v5 - r.v4) * sign);
      const g = gapClosed(r.v4, r.v5, s);
      r.gap_closed_pct = g === null ? null : r1(g);
    }
    const gainsRaw = rows.map((r) => (r.v5 - r.v4) * sign);
    const gaps = rows.map((r) => gapClosed(r.v4, r.v5, s)).filter((g) => g !== null).sort((a, b) => a - b);
    const medGap = gaps.length ? gaps[Math.floor(gaps.length / 2)] : null;
    const avgGain = rows.length ? fmean(gainsRaw) : null;
    const bases = rows.map((r) => r.v4).sort((a, b) => a - b);
    const medBase = bases.length ? bases[Math.floor(bases.length / 2)] : null;
    rows.forEach((r, i) => {
      const behind = s.higher ? r.v4 < medBase : r.v4 > medBase;
      const fast = gainsRaw[i] >= avgGain;
      r.pattern = behind ? (fast ? "Catching up" : "Lagging") : fast ? "Pulling ahead" : "Plateauing";
    });
    const slope = rows.length > 2 ? linfit(rows.map((r) => r.v4), gainsRaw)[1] : null;
    const india = this.d.states.India[ind];
    const ranked = sortBy(rows.filter((r) => r.gap_closed_pct !== null), (r) => -r.gap_closed_pct);
    const counts = {};
    for (const r of rows) counts[r.pattern] = (counts[r.pattern] || 0) + 1;
    const lag = rows.filter((r) => r.pattern === "Lagging");
    return {
      scheme: s.scheme, launched: s.launched, indicator: s.label, target: s.target, level, within: state, n: rows.length,
      india: india ? { nfhs4: india[1], nfhs5: india[0], gap_closed_pct: r1(gapClosed(india[1], india[0], s)) } : null,
      improved: gainsRaw.filter((g) => g > 0).length, median_gap_closed_pct: r1(medGap),
      convergence: slope === null ? null : { slope_per_10pts_baseline: r1(slope * 10), converging: slope < 0 },
      patterns: counts, top: ranked.slice(0, n), bottom: [...ranked].reverse().slice(0, n),
      lagging: level === "state" ? lag.slice(0, n) : sortBy(lag, (r) => r.gain).slice(0, n),
      note: s.note ?? null,
      caveat: "Before/after comparison, not causal: incomes and overlapping schemes also move these outcomes.",
      source: `${this.S[level === "state" ? "nfhs5_state" : "nfhs5_district"]}; ${this.S.nfhs4}`,
    };
  }

  schemesOverview() {
    const out = this.d.config.schemes.map((s) => {
      const v = this.d.states.India[s.ind];
      const sts = Object.entries(this.d.states).filter(([nm, x]) => nm !== "India" && x[s.ind] && finite(x[s.ind][1])).map(([, x]) => x[s.ind]);
      const improved = sts.filter((a) => (s.higher ? a[0] > a[1] : a[0] < a[1])).length;
      return { id: s.id, scheme: s.scheme, indicator: s.label, nfhs4: v[1], nfhs5: v[0], gap_closed_pct: r1(gapClosed(v[1], v[0], s)),
        states_improved: `${improved}/${sts.length}` };
    });
    return { schemes: out, source: `${this.S.nfhs5_state}; ${this.S.nfhs4}` };
  }

  // ---------------------------------------------------------------- air quality
  cityYear(year) {
    const out = [];
    for (const [c, v] of Object.entries(this.d.aqi.cities)) {
      const y = v.years[String(year)];
      if (y && y[1] >= this.MIN_DAYS) {
        out.push({ city: c, state: v.state ?? null, mean: y[0], days: y[1], poor_pct: r1(y[2] * 100), severe_pct: r1(y[3] * 100),
          good_pct: r1(y[4] * 100), poor_days: jround(y[2] * y[1]) });
      }
    }
    return out;
  }

  lastFullYear() {
    const ld = this.d.aqi.lastDate;
    return Number(ld.slice(0, 4)) - (ld.slice(5) >= "12-31" ? 0 : 1);
  }

  aqiRanking(year = null, order = "worst", n = 10, state = null) {
    year = year || this.lastFullYear();
    let rows = this.cityYear(year).filter((r) => !state || r.state === state);
    rows = sortBy(rows, (r) => r.mean, order === "worst");
    return {
      year, order, within: state, cities_with_200_days: rows.length, results: rows.slice(0, n),
      scale: "CPCB AQI: 0-50 Good, 51-100 Satisfactory, 101-200 Moderate, 201-300 Poor, 301-400 Very poor, 401+ Severe",
      source: this.S.aqi,
    };
  }

  aqiCity(city) {
    const c = this.d.aqi.cities[city];
    const last = this.d.aqi.lastDate;
    const years = Object.keys(c.years).sort().map((y) => {
      const v = c.years[y];
      return { year: Number(y), mean_aqi: v[0], days: v[1], poor_or_worse_pct: r1(v[2] * 100), severe_pct: r1(v[3] * 100),
        good_pct: r1(v[4] * 100), status: aqiStatus(v[0]),
        ...(y === last.slice(0, 4) && last.slice(5) < "12-31" ? { partial_year_to: last } : {}) };
    });
    const ly = this.lastFullYear();
    const ranked = sortBy(this.cityYear(ly), (r) => -r.mean);
    const i = ranked.findIndex((r) => r.city === city);
    const pos = i >= 0 ? i + 1 : null;
    const dw = this.diwaliEffect(city);
    return {
      city, state: c.state ?? null, years, rank_most_polluted: pos ? { year: ly, rank: pos, of: ranked.length } : null,
      diwali: dw.avg_change_pct !== null && dw.avg_change_pct !== undefined ? { avg_change_pct: dw.avg_change_pct, years: dw.years } : null,
      season: this.season(city), source: this.S.aqi,
    };
  }

  aqiInequality(year = null) {
    year = year || this.lastFullYear();
    const rows = this.cityYear(year);
    const igp = new Set(this.d.config.regions.igp);
    const pdays = rows.map((r) => r.poor_days).sort((a, b) => b - a);
    const tot = jsum(pdays);
    const top = Math.ceil(pdays.length * 0.1);
    const a = rows.filter((r) => igp.has(r.state)).map((r) => r.mean);
    const b = rows.filter((r) => !igp.has(r.state)).map((r) => r.mean);
    return {
      year, cities: rows.length, gini_poor_days: r3(gini(rows.map((r) => r.poor_days))),
      top10pct_share_of_poor_days_pct: tot ? r1((jsum(pdays.slice(0, top)) / tot) * 100) : null,
      igp_mean_aqi: a.length ? jround(fmean(a)) : null, rest_mean_aqi: b.length ? jround(fmean(b)) : null,
      igp_states: [...igp].sort(), definition: "Poor+ day = city AQI > 200. Gini 0 = spread evenly, 1 = all in one city.",
      source: this.S.aqi,
    };
  }

  diwaliEffect(city = null, n = 10) {
    const uplift = (arr) => {
      const pre = arr.slice(0, 7).filter((v) => v !== null);
      const post = arr.slice(14, 17).filter((v) => v !== null);
      return pre.length >= 4 && post.length >= 2 ? ((fmean(post) - fmean(pre)) / fmean(pre)) * 100 : null;
    };
    if (city) {
      const ys = this.d.diwali[city] || {};
      const per = Object.entries(ys).map(([y, a]) => [Number(y), r1(uplift(a))]);
      const vals = per.map((p) => p[1]).filter((v) => v !== null);
      return {
        city, avg_change_pct: vals.length ? r1(fmean(vals)) : null, years: vals.length, per_year_pct: per,
        diwali_dates: this.d.aqi.diwali,
        method: "Mean AQI on Diwali to +2 days vs days -14 to -8; part of the rise is seasonal (Oct-Nov worsening).",
        source: this.S.aqi,
      };
    }
    let rows = [];
    for (const [c, ys] of Object.entries(this.d.diwali)) {
      const ups = Object.values(ys).map(uplift).filter((u) => u !== null);
      if (ups.length >= 3) rows.push({ city: c, state: this.d.aqi.cities[c]?.state ?? null, avg_change_pct: r1(fmean(ups)), years: ups.length });
    }
    rows = sortBy(rows, (r) => -r.avg_change_pct);
    return { cities: rows.length, rising: rows.filter((r) => r.avg_change_pct > 0).length, top: rows.slice(0, n), source: this.S.aqi };
  }

  season(city) {
    const months = this.d.aqi.cities[city].months || {};
    const clim = [];
    for (let m = 0; m < 12; m++) {
      const v = [];
      for (let y = 2019; y < 2026; y++) if (String(y) in months && finite(months[String(y)][m])) v.push(months[String(y)][m]);
      clim.push(v.length >= 3 ? jround(fmean(v)) : null);
    }
    if (clim.some((v) => v === null)) return null;
    const names = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    return { monthly_mean_2019_2025: Object.fromEntries(names.map((n, i) => [n, clim[i]])), nov_over_sep: r3(clim[10] / clim[8]) };
  }

  aqiHealth(ind) {
    const byState = new Map();
    for (const c of Object.values(this.d.aqi.cities)) {
      if (!c.state) continue;
      const v = [2019, 2020, 2021].filter((y) => String(y) in c.years && c.years[String(y)][1] >= 150).map((y) => c.years[String(y)][0]);
      if (v.length) {
        if (!byState.has(c.state)) byState.set(c.state, []);
        byState.get(c.state).push(fmean(v));
      }
    }
    const pts = [...byState].map(([s, v]) => [s, jround(fmean(v)), at0(this.d.states[s]?.[ind])]).filter((p) => finite(p[2]));
    const r = pearson(pts.map((p) => p[1]), pts.map((p) => p[2]));
    const b = linfit(pts.map((p) => p[1]), pts.map((p) => p[2]))[1];
    return {
      x: "State mean AQI 2019-21 (monitored cities)", y: this.d.label(ind), n: pts.length, pearson_r: r3(r),
      change_per_50_aqi: r3(b * 50), interpretation: interpretR(r), points: pts.map(([s, a, v]) => ({ state: s, aqi: a, value: v })),
      caveat: "City monitors do not represent rural exposure; poverty and cooking fuel confound the link.",
      source: `${this.S.aqi}; ${this.S.nfhs5_state}`,
    };
  }

  // ---------------------------------------------------------------- similar districts
  similarDistricts(ent, n = 5, inds = null) {
    const wcd = this.d.config.wcd;
    inds = inds || wcd.filter((w) => w.on).map((w) => w.id);
    const rows = this.d.districts.map((x) => [x.district, x.state, inds.map((i) => at0(x.v[i]))]).filter((r) => r[2].every(finite));
    const cols = inds.map((_, k) => rows.map((r) => r[2][k]));
    const mu = cols.map((c) => fmean(c));
    const sd = cols.map((c, k) => Math.sqrt(fmean(c.map((v) => (v - mu[k]) ** 2))) || 1);
    const z = rows.map((r) => r[2].map((v, k) => (v - mu[k]) / sd[k]));
    const idx = rows.findIndex((r) => r[0] === ent.name && r[1] === ent.state);
    if (idx < 0) return { error: `${ent.label()} has missing values for the chosen indicators` };
    const dist = z.map((zz, j) => [Math.sqrt(jsum(zz.map((v, k) => (v - z[idx][k]) ** 2))), j]).filter(([, j]) => j !== idx)
      .sort((p, q) => p[0] - q[0] || p[1] - q[1]).slice(0, n);
    const goods = Object.fromEntries(wcd.map((w) => [w.id, w.good]));
    const well = (zz) => fmean(zz.map((v, k) => v * (goods[inds[k]] ?? 1)));
    const labels = inds.map((i) => this.d.label(i));
    const fmt = (j) => ({ district: rows[j][0], state: rows[j][1], wellbeing_z: r3(well(z[j])),
      values: Object.fromEntries(labels.map((l, k) => [l, rows[j][2][k]])) });
    return {
      district: fmt(idx), similar: dist.map(([dd, j]) => ({ ...fmt(j), distance: r3(dd) })), indicators: labels,
      method: "Euclidean distance on z-scores of the indicators across districts.", source: this.S.nfhs5_district,
    };
  }
}

// ================================================================== pure functions
export function pearson(xs, ys) {
  const p = xs.map((x, i) => [x, ys[i]]).filter(([x, y]) => finite(x) && finite(y));
  if (p.length < 3) return NaN;
  const mx = fmean(p.map((q) => q[0])), my = fmean(p.map((q) => q[1]));
  const sxy = jsum(p.map(([a, b]) => (a - mx) * (b - my)));
  const sxx = jsum(p.map(([a]) => (a - mx) ** 2));
  const syy = jsum(p.map(([, b]) => (b - my) ** 2));
  return sxy / Math.sqrt(sxx * syy);
}

export function linfit(xs, ys) {
  const mx = fmean(xs), my = fmean(ys);
  const sxx = jsum(xs.map((x) => (x - mx) ** 2));
  const b = sxx ? jsum(xs.map((x, i) => (x - mx) * (ys[i] - my))) / sxx : 0;
  return [my - b * mx, b];
}

export function gini(values) {
  const v = values.filter((x) => finite(x) && x >= 0).sort((a, b) => a - b);
  const n = v.length, tot = jsum(v);
  if (!n || !tot) return NaN;
  return jsum(v.map((x, i) => (2 * (i + 1) - n - 1) * x)) / (n * tot);
}

export function interpretR(r) {
  if (!finite(r)) return "not enough data";
  const a = Math.abs(r);
  const s = a < 0.2 ? "very weak" : a < 0.4 ? "weak" : a < 0.6 ? "moderate" : "strong";
  return `${s} ${r > 0 ? "positive" : "negative"} association`;
}

export const aqiStatus = (v) => (v <= 50 ? "Good" : v <= 100 ? "Satisfactory" : v <= 200 ? "Moderate" : v <= 300 ? "Poor" : v <= 400 ? "Very poor" : "Severe");

export function category(s) {
  if (s === null || s === undefined) return null;
  return s >= 100 ? "Achiever" : s >= 65 ? "Front runner" : s >= 50 ? "Performer" : "Aspirant";
}

export function gapClosed(v4, v5, s) {
  if (!finite(v4) || !finite(v5)) return null;
  const gap = s.higher ? s.target - v4 : v4 - s.target;
  if (gap <= 0.5) return null;
  return ((s.higher ? v5 - v4 : v4 - v5) / gap) * 100;
}

function sdgScore(x, target, worst, higher) {
  if (!finite(x)) return null;
  const den = higher ? target - worst : worst - target;
  const s = den === 0 ? 1 : higher ? (x - worst) / den : (worst - x) / den;
  return jround(Math.max(0, Math.min(1, s)) * 1000) / 10;
}

/** Port of india-rag score_states (itself a port of scoreStates in lib/sdg.mjs). goals is a Map keyed by goal number. */
export function scoreStates(values, cfg) {
  const states = Object.keys(values).filter((s) => s !== "India");
  const inds = cfg.indicators.map((i) => {
    const xs = states.map((s) => at0(values[s][i.id])).filter(finite);
    return { ...i, worst: i.higherIsBetter ? Math.min(...xs) : Math.max(...xs) };
  });
  const result = {};
  for (const s of [...states, "India"]) {
    const per = {};
    for (const i of inds) {
      const v = values[s]?.[i.id] || [null, null];
      per[i.id] = { v5: v[0] ?? null, v4: v[1] ?? null, s5: sdgScore(v[0], i.target, i.worst, i.higherIsBetter), s4: sdgScore(v[1], i.target, i.worst, i.higherIsBetter) };
    }
    const goals = new Map();
    for (const g of cfg.goals) {
      const xs = inds.filter((i) => i.goal === g.n);
      if (!xs.length) continue;
      const s5 = xs.map((i) => per[i.id].s5).filter((v) => v !== null);
      const s4 = xs.map((i) => per[i.id].s4).filter((v) => v !== null);
      goals.set(g.n, {
        s5: s5.length ? jround((jsum(s5) / s5.length) * 10) / 10 : null,
        s4: s4.length === xs.length ? jround((jsum(s4) / s4.length) * 10) / 10 : null,
      });
    }
    const gs = [...goals.values()].map((g) => g.s5).filter((v) => v !== null);
    result[s] = { per, goals, composite: jround((jsum(gs) / gs.length) * 10) / 10 };
  }
  return { indicators: inds, states: result };
}
