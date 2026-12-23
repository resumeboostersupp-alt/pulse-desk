// Types for scripts/bets14-results.mjs (register 2026-12-23-bets14-stance-first-seen-history and -forward).
export function bh(ps: ReadonlyArray<number>): number[];
export function wordOf(cell: { before: string }, adjusted: number | null): string;
export function resultOf(
  kind: "history" | "forward",
  answer: Record<string, any>,
  others: ReadonlyArray<number>,
  family?: (own: number[]) => { m: number; adjusted: number[] },
): { registerId: string; status: "scored"; verdict: string; headline: string; family: { m: number; q: number }; cells: Array<Record<string, any>>; dropped: Record<string, number>; source: string; at: string };
