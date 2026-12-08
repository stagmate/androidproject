// Port of the deterministic planner in india-rag/agent/local_agent.py: route a question to tools and write a cited answer.
import { escapeRe, f, pyStr, signed } from "./py.mjs";

const RANK_RX = /\b(top|best|worst|highest|lowest|rank|ranking|which (states?|districts?|cities|city)|most|least|lead|lag)\b/i;
const CHANGE_RX = /\b(chang|improv|progress|declin|worsen|since nfhs|over time|trend|fastest|biggest (gain|drop|change)|movers?)/i;
const WHY_RX = /^\s*(what|why|how|explain|define|tell me about|describe)\b/i;

const afterFirstSentence = (t) => { const i = t.indexOf(". "); return i < 0 ? t : t.slice(i + 2); };
const firstMax = (obj, sign = 1) => {
  let best = null;
  for (const [k, v] of Object.entries(obj)) if (best === null || sign * v > sign * obj[best]) best = k;
  return best;
};

export class Planner {
  constructor(tools) {
    this.t = tools;
    this.d = tools.data;
    this.trace = [];
  }

  call(name, args = {}) {
    const a = Object.fromEntries(Object.entries(args).filter(([, v]) => v !== null && v !== undefined));
    const t0 = performance.now();
    const res = this.t.call(name, a);
    this.trace.push({ tool: name, args: a, error: res.error ?? null, ms: Math.round((performance.now() - t0) * 10) / 10 });
    return res;
  }

  // ---------------------------------------------------------------- routing
  answer(q) {
    const ql = q.toLowerCase();
    const m = this.d.mentions(q);
    const inds = this.d.findIndicators(q);
    const states = [...m.state];
    let districts = m.district.filter(([d, s]) => !states.length || states.includes(s) || !states.includes(d));
    districts = districts.filter(([d]) => !states.includes(d));
    const districtLevel = /\bdistricts?\b/.test(ql);
    const air = /\b(aqi|air|pollut\w*|smog|pm2\.?5|pm10)\b/.test(ql);
    this.plan = { states, districts: districts.slice(0, 3), cities: m.city.slice(0, 3), schemes: m.scheme, indicators: inds };

    if (/\b(similar|like|resembl\w*|peers?)\b/.test(ql) && (districts.length || m.district.length)) {
      const [d, s] = (districts.length ? districts : m.district)[0];
      return this.similar(`${d}, ${s}`);
    }
    if (ql.includes("diwali") || ql.includes("firecracker") || ql.includes("fireworks")) return this.diwali(m.city[0] ?? null);
    if (/\b(inequal|unequal|gini|concentrat|disparit)/.test(ql) && air) return this.inequality();
    if (air && inds.length && /\b(health|link|correlat|relat|affect|impact)/.test(ql)) return this.airHealth(inds[0]);
    if (air && /\b(health|respirator|ari|lung)/.test(ql)) return this.airHealth("ari");
    if (air || (m.city.length && !states.length && !inds.length)) {
      if (m.city.length && !(RANK_RX.test(ql) && !new RegExp(`\\b${escapeRe(m.city[0].toLowerCase())}\\b`).test(ql))) {
        return this.city(m.city[0], /stubble|season|winter|november|october|month/.test(ql));
      }
      const year = ql.match(/\b(20(1[5-9]|2[0-6]))\b/);
      return this.aqiRank(year ? Number(year[1]) : null, /\b(clean|best|least)/.test(ql) ? "best" : "worst", states[0] ?? null);
    }
    if (/\b(sdg|sustainable development|goals?)\b/.test(ql)) {
      if (WHY_RX.test(q) && /\b(calculat|comput|method|score[sd]? (are|is) )/.test(ql)) return this.search(q, "method");
      const goal = ql.match(/\b(?:sdg|goal)\s*(\d{1,2})\b/);
      if (RANK_RX.test(ql) && !(states.length && !/which states/.test(ql))) return this.sdgRank(goal ? Number(goal[1]) : null);
      return this.sdg(states[0] ?? "India");
    }
    if (m.scheme.length && !/\bcorrelat/.test(ql)) {
      return this.scheme(m.scheme[0], districtLevel ? "district" : "state", states.length && districtLevel ? states[0] : null);
    }
    if (/\bschemes?\b/.test(ql)) return this.schemes();
    if (/\b(correlat\w*|relationship|related|associat\w*|link between|linked)\b/.test(ql) && inds.length >= 2) {
      return this.correlate(inds[0], inds[1], districtLevel ? "district" : "state");
    }
    const places = [...states, ...districts.map(([d, s]) => `${d}, ${s}`)];
    if ((/\b(compare|comparison|versus|vs\.?)\b/.test(ql) || places.length >= 2) && places.length >= 2 && inds.length) {
      return this.compare(places, inds);
    }
    if (inds.length && RANK_RX.test(ql) && !(places.length && !districtLevel && !/which/.test(ql))) {
      const within = districtLevel && states.length ? states[0] : null;
      if (CHANGE_RX.test(ql)) return this.movers(inds[0], districtLevel ? "district" : "state", within);
      return this.rank(inds[0], districtLevel ? "district" : "state", this.order(ql), within);
    }
    if (inds.length && CHANGE_RX.test(ql) && !places.length) {
      return this.movers(inds[0], districtLevel ? "district" : "state", districtLevel && states.length ? states[0] : null);
    }
    if (inds.length && places.length) return this.indicator(places[0], inds);
    if (inds.length) return this.indicator("India", inds);
    if (places.length) return this.profile(places[0]);
    return this.search(q);
  }

  order(ql) {
    if (/\b(worst|lag|poorest|bottom|weakest)/.test(ql)) return "worst";
    if (/\b(lowest|least)\b/.test(ql)) return "lowest";
    if (/\b(highest|most)\b/.test(ql)) return "highest";
    return "best";
  }

  // ---------------------------------------------------------------- composers
  context(q, k = 2, kw = {}) {
    return this.call("search_development_knowledge", { query: q, k, ...kw }).results || [];
  }

  search(q, kind = null) {
    const hits = this.context(q, 4, { kind });
    if (!hits.length) return "I couldn't find anything relevant in the knowledge base. Try naming a state, district, city, indicator or scheme.";
    const out = ["From the knowledge base:"];
    for (const h of hits.slice(0, 3)) {
      const body = afterFirstSentence(h.text);
      out.push(`- **${h.title}** [${h.id}]: ${body.slice(0, 600)}${body.length > 600 ? "…" : ""}`);
    }
    return out.join("\n");
  }

  indicator(place, inds) {
    const lines = [];
    let r = null, src = "";
    for (const i of inds.slice(0, 4)) {
      r = this.call("get_indicator", { place, indicator: i });
      if (r.error) { lines.push(`- ${this.d.label(i)}: ${r.error}`); continue; }
      let line = `- **${r.indicator}**: ${f(r.nfhs5)} in NFHS-5 (2019-21)`;
      if (r.nfhs4 !== null) line += `, ${signed(r.change)} since NFHS-4 (2015-16, ${f(r.nfhs4)})`;
      const ref = r.level === "state" ? r.india_nfhs5 : r.state_nfhs5;
      if (ref !== null && ref !== undefined && r.level !== "india") {
        line += `; ${r.level === "state" ? "India" : r.entity.split(", ")[1]} average ${f(ref)}`;
      }
      const rk = r.rank_among_states || r.rank_within_state;
      if (rk) line += `; rank ${rk.rank} of ${rk.of}` + (rk.within ? ` districts in ${rk.within}` : " states/UTs") + ` (${r.direction})`;
      if (r.urban_nfhs5 !== null && r.urban_nfhs5 !== undefined && r.level !== "district") {
        line += `. Urban ${f(r.urban_nfhs5)}, rural ${f(r.rural_nfhs5)}`;
      }
      lines.push(line + ".");
      src = r.source;
    }
    const ent = r.entity ?? place;
    const insight = r.error ? "" : this.insightIndicator(r);
    return `**${ent}**\n` + lines.join("\n") + (insight ? `\n\n${insight}` : "") + `\n\nSource: ${src}.`;
  }

  insightIndicator(r) {
    if (r.change === null || r.change === undefined || r.direction === "neutral") return "";
    const good = (r.change > 0) === (r.direction === "higher is better");
    if (r.change === 0) return "";
    return `Insight: ${r.entity} ${good ? "improved" : "worsened"} on ${r.indicator.split(" (")[0].toLowerCase()} between the two surveys` +
      (good ? "." : ", so this is a priority area.");
  }

  rank(ind, level, order, within) {
    const r = this.call("rank_places", { indicator: ind, level, order, n: 10, state: within });
    if (r.error) return r.error;
    const scope = level === "district" ? "districts" + (within ? " in " + within : "") : "states/UTs";
    const head = `**${order[0].toUpperCase() + order.slice(1)} ${scope}: ${r.indicator}** (${r.direction}; NFHS-5, 2019-21)`;
    const body = r.results.map((x, i) => `${i + 1}. ${x.name}${level === "district" && !within ? ", " + x.state : ""}: ${f(x.value)}` +
      (x.nfhs4 !== null && x.nfhs4 !== undefined ? ` (NFHS-4 ${f(x.nfhs4)})` : "")).join("\n");
    let tail = `\n\nIndia: ${f(r.india_nfhs5)}. ${r.count} ${level === "district" ? "districts" : "states/UTs"} have data.`;
    if (level === "district") tail += " District data covers the 21 NFHS-5 phase-1 states/UTs only.";
    return head + "\n" + body + tail + `\n\nSource: ${r.source}.`;
  }

  movers(ind, level, within) {
    const r = this.call("biggest_changes", { indicator: ind, level, n: 5, state: within });
    if (r.error) return r.error;
    const fmt = (x) => `${x.name}${"state" in x && !within ? ", " + x.state : ""}: ${f(x.nfhs4)} → ${f(x.nfhs5)} (${signed(x.change)})`;
    return `**Change in ${r.indicator}, NFHS-4 (2015-16) → NFHS-5 (2019-21)**\n` +
      "Most improved:\n" + r.most_improved.map((x) => `- ${fmt(x)}`).join("\n") +
      "\nLeast improved or worsened:\n" + r.most_worsened.map((x) => `- ${fmt(x)}`).join("\n") +
      `\n\n${r.improved_count} of ${r.count} ${level === "district" ? "districts" : "states/UTs"} improved.` +
      `\n\nSource: ${r.source}.`;
  }

  compare(places, inds) {
    const r = this.call("compare_places", { places, indicators: inds.slice(0, 4) });
    if (r.error) return r.error;
    const labels = inds.slice(0, 4).map((i) => this.d.label(this.d.resolveIndicator(i)));
    const lines = ["**Comparison** (NFHS-5 2019-21; change since NFHS-4 in brackets)"];
    for (const lab of labels) {
      const vals = r.rows.map((row) => {
        const v = row[lab];
        return v ? `${row.entity} ${f(v.nfhs5)}` + (v.change !== null ? ` (${signed(v.change)})` : "") : `${row.entity} n/a`;
      });
      lines.push(`- ${lab}: ` + vals.join("; "));
    }
    return lines.join("\n") + `\n\nSource: ${r.source}.`;
  }

  correlate(x, y, level) {
    const r = this.call("correlate_indicators", { x, y, level });
    if (r.error) return r.error;
    return `**${r.x}** vs **${r.y}** across ${r.n} ${level === "district" ? "districts" : "states/UTs"}: ` +
      `Pearson r = ${f(r.pearson_r, 2)} (${r.interpretation}); slope ${f(r.slope, 2)}.\n\n${r.caveat}\n\nSource: ${r.source}.`;
  }

  sdg(state) {
    const r = this.call("sdg_scores", { state });
    if (r.error) return r.error;
    const goals = r.goals.map((g) => `- SDG ${g.goal} ${g.name}: ${f(g.score)} (${g.category})` +
      (g.score_nfhs4 !== null ? `, NFHS-4 ${f(g.score_nfhs4)}` : "")).join("\n");
    const weak = r.weakest_indicators.slice(0, 3).map((w) => `${w.indicator} ${f(w.value)} (target ${pyStr(w.target)}, score ${f(w.score)})`).join("; ");
    const rank = r.rank ? `, rank ${r.rank} of ${r.of}` : "";
    const ctx = this.context("How the SDG scores are calculated", 1, { kind: "method" });
    return `**${state}: SDG composite ${f(r.composite)} (${r.category}${rank})**\n${goals}\n\nWeakest indicators: ${weak}.\n` +
      `Goals 8-10, 12-15 and 17 have no indicator yet.\n\nMethod: ${r.method} [${ctx.length ? ctx[0].id : "method:sdg"}]\n\nSource: ${r.source}.`;
  }

  sdgRank(goal) {
    const r = this.call("sdg_ranking", { goal, n: 10 });
    const rows = r.results.map((x, i) => `${i + 1}. ${x.state}: ${f(x.score)} (${x.category})`).join("\n");
    return `**SDG ${goal ? "goal " + goal : "composite"} ranking**\n${rows}\n\nIndia: ${f(r.india)}. [method:sdg]\n\nSource: ${r.source}.`;
  }

  scheme(sid, level, within) {
    const r = this.call("scheme_effect", { scheme: sid, level, state: within, n: 5 });
    if (r.error) return r.error;
    const fmt = (x) => `${x.name}${"state" in x && !within ? ", " + x.state : ""} (${f(x.v4)} → ${f(x.v5)}, ${f(x.gap_closed_pct, 0)}% of gap closed)`;
    const conv = r.convergence;
    const scope = level === "district" ? "districts" + (within ? " in " + within : "") : "states/UTs";
    const out = [
      `**${r.scheme}** (launched ${r.launched}): ${r.indicator}`,
      `India: ${f(r.india.nfhs4)} (NFHS-4, 2015-16) → ${f(r.india.nfhs5)} (NFHS-5, 2019-21), closing ${f(r.india.gap_closed_pct, 0)}% of the gap to ${pyStr(r.target)}.`,
      `${r.improved} of ${r.n} ${scope} improved; median gap closed ${f(r.median_gap_closed_pct, 0)}%.`,
      "Most gap closed: " + r.top.map(fmt).join("; ") + ".",
      "Least: " + r.bottom.map(fmt).join("; ") + ".",
    ];
    if (r.lagging.length) out.push("Lagging (behind at baseline and gaining slowly): " + r.lagging.slice(0, 5).map((x) => x.name).join(", ") + ".");
    if (conv) {
      out.push(`Insight: ${conv.converging ? "places that started behind gained faster (convergence)" : "places that started behind did not catch up (no convergence)"}; ` +
        `each +10 points of baseline means ${signed(conv.slope_per_10pts_baseline)} points of gain.`);
    }
    if (r.note) out.push(`Note: ${r.note}`);
    out.push(`${r.caveat} [method:gap_closed]\n\nSource: ${r.source}.`);
    return out.join("\n");
  }

  schemes() {
    const r = this.call("scheme_effect", {});
    const rows = [...r.schemes].sort((a, b) => -(a.gap_closed_pct || -999) - -(b.gap_closed_pct || -999));
    const body = rows.map((x) => `- ${x.scheme}: ${x.indicator} ${f(x.nfhs4)} → ${f(x.nfhs5)}, ${f(x.gap_closed_pct, 0)}% of gap closed; ${x.states_improved} states improved`).join("\n");
    return `**Scheme outcomes, India, NFHS-4 (2015-16) → NFHS-5 (2019-21)**\n${body}\n\nBefore/after comparison, not causal. [method:gap_closed]\n\nSource: ${r.source}.`;
  }

  city(city, season = false) {
    const r = this.call("city_air_quality", { city });
    if (r.error) return r.error;
    const rows = r.years.slice(-4).map((y) => `- ${y.year}${y.partial_year_to ? " (to " + y.partial_year_to + ")" : ""}: mean AQI ${f(y.mean_aqi, 0)} (${y.status}), ` +
      `${f(y.poor_or_worse_pct, 0)}% of days Poor or worse (${y.days} days reported)`).join("\n");
    const out = [`**${r.city} (${r.state}) air quality**`, rows];
    if (r.rank_most_polluted) {
      const k = r.rank_most_polluted;
      out.push(`Ranked ${k.rank} most polluted of ${k.of} cities in ${k.year}.`);
    }
    if (r.season) {
      const mm = r.season.monthly_mean_2019_2025;
      const worst = firstMax(mm, 1), best = firstMax(mm, -1);
      out.push(`Seasonality (2019-2025 average): worst month ${worst} (AQI ${mm[worst]}), cleanest ${best} (AQI ${mm[best]}); ` +
        `November is ${f(r.season.nov_over_sep, 2)}× September.` + (season ? " [method:season]" : ""));
    }
    if (r.diwali) out.push(`Around Diwali AQI changes by ${signed(r.diwali.avg_change_pct)}% on average over ${r.diwali.years} years (partly seasonal). [method:diwali]`);
    out.push(`\nSource: ${r.source}.`);
    return out.join("\n");
  }

  aqiRank(year, order, state) {
    const r = this.call("air_quality_ranking", { year, order, n: 10, state });
    const rows = r.results.map((x, i) => `${i + 1}. ${x.city} (${x.state}): mean AQI ${f(x.mean, 0)}, ${f(x.poor_pct, 0)}% days Poor or worse`).join("\n");
    return `**${order === "worst" ? "Most" : "Least"} polluted cities ${r.year}${state ? " in " + state : ""}** ` +
      `(annual mean AQI; cities with 200+ reported days: ${r.cities_with_200_days})\n${rows}\n\n${r.scale}.\n\nSource: ${r.source}.`;
  }

  inequality() {
    const r = this.call("air_inequality", {});
    return `**Air pollution inequality, ${r.year}** (${r.cities} cities)\n` +
      `- Gini of Poor-or-worse days across cities: ${f(r.gini_poor_days, 2)}\n` +
      `- The 10% most affected cities account for ${f(r.top10pct_share_of_poor_days_pct, 0)}% of all Poor-or-worse city-days\n` +
      `- Indo-Gangetic plain mean AQI ${f(r.igp_mean_aqi, 0)} vs ${f(r.rest_mean_aqi, 0)} in the rest of India\n\n` +
      `${r.definition} [method:inequality]\n\nSource: ${r.source}.`;
  }

  diwali(city) {
    const r = this.call("diwali_effect", { city, n: 10 });
    if (city) {
      if (r.error) return r.error;
      const per = r.per_year_pct.filter(([, v]) => v !== null).map(([y, v]) => `${y}: ${signed(v)}%`).join(", ");
      return `**Diwali effect in ${r.city}**: AQI on Diwali to +2 days is ${signed(r.avg_change_pct)}% vs the week before last, ` +
        `averaged over ${r.years} years.\nPer year: ${per}.\n\n${r.method} [method:diwali]\n\nSource: ${r.source}.`;
    }
    const rows = r.top.map((x, i) => `${i + 1}. ${x.city} (${x.state}): ${signed(x.avg_change_pct)}% (${x.years} yrs)`).join("\n");
    return `**Largest average AQI rise around Diwali** (${r.rising} of ${r.cities} cities rise)\n${rows}\n\n` +
      `Part of the rise is seasonal. Cities with clean baseline air show large % jumps. [method:diwali]\n\nSource: ${r.source}.`;
  }

  airHealth(ind) {
    const r = this.call("air_vs_health", { indicator: ind });
    if (r.error) return r.error;
    return `**${r.x} vs ${r.y}** across ${r.n} states: Pearson r = ${f(r.pearson_r, 2)} (${r.interpretation}); ` +
      `+50 AQI ≈ ${signed(r.change_per_50_aqi)} points.\n\n${r.caveat} [method:aqi_health]\n\nSource: ${r.source}.`;
  }

  similar(district) {
    const r = this.call("similar_districts", { district, n: 5 });
    if (r.error) return r.error;
    const me = r.district;
    const rows = r.similar.map((x) => `- ${x.district} (${x.state}): wellbeing z ${f(x.wellbeing_z, 2)}, distance ${f(x.distance, 2)}`).join("\n");
    const best = r.similar.reduce((a, b) => (b.wellbeing_z > a.wellbeing_z ? b : a));
    return `**Districts most like ${me.district} (${me.state})** on women and child indicators ` +
      `(wellbeing z ${f(me.wellbeing_z, 2)}; positive = better than the average district):\n${rows}\n\n` +
      `Insight: ${best.district} has the best outcomes among these peers, so it is a good comparison for what worked.\n` +
      `Indicators: ${r.indicators.map((i) => i.split(" (")[0]).join(", ")}. [method:similar]\n\nSource: ${r.source}.`;
  }

  profile(place) {
    const e = this.d.resolveEntity(place);
    const hits = e && e.level === "district"
      ? this.context(`${e.name} district ${e.state}`, 1, { kind: "district", state: e.state })
      : this.context(`${place} development profile`, 1, { kind: "state", state: e && e.level !== "india" ? e.name : null });
    if (!hits.length) return this.search(place);
    const h = hits[0];
    let out = `**${h.title}** [${h.id}]\n${afterFirstSentence(h.text)}`;
    if (e && e.level === "state") {
      const r = this.call("sdg_scores", { state: e.name });
      const weak = r.weakest_indicators[0];
      out += `\n\nInsight: its weakest SDG indicator is ${weak.indicator.toLowerCase()} (${f(weak.value)} vs target ${pyStr(weak.target)}).`;
    }
    return out;
  }
}
