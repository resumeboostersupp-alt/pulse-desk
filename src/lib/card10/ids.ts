// card10: names, days and figures the page and the judge need too. Pure, and it never loads the ratings (fit.ts).
import type { Kind } from "../card7/nba.ts";
export const HISTORY_ID = "2026-12-31-card10-mlb-before-start-history";
export const RECORD_ID = "2026-12-31-card10-mlb-before-start-forward";
export const CARDS_RULE_ID = "2026-12-31-card10-mlb-cards-rule";
export const KINDS: readonly Kind[] = ["winner", "spread", "total"];
/** The judge of our chance: each kind once, on games started through `through`. `gap`: the mean gap of the tenths; `sure`: how sure, 1 is right. */
export const RECORD_JUDGE = { on: "2028-11-20", through: "2028-11-12", games: 3600, days: 200, t: 2, gap: 0.03, sure: [0.75, 1.25] } as const;
/** The entry's own ceilings; the hours, minutes and credits are card7's (its LIVE), the same in both entries. */
export const ROWS = { rowsPerDay: 260, rowsInAll: 70_000, keepDaysAfterJudge: 90 } as const;
