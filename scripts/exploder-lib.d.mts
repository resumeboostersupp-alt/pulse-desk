// Types for scripts/exploder-lib.mjs, so TypeScript code (src/lib/exploder-forward.ts) can import
// the study's own functions without type-checking the untyped script. Only the names the forward
// test imports are declared; the implementation is the .mjs file, unchanged.

export declare const RULE: Readonly<{
  registerId: string;
  step: number;
  lookback: number;
  horizon: number;
  explode: number;
  collapse: number;
  minPrice: number;
  minDollarVolume: number;
  dvWindow: number;
  bootDraws: number;
  minGroupMonths: number;
  topShare: number;
  underPrice: number;
  betaMinPairs: number;
  [key: string]: unknown;
}>;
export declare const SECTOR_FUND: Readonly<Record<string, string>>;
export declare const SECTOR_FUNDS: readonly string[];
export declare const CANDIDATES: ReadonlyArray<{ id: number; key: string; kind: "company" | "market"; label: string }>;

export declare function median(xs: ArrayLike<number>): number | null;
export declare function mulberry32(seed: number): () => number;
export declare function avgDollarVolume(c: ArrayLike<number>, v: ArrayLike<number>, i: number, n?: number): number;
export declare function eligible(c: ArrayLike<number>, v: ArrayLike<number>, i: number): boolean;
export declare function outcomeAt(c: ArrayLike<number>, i: number, h?: number): { explode: boolean; collapse: boolean; ret60: number; maxUp: number; maxDown: number } | null;
export declare function companyValues(c: ArrayLike<number>, v: ArrayLike<number>, i: number, spy: ArrayLike<number> | null, fund: ArrayLike<number> | null): number[];
export declare function fifths(values: ArrayLike<number>): Int8Array;

export type Tally = { gN: Float64Array; gE: Float64Array; bN: Float64Array; bE: Float64Array; nGroups: number; nMonths: number };
export declare function tally(groups: ArrayLike<number>, monthOf: ArrayLike<number>, hit: ArrayLike<number>, include: ArrayLike<number>, nGroups: number, nMonths: number, perm?: ArrayLike<number> | null): Tally;
export declare function compareGroup(
  t: Tally,
  g: number,
  rng: () => number,
  draws?: number,
): { n: number; hits: number; baseN: number; baseHits: number; rate: number | null; baseRate: number | null; lift: number | null; excess: number | null; se: number | null; z: number | null; groupMonths: number };
