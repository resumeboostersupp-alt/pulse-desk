// card8: names, days and figures the page and the judge need too. Pure, and it never loads the ratings (fit.ts).
import type { Kind } from "../card7/nba.ts";
export const FIT_ID = "2026-12-31-card8-nfl-v2-fit";
export const RECORD_ID = "2026-12-31-card8-nfl-before-start-forward";
export const CARDS_RULE_ID = "2026-12-31-card8-nfl-cards-rule";
/** The judge of our chance: each kind once, on its own day, on games started through `through`; `gap`: the mean gap of the tenths. */
export const RECORD_JUDGE: Readonly<Record<Kind, { on: string; through: string; games: number; gap: number }>> = {
  winner: { on: "2029-02-20", through: "2029-02-14", games: 450, gap: 0.06 },
  spread: { on: "2029-02-20", through: "2029-02-14", games: 450, gap: 0.03 },
  total: { on: "2031-02-20", through: "2031-02-14", games: 900, gap: 0.03 },
};
export const JUDGE_BAR = { days: 60, t: 2, slope: [0.75, 1.25] } as const;
export const LAST_JUDGE = "2031-02-20";
/** The entry's figures: hours, minutes, rows. */
export const LIVE = { writeFromH: 3, lastMin: 40, rowsPerDay: 500, rowsInAll: 40_000, keepDaysAfterJudge: 90, listOldH: 12 } as const;
