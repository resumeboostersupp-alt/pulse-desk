// kpm158: names, days and limits, as registered (2026-12-30-kpm158-coins-own-chance-forward and -buy-shown). A change of any of
// them is a new version with a new entry.
import type { SequentialDesign } from "../bp7/sequential.ts";

export const HISTORY_ENTRY = "2026-12-30-kpm158-coins-own-chance-history";
export const BUY_ENTRY = "2026-12-30-kpm158-coins-own-chance-buy-shown";
export const FORWARD: { id: string; registered: string; sequential: SequentialDesign & { hash: string } } = {
  id: "2026-12-30-kpm158-coins-own-chance-forward",
  registered: "2026-12-30",
  sequential: {
    version: "seq-v1", alpha: 0.025, spending: "obf", plannedRows: 1500,
    checkpoints: [{ date: "2027-04-20", rows: 300 }, { date: "2027-07-20", rows: 800 }, { date: "2027-12-31" }], minRows: 200,
    statistic: "mean result per flagged share after the fee (unit = the one row a question has, when it carries a flag, settled yes or no), clustered t by the UTC day the question closes (CR1), to z through the Student tail with G - 1 df",
    hash: "469284ebc0ef0fdc",
  },
};
export const RULE = {
  /** Hours left in which a question's one row is written. */
  fromHours: 12, toHours: 15,
  /** Oldest a bid and ask may be, and our chance on a page. */
  quoteMin: 30, chanceMin: 45,
  firstDay: "2027-01-08T00:00:00Z", minDays: 60, accuracyT: 2,
  perRun: 400, ceiling: 40_000, keepDays: 60,
} as const;
