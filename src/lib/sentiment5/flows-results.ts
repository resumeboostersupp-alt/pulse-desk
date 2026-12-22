// Written by scripts/sentiment5-flows.mjs (GitHub Actions, .github/workflows/sentiment5-flows.yml). Do not edit by hand.
// The registered history test 2026-12-22-sentiment5-btc-fund-flows-history: aggregates only.
import type { Cell, FlowsVerdict } from "./flows.ts";

export type FlowsResults = {
  registerId: "2026-12-22-sentiment5-btc-fund-flows-history";
  status: "not run" | "scored" | "refused" | "failed";
  generatedAt: string | null;
  run: string | null;
  data: { flowsFirst: string | null; flowsLast: string | null; flowDays: number; closesFirst: string | null; closesLast: string | null; rows: number; skipped: { noAssets: number; warmup: number; noEntry: number } } | null;
  cells: Cell[];
  verdict: FlowsVerdict | null;
  described: { chase: { n: number; ic: number | null }; byYear: Array<{ year: string; n: number; ic: number | null }> } | null;
  headline: string;
};

export const flowsResults: FlowsResults = {
  registerId: "2026-12-22-sentiment5-btc-fund-flows-history",
  status: "not run",
  generatedAt: null,
  run: null,
  data: null,
  cells: [],
  verdict: null,
  described: null,
  headline: "Registered 2026-12-22; not run yet.",
};
