"use client";
import { useMemo, useState } from "react";
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useJson, usePalette, fmt } from "@/components/hooks";
import { DataTable, ErrorBox, Legend, Loading, Select, Stat, Tip } from "@/components/ui";
import { GOALS, GAPS, INDICATORS, CATEGORY, scoreStates } from "@/lib/sdg.mjs";
import { mean } from "@/lib/stats.mjs";

const AQI_YEAR = 2025;

function seqColor(pal: any, s: number | null) {
  if (s === null || s === undefined) return "transparent";
  return s >= 85 ? pal["seq-700"] : s >= 65 ? pal["seq-550"] : s >= 50 ? pal["seq-400"] : s >= 30 ? pal["seq-250"] : pal["seq-100"];
}
const inkOn = (s: number | null) => (s !== null && s >= 50 ? "#fff" : undefined);

export default function SDG() {
  const pal = usePalette();
  const nf = useJson<any>("/data/nfhs_states.json");
  const aq = useJson<any>("/data/aqi_cities.json");
  const [state, setState] = useState("India");

  const scored = useMemo(() => {
    if (!nf.data || !aq.data) return null;
    const values: Record<string, Record<string, (number | null)[]>> = {};
    for (const [s, v] of Object.entries<any>(nf.data.states)) values[s] = Object.fromEntries(Object.entries<any>(v).map(([k, a]) => [k, [a[0], a[1]]]));
    const byState: Record<string, number[]> = {};
    for (const c of Object.values<any>(aq.data.cities)) {
      const y = c.years[AQI_YEAR];
      if (c.state && y && y[1] >= 200) (byState[c.state] ||= []).push(y[0]);
    }
    for (const [s, v] of Object.entries(byState)) if (values[s]) values[s].aqi_mean = [Math.round(mean(v)), null];
    values.India.aqi_mean = [Math.round(mean(Object.values(byState).flat())), null];
    return scoreStates(values);
  }, [nf.data, aq.data]);

  if (nf.error || aq.error) return <ErrorBox error={nf.error || aq.error!} />;
  if (!scored) return <><h1>SDG Progress Tracker</h1><Loading /></>;

  const states = Object.keys(scored.states).filter((s) => s !== "India").sort();
  const sel = scored.states[state];
  const ranking = states.map((s) => ({ state: s, score: scored.states[s].composite })).sort((a, b) => b.score - a.score);
  const rank = ranking.findIndex((r) => r.state === state) + 1;
  const covered = new Set(INDICATORS.map((i: any) => i.goal));

  // progress: same goal set where NFHS-4 exists for every indicator
  const progGoals = GOALS.filter((g: any) => covered.has(g.n) && states.every((s) => scored.states[s].goals[g.n]?.s4 !== null && scored.states[s].goals[g.n]?.s4 !== undefined));
  const progress = [...states, "India"].map((s) => {
    const g = scored.states[s].goals;
    const s5 = mean(progGoals.map((x: any) => g[x.n].s5)), s4 = mean(progGoals.map((x: any) => g[x.n].s4));
    return { state: s, s4, s5, change: s5 - s4 };
  });

  return (
    <>
      <h1>SDG Progress Tracker</h1>
      <p className="lede">{INDICATORS.length} state-level indicators from NFHS-5 (2019–21) and CPCB AQI ({AQI_YEAR}), mapped to {covered.size} of the 17 Sustainable Development Goals.
        Each indicator is scored 0–100 on distance to its target, following the NITI Aayog SDG India Index method:
        100 means the target is met, 0 is the worst state. Goal score = mean of its indicators. Composite = mean of goal scores.</p>
      <div className="controls card">
        <Select label="State / UT" value={state} onChange={setState} options={["India", ...states]} />
      </div>
      <div className="grid g4">
        <Stat l="Composite score" v={fmt(sel.composite, 1)} sub={CATEGORY(sel.composite)} />
        <Stat l="Rank among states / UTs" v={state === "India" ? "—" : `${rank} / ${states.length}`} />
        <Stat l="Strongest goal" v={(() => { const g = Object.entries<any>(sel.goals).sort((a, b) => b[1].s5 - a[1].s5)[0]; return `SDG ${g[0]}`; })()} sub={(() => { const g = Object.entries<any>(sel.goals).sort((a, b) => b[1].s5 - a[1].s5)[0]; return `${GOALS[+g[0] - 1].name} · ${fmt(g[1].s5, 0)}`; })()} />
        <Stat l="Weakest goal" v={(() => { const g = Object.entries<any>(sel.goals).sort((a, b) => a[1].s5 - b[1].s5)[0]; return `SDG ${g[0]}`; })()} sub={(() => { const g = Object.entries<any>(sel.goals).sort((a, b) => a[1].s5 - b[1].s5)[0]; return `${GOALS[+g[0] - 1].name} · ${fmt(g[1].s5, 0)}`; })()} />
      </div>

      <div className="card">
        <h2>{state}: the 17 goals</h2>
        <div className="grid g4" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 10 }}>
          {GOALS.map((g: any) => {
            const s = sel.goals[g.n]?.s5 ?? null;
            return <div key={g.n} className="sdg-tile" style={{ background: seqColor(pal, s), color: inkOn(s) }}>
              <div className="n" style={{ color: inkOn(s) }}>SDG {g.n}</div>
              <div><b>{g.name}</b></div>
              {s === null ? <div className="small" style={{ marginTop: 4 }}>No indicator yet. Candidate: {GAPS[g.n]}</div>
                : <div className="s">{fmt(s, 0)} <span className="small">{CATEGORY(s)}</span></div>}
            </div>;
          })}
        </div>
        <Legend items={[["≥ 85", "seq-700"], ["65–85", "seq-550"], ["50–65", "seq-400"], ["30–50", "seq-250"], ["< 30", "seq-100"]].map(([l, k]) => ({ label: l, color: pal[k] }))} />
      </div>

      <div className="grid g2">
        <div className="card"><h2>Composite score by state</h2>
          <ResponsiveContainer width="100%" height={ranking.length * 18 + 40}>
            <BarChart data={ranking} layout="vertical" margin={{ left: 8, right: 20 }}>
              <CartesianGrid horizontal={false} stroke={pal.grid} />
              <XAxis type="number" domain={[0, 100]} tick={{ fill: pal["text-secondary"], fontSize: 12 }} stroke={pal.grid} />
              <YAxis type="category" dataKey="state" width={150} interval={0} tick={{ fill: pal["text-secondary"], fontSize: 11 }} stroke={pal.grid} />
              <Tooltip cursor={{ fill: pal.grid }} content={<Tip render={(p: any) => <><b>{p[0].payload.state}</b><br />Composite {fmt(p[0].payload.score, 1)} · {CATEGORY(p[0].payload.score)}</>} />} />
              <Bar dataKey="score" radius={[0, 4, 4, 0]} barSize={12} onClick={(d: any) => setState(d.state)}>
                {ranking.map((r) => <Cell key={r.state} fill={r.state === state ? pal["series-2"] : pal["series-1"]} cursor="pointer" />)}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
          <Legend items={[{ label: "Selected", color: pal["series-2"] }, { label: "Other states", color: pal["series-1"] }]} />
        </div>
        <div className="card"><h2>{state}: indicators</h2>
          <DataTable rows={INDICATORS.map((i: any) => ({ ...i, ...sel.per[i.id] }))} initialSort={["s5", 1]} cols={[
            { key: "goal", label: "SDG", num: true },
            { key: "short", label: "Indicator" },
            { key: "v5", label: "NFHS-5", num: true, render: (r: any) => fmt(r.v5, 1) },
            { key: "v4", label: "NFHS-4", num: true, render: (r: any) => fmt(r.v4, 1) },
            { key: "target", label: "Target", num: true },
            { key: "s5", label: "Score", num: true, render: (r: any) => <>{fmt(r.s5, 0)}<div className="bar-bg"><div style={{ width: `${r.s5 ?? 0}%` }} /></div></> },
          ]} />
        </div>
      </div>

      <div className="card"><h2>Heatmap: goal scores for every state</h2>
        <div className="scroll" style={{ maxHeight: 620 }}>
          <table>
            <thead><tr><th>State</th><th className="num">Composite</th>{GOALS.filter((g: any) => covered.has(g.n)).map((g: any) => <th key={g.n} className="num" title={g.name}>SDG {g.n}</th>)}</tr></thead>
            <tbody>{[...ranking, { state: "India", score: scored.states.India.composite }].map((r) => (
              <tr key={r.state} onClick={() => setState(r.state)} style={{ cursor: "pointer", fontWeight: r.state === state ? 700 : undefined }}>
                <td>{r.state}</td><td className="num">{fmt(r.score, 0)}</td>
                {GOALS.filter((g: any) => covered.has(g.n)).map((g: any) => {
                  const s = scored.states[r.state].goals[g.n]?.s5 ?? null;
                  return <td key={g.n} className="num" style={{ background: seqColor(pal, s), color: inkOn(s) }}>{fmt(s, 0)}</td>;
                })}
              </tr>))}</tbody>
          </table>
        </div>
      </div>

      <div className="card"><h2>Progress since NFHS-4 (2015–16)</h2>
        <div className="small muted">Composite over SDG {progGoals.map((g: any) => g.n).join(", ")}: the goals where every indicator was also measured in NFHS-4. Both rounds are scored against the same NFHS-5 worst state, so the scores are comparable.</div>
        <DataTable rows={progress} initialSort={["change", -1]} cols={[
          { key: "state", label: "State" },
          { key: "s4", label: "NFHS-4 score", num: true, render: (r: any) => fmt(r.s4, 1) },
          { key: "s5", label: "NFHS-5 score", num: true, render: (r: any) => fmt(r.s5, 1) },
          { key: "change", label: "Change", num: true, render: (r: any) => <span style={{ color: r.change >= 0 ? pal.good : pal.critical }}>{r.change >= 0 ? "▲ +" : "▼ "}{fmt(r.change, 1)}</span> },
        ]} />
      </div>
      <details className="card"><summary>Method and caveats</summary>
        <ul className="small">
          <li>Targets: SDG or national targets where one exists (stunting 6%, underweight 1.9%, U5MR 25, NMR 12, child anaemia 14%, sex ratio at birth 954), otherwise 100% coverage or 0% prevalence, and AQI 50 ("Good"). These are this project's assumptions, not official NITI values.</li>
          <li>Coverage is partial: {17 - covered.size} goals have no indicator yet. Each empty tile names an OGD dataset that could fill it.</li>
          <li>For the AQI indicator, states without monitored cities have no SDG 11 score, so their composite uses fewer goals.</li>
        </ul>
      </details>
    </>
  );
}
