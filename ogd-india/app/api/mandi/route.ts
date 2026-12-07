import { ogdAll, RESOURCES, apiKey, errorJson } from "@/lib/ogd";
import { pickNum, isoDate } from "@/lib/ogd-core.mjs";

export const revalidate = 1800;

// GET /api/mandi?state=Karnataka[&commodity=Tomato]
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const state = q.get("state") || "";
  const commodity = q.get("commodity") || "";
  try {
    const { records, total } = await ogdAll(RESOURCES.mandiToday, { state, commodity }, 6000, 1800);
    const rows = records.map((r) => ({
      state: r.state, district: r.district, market: r.market, commodity: r.commodity,
      variety: r.variety, grade: r.grade, date: isoDate(r.arrivaldate),
      min: pickNum(r, "minprice"), max: pickNum(r, "maxprice"), modal: pickNum(r, "modalprice"),
    })).filter((r) => r.modal !== null);
    return Response.json({ ok: true, sampleKey: apiKey().sample, total, fetchedAt: new Date().toISOString(), rows });
  } catch (e) {
    return errorJson(e);
  }
}
