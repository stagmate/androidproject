// Types for grounding.mjs (tested in lib/__tests__/grounding.test.mjs).
export declare function numbers(text: string): [string, number][];
export declare function checkNumbers(answer: string, context: string, question?: string): string[];
export declare function annotateChanges(obj: unknown, lower: RegExp, higher: RegExp, label?: string | null): unknown;
export declare function keyFindings(obj: unknown, entity?: string | null, label?: string | null, out?: string[]): string[];
