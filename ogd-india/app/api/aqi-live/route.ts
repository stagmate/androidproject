import { ogdAll, RESOURCES, apiKey, errorJson } from "@/lib/ogd";
import { pickNum } from "@/lib/ogd-core.mjs";

export const revalidate = 900;

// GET /api/aqi-live[?state=Delhi]  -> station-level pollutant averages from CPCB via data.gov.in
export async function GET(req: Request) {
  const state = new URL(req.url).searchParams.get("state") || "";
  try {
    const { records } = await ogdAll(RESOURCES.aqiLive, { state }, 4000, 900);
    const stations = new Map<string, any>();
    for (const r of records) {
      const k = `${r.city}|${r.station}`;
      if (!stations.has(k)) stations.set(k, { state: r.state, city: r.city, station: r.station, updated: r.lastupdate, lat: pickNum(r, "latitude"), lon: pickNum(r, "longitude"), p: {} });
      const id = String(r.pollutantid || "").toUpperCase();
      // Field names vary between versions of this resource (pollutant_avg vs avg_value).
      const avgKey = ["pollutantavg", "avgvalue"].find((f) => f in r) ?? Object.keys(r).find((f) => f.includes("avg"));
      stations.get(k).p[id] = avgKey ? pickNum(r, avgKey) : null;
    }
    return Response.json({ ok: true, sampleKey: apiKey().sample, stations: [...stations.values()] });
  } catch (e) {
    return errorJson(e);
  }
}
