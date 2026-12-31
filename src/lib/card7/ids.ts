// card7: names, days and figures the page and the judges need too. Pure, and it never loads the ratings (fit.ts).
export const HISTORY_ID = "2026-12-31-card7-nba-before-start-history";
export const RECORD_ID = "2026-12-31-card7-nba-before-start-forward";
export const NBA_CARDS_ID = "2026-12-31-card7-nba-cards-forward";
/** The judge of our chance: once, on games started through `through`. */
export const RECORD_JUDGE = { on: "2027-07-01", through: "2027-06-20", games: 200, days: 40, t: 2, gap: 0.05 } as const;
/** The judge of the cards, in the shape kpm157's own judge reads. */
export const NBA_JUDGE = { on: "2028-07-01", eventBy: "2028-06-20", units: 100, days: 40, t: 2.5 } as const;
/** The entries' figures: hours, minutes, rows, credits. */
export const LIVE = {
  aheadH: 48, writeFromH: 3, freshMin: 45, lastMin: 40, perKind: 3, rowsPerDay: 200, rowsInAll: 40_000, keepDaysAfterJudge: 90,
  listEveryH: 6, resultsEveryH: 48, resultsRetryH: 6, creditsARead: 2, creditsAMonth: 32, cardFromH: 24, cardRowsPerDay: 20, gameH: 3,
} as const;
