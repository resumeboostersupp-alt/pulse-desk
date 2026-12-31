// kpm166: names, days and limits, as registered (2026-12-31-kpm166-listed-games-matched and -game-lines-forward). A change of
// any of them is a new version with a new entry.
import type { SequentialDesign } from "../bp7/sequential.ts";

export const MATCH_ENTRY = "2026-12-31-kpm166-listed-games-matched";
export const FORWARD: { id: string; registered: string; sequential: SequentialDesign & { hash: string } } = {
  id: "2026-12-31-kpm166-game-lines-forward",
  registered: "2026-12-31",
  sequential: {
    version: "seq-v1", alpha: 0.025, spending: "obf", plannedRows: 800,
    checkpoints: [{ date: "2027-05-15", rows: 200 }, { date: "2027-09-15", rows: 450 }, { date: "2027-12-31" }], minRows: 150,
    statistic: "mean result per flagged share after the fee (unit = the one row a question has, when it carries a flag, settled yes or no), clustered t by the UTC day the game starts (CR1), to z through the Student tail with G - 1 df",
    hash: "618d9c0bdb43c643",
  },
};
export const RULE = {
  version: "game-lines-v1",
  /** Minutes a line and a price may be apart, and the oldest a bid and ask may be when a row is written. */
  apartMin: 60, quoteMin: 30,
  /** Books: fewest behind an average, longest since one was last seen when the list was read, and the least width of a range each way. */
  minBooks: 3, bookMin: 30, widthMany: 0.03, widthOne: 0.05,
  /** Polymarket's game start may differ from the list's by this much. */
  startMin: 30,
  /** A question's one row is written in the last hours before the start. */
  fromHours: 24,
  firstDay: "2027-01-08T00:00:00Z", minDays: 60,
  perRun: 200, ceiling: 20_000, keepDays: 60, lineCeiling: 5000, lineDays: 3,
} as const;
