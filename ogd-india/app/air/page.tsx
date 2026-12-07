"use client";
import { useMemo, useState } from "react";
import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Scatter, ScatterChart, Tooltip, XAxis, YAxis, ZAxis, ReferenceLine } from "recharts";
import { useJson, usePalette, fmt } from "@/components/hooks";
import { DataTable, ErrorBox, Legend, Loading, Select, Stat, Tabs, Tip, aqiStatus } from "@/components/ui";
import { gini, lorenz, mean, pearson, linfit } from "@/lib/stats.mjs";
import { IGP_STATES, AQI_MIN_DAYS_YEAR } from "@/lib/regions.mjs";

type City = { state: string | null; years: Record<string, [number, number, number, number, number]>; months?: Record<string, (number | null)[]> };
type AqiData = { lastDate: string; diwali: Record<string, string>; cities: Record<string, City> };

const IGP = new Set(IGP_STATES);
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MIN_DAYS = AQI_MIN_DAYS_YEAR;

export default function Air() {
  const pal = usePalette();
  const aq = useJson<AqiData>("/data/aqi_cities.json");
  const [tab, setTab] = useState<"rank" | "ineq" | "diwali" | "season" | "health" | "live">("rank");

  if (aq.loading) return <><Header /><Loading what="AQI bulletins" /></>;
  if (aq.error || !aq.data) return <><Header /><ErrorBox error={aq.error || "no data"} /></>;
  return (
    <>
      <Header last={aq.data.lastDate} />
      <Tabs value={tab} onChange={setTab} options={[["rank", "Worst & best cities"], ["ineq", "Inequality"], ["diwali", "Diwali effect"], ["season", "Stubble season"], ["health", "Air vs health"], ["live", "Live stations"]]} />
      {tab === "rank" && <Ranking d={aq.data} pal={pal} />}
      {tab === "ineq" && <Inequality d={aq.data} pal={pal} />}
      {tab === "diwali" && <Diwali d={aq.data} pal={pal} />}
      {tab === "season" && <Season d={aq.data} pal={pal} />}
      {tab === "health" && <Health d={aq.data} pal={pal} />}
      {tab === "live" && <Live pal={pal} />}
    </>
  );
}

function Header({ last }: { last?: string }) {
  return <>
    <h1>Air Quality Inequality Tracker</h1>
    <p className="lede">Daily city AQI from CPCB's national bulletins, May 2015 – {last || "…"} ({">"}540,000 city-days), plus live station readings from the data.gov.in API.
      Yearly figures only include cities with at least {MIN_DAYS} reported days that year.</p>
  </>;
}

const axis = (pal: any) => ({ tick: { fill: pal["text-secondary"], fontSize: 12 }, stroke: pal.grid });

function yearsOf(d: AqiData) {
  const ys = new Set<number>();
  Object.values(d.cities).forEach((c) => Object.keys(c.years).forEach((y) => ys.add(+y)));
  return [...ys].sort();
}

function cityYear(d: AqiData, year: number) {
  return Object.entries(d.cities).map(([city, c]) => {
    const v = c.years[year];
    return v && v[1] >= MIN_DAYS ? { city, state: c.state || "—", mean: v[0], days: v[1], poor: v[2] * 100, severe: v[3] * 100, good: v[4] * 100, poorDays: Math.round(v[2] * v[1]) } : null;
  }).filter(Boolean) as any[];
}

function Ranking({ d, pal }: any) {
  const years = yearsOf(d).filter((y) => y < 2026);
  const [year, setYear] = useState(String(years.at(-1)));
  const rows = cityYear(d, +year).sort((a, b) => b.mean - a.mean);
  const worst = rows.slice(0, 15), best = rows.slice(-15).reverse();
  const share = rows.filter((r) => r.mean > 200).length;
  return <>
    <div className="controls"><Select label="Year" value={year} onChange={setYear} options={years.map(String)} /></div>
    <div className="grid g4">
      <Stat l="Cities with enough data" v={rows.length} />
      <Stat l="Most polluted (annual mean AQI)" v={rows[0]?.city} sub={`${fmt(rows[0]?.mean, 0)} · ${aqiStatus(rows[0]?.mean).label}`} />
      <Stat l="Cleanest" v={rows.at(-1)?.city} sub={`${fmt(rows.at(-1)?.mean, 0)} · ${aqiStatus(rows.at(-1)?.mean ?? 0).label}`} />
      <Stat l="Cities averaging 'Poor' or worse" v={share} sub="annual mean AQI > 200" />
    </div>
    <div className="grid g2">
      {[["Most polluted 15", worst, pal["series-8"]], ["Cleanest 15", best, pal["series-3"]]].map(([t, data, color]: any) => (
        <div className="card" key={t}>
          <h2>{t}: mean AQI, {year}</h2>
          <ResponsiveContainer width="100%" height={460}>
            <BarChart data={data} layout="vertical" margin={{ left: 8, right: 20 }}>
              <CartesianGrid horizontal={false} stroke={pal.grid} />
              <XAxis type="number" {...axis(pal)} domain={[0, "auto"]} />
              <YAxis type="category" dataKey="city" width={110} {...axis(pal)} />
              <Tooltip cursor={{ fill: pal.grid }} content={<Tip render={(p: any) => { const r = p[0].payload; return <><b>{r.city}</b>, {r.state}<br />Mean AQI {fmt(r.mean, 0)} ({aqiStatus(r.mean).label})<br />{fmt(r.poor, 0)}% days Poor or worse · {fmt(r.good, 0)}% Good</>; }} />} />
              <Bar dataKey="mean" name="Mean AQI" fill={color} radius={[0, 4, 4, 0]} barSize={18} />
            </BarChart>
          </ResponsiveContainer>
        </div>))}
    </div>
    <div className="card"><h2>All cities, {year}</h2>
      <DataTable rows={rows} initialSort={["mean", -1]} cols={[
        { key: "city", label: "City" }, { key: "state", label: "State" },
        { key: "mean", label: "Mean AQI", num: true, render: (r: any) => <>{fmt(r.mean, 0)} <span className={`badge ${aqiStatus(r.mean).cls}`}>{aqiStatus(r.mean).icon} {aqiStatus(r.mean).label}</span></> },
        { key: "poor", label: "% days Poor+", num: true, render: (r: any) => fmt(r.poor, 0) },
        { key: "severe", label: "% days Severe", num: true, render: (r: any) => fmt(r.severe, 1) },
        { key: "good", label: "% days Good", num: true, render: (r: any) => fmt(r.good, 0) },
        { key: "days", label: "Days reported", num: true },
      ]} />
    </div>
  </>;
}

function Inequality({ d, pal }: any) {
  const years = yearsOf(d).filter((y) => y >= 2016 && y < 2026);
  const [year, setYear] = useState(String(years.at(-1)));
  const trend = years.map((y) => {
    const rows = cityYear(d, y);
    const igp = rows.filter((r) => IGP.has(r.state)), rest = rows.filter((r) => !IGP.has(r.state));
    return { year: y, gini: +gini(rows.map((r) => r.poorDays)).toFixed(3), igp: Math.round(mean(igp.map((r) => r.mean))), rest: Math.round(mean(rest.map((r) => r.mean))), n: rows.length };
  });
  const rows = cityYear(d, +year);
  const lz = lorenz(rows.map((r) => r.poorDays)).map((p) => ({ p: +(p.p * 100).toFixed(1), l: +(p.l * 100).toFixed(1), eq: +(p.p * 100).toFixed(1) }));
  const sorted = [...rows].sort((a, b) => b.poorDays - a.poorDays);
  const totPoor = sorted.reduce((s, r) => s + r.poorDays, 0);
  const top10 = Math.ceil(sorted.length * 0.1);
  const top10Share = totPoor ? sorted.slice(0, top10).reduce((s, r) => s + r.poorDays, 0) / totPoor * 100 : NaN;
  return <>
    <div className="controls"><Select label="Lorenz year" value={year} onChange={setYear} options={years.map(String)} /></div>
    <div className="grid g4">
      <Stat l={`Share of all 'Poor+' days in the top 10% of cities (${year})`} v={`${fmt(top10Share, 0)}%`} sub={`${top10} of ${sorted.length} cities`} />
      <Stat l={`Gini of Poor+ days across cities (${year})`} v={fmt(trend.find((t) => t.year === +year)?.gini, 2)} sub="0 = spread evenly · 1 = all in one city" />
      <Stat l={`Indo-Gangetic plain mean AQI (${year})`} v={fmt(trend.find((t) => t.year === +year)?.igp, 0)} sub="Punjab, Haryana, Delhi, Chandigarh, UP, Bihar" />
      <Stat l={`Rest of India mean AQI (${year})`} v={fmt(trend.find((t) => t.year === +year)?.rest, 0)} />
    </div>
    <div className="grid g2">
      <div className="card"><h2>Who gets the bad-air days? Lorenz curve, {year}</h2>
        <div className="small muted">Cities sorted from fewest to most days with AQI {">"} 200. The further the curve sags below the diagonal, the more concentrated the bad air.</div>
        <ResponsiveContainer width="100%" height={300}>
          <LineChart data={lz} margin={{ right: 12 }}>
            <CartesianGrid stroke={pal.grid} />
            <XAxis dataKey="p" type="number" domain={[0, 100]} unit="%" {...axis(pal)} />
            <YAxis domain={[0, 100]} unit="%" {...axis(pal)} width={44} />
            <Tooltip content={<Tip render={(p: any) => <>Bottom {p[0].payload.p}% of cities have<br /><b>{p[0].payload.l}%</b> of all Poor+ days</>} />} />
            <Line dataKey="eq" stroke={pal["text-secondary"]} strokeDasharray="4 4" dot={false} strokeWidth={1} name="Perfect equality" isAnimationActive={false} />
            <Line dataKey="l" stroke={pal["series-1"]} strokeWidth={2} dot={false} name="Lorenz curve" isAnimationActive={false} />
          </LineChart>
        </ResponsiveContainer>
        <Legend items={[{ label: "Lorenz curve", color: pal["series-1"] }, { label: "Perfect equality", color: pal["text-secondary"], dash: true }]} />
      </div>
      <div className="card"><h2>North-plain gap: mean AQI by year</h2>
        <div className="small muted">Mean of city annual means. The set of monitored cities grows each year (from {trend[0]?.n} to {trend.at(-1)?.n}).</div>
        <ResponsiveContainer width="100%" height={300}>
          <LineChart data={trend} margin={{ right: 12 }}>
            <CartesianGrid vertical={false} stroke={pal.grid} />
            <XAxis dataKey="year" {...axis(pal)} />
            <YAxis {...axis(pal)} width={44} domain={[0, "auto"]} />
            <Tooltip content={<Tip />} />
            <Line dataKey="igp" name="Indo-Gangetic plain" stroke={pal["series-2"]} strokeWidth={2} dot={{ r: 4 }} isAnimationActive={false} />
            <Line dataKey="rest" name="Rest of India" stroke={pal["series-1"]} strokeWidth={2} dot={{ r: 4 }} isAnimationActive={false} />
          </LineChart>
        </ResponsiveContainer>
        <Legend items={[{ label: "Indo-Gangetic plain", color: pal["series-2"] }, { label: "Rest of India", color: pal["series-1"] }]} />
      </div>
    </div>
    <div className="card"><h2>Yearly inequality table</h2>
      <DataTable rows={trend} initialSort={["year", -1]} cols={[
        { key: "year", label: "Year" }, { key: "n", label: "Cities", num: true },
        { key: "gini", label: "Gini (Poor+ days)", num: true }, { key: "igp", label: "IGP mean AQI", num: true }, { key: "rest", label: "Rest mean AQI", num: true },
      ]} />
    </div>
  </>;
}

function Diwali({ d, pal }: any) {
  const dw = useJson<Record<string, Record<string, (number | null)[]>>>("/data/aqi_diwali.json");
  const [city, setCity] = useState("Delhi");
  const [year, setYear] = useState("2025");
  const table = useMemo(() => {
    if (!dw.data) return [];
    return Object.entries(dw.data).map(([c, ys]) => {
      const ups = Object.values(ys).map((a) => {
        const pre = a.slice(0, 7).filter((v): v is number => v !== null), post = a.slice(14, 17).filter((v): v is number => v !== null);
        return pre.length >= 4 && post.length >= 2 ? (mean(post) - mean(pre)) / mean(pre) * 100 : null;
      }).filter((v): v is number => v !== null);
      return { city: c, state: d.cities[c]?.state || "—", years: ups.length, uplift: ups.length ? mean(ups) : null, ups };
    }).filter((r) => r.years >= 3);
  }, [dw.data, d]);
  if (dw.loading) return <Loading what="Diwali windows" />;
  if (!dw.data) return <ErrorBox error={dw.error || "no data"} />;
  const cities = Object.keys(dw.data).filter((c) => Object.keys(dw.data![c]).length >= 3).sort();
  const ys = Object.keys(dw.data[city] || {});
  const avg = Array.from({ length: 29 }, (_, i) => {
    const v = Object.values(dw.data![city] || {}).map((a) => a[i]).filter((x): x is number => x !== null);
    return v.length ? Math.round(mean(v)) : null;
  });
  const data = avg.map((v, i) => ({ day: i - 14, avg: v, sel: dw.data![city]?.[year]?.[i] ?? null }));
  const row = table.find((r) => r.city === city);
  const nPos = table.filter((r) => (r.uplift ?? 0) > 0).length;
  return <>
    <div className="controls">
      <Select label="City" value={city} onChange={setCity} options={cities} />
      <Select label="Highlight year" value={ys.includes(year) ? year : ys.at(-1) || ""} onChange={setYear} options={ys} />
    </div>
    <div className="grid g4">
      <Stat l={`${city}: avg AQI change, Diwali to +2 days vs the week before last`} v={row?.uplift != null ? `${row.uplift > 0 ? "+" : ""}${fmt(row.uplift, 0)}%` : "—"} sub={`over ${row?.years ?? 0} years`} />
      <Stat l="Cities where AQI rises after Diwali on average" v={`${nPos} / ${table.length}`} />
      <Stat l={`Diwali ${year}`} v={d.diwali[year] || "—"} />
    </div>
    <div className="card"><h2>{city}: AQI around Diwali (day 0)</h2>
      <div className="small muted">Comparing days 0 to +2 with days −14 to −8 avoids the build-up week. Air also worsens through Oct–Nov regardless (crop burning, cooler and calmer air), so part of this rise is seasonal.</div>
      <ResponsiveContainer width="100%" height={300}>
        <LineChart data={data} margin={{ right: 12 }}>
          <CartesianGrid vertical={false} stroke={pal.grid} />
          <XAxis dataKey="day" {...axis(pal)} />
          <YAxis {...axis(pal)} width={44} domain={[0, "auto"]} />
          <ReferenceLine x={0} stroke={pal["text-secondary"]} strokeDasharray="3 3" label={{ value: "Diwali", fill: pal["text-secondary"], fontSize: 12, position: "insideTopRight" }} />
          <Tooltip content={<Tip render={(p: any, l: any) => <><b>Day {l}</b>{p.map((x: any) => <div key={x.name}>{x.name}: <b>{x.value ?? "—"}</b></div>)}</>} />} />
          <Line dataKey="avg" name={`Average of ${ys.length} years`} stroke={pal["series-1"]} strokeWidth={2} dot={false} connectNulls isAnimationActive={false} />
          <Line dataKey="sel" name={`Diwali ${year}`} stroke={pal["series-2"]} strokeWidth={2} dot={false} connectNulls isAnimationActive={false} />
        </LineChart>
      </ResponsiveContainer>
      <Legend items={[{ label: `Average of ${ys.length} years`, color: pal["series-1"] }, { label: `Diwali ${year}`, color: pal["series-2"] }]} />
    </div>
    <div className="card"><h2>Diwali effect by city</h2>
      <DataTable rows={table} initialSort={["uplift", -1]} cols={[
        { key: "city", label: "City" }, { key: "state", label: "State" },
        { key: "uplift", label: "Avg change %", num: true, render: (r: any) => fmt(r.uplift, 0) },
        { key: "years", label: "Years", num: true },
        { key: "ups", label: "Per year %", render: (r: any) => r.ups.map((u: number) => fmt(u, 0)).join(", ") },
      ]} />
    </div>
  </>;
}

function Season({ d, pal }: any) {
  const [picks, setPicks] = useState(["Delhi", "Lucknow", "Bengaluru"]);
  const yrs = [2019, 2020, 2021, 2022, 2023, 2024, 2025];
  const clim = (c: string) => MONTHS.map((_, m) => {
    const v = yrs.map((y) => d.cities[c]?.months?.[y]?.[m]).filter((x: any) => Number.isFinite(x));
    return v.length >= 3 ? Math.round(mean(v)) : null;
  });
  const cities = Object.keys(d.cities).filter((c) => clim(c).every((v) => v !== null)).sort();
  const data = MONTHS.map((m, i) => Object.fromEntries([["month", m], ...picks.map((c) => [c, clim(c)[i]])]));
  const table = cities.map((c) => {
    const cl = clim(c) as number[];
    return { city: c, state: d.cities[c].state || "—", igp: IGP.has(d.cities[c].state), sep: cl[8], nov: cl[10], ratio: cl[10] / cl[8], jul: cl[6] };
  });
  const igpR = mean(table.filter((r) => r.igp).map((r) => r.ratio)), restR = mean(table.filter((r) => !r.igp).map((r) => r.ratio));
  return <>
    <div className="controls">
      {picks.map((p, i) => <Select key={i} label={`City ${i + 1}`} value={p} onChange={(v) => setPicks(picks.map((x, j) => (j === i ? v : x)))} options={cities} />)}
    </div>
    <div className="grid g4">
      <Stat l="Nov ÷ Sep AQI: Indo-Gangetic plain" v={`${fmt(igpR, 1)}×`} sub="the crop-burning and winter-inversion jump" />
      <Stat l="Nov ÷ Sep AQI: rest of India" v={`${fmt(restR, 1)}×`} />
      <Stat l="Cities with a full monthly profile" v={table.length} sub="2019–2025 average" />
    </div>
    <div className="card"><h2>Monthly AQI profile (2019–2025 average)</h2>
      <ResponsiveContainer width="100%" height={300}>
        <LineChart data={data} margin={{ right: 12 }}>
          <CartesianGrid vertical={false} stroke={pal.grid} />
          <XAxis dataKey="month" {...axis(pal)} />
          <YAxis {...axis(pal)} width={44} domain={[0, "auto"]} />
          <Tooltip content={<Tip />} />
          {picks.map((c, i) => <Line key={c + i} dataKey={c} name={c} stroke={pal.series[i]} strokeWidth={2} dot={{ r: 4 }} isAnimationActive={false} />)}
        </LineChart>
      </ResponsiveContainer>
      <Legend items={picks.map((c, i) => ({ label: c, color: pal.series[i] }))} />
    </div>
    <div className="card"><h2>Post-monsoon spike by city</h2>
      <DataTable rows={table} initialSort={["ratio", -1]} cols={[
        { key: "city", label: "City" }, { key: "state", label: "State" },
        { key: "igp", label: "Indo-Gangetic?", render: (r: any) => (r.igp ? "Yes" : "") },
        { key: "jul", label: "Jul AQI", num: true }, { key: "sep", label: "Sep AQI", num: true }, { key: "nov", label: "Nov AQI", num: true },
        { key: "ratio", label: "Nov ÷ Sep", num: true, render: (r: any) => fmt(r.ratio, 2) },
      ]} />
    </div>
  </>;
}

const HEALTH = [
  ["prevalence_of_symptoms_of_acute_respiratory_infection_in_the_2_weeks_preceding_the_survey", "Children with ARI symptoms (%)"],
  ["children_age_6_59_months_who_are_anaemic", "Children 6–59 months anaemic (%)"],
  ["all_women_age_15_49_years_who_are_anaemic", "Women 15–49 anaemic (%)"],
  ["children_under_5_years_who_are_stunted", "Children under 5 stunted (%)"],
  ["households_using_clean_fuel_for_cooking", "Households using clean cooking fuel (%)"],
];

function Health({ d, pal }: any) {
  const nf = useJson<any>("/data/nfhs_states.json");
  const [ind, setInd] = useState(HEALTH[0][0]);
  if (!nf.data) return nf.error ? <ErrorBox error={nf.error} /> : <Loading what="NFHS-5" />;
  const byState: Record<string, number[]> = {};
  for (const c of Object.values(d.cities) as City[]) {
    if (!c.state) continue;
    const v = [2019, 2020, 2021].map((y) => c.years[y]).filter((x) => x && x[1] >= 150).map((x) => x![0]);
    if (v.length) (byState[c.state] ||= []).push(mean(v));
  }
  const pts = Object.entries(byState).map(([s, v]) => ({ state: s, aqi: Math.round(mean(v)), cities: v.length, y: nf.data.states[s]?.[ind]?.[0] }))
    .filter((p) => Number.isFinite(p.y));
  const { r, n } = pearson(pts.map((p) => p.aqi), pts.map((p) => p.y));
  const fit = linfit(pts.map((p) => p.aqi), pts.map((p) => p.y));
  const xs = pts.map((p) => p.aqi);
  const line = [Math.min(...xs), Math.max(...xs)].map((x) => ({ aqi: x, y: +(fit.a + fit.b * x).toFixed(1) }));
  const label = HEALTH.find((h) => h[0] === ind)![1];
  return <>
    <div className="controls"><Select label="Health / household indicator (NFHS-5, 2019–21)" value={ind} onChange={setInd} options={HEALTH as any} /></div>
    <div className="grid g4">
      <Stat l="Correlation across states (Pearson r)" v={fmt(r, 2)} sub={`${n} states with monitored cities`} />
      <Stat l="Slope" v={`${fmt(fit.b * 50, 2)} pts`} sub="change in indicator per +50 AQI" />
    </div>
    <div className="card"><h2>State mean AQI (2019–21) vs {label}</h2>
      <div className="small muted">Each dot is a state: the average of its monitored cities during the NFHS-5 fieldwork years. Correlation is not causation. Poverty, cooking fuel and climate move together with air pollution, and city monitors don't represent rural areas.</div>
      <ResponsiveContainer width="100%" height={340}>
        <ScatterChart margin={{ right: 16, bottom: 8 }}>
          <CartesianGrid stroke={pal.grid} />
          <XAxis dataKey="aqi" type="number" name="Mean AQI" domain={["auto", "auto"]} {...axis(pal)} label={{ value: "Mean AQI", position: "insideBottomRight", offset: -4, fill: pal["text-secondary"], fontSize: 12 }} />
          <YAxis dataKey="y" type="number" name={label} domain={["auto", "auto"]} {...axis(pal)} width={44} />
          <ZAxis range={[70, 70]} />
          <Tooltip content={<Tip render={(p: any) => { const x = p[0].payload; return x.state ? <><b>{x.state}</b><br />Mean AQI {x.aqi} ({x.cities} cities)<br />{label}: <b>{x.y}</b></> : null; }} />} />
          <Scatter data={pts} fill={pal["series-1"]} stroke={pal["surface-1"]} strokeWidth={2} isAnimationActive={false} />
          <Scatter data={line} line={{ stroke: pal["series-2"], strokeWidth: 2 }} shape={() => <g />} legendType="none" isAnimationActive={false} />
        </ScatterChart>
      </ResponsiveContainer>
      <Legend items={[{ label: "State", color: pal["series-1"] }, { label: "Least-squares fit", color: pal["series-2"] }]} />
    </div>
    <div className="card"><DataTable rows={pts} initialSort={["aqi", -1]} cols={[
      { key: "state", label: "State" }, { key: "aqi", label: "Mean AQI 2019–21", num: true }, { key: "cities", label: "Cities", num: true }, { key: "y", label: label, num: true },
    ]} /></div>
  </>;
}

function Live({ pal }: any) {
  const [state, setState] = useState("");
  const live = useJson<any>(`/api/aqi-live${state ? `?state=${encodeURIComponent(state)}` : ""}`);
  const st: any[] = live.data?.ok ? live.data.stations : [];
  const states = [...new Set(st.map((s) => s.state))].sort();
  const worst = [...st].filter((s) => Number.isFinite(s.p["PM2.5"])).sort((a, b) => b.p["PM2.5"] - a.p["PM2.5"]).slice(0, 15).map((s) => ({ ...s, label: String(s.station).split(",")[0].replace(/ - [A-Z]+$/, "").slice(0, 22), pm: s.p["PM2.5"] }));
  return <>
    <div className="controls"><Select label="State" value={state} onChange={setState} options={[["", "All states"], ...states.map((s) => [s, s] as [string, string])]} /></div>
    {live.data?.sampleKey && <div className="notice">Using the public sample key (10 records per request). Set <code>DATA_GOV_IN_API_KEY</code> on Vercel for all ~500 stations.</div>}
    {live.loading && <Loading what="live CPCB readings" />}
    {st.length > 0 && worst.length === 0 && <div className="notice">Stations loaded, but none reported a PM2.5 value in this update.</div>}
    {(live.error || live.data?.ok === false) && <ErrorBox error={live.error || live.data.error} hint={live.data?.hint} />}
    {st.length > 0 && <>
      <div className="card"><h2>Highest PM2.5 right now</h2>
        <div className="small muted">Average reading per station as reported in CPCB's real-time feed. Tap a bar for the city and update time.</div>
        <ResponsiveContainer width="100%" height={Math.max(200, worst.length * 26 + 40)}>
          <BarChart data={worst} layout="vertical" margin={{ left: 8, right: 20 }}>
            <CartesianGrid horizontal={false} stroke={pal.grid} />
            <XAxis type="number" {...axis(pal)} />
            <YAxis type="category" dataKey="label" width={130} interval={0} {...axis(pal)} tick={{ fill: pal["text-secondary"], fontSize: 11 }} />
            <Tooltip cursor={{ fill: pal.grid }} content={<Tip render={(p: any) => { const s = p[0].payload; return <><b>{s.station}</b><br />{s.city}, {s.state}<br />PM2.5 {s.pm} · updated {s.updated}</>; }} />} />
            <Bar dataKey="pm" name="PM2.5" fill={pal["series-8"]} radius={[0, 4, 4, 0]} barSize={16} />
          </BarChart>
        </ResponsiveContainer>
      </div>
      <div className="card"><DataTable rows={st} initialSort={["pm25", -1]} cols={[
        { key: "station", label: "Station" }, { key: "city", label: "City" }, { key: "state", label: "State" },
        ...["PM2.5", "PM10", "NO2", "SO2", "CO", "OZONE"].map((k) => ({ key: k === "PM2.5" ? "pm25" : k, label: k, num: true, value: (r: any) => r.p[k], render: (r: any) => fmt(r.p[k], 0) })),
        { key: "updated", label: "Updated" },
      ]} /></div>
    </>}
  </>;
}
