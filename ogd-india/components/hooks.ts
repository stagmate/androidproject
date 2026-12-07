"use client";
import { useEffect, useState } from "react";

const cache = new Map<string, Promise<any>>();

/** Fetch JSON once per URL (shared across components). */
export function useJson<T = any>(url: string | null) {
  const [state, setState] = useState<{ data?: T; error?: string; loading: boolean }>({ loading: !!url });
  useEffect(() => {
    if (!url) { setState({ loading: false }); return; }
    let live = true;
    setState((s) => ({ ...s, loading: true, error: undefined }));
    if (!cache.has(url)) {
      cache.set(url, fetch(url).then(async (r) => {
        const j = await r.json().catch(() => ({ ok: false, error: `HTTP ${r.status}` }));
        if (!r.ok && j?.ok !== false) throw new Error(`HTTP ${r.status}`);
        return j;
      }).catch((e) => { cache.delete(url); throw e; }));
    }
    cache.get(url)!.then((d) => live && setState({ data: d, loading: false }))
      .catch((e) => live && setState({ error: String(e.message || e), loading: false }));
    return () => { live = false; };
  }, [url]);
  return state;
}

const VARS = ["series-1", "series-2", "series-3", "series-4", "series-5", "series-6", "series-7", "series-8",
  "text-primary", "text-secondary", "grid", "surface-1", "border", "seq-100", "seq-250", "seq-400", "seq-550", "seq-700",
  "div-neg", "div-mid", "div-pos", "good", "warning", "serious", "critical", "accent"] as const;
export type Palette = Record<(typeof VARS)[number], string> & { series: string[] };

/** Resolved palette colours (re-read when the OS colour scheme changes). */
export function usePalette(): Palette {
  const read = (): Palette => {
    const out: any = {};
    if (typeof window === "undefined") VARS.forEach((v) => (out[v] = "#888"));
    else {
      const cs = getComputedStyle(document.documentElement);
      VARS.forEach((v) => (out[v] = cs.getPropertyValue(`--${v}`).trim() || "#888"));
    }
    out.series = [1, 2, 3, 4, 5, 6, 7, 8].map((i) => out[`series-${i}`]);
    return out;
  };
  const [p, setP] = useState<Palette>(read);
  useEffect(() => {
    setP(read());
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const on = () => setP(read());
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return p;
}

export function useLocal<T>(key: string, init: T) {
  const [v, setV] = useState<T>(init);
  useEffect(() => {
    try { const s = localStorage.getItem(key); if (s) setV(JSON.parse(s)); } catch {}
  }, [key]);
  const set = (x: T) => { setV(x); try { localStorage.setItem(key, JSON.stringify(x)); } catch {} };
  return [v, set] as const;
}

export const fmt = (v: number | null | undefined, d = 1) =>
  v === null || v === undefined || !Number.isFinite(v) ? "—" : v.toLocaleString("en-IN", { maximumFractionDigits: d, minimumFractionDigits: 0 });
export const inr = (v: number | null | undefined) =>
  v === null || v === undefined || !Number.isFinite(v) ? "—" : "₹" + Math.round(v).toLocaleString("en-IN");
