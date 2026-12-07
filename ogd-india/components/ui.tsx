"use client";
import React, { useMemo, useState } from "react";

export function Stat({ v, l, sub }: { v: React.ReactNode; l: string; sub?: React.ReactNode }) {
  return <div className="card stat"><div className="l">{l}</div><div className="v">{v}</div>{sub && <div className="small muted">{sub}</div>}</div>;
}

export function Tip({ active, payload, label, render }: any) {
  if (!active || !payload?.length) return null;
  return <div className="chart-tip">{render ? render(payload, label) : (
    <>
      {label !== undefined && <div><b>{label}</b></div>}
      {payload.map((p: any) => (
        <div key={p.dataKey + p.name}><i style={{ display: "inline-block", width: 8, height: 8, borderRadius: 2, background: p.color || p.stroke || p.fill, marginRight: 6 }} />{p.name}: <b>{typeof p.value === "number" ? p.value.toLocaleString("en-IN", { maximumFractionDigits: 1 }) : p.value}</b></div>
      ))}
    </>)}</div>;
}

export function Legend({ items }: { items: { label: string; color: string; dash?: boolean }[] }) {
  return <div className="legend">{items.map((i) => (
    <span key={i.label}><i style={{ background: i.color, ...(i.dash ? { height: 2, width: 14, borderRadius: 0 } : {}) }} />{i.label}</span>
  ))}</div>;
}

export function Loading({ what = "data" }: { what?: string }) {
  return <div className="card muted">Loading {what}…</div>;
}

export function ErrorBox({ error, hint }: { error: string; hint?: string }) {
  return <div className="notice err"><b>Couldn't load data.</b> {error}{hint && <div className="small muted" style={{ marginTop: 4 }}>{hint}</div>}</div>;
}

type Col<T> = { key: string; label: string; num?: boolean; render?: (r: T) => React.ReactNode; value?: (r: T) => any };

/** Sortable table: every chart gets a table view. */
export function DataTable<T>({ rows, cols, initialSort, rowClass, max = 400 }: {
  rows: T[]; cols: Col<T>[]; initialSort?: [string, 1 | -1]; rowClass?: (r: T) => string | undefined; max?: number;
}) {
  const [sort, setSort] = useState<[string, 1 | -1] | undefined>(initialSort);
  const sorted = useMemo(() => {
    if (!sort) return rows;
    const c = cols.find((c) => c.key === sort[0]);
    const val = (r: T) => (c?.value ? c.value(r) : (r as any)[sort[0]]);
    return [...rows].sort((a, b) => {
      const x = val(a), y = val(b);
      if (x === y) return 0;
      if (x === null || x === undefined || Number.isNaN(x)) return 1;
      if (y === null || y === undefined || Number.isNaN(y)) return -1;
      return (x > y ? 1 : -1) * sort[1];
    });
  }, [rows, sort, cols]);
  return (
    <div className="scroll">
      <table>
        <thead><tr>{cols.map((c) => (
          <th key={c.key} className={c.num ? "num" : ""} style={{ cursor: "pointer" }}
            onClick={() => setSort(sort && sort[0] === c.key ? [c.key, (-sort[1]) as 1 | -1] : [c.key, c.num ? -1 : 1])}>
            {c.label}{sort?.[0] === c.key ? (sort[1] === 1 ? " ▲" : " ▼") : ""}
          </th>))}</tr></thead>
        <tbody>{sorted.slice(0, max).map((r, i) => (
          <tr key={i} className={rowClass?.(r)}>{cols.map((c) => (
            <td key={c.key} className={c.num ? "num" : ""}>{c.render ? c.render(r) : String((r as any)[c.key] ?? "—")}</td>
          ))}</tr>))}</tbody>
      </table>
    </div>
  );
}

export function Tabs<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: [T, string][] }) {
  return <div className="tabs" role="tablist">{options.map(([v, l]) => (
    <button key={v} role="tab" aria-selected={value === v} className={value === v ? "on" : ""} onClick={() => onChange(v)}>{l}</button>
  ))}</div>;
}

export function Select({ label, value, onChange, options, style }: {
  label: string; value: string; onChange: (v: string) => void; options: (string | [string, string])[]; style?: React.CSSProperties;
}) {
  return <label>{label}<select value={value} onChange={(e) => onChange(e.target.value)} style={style}>
    {options.map((o) => Array.isArray(o) ? <option key={o[0]} value={o[0]}>{o[1]}</option> : <option key={o} value={o}>{o}</option>)}
  </select></label>;
}

export function aqiStatus(v: number) {
  if (v <= 50) return { label: "Good", cls: "good", icon: "●" };
  if (v <= 100) return { label: "Satisfactory", cls: "good", icon: "●" };
  if (v <= 200) return { label: "Moderate", cls: "warning", icon: "▲" };
  if (v <= 300) return { label: "Poor", cls: "serious", icon: "▲" };
  if (v <= 400) return { label: "Very poor", cls: "critical", icon: "■" };
  return { label: "Severe", cls: "critical", icon: "■" };
}
