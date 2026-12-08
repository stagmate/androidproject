// Port of india-rag/indiarag/tools.py: the named tools the planner calls. Errors come back as {error}.
import { Analytics, ToolError } from "./analytics.mjs";
import { Data, Entity } from "./data.mjs";
import { CardIndex } from "./search.mjs";

export class IndiaTools {
  /** raw: see Data; cards: exported india-rag knowledge cards */
  constructor(raw, cards) {
    this.data = new Data(raw);
    this.an = new Analytics(this.data);
    this.index = new CardIndex(cards);
  }

  ind(text) {
    const i = this.data.resolveIndicator(text || "");
    if (!i) throw new ToolError(`Unknown indicator '${text}'. Try list_indicators.`);
    return i;
  }
  place(text, prefer = null) {
    const e = this.data.resolveEntity(text || "", prefer);
    if (!e) throw new ToolError(`Unknown place '${text}'. Use India, a state/UT, or an NFHS-5 phase-1 district.`);
    return e;
  }
  state(text) {
    if (!text) return null;
    const s = this.data.resolveState(text);
    if (!s) throw new ToolError(`Unknown state '${text}'.`);
    return s;
  }
  city(text) {
    const c = this.data.resolveCity(text || "");
    if (!c) throw new ToolError(`No AQI data for city '${text}'.`);
    return c;
  }
  scheme(text) {
    const schemes = this.data.config.schemes;
    const t = (text || "").trim().toLowerCase();
    if (schemes.some((s) => s.id === t)) return t;
    const found = this.data.mentions(text || "").scheme;
    if (found.length) return found[0];
    for (const s of schemes) if (t && s.scheme.toLowerCase().includes(t)) return s.id;
    throw new ToolError(`Unknown scheme '${text}'. Known: ${schemes.map((s) => s.id).join(", ")}`);
  }

  boostIds(query) {
    const m = this.data.mentions(query);
    const dists = m.district.filter(([, st]) => m.state.includes(st) || !m.state.length).map(([d, st]) => `district:${st}:${d}`);
    const cities = m.city.map((c) => `city:${c}`);
    const ids = [...m.state.map((s) => `state:${s}`), ...(/\bdistricts?\b/i.test(query) ? [...dists, ...cities] : [...cities, ...dists])];
    return [...ids, ...m.scheme.map((s) => `scheme:${s}`)];
  }

  // ---------------------------------------------------------------- tools
  search_development_knowledge({ query, k = 5, kind = null, state = null }) {
    const t0 = performance.now();
    const st = state ? this.state(state) : null;
    const hits = this.index.search(query, { k, kind, state: st, boostIds: this.boostIds(query) });
    return { query, results: hits.map((h) => ({ id: h.id, title: h.title, kind: h.kind, text: h.text })),
      latency_ms: Math.round((performance.now() - t0) * 10) / 10, cite_as: "card id in [brackets]" };
  }
  get_indicator({ place, indicator }) {
    const e = this.place(place);
    if (e.level === "city") throw new ToolError("Cities have AQI data only; use city_air_quality.");
    return this.an.getIndicator(e, this.ind(indicator));
  }
  rank_places({ indicator, level = "state", order = "best", n = 10, state = null }) {
    return this.an.rank(this.ind(indicator), level, order, n, this.state(state));
  }
  biggest_changes({ indicator, level = "state", n = 5, state = null }) {
    return this.an.movers(this.ind(indicator), level, n, this.state(state));
  }
  compare_places({ places, indicators }) {
    return this.an.compare(places.map((p) => this.place(p)), indicators.map((i) => this.ind(i)));
  }
  correlate_indicators({ x, y, level = "state" }) {
    return this.an.correlate(this.ind(x), this.ind(y), level);
  }
  sdg_scores({ state = "India" } = {}) {
    return this.an.sdgScores(this.state(state) || "India");
  }
  sdg_ranking({ goal = null, n = 10 } = {}) {
    return this.an.sdgRanking(goal, n);
  }
  scheme_effect({ scheme = null, level = "state", state = null, n = 5 } = {}) {
    if (!scheme) return this.an.schemesOverview();
    return this.an.schemeEffect(this.scheme(scheme), level, n, this.state(state));
  }
  city_air_quality({ city }) {
    return this.an.aqiCity(this.city(city));
  }
  air_quality_ranking({ year = null, order = "worst", n = 10, state = null } = {}) {
    return this.an.aqiRanking(year, order, n, this.state(state));
  }
  air_inequality({ year = null } = {}) {
    return this.an.aqiInequality(year);
  }
  diwali_effect({ city = null, n = 10 } = {}) {
    return this.an.diwaliEffect(city ? this.city(city) : null, n);
  }
  air_vs_health({ indicator = "ari" } = {}) {
    return this.an.aqiHealth(this.ind(indicator));
  }
  similar_districts({ district, n = 5 }) {
    let e = this.place(district, "district");
    if (e.level !== "district") {
      const d = this.data.resolveDistrict(district);
      if (!d) throw new ToolError(`'${district}' is not an NFHS-5 phase-1 district.`);
      e = new Entity("district", d.district, d.state);
    }
    return this.an.similarDistricts(e, n);
  }

  static NAMES = ["search_development_knowledge", "get_indicator", "rank_places", "biggest_changes", "compare_places",
    "correlate_indicators", "sdg_scores", "sdg_ranking", "scheme_effect", "city_air_quality", "air_quality_ranking",
    "air_inequality", "diwali_effect", "air_vs_health", "similar_districts"];

  call(name, args = {}) {
    if (!IndiaTools.NAMES.includes(name)) return { error: `unknown tool ${name}` };
    try {
      return this[name](args);
    } catch (e) {
      if (e instanceof ToolError) return { error: e.message };
      throw e;
    }
  }
}
