"use client";
import { useMemo, useState } from "react";
import { CartesianGrid, ResponsiveContainer, Scatter, ScatterChart, Tooltip, XAxis, YAxis, ZAxis } from "recharts";
import { useJson, usePalette, fmt } from "@/components/hooks";
import { DataTable, ErrorBox, Legend, Loading, Select, Stat, Tip } from "@/components/ui";
import { kmeans, pca2, standardize, nearest, mean } from "@/lib/stats.mjs";

// good: +1 if higher is better, -1 if lower is better
const IND = [
  { id: "sex_ratio_at_birth_for_children_born_in_the_last_five_years", short: "Sex ratio at birth", good: 1, on: true },
  { id: "all_women_age_15_49_years_who_are_anaemic", short: "Women anaemic %", good: -1, on: true },
  { id: "children_age_6_59_months_who_are_anaemic", short: "Children anaemic %", good: -1, on: false },
  { id: "institutional_births", short: "Institutional births %", good: 1, on: true },
  { id: "women_who_are_literate", short: "Women literate %", good: 1, on: true },
  { id: "women_with_10_or_more_years_of_schooling", short: "Women 10+ yrs school %", good: 1, on: false },
  { id: "women_age_20_24_years_married_before_age_18_years", short: "Child marriage %", good: -1, on: true },
  { id: "women_age_15_19_years_who_were_already_mothers_or_pregnant_at_the_time", short: "Teen pregnancy %", good: -1, on: false },
  { id: "children_under_5_years_who_are_stunted", short: "Children stunted %", good: -1, on: true },
  { id: "women_age_15_24_years_who_use_hygienic_methods_of_protection_during_their_menstrual", short: "Hygienic menstrual protection %", good: 1, on: false },
  { id: "mothers_who_had_at_least_4_antenatal_care_visits", short: "4+ ANC visits %", good: 1, on: false },
];
const SHAPES = ["circle", "square", "triangle", "diamond", "star", "cross"] as const;

export default function Women() {
  const pal = usePalette();
  const dt = useJson<any>("/data/nfhs_districts.json");
  const [on, setOn] = useState<string[]>(IND.filter((i) => i.on).map((i) => i.id));
  const [k, setK] = useState("4");
  const [focus, setFocus] = useState("");

  const model = useMemo(() => {
    if (!dt.data || on.length < 2) return null;
    const inds = IND.filter((i) => on.includes(i.id));
    const all = dt.data.districts.map((d: any) => ({ name: d.district, state: d.state, x: inds.map((i) => d.v[i.id]?.[0]) }));
    const rows = all.filter((r: any) => r.x.every((v: any) => Number.isFinite(v)));
    const { z, mu } = standardize(rows.map((r: any) => r.x));
    const km = kmeans(z, +k, { restarts: 10 });
    const pc = pca2(z);
    // order clusters by a signed wellbeing score (mean of direction-adjusted z)
    const well = (zi: number[]) => mean(zi.map((v, j) => v * inds[j].good));
    const cScore = km.centroids.map((c: number[]) => well(c));
    const order = cScore.map((s: number, i: number) => [s, i]).sort((a: number[], b: number[]) => b[0] - a[0]).map((x: number[]) => x[1]);
    const rename = new Map<number, number>(order.map((old: number, nu: number) => [old, nu]));
    const names = order.map((_: number, i: number) => i === 0 ? "A · best-off" : i === order.length - 1 ? `${String.fromCharCode(65 + i)} · most deprived` : String.fromCharCode(65 + i));
    const pts = rows.map((r: any, i: number) => ({ ...r, c: rename.get(km.labels[i])!, pc1: +pc.points[i][0].toFixed(3), pc2: +pc.points[i][1].toFixed(3), z: z[i], well: well(z[i]) }));
    const profiles = names.map((n: string, c: number) => {
      const m = pts.filter((p: any) => p.c === c);
      return { cluster: n, c, n: m.length, ...Object.fromEntries(inds.map((ind, j) => [ind.id, mean(m.map((p: any) => p.x[j]))])),
        topStates: Object.entries(m.reduce((a: any, p: any) => ((a[p.state] = (a[p.state] || 0) + 1), a), {})).sort((a: any, b: any) => b[1] - a[1]).slice(0, 3).map(([s, n]) => `${s} (${n})`).join(", ") };
    });
    return { inds, pts, profiles, names, mu, explained: pc.explained, loadings: pc.loadings, dropped: all.length - rows.length, z };
  }, [dt.data, on, k]);

  if (dt.error) return <ErrorBox error={dt.error} />;
  if (!dt.data) return <><h1>Women &amp; Child Development Lens</h1><Loading what="NFHS-5 district factsheets" /></>;

  const fi = model ? model.pts.findIndex((p: any) => `${p.name}|${p.state}` === focus) : -1;
  const similar = model && fi >= 0 ? nearest(model.z, fi, 8).map((n: any) => ({ ...model.pts[n.index], distance: n.distance })) : [];
  const fp = fi >= 0 ? model!.pts[fi] : null;
  const loadText = (pc: number) => model!.inds.map((ind, j) => [ind.short, model!.loadings[pc][j]] as [string, number])
    .sort((a, b) => Math.abs(b[1]) - Math.abs(a[1])).slice(0, 3).map(([n, l]) => `${l > 0 ? "+" : "−"}${n}`).join(", ");

  return (
    <>
      <h1>Women &amp; Child Development Lens</h1>
      <p className="lede">Groups NFHS-5 (2019–21) districts by their women's and children's outcomes using k-means on standardised indicators, then maps them with PCA.
        Clusters are ordered from best-off (A) to most deprived using the average direction-adjusted z-score.</p>
      <div className="card">
        <div className="controls" style={{ marginBottom: 8 }}>
          <Select label="Number of clusters" value={k} onChange={setK} options={["2", "3", "4", "5", "6"]} />
          {model && <Select label="Find districts like…" value={focus} onChange={setFocus}
            options={[["", "— choose a district —"], ...model.pts.map((p: any) => [`${p.name}|${p.state}`, `${p.name}, ${p.state}`] as [string, string]).sort((a: any, b: any) => a[1].localeCompare(b[1]))]} />}
        </div>
        <div className="small muted" style={{ marginBottom: 4 }}>Indicators used ({on.length}; at least 2):</div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: "6px 16px" }}>
          {IND.map((i) => <label key={i.id} className="small"><input type="checkbox" style={{ minHeight: 0 }} checked={on.includes(i.id)}
            onChange={(e) => setOn(e.target.checked ? [...on, i.id] : on.filter((x) => x !== i.id))} /> {i.short} {i.good > 0 ? "↑" : "↓"}</label>)}
        </div>
      </div>
      {!model ? <div className="card muted">Select at least two indicators.</div> : <>
        <div className="grid g4">
          <Stat l="Districts clustered" v={model.pts.length} sub={`${model.dropped} dropped (missing values) · 21 phase-1 states/UTs`} />
          <Stat l="Variance shown in the map" v={`${fmt((model.explained[0] + (model.explained[1] || 0)) * 100, 0)}%`} sub="first two principal components" />
          <Stat l="Largest cluster" v={[...model.profiles].sort((a: any, b: any) => b.n - a.n)[0].cluster} sub={`${[...model.profiles].sort((a: any, b: any) => b.n - a.n)[0].n} districts`} />
          <Stat l="Most deprived cluster" v={`${model.profiles.at(-1).n} districts`} sub={model.profiles.at(-1).topStates} />
        </div>
        <div className="card"><h2>District map of similarity (PCA)</h2>
          <div className="small muted">Districts close together have similar profiles. Axis 1 ≈ {loadText(0)}. Axis 2 ≈ {model.loadings[1] ? loadText(1) : "—"}.{fp && <> The highlighted ring is <b>{fp.name}</b>.</>}</div>
          <ResponsiveContainer width="100%" height={420}>
            <ScatterChart margin={{ right: 16, bottom: 8 }}>
              <CartesianGrid stroke={pal.grid} />
              <XAxis dataKey="pc1" type="number" name="PC1" tick={{ fill: pal["text-secondary"], fontSize: 12 }} stroke={pal.grid} domain={["auto", "auto"]} />
              <YAxis dataKey="pc2" type="number" name="PC2" tick={{ fill: pal["text-secondary"], fontSize: 12 }} stroke={pal.grid} width={40} domain={["auto", "auto"]} />
              <ZAxis range={[40, 40]} />
              <Tooltip content={<Tip render={(p: any) => { const r = p[0].payload; return <><b>{r.name}</b>, {r.state}<br />Cluster {model.names[r.c]}<br />{model.inds.map((ind, j) => <div key={ind.id}>{ind.short}: {fmt(r.x[j], 1)}</div>)}</>; }} />} />
              {model.names.map((n: string, c: number) => (
                <Scatter key={n} name={n} data={model.pts.filter((p: any) => p.c === c)} fill={pal.series[c]} shape={SHAPES[c]} stroke={pal["surface-1"]} strokeWidth={1} isAnimationActive={false} />
              ))}
              {fp && <Scatter data={[fp]} fill="none" stroke={pal["text-primary"]} strokeWidth={2.5} shape={(pp: any) => <circle cx={pp.cx} cy={pp.cy} r={9} fill="none" stroke={pal["text-primary"]} strokeWidth={2.5} />} isAnimationActive={false} />}
            </ScatterChart>
          </ResponsiveContainer>
          <Legend items={model.names.map((n: string, c: number) => ({ label: `${n} (${model.profiles[c].n})`, color: pal.series[c] }))} />
        </div>
        <div className="card"><h2>Cluster profiles (average values)</h2>
          <div className="small muted">Cell colour shows how far the cluster sits from the all-district mean, in the "good" direction (blue = better, red = worse).</div>
          <div className="scroll">
            <table>
              <thead><tr><th>Cluster</th><th className="num">Districts</th>{model.inds.map((i) => <th key={i.id} className="num">{i.short} {i.good > 0 ? "↑" : "↓"}</th>)}<th>Most common states</th></tr></thead>
              <tbody>{model.profiles.map((p: any) => (
                <tr key={p.cluster}><td><i style={{ display: "inline-block", width: 10, height: 10, borderRadius: 3, background: pal.series[p.c], marginRight: 6 }} />{p.cluster}</td><td className="num">{p.n}</td>
                  {model.inds.map((ind, j) => {
                    const dev = ((p[ind.id] - model.mu[j]) / (Math.abs(model.mu[j]) || 1)) * ind.good;
                    const a = Math.min(0.55, Math.abs(dev) * 2);
                    return <td key={ind.id} className="num" style={{ background: `color-mix(in srgb, ${dev >= 0 ? pal["div-pos"] : pal["div-neg"]} ${Math.round(a * 100)}%, transparent)` }}>{fmt(p[ind.id], 1)}</td>;
                  })}
                  <td className="small">{p.topStates}</td></tr>))}
                <tr><td className="muted">All districts</td><td className="num">{model.pts.length}</td>{model.mu.map((m: number, j: number) => <td key={j} className="num muted">{fmt(m, 1)}</td>)}<td /></tr>
              </tbody>
            </table>
          </div>
        </div>
        {fp && <div className="card"><h2>Districts most similar to {fp.name}, {fp.state}</h2>
          <div className="small muted">Peers with a similar profile but better results in one indicator are good places to look for what worked.</div>
          <DataTable rows={[fp, ...similar]} cols={[
            { key: "name", label: "District", render: (r: any) => r === fp ? <b>{r.name} (selected)</b> : r.name }, { key: "state", label: "State" },
            { key: "c", label: "Cluster", render: (r: any) => model.names[r.c] },
            ...model.inds.map((ind, j) => ({ key: ind.id, label: ind.short, num: true, value: (r: any) => r.x[j], render: (r: any) => fmt(r.x[j], 1) })),
            { key: "distance", label: "Distance", num: true, render: (r: any) => (r === fp ? "—" : fmt(r.distance, 2)) },
          ]} />
        </div>}
        <div className="card"><h2>All districts</h2>
          <DataTable rows={model.pts} initialSort={["well", 1]} cols={[
            { key: "name", label: "District" }, { key: "state", label: "State" },
            { key: "c", label: "Cluster", render: (r: any) => model.names[r.c] },
            { key: "well", label: "Wellbeing z", num: true, render: (r: any) => fmt(r.well, 2) },
            ...model.inds.map((ind, j) => ({ key: ind.id, label: ind.short, num: true, value: (r: any) => r.x[j], render: (r: any) => fmt(r.x[j], 1) })),
          ]} />
        </div>
      </>}
    </>
  );
}
