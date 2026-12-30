import type { Priced, Whole } from "../src/lib/buytest/bench.ts";
type Answer = { calls: Priced[]; whole: Whole };
export const TOLERANCE: number;
export function second(worlds: readonly object[], python?: string): Answer[];
export function differences(one: Answer, two: Answer): string[];
export function compareRough(n: number, from?: number, python?: string): { worlds: number; calls: number; states: Record<string, number>; reasons: Record<string, number>; exits: Record<string, number>; withLike: number; thin: number; different: string[] };
