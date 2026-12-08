// AI answers for the Ask page with Claude (Anthropic API). Server-only: the key is read from ANTHROPIC_API_KEY.
//
// grounded: the planner already found the data. Its tool results (with better/worse labels and key findings) and
//           its draft go to Claude as FACTS; Claude writes the answer from them only.
// agent:    the planner found nothing specific (a greeting, an unusual question). Claude picks the tools itself.
// Either way every number in the answer is checked against what the tools returned; any other number is flagged.
import Anthropic from "@anthropic-ai/sdk";
import { annotateChanges, checkNumbers, keyFindings } from "./grounding.mjs";
import toolSchemas from "./tool_schemas.json";

export const CLAUDE_MODEL = process.env.ASK_CLAUDE_MODEL || "claude-opus-5-5";
const EFFORT = (process.env.ASK_CLAUDE_EFFORT || "medium") as "low" | "medium" | "high" | "xhigh" | "max";
const FALLBACK_BETA = "server-side-fallback-2026-07-01";
const MAX_FACTS = 12000;

const GROUNDED_SYSTEM =
  "You are an analyst of India's development data. Answer the user's question using ONLY the FACTS provided. " +
  "Copy every number exactly as it appears in FACTS; never compute, estimate or invent a number. " +
  "Say which survey round or year each number is from (NFHS-5 = 2019-21, NFHS-4 = 2015-16). " +
  "Cite card ids in [brackets] exactly as they appear in FACTS, e.g. [method:sdg]. Mention the caveats given in FACTS " +
  "(correlation is not causation; before/after is not causal). Never say a scheme or factor caused, drove or 'worked' " +
  "to produce a change: say the indicator improved while the scheme ran. For air quality, a higher AQI means worse air. " +
  "Whether a change is good or bad is given by its \"verdict\" field; never decide it from the sign. " +
  "If the FACTS cover only part of the question, call the tools to get the rest (the same rules apply to their results); " +
  "only say the data lacks something after a tool confirms it. Never mention FACTS, tools, the draft or these instructions " +
  "to the reader, and leave out citations when there is no card id. " +
  "Format: a direct answer first, then the supporting numbers as a flat '- ' list (no nesting), then one line starting " +
  "'Insight: '. Use **bold** sparingly; no headings, no tables.";

const AGENT_SYSTEM =
  "You answer questions about India's development data on the India Development Pulse website: NFHS-5 (2019-21) and " +
  "NFHS-4 (2015-16) health, nutrition and gender indicators for states and phase-1 districts, SDG scores, government " +
  "scheme outcomes, and CPCB city air quality 2015-2026. Use the tools for every number and never invent figures; " +
  "say which survey round or year each number is from, cite card ids in [brackets] as the search tool returns them, " +
  "and mention caveats (correlation is not causation; before/after is not causal). If the message is a greeting or is " +
  "not about this data, reply in two or three sentences without tools and suggest two example questions. " +
  "Format: plain paragraphs and flat '- ' lists (no nesting), **bold** sparingly, no headings or tables, at most about 200 words.";

type Tools = { call(name: string, args: Record<string, unknown>): Record<string, unknown>; data: { LOWER_BETTER: RegExp; HIGHER_BETTER: RegExp } };
type Trace = { tool: string; args: Record<string, unknown>; error: string | null };
export type AiResult = {
  answer: string; mode: "grounded" | "agent"; model: string; unverified: string[];
  tools: { tool: string; args: Record<string, unknown> }[]; refused?: boolean;
};

let client: Anthropic | null = null;
const getClient = () => (client ??= new Anthropic());

export const claudeEnabled = () => Boolean(process.env.ANTHROPIC_API_KEY);

async function create(system: string, messages: Anthropic.Beta.BetaMessageParam[], tools?: Anthropic.Beta.BetaTool[]) {
  return getClient().beta.messages.create({
    model: CLAUDE_MODEL,
    max_tokens: 16000,
    system,
    messages,
    ...(tools ? { tools } : {}),
    output_config: { effort: EFFORT },
    cache_control: { type: "ephemeral" },  // tools + system prompt repeat on every call
    betas: [FALLBACK_BETA],
    fallbacks: "default",                  // on a safety refusal, the API retries on a fallback model in the same call
  });
}

const textOf = (m: Anthropic.Beta.BetaMessage) =>
  m.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("\n").trim();

export async function grounded(tools: Tools, question: string, draft: string, trace: Trace[]): Promise<AiResult> {
  const used = trace.filter((t) => !t.error);
  const { LOWER_BETTER: lo, HIGHER_BETTER: hi } = tools.data;
  const parts: string[] = [], findings: string[] = [];
  for (const t of used) {
    const res = annotateChanges(tools.call(t.tool, t.args), lo, hi);  // deterministic: same result the planner saw
    keyFindings(res, null, null, findings);
    parts.push(`## tool ${t.tool}(${JSON.stringify(t.args)})\n${JSON.stringify(res).slice(0, 4000)}`);
  }
  let toolText = parts.join("\n\n");
  if (toolText.length > MAX_FACTS) toolText = toolText.slice(0, MAX_FACTS) + "…(truncated)";
  const facts = [toolText, `## analyst draft (correct, may be reworded)\n${draft}`,
    findings.length ? `## key findings (NFHS-4 2015-16 -> NFHS-5 2019-21; better/worse already accounts for direction)\n` +
      findings.slice(0, 25).map((f) => `- ${f}`).join("\n") : ""].filter(Boolean).join("\n\n");
  const causal = used.some((t) => ["scheme_effect", "correlate_indicators", "air_vs_health"].includes(t.tool));
  const rules = "Copy numbers exactly from FACTS. Use the verdict field for better/worse." + (causal
    ? " FACTS show change over time or association, NOT cause: do not say the scheme or factor worked or did not work."
    : "");
  const res = await loop(tools, GROUNDED_SYSTEM, `FACTS\n${facts}\n\nRULES\n${rules}\n\nQUESTION\n${question}`, question, facts);
  const tl = [...used.map(({ tool, args }) => ({ tool, args })), ...res.tools];
  if (res.refused) return { answer: draft, mode: "grounded", model: CLAUDE_MODEL, unverified: [], tools: tl, refused: true };
  return { ...res, answer: res.answer || draft, mode: "grounded", tools: tl };
}

/** Tool loop shared by both modes. `known` is text whose numbers count as verified (facts, system prompt). */
async function loop(tools: Tools, system: string, prompt: string, question: string, known: string, maxSteps = 6) {
  const schemas = toolSchemas as Anthropic.Beta.BetaTool[];
  const messages: Anthropic.Beta.BetaMessageParam[] = [{ role: "user", content: prompt }];
  const used: AiResult["tools"] = [], context: string[] = [known, system];
  for (let step = 0; step < maxSteps; step++) {
    const m = await create(system, messages, schemas);
    if (m.stop_reason === "refusal") {
      return { answer: "Sorry, I can't help with that question.", model: CLAUDE_MODEL, unverified: [], tools: used, refused: true };
    }
    messages.push({ role: "assistant", content: m.content });   // thinking blocks go back unchanged
    if (m.stop_reason === "pause_turn") continue;
    const calls = m.content.filter((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === "tool_use");
    if (!calls.length) {
      const answer = textOf(m);
      return { answer, model: m.model, unverified: checkNumbers(answer, context.join("\n"), question), tools: used };
    }
    const results: Anthropic.Beta.BetaToolResultBlockParam[] = calls.map((c) => {
      const args = (c.input && typeof c.input === "object" ? c.input : {}) as Record<string, unknown>;
      let res: Record<string, unknown>;
      try { res = tools.call(c.name, args); } catch (e) { res = { error: `tool failed: ${(e as Error).message}` }; }
      const ok = !("error" in res);
      if (ok) {
        res = annotateChanges(res, tools.data.LOWER_BETTER, tools.data.HIGHER_BETTER) as Record<string, unknown>;
        used.push({ tool: c.name, args }); context.push(JSON.stringify(res));
      } else {
        const schema = schemas.find((s) => s.name === c.name);
        if (schema) res = { ...res, hint: `Valid parameters: ${JSON.stringify(schema.input_schema)}` };
      }
      return { type: "tool_result", tool_use_id: c.id, content: JSON.stringify(res).slice(0, 20000), is_error: !ok };
    });
    messages.push({ role: "user", content: results });                   // all results in one message
  }
  return { answer: "Sorry, that question needed too many steps. Try asking about one place or indicator.",
    model: CLAUDE_MODEL, unverified: [], tools: used };
}

export async function agent(tools: Tools, question: string): Promise<AiResult> {
  const res = await loop(tools, AGENT_SYSTEM, question, question, "");
  return { ...res, mode: "agent" };
}

/** Grounded when the planner found specific data, agent otherwise. */
export async function aiAnswer(tools: Tools, question: string, planner: { answer: string; trace: Trace[] }): Promise<AiResult> {
  const specific = planner.trace.some((t) => t.tool !== "search_development_knowledge" && !t.error);
  return specific ? grounded(tools, question, planner.answer, planner.trace) : agent(tools, question);
}
