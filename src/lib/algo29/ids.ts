// algo29: names, days and limits, as registered (2026-12-30-algo29-score-buys-nhl-forward and -nfl-forward). A change of any
// of them is a new version with a new entry.
import type { League } from "./score-chance.ts";
export const HISTORY_ENTRY = "2026-12-30-algo29-score-chance-history";
export const FORWARD: Record<League, { id: string; judgeOn: string; through: string; games: number }> = {
  NHL: { id: "2026-12-30-algo29-score-buys-nhl-forward", judgeOn: "2027-05-01", through: "2027-04-20", games: 200 },
  NFL: { id: "2026-12-30-algo29-score-buys-nfl-forward", judgeOn: "2028-02-20", through: "2028-02-14", games: 100 },
};
/** The records of our chance before the start: the same days, games and bars. */
export const BEFORE_FORWARD: Record<League, string> = { NHL: "2026-12-30-algo29-before-start-nhl-forward", NFL: "2026-12-30-algo29-before-start-nfl-forward" };
/** A row before the start is written this long before it, at most. */
export const LAST_MIN = 35;
/** Games starting on or after this instant count; earlier rows are kept and never judged. */
export const FIRST_DAY = "2027-01-08T00:00:00Z";
export const BUY_RULE = { /** score and price read within this of each other */ apartMin: 15, /** each at most this old */ oldMin: 20, spread: 0.1, edge: 0.04 } as const;
