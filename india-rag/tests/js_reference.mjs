// Prints the dashboard's own SDG scores and scheme gap-closed values (JS) for the parity test.
import fs from "node:fs";
const dir = process.argv[2];
const lib = new URL("../../ogd-india/lib/", import.meta.url);
const { scoreStates, buildSdgValues } = await import(new URL("sdg.mjs", lib));
const { SCHEMES, gapClosed } = await import(new URL("schemes.mjs", lib));
const nf = JSON.parse(fs.readFileSync(`${dir}/nfhs_states.json`));
const aq = JSON.parse(fs.readFileSync(`${dir}/aqi_cities.json`));
const sdg = scoreStates(buildSdgValues(nf.states, aq.cities));
const schemes = {};
for (const s of SCHEMES) {
  schemes[s.id] = Object.fromEntries(Object.entries(nf.states).map(([n, v]) => [n, v[s.ind] ? gapClosed(v[s.ind][1], v[s.ind][0], s) : null]));
}
const out = { sdg: Object.fromEntries(Object.entries(sdg.states).map(([s, v]) => [s, { composite: v.composite, goals: v.goals }])), schemes };
process.stdout.write(JSON.stringify(out));
