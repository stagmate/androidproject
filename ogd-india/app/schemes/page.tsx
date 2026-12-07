"use client";
import { useMemo, useState } from "react";
import { CartesianGrid, ResponsiveContainer, Scatter, ScatterChart, Tooltip, XAxis, YAxis, ZAxis, ReferenceLine } from "recharts";
import { useJson, usePalette, fmt } from "@/components/hooks";
import { DataTable, ErrorBox, Legend, Loading, Select, Stat, Tabs, Tip } from "@/components/ui";
import { linfit, mean } from "@/lib/stats.mjs";

type Scheme = { id: string; scheme: string; launched: string; ind: string; label: string; target: number; higher: boolean; note?: string };

const SCHEMES: Scheme[] = [
  { id: "saubhagya", scheme: "Saubhagya / DDUGJY (household electrification)", launched: "2014/2017", ind: "population_living_in_households_with_electricity", label: "Population in households with electricity (%)", target: 100, higher: true },
  { id: "sbm", scheme: "Swachh Bharat Mission – Gramin", launched: "2014", ind: "population_living_in_households_that_use_an_improved_sanitation_facility", label: "Population using improved sanitation (%)", target: 100, higher: true },
  { id: "ujjwala", scheme: "PM Ujjwala Yojana (LPG connections)", launched: "2016", ind: "households_using_clean_fuel_for_cooking", label: "Households using clean cooking fuel (%)", target: 100, higher: true },
  { id: "pmjay", scheme: "PM-JAY / state health insurance", launched: "2018", ind: "households_with_any_usual_member_covered_under_a_health_insurance_financing_scheme", label: "Households with health insurance (%)", target: 100, higher: true },
  { id: "jandhan", scheme: "PM Jan Dhan Yojana (bank accounts)", launched: "2014", ind: "women_having_a_bank_or_savings_account_that_they_themselves_use", label: "Women with own bank account (%)", target: 100, higher: true, note: "State level only in NFHS-5 district factsheets." },
  { id: "indradhanush", scheme: "Mission Indradhanush (immunisation)", launched: "2014", ind: "children_age_12_23_months_fully_vaccinated_based_on_information_from_either_vaccination_card", label: "Children 12–23 months fully vaccinated (%)", target: 100, higher: true },
  { id: "jsy", scheme: "Janani Suraksha Yojana (institutional delivery)", launched: "2005", ind: "institutional_births", label: "Institutional births (%)", target: 100, higher: true },
  { id: "jjm", scheme: "Jal Jeevan Mission (drinking water)", launched: "2019", ind: "population_living_in_households_with_an_improved_drinking_water_source", label: "Population with improved drinking water (%)", target: 100, higher: true, note: "JJM started in Aug 2019, during NFHS-5 fieldwork, so this mostly reflects earlier programmes." },
  { id: "poshan", scheme: "POSHAN Abhiyaan (nutrition)", launched: "2018", ind: "children_under_5_years_who_are_stunted", label: "Children under 5 stunted (%)", target: 0, higher: false },
  { id: "bbbp", scheme: "Beti Bachao Beti Padhao", launched: "2015", ind: "sex_ratio_at_birth_for_children_born_in_the_last_five_years", label: "Sex ratio at birth (F per 1,000 M)", target: 954, higher: true, note: "District sex ratio at birth rests on small samples, so it is noisy." },
];

function gapClosed(v4: number, v5: number, s: Scheme) {
  if (!Number.isFinite(v4) || !Number.isFinite(v5)) return null;
  const gap = s.higher ? s.target - v4 : v4 - s.target;
  if (gap <= 0.5) return null; // already at target
  return ((s.higher ? v5 - v4 : v4 - v5) / gap) * 100;
}

function parseSpend(text: string) {
  const out: Record<string, number> = {};
  for (const line of text.split(/\r?\n/).slice(1)) {
    const m = line.match(/^\s*"?([^",]+)"?\s*,\s*"?([\d.,]+)"?/);
    if (m) out[m[1].trim().toLowerCase()] = Number(m[2].replace(/,/g, ""));
  }
  return out;
}

export default function Schemes() {
  const pal = usePalette();
  const st = useJson<any>("/data/nfhs_states.json");
  const dt = useJson<any>("/data/nfhs_districts.json");
  const [sid, setSid] = useState("sbm");
  const [level, setLevel] = useState<"state" | "district">("state");
  const [spend, setSpend] = useState<Record<string, number> | null>(null);
  const s = SCHEMES.find((x) => x.id === sid)!;

  const rows = useMemo(() => {
    if (level === "state" && st.data) {
      return Object.entries<any>(st.data.states).filter(([n]) => n !== "India").map(([name, v]) => {
        const [v5, v4] = v[s.ind] || [];
        return { name, state: name, v4, v5, change: v5 - v4, gap: gapClosed(v4, v5, s) };
      }).filter((r) => Number.isFinite(r.v4) && Number.isFinite(r.v5));
    }
    if (level === "district" && dt.data) {
      return dt.data.districts.map((d: any) => {
        const [v5, v4] = d.v[s.ind] || [];
        return { name: d.district, state: d.state, v4, v5, change: v5 - v4, gap: gapClosed(v4, v5, s) };
      }).filter((r: any) => Number.isFinite(r.v4) && Number.isFinite(r.v5));
    }
    return [];
  }, [st.data, dt.data, level, s]);

  if (st.error || dt.error) return <ErrorBox error={st.error || dt.error!} />;
  if (!st.data) return <><h1>Scheme Effectiveness</h1><Loading /></>;

  const india = st.data.states.India[s.ind];
  const gain = (r: any) => (s.higher ? r.change : -r.change);
  const improved = rows.filter((r: any) => gain(r) > 0).length;
  const fit = rows.length > 2 ? linfit(rows.map((r: any) => r.v4), rows.map(gain)) : null;
  const medGap = (() => { const g = rows.map((r: any) => r.gap).filter((x: any) => x !== null).sort((a: number, b: number) => a - b); return g[Math.floor(g.length / 2)]; })();
  const avgGain = mean(rows.map(gain));
  const medBase = (() => { const b = rows.map((r: any) => r.v4).sort((a: number, b: number) => a - b); return b[Math.floor(b.length / 2)]; })();
  const quad = (r: any) => {
    const behind = s.higher ? r.v4 < medBase : r.v4 > medBase;
    const fast = gain(r) >= avgGain;
    return behind ? (fast ? "Catching up" : "Lagging") : (fast ? "Pulling ahead" : "Plateauing");
  };
  const QUAD_COLOR: Record<string, string> = { "Catching up": pal["series-3"], Lagging: pal["series-8"], "Pulling ahead": pal["series-1"], Plateauing: pal["series-4"] };
  const QUAD_SHAPE: Record<string, any> = { "Catching up": "circle", Lagging: "triangle", "Pulling ahead": "square", Plateauing: "diamond" };
  const withQ = rows.map((r: any) => ({ ...r, q: quad(r), g: gain(r), crore: spend ? spend[r.name.toLowerCase()] : undefined }))
    .map((r: any) => ({ ...r, perPoint: r.crore && r.g > 0 ? r.crore / r.g : null }));

  const overview = SCHEMES.map((x) => {
    const [v5, v4] = st.data.states.India[x.ind] || [];
    const states = Object.entries<any>(st.data.states).filter(([n]) => n !== "India").map(([, v]) => v[x.ind]).filter((v) => v && Number.isFinite(v[1]));
    return { scheme: x.scheme, id: x.id, v4, v5, change: v5 - v4, gap: gapClosed(v4, v5, x), improved: `${states.filter((v) => (x.higher ? v[0] > v[1] : v[0] < v[1])).length}/${states.length}` };
  });

  const template = "data:text/csv;charset=utf-8," + encodeURIComponent("state,spend_crore\n" + Object.keys(st.data.states).filter((n) => n !== "India").map((n) => `${n},`).join("\n"));

  return (
    <>
      <h1>Scheme Effectiveness</h1>
      <p className="lede">Did the flagship schemes move the outcomes they target? This compares NFHS-4 (2015–16) with NFHS-5 (2019–21) for each scheme's headline indicator, for 36 states/UTs and 341 districts.
        <b> Gap closed</b> = improvement ÷ distance to target at baseline, so places that started far behind aren't penalised.</p>

      <div className="card"><h2>All schemes at a glance (India)</h2>
        <DataTable rows={overview} initialSort={["gap", -1]} rowClass={(r: any) => (r.id === sid ? "best" : undefined)} cols={[
          { key: "scheme", label: "Scheme", render: (r: any) => <a href="#detail" onClick={() => setSid(r.id)}>{r.scheme}</a> },
          { key: "v4", label: "NFHS-4", num: true, render: (r: any) => fmt(r.v4, 1) },
          { key: "v5", label: "NFHS-5", num: true, render: (r: any) => fmt(r.v5, 1) },
          { key: "change", label: "Change", num: true, render: (r: any) => fmt(r.change, 1) },
          { key: "gap", label: "Gap closed %", num: true, render: (r: any) => fmt(r.gap, 0) },
          { key: "improved", label: "States improved", num: true },
        ]} />
      </div>

      <div className="card controls" id="detail">
        <Select label="Scheme" value={sid} onChange={setSid} options={SCHEMES.map((x) => [x.id, x.scheme] as [string, string])} style={{ maxWidth: 420 }} />
        <Tabs value={level} onChange={setLevel} options={[["state", "States"], ["district", "Districts (21 states)"]]} />
      </div>
      {s.note && <div className="notice">{s.note}</div>}
      {level === "district" && !dt.data && <Loading what="district data" />}

      {rows.length > 0 && <>
        <div className="grid g4">
          <Stat l={`India: ${s.label}`} v={`${fmt(india[1], 1)} → ${fmt(india[0], 1)}`} sub={`launched ${s.launched}`} />
          <Stat l={`${level === "state" ? "States" : "Districts"} that improved`} v={`${improved} / ${rows.length}`} />
          <Stat l="Median gap closed" v={`${fmt(medGap, 0)}%`} />
          <Stat l="Convergence" v={fit ? (fit.b < 0 ? "Yes" : "No") : "—"} sub={fit ? `each +10 pts of baseline → ${fit.b >= 0 ? "+" : ""}${fmt(fit.b * 10, 1)} pts of gain` : ""} />
        </div>
        <div className="card"><h2>Baseline vs gain: who is catching up?</h2>
          <div className="small muted">X = NFHS-4 level, Y = improvement to NFHS-5 (points; for stunting, a fall counts as a gain). Quadrants split at the median baseline and the mean gain.</div>
          <ResponsiveContainer width="100%" height={380}>
            <ScatterChart margin={{ right: 16, bottom: 8 }}>
              <CartesianGrid stroke={pal.grid} />
              <XAxis dataKey="v4" type="number" name="NFHS-4" domain={["auto", "auto"]} tick={{ fill: pal["text-secondary"], fontSize: 12 }} stroke={pal.grid} />
              <YAxis dataKey="g" type="number" name="Gain" domain={["auto", "auto"]} tick={{ fill: pal["text-secondary"], fontSize: 12 }} stroke={pal.grid} width={44} />
              <ZAxis range={[level === "state" ? 80 : 36, level === "state" ? 80 : 36]} />
              <ReferenceLine x={medBase} stroke={pal["text-secondary"]} strokeDasharray="3 3" />
              <ReferenceLine y={avgGain} stroke={pal["text-secondary"]} strokeDasharray="3 3" />
              <Tooltip content={<Tip render={(p: any) => { const r = p[0].payload; return <><b>{r.name}</b>{level === "district" && <>, {r.state}</>}<br />{fmt(r.v4, 1)} → {fmt(r.v5, 1)} ({r.g >= 0 ? "+" : ""}{fmt(r.g, 1)})<br />Gap closed {fmt(r.gap, 0)}% · {r.q}</>; }} />} />
              {Object.keys(QUAD_COLOR).map((q) => (
                <Scatter key={q} name={q} data={withQ.filter((r: any) => r.q === q)} fill={QUAD_COLOR[q]} shape={QUAD_SHAPE[q]} stroke={pal["surface-1"]} strokeWidth={1.5} isAnimationActive={false} />
              ))}
            </ScatterChart>
          </ResponsiveContainer>
          <Legend items={Object.entries(QUAD_COLOR).map(([label, color]) => ({ label: `${label} (${withQ.filter((r: any) => r.q === label).length})`, color }))} />
        </div>

        <div className="card"><h2>Add spending (optional)</h2>
          <div className="small muted">NFHS has no spending data, and the OGD spending tables (Lok/Rajya Sabha answers) have no API. Upload a CSV with <code>state,spend_crore</code> for this scheme, for example from data.gov.in or the scheme MIS, to get ₹ crore per point of gain.
            {" "}<a href={template} download={`spend_${sid}.csv`}>Download template</a>. The file stays in your browser.</div>
          <div className="controls" style={{ marginTop: 8 }}>
            <input type="file" accept=".csv,text/csv" onChange={async (e) => { const f = e.target.files?.[0]; if (f) setSpend(parseSpend(await f.text())); }} />
            {spend && <span className="badge good">● {Object.keys(spend).length} rows loaded</span>}
            {spend && <button onClick={() => setSpend(null)}>Clear</button>}
          </div>
        </div>

        <div className="card"><h2>{level === "state" ? "States" : "Districts"}: {s.label}</h2>
          <DataTable rows={withQ} initialSort={["gap", -1]} cols={[
            { key: "name", label: level === "state" ? "State" : "District" },
            ...(level === "district" ? [{ key: "state", label: "State" }] : []),
            { key: "v4", label: "NFHS-4", num: true, render: (r: any) => fmt(r.v4, 1) },
            { key: "v5", label: "NFHS-5", num: true, render: (r: any) => fmt(r.v5, 1) },
            { key: "g", label: "Gain", num: true, render: (r: any) => <span style={{ color: r.g >= 0 ? pal.good : pal.critical }}>{r.g >= 0 ? "▲" : "▼"} {fmt(Math.abs(r.g), 1)}</span> },
            { key: "gap", label: "Gap closed %", num: true, render: (r: any) => fmt(r.gap, 0) },
            { key: "q", label: "Pattern" },
            ...(spend ? [{ key: "crore", label: "Spend ₹ cr", num: true, render: (r: any) => fmt(r.crore, 0) }, { key: "perPoint", label: "₹ cr per point", num: true, render: (r: any) => fmt(r.perPoint, 1) }] : []),
          ]} />
        </div>
      </>}
      <details className="card"><summary>Caveats</summary>
        <ul className="small">
          <li>This is before/after, not causal. Outcomes also move with income growth and state programmes, and several schemes overlap.</li>
          <li>NFHS-4 district boundaries differ for some new districts. NFHS reports those NFHS-4 values as blank, so they're excluded.</li>
          <li>District data covers the 21 states/UTs in NFHS-5 phase 1 (the source CSV doesn't include phase-2 district factsheets).</li>
        </ul>
      </details>
    </>
  );
}
