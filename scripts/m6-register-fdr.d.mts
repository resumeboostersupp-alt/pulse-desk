// Types for scripts/m6-register-fdr.mjs (register 2026-12-14-m6-register-wide-fdr).
export function binomTail(k: number, n: number, q: number): number;
export type FdrPerEntry = { registerId: string; raw: string; word: string; cells: number; bestCell: string | null; bestBh: number | null; bestHolm: number | null; bestP: number | null };
export function compute(
  entries: ReadonlyArray<{ id: string }>,
  verdicts: ReadonlyMap<string, string>,
  edgeCells: ReadonlyArray<{ registerId: string; label: string; p: number | null }>,
  bh: (ps: ReadonlyArray<number | null>) => number[],
  holm: (ps: ReadonlyArray<number | null>) => number[],
  /** bp7: the sequential entries' stagewise p cells (src/lib/bp7/sequential.ts sequentialCells). */
  seqCells?: ReadonlyArray<{ registerId: string; label: string; p: number }>,
): { registerId: string; m: number; edgeCells: number; edgeEntries: number; addedAtOne: number; sequentialCells?: number; registerEntries: number; judged: number; passes: number; expectedByChance: number | null; chanceOfThisMany: number | null; perEntry: FdrPerEntry[]; bhSurvivors: Array<{ registerId: string; label: string; bh: number | null; holm: number | null }>; holmSurvivors: number; noReadableP: string[] };
