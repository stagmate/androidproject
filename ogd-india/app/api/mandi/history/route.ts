import { ogdFiltered, RESOURCES, apiKey, errorJson } from "@/lib/ogd";
import { normRecord, pickNum, isoDate } from "@/lib/ogd-core.mjs";

export const revalidate = 21600;

// GET /api/mandi/history?state=Karnataka&commodity=Tomato[&market=Kolar]
// Daily modal prices from the "Variety-wise Daily Market Prices" resource (most recent ~2000 rows).
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const filters: Record<string, string> = {
    State: q.get("state") || "", Commodity: q.get("commodity") || "", Market: q.get("market") || "",
  };
  try {
    const limit = apiKey().sample ? 10 : 1000;
    const head = await ogdFiltered(RESOURCES.mandiHistory, filters, { limit: 1, offset: 0 }, 21600);
    const total = head.total;
    const offsets = [Math.max(0, total - limit), Math.max(0, total - 2 * limit)].filter((v, i, a) => a.indexOf(v) === i);
    const pages = await Promise.all(offsets.map((o) => ogdFiltered(RESOURCES.mandiHistory, filters, { limit, offset: o }, 21600)));
    const byDate = new Map<string, number[]>();
    for (const p of pages) for (const raw of p.records) {
      const r = normRecord(raw);
      const d = isoDate(r.arrivaldate);
      const v = pickNum(r, "modalprice");
      if (!d || v === null) continue;
      if (!byDate.has(d)) byDate.set(d, []);
      byDate.get(d)!.push(v);
    }
    const series = [...byDate.entries()].sort(([a], [b]) => a.localeCompare(b)).slice(-90)
      .map(([date, v]) => ({ date, modal: Math.round(v.sort((a, b) => a - b)[Math.floor(v.length / 2)]), n: v.length }));
    return Response.json({ ok: true, sampleKey: apiKey().sample, total, series });
  } catch (e) {
    return errorJson(e);
  }
}
