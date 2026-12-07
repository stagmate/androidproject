// Geography helpers: haversine distance and fuzzy district lookup.

export function haversineKm(a, b) {
  const R = 6371, toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat), dLon = toRad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** Straight-line km x factor ~= road km (1.3 is a common detour factor for India). */
export const ROAD_FACTOR = 1.3;

export const normName = (s) => String(s || "").toLowerCase()
  .replace(/\(.*?\)/g, "").replace(/\b(district|dist|city|rural|urban)\b/g, "").replace(/[^a-z]/g, "");

const ALIASES = {
  gurugram: "gurgaon", bengaluru: "bangalore", bengalururural: "bangalorerural", mysuru: "mysore",
  kalaburagi: "gulbarga", belagavi: "belgaum", vijayapura: "bijapur", shivamogga: "shimoga",
  tumakuru: "tumkur", ballari: "bellary", prayagraj: "allahabad", ayodhya: "faizabad",
  ahmednagar: "ahmadnagar", hubballi: "dharwad", mumbaisuburban: "mumbaisuburban",
  puducherry: "pondicherry", kanchipuram: "kancheepuram", thoothukudi: "tuticorin",
  nuh: "mewat", bengalurusouth: "bangalorerural", ramanagara: "bangalorerural", chikkaballapura: "kolar", chikkaballapur: "kolar", vijayanagara: "bellary", sbsnagar: "nawanshahr", chhatrapatisambhajinagar: "aurangabad", dharashiv: "osmanabad",
};

/** Build a lookup over centroid rows [{state, district, aliases, lat, lon}]. */
export function districtIndex(rows) {
  const byState = new Map();
  for (const r of rows) {
    const st = normName(r.state);
    if (!byState.has(st)) byState.set(st, new Map());
    const m = byState.get(st);
    for (const n of [r.district, ...(r.aliases || [])]) m.set(normName(n), r);
  }
  const stateAlias = { orissa: "odisha", uttaranchal: "uttarakhand", nctofdelhi: "delhi", telangana: "andhrapradesh" };
  return function find(state, district) {
    const d = normName(district);
    const dd = ALIASES[d] || d;
    const tryStates = [normName(state), stateAlias[normName(state)]].filter(Boolean);
    for (const s of tryStates) {
      const m = byState.get(s);
      if (m?.get(dd)) return m.get(dd);
      if (m) for (const [k, v] of m) if (k.length > 3 && (k.startsWith(dd) || dd.startsWith(k))) return v;
    }
    for (const m of byState.values()) if (m.get(dd)) return m.get(dd);
    return null;
  };
}
