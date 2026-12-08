import Anthropic from "@anthropic-ai/sdk";
import { NextRequest, NextResponse } from "next/server";
import { citedCards, getEngine } from "@/lib/ask/bundled.mjs";
import { aiAnswer, claudeEnabled, type AiResult } from "@/lib/ask/claude";

export const maxDuration = 60; // an agent answer can take several model calls

const CACHE = { "Cache-Control": "public, s-maxage=86400, stale-while-revalidate=604800" };

// The planner answers from the bundled data. With ANTHROPIC_API_KEY set, Claude writes the final answer from the
// planner's facts (or picks the tools itself when the planner found nothing specific). ?ai=0 skips Claude.
// Answers are cached by the CDN per question, so a repeated question costs nothing.
export async function GET(req: NextRequest) {
  const q = (req.nextUrl.searchParams.get("q") || "").trim().slice(0, 500);
  if (!q) return NextResponse.json({ error: "Ask a question with ?q=" }, { status: 400 });
  let r;
  try {
    r = getEngine().ask(q);
  } catch (e) {
    console.error("ask failed", q, e);
    return NextResponse.json({ error: "Sorry, that question broke the planner. Try rephrasing it." }, { status: 500 });
  }
  let ai: AiResult | null = null, aiError: string | null = null;
  if (claudeEnabled() && req.nextUrl.searchParams.get("ai") !== "0") {
    try {
      ai = await aiAnswer(getEngine().tools, q, r);
    } catch (e) {
      console.error("claude failed", q, e);
      aiError = e instanceof Anthropic.RateLimitError ? "The AI is busy right now; showing the rule-based answer."
        : e instanceof Anthropic.APIError ? `The AI is unavailable (${e.status ?? "error"}); showing the rule-based answer.`
        : "The AI could not answer; showing the rule-based answer.";
    }
  }
  const answer = ai?.answer ?? r.answer;
  return NextResponse.json({ ...r, answer, plannerAnswer: r.answer, ai, aiError, cards: citedCards(answer) },
    { headers: aiError ? { "Cache-Control": "no-store" } : CACHE });
}
