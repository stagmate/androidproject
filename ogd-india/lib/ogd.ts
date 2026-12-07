// Server-side client for the data.gov.in (OGD Platform India) resource API.
import { normRecord } from "./ogd-core.mjs";

export const OGD_BASE = "https://api.data.gov.in/resource/";
// Public sample key published on data.gov.in: returns at most 10 records per call.
const SAMPLE_KEY = "579b464db66ec23bdd000001cdd3946e44ce4aad7209ff7b23ac571b";

export const RESOURCES = {
  mandiToday: process.env.MANDI_RESOURCE_ID || "9ef84268-d588-465a-a308-a864a43d0070",
  mandiHistory: process.env.MANDI_HISTORY_RESOURCE_ID || "35985678-0d79-46b4-9ed6-6f13308a1d24",
  aqiLive: process.env.AQI_RESOURCE_ID || "3b01bcb8-0b14-4abf-b6f2-c1bfd384ba69",
};

export function apiKey() {
  const k = process.env.DATA_GOV_IN_API_KEY;
  return { key: k || SAMPLE_KEY, sample: !k };
}

export type OgdPage = { records: Record<string, any>[]; total: number };

export async function ogdFetch(
  resource: string,
  params: Record<string, string | number> = {},
  revalidate = 1800,
): Promise<OgdPage> {
  const { key } = apiKey();
  const u = new URL(OGD_BASE + resource);
  u.searchParams.set("api-key", key);
  u.searchParams.set("format", "json");
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, String(v));
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 20000);
  try {
    const r = await fetch(u, { signal: ctrl.signal, next: { revalidate } } as RequestInit);
    const text = await r.text();
    if (!r.ok) throw new Error(`data.gov.in HTTP ${r.status}: ${text.slice(0, 200)}`);
    let j: any;
    try { j = JSON.parse(text); } catch { throw new Error(`data.gov.in returned non-JSON: ${text.slice(0, 120)}`); }
    if (j.status === "error" || j.error) throw new Error(`data.gov.in: ${j.message || j.error}`);
    return { records: (j.records || []).map(normRecord), total: Number(j.total ?? j.count ?? 0) };
  } finally {
    clearTimeout(t);
  }
}

/** Fetch with a filter, trying the ".keyword" form first (newer OGD indices) then the plain form. */
export async function ogdFiltered(
  resource: string,
  filters: Record<string, string>,
  extra: Record<string, string | number> = {},
  revalidate?: number,
) {
  const build = (suffix: string) =>
    Object.fromEntries(Object.entries(filters).filter(([, v]) => v).map(([k, v]) => [`filters[${k}${suffix}]`, v]));
  const first = await ogdFetch(resource, { ...build(".keyword"), ...extra }, revalidate);
  if (first.records.length || !Object.keys(filters).length) return first;
  return ogdFetch(resource, { ...build(""), ...extra }, revalidate);
}

/** Page through a filtered query up to maxRecords. */
export async function ogdAll(
  resource: string,
  filters: Record<string, string>,
  maxRecords = 5000,
  revalidate?: number,
) {
  const limit = apiKey().sample ? 10 : 1000;
  const first = await ogdFiltered(resource, filters, { limit, offset: 0 }, revalidate);
  const out = [...first.records];
  const total = Math.min(first.total || out.length, maxRecords);
  const offsets: number[] = [];
  for (let o = limit; o < total && !apiKey().sample; o += limit) offsets.push(o);
  const pages = await Promise.all(offsets.map((o) => ogdFiltered(resource, filters, { limit, offset: o }, revalidate)));
  for (const p of pages) out.push(...p.records);
  return { records: out, total: first.total };
}

export function errorJson(e: unknown) {
  const msg = e instanceof Error ? e.message : String(e);
  return Response.json(
    {
      ok: false,
      error: msg,
      hint: apiKey().sample
        ? "No DATA_GOV_IN_API_KEY is set, so the public sample key is used (max 10 records). Register at data.gov.in and set the key in Vercel project settings."
        : "data.gov.in may be down or the resource ID may have changed; check the dataset page.",
    },
    { status: 502 },
  );
}
