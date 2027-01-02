// algo21 item 4: the open entries that are read once enough rows are in, at a count, or at a count or a date whichever
// comes first. The calendar could only place dates. Here each has its count, where its rows are kept, and so an expected
// day. Pure. Counts and days only.
//   needs, unit   the entry's own words.
//   rows          the estimates kind(s) that hold them and what one unit is: a row, or a slot (one session, day or week).
//                 This is the most the entry can have: its own rule may leave rows out, so the day named is the earliest.
//   quiet         days without a new row after which no day is named: its writer has stopped (10; 45 for a monthly record).
//   tally         its units are kept elsewhere (a kv tally, a bet table): the page or function named counts them.

export type Per = "row" | "slot" | "subject";
export type Counted = { id: string; needs: number; unit: string; rows?: { kinds: readonly string[]; per: Per; where?: string; /** algo22: its grader stamps rows it closes without an answer, so only a row with an answer is graded */ answered?: boolean; /** rows a unit needs besides, e.g. sessions */ slots?: number; quiet?: number; /** audit36: a row holds several units and `quoted` is their number, as written before any outcome */ several?: boolean }; tally?: string; /** counted from the daily marks of bets: bets at 2 to 20 in 100, or events */ marks?: "bet" | "event"; /** the round that builds its judge, where it has none */ round?: number };

const day = (id: string, kind: string, needs: number, unit = "sessions", round?: number): Counted => ({ id, needs, unit, rows: { kinds: [kind], per: "slot" }, ...(round ? { round } : {}) });
const row = (id: string, kind: string | readonly string[], needs: number, unit = "rows", slots?: number, round?: number): Counted => ({ id, needs, unit, rows: { kinds: typeof kind === "string" ? [kind] : kind, per: "row", ...(slots ? { slots } : {}) }, ...(round ? { round } : {}) });
const own = (id: string, needs: number, unit: string, tally: string, round?: number): Counted => ({ id, needs, unit, tally, ...(round ? { round } : {}) });

export const COUNTED_LOOKS: readonly Counted[] = [
  { id: "2026-12-26-bp4-btc15-exchange-quote-forward", needs: 500, unit: "pairs with a result", rows: { kinds: ["btc15"], per: "slot", where: "detail->>'kxV' = 'btc15-kx-v1' and detail->'kx'->>'up' = 'true'" } },
  // models5's records, worked out by the hourly chance and range records.
  row("2026-12-12-m5-btc15-forward", "btc15", 1000, "graded windows"),
  { id: "2026-12-12-m5-shown-ranges-forward", needs: 60, unit: "graded ranges a model, over 12 periods", rows: { kinds: ["m5-range"], per: "row", slots: 12, where: "detail->>'model' not like 'conformal-asset%'" } },
  day("2026-12-12-m5-conformal-stocks-forward", "m5-stock-ranges-day", 12, "graded weeks"),
  day("2026-12-12-m5-chance-table-forward", "swing2-top20-day", 20, "sessions (300 rows)"),
  day("2026-12-13-m5-drawer-horizons-forward", "m5-stock-ranges-day", 20, "sessions (300 rows)"),
  { id: "2026-12-13-m5-conformal-assets-forward", needs: 120, unit: "graded ranges a horizon, over 12 weeks", rows: { kinds: ["m5-range"], per: "row", slots: 12, where: "detail->>'model' like 'conformal-asset%'" } },
  // proof41: its weekly swing rows were never written (the store keeps closes only; 2026-12-13-m5-vol-forward-pages says so and
  // holds that half), and this counted them, so it could only say 0. What is written each week is the market's state.
  day("2026-12-13-m5-stage-b-forward", "m5-regime-day", 20, "weeks with a market state, 20 in each state"),
  row("2026-12-13-m5-vol-forward-pages", "m5-vol", 300, "graded rows a horizon", 20),
  // Player props and football.
  { id: "2026-12-07-props-usage-matchup-forward", needs: 400, unit: "graded agreeing units", rows: { kinds: ["props-agree"], per: "row", where: "detail->>'side' is not null", answered: true } },
  own("2026-12-02-props-sportsbook-line", 1500, "matched units", "props-book-line.server.ts, shown on Props"),
  own("2026-12-02-props-model-gate", 2850, "units, at the Super Bowl", "props-gate.server.ts, shown on Props"),
  own("2026-12-07-nfl-role-news-forward", 150, "graded events", "nfl-role-news.server.ts, shown on NFL"),
  own("2026-12-05-nfl-game-model-forward", 400, "graded games", "nfl-data.ts, shown on NFL", 24),
  own("2026-12-06-nfl-game-anchored-forward", 400, "graded games", "nfl-anchored.ts, shown on NFL", 24),
  own("2026-12-07-sports-exchange-favourites-forward", 30, "graded games a price band", "sports-slate.server.ts; a record, never judged"),
  // Prices of bets.
  { ...own("2026-12-01-cheap-yes-forward", 300, "settled bets on one exchange", "the daily marks (bet_marks)"), marks: "bet" },
  own("2026-12-02-outside-forward", 100, "settled blocks a source", "outside-ledger.server.ts, shown on Model"),
  { ...own("2026-12-02-live-scorecard-tier-test", 1500, "events", "the daily marks (bet_marks)"), marks: "event" },
  own("2026-12-07-pm-source-vs-mid-forward", 100, "settled events a family", "pm-edge.server.ts, shown on Bets"),
  own("2026-12-06-cross-venue-lead-lag", 2000, "intervals over 30 pairs", "bets-strategy.server.ts"),
  own("2026-12-06-large-trade-imbalance", 200, "events in 30 markets", "bets-strategy.server.ts"),
  own("2026-12-06-paper-market-making", 300, "settled fills in 40 markets", "bets-strategy.server.ts"),
  own("2026-12-08-kalshi-dear-maker-tapes-forward", 1000, "filled paper orders", "bets13/maker.server.ts"),
  // Stock records: a row a session, graded some sessions on.
  day("2026-12-06-sentiment-agreement-forward", "sentiment-day", 120), day("2026-12-06-explosive-board-forward", "explosive-board-day", 60), day("2026-12-08-explosive-board-forward-v2", "explosive-board-day", 60),
  day("2026-12-07-squeeze-watch-forward", "squeeze-watch-day", 60), day("2026-12-07-squeeze-v2-forward", "squeeze-v2-day", 60), day("2026-12-08-squeeze-v3-forward", "squeeze-v3-day", 60),
  day("2026-12-07-after-hours-forward", "after-hours-snap", 120), day("2026-12-07-drivers-ensemble-forward", "drivers-day", 60, "sessions", 23), day("2026-12-07-drivers-readings-forward", "drivers-readings-day", 60, "sessions a reading", 23),
  day("2026-12-07-explosive-v2-forward", "explosive-v2-week", 26, "graded weeks"), day("2026-12-02-exploder-score-forward", "exploder-week", 26, "graded weeks"),
  day("2026-12-07-headline-tone-v2-forward", "sentiment-v2-day", 120), day("2026-12-07-attention-accel-forward", "sentiment-v2-day", 120),
  day("2026-12-07-options-ivrank-forward", "options-card-day", 120), day("2026-12-07-options-skew-forward", "options-card-day", 120),
  row("2026-12-07-big-calls-forward", "big-calls-event", 250, "graded events"), row("2026-12-07-unusual-clusters-forward", "unusual-cluster-grade", 600, "graded events"),
  row("2026-12-07-buying-windows-forward", "buying-window", 200, "graded windows", 40), row("2026-12-07-buying-windows-tiers-forward", "buying-window", 200, "graded windows a tier", 40),
  // audit36: a session holds a call for every commodity that moved; counted by session its day was months too late.
  { id: "2026-12-07-explosive-direction-commodity-forward", needs: 150, unit: "graded calls, several a session", rows: { kinds: ["explosive-direction-day"], per: "slot", several: true } },
  day("2026-12-08-coverage-spike-forward", "coverage-spike-day", 120, "days"), row("2026-12-08-swing-setups-forward", "swing-setups-day", 300, "graded trades a family"),
  day("2026-12-08-explosive4-forward", "explosive4-day", 60, "sessions", 23), day("2026-12-08-explosive4-implied-forward", "explosive4-day", 40, "sessions (300 rows)", 23),
  day("2026-12-08-sw2-ensemble-forward", "swing2-top20-day", 60), day("2026-12-12-sw2-ensemble-forward-v2", "swing2-top20-day", 60),
  { id: "2026-12-08-revgrowth-forward", needs: 400, unit: "graded rows over 4 months", rows: { kinds: ["revgrowth-est"], per: "row", slots: 4, quiet: 45 } },
  day("2026-12-12-confluence-forward", "confluence-day", 60), day("2026-12-12-explosive-top10-forward", "explosive-top-day", 60, "sessions", 23), day("2026-12-13-under10-setup-forward", "under10-setup-day", 60, "sessions", 23),
  day("2026-12-13-explosive-fuel-spark-forward", "explosive-spark-day", 60, "sessions", 23), day("2026-12-14-explosive-closes-only", "explosive-closes-day", 60),
  { id: "2026-12-13-catalysts4-explode-next-forward", needs: 400, unit: "graded reports", rows: { kinds: ["c4-explode"], per: "row", answered: true } }, { id: "2026-12-14-catalysts5-calendar-forward", needs: 1000, unit: "graded events", rows: { kinds: ["c5-cal"], per: "row", answered: true } },
  day("2026-12-14-signals1-indicator-rule-forward", "signals1-day", 60), day("2026-12-14-learn1-wl-model-forward", "learn1-wl-day", 60), day("2026-12-20-screener2-wide-indicator-forward", "screener2-wide-day", 60),
  day("2026-12-20-screener3-opportunities-forward", "screener3-opps-day", 60), day("2026-12-21-screener4-best-buys-forward", "screener4-best-day", 60), day("2026-12-21-signals1-best-buys-formula-challenger", "learn5-formula-day", 40, "shared sessions", 24),
  day("2026-12-22-ratings4-buy-challengers-forward", "ratings4-challenger-day", 60), row("2026-12-22-ratings5-insider-cluster-forward", "ratings6-insider-cluster", 150, "graded clusters"),
  day("2026-12-12-congress-lean-forward", "congress-lean-week", 52, "graded weeks", 24), { id: "2026-12-20-learn2-laggard-forward", needs: 24, unit: "monthly lists", rows: { kinds: ["learn2-laggard-list"], per: "slot", quiet: 45 } },
  // Kept as tallies by their own steps.
  own("2026-12-07-news-press-events-forward", 100, "rows a kind", "news-pipeline.server.ts"), own("2026-12-07-congress-trades-forward", 300, "graded events", "congress-trades.server.ts", 24),
  own("2026-12-07-commodity-shock-headlines-forward", 100, "surge rows", "supply-shock.server.ts"), own("2026-12-12-shortage-tightness-forward", 250, "market-days over 40 weeks", "shortages.server.ts"),
  own("2026-12-12-shortage-producers-forward", 30, "events", "commodity-companies.server.ts"), own("2026-12-07-crypto-dev-forward", 26, "signal weeks", "crypto-dev.server.ts"),
  // audit37: the five explosive-move tests, each read at its count or on its last day.
  own("2026-12-06-explosive-h2-dtc-catalyst-rvol-forward", 100, "firings with an outcome", "audit37/explosive-judge.server.ts, mode=looks"), own("2026-12-06-explosive-h3-otm-calls-forward", 60, "firings with an outcome", "audit37/explosive-judge.server.ts, mode=looks"),
  own("2026-12-06-explosive-h5-gap-rvol-5min-forward", 60, "gap-ups in each group", "audit37/explosive-judge.server.ts, mode=looks"), own("2026-12-06-explosive-h8-crypto-flush-forward", 30, "onsets with an outcome", "audit37/explosive-judge.server.ts, mode=looks"),
  own("2026-12-05-breakout-rules-forward", 200, "flagged rows a rule over 6 months", "breakout-forward.server.ts"),
  own("2026-12-14-m7-cheap-arms-survivor-free", 1200, "names in the research store, 150 of them delisted", "tiingo-research.server.ts", 23),
  own("2026-12-07-catalyst-window-forward", 300, "rows inside a window", "catalyst-window.server.ts"), own("2026-12-07-catalyst-size-forward", 1500, "graded rows", "catalyst-size.server.ts"),
];

/** Open entries that say they are read at a count and can never reach it, with what stands in for them. */
export const NEVER: ReadonlyArray<readonly [id: string, why: string]> = [
  ["2026-12-13-m5-btc15-vs-exchange-forward", "It pairs a Bitcoin row with a stored exchange price of the same window, and no step stored one: it holds 0 pairs. 2026-12-26-bp4-btc15-exchange-quote-forward asks the same with the quote on the row."],
];

export type Tally = { written: number; graded: number; /** units whose due time has passed */ due: number; slots: number; first: string | null; last: string | null; /** mean days from write to due */ lagDays: number };
const DAY_MS = 86_400_000;
const isoDay = (t: number) => new Date(t).toISOString().slice(0, 10);

/**
 * The day the count is expected, at the pace of the whole record so far: units written a day, the share of due units that
 * end up graded, and the wait from write to grade. Null when nothing is written, under three days of rows, or no new row for `quiet` days: a stopped writer has no pace.
 */
export function expectedDay(needs: number, t: Tally, today: string, slots = 0, gradedSlots = t.slots, quiet = 10): { date: string | null; perDay: number | null } {
  if (!t.first || !t.written) return { date: null, perDay: null };
  const now = Date.parse(today), seen = Math.max(1, (now - Date.parse(t.first)) / DAY_MS);
  const perDay = t.written / seen;
  if (t.graded >= needs && gradedSlots >= slots) return { date: today, perDay };
  if (seen < 3 || (t.last && (now - Date.parse(t.last)) / DAY_MS > quiet)) return { date: null, perDay };
  const share = t.due >= 5 && t.graded ? Math.max(0.05, t.graded / t.due) : 1;
  const wait = needs / share / perDay, bySlots = slots ? (slots * seen) / Math.max(1, t.slots) : 0;
  return { date: isoDay(Math.max(now + DAY_MS, Date.parse(t.first) + (Math.max(wait, bySlots) + t.lagDays) * DAY_MS)), perDay };
}
