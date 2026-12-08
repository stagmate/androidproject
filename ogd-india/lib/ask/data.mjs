// Port of india-rag/indiarag/data.py: hold the dashboard data and resolve free-text names.
import { escapeRe, getCloseMatches, sortBy } from "./py.mjs";

export const norm = (s) => String(s).toLowerCase().replace(/[^a-z0-9& ]+/g, " ").trim();
export const key = (s) => String(s).toLowerCase().replace(/[^a-z0-9]/g, "");

export class Entity {
  constructor(level, name, state = null) {
    this.level = level; // india | state | district | city
    this.name = name;
    this.state = state;
  }
  label() {
    return this.level === "india" || this.level === "state" ? this.name : `${this.name}, ${this.state}`;
  }
}

const words = (s) => s.toLowerCase().match(/[a-z0-9]+/g) || [];

export class Data {
  /** raw: {config, indicators: [...], states: {columns, states}, districts: {columns, districts}, aqi, diwali, lexicon} */
  constructor(raw) {
    const lx = raw.lexicon;
    this.SOURCES = lx.sources;
    this.STATE_ALIASES = lx.stateAliases;
    this.CITY_ALIASES = lx.cityAliases;
    this.INDICATOR_ALIASES = lx.indicatorAliases;
    this.SCHEME_WORDS = lx.schemeWords;
    this.LOWER_BETTER = new RegExp(lx.lowerBetter, "i");
    this.HIGHER_BETTER = new RegExp(lx.higherBetter, "i");
    this.config = raw.config;
    this.indicators = Object.fromEntries(raw.indicators.map((i) => [i.id, i]));
    this.states = raw.states.states;
    this.districts = raw.districts.districts;
    this.aqi = raw.aqi;
    this.diwali = raw.diwali;
    this.aliasesByLength = sortBy(Object.keys(this.INDICATOR_ALIASES), (a) => a.length, true);

    this.stateKeys = new Map(Object.keys(this.states).map((s) => [key(s), s]));
    for (const [a, s] of Object.entries(this.STATE_ALIASES)) this.stateKeys.set(key(a), s);
    this.districtKeys = new Map();
    for (const d of this.districts) {
      const k = key(d.district);
      if (!this.districtKeys.has(k)) this.districtKeys.set(k, []);
      this.districtKeys.get(k).push(d);
    }
    this.cityKeys = new Map(Object.keys(this.aqi.cities).map((c) => [key(c), c]));
    for (const [a, c] of Object.entries(this.CITY_ALIASES)) if (c in this.aqi.cities) this.cityKeys.set(key(a), c);
    this.indicatorTokens = Object.entries(this.indicators).map(([i, v]) => [i, new Set(words(v.label))]);

    const rx = (names) => {
      const ns = sortBy([...new Set(names.filter((n) => n.length >= 4))], (n) => n.length, true);
      return ns.length ? new RegExp("\\b(" + ns.map(escapeRe).join("|") + ")\\b", "gi") : null;
    };
    this.mentionRx = {
      state: rx([...Object.keys(this.states), ...Object.keys(this.STATE_ALIASES).filter((a) => a.length >= 4)]),
      city: rx([...Object.keys(this.aqi.cities), ...Object.keys(this.CITY_ALIASES)]),
      district: rx(this.districts.map((d) => d.district)),
    };
  }

  /** +1 higher is better, -1 lower is better, 0 neutral */
  direction(ind) {
    for (const s of this.config.sdg.indicators) if (s.id === ind) return s.higherIsBetter ? 1 : -1;
    for (const w of this.config.wcd) if (w.id === ind) return w.good;
    const label = this.indicators[ind]?.label || "";
    if (this.LOWER_BETTER.test(label)) return -1;
    if (this.HIGHER_BETTER.test(label)) return 1;
    return 0;
  }

  resolveState(text) {
    const k = key(text);
    if (this.stateKeys.has(k)) return this.stateKeys.get(k);
    const close = getCloseMatches(k, [...this.stateKeys.keys()], 1, 0.85);
    return close.length ? this.stateKeys.get(close[0]) : null;
  }

  resolveDistrict(text, state = null) {
    let t = text;
    if (text.includes(",") && !state) {
      const i = text.indexOf(",");
      t = text.slice(0, i).trim();
      state = this.resolveState(text.slice(i + 1).trim());
    }
    const k = key(t);
    let cands = this.districtKeys.get(k);
    if (!cands) {
      const close = getCloseMatches(k, [...this.districtKeys.keys()], 1, 0.86);
      cands = close.length ? this.districtKeys.get(close[0]) : null;
    }
    if (!cands) return null;
    if (state) for (const c of cands) if (c.state === state) return c;
    return cands[0];
  }

  resolveCity(text) {
    const k = key(text);
    if (this.cityKeys.has(k)) return this.cityKeys.get(k);
    const close = getCloseMatches(k, [...this.cityKeys.keys()], 1, 0.86);
    return close.length ? this.cityKeys.get(close[0]) : null;
  }

  resolveEntity(text, prefer = null) {
    const s = this.resolveState(text);
    const d = s && prefer !== "district" ? null : this.resolveDistrict(text);
    const c = prefer === "city" ? this.resolveCity(text) : null;
    if (c) return new Entity("city", c, this.aqi.cities[c].state ?? null);
    if (s && prefer !== "district") return new Entity(s === "India" ? "india" : "state", s);
    if (d) return new Entity("district", d.district, d.state);
    if (s) return new Entity("state", s);
    return null;
  }

  resolveIndicator(text) {
    const t = text.trim();
    if (t in this.indicators) return t;
    const n = norm(t);
    if (Object.prototype.hasOwnProperty.call(this.INDICATOR_ALIASES, n)) return this.INDICATOR_ALIASES[n];
    for (const alias of this.aliasesByLength) {
      if (new RegExp(`\\b${escapeRe(alias)}\\b`).test(n)) return this.INDICATOR_ALIASES[alias];
    }
    const stop = new Set(["the", "of", "in", "who", "are", "with", "and", "a", "per", "rate"]);
    const toks = new Set(words(n).filter((w) => !stop.has(w)));
    if (!toks.size) return null;
    let best = null, bestScore = -Infinity;
    for (const [id, set] of this.indicatorTokens) {
      let inter = 0;
      for (const w of toks) if (set.has(w)) inter++;
      const score = inter / (toks.size + 0.25 * set.size);
      if (score > bestScore) { best = [id, inter]; bestScore = score; }
    }
    return best && best[1] > 0 ? best[0] : null;
  }

  mentions(text) {
    const out = { state: [], city: [], district: [], scheme: [] };
    for (const m of text.matchAll(this.mentionRx.state)) {
      const st = this.resolveState(m[1]);
      if (st && !out.state.includes(st)) out.state.push(st);
    }
    for (const m of text.matchAll(this.mentionRx.city)) {
      const c = this.resolveCity(m[1]);
      if (c && !out.city.includes(c)) out.city.push(c);
    }
    for (const m of text.matchAll(this.mentionRx.district)) {
      for (const d of this.districtKeys.get(key(m[1])) || []) {
        if (!out.district.some(([a, b]) => a === d.district && b === d.state)) out.district.push([d.district, d.state]);
      }
    }
    for (const [sid, pat] of Object.entries(this.SCHEME_WORDS)) if (new RegExp(pat, "i").test(text)) out.scheme.push(sid);
    return out;
  }

  findIndicators(text) {
    const n = norm(text);
    const spans = [];
    for (const alias of this.aliasesByLength) {
      for (const m of n.matchAll(new RegExp(`\\b${escapeRe(alias)}\\b`, "g"))) {
        const s = m.index, e = m.index + m[0].length;
        if (!spans.some(([a, b]) => a < e && s < b)) spans.push([s, e, this.INDICATOR_ALIASES[alias]]);
      }
    }
    spans.sort((p, q) => p[0] - q[0] || p[1] - q[1]);
    const out = [];
    for (const [, , i] of spans) if (!out.includes(i)) out.push(i);
    return out;
  }

  label(ind) {
    if (ind === "aqi_mean") return "Mean AQI of monitored cities";
    return this.indicators[ind]?.label ?? ind;
  }
}
