// Types for the market-history study's generated results (src/lib/history-results.ts, written by
// scripts/backtest-history-study.mjs; register round 'history-study-2026-12-07'), and the plain words the pages use.
import { signedFixed } from "./signed-text.ts";

/** One period's figures for a cell: D (flagged mean minus the other mean; for lead-lag the slope; for sell in May the mean yearly gap), its Newey-West t, counts. */
export type HistoryStat = {
  d: number | null;
  t: number | null;
  n: number;
  flagged?: number;
  hitFlagged?: number | null;
  hitOther?: number | null;
  episodes: number;
  spread?: number;
  from?: string | null;
  to?: string | null;
  firstEvent?: string | null;
  lastEvent?: string | null;
};

export type HistoryChecks = { t: boolean; placebo: boolean; bh: boolean; halves: boolean; enough: boolean; cost: boolean; heldOut: boolean };

export type HistoryCellVerdict = "passed" | "did not pass" | "too few to tell";
export const HISTORY_CELL_VERDICTS: readonly HistoryCellVerdict[] = ["passed", "did not pass", "too few to tell"];

export type HistoryCell = {
  id: string;
  label: string;
  h?: number;
  discover: HistoryStat;
  first: HistoryStat;
  second: HistoryStat;
  heldOut: HistoryStat;
  placeboP: number | null;
  bh: boolean;
  checks: HistoryChecks;
  verdict: HistoryCellVerdict;
  direction?: string | null;
  decades?: Array<{ decade: string; d: number | null; flagged: number; episodes: number }>;
  funds?: Array<{ fund: string; from: string; d: number | null; flagged: number }>;
  spread?: number | null;
  heldOutSpread?: number | null;
  sameDayCorr?: number | null;
  oosR2?: number | null;
  sessionsPerEvent?: number | null;
};

export type HistoryEntryVerdict = "passed in part" | "did not pass" | "too few to tell";

export type HistoryEntry = {
  registerId: string;
  registerSha256: string;
  status: "scored";
  verdict: HistoryEntryVerdict;
  passes: number;
  headline: string;
  cells: HistoryCell[];
  [k: string]: unknown;
};

export type HistoryResults = {
  generatedAt: string;
  round: string;
  frozenAt: string;
  inputs: Record<string, string>;
  frenchNote: string;
  draws: number;
  bh: { q: number; cells: number; discoveries: number };
  extremes: HistoryEntry;
  seasonality: HistoryEntry;
  leadLag: HistoryEntry;
  weekend: HistoryEntry;
  skipped: Array<{ question: string; why: string }>;
};

/** The four questions in the order the Market history section shows them. */
export const HISTORY_QUESTIONS = [
  { key: "extremes", title: "After the market's biggest moves" },
  { key: "seasonality", title: "Calendar effects" },
  { key: "leadLag", title: "Do other markets move first?" },
  { key: "weekend", title: "Crypto weekends" },
] as const;

/** Plain verdict words for a question: what a reader may take from it. */
export function historyVerdictWords(v: HistoryEntryVerdict, passes: number): string {
  if (v === "passed in part") return `${passes} held up; the rest showed no edge`;
  if (v === "too few to tell") return "too few events to tell";
  return "no edge";
}

/** Signed percent with a fixed number of decimals ("+0.12%"); a dash for a missing figure. */
export function historyPct(v: number | null | undefined, dp = 2): string {
  if (v == null || !Number.isFinite(v)) return "–";
  return `${signedFixed(v * 100, dp)}%`;
}
