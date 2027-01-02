// The dataset registry (datafound stage A, 2026-12-13; research/datafound-plan.md section 1 and defects D2, D3).
//
// One row per stored dataset: what it is in plain words, where it lives, how to read its newest time, the age it may
// reach (in market sessions where the data follows the market, else in hours), how much of the market it covers, a few
// fixed validity rules, who on the site reads it, and where it comes from. The collector's "data status" step
// (run.server.ts) reads every row about once an hour and keeps what it found in the data_status table; the Sources
// tab's "Data status" view and /api/health read that. Pure: no database, no clock (every judge is handed "now").
//
// Every table a migration creates is either covered by a dataset here or listed in OPS_TABLES with a reason;
// registry.test.ts fails when a new table is neither, so a new store cannot go unwatched.
//
// Probes are SQL text the step runs as it is (no parameters). Each must be cheap: a max() on an indexed column, or on a
// table small enough to read whole. A probe returns:
//   newest:    one row with `newest` (a timestamptz or a date as text);
//   coverage:  one row with `n` and `of` (integers; `of` may be null when the denominator is not measured);
//   validity:  one row with `bad` (an integer: rows that break the rule), and `which` where it can name them.
import { ageCheck, spanWords } from "../health.ts";
import { lastClosedSession, newYorkNow, nextSession, sessionCloseMs, sessionsBetween } from "../nyse-calendar.ts";
import { hasRawSql, rawMomentSql } from "../filings/clock.ts";
import { CLOCK_ALARM_SQL } from "../audit32/price-clock.ts";
import { DAYS_ALARM_SQL } from "../audit33/dated.ts";
import { BUY_TRACES } from "../kpm197/alarm.ts";
import { EOD_ALARM_SQL, GAP_ALARM_SQL, MIXED_ALARM_SQL, WRONG_ALARM_SQL } from "../sig24/gap-alarms.ts";

/** How old a dataset may get. `sessions`: market sessions behind the last closed one; `hours`: plain hours. */
export type AgeRule = { kind: "sessions"; sessions: number } | { kind: "hours"; hours: number } | { kind: "none"; why: string };

export type Validity = { id: string; text: string; sql: string; level?: "amber" | "red" };

export type Dataset = {
  id: string;
  /** In plain words, for a reader who has never seen the code. */
  name: string;
  /** What it is for, one sentence. */
  what: string;
  /** Tables this row covers (each table belongs to exactly one dataset, or to OPS_TABLES). */
  tables: readonly string[];
  /** kv keys or key prefixes (ending in ":") this row covers, for the reader; not checked against migrations. */
  kv?: readonly string[];
  newest: string;
  rule: AgeRule;
  coverage?: { sql: string; of: string };
  validity?: readonly Validity[];
  /** Who on the site reads it: a card, a model, a test; "nothing yet" when stored and unused. */
  usedBy: string;
  source: string;
  /** Set when the dataset is not expected to move until an owner or a key acts: shown as "waiting". */
  waiting?: string;
  /**
   * The kv key of the owner's switch `waiting` names (history/switches.ts), when it names one. Once that switch is on the
   * dataset is judged like any other (dataaudit10 D1: the deals reader was switched on and paused, and its row still
   * said "built, off: owner decision" while nothing was stored).
   */
  waitsOn?: string;
  /** dataaudit11 G2: the columns whose empty share is measured each check (nullSql), and the recent rows it is read over. */
  nulls?: NullProbe;
};

/**
 * dataaudit11 G2 (dataaudit10's suggestion): the share of recent rows with an empty value in each named column. "Empty"
 * is null, or text that is '' or an empty JSON list or object. `from` is the FROM ... WHERE clause that picks the recent
 * rows through an index; `window` says it in words for the page.
 */
export type NullProbe = { from: string; columns: readonly string[]; window: string };
export function nullSql(np: NullProbe): string {
  const cols = np.columns.map((c) => `count(*) filter (where ${c} is null or ${c}::text in ('', '[]', '{}'))::int as "${c}"`);
  return `select count(*)::int as n, ${cols.join(", ")} ${np.from}`;
}
export type NullShares = { n: number; window: string; shares: Record<string, number> };
/** A column's share has jumped when it is at least JUMP_POINTS above the median of the earlier checks (three or more), over at least JUMP_MIN_ROWS rows. */
export const NULL_RULE = { jumpPoints: 0.2, minRows: 30, minHistory: 3 } as const;
const median = (xs: readonly number[]): number => {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const pct = (x: number) => `${Math.round(x * 100)}%`;
/**
 * The empty shares of one check from the probe's row, and an amber finding for each column whose share jumped against
 * the earlier checks' (oldest first or any order; each a NullShares as stored). Pure.
 */
export function judgeNulls(np: NullProbe, row: Record<string, unknown> | null | undefined, history: ReadonlyArray<NullShares | null | undefined>): { shares: NullShares | null; findings: NonNullable<Probed["findings"]> } {
  const n = Number(row?.n);
  if (!row || !Number.isFinite(n)) return { shares: null, findings: [] };
  const shares: Record<string, number> = {};
  const counts: Record<string, number> = {};
  for (const c of np.columns) {
    const k = Number(row[c]);
    counts[c] = Number.isFinite(k) ? k : 0;
    shares[c] = n > 0 ? counts[c] / n : 0;
  }
  const findings: NonNullable<Probed["findings"]> = [];
  if (n >= NULL_RULE.minRows) {
    for (const c of np.columns) {
      const before = history.map((h) => (h && h.n >= NULL_RULE.minRows && typeof h.shares?.[c] === "number" ? h.shares[c] : null)).filter((x): x is number => x != null);
      if (before.length < NULL_RULE.minHistory) continue;
      const usual = median(before);
      if (shares[c] - usual >= NULL_RULE.jumpPoints) findings.push({ id: `empty-${c}`, level: "amber", bad: counts[c], text: `of ${n.toLocaleString("en-US")} rows (${np.window}) have no ${c}: ${pct(shares[c])}, usually ${pct(usual)}` });
    }
  }
  return { shares: { n, window: np.window, shares }, findings };
}
/** The empty shares in words for the Data status row: "empty in the rows of the last 5 days: volume 2%, adj_close 0%". */
export function nullWords(s: NullShares | null | undefined): string | null {
  if (!s || !Number.isFinite(s.n)) return null;
  const parts = Object.entries(s.shares).map(([c, x]) => `${c} ${pct(x)}`);
  return parts.length ? `Empty in the ${s.n.toLocaleString("en-US")} rows of ${s.window}: ${parts.join(", ")}` : null;
}

const kvAt = (key: string) => `select at as newest from kv where key = '${key}'`;
const kvLikeAt = (prefix: string) => `select max(at) as newest from kv where key like '${prefix}%'`;

export const DATASETS: readonly Dataset[] = [
  // ---------------------------------------------------------------- prices and listings
  {
    id: "live-quotes", name: "Live prices", what: "The price of every market on the board, read every half hour (coins more often).",
    tables: ["price_points"], newest: "select max(at) as newest from price_points where symbol not like '%@coinbase'", rule: { kind: "hours", hours: 1.5 },
    validity: [
      { id: "non-positive", text: "prices at or below zero in the last two hours", sql: "select count(*)::int as bad from price_points where at > now() - interval '2 hours' and not (price > 0)" },
      { id: "future", text: "prices stamped in the future", sql: "select count(*)::int as bad from price_points where at > now() + interval '10 minutes'" },
    ],
    usedBy: "the board, the monitors, the health check", source: "Yahoo (no fallback), Coinbase, Pyth; Alpaca IEX as a check",
  },
  {
    id: "screen-days", name: "Nightly stock scan", what: "Each stock's close, returns and flags for every session since 2026-11-04.",
    tables: ["screen_days"], newest: "select max(day)::text as newest from screen_days", rule: { kind: "sessions", sessions: 1 },
    coverage: { sql: "select (select count(*) from screen_days where day = (select max(day) from screen_days))::int as n, (select count(distinct symbol) from screen_days where day > (select max(day) from screen_days) - 30)::int as of", of: "stocks scanned at least once in the 30 days before" },
    validity: [
      { id: "non-positive", text: "closes at or below zero on the newest session", sql: "select count(*)::int as bad from screen_days where day = (select max(day) from screen_days) and not (close > 0)" },
      { id: "jump-no-split", text: "day moves over 100% with no split or basis change stored within three days", sql: "select count(*)::int as bad from screen_days s where s.day = (select max(day) from screen_days) and abs(s.ret1) > 1 and not exists (select 1 from price_adjustments a where a.symbol = s.symbol and a.effective between s.day - 3 and s.day)" },
      { id: "future", text: "sessions dated after today", sql: "select count(*)::int as bad from screen_days where day > current_date + 1" },
      // audit1 (2026-12-21): the whole-history read found 74 scan closes kept from a read before the final close (BRK-A 867,565.10 against the official 860,800 on 2026-11-30) and 115 day returns measured across a session missing from Yahoo's answer (AADX +2.8% on 2026-12-17 against +1.4% from the two stored closes).
      { id: "disagrees-with-closes", level: "amber", text: "scan closes of the last 10 days more than 0.5% from the long daily closes of the same stock and session", sql: "select count(*)::int as bad from screen_days s join closes_daily c on c.symbol = s.symbol and c.day = s.day where s.day > current_date - 14 and abs(s.close / (c.close * c.adj_factor) - 1) > 0.005" },
      { id: "ret1-vs-closes", level: "amber", text: "newest-session day returns more than 0.5 points from the two stored daily closes they are made of", sql: "select count(*)::int as bad from screen_days s join closes_daily c on c.symbol = s.symbol and c.day = s.day cross join lateral (select close * adj_factor as p from closes_daily c2 where c2.symbol = s.symbol and c2.day < s.day order by c2.day desc limit 1) prev where s.day = (select max(day) from screen_days) and prev.p > 0 and abs((c.close * c.adj_factor / prev.p - 1) - s.ret1) > 0.005" },
    ],
    usedBy: "the Screener, swing and swing2, sentiment, the evidence block, catalyst size, premarket, after hours, what changed", source: "Yahoo spark",
  },
  {
    id: "closes-daily", name: "Long daily closes", what: "Two years of raw daily closes with a split factor, for the swing ranking and the growth card.",
    tables: ["closes_daily"], newest: "select max(day)::text as newest from closes_daily", rule: { kind: "sessions", sessions: 1 },
    coverage: { sql: "select (select count(*) from closes_daily where day = (select max(day) from closes_daily))::int as n, (select count(distinct symbol) from closes_daily where day > (select max(day) from closes_daily) - 30)::int as of", of: "stocks with a close in the 30 days before" },
    validity: [{ id: "non-positive", text: "closes or split factors at or below zero on the newest session", sql: "select count(*)::int as bad from closes_daily where day = (select max(day) from closes_daily) and not (close > 0 and coalesce(adj_factor, 1) > 0)" }],
    usedBy: "swing and swing2 ranking, the growth card, evidence grading", source: "Yahoo spark (two years); gaps filled from Marketstack (switched off)",
  },
  {
    id: "price-adjustments", name: "Splits and basis changes", what: "Splits and other basis changes found by jump checks and Yahoo's events.",
    tables: ["price_adjustments"],
    // dataaudit10 D2: rows are written only when a split-size jump is confirmed, so a quiet week is not a late store; the
    // step's own state row (kv price-adjust:state, rewritten on every run) is its heartbeat.
    newest: "select greatest(max(detected_at), (select at from kv where key = 'price-adjust:state')) as newest from price_adjustments", rule: { kind: "hours", hours: 72 },
    validity: [{ id: "non-positive", text: "factors at or below zero", sql: "select count(*)::int as bad from price_adjustments where not (factor > 0)" }],
    usedBy: "the swing grader, the Marketstack cross-check; through the adjusted view screen_days_adj, stock price charts, Screen everything and breadth for stocks the long store does not reach", source: "the scan's own jump check and Yahoo events",
  },
  {
    id: "listings", name: "Today's US listings", what: "Every US-listed stock, ADR and fund, with the session's quotes, and the day-on-day changes.",
    tables: ["listing_events"], kv: ["feed:listed-directory", "day-quotes"], newest: kvAt("feed:listed-directory"), rule: { kind: "sessions", sessions: 1 },
    usedBy: "the wide scan, the Under $10 wide list, movers, the directory page; listing changes: chart markers only", source: "Nasdaq Trader symbol files and the scans",
  },
  // ---------------------------------------------------------------- buys8 (migration 0366)
  {
    id: "station-forecasts", name: "German weather service station forecasts", what: "Daily highs and lows for six airports from each run of the German weather service's station forecast, with when it came out and when it was read.",
    tables: ["station_forecasts"], newest: "select max(read_at) as newest from station_forecasts", rule: { kind: "hours", hours: 18 },
    validity: [{ id: "times-out-of-order", text: "forecasts put out before their run or read before they were out", sql: "select count(*)::int as bad from station_forecasts where published_at < run_at or read_at < published_at - interval '5 minutes'" }],
    usedBy: "nothing yet: kept from the first day so it can be tested as a voice for the Weather bets", source: "Deutscher Wetterdienst (MOSMIX), CC BY 4.0",
    waiting: "built, off until its dry read is clean (/api/jobs?mode=src22-on&feed=stations)", waitsOn: "src22-stations-mode",
  },
  {
    // sent1 (2026-12-30): what people say in public posts, counted without names (research/sent/round1.md).
    id: "voices", name: "What people say in public posts, by hour", what: "How many people named a stock, a coin or a commodity in public posts and comments each hour, and how many spoke well or badly of it. No name is kept, and the words go after three days.",
    tables: ["voice_items", "voice_hours"], kv: ["voices-salt"], newest: "select max(last_read_at) as newest from voice_hours", rule: { kind: "hours", hours: 12 },
    validity: [
      { id: "words-kept", text: "posts whose words were kept longer than three days", sql: "select count(*)::int as bad from voice_items where words <> '' and read_at < now() - interval '72 hours'", level: "red" },
      { id: "writers-kept", text: "posts whose writer's hash was kept longer than two days", sql: "select count(*)::int as bad from voice_items where writer is not null and read_at < now() - interval '48 hours'", level: "red" },
      { id: "from-the-future", text: "posts dated after they were read", sql: "select count(*)::int as bad from voice_items where at > read_at + interval '6 minutes'" },
    ],
    usedBy: "nothing yet: the coming rounds on what is said about stocks and coins", source: "mastodon.social and lemmy.world, public posts only",
    waiting: "built, off until its dry read is clean (/api/jobs?mode=voices-on&feed=mastodon)", waitsOn: "voices-mastodon-mode",
  },
  {
    id: "bank-speeches", name: "Central banks' speeches and articles", what: "The title, day and bank of each speech by a central bank and of each article by its economists, for what is said about rates and currencies.",
    tables: ["bank_speeches"], newest: "select max(read_at) as newest from bank_speeches", rule: { kind: "hours", hours: 24 * 21 },
    validity: [{ id: "day", text: "speeches dated after they were read", sql: "select count(*)::int as bad from bank_speeches where day > read_at::date + 1" }],
    usedBy: "What central banks said, on the Sentiment tab and on a market's page (behind a switch)", source: "Bank for International Settlements, the Federal Reserve Board, the New York Fed and the European Central Bank",
    waiting: "built, off until its dry read is clean (/api/jobs?mode=voices-on&feed=speeches)", waitsOn: "voices-speeches-mode",
  },
  {
    id: "futures-positions", name: "Who holds currency, coin and rates futures, by week", what: "The CFTC's weekly count of dealers', asset managers' and leveraged funds' futures since 2006, with the moment each week was published.",
    tables: ["futures_positions"], newest: "select max(day)::text as newest from futures_positions", rule: { kind: "hours", hours: 336 },
    validity: [{ id: "early", text: "weeks marked published before they were counted", sql: "select count(*)::int as bad from futures_positions where published_at < day" }],
    usedBy: "nothing yet: the history a study of crowded positions in currencies, coins and bonds needs", source: "US Commodity Futures Trading Commission (public domain)",
    waiting: "built, off until its dry read is clean (/api/jobs?mode=src22-on&feed=positions)", waitsOn: "src22-positions-mode",
  },
  {
    id: "stopped-listings", name: "Stocks that left the exchanges", what: "Each stock, ADR and fund that left the US listing files since December 2026: its last closes, the day it stopped trading once that is settled, and why it left where a stored filing says.",
    tables: ["stopped_listings"], newest: kvAt("security-master"), rule: { kind: "sessions", sessions: 2 },
    coverage: { sql: "select (select count(*) from stopped_listings where last_close is not null)::int as n, (select count(*) from stopped_listings)::int as of", of: "listings that left, with a last close kept" },
    validity: [{ id: "stopped-after-back", text: "listings marked both back on an exchange and stopped", sql: "select count(*)::int as bad from stopped_listings where back_on is not null and stopped_on is not null" }],
    usedBy: "the forward record of the strict BUY with stopped companies graded (2026-12-28-buys8-strict-buy-stopped-forward) and the count of why companies leave; nothing on a page", source: "the listing changes, the stored closes and the stored SEC filing lists; no request of its own",
  },
  {
    id: "marketstack-eod", name: "Marketstack end-of-day prices", what: "A second, paid source of daily US prices, splits and dividends.",
    tables: ["marketstack_eod", "marketstack_tickers", "marketstack_splits", "marketstack_dividends", "marketstack_misc"], kv: ["marketstack-state"],
    nulls: { from: "from marketstack_eod where day >= current_date - 5", columns: ["open", "high", "low", "volume", "adj_close"], window: "the last 5 days" },
    newest: "select max(day)::text as newest from marketstack_eod", rule: { kind: "sessions", sessions: 2 },
    coverage: { sql: "select (select count(*) from marketstack_eod where day = (select max(day) from marketstack_eod))::int as n, (select count(*) from marketstack_tickers where us)::int as of", of: "US tickers in Marketstack's directory read so far" },
    validity: [
      { id: "non-positive", text: "closes at or below zero on the newest day", sql: "select count(*)::int as bad from marketstack_eod where day = (select max(day) from marketstack_eod) and not (close > 0)" },
      { id: "disagrees-with-closes", level: "amber", text: "stocks where a second stored close differs from the site's own stored close by more than 2% on the newest day both hold (the nightly comparison of the two sources)", sql: "select count(*)::int as bad from marketstack_eod e join marketstack_queue q on q.ms_symbol = e.symbol join closes_daily c on c.symbol = q.symbol and c.day = e.day where e.day = (select max(c2.day) from closes_daily c2 where c2.day <= (select max(day) from marketstack_eod)) and abs(e.close / c.close - 1) > 0.02" },
    ],
    usedBy: "nothing on a page yet: its own cross-check only", source: "Marketstack (owner's paid Professional plan)",
  },
  {
    id: "universe-names", name: "Every stock: the whole universe and each listing's newest close", what: "Every listing on US exchanges, US OTC markets and the foreign exchanges Marketstack covers, with its newest stored close, where it came from and its day.",
    tables: ["universe_names"], kv: ["universe-wide-state"], newest: "select max(read_at) as newest from universe_names", rule: { kind: "sessions", sessions: 2 },
    coverage: { sql: "select (select count(*) from universe_names where price_day >= current_date - 7)::int as n, (select count(*) from universe_names)::int as of", of: "listings with a close from the last week" },
    validity: [{ id: "non-positive", text: "stored closes at or below zero", sql: "select count(*)::int as bad from universe_names where price is not null and not (price > 0)" }],
    usedBy: "the Stocks tab's every-stock list, the search box and market pages of listings the site's own lists do not hold (browsing only)", source: "Yahoo (nightly scans and a daily read), Marketstack's directory and, in rotation, its closes",
  },
  {
    // screener2 (2026-12-20): small tables (about 25,000 rows each), read whole by the probes.
    id: "universe-bars", name: "Every US listing's daily closes", what: "Each US listing's daily closes and the session volumes the free daily read sees, about 400 days, packed one row a listing.",
    tables: ["universe_bars"], newest: "select max(updated_at) as newest from universe_bars", rule: { kind: "sessions", sessions: 2 },
    coverage: { sql: "select (select count(*) from universe_bars where n >= 210)::int as n, (select count(*) from universe_bars)::int as of", of: "US listings with the 210 closes the BUY rule needs" },
    validity: [{ id: "range", text: "listings whose stored closes are empty, end before they start, or end in the future", sql: "select count(*)::int as bad from universe_bars where n <= 0 or first_day > last_day or last_day > current_date + 1" }],
    usedBy: "the Screener's Every stock view (its moves, volume and BUY / NOT A BUY outside the nightly scan) and register 2026-12-20-screener2-wide-indicator-forward", source: "Yahoo's spark feed (the whole-universe daily read's own answers) and the nightly scans' closes and volumes",
  },
  {
    id: "screener-rows", name: "The Screener's every-stock rows", what: "One row a US listing with a stored close: its size, exchange, close date and source, moves, volume, dollar volume and BUY / NOT A BUY, as the Screener lists them.",
    tables: ["screener_rows"], kv: ["screener-every-state", "universe-bars-scan-day"], newest: "select max(built_at) as newest from screener_rows", rule: { kind: "sessions", sessions: 2 },
    coverage: { sql: "select (select count(*) from screener_rows where day = (select max(day) from screener_rows))::int as n, (select count(*) from screener_rows)::int as of", of: "listings whose close is the newest session's" },
    validity: [{ id: "non-positive", text: "rows whose close is at or below zero", sql: "select count(*)::int as bad from screener_rows where close is not null and not (close > 0)" }],
    usedBy: "the Screener's Every stock view and its header counts", source: "built from universe_names, universe_bars, screen_days and the stored Signal readings (no outside request)",
  },
  {
    // bets8 (2026-12-20): append-only, a few dozen rows a day, read whole by the probes.
    id: "poll-store", name: "VoteHub polls and the day's poll average", what: "Each approval and generic-ballot poll the site's VoteHub read held, once, with when it was first held, and per day the plain average per question and answer.",
    tables: ["poll_reads", "poll_daily"], newest: "select max(read_at) as newest from poll_daily", rule: { kind: "hours", hours: 36 },
    coverage: { sql: "select (select count(distinct day) from poll_daily where day >= current_date - 7)::int as n, 7 as of", of: "days of the last week with a stored average" },
    validity: [{ id: "range", text: "daily averages outside 0 to 100 or counting no polls", sql: "select count(*)::int as bad from poll_daily where pct < 0 or pct > 100 or polls < 1" }],
    usedBy: "nothing on a page yet: kept so a politics calibration (poll average against Kalshi and Polymarket approval and generic-ballot ladders) can be registered on what the site held each day", source: "VoteHub's public poll list, from the site's kept read (kv feed:votehub-polls), written by the bets5-verdicts job (no request)",
  },
  {
    id: "marketstack-history", name: "Marketstack 15-year histories", what: "Up to fifteen years of daily bars per ticker, packed one row a ticker.",
    tables: ["marketstack_bars"], newest: "select max(fetched_at) as newest from marketstack_bars", rule: { kind: "hours", hours: 72 },
    coverage: { sql: "select (select count(*) from marketstack_bars)::int as n, (select count(*) from marketstack_tickers where us)::int as of", of: "US tickers in Marketstack's directory read so far" },
    // dataaudit9: impossible ranges in the stored history blobs (one row per ticker).
    validity: [{ id: "range", text: "tickers whose stored history has no bars, ends before it starts, or ends in the future", sql: "select count(*)::int as bad from marketstack_bars where n <= 0 or first_day > last_day or last_day > current_date + 1" }],
    usedBy: "nothing yet: the accuracy check that would allow display waits for 200 tickers", source: "Marketstack (owner's paid plan)",
  },
  {
    // cause1 (2026-12-30): past headlines for the study of what makes a stock jump. Counts only are ever shown.
    id: "cause-news", name: "Past headlines (research only)", what: "Times, tickers and headlines of past news stories around days drawn by lot, for our own study of what makes a stock jump. Never shown.",
    tables: ["cause_news"], newest: "select max(read_at) as newest from cause_news", rule: { kind: "none", why: "read once and kept; it stops when the drawn days are done" },
    validity: [
      { id: "aside", text: "windows set aside because the feed called the request wrong", sql: "select count(*)::int as bad from cause_news where why is not null" },
      { id: "closed", text: "windows inside 2023 or 2024, which stay closed", sql: "select count(*)::int as bad from cause_news where from_at < '2025-01-01' and to_at >= '2023-01-02'", level: "red" },
    ],
    usedBy: "our own research only; on no page", source: "the news feed of the site's market-data key (Alpaca), cause-news.yml, off until switched on",
    waiting: "built, off: owner decision (/api/jobs?mode=cause-news-on)", waitsOn: "cause-news-mode",
  },
  {
    // cause2 (2026-12-30): when a day's move began and how much was left, for the study of what makes a stock jump. Counts only are ever shown.
    id: "cause-minutes", name: "When a day's move began (research only)", what: "For days drawn by lot since 2019: how much of a stock's move was there at set times, when it began and how much was left, worked out from past minute prices that are not kept. For our own study of what makes a stock jump. Never shown.",
    tables: ["cause_minutes"], newest: "select max(read_at) as newest from cause_minutes", rule: { kind: "none", why: "read once and kept; it stops when its list is done" },
    validity: [
      { id: "closed", text: "days of 2023 or 2024, which stay closed", sql: "select count(*)::int as bad from cause_minutes where from_day < '2025-01-01' and to_day >= '2023-01-01'", level: "red" },
      { id: "aside", text: "requests set aside, with the reason kept beside them", sql: "select count(*)::int as bad from cause_minutes where why is not null" },
      { id: "empty", text: "requests read in which no stock had a usable price", sql: "select count(*)::int as bad from cause_minutes where done and usable = 0" },
    ],
    usedBy: "our own research only; on no page", source: "past prices of the site's market-data key (Alpaca), cause-minutes.yml, off until switched on",
    waiting: "built, off: owner decision (/api/jobs?mode=cause-minutes-on)", waitsOn: "cause-minutes-mode",
  },
  {
    // cause3 (2026-12-30): the companies' own news papers for the study of what makes a stock jump. Counts only are ever shown.
    id: "cause-papers", name: "Companies' own news papers (research only)", what: "Titles and first paragraphs of companies' news papers to the SEC, beside days drawn by lot, for our own study of what makes a stock jump. Never shown.",
    tables: ["cause_papers"], newest: "select max(read_at) as newest from cause_papers", rule: { kind: "none", why: "read once and kept; it stops when its list is done" },
    validity: [
      { id: "closed", text: "papers of 2023 or 2024, which stay closed", sql: "select count(*)::int as bad from cause_papers p join sec_filings f on f.accession = p.accession where f.filed between '2023-01-01' and '2024-12-31'", level: "red" },
      { id: "clock", text: "papers whose own time is more than a minute from the stored one", sql: "select count(*)::int as bad from cause_papers where abs(off_min) > 1" },
      { id: "shape", text: "papers set aside because no words were found in them", sql: "select count(*)::int as bad from cause_papers where status = 'aside' and why in ('not in the expected shape', 'no words found in it')" },
    ],
    usedBy: "our own research only; on no page", source: "the SEC's own file of each paper, cause-papers.yml, off until switched on; last in line after the other filing readers",
    waiting: "built, off: owner decision (/api/jobs?mode=cause-papers-on)", waitsOn: "cause-papers-mode",
  },
  {
    // fund1 (2026-12-30): what managers of $100 million and more held at each quarter's end. Read by the tab "Hedge funds and other big investors" (fund2).
    id: "fund-holdings", name: "What funds hold (13F reports)", what: "Stocks held at a quarter's end by every manager who must report them, as filed up to 45 days later: no shorts, no price paid, no day of purchase; and what changed between the two newest quarters.",
    tables: ["fund_managers", "fund_stocks", "fund_reports", "fund_stock_quarters"], kv: ["fund-holdings", "fund-lists", "fund-compare"], newest: "select max(quarter)::text as newest from fund_reports", rule: { kind: "hours", hours: 200 * 24 },
    validity: [
      { id: "closed", text: "reports for a quarter that touches 2023 or 2024, which stay closed", sql: "select count(*)::int as bad from fund_reports where quarter > '2022-09-30' and quarter < '2025-03-31'", level: "red" },
      { id: "two-first", text: "managers with two first reports for one quarter", sql: "select count(*)::int as bad from (select cik from fund_reports where role = 'first' group by cik, quarter having count(*) > 1) x", level: "red" },
      { id: "lines", text: "first reports whose lines are not as many as their own summary says", sql: "select count(*)::int as bad from fund_reports where role = 'first' and stated_lines is not null and stated_lines <> lines" },
      { id: "unit", text: "reports whose unit (dollars or thousands) could not be told", sql: "select count(*)::int as bad from fund_reports where unit_why = 'unit not clear'" },
    ],
    usedBy: "the tab Hedge funds and other big investors, and one line on a stock's page; no rating", source: "the SEC's quarterly sets of 13F reports, fund-holdings.yml, off until switched on; last in line after every other SEC reader",
    waiting: "built, off: owner decision (/api/jobs?mode=fund-holdings-on)", waitsOn: "fund-holdings-mode",
  },
  {
    // earn6 (2026-12-30): what the "Company documents" part of the Catalysts page shows, and the two stores behind the next steps.
    id: "company-trends", name: "Turns in companies' reported figures", what: "Which companies' sales growth, profit margin or share count has just turned, and in which industries most turn the same way, from the reports already stored. No price is read.",
    tables: [], kv: ["company-trends", "company-trends-stocks"], newest: "select max(at) as newest from kv where key = 'company-trends'", rule: { kind: "hours", hours: 96 },
    validity: [{ id: "closed", text: "turns that became known in 2023 or 2024, which stay closed", sql: "select count(*)::int as bad from kv, jsonb_array_elements(value->'turns') t where key = 'company-trends' and t->>'filed' between '2023-01-01' and '2024-12-31'", level: "red" }],
    usedBy: "Catalysts, Company documents; one line on each stock page", source: "the stored figures of yearly and quarterly reports, worked out once a weekday (company-trends.yml); no request",
  },
  {
    id: "company-figures", name: "First-filed figures of every company", what: "For each quarter since the end of 2019, what a company's report first said: sales, profit, plant spending, inventories, money owed by customers, debt due soon and cash.",
    tables: ["company_figures"], newest: "select max(read_at) as newest from company_figures", rule: { kind: "hours", hours: 96 },
    validity: [{ id: "early", text: "companies with a quarter filed before it ended", sql: "select count(*)::int as bad from company_figures c where exists (select 1 from jsonb_array_elements(c.rows) r where r->>0 < r->>1)", level: "red" }],
    usedBy: "Company documents (sales, margin and share count); the other figures wait for their own count", source: "the SEC's figures file the site already downloads for each stock page; no request of its own",
    waiting: "built, off: owner decision (/api/jobs?mode=company-figures-on)", waitsOn: "company-figures-mode",
  },
  {
    // earn8 (2026-12-31): six more figures of each quarter, and what stock pages and the filings search show from them.
    id: "company-figures-more", name: "Six more first-filed figures of every company", what: "For each quarter since the end of 2019, as first reported: cash from the business, sales, gross and operating margin, share count and book value.",
    tables: ["company_figures_more"], newest: "select max(read_at) as newest from company_figures_more", rule: { kind: "hours", hours: 96 },
    validity: [{ id: "early", text: "companies with a quarter filed before it ended", sql: "select count(*)::int as bad from company_figures_more c where exists (select 1 from jsonb_array_elements(c.rows) r where r->>0 < r->>1)", level: "red" }],
    usedBy: "What the numbers show", source: "the SEC's figures file the site already downloads for each stock page; no request of its own",
    waiting: "built, off: owner decision (/api/jobs?mode=number-figures-on)", waitsOn: "number-figures-mode",
  },
  {
    id: "number-trends", name: "What the numbers show", what: "For each company, the trends its own reported figures show over five to nine quarters: sales growth slowing, more left of each sale, cash running low, more or fewer shares. No price is read.",
    tables: [], kv: ["number-trends", "number-trends-stocks"], newest: "select max(at) as newest from kv where key = 'number-trends'", rule: { kind: "hours", hours: 96 },
    validity: [{ id: "paper", text: "lines whose newest report is not linked", sql: "select count(*)::int as bad from kv, jsonb_each(value) e, jsonb_array_elements(e.value->'lines') l where key = 'number-trends-stocks' and l->'to'->>'url' is null" }],
    usedBy: "stock pages; Catalysts, Company documents", source: "the stored figures of yearly and quarterly reports, worked out once a weekday (company-trends.yml); no request",
    waiting: "built, off: owner decision (/api/jobs?mode=number-trends-on)", waitsOn: "number-trends-mode",
  },
  {
    id: "company-signs", name: "Worth checking in company papers", what: "For each company, papers of the last 12 months that said a report would be late or that old figures can no longer be relied on, cash running low, and what came afterwards. While its own switch is on, also what the company writes about doubt that it can go on and about weak checks on its figures. No price is read.",
    tables: [], kv: ["company-signs", "company-signs-stocks"], newest: "select max(at) as newest from kv where key = 'company-signs'", rule: { kind: "hours", hours: 96 },
    validity: [{ id: "paper", text: "signs whose paper is not linked, or is of 2023 or 2024, which stay closed", sql: "select count(*)::int as bad from kv, jsonb_each(value) e, jsonb_array_elements(e.value->'signs') s where key = 'company-signs-stocks' and s ? 'paper' and (s->'paper'->>'url' is null or s->'paper'->>'day' < '2025-01-01')", level: "red" }],
    usedBy: "stock pages; Catalysts, Company documents", source: "dates and kinds of papers already held, worked out once a weekday (company-trends.yml); no request",
    waiting: "built, off: owner decision (/api/jobs?mode=company-signs-on)", waitsOn: "company-signs-mode",
  },
  {
    id: "report-said", name: "The sentence on doubt or weak controls, picked from each new report", what: "One row a company, its newest report: the first sentence that says there is doubt that it can go on, or that its checks on its figures are weak. Kept for a test that is read from 15 April 2027, and shown nowhere before. At most 4 MB; a row goes after 400 days.",
    tables: [], newest: "select max(at) as newest from kv where key like 'report-said:%'", rule: { kind: "hours", hours: 24 * 14 },
    usedBy: "the test of picked sentences only", source: "the reports the filings reader reads anyway (filings-features.yml); no request of its own",
    waiting: "built, off: owner decision (/api/jobs?mode=report-said-on)", waitsOn: "report-said-mode",
  },
  {
    id: "report-names", name: "Sentences that name another listed company, from each new report", what: "For each company's newest yearly and newest quarterly report, the few sentences that name another listed company, such as a customer, a supplier, a partner or a rival. Kept for a test that is read from 15 April 2027, and shown nowhere before. At most 20 MB; a row goes after 400 days.",
    tables: ["report_names"], newest: "select max(at) as newest from report_names", rule: { kind: "hours", hours: 24 * 14 },
    validity: [
      { id: "closed", text: "reports filed in 2023 or 2024, which stay closed", sql: "select count(*)::int as bad from report_names where filed between '2023-01-01' and '2024-12-31'", level: "red" },
      { id: "whole", text: "reports with more than five sentences or one over 400 characters", sql: "select count(*)::int as bad from report_names where jsonb_array_length(said) > 5 or exists (select 1 from jsonb_array_elements(said) s where length(s->>2) > 400)", level: "red" },
    ],
    usedBy: "the test of who names whom only", source: "the reports the filings reader reads anyway (filings-features.yml); no request of its own",
    waiting: "built, off: owner decision (/api/jobs?mode=report-names-on)", waitsOn: "report-names-mode",
  },
  {
    id: "report-words", name: "Words of yearly and quarterly reports", what: "How much of each report is new against the company's last four, and short passages about demand, prices, hiring, layoffs, backlog, supply, customers and going-concern doubt. Its finders are not tested yet, so nothing of it is shown.",
    tables: ["report_words"], kv: ["report-words"], newest: "select max(read_at) as newest from report_words", rule: { kind: "hours", hours: 96 },
    validity: [
      { id: "closed", text: "reports filed in 2023 or 2024, which stay closed", sql: "select count(*)::int as bad from report_words where filed between '2023-01-01' and '2024-12-31'", level: "red" },
      { id: "whole", text: "reports with more than 12 passages or a passage over 300 characters", sql: "select count(*)::int as bad from report_words where jsonb_array_length(passages) > 12 or exists (select 1 from jsonb_array_elements(passages) p where length(p->>3) > 300)", level: "red" },
      { id: "shape", text: "reports set aside because none of their parts was found", sql: "select count(*)::int as bad from report_words where status = 'aside' and why = 'none of its parts was found'" },
    ],
    usedBy: "nothing yet", source: "the SEC's own file of each report, company-words.yml, off until switched on; last in line after every other SEC reader",
    waiting: "built, off: owner decision (/api/jobs?mode=report-words-on)", waitsOn: "report-words-mode",
  },
  {
    // rise8 (2026-12-30): which 20 stocks move most like each stock, worked out once a week from stored closes.
    id: "like-movers", name: "Stocks that move alike", what: "For each US stock the site lists, the 20 stocks whose daily moves were most like its own over the last year.",
    tables: ["like_movers"], newest: "select max(made_at) as newest from like_movers", rule: { kind: "hours", hours: 400 },
    validity: [{ id: "short", text: "weekly lists that cover fewer than 2,000 stocks", sql: "select count(*)::int as bad from like_movers where stocks < 2000" }],
    usedBy: "the stocks that moved with it, on stock pages and the Spikes list", source: "worked out from the site's own stored closes (rise-movers.yml, Saturdays; no request)",
  },
  {
    // sig24 (2026-12-30): which exchange sessions the stored histories lack, and the closes added for them from other stores.
    id: "history-gaps", name: "Missing sessions of the long price history", what: "The exchange sessions a stored 15-year history lacks, and the closes added for them from prices the site already held.",
    tables: ["history_gaps", "history_fills", "universe_fixes"], newest: "select max(checked_at) as newest from history_gaps", rule: { kind: "none", why: "written when a history is stored or filled" },
    validity: [
      { id: "session-missing", level: "amber", text: "sessions missing from 1% or more of the stored histories", sql: GAP_ALARM_SQL },
      { id: "daily-session-missing", level: "amber", text: "recent sessions missing from the daily rows of 25 or more of the 500 most traded names", sql: EOD_ALARM_SQL },
      { id: "other-listing", level: "amber", text: "histories whose answer carried another market's rows under the ticker (left out)", sql: MIXED_ALARM_SQL },
      { id: "wrong-closes", level: "amber", text: "histories with five or more closes that are not the price the site's own stores hold", sql: WRONG_ALARM_SQL },
    ],
    usedBy: "the stock studies' price export, once its switch is on (/api/jobs?mode=history-fills-on)", source: "the site's own stores (no request)",
  },
  {
    // marketstack2 round 2 (2026-12-19): every Marketstack figure kept as a series with the time it was known (models read it).
    id: "marketstack-asof", name: "Marketstack as-of series", what: "1-minute (or 15-minute) bars of the starred stocks, BUY rows and Today's board stocks, a half hour apart while the market is open, the bars pages read, and index levels, bond yields and commodity prices, each with the time it was known.",
    tables: ["marketstack_asof"], kv: ["ms-bar:"], newest: "select max(known_at) as newest from marketstack_asof", rule: { kind: "hours", hours: 80 },
    validity: [
      { id: "known-before-as-of", text: "rows written before their own time", sql: "select count(*)::int as bad from marketstack_asof where known_at < as_of - interval '1 minute'" },
      { id: "non-positive", text: "figures at or below zero (prices and index levels)", sql: "select count(*)::int as bad from marketstack_asof where series <> 'bond' and not (value > 0)" },
      // The truth route: each bar of the realtime pass beside the site's other live price read at the same moment.
      { id: "disagrees-with-live", level: "amber", text: "bars of the last 7 days outside the price check's band (0.5%, 2% under $5) against the site's own live price read at the same moment", sql: "select count(*)::int as bad from marketstack_asof where series like 'intraday-%' and known_at > now() - interval '7 days' and extra->'other' is not null and (extra->'other'->>'price')::float8 > 0 and abs(value / (extra->'other'->>'price')::float8 - 1) > (case when (extra->'other'->>'price')::float8 < 5 then 0.02 else 0.005 end)" },
    ],
    usedBy: "the Stocks tab's every-listing rows and a stock page's Marketstack line (through ms-bar copies); models through /api/jobs?marketstack=asof", source: "Marketstack's intraday/latest (one request a half hour, marketstack.yml) and its index, bond and commodity reads",
  },
  {
    id: "tiingo-history", name: "Tiingo research histories", what: "Daily bars for a fixed random sample that includes companies that no longer trade.",
    tables: ["tiingo_bars", "tiingo_frame"], newest: "select max(fetched_at) as newest from tiingo_bars", rule: { kind: "hours", hours: 35 * 24 },
    coverage: { sql: "select (select count(*) from tiingo_bars)::int as n, 2400 as of", of: "the 2,400-ticker sample two registered tests wait for" },
    usedBy: "nothing yet: two registered tests wait for the full sample (licence: internal research only)", source: "Tiingo free plan", waiting: "400 new tickers a month on the free plan; $30 for one month finishes it (owner decision)",
  },
  {
    id: "pit-store", name: "Point-in-time series", what: "Sector, country, coin and currency closes, rates, funding and positioning, each value with when it was known.",
    tables: ["observations", "series"], newest: "select max(fetched_at) as newest from observations", rule: { kind: "hours", hours: 30 },
    validity: [{ id: "future-known", text: "values known after they were fetched", sql: "select count(*)::int as bad from observations where known_at > fetched_at + interval '1 hour' and fetched_at > now() - interval '3 days'" }],
    usedBy: "chart markers (funding, rate changes, COT extremes), the feature store and, when switched on, the lines on households, bitcoin fund money and the coins' options gauge; the series catalogue is read by nothing", source: "Yahoo, Deribit, BIS, OFR, CFTC, FRED vintages, TFTC, New York Fed",
  },
  {
    id: "features-daily", name: "Feature store (models4)", what: "Fifteen computed cross-asset features a day.",
    tables: ["features_daily"], newest: "select max(written_at) as newest from features_daily", rule: { kind: "hours", hours: 30 },
    validity: [{ id: "known-at-compute", level: "amber", text: "rows on the newest day whose 'known at' is the time they were computed, not when their inputs were known, so the look-ahead check cannot fire (defect D8; the writer sets it from the inputs since stage B, so new rows pass)", sql: "select count(*)::int as bad from features_daily where day = (select max(day) from features_daily) and abs(extract(epoch from (known_at - written_at))) < 120" }],
    usedBy: "the health route only; no model or page reads it yet", source: "computed from the point-in-time series",
  },
  // ---------------------------------------------------------------- datafound stage B (migration 0088)
  {
    id: "security-master", name: "Security master", what: "One id per security that survives a ticker change, with its dated ticker and vendor spellings.",
    tables: ["securities", "security_ids"], newest: "select max(updated_at) as newest from securities", rule: { kind: "hours", hours: 36 },
    coverage: { sql: "select (select count(*) from securities where active)::int as n, null::int as of", of: "active securities (the listing master's rows)" },
    validity: [
      { id: "two-open-tickers", text: "securities with more than one open ticker", sql: "select count(*)::int as bad from (select security_id from security_ids where scheme = 'ticker' and valid_to is null group by security_id having count(*) > 1) x" },
      { id: "ticker-two-owners", text: "tickers open for two securities at once", sql: "select count(*)::int as bad from (select value from security_ids where scheme = 'ticker' and valid_to is null group by value having count(*) > 1) x" },
    ],
    usedBy: "nothing yet: model owners switch to it through their own registered change", source: "the listing master, the SEC ticker list and Marketstack's queue, already stored",
  },
  {
    id: "snapshots", name: "Point-in-time snapshots", what: "Stores that are overwritten in place (earnings dates, short interest, curves, flows, listing flags), kept each time they change.",
    tables: ["snapshots"], newest: "select max(known_at) as newest from snapshots", rule: { kind: "hours", hours: 72 },
    usedBy: "nothing yet: history tests that need what was known on a past day", source: "copies of kv stores",
  },
  {
    id: "asset-features", name: "Per-asset feature table (f1)", what: "Returns, averages, RSI, ATR, volatility, relative volume and 52-week range per stock per session, one definition each.",
    tables: ["asset_features_daily"], newest: "select max(day)::text as newest from asset_features_daily", rule: { kind: "sessions", sessions: 2 },
    coverage: { sql: "select (select count(distinct security_id) from asset_features_daily where day = (select max(day) from asset_features_daily))::int as n, (select count(distinct symbol) from closes_daily where day = (select max(day) from closes_daily))::int as of", of: "stocks with a close on the newest session" },
    usedBy: "nothing yet: model owners switch to it through their own registered change", source: "computed from closes_daily, screen_days and marketstack_eod",
    waiting: "the writer is off until the owner switches it on (/api/jobs?mode=features-on; about 30 values per stock a session)",
  },
  // ---------------------------------------------------------------- datafound stage C (migration 0089)
  {
    id: "sec-filings", name: "SEC filing history", what: "Each company's filings since 2019 (results, officer changes, insider forms, quarterly reports, offerings) with the time each became public.",
    tables: ["sec_filings"], newest: "select max(first_seen) as newest from sec_filings", rule: { kind: "hours", hours: 72 },
    nulls: { from: "from sec_filings where form in ('8-K', '10-Q', '10-K', '4') and filed >= current_date - 7", columns: ["accepted_at", "primary_doc", "report_date"], window: "8-K, 10-Q, 10-K and Form 4 filings of the last 7 days" },
    coverage: { sql: "select (select count(distinct cik) from sec_filings)::int as n, (select count(distinct cik) from securities where active and kind in ('s', 'a') and cik is not null)::int as of", of: "listed companies with an SEC number" },
    validity: [{ id: "accepted-before-filed", level: "amber", text: "filings whose acceptance time is more than five days from their filing day (a date or time-zone reading gone wrong)", sql: "select count(*)::int as bad from sec_filings where accepted_at is not null and abs(extract(epoch from (accepted_at - filed::timestamptz))) > 5 * 86400 and first_seen > now() - interval '7 days'" },
      // earn3: the column against the SEC's own text beside it. Amber until the stored rows are mended (/api/jobs?clock=mend).
      { id: "clock-late", level: "amber", text: "filings of the last 7 days whose stored time is not the one the SEC's own text gives (4 to 5 hours late)", sql: `select count(*)::int as bad from sec_filings f where first_seen > now() - interval '7 days' and ${rawMomentSql("f")} is distinct from accepted_at and accepted_at is not null and ${hasRawSql("f")}` }],
    usedBy: "the J1 filing-reaction store and the filings search on the Catalysts page", source: "SEC EDGAR filing lists the site's existing readers already fetch; the backfill of the other listed companies is built, off: owner decision",
  },
  {
    id: "early-filings", name: "SEC filings, 2011 to 2018", what: "The day and the kind of each listed company's filings before 2019, one packed row a company. A company not read in full is marked, never shown as one with no filings.",
    tables: ["early_filings"], newest: "select max(read_at) as newest from early_filings", rule: { kind: "none", why: "past years, read once" },
    coverage: { sql: "select count(*) filter (where why is null)::int as n, count(*)::int as of from early_filings", of: "companies asked so far, read in full" },
    validity: [{ id: "marked-with-body", text: "companies marked as not read in full that still hold filings", sql: "select count(*)::int as bad from early_filings where why is not null and (n > 0 or body <> '')" }],
    usedBy: "nothing yet: the study of what made stocks go up reads it once the 2019 check passes", source: "SEC EDGAR filing lists and their older pages",
    waiting: "the reader is off until the owner switches it on (/api/jobs?mode=filings-before-2019-on; about 6,000 SEC requests once)", waitsOn: "filings-before-2019-mode",
  },
  {
    id: "insider-trades", name: "Insider trade history (Form 4)", what: "Every insider purchase and sale the site has read, kept past the 12 newest per company.",
    tables: ["insider_trades"], newest: "select max(first_seen) as newest from insider_trades", rule: { kind: "hours", hours: 72 },
    nulls: { from: "from insider_trades where first_seen > now() - interval '30 days'", columns: ["trade_day", "price", "shares", "owned_after"], window: "trades read in the last 30 days" },
    // dataaudit9: a trade dated after its own filing, or in the future, or a negative price or share count.
    validity: [
      { id: "after-filing", text: "insider trades dated after the filing that reports them, or in the future", sql: "select count(*)::int as bad from insider_trades where trade_day > coalesce(filed, current_date) + 1 or trade_day > current_date + 1" },
      { id: "negative", text: "insider trades with a negative price or a share count at or below zero", sql: "select count(*)::int as bad from insider_trades where price < 0 or shares <= 0" },
      // audit12: the parser (outside/sec-form4.ts) stores no negative figure, so a row this rule finds is a filing that
      // reports zero shares on a line, or a row kept from before that guard. The Signal card leaves such rows out
      // (learn/feature-gate.ts ROW_RULES) instead of switching off; each one is listed by
      // /api/collect?only=audit1&family=fundamentals (insider-bad-rows).
    ],
    usedBy: "the J2 join view (insider_short_join); nothing on a page yet", source: "SEC Form 4 documents, as the insider-filings reader reads them",
  },
  {
    id: "halts-history", name: "Trading halt history", what: "Every halt the Nasdaq Trader feed showed, with its code and restart time, kept after the 60 days the halts store keeps.",
    tables: ["halts"], newest: "select max(first_seen) as newest from halts", rule: { kind: "hours", hours: 96 },
    usedBy: "the J5 halts description (registered); nothing on a page yet", source: "copied from the stored halts (Nasdaq Trader feed)",
  },
  {
    id: "short-interest-history", name: "Short-interest history", what: "Every FINRA short-interest report the site read, kept after the six the short-interest store keeps.",
    tables: ["short_interest_reports"], newest: "select max(settle_date)::text as newest from short_interest_reports", rule: { kind: "hours", hours: 24 * 21 },
    nulls: { from: "from short_interest_reports where settle_date > current_date - 20", columns: ["days_to_cover", "avg_daily_volume", "previous_shares"], window: "reports settled in the last 20 days" },
    // dataaudit9: the last 60 days of reports (the key leads with the settle date, so this reads only them).
    validity: [{ id: "impossible", text: "short interest reports in the last 60 days with negative shares, negative days to cover, or a settle date in the future", sql: "select count(*)::int as bad from short_interest_reports where settle_date > current_date - 60 and (short_shares < 0 or previous_shares < 0 or days_to_cover < 0 or avg_daily_volume < 0 or settle_date > current_date + 1)" }],
    usedBy: "the J2 join view (insider_short_join); nothing on a page yet", source: "copied from the stored FINRA reports",
  },
  {
    id: "fails-to-deliver", name: "Fails to deliver", what: "The SEC's twice-monthly counts of shares not delivered on time, for the scan's stocks.",
    tables: ["fails_to_deliver"], newest: "select max(settle_day)::text as newest from fails_to_deliver", rule: { kind: "hours", hours: 24 * 40 },
    validity: [{ id: "negative-fails", text: "rows with a negative count", sql: "select count(*)::int as bad from fails_to_deliver where quantity < 0" }],
    usedBy: "nothing yet: offered to the squeeze and sentiment owners", source: "SEC fails-to-deliver files (public domain), read on the deployed server only",
    waiting: "built, off: owner decision (/api/jobs?mode=ftd-on)", waitsOn: "ftd-mode",
  },
  {
    id: "filing-reactions", name: "Results-filing reactions (J1)", what: "Each results filing (8-K item 2.02) joined to the session its news reached the price, with that session's return and SPY's. The rows made before 2026-12-30 read the SEC's time 4 to 5 hours late: they are not aligned, and no study may read them.",
    tables: ["filing_reactions"], newest: "select max(computed_at) as newest from filing_reactions", rule: { kind: "hours", hours: 96 },
    // dataaudit9: a return below -100% cannot happen; one over +500% in a day is a price-basis error far more often.
    validity: [{ id: "impossible", text: "filing reactions with a return at or below -100% or above +500%", sql: "select count(*)::int as bad from filing_reactions where ret <= -1 or spy_ret <= -1 or ret > 5" }],
    usedBy: "the registered J1 test only", source: "computed from sec_filings and closes_daily",
  },
  // ---------------------------------------------------------------- filings (migration 0119)
  {
    id: "filings", name: "What the filings say", what: "Each scan company's 10-K, 10-Q and results releases read for the registered features: how much each filing changed from a year earlier, going-concern and control warnings, restatements, late filings, auditor resignations, what a release says about its forecast (in the company's own sentence), and measures from the filed figures. No filing text is kept.",
    tables: ["filing_companies", "filing_queue", "filing_features", "filing_sections", "filing_changes", "filing_events", "filing_history"], newest: "select max(written_at) as newest from filing_features", rule: { kind: "hours", hours: 72 },
    coverage: { sql: "select (select count(*) from filing_companies where pass1_done)::int as n, (select count(distinct cik) from securities where active and kind in ('s', 'a') and cik is not null)::int as of", of: "listed companies with an SEC number, 2018 onward read" },
    validity: [{ id: "features-before-acceptance", text: "feature rows whose entry session is on or before their acceptance day", sql: "select count(*)::int as bad from filing_features where entry_session is not null and known_at is not null and entry_session < (known_at at time zone 'America/New_York')::date" }],
    usedBy: "the registered filings tests (2026-12-14-filings-*) and the company page's 'What the filings say' panel", source: "SEC EDGAR filing lists and documents, read on the deployed server only through the site's one SEC helper; features computed in GitHub Actions (filings-features.yml). New papers the same day come from the SEC's feed and daily index once that reader is on (/api/jobs?mode=filings-new-on)",
    waiting: "built, off until switched on (/api/jobs?mode=filings-on; about 40,000 SEC requests a day at 2 a second inside the database window until the backfill is done)", waitsOn: "filings-mode",
  },
  // ---------------------------------------------------------------- smalldeals stage B (migration 0091)
  {
    id: "small-deals", name: "Small-company deals", what: "Deals filed by companies priced $0.01 to $5 (8-K items 1.01, 3.02, 7.01 and 8.01, 6-K, Form D, Schedule 13D), each classed strategic, partnership / new market, financing or other, with its terms quoted from the paper; and every filing checked but not kept.",
    tables: ["small_deals", "small_deal_checks"], newest: "select max(first_seen) as newest from small_deals", rule: { kind: "hours", hours: 24 * 5 },
    validity: [{ id: "unknown-class", text: "rows with a class outside strategic, financing, insider, commercial, other", sql: "select count(*)::int as bad from small_deals where cls not in ('strategic', 'financing', 'insider', 'commercial', 'other')" }],
    usedBy: "the Small-company deals tab, the company page's Deals block and the registered forward test (2026-12-14-smalldeals-forward)", source: "SEC EDGAR daily index, filing lists and deal papers (public domain), read on the deployed server only",
    waiting: "built, off: owner decision (/api/jobs?mode=smalldeals-on; about 80 to 120 SEC requests a weekday)", waitsOn: "smalldeals-mode",
  },
  {
    id: "small-deal-leads", name: "Small-company deal leads", what: "Candidates found by a deal phrase (strategic investment, strategic partnership, joint venture ...): band companies' filings from the SEC's full-text search, and stored headlines naming one, until the filing turns up.",
    tables: ["small_deal_leads"], newest: "select max(first_seen) as newest from small_deal_leads", rule: { kind: "hours", hours: 72 },
    validity: [{ id: "unknown-kind", text: "leads that are neither a filing nor a news item", sql: "select count(*)::int as bad from small_deal_leads where kind not in ('filing', 'news')" }],
    usedBy: "the Small-company deals tab (keyword hits, \"From the news, awaiting the filing\") and the deal reader's queue (register 2026-12-14-smalldeals-keyword-discovery)", source: "SEC EDGAR full-text search (public domain), read on the deployed server only; the site's own stored headlines",
  },
  {
    id: "company-newsrooms", name: "Company newsrooms", what: "Band companies' own websites, the newsroom feed or press-release listing found on each, and how reading it went (found, none, robots, refused).",
    tables: ["company_newsrooms"], newest: "select max(coalesce(last_read_at, checked_at, first_seen)) as newest from company_newsrooms", rule: { kind: "hours", hours: 72 },
    validity: [{ id: "unknown-status", text: "rows with a status outside pending, found, none, robots, refused, off-site", sql: "select count(*)::int as bad from company_newsrooms where status not in ('pending', 'found', 'none', 'robots', 'refused', 'off-site')" }],
    usedBy: "the Small-company deals tab (\"From the news, awaiting the filing\")", source: "companies' own websites (robots.txt honoured), read on the deployed server only; sites from the SEC's company record and the companies' own releases",
  },
  {
    id: "ipo-calendar", name: "IPOs and lock-ups (SEC)", what: "Every filing the SEC's daily form index lists under an IPO form (424B4, EFFECT, S-1, F-1 and amendments), and each 424B4 or EFFECT filer checked against its own filing list: IPO or a later offering, its ticker, pricing day and effective day.",
    tables: ["ipo_filings", "ipo_companies"], newest: "select max(first_seen) as newest from ipo_filings", rule: { kind: "hours", hours: 24 * 5 },
    validity: [{ id: "priced-before-2019", text: "filers with a pricing day before 2019 (the reader starts 190 days back)", sql: "select count(*)::int as bad from ipo_companies where priced < '2019-01-01'" }],
    usedBy: "the Catalysts tab (IPO may price, lock-up ends) and the per-ticker catalyst timeline", source: "SEC EDGAR daily index and filing lists (public domain), read on the deployed server only",
  },
  {
    id: "small-deal-prices", name: "Small-company deal prices", what: "Each session's close of every recorded deal's stock and of the benchmark funds, for the deals' forward test.",
    tables: ["small_deal_prices", "small_deal_entries"], newest: "select max(day)::text as newest from small_deal_prices", rule: { kind: "sessions", sessions: 3 },
    validity: [
      { id: "non-positive-close", text: "rows with a close of zero or less", sql: "select count(*)::int as bad from small_deal_prices where close <= 0" },
      { id: "entered-without-close", text: "forward entries marked entered with no entry close", sql: "select count(*)::int as bad from small_deal_entries where status = 'entered' and not (entry_close > 0)" },
    ],
    usedBy: "the deals' registered forward test (2026-12-14-smalldeals-forward; smalldeals-4: entries in small_deal_entries, migration 0128) and its counts on the Small-company deals tab", source: "the Under $10 wide list, universe_names and closes_daily (the site's own stores)",
    waiting: "starts with the first recorded deal (the deals reader is off: owner decision)",
  },
  {
    id: "facts", name: "Facts table", what: "A point-in-time table for single facts, created with the store and never written.",
    tables: ["facts"], newest: "select max(fetched_at) as newest from facts", rule: { kind: "none", why: "never written by design so far" },
    usedBy: "nothing", source: "none",
  },
  // ---------------------------------------------------------------- company figures and per-stock events
  {
    id: "forward-ledger", name: "Forward-test ledger", what: "Every reading the site wrote down before the outcome, and its grade: the source of every badge.",
    tables: ["estimates"], newest: "select max(made_at) as newest from estimates", rule: { kind: "hours", hours: 2 },
    validity: [{ id: "graded-before-made", text: "readings graded before they were written", sql: "select count(*)::int as bad from estimates where graded_at < made_at and made_at > now() - interval '7 days'" }],
    usedBy: "every forward record and badge on the site", source: "the site's own models",
  },
  {
    id: "congress", name: "Congress trades", what: "House members' trade disclosures since 2022.",
    tables: ["congress_filings", "congress_trades"], newest: "select max(read_at) as newest from congress_filings", rule: { kind: "hours", hours: 72 },
    // dataaudit9: filings of the last 90 days (indexed on filing_date): a trade after its own filing, an amount band
    // upside down, a price at or below zero.
    validity: [{ id: "impossible", text: "House trades filed in the last 90 days dated after their filing, with the amount band upside down, or with a price at or below zero", sql: "select count(*)::int as bad from congress_trades where filing_date > current_date - 90 and (tx_date > filing_date + 1 or amount_lo > amount_hi or px_trade <= 0 or px_disclosed <= 0)" }],
    usedBy: "the Politicians tab, the evidence block, what changed", source: "House Clerk disclosures (public)",
  },
  {
    id: "senate", name: "Senate trades", what: "Senators' periodic transaction reports from eFD (owner accepted its agreement 2026-12-14), read once a day.",
    tables: ["senate_filings", "senate_trades"], newest: "select max(first_seen) as newest from senate_filings", rule: { kind: "hours", hours: 72 },
    // dataaudit9: filings of the last 90 days (indexed on filed).
    validity: [{ id: "impossible", text: "Senate trades filed in the last 90 days dated after their filing or with the amount band upside down", sql: "select count(*)::int as bad from senate_trades where filed > current_date - 90 and (tx_date > filed + 1 or amount_lo > amount_hi)" }],
    usedBy: "the Politicians tab's Senate section", source: "Senate eFD disclosures (public)",
  },
  {
    id: "news", name: "News headlines", what: "Headlines from about thirty feeds, kept 180 days.",
    tables: ["news_items"], newest: "select max(fetched) as newest from news_items", rule: { kind: "hours", hours: 2 },
    validity: [{ id: "future", text: "stories dated more than an hour in the future", sql: "select count(*)::int as bad from news_items where fetched > now() - interval '1 day' and published > now() + interval '1 hour'" }],
    usedBy: "the news stream, coverage spikes, sentiment, chart markers", source: "about thirty publisher and government feeds",
  },
  {
    id: "short-interest", name: "Short interest", what: "FINRA's twice-monthly short interest for every site stock.",
    tables: [], kv: ["short-interest:"], newest: kvLikeAt("short-interest:"), rule: { kind: "hours", hours: 20 * 24 },
    usedBy: "squeeze, explosive4, swing2, the Screener, drivers, sentiment", source: "FINRA (public)",
  },
  {
    id: "earnings-calendar", name: "Earnings dates", what: "The next earnings date per company (no dated history kept).",
    tables: [], kv: ["catalysts-calendar"], newest: kvAt("catalysts-calendar"), rule: { kind: "hours", hours: 36 },
    usedBy: "explosive4, squeeze, catalyst size, implied move", source: "Alpha Vantage (25 a day), Yahoo",
  },
  {
    id: "eps-estimates", name: "EPS estimates, point in time",
    what: "Each company's consensus EPS estimate for its next report as Alpha Vantage's calendar gave it, a new row each time it changes (learn7, migration 0346): the revision history later tests need. Starts 2026-12-21; nothing before is kept.",
    tables: ["eps_estimates"], newest: "select max(seen_at) as newest from eps_estimates", rule: { kind: "hours", hours: 72 },
    coverage: { sql: "select (select count(distinct symbol) from eps_estimates where report_date >= current_date)::int as n, (select count(distinct symbol) from eps_estimates)::int as of", of: "companies with an estimate for a report still ahead" },
    validity: [{ id: "estimate-after-report", text: "estimates first seen after their own report day", sql: "select count(*)::int as bad from eps_estimates where seen_at::date > report_date + 1" }],
    usedBy: "stored for later registered tests of estimate revisions (none yet)", source: "Alpha Vantage earnings calendar (the read the Catalysts step already makes; no extra request)",
  },
  {
    id: "earnings-date-check", name: "Earnings dates: how often they were right",
    what: "Each earnings date the Catalysts tab stored before the event, against the results filing actually seen (SEC 8-K item 2.02 filed the session before, on, or after the stored date). Coverage reads: stored dates that matched, of those with a results filing seen within 45 days.",
    tables: [], kv: ["catboll-earnings-check"], newest: kvAt("catboll-earnings-check"), rule: { kind: "hours", hours: 30 },
    coverage: { sql: "select coalesce((value->>'onDate')::int, 0) as n, coalesce((value->>'onDate')::int, 0) + coalesce((value->>'moved')::int, 0) as of from kv where key = 'catboll-earnings-check'", of: "stored earnings dates with a results filing seen within 45 days (dates with none seen are counted apart in the kv row)" },
    usedBy: "Data status (an accuracy figure for the Catalysts tab's earnings dates)", source: "the site's own forward record (estimates c5-cal) and stored SEC filings",
  },
  {
    id: "dividends", name: "Dividend profiles", what: "About twelve years of monthly closes and every dividend, per listing.",
    tables: ["dividend_profiles"], newest: "select max(read_at) as newest from dividend_profiles", rule: { kind: "hours", hours: 48 },
    usedBy: "the Dividends tab", source: "Yahoo chart events",
  },
  {
    // value1 (2026-12-14): the Undervalued list, rebuilt from stored figures after each session's closes (one list kept).
    id: "value-rows", name: "Undervalued list", what: "Every ranked stock's value score, ratios, quality figures, context and BUY / NOT A BUY verdict, from the newest build.",
    tables: ["value_rows"], kv: ["value1-view", "value1-not-ranked", "value1-bench", "value1-verdict", "value1-judged"], newest: "select max(built_at) as newest from value_rows", rule: { kind: "hours", hours: 72 },
    nulls: { from: "from value_rows", columns: ["market_value", "pe", "fwd_pe", "ev_ebit", "pb", "fcf_yield", "div_yield", "fscore", "altman_z", "short_pct", "mood"], window: "the newest build" },
    // audit1 (2026-12-21): the Dividends tab marks a trailing yield of 25% or more "check the figure"; Undervalued showed five bare (SUPN 25.5% from one payment, AD 57.5% from specials). None should be shown now (value/dividend-yield.ts).
    validity: [{ id: "yield-unchecked", level: "amber", text: "Undervalued rows showing a dividend yield of 25% or more (a figure the Dividends tab marks to be checked)", sql: "select count(*)::int as bad from value_rows where div_yield >= 0.25" }],
    usedBy: "the Undervalued tab and each stock page's Value block", source: "the site's own stores (SEC copies, closes, Dividends month bars, context tables)",
  },
  {
    id: "dividend-marks", name: "Dividend monthly marks", what: "Each payer's figures and untested safety score, written once a month and never rewritten: the forward record two registered dividend tests are judged on.",
    tables: ["dividend_marks"], newest: "select max(written_at) as newest from dividend_marks", rule: { kind: "hours", hours: 24 * 35 },
    coverage: { sql: "select (select count(*) from dividend_marks where month = (select max(month) from dividend_marks))::int as n, (select count(*) from dividend_profiles where ok and payer)::int as of", of: "payers on file (marks of the newest month)" },
    // dataaudit9: the newest month's marks (the key leads with the month). A yield over 50% or below zero is a unit or
    // share-basis error (a split after the payer was read doubles the yield; a cents-for-dollars mix multiplies it by 100).
    validity: [{ id: "impossible", text: "dividend marks of the newest month with a close at or below zero or a yield below 0% or over 50%", sql: "select count(*)::int as bad from dividend_marks where month = (select max(month) from dividend_marks) and (close <= 0 or yield_t < 0 or yield_t > 0.5 or yield_f < 0 or yield_f > 0.5)" }],
    usedBy: "registered tests 2026-12-12-dividend-safety-cut-forward and 2026-12-12-dividend-portfolios-forward", source: "the Dividends tab's own table (no request)",
  },
  {
    id: "revgrowth", name: "Revenue-growth research set", what: "175,088 company-quarters from SEC statements, purged once scored.",
    tables: ["revgrowth_store"], newest: "select max(at) as newest from revgrowth_store", rule: { kind: "none", why: "a research store: filled when its test runs, then purged" },
    usedBy: "its own registered test (did not pass)", source: "SEC financial statement data sets (public)",
  },
  // ---------------------------------------------------------------- bets
  {
    id: "bets-lists", name: "Kalshi and Polymarket lists", what: "Every open bet on both exchanges, re-read every half hour.",
    tables: ["bets"], newest: "select max(seen_at) as newest from bets", rule: { kind: "hours", hours: 2 },
    nulls: { from: "from bets where seen_at > now() - interval '2 hours'", columns: ["price", "bid", "ask", "closes_at", "fee_rate"], window: "bets seen in the last two hours" },
    validity: [{ id: "price-range", text: "prices outside 0 to 1 among bets seen in the last two hours", sql: "select count(*)::int as bad from bets where seen_at > now() - interval '2 hours' and (price < 0 or price > 1)" }],
    usedBy: "every bets page and the grading", source: "Kalshi and Polymarket public APIs",
  },
  {
    id: "bet-marks", name: "Bet daily marks and results", what: "Each open bet's daily price, and how each settled.",
    tables: ["bet_marks", "bet_results", "bet_mark_events", "bet_fields", "bet_late", "bet_snaps"], newest: "select max(checked_at) as newest from bet_results", rule: { kind: "hours", hours: 12 },
    // dataaudit9: marks of markets closing from two days ago on (indexed on closes_at): a price outside 0 to 1.
    validity: [{ id: "range", text: "bet marks of recent and open markets with a price, bid or ask outside 0 to 1", sql: "select count(*)::int as bad from bet_marks where closes_at > now() - interval '2 days' and (price < 0 or price > 1 or bid < 0 or bid > 1 or ask < 0 or ask > 1)" }],
    usedBy: "the value board, edge tests, top picks", source: "Kalshi and Polymarket",
  },
  {
    id: "bet-trades", name: "Bet trades and order books", what: "Trades and top-of-book ticks on watched bets.",
    tables: ["bet_trades", "bet_ticks"], newest: "select max(at) as newest from bet_ticks", rule: { kind: "hours", hours: 12 },
    usedBy: "nothing yet: the trades reader has no caller (betstrades is queued)", source: "Kalshi and Polymarket",
  },
  {
    id: "cross-venue", name: "Cross-exchange gaps", what: "Checks for the same question priced differently on the two exchanges.",
    tables: ["gap_checks", "gap_log", "arb_checks", "arb_sightings"], newest: "select max(at) as newest from gap_checks", rule: { kind: "hours", hours: 2 },
    usedBy: "Opportunities; the H10 test", source: "computed from the two lists",
  },
  {
    id: "outside-views", name: "Outside views on bets", what: "Forecasts and crowd prices from outside the two exchanges on the same questions.",
    tables: ["outside_marks", "outside_observations", "outside_seen", "crowd_markets", "bet_outside", "bet_refs", "bet_ref_flags"], newest: "select max(at) as newest from outside_observations", rule: { kind: "hours", hours: 12 },
    usedBy: "bet cards and edge tests", source: "public forecasters and crowd sites",
  },
  {
    id: "bet-media", name: "Bet news and media reads", what: "News stories matched to each bet question.",
    tables: ["bet_media", "bet_media_marks", "bet_media_log", "bet_news", "bet_news_asks"], newest: "select max(fetched) as newest from bet_news", rule: { kind: "hours", hours: 12 },
    usedBy: "bet cards; the daily review log is unlabelled and unused", source: "publisher and government feeds",
  },
  {
    id: "bet-stance", name: "Bet story stance and mood (language model)", what: "Each matched story's stance toward each bet outcome, read by a language model in GitHub Actions, and the mood built from it.",
    tables: ["sent_links", "sent_bet_stance", "sent_runs", "bet_mood", "bet_mood_marks"], newest: "select max(at) as newest from sent_runs", rule: { kind: "hours", hours: 6 },
    coverage: { sql: "select (select count(*) from bet_mood where at > now() - interval '1 day')::int as n, (select count(distinct (venue, event_id)) from sent_links where first_seen > now() - interval '7 days')::int as of", of: "events with a matched story in the last 7 days (lineage: model, items per run and publish-to-score latency in /api/jobs?sentiment=status)" },
    validity: [
      { id: "slow-scoring", text: "scoring runs in the last day whose median publish-to-score latency was over 6 hours", sql: "select count(*)::int as bad from sent_runs where at > now() - interval '1 day' and latency_p50_h > 6", level: "amber" },
      { id: "failed-run", text: "scoring runs in the last day that failed every pair", sql: "select count(*)::int as bad from sent_runs where at > now() - interval '1 day' and pairs > 0 and scored = 0", level: "amber" },
    ],
    usedBy: "bet cards and drawers (mood line, not tested yet); the sentiment4 forward tests", source: "this site's matched headlines; open NLI models run in GitHub Actions (sentiment4, 2026-12-14)",
  },
  {
    id: "sentiment4-events", name: "News events for the event study", what: "Once a session: the ratings, guidance, legal, FDA and contract stories about $1B+ stocks, with their stance and size band, graded at 1, 5 and 20 sessions; and the monthly IC re-check of the daily sentiment records.",
    tables: [], kv: ["sentiment4-events-tally", "sentiment4-ic"], newest: "select max(made_at) as newest from estimates where kind = 'sentiment4-events'", rule: { kind: "hours", hours: 96 },
    usedBy: "the forward tests 2026-12-14-sentiment4-event-study and -asset-ic; the News signals card (counts, not tested yet)", source: "this site's stored news items and closes (sentiment4, 2026-12-14)",
  },
  {
    id: "climate-reports", name: "Weather station climate reports", what: "Each settlement station's official daily high, low and rain from the Weather Service climate report, every issue kept, with NOAA's daily summaries for older days the report list no longer holds.",
    tables: ["climate_reports", "climate_products", "climate_fills", "climate_acis"], kv: ["climate-days:refused", "reader-ok:nws-cli", "climate-acis-feed", "climate-acis-correction"],
    newest: "select max(read_at) as newest from climate_reports where source = 'cli'", rule: { kind: "hours", hours: 36 },
    coverage: { sql: "select count(distinct station)::int as n, 8 as of from climate_reports where source = 'cli' and day >= current_date - 3", of: "the eight weather-desk stations with a report in the last three days" },
    validity: [
      { id: "impossible-temp", text: "highs below lows, or temperatures outside -60..130 F", sql: "select count(*)::int as bad from climate_reports where (high is not null and low is not null and high < low) or high > 130 or low < -60" },
      { id: "future-day", text: "station-days after today", sql: "select count(*)::int as bad from climate_reports where day > current_date + 1" },
      { id: "stuck-preliminary", text: "climate reports still preliminary three days after their day", sql: "select count(*)::int as bad from climate_reports where source = 'cli' and not final and day < current_date - 3", level: "amber" },
    ],
    usedBy: "Weather page station correction (21 days), Climate cards' recent-skill line and month-to-date rain; the crowd rows' corrected chance", source: "National Weather Service daily climate reports (api.weather.gov); NOAA NCEI daily summaries for gaps (weather switch, 2026-12-14)",
  },
  {
    id: "senate-votes", name: "Senate roll-call votes", what: "Every recorded U.S. Senate vote this session (result, tally, day), kept as one small copy.",
    tables: [], kv: ["feed:s2-senate-votes"], newest: kvAt("feed:s2-senate-votes"), rule: { kind: "hours", hours: 72 },
    usedBy: "bet cards: confirmation and bill questions (outside view, context only)", source: "www.senate.gov (Senate Legislative Information System; sources2, 2026-12-14)",
  },
  {
    id: "house-votes", name: "House roll-call votes", what: "Recorded U.S. House votes this year (result, tally, day, bill), walked vote by vote and kept as one small copy.",
    tables: [], kv: ["feed:s2-house-votes"], newest: kvAt("feed:s2-house-votes"), rule: { kind: "hours", hours: 48 },
    usedBy: "bet cards: bill questions that name the bill's number (outside view, context only)", source: "clerk.house.gov (Office of the Clerk; sources2 round 2, 2026-12-19)",
  },
  {
    // commodities4 (2026-12-20): the Commodities tab's weekly petroleum while EIA's history pages refuse: the Macro tab's
    // kept copy of EIA's API (petroleum-kept.ts). sources3's FRED route is gone (FRED carries none of the four series).
    id: "petroleum-kept", name: "EIA weekly petroleum (the Macro tab's kept copy)", what: "US crude, gasoline and distillate stocks for the newest week and the one before, as the Macro tab's reader keeps them from EIA's API; the Commodities tab shows them while EIA's own history pages are unreadable or more than ten days behind.",
    tables: [], kv: ["macro-extra:stocks"], newest: kvAt("macro-extra:stocks"), rule: { kind: "hours", hours: 240 },
    usedBy: "the Commodities tab's Weekly petroleum block and the crude, gasoline and heating oil cards, in place of EIA's history pages while those refuse", source: "api.eia.gov (EIA API v2, petroleum/stoc/wstk; read by macro-extra.server.ts)",
  },
  {
    // sources3 (2026-12-20): the Macro tab's EIA prices card while api.eia.gov refuses (macro-extra.server.ts energyFred).
    // accuracy2 (2026-12-21): the stocks part is gone; FRED carries none of EIA's weekly stocks.
    id: "macro-eia-fred", name: "Macro energy prices through FRED", what: "Regular gasoline, diesel, WTI, Brent and Henry Hub prices as FRED republishes EIA's series; read on a Macro view only while the EIA prices section is not fresh",
    tables: [], kv: ["macro-extra:energyFred"], newest: "select max(at) as newest from kv where key = 'macro-extra:energyFred'", rule: { kind: "hours", hours: 240 },
    usedBy: "the Macro tab's Energy prices card, in place of EIA's own figures while api.eia.gov does not answer", source: "api.stlouisfed.org (FRED API, the owner's key; GASREGW, GASDESW, DCOILWTICO, DCOILBRENTEU, DHHNGSP)",
  },
  {
    // sources2 round 2 (2026-12-19): the outside as-of store (migration 0280), first filled by Coin Metrics.
    id: "outside-asof", name: "Outside figures with the time they were known", what: "Bitcoin and ether on-chain figures from Coin Metrics (exchange flows, coins on exchanges, MVRV, active addresses), one row a value and read, so revised days keep their earlier values.",
    tables: ["outside_asof"], kv: ["feed:s2-coinmetrics"], newest: "select max(known_at) as newest from outside_asof", rule: { kind: "hours", hours: 72 },
    coverage: { sql: "select (select count(distinct series || '|' || id) from outside_asof where as_of >= now() - interval '4 days')::int as n, 16 as of", of: "series (8 figures for bitcoin and ether) with a day in the last four" },
    validity: [
      { id: "known-before-as-of", text: "rows read before their own day", sql: "select count(*)::int as bad from outside_asof where known_at < as_of" },
      { id: "non-positive", text: "negative figures, or coin counts, MVRV or market value at zero (a day's exchange flow may be zero)", sql: "select count(*)::int as bad from outside_asof where series like 'coinmetrics:%' and (value < 0 or (value = 0 and series not in ('coinmetrics:FlowInExUSD', 'coinmetrics:FlowOutExUSD')))" },
      { id: "stale-day", level: "amber", text: "assets whose newest day is more than three days old", sql: "select count(*)::int as bad from (select id, max(as_of) as d from outside_asof where series = 'coinmetrics:CapMVRVCur' group by id) t where d < now() - interval '3 days'" },
    ],
    usedBy: "the Crypto tab's Bitcoin panel (on-chain block, context only); models through /api/jobs?outside=asof", source: "community-api.coinmetrics.io (Coin Metrics Community, CC BY-NC 4.0; sources2 round 2)",
  },
  // ---------------------------------------------------------------- sports
  {
    id: "dfs", name: "Daily fantasy slates", what: "Player salaries and projections per slate.",
    tables: ["dfs_snapshots", "dfs_slate_grades"], newest: "select max(read_at) as newest from dfs_snapshots", rule: { kind: "none", why: "seasonal: slates exist only in season" },
    usedBy: "the DFS tables", source: "public slate files",
  },
  // ---------------------------------------------------------------- what the site keeps about itself (dead-man rows)
  {
    id: "daily-health", name: "The daily health check", what: "The once-a-day check of every tab, store and source.",
    tables: [], kv: ["daily-health", "daily-health-log"], newest: kvAt("daily-health"), rule: { kind: "hours", hours: 36 },
    usedBy: "the header dot, the Tests tab", source: "the site itself (GitHub Actions at 13:40 UTC; the collector when that has not run for 26 hours)",
  },
  {
    id: "source-watch", name: "The source watch", what: "Whether each outside source answered, kept as a history.",
    tables: [], kv: ["source-watch", "source-history"], newest: kvAt("source-watch"), rule: { kind: "hours", hours: 36 },
    usedBy: "the Sources tab, the Model tab", source: "the site itself (GitHub Actions: collect.yml every half hour, sources.yml daily; not a collector step, see run.server.ts)",
  },
  {
    id: "feed-monitors", name: "Feed monitors", what: "Per-feed shape checks (a figure that stopped moving, a value out of range).",
    tables: [], kv: ["feed-monitors", "feed-live"], newest: kvAt("feed-monitors"), rule: { kind: "hours", hours: 3 },
    usedBy: "/api/health, the Sources tab", source: "the collector's warm-feeds step",
  },
  {
    id: "quality-report", name: "Cross-source price checks", what: "Coins, currencies and stocks compared across two sources once a day.",
    tables: ["price_checks"], kv: ["data-quality"], newest: kvAt("data-quality"), rule: { kind: "hours", hours: 30 },
    usedBy: "/api/health, the Sources tab", source: "Coinbase, Yahoo, the ECB, Alpaca IEX",
  },
  {
    id: "price-clocks", name: "When each daily close was taken", what: "Whether a market's daily close is from the end of its day. A currency pair's is from the start, which the site allows for; any other market's must not be.",
    tables: [], kv: ["price-clocks"], newest: kvAt("price-clocks"), rule: { kind: "hours", hours: 48 },
    validity: [{ id: "close-from-the-start", text: "markets, currencies aside, whose close lies at the day's open or moves with the day before", sql: CLOCK_ALARM_SQL }],
    usedBy: "the records that grade a call on a daily close", source: "the daily charts the site already reads (no request of its own)",
  },
  {
    id: "test-days", name: "Tests whose day has come", what: "Each test on this site says beforehand on which day it is read. A test is named here when its day passed a week ago and no answer was written down.",
    tables: [], kv: ["test-days"], newest: kvAt("test-days"), rule: { kind: "hours", hours: 48 },
    validity: [{ id: "day-passed", level: "amber", text: "tests whose day passed without a written answer", sql: DAYS_ALARM_SQL }],
    usedBy: "this page and /api/jobs?mode=test-days", source: "the list of tests written down in advance, checked once a day (no request of its own)",
  },
  {
    id: "saved-under-10", name: "Saved copy: Under $10", what: "The Under $10 lists kept for when the live read fails.",
    tables: [], kv: ["saved-copy:under-10"], newest: kvAt("saved-copy:under-10"), rule: { kind: "hours", hours: 30 },
    usedBy: "/api/snapshot (and the page's saved copy, through /api/snapshot?saved=1)", source: "the collector's saved-copies step",
  },
  {
    id: "saved-explosive", name: "Saved copy: Explosive board", what: "The Explosive board kept for when the live read fails.",
    tables: [], kv: ["saved-copy:explosive"], newest: kvAt("saved-copy:explosive"), rule: { kind: "hours", hours: 30 },
    usedBy: "/api/snapshot?part=explosive", source: "the collector's saved-copies step",
  },
  {
    // snapdb (2026-12-14): the copies the GitHub jobs used to commit (each commit redeployed the site).
    id: "saved-snapshots", name: "Saved copies in the database", what: "The Under $10 lists, the Explosive board and the macro readings, one row each time a copy changes (the history the commits kept).",
    tables: ["saved_snapshots"], newest: "select max(stored_at) as newest from saved_snapshots", rule: { kind: "hours", hours: 80 },
    usedBy: "the Under $10 and Explosive pages when the database's live read fails (/api/snapshot?saved=1), the macro readings when FRED does not answer", source: "the GitHub jobs under-10-snapshot, explosive-snapshot and macro, through /api/jobs",
    validity: [{ id: "unknown-part", text: "copies that are not under-10, explosive or macro", sql: "select count(*)::int as bad from saved_snapshots where part not in ('under-10', 'explosive', 'macro')" }],
  },
  {
    // media6 (2026-12-14): each asset's news sentiment as model features, one row per asset a day before the open.
    id: "media6-features", name: "News sentiment features", what: "Each stock's, coin's, futures contract's and currency's news score as of the morning: 7-day level, 24-hour change, surprise against its own 30 days, buzz and the three driving headlines, with the time each row was known.",
    tables: ["entity_sentiment_features"], newest: "select max(known_at) as newest from entity_sentiment_features", rule: { kind: "hours", hours: 80 },
    usedBy: "News and sentiment on the market pages and Commodities cards; models through /api/jobs?media6=features; register 2026-12-14-media6-entity-features-forward", source: "the site's own stored headlines (news_items), through /api/jobs?mode=media6-features (media6-features.yml)",
    validity: [{ id: "known-before-as-of", text: "rows written before their own as-of time", sql: "select count(*)::int as bad from entity_sentiment_features where known_at < as_of - interval '1 minute'" }],
  },
  {
    id: "coin-feeds", name: "Per-coin feed copies", what: "Each coin's tape, history, daily and network copies (four key families the age table never matched).",
    tables: [], kv: ["feed:coin-tape:", "coin-history:", "coin-daily:", "coin-network:"], newest: "select max(at) as newest from kv where key like 'feed:coin-tape:%' or key like 'coin-history:%' or key like 'coin-daily:%' or key like 'coin-network:%'", rule: { kind: "hours", hours: 48 },
    usedBy: "the coin pages", source: "Coinbase, CoinGecko and others",
  },
  BUY_TRACES,
];

/** Tables that are not datasets: the site's own bookkeeping. Each says why it is not watched as data. */
export const OPS_TABLES: Readonly<Record<string, string>> = {
  kv: "the key-value store itself: its copies are datasets of their own (the kv rows above)",
  freshness_hops: "the measured source-to-store lag at each collector write (pipeline3): shown on Data status as Freshness, source to page",
  health_callers: "who asks /api/health, counted by the hour and kind of caller (pipeline3): shown on Data status, never read as data",
  ingest_quarantine: "rows turned away at the door (ingest/door.ts, pipeline2): counted by source on Data status, never read as data",
  collector_runs: "the collector's run log: judged by /api/health's collector check",
  slo_samples: "the service levels' samples (enterprise1): judged by /api/health's slo block and shown as Service levels",
  job_runs: "the lanes' run log: judged by /api/health's jobs block",
  host_state: "per-host pauses: judged by the source watch",
  host_lease: "one reader per shared host across the collector's lanes (ownerdec1): the lease and its counts, shown in the health jobs block",
  host_lease_wait: "the queue for a shared host's lease across the lanes (ownerdec1): rows live seconds, never read as data",
  host_lease_takeover: "one row per lease taken from another holder (audit18): read by the lanes check's leases.log, never read as data",
  api_tally: "the request tally: shown as the request budgets",
  api_tally_callers: "the request tally by caller (infra-b): shown in the System section and on health",
  person_watch: "a signed-in family member's private watchlist copy (reach): personal settings, not a dataset",
  tracked_bets: "bets a family member tracks by hand (reach): personal notes, graded through bet_results",
  alert_prefs: "a family member's alert settings and feed token hash (reach): personal settings",
  push_subs: "browser push subscriptions (reach): delivery addresses, judged by the alerts-send run's counts",
  alert_outbox: "each family member's alerts (reach): judged by the alerts-send run's counts (kv alerts-send-run)",
  tab_opens: "page and sub-tab open counts (nextlevel): shown on Data status as page opens",
  bet_verdicts: "the forward record of bet verdicts (bets5, src/lib/bet-verdict.ts): each BUY YES or BUY NO written once per market, edge kind and side by bets5-verdicts.yml, graded from bet_results and judged once on 2027-06-30",
  client_errors: "errors real browsers report (clientwatch, src/lib/client-errors.ts), kept 30 days: shown on Data status as browser errors and judged by /api/health's clientErrors block (amber at 5 browsers with the same error in an hour)",
  api_quota: "quota counts: shown as the request budgets",
  api_quota_provider: "providers' own use reports: shown as the request budgets",
  google_news_cache: "the shared Google News reader's kept answers (media5), at most 72 hours: shown with Google News search under the request budgets",
  feed_latency: "feed timing samples: judged by /api/health's feeds block",
  data_status: "this registry's own results",
  marketstack_queue: "Marketstack's work queue",
  marketstack_exchanges: "Marketstack's exchange list (a lookup)",
  tiingo_asked: "Tiingo's request log",
  family_oauth_clients: "sign-in bookkeeping, not data",
  family_oauth_codes: "sign-in bookkeeping, not data",
  family_oauth_tokens: "sign-in bookkeeping, not data",
  // Tables that landed in the same release as this registry (2026-12-13); dataaudit2 may promote each to a dataset row.
  bet_outside_view: "the outside view per bet event, rewritten by each bets run: judged by the bets step's collector note",
  bet_view_marks: "a forward record (2026-12-12-bet-outside-view-forward): judged on Track record",
  outside_view2_marks: "a forward record (2026-12-30-kpm156-outside-view-v2-forward): the outside view on the newest chance and price beside the older version, once a day, judged once on 2027-06-30",
  outside_view3_marks: "a forward record (2027-01-01-kpm196-outside-view-v3-forward): the outside view with a source's lowest price read as this or less, beside the version before it, off until switched on, once a day, judged once on 2027-12-31; no result in it; under 1 MB a month",
  bet_shown: "seven forward records (2026-12-31-kpm157-shown-buys-forward, 2026-12-31-kpm159-practice-cards-forward, 2026-12-31-card1-coin-cards-forward, 2026-12-31-card2-line-cards-forward, 2026-12-31-card7-nba-cards-forward, 2026-12-31-card13-weather-cards-forward): every BUY, bet card and later lean exactly as a visitor was shown it, off until switched on; no result in it; judged once on 2027-07-01; at most 200 rows a day, kept until 90 days after that day; coin cards: at most 20 rows a day more, judged on 2028-01-08 and kept until 90 days after it; NBA cards (2026-12-31-card7-nba-cards-forward): at most 20 more, judged on 2028-07-01 and kept as long after it; cards from the bookmakers' odds: at most 20 rows a day more, judged on 2028-07-08 and kept until 90 days after it; weather cards: at most 10 rows a day more, judged on 2028-01-08 and kept as long after it; counts in /api/jobs?mode=bet-cards",
  card_kept: "every bet card once, as it was first shown, with what stood behind \"Show me more\" and when it later changed, was taken back or was over (card44, off until switched on): what \"Find an old card\" reads; no result and no score in it; copied from bet_shown and the page's own picture each half hour; never dropped; counts in /api/jobs?mode=card-find",
  read_samples: "one raw answer of each source that has none kept, cut short (read1, off until switched on): what the second reader checks our reading against; written once a source, under 2 MB in all; no result, no name and no key in it; what is kept and still wanted in /api/jobs?mode=read-samples",
  pick_days: "each list of stocks as a visitor saw it, once a session, with the price shown and the reasons given (2027-01-01-proof1-what-happened-to-our-picks; off until switched on): what \"what happened to our picks\" will read; written once, no later price and no result in it; under 1 MB a month; counts in /api/jobs?mode=pick-counts",
  bet_got: "the first bid and ask stored 1 to 60 minutes after each written BUY (2026-12-30-kpm151-where-buys-go-wrong): what one could really have paid; taken from the price path before it is dropped; no request of its own and no result in it; about 1,000 rows a day, stops at 300,000; counts in /api/jobs?mode=buys-map",
  bet_ladder_marks: "a forward record (2026-12-22-outside1-ladder-forward): the outside-view ladder beside the market once a day, judged on Track record",
  bet_rules: "the start of the settlement rule of each paired bet and each bet traded in the last day, refreshed by the bets run: shown beside the pair and as the one-sentence \"how it settles\" on a board card; its terms column (kpm4) holds the rules' own sentences on who decides, ties, called-off events, early close and the wait for the money; while kpm177's switch is on, for games a bet card can be about and from eight days before, also every other sentence on overtime, a tie, a move, a call-off or someone who does not play (at most 1,500 letters a bet); a row goes when its bet leaves the list",
  game_states: "the score of running NFL and NHL games as the site read it, with the time of the read (algo29, off until switched on): what a BUY could have known; counts in /api/jobs?mode=algo29-status",
  score_chances: "a forward record (2026-12-30-algo29-score-buys-nhl-forward and -nfl-forward; the same two of algo29-before-start): beside each open bet on a game our own chance, just before the start and with the score, off until switched on; read once on 2027-05-01 (NHL) and 2028-02-20 (NFL)",
  btc15_buys: "a forward record (2026-12-31-card5-btc15-after-fees-forward): once a 15-minute Bitcoin window, our own chance beside Kalshi's bid and ask, and the price asked again at least 20 seconds later where the first one called for a buy; off until switched on; judged once on 2027-07-08; about 48 rows a day, kept until 90 days after that day; no result in it; counts in /api/jobs?mode=btc15-buys-status",
  listings_gone: "which bets left the stored list of open bets, when and by which of its four doors (kpm171, off until switched on): written by the bets refresh, no price and no result, rows go after three days; judged by its own row on the health page",
  weather_chances: "two forward records, by who decides the bet (2026-12-31-card13-weather-high-forward: the National Weather Service; 2026-12-31-wx1-weather-high-source-forward: The Weather Company): our new chance for a day's highest temperature in seven cities, written once a city the evening before, beside the exchange's bid and ask; off until switched on; judged once on 2028-01-08; at most 7 rows a day, kept until 90 days after that day; counts in /api/jobs?mode=weather-card-status",
  own_game_chances: "a forward record (2026-12-31-card7-nba-before-start-forward): our own chance for an NBA game, written once a bet in the last three hours before the start, beside the exchange's bid and ask; off until switched on; judged once on 2027-07-01 by final scores; at most 200 rows a day and 40,000 in all, kept until 90 days after that day; counts in /api/jobs?mode=nba-chance-status; and the same for NFL games (2026-12-31-card8-nfl-before-start-forward): our answers to 14 fixed questions a game beside the stored bets; off until switched on; judged on 2029-02-20 (winner, winning by how much) and 2031-02-20 (points in all); at most 500 rows a day and 40,000 in all of its own; counts in /api/jobs?mode=nfl-chance-status; and the same for MLB games (2026-12-31-card10-mlb-before-start-forward): our answers to 6 fixed questions a game beside the stored bets; off until switched on; judged on 2028-11-20; at most 260 rows a day and 70,000 in all of its own; counts in /api/jobs?mode=mlb-chance-status",
  share_rows: "a forward record (2027-01-01-kpm193-own-chance-share-real): for every question with a chance of ours, picked or not, that chance, the price beside it and the first price stored after it; off until switched on; read once a kind, from 2028-01-10; 2 to 4 MB a month, stops at 300,000 rows; counts in /api/jobs?mode=share-real",
  coin_chances: "a forward record (2026-12-30-kpm158-coins-own-chance-forward): once a question, 12 to 15 hours before it settles, our own chance that Bitcoin or Ether ends above or between its levels, beside the exchange's bid and ask; off until switched on; looks on 2027-04-20, 2027-07-20 and 2027-12-31; counts in /api/jobs?mode=kpm158-status",
  game_lines: "the newest bookmakers' line on every game of the lists the site reads anyway, with the bookmaker's margin taken out (kpm166, off until switched on): one row a game, written over, dropped 3 days after the start; card2 (off until switched on) adds the lines it reads shortly before the games, in rows of its own that kpm166's record leaves out; counts in /api/jobs?mode=kpm166-status and ?mode=line-cards",
  game_line_marks: "a forward record (2026-12-31-kpm166-game-lines-forward): once a question, in the 24 hours before the game, the bookmakers' chance beside the exchange's bid and ask read within an hour of it; off until switched on; looks on 2027-05-15, 2027-09-15 and 2027-12-31; counts in /api/jobs?mode=kpm166-status",
  game_start_facts: "every start of a game the site has been told (algo27), kept hourly by the bets run from its own stores: says whether a stored daily price was taken before or after the start; decides no test",
  game_time_says: "the other times an exchange gives for a game (algo28): when Kalshi expects the result, its occurrence time, Polymarket's game start time. Kept hourly by the bets run from the listings already read, to be measured beside known starts; none of them is taken for a start",
  bet_grade_checks: "when the grading job last asked each closed bet's exchange and what it answered (bookkeeping): judged by /api/health's bets grading finding",
  catalyst_filings: "the catalyst identifier's filing history; its filings step is off by default: judged by that step's collector note",
  // bets13 (2026-12-22): the Kalshi 91-99c maker test's own paper record (register 2026-12-08-kalshi-dear-maker-tapes-forward).
  maker_orders: "a forward record (2026-12-08-kalshi-dear-maker-tapes-forward): one paper order a row, a stored row only, never sent; judged by kv bets13-maker-status",
  maker_markets: "the maker test's markets and where each tape read stands (bookkeeping): judged by kv bets13-maker-status",
  maker_tape: "each maker-test market's trade tape, read once after its close, the fills' evidence: judged by kv bets13-maker-status",
  maker_series_fees: "each H9 series' published Kalshi fee schedule by New York day, the maker test's fee basis: judged by kv bets13-maker-status",
  // bets14 (2026-12-23): the bet-stance trade's own paper record (register 2026-12-23-bets14-stance-first-seen-forward).
  bet_stance_paper: "a forward record (2026-12-23-bets14-stance-first-seen-forward): one paper trade per event, outcome and day on a bet story's stance, a stored row only, never sent: judged by kv bets14-stance-tally",
  nfl_practice_status: "each NFL player's practice and game status word as the stored injury report gave it, one row per change (bp9): written by the NFL injury step, read by no page or chance yet; judged by that step's collector note",
  algo_nightly: "the learning engine's nightly summary (algo1, 2026-12-26-algo1-learning-engine-read): one row per UTC night the engine ran, read by mode=algo1-check and the next algo round, never shown as data",
  algo_track: "the learning engine's record of its own proposals (algo1, self-awareness): each proposal's frozen rule scored nightly on rows due after it was made; verdicts copied by builder rounds only; changes no chance",
  algo_proposals: "the learning engine's proposed challengers (algo1): one row per candidate rule with its history evidence and expected answer, status 'proposed' until a builder registers one; changes no chance",
  algo_rule_weights: "the registered learning rule's nightly weights (algo2, 2026-12-27-algo2-learning-rule-forward): one row per group per night, never shown; changes no chance until the entry passes on 2027-02-20 and the owner is asked",
  algo_rule_blend: "the registered learning rule's blended chance beside our own on each first crowd row from 2026-12-28 (algo2), stored for its forward test, never shown",
};

// ---------------------------------------------------------------- judging

export type DataState = "fresh" | "late" | "stopped" | "waiting" | "empty" | "unread";

/** A late dataset is "stopped" once it is this many times past its rule. */
export const STOPPED_FACTOR = 3;

export type Probed = {
  /** The newest time as the probe returned it: an ISO time, a "YYYY-MM-DD" day, or null when the store is empty. */
  newest: string | null;
  /** Set when the probe itself failed (a table not there yet, a timeout). */
  error?: string | null;
  coverage?: { n: number | null; of: number | null } | null;
  findings?: Array<{ id: string; level: "amber" | "red"; text: string; bad: number }>;
  /** dataaudit11 G2: this check's empty shares (judgeNulls), stored beside the row. */
  nulls?: NullShares | null;
};

export type Judged = { id: string; state: DataState; newestAt: string | null; ageHours: number | null; lag: number | null; coverageN: number | null; coverageOf: number | null; findings: Array<{ id: string; level: "amber" | "red"; text: string }>; text: string; nulls?: NullShares | null };

const isDay = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s);

/** The newest time as epoch ms: a bare day is its New York close (16:00 New York is 21:00 UTC; the probe is coarse). */
export function newestMs(newest: string | null): number | null {
  if (!newest) return null;
  const t = Date.parse(isDay(newest) ? `${newest}T21:00:00Z` : newest);
  return Number.isFinite(t) ? t : null;
}

/** Sessions the newest row is behind the last closed session (New York calendar, holidays and half days included). */
export function sessionLag(newest: string, now: number): number {
  const day = isDay(newest) ? newest : newYorkNow(Date.parse(newest)).day;
  return sessionsBetween(day, lastClosedSession(now, 120));
}

/**
 * When a dataset turns late if nothing newer arrives (tabs13, owner: "show each source's last good read and its next due
 * time, so a stale source is obvious"): for an hours rule, the newest row plus the allowed hours; for a sessions rule,
 * two hours after the close of the session that would put it one past its limit (sessionLag's settle). Null for
 * no age rule or no newest row. ISO time.
 */
export function lateAt(rule: AgeRule, newest: string | null): string | null {
  if (!newest || rule.kind === "none") return null;
  if (rule.kind === "hours") {
    const t = newestMs(newest);
    return t == null ? null : new Date(t + rule.hours * 3600_000).toISOString();
  }
  let day = isDay(newest) ? newest : newYorkNow(Date.parse(newest)).day;
  for (let i = 0; i <= rule.sessions; i++) day = nextSession(day);
  const close = sessionCloseMs(day);
  return close == null ? null : new Date(close + 120 * 60_000).toISOString();
}

/** One dataset's state from what its probes found. */
export function judgeDataset(dIn: Dataset, p: Probed, now: number, switchedOn: ReadonlySet<string> = new Set()): Judged {
  const d: Dataset = dIn.waitsOn && switchedOn.has(dIn.waitsOn) ? { ...dIn, waiting: undefined } : dIn;
  const findings = (p.findings ?? []).filter((f) => f.bad > 0).map((f) => ({ id: f.id, level: f.level, text: `${f.bad.toLocaleString("en-US")} ${f.text}` }));
  const coverageN = p.coverage?.n ?? null;
  const coverageOf = p.coverage?.of ?? null;
  const base = { id: d.id, coverageN, coverageOf, findings, nulls: p.nulls ?? null };
  if (p.error) return { ...base, state: "unread", newestAt: null, ageHours: null, lag: null, text: `${d.name}: could not be read (${p.error}).` };
  const t = newestMs(p.newest);
  if (t == null) return { ...base, state: d.waiting ? "waiting" : "empty", newestAt: null, ageHours: null, lag: null, text: d.waiting ? `${d.name}: nothing stored yet; ${d.waiting}.` : `${d.name}: nothing stored.` };
  const ageHours = Math.max(0, (now - t) / 3600_000);
  const newestAt = new Date(t).toISOString();
  if (d.rule.kind === "none") return { ...base, state: d.waiting ? "waiting" : "fresh", newestAt, ageHours, lag: null, text: `${d.name}: newest ${spanWords(ageHours)} old; no age rule (${d.rule.why}).` };
  if (d.rule.kind === "sessions") {
    const lag = sessionLag(p.newest!, now);
    const state: DataState = lag > d.rule.sessions * STOPPED_FACTOR ? "stopped" : lag > d.rule.sessions ? "late" : "fresh";
    const behind = lag === 0 ? "up to date with the last closed session" : `${lag} session${lag === 1 ? "" : "s"} behind the last closed one`;
    return { ...base, state: state === "fresh" || !d.waiting ? state : "waiting", newestAt, ageHours, lag, text: `${d.name}: newest ${isDay(p.newest!) ? p.newest : newestAt.slice(0, 10)}, ${behind} (limit ${d.rule.sessions}).` };
  }
  const check = ageCheck(d.id, d.name, ageHours, d.rule.hours, "late");
  const state: DataState = ageHours > d.rule.hours * STOPPED_FACTOR ? "stopped" : check.ok ? "fresh" : "late";
  return { ...base, state: state === "fresh" || !d.waiting ? state : "waiting", newestAt, ageHours, lag: null, text: check.text };
}

/**
 * tabs17: the state a stored check gave, brought up to the moment the page reads it. The check runs about once an hour,
 * so a dataset that passed its limit since showed "fresh" beside its own red "late since". Only moves a fresh or late
 * row to a later state (late, stopped) by its newest time and its rule; waiting, empty and unread rows stay as checked.
 */
export function stateAtRead(d: Dataset, stored: DataState, newestAt: string | null, now: number): DataState {
  if ((stored !== "fresh" && stored !== "late") || !newestAt || d.rule.kind === "none") return stored;
  const again = judgeDataset({ ...d, waiting: undefined, waitsOn: undefined }, { newest: newestAt }, now).state;
  const rank: Record<DataState, number> = { fresh: 0, late: 1, stopped: 2, waiting: 0, empty: 0, unread: 0 };
  return rank[again] > rank[stored] ? again : stored;
}

/** Plain words for each state, as the Data status view says them. */
export const STATE_WORDS: Record<DataState, string> = {
  fresh: "fresh",
  late: "late",
  stopped: "stopped",
  waiting: "waiting (owner step or a slow free plan)",
  empty: "nothing stored",
  unread: "could not be read",
};

/** What to do, in a word, for each state. */
export const STATE_ACTION: Record<DataState, string> = {
  fresh: "nothing",
  late: "wait one run; if it stays late, the collector's notes on the Record tab say why",
  stopped: "a person should look: the job that fills it is not running",
  waiting: "an owner step (named in the row) or time",
  empty: "nothing to read yet; a person should look if this was expected to fill",
  unread: "a person should look: the check itself failed",
};

/** One sentence over every judged dataset. */
export function statusSentence(rows: readonly Judged[]): string {
  const n = (s: DataState) => rows.filter((r) => r.state === s).length;
  const bad = rows.reduce((a, r) => a + r.findings.length, 0);
  return `${rows.length} datasets: ${n("fresh")} fresh, ${n("late")} late, ${n("stopped")} stopped, ${n("waiting")} waiting, ${n("empty")} empty, ${n("unread")} could not be read; ${bad} validity finding${bad === 1 ? "" : "s"}.`;
}
