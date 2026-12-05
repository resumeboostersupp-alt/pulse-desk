// The shape of src/lib/breakout-results.ts (written by scripts/backtest-breakout.mjs). Kept apart so the generated
// file is data only.
import type { RuleId } from "./breakout-rules.ts";

export type BreakoutVerdict = "PASS" | "NO EDGE" | "TOO FEW" | "VOID";
export type ResultKind = "equity" | "crypto" | "futures";

export type HalfCompare = {
  n: number;
  months: number;
  rate: number | null;
  baseRate: number | null;
  lift: number | null;
  excess: number | null;
  se: number | null;
  z: number | null;
  matchedRate: number | null;
  matchedLift: number | null;
  matchedExcess: number | null;
  matchedSe: number | null;
  matchedZ: number | null;
  collapseRate: number | null;
  baseCollapseRate: number | null;
  meanExcessReturn: number | null;
  returnSe: number | null;
  returnZ: number | null;
};

export type RuleResult = {
  id: RuleId;
  halves: [HalfCompare, HalfCompare] | HalfCompare[];
  distinct: number[];
  readable: number[];
  medianExcess: number | null;
  meanExcess20: number | null;
  flaggedTotal: number;
  fake: { n: number; share: number | null; heldRate: number | null; failedRate: number | null; heldN: number; failedN: number } | null;
  placebo: { p95MinZ: number | null; passShare: number | null };
  verdict: BreakoutVerdict;
  beatAverage: boolean;
};

export type ClassResult = {
  listed: number;
  read: number;
  rows: number;
  missing?: string[];
  note?: string;
  assetsInSample?: number;
  ranges?: { first: { from: string | null; to: string | null; dates: number }; gap: { from: string | null; to: string | null; dates: number }; second: { from: string | null; to: string | null; dates: number } };
  rules: RuleResult[];
  base: Array<{ n: number; upRate: number | null; collapseRate: number | null; assets: number }>;
  placeboAverageShare?: number | null;
  voided: boolean;
};

export type BreakoutResults = {
  registerId: string;
  registerHash: string;
  generatedAt: string;
  seed: number;
  cutoff: string;
  source: string;
  requests: number;
  refusal: string | null;
  unknown: string[];
  costs: Record<ResultKind, number>;
  classes: Partial<Record<ResultKind, ClassResult>>;
  passed: Array<{ kind: ResultKind; id: RuleId }>;
  flaws: string[];
};
