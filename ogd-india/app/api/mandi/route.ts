import { ogdAll, ogdFiltered, RESOURCES, apiKey, errorJson } from "@/lib/ogd";
import { pickNum, isoDate } from "@/lib/ogd-core.mjs";

export const revalidate = 1800;

const toRow = (r: Record<string, any>) => ({
  state: r.state, district: r.district, market: r.market, commodity: r.commodity,
  variety: r.variety, grade: r.grade, date: isoDate(r.arrivaldate),
  min: pickNum(r, "minprice"), max: pickNum(r, "maxprice"), modal: pickNum(r, "modalprice"),
});

/** Latest available prices per market/variety from the history resource (used before today's arrivals are posted). */
async function latestFromHistory(state: string, commodity: string) {
  const filters = { State: state, Commodity: commodity };
  const limit = apiKey().sample ? 10 : 1000;
  const head = await ogdFiltered(RESOURCES.mandiHistory, filters, { limit: 1, offset: 0 }, 3600);
  const offsets = [1, 2, 3].map((i) => Math.max(0, head.total - i * limit)).filter((v, i, a) => a.indexOf(v) === i);
  const pages = await Promise.all(offsets.map((o) => ogdFiltered(RESOURCES.mandiHistory, filters, { limit, offset: o }, 3600)));
  const rows = pages.flatMap((p) => p.records).map(toRow).filter((r) => r.modal !== null && r.date);
  const latest = new Map<string, ReturnType<typeof toRow>>();
  for (const r of rows) {
    const k = `${r.market}|${r.commodity}|${r.variety}|${r.grade}`;
    const cur = latest.get(k);
    if (!cur || r.date! > cur.date!) latest.set(k, r);
  }
  // keep only the last 7 days relative to the newest date seen
  const newest = [...latest.values()].map((r) => r.date!).sort().at(-1);
  const cutoff = newest ? new Date(new Date(newest).getTime() - 7 * 86400000).toISOString().slice(0, 10) : "";
  return [...latest.values()].filter((r) => r.date! >= cutoff);
}

// GET /api/mandi?state=Karnataka[&commodity=Tomato]
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const state = q.get("state") || "";
  const commodity = q.get("commodity") || "";
  try {
    const { records, total } = await ogdAll(RESOURCES.mandiToday, { state, commodity }, 6000, 1800);
    let rows = records.map(toRow).filter((r) => r.modal !== null);
    let source = "today";
    if (state && (!rows.length || (commodity && !rows.some((r) => r.commodity === commodity)))) {
      const hist = await latestFromHistory(state, commodity).catch(() => []);
      if (hist.length) { rows = [...rows, ...hist]; source = rows.length === hist.length ? "history" : "mixed"; }
    }
    return Response.json({ ok: true, sampleKey: apiKey().sample, total, source, fetchedAt: new Date().toISOString(), rows });
  } catch (e) {
    return errorJson(e);
  }
}
