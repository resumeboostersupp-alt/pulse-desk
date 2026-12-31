// card2: names, days and figures, each as its register entry has it. A change of any is a new version with a new entry. Pure.
export const TIME_RULE_ID = "2026-12-31-card2-lines-on-time-rule";
export const NAMES_ID = "2026-12-31-card2-names-matched";
export const LINE_CARDS_ID = "2026-12-31-card2-line-cards-forward";
export const LINE_JUDGE = { on: "2028-07-08", eventBy: "2028-06-20", units: 100, days: 40, t: 2.5 } as const;

/** Kalshi's name of a league, The Odds API's, what a reader calls it, and a game's length with its breaks. */
export const LEAGUES = {
  NCAAMB: { sport: "basketball_ncaab", name: "men's college basketball", hours: 2.75 },
  NBA: { sport: "basketball_nba", name: "NBA", hours: 3 },
  NHL: { sport: "icehockey_nhl", name: "NHL", hours: 3.5 },
  NFL: { sport: "americanfootball_nfl", name: "NFL", hours: 4 },
  NCAAF: { sport: "americanfootball_ncaaf", name: "college football", hours: 4.25 },
} as const;
export type League = keyof typeof LEAGUES;
export const isLeague = (x: string): x is League => Object.hasOwn(LEAGUES, x);

/** The reads. `others`: requests a day kept for the older readers of the same source. */
export const READ = { perDay: 3, groupMin: 60, fromMin: 15, toMin: 65, askPricesToMin: 85, freshMin: 15, others: 10, monthStop: 390, dayStop: 12, pauseH: 24, minBooks: 3, bookMin: 5, mostIds: 60 } as const;
/** The cards. Minutes; `half` and the widths counted beside it are points of chance either way. */
export const LINE = { half: 0.08, freshMin: 15, apartMin: 10, lastsMin: 40, rowsPerDay: 20, alsoHalf: [0.03, 0.05, 0.08] } as const;
/** The own id of a row of game_lines that was read on time. kpm166's step leaves these rows out. */
export const ROW = "card2|";
/** What a card keeps of its line: how many books, and when the oldest of them last stood. */
export type LineFacts = { books: number; said: string; league: League };
/** The last day another test holds a bet of this league (kpm166 and three older ones; football: algo29; NBA: card7's cards). */
export const lineHeldUntil = (l: League): string => (l === "NBA" ? "2028-07-01" : l === "NFL" ? "2028-02-20" : "2027-12-31");
