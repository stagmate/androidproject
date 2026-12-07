"use client";
import { useEffect, useMemo, useState } from "react";
import { Bar, BarChart, CartesianGrid, ComposedChart, Area, Line, ResponsiveContainer, Tooltip, XAxis, YAxis, Cell } from "recharts";
import { useJson, usePalette, useLocal, inr, fmt } from "@/components/hooks";
import { DataTable, ErrorBox, Legend, Loading, Select, Stat, Tip } from "@/components/ui";
import { districtIndex, haversineKm, ROAD_FACTOR } from "@/lib/geo.mjs";
import { holtForecast, lastValueAnomaly } from "@/lib/forecast.mjs";

const STATES = ["Andhra Pradesh", "Assam", "Bihar", "Chandigarh", "Chhattisgarh", "Delhi", "Goa", "Gujarat", "Haryana",
  "Himachal Pradesh", "Jammu and Kashmir", "Jharkhand", "Karnataka", "Kerala", "Madhya Pradesh", "Maharashtra", "Manipur",
  "Meghalaya", "Mizoram", "Nagaland", "Odisha", "Puducherry", "Punjab", "Rajasthan", "Sikkim", "Tamil Nadu", "Telangana",
  "Tripura", "Uttar Pradesh", "Uttarakhand", "West Bengal"];

type Row = { state: string; district: string; market: string; commodity: string; variety: string; date: string; min: number; max: number; modal: number };
type Centroid = { state: string; district: string; aliases: string[]; lat: number; lon: number };

const COMMON = ["Tomato", "Onion", "Potato", "Wheat", "Paddy(Dhan)(Common)", "Maize", "Cotton", "Soyabean", "Green Chilli", "Banana", "Brinjal", "Cabbage", "Cauliflower"];
const median = (a: number[]) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };

export default function Kisan() {
  const pal = usePalette();
  const [state, setState] = useLocal("kisan:state", "Karnataka");
  const [commodity, setCommodity] = useLocal("kisan:commodity", "Tomato");
  const [home, setHome] = useLocal<string>("kisan:home", "");
  const [rate, setRate] = useLocal("kisan:rate", 0.8);
  const [fixed, setFixed] = useLocal("kisan:fixed", 30);
  const [qty, setQty] = useLocal("kisan:qty", 10);
  const [variety, setVariety] = useState("All");
  const [market, setMarket] = useState("");

  useEffect(() => { if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {}); }, []);

  const cents = useJson<Centroid[]>("/data/district_centroids.json");
  const [want, setWant] = useState("");
  const live = useJson<any>(`/api/mandi?state=${encodeURIComponent(state)}${want ? `&commodity=${encodeURIComponent(want)}` : ""}`);
  const find = useMemo(() => (cents.data ? districtIndex(cents.data) : null), [cents.data]);

  const rows: Row[] = live.data?.ok ? live.data.rows : [];
  const commodities = useMemo(() => [...new Set([...rows.map((r) => r.commodity), ...COMMON])].sort(), [rows]);
  const cRows = rows.filter((r) => r.commodity === commodity);
  const varieties = ["All", ...new Set(cRows.map((r) => r.variety))];
  const vRows = variety === "All" ? cRows : cRows.filter((r) => r.variety === variety);

  // Home districts list = centroid districts in this state (Telangana falls under AP in the 2011 boundary file)
  const homeOptions = useMemo(() => {
    if (!cents.data) return [];
    const st = state === "Telangana" ? ["Telangana", "Andhra Pradesh"] : [state];
    return cents.data.filter((c) => st.includes(c.state)).map((c) => c.district).sort();
  }, [cents.data, state]);
  useEffect(() => { if (homeOptions.length && !homeOptions.includes(home)) setHome(homeOptions[0]); }, [homeOptions]); // eslint-disable-line
  useEffect(() => { if (live.data?.ok && !rows.some((r) => r.commodity === commodity) && want !== commodity) setWant(commodity); }, [live.data, state]); // eslint-disable-line
  useEffect(() => setWant(""), [state]);
  useEffect(() => setVariety("All"), [commodity, state]);

  const homePt = useMemo(() => {
    if (!cents.data) return null;
    return cents.data.find((c) => c.district === home && (c.state === state || state === "Telangana")) || null;
  }, [cents.data, home, state]);

  const markets = useMemo(() => {
    const by = new Map<string, Row[]>();
    for (const r of vRows) { const k = `${r.market}|${r.district}`; if (!by.has(k)) by.set(k, []); by.get(k)!.push(r); }
    return [...by.values()].map((g) => {
      const r = g[0];
      const pt = find?.(r.state, r.district);
      const km = pt && homePt ? Math.round(haversineKm(homePt, pt) * ROAD_FACTOR) : null;
      const modal = median(g.map((x) => x.modal));
      const transport = km === null ? null : km * rate + fixed;
      const net = transport === null ? null : modal - transport;
      return { market: r.market, district: r.district, date: g.map((x) => x.date).sort().at(-1)!, min: Math.min(...g.map((x) => x.min)), max: Math.max(...g.map((x) => x.max)), modal, km, transport, net, varieties: g.length };
    });
  }, [vRows, find, homePt, rate, fixed]);

  const ranked = [...markets].filter((m) => m.net !== null).sort((a, b) => b.net! - a.net!);
  const best = ranked[0];
  const nearest = [...markets].filter((m) => m.km !== null).sort((a, b) => a.km! - b.km!)[0];
  useEffect(() => { const pick = best?.market ?? markets[0]?.market; if (pick && !markets.some((m) => m.market === market)) setMarket(pick); }, [best?.market, markets.length]); // eslint-disable-line

  // History: API + locally stored daily snapshots (so the trend builds up even if the history API is unavailable)
  const hist = useJson<any>(market ? `/api/mandi/history?state=${encodeURIComponent(state)}&commodity=${encodeURIComponent(commodity)}&market=${encodeURIComponent(market)}` : null);
  const snapKey = `kisan:snap:${state}|${commodity}|${market}`;
  const [snaps, setSnaps] = useState<Record<string, number>>({});
  useEffect(() => {
    try { setSnaps(JSON.parse(localStorage.getItem(snapKey) || "{}")); } catch { setSnaps({}); }
  }, [snapKey]);
  useEffect(() => {
    const m = markets.find((x) => x.market === market);
    if (!m?.date) return;
    const next = { ...snaps, [m.date]: m.modal };
    if (snaps[m.date] !== m.modal) { setSnaps(next); try { localStorage.setItem(snapKey, JSON.stringify(next)); } catch {} }
  }, [markets, market]); // eslint-disable-line

  const series = useMemo(() => {
    const m = new Map<string, number>();
    for (const p of hist.data?.ok ? hist.data.series : []) m.set(p.date, p.modal);
    for (const [d, v] of Object.entries(snaps)) if (!m.has(d)) m.set(d, v);
    return [...m.entries()].sort(([a], [b]) => a.localeCompare(b)).slice(-60).map(([date, modal]) => ({ date, modal }));
  }, [hist.data, snaps]);

  const fc = series.length >= 5 ? holtForecast(series.map((s) => s.modal), 7) : null;
  const anomaly = lastValueAnomaly(series.map((s) => s.modal));
  const chartData = useMemo(() => {
    const out: any[] = series.map((s) => ({ date: s.date.slice(5), actual: s.modal }));
    if (fc && series.length) {
      const last = new Date(series.at(-1)!.date);
      out[out.length - 1].fc = series.at(-1)!.modal;
      out[out.length - 1].band = [series.at(-1)!.modal, series.at(-1)!.modal];
      fc.points.forEach((p: any) => {
        const d = new Date(last.getTime() + p.step * 86400000).toISOString().slice(5, 10);
        out.push({ date: d, fc: Math.round(p.value), band: [Math.round(p.lo), Math.round(p.hi)] });
      });
    }
    return out;
  }, [series, fc]);

  const locate = () => navigator.geolocation?.getCurrentPosition((pos) => {
    if (!cents.data) return;
    const me = { lat: pos.coords.latitude, lon: pos.coords.longitude };
    const c = [...cents.data].sort((a, b) => haversineKm(me, a) - haversineKm(me, b))[0];
    const st = c.state === "Andhra Pradesh" && state === "Telangana" ? "Telangana" : c.state;
    if (STATES.includes(st)) setState(st);
    setHome(c.district);
  });

  return (
    <>
      <h1>Kisan Price Advisor</h1>
      <p className="lede">Live wholesale prices from Agmarknet via the data.gov.in API. Pick your crop and home district to see which mandi pays the most
        after transport. Prices are ₹ per quintal. Distances are estimated from district centres × {ROAD_FACTOR} for roads, so treat them as approximate.</p>

      <div className="card controls">
        <Select label="State" value={state} onChange={setState} options={STATES} />
        <Select label="Crop" value={commodity} onChange={(v) => { setCommodity(v); setWant(rows.some((r) => r.commodity === v) ? want : v); }} options={commodities.length ? commodities : [commodity]} />
        <Select label="Variety" value={variety} onChange={setVariety} options={varieties} />
        <Select label="Your district" value={home} onChange={setHome} options={homeOptions.length ? homeOptions : [home]} />
        <label>&nbsp;<button onClick={locate}>📍 Use my location</button></label>
        <label>Transport ₹/quintal/km<input type="number" step="0.1" min="0" value={rate} onChange={(e) => setRate(+e.target.value)} style={{ width: 120 }} /></label>
        <label>Handling ₹/quintal<input type="number" min="0" value={fixed} onChange={(e) => setFixed(+e.target.value)} style={{ width: 110 }} /></label>
        <label>Quantity (quintals)<input type="number" min="1" value={qty} onChange={(e) => setQty(+e.target.value)} style={{ width: 110 }} /></label>
      </div>

      {live.data?.sampleKey && <div className="notice">This deployment is using data.gov.in's <b>public sample key</b>, which returns only 10 records per request, so most mandis are missing.
        Set <code>DATA_GOV_IN_API_KEY</code> in the Vercel project settings (free key from data.gov.in → My Account) to see every mandi.</div>}
      {live.data?.ok && live.data.source !== "today" && <div className="notice">Today's arrivals for {state} aren't posted yet, so this shows each mandi's <b>most recent reported price (last 7 days)</b> from the Agmarknet history dataset. Check the Date column.</div>}
      {live.loading && <Loading what="today's mandi prices" />}
      {(live.error || live.data?.ok === false) && <ErrorBox error={live.error || live.data.error} hint={live.data?.hint} />}

      {live.data?.ok && (cRows.length === 0 ? <div className="card muted">No arrivals reported for {commodity} in {state} today. Try another crop or state.</div> : <>
        <div className="grid g4">
          <Stat l="Best mandi (net of transport)" v={best ? best.market : "—"} sub={best ? `${inr(best.net)} /q net · ${fmt(best.km, 0)} km` : "Choose your district"} />
          <Stat l={`Extra vs nearest mandi on ${qty} q`} v={best && nearest ? inr((best.net! - nearest.net!) * qty) : "—"} sub={nearest ? `Nearest: ${nearest.market} (${fmt(nearest.km, 0)} km)` : ""} />
          <Stat l={`Median modal price in ${state}`} v={inr(median(markets.map((m) => m.modal)))} sub={`${markets.length} mandis reporting`} />
          <Stat l="Latest arrival date" v={markets.map((m) => m.date).sort().at(-1) || "—"} sub={`Fetched ${new Date(live.data.fetchedAt).toLocaleTimeString("en-IN")}`} />
        </div>

        <div className="grid g2">
          <div className="card">
            <h2>Net price after transport: top mandis</h2>
            <div className="small muted">₹/quintal = modal price − (km × rate + handling)</div>
            <ResponsiveContainer width="100%" height={Math.max(220, Math.min(15, ranked.length) * 28 + 40)}>
              <BarChart data={ranked.slice(0, 15)} layout="vertical" margin={{ left: 10, right: 24 }}>
                <CartesianGrid horizontal={false} stroke={pal.grid} />
                <XAxis type="number" tick={{ fill: pal["text-secondary"], fontSize: 12 }} stroke={pal.grid} />
                <YAxis type="category" dataKey="market" width={120} tick={{ fill: pal["text-secondary"], fontSize: 12 }} stroke={pal.grid} />
                <Tooltip cursor={{ fill: pal.grid }} content={<Tip render={(p: any) => {
                  const r = p[0].payload; return <><b>{r.market}</b> ({r.district})<br />Modal {inr(r.modal)} · transport {inr(r.transport)}<br />Net <b>{inr(r.net)}</b> · {fmt(r.km, 0)} km</>;
                }} />} />
                <Bar dataKey="net" name="Net ₹/q" radius={[0, 4, 4, 0]} barSize={16}>
                  {ranked.slice(0, 15).map((r) => <Cell key={r.market} fill={r === best ? pal.good : pal["series-1"]} />)}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
            <Legend items={[{ label: "Best net price", color: pal.good }, { label: "Other mandis", color: pal["series-1"] }]} />
          </div>

          <div className="card">
            <h2>Trend and 7-day forecast: {market || "—"}</h2>
            <div className="controls" style={{ marginBottom: 4 }}>
              <Select label="Mandi" value={market} onChange={setMarket} options={markets.map((m) => m.market).sort()} />
              {anomaly?.flagged && <span className="badge critical">▲ Unusual move today (robust z = {fmt(anomaly.z, 1)})</span>}
            </div>
            {series.length < 5 ? (
              <div className="muted small" style={{ padding: "20px 0" }}>
                {hist.loading ? "Loading price history…" : <>Only {series.length} day(s) of history so far. The forecast needs at least 5.
                {hist.data?.ok === false && <> The history API returned: <i>{hist.data.error}</i>.</>} This page saves a snapshot each day you open it, so the trend builds up over time.</>}
              </div>
            ) : (<>
              <ResponsiveContainer width="100%" height={280}>
                <ComposedChart data={chartData} margin={{ right: 12 }}>
                  <CartesianGrid vertical={false} stroke={pal.grid} />
                  <XAxis dataKey="date" tick={{ fill: pal["text-secondary"], fontSize: 12 }} stroke={pal.grid} minTickGap={24} />
                  <YAxis tick={{ fill: pal["text-secondary"], fontSize: 12 }} stroke={pal.grid} width={56} domain={["auto", "auto"]} />
                  <Tooltip content={<Tip render={(p: any, l: any) => {
                    const r = p[0].payload; return <><b>{l}</b><br />{r.actual !== undefined && <>Actual {inr(r.actual)}<br /></>}{r.fc !== undefined && r.actual === undefined && <>Forecast {inr(r.fc)} (80%: {inr(r.band[0])}–{inr(r.band[1])})</>}</>;
                  }} />} />
                  <Area dataKey="band" stroke="none" fill={pal["series-2"]} fillOpacity={0.15} name="80% band" isAnimationActive={false} />
                  <Line dataKey="actual" stroke={pal["series-1"]} strokeWidth={2} dot={false} name="Modal price" isAnimationActive={false} />
                  <Line dataKey="fc" stroke={pal["series-2"]} strokeWidth={2} strokeDasharray="5 4" dot={false} name="Forecast" isAnimationActive={false} />
                </ComposedChart>
              </ResponsiveContainer>
              <Legend items={[{ label: "Modal price (₹/q)", color: pal["series-1"] }, { label: "Forecast (Holt smoothing)", color: pal["series-2"] }]} />
              <div className="small muted">Forecast: Holt linear smoothing (α={fc?.alpha}, β={fc?.beta}) fitted to {series.length} days. Shaded band ≈ 80% interval. Mandi prices jump with arrivals and weather, so use this as a guide, not a promise.</div>
            </>)}
          </div>
        </div>

        <div className="card">
          <h2>All mandis: {commodity}{variety !== "All" ? ` (${variety})` : ""}</h2>
          <DataTable rows={markets} initialSort={["net", -1]} rowClass={(r) => (r === best ? "best" : undefined)} cols={[
            { key: "market", label: "Mandi", render: (r) => <>{r.market}{r === best && <> <span className="badge good">● Best</span></>}</> },
            { key: "district", label: "District" },
            { key: "min", label: "Min", num: true, render: (r) => inr(r.min) },
            { key: "modal", label: "Modal", num: true, render: (r) => inr(r.modal) },
            { key: "max", label: "Max", num: true, render: (r) => inr(r.max) },
            { key: "km", label: "≈ km", num: true, render: (r) => fmt(r.km, 0) },
            { key: "transport", label: "Transport", num: true, render: (r) => inr(r.transport) },
            { key: "net", label: "Net ₹/q", num: true, render: (r) => <b>{inr(r.net)}</b> },
            { key: "total", label: `Net for ${qty} q`, num: true, value: (r) => r.net, render: (r) => inr(r.net === null ? null : r.net * qty) },
            { key: "date", label: "Date" },
          ]} />
        </div>
      </>)}
      <p className="small muted">Tip: on Android, open this page in Chrome → ⋮ → <b>Add to Home screen</b> to install it as an app. Your settings stay on your phone.</p>
    </>
  );
}
