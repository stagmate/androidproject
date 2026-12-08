// Loose types for the JS module (tested in lib/__tests__/ask.test.mjs).
export interface AskTrace { tool: string; args: Record<string, unknown>; error: string | null; ms: number }
export interface AskResult {
  question: string; answer: string; ms: number; trace: AskTrace[];
  plan: { states: string[]; districts: [string, string][]; cities: string[]; schemes: string[]; indicators: string[] };
}
export interface AskTools {
  call(name: string, args: Record<string, unknown>): Record<string, unknown>;
  data: { LOWER_BETTER: RegExp; HIGHER_BETTER: RegExp };
}
export declare function getEngine(): { ask(q: string): AskResult; tools: AskTools };
export declare function citedCards(answer: string): { id: string; title: string; text: string }[];
