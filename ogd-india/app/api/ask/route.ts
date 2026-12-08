import { NextRequest, NextResponse } from "next/server";
import { citedCards, getEngine } from "@/lib/ask/bundled.mjs";

// Deterministic answers from the bundled data: same question, same answer, so the CDN can cache them.
export async function GET(req: NextRequest) {
  const q = (req.nextUrl.searchParams.get("q") || "").trim().slice(0, 500);
  if (!q) return NextResponse.json({ error: "Ask a question with ?q=" }, { status: 400 });
  try {
    const r = getEngine().ask(q);
    return NextResponse.json({ ...r, cards: citedCards(r.answer) }, {
      headers: { "Cache-Control": "public, s-maxage=86400, stale-while-revalidate=604800" },
    });
  } catch (e) {
    console.error("ask failed", q, e);
    return NextResponse.json({ error: "Sorry, that question broke the planner. Try rephrasing it." }, { status: 500 });
  }
}
