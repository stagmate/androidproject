// The Ask engine: india-rag's tools and deterministic planner, ported to JavaScript, over the dashboard data.
import { Planner } from "./planner.mjs";
import { IndiaTools } from "./tools.mjs";

export function createEngine(raw, cards) {
  const tools = new IndiaTools(raw, cards);
  return {
    tools,
    ask(question) {
      const t0 = performance.now();
      const p = new Planner(tools);
      const answer = p.answer(String(question).slice(0, 500));
      return { question, answer, plan: p.plan, trace: p.trace, ms: Math.round((performance.now() - t0) * 10) / 10 };
    },
  };
}
