// "Do we have an edge?" (owner 2026-12-07: "figure out if we have an edge with any of our current market data").
// One list of every registered test that put a prediction-market price against something else, the site data that
// has never been checked against a price where both exist, the scoring of the forward test
// 2026-12-07-pm-source-vs-mid-forward, and the mapping from an open price-ladder question to the fair value of
// 2026-12-07-pm-price-ladder-history. Verdicts are never typed here: the page reads each one through the ledger
// (test-ledger.ts). Pure: no server or bundler imports, so node tests can load it.
import { feeAt, entryFor } from "./outside-ledger.ts";
import { parseBand, lognormalChance as lognormalChanceOf, sd, logReturns, type Band, type LevelKind } from "./pm-fair-value.ts";
import { CLOSE_MINUTE, OPEN_MINUTE, addDays, closeMinuteOf, newYorkNow } from "./nyse-calendar.ts";

/** A registered test that put a Kalshi or Polymarket price against something: the question in plain words and when it decides. */
export type PmTest = {
  id: string;
  question: string;
  against: string;
  settles: string;
  kind: "history" | "forward" | "record" | "rule";
  /** false when the test compared two methods with each other, not with the exchange's price: its pass is no edge over the market. */
  vsPrice?: boolean;
};

export const PM_TESTS: PmTest[] = [
  { id: "2026-11-30-likelier-side", question: "Does buying the likelier side a day before the close pay?", against: "the price paid (no fee taken off)", settles: "decided on history (2026-11-30)", kind: "history" },
  { id: "2026-12-01-bet-trend-attention", question: "Do a bet's recent price trend or a surge of public attention say which way it settles?", against: "the price (before the spread and fees)", settles: "decided on history (2026-12-01)", kind: "history" },
  { id: "2026-12-01-better-than-price", question: "Does a simple correction to the price a day before the close beat the price?", against: "the price's own accuracy", settles: "decided on history (2026-12-01)", kind: "history" },
  { id: "2026-12-01-polymarket-shrink", question: "Does pulling Polymarket prices toward 50 beat the price?", against: "the price's own accuracy", settles: "decided on history (2026-12-01)", kind: "history" },
  { id: "2026-12-01-polymarket-cheap-yes", question: "Do cheap 'yes' bets (2-20¢) on Polymarket come true more often than priced?", against: "the price paid", settles: "decided on history (2026-12-01)", kind: "history" },
  { id: "2026-12-01-cheap-yes-forward", question: "Does buying cheap 'yes' at the ask pay, going forward?", against: "the ask (no fee taken off)", settles: "decided at 300 settled bets on each exchange (2026-12-30)", kind: "forward" },
  { id: "2026-12-01-field-coherence", question: "Does rescaling one-winner fields so they add to 100 beat the raw prices?", against: "the raw prices' accuracy", settles: "decided on history (2026-12-01)", kind: "history" },
  { id: "2026-12-01-accuracy-audit", question: "Does a correction fitted on earlier settled bets beat the price?", against: "the price's own accuracy", settles: "decided on history (2026-12-01)", kind: "history" },
  { id: "2026-12-02-outside-forward", question: "Does taking an outside source's side (Fed futures, options, bookmakers, nowcasts) at the ask pay?", against: "the ask, after fees", settles: "at 100 settled questions per source", kind: "forward" },
  { id: "2026-12-02-kalshi-longshot-fills", question: "Do Kalshi long shots come true less often than their fill price?", against: "the fill price, after the maker fee", settles: "decided on history (2026-12-02)", kind: "history" },
  { id: "2026-12-02-weather-bias-correction", question: "Does a per-station correction of the weather models beat the plain forecast on Kalshi's ranges?", against: "the plain forecast (and the crowd, reported)", settles: "decided on history (2026-12-02)", kind: "history", vsPrice: false },
  { id: "2026-12-02-archive-calibration-atlas", question: "How often did bets at each price come true? (a map, no pass or fail)", against: "the price", settles: "descriptive", kind: "record", vsPrice: false },
  { id: "2026-12-02-archive-discover-confirm", question: "Are some kinds of bet mispriced in a fixed direction, found early and confirmed later?", against: "the price, after fees", settles: "decided on history (2026-12-02)", kind: "history" },
  { id: "2026-12-02-archive-same-question", question: "On the same question, is one exchange's price more accurate than the other's?", against: "the other exchange's price", settles: "decided on history (2026-12-02)", kind: "history" },
  { id: "2026-12-02-polymarket-onchain-atlas", question: "Do the archive's findings hold with Polymarket's on-chain payouts as outcomes?", against: "the price", settles: "decided on history (2026-12-02)", kind: "history" },
  { id: "2026-12-02-devig-method", question: "Which way of removing a bookmaker's margin gives the best chances?", against: "the plain margin removal", settles: "decided on history (2026-12-02)", kind: "history", vsPrice: false },
  { id: "2026-12-02-bet-price-range", question: "Can a bet's own swings give a 24-hour range for its price?", against: "two simple ranges", settles: "decided on history (2026-12-02)", kind: "history", vsPrice: false },
  { id: "2026-12-02-live-scorecard-tier-test", question: "Are thinly quoted bets less accurate than actively quoted ones?", against: "the price's accuracy", settles: "decided on 2,938 events (2026-12-30)", kind: "forward", vsPrice: false },
  { id: "2026-12-02-weather-corrected-pick-hit", question: "Does the corrected weather model pick the right range more often than the crowd?", against: "the crowd's likeliest range", settles: "decided on history (2026-12-02)", kind: "history" },
  { id: "2026-12-02-weather-forward-nbm", question: "Does the Weather Service's own forecast pick the right range more often than the crowd, going forward?", against: "the crowd's likeliest range", settles: "2027-03-31", kind: "forward" },
  { id: "2026-12-02-mortgage-treasury-conditional", question: "Does last week's mortgage rate plus this week's Treasury move beat the crowd on Freddie Mac's rate?", against: "the crowd's price (Brier)", settles: "40 weeks or 2027-12-31", kind: "forward" },
  { id: "2026-12-02-gas-weekly-3day", question: "Does today's AAA gas price plus wholesale drift beat the crowd 3 days out?", against: "the crowd's price (Brier)", settles: "40 weeks or 2027-12-31", kind: "forward" },
  { id: "2026-12-02-props-sportsbook-line", question: "Does a sportsbook's line for the same player prop beat Kalshi's price?", against: "Kalshi's mid (Brier)", settles: "decided on the stored sample", kind: "history" },
  { id: "2026-12-02-props-model-gate", question: "Does a player model mixed into the price beat the price?", against: "Kalshi's mid (Brier)", settles: "decided on the stored sample", kind: "history" },
  { id: "2026-12-05-nfl-game-model-history", question: "Does a free-data NFL game model beat the betting market?", against: "the closing market line", settles: "decided on history (2026-12-05)", kind: "history" },
  { id: "2026-12-05-nfl-game-model-forward", question: "Does the frozen NFL model beat the market, going forward?", against: "the market's chance", settles: "400 games or end of the 2027 season", kind: "forward" },
  { id: "2026-12-06-nfl-game-anchored-forward", question: "Does nudging the market's NFL chance for starters and rest beat the market?", against: "the market's chance", settles: "400 games or 2028-01-10", kind: "forward" },
  { id: "2026-12-06-h9-maker-taker-split", question: "On Kalshi, did makers or takers at 1-9¢ and 91-99¢ earn after fees?", against: "the fill price, after fees", settles: "decided on history (2026-12-06)", kind: "history" },
  { id: "2026-12-06-h10-gap-sightings", question: "How often do cross-exchange gaps that lock in money after fees appear, and last?", against: "live asks on both exchanges", settles: "a reading on 2027-03-06", kind: "record", vsPrice: false },
  { id: "2026-12-06-cross-venue-lead-lag", question: "Does one exchange's price move first, so the other follows?", against: "the follower's later price, after fees", settles: "2,000 intervals or 2027-06-30", kind: "forward" },
  { id: "2026-12-06-large-trade-imbalance", question: "Does following an hour of one-sided large trades pay?", against: "the later price, after fees", settles: "200 events or 2027-06-30", kind: "forward" },
  { id: "2026-12-06-paper-market-making", question: "Would resting one contract at the bid and ask earn after fees?", against: "the settled value, after fees", settles: "300 fills or 2027-06-30", kind: "forward" },
  { id: "2026-12-07-props-usage-matchup-forward", question: "Do usage trend and matchup agree on NFL props better than Kalshi's price?", against: "Kalshi's mid", settles: "forward, per its register entry", kind: "forward" },
  { id: "2026-12-07-pm-price-ladder-history", question: "Does a chance from our own coin, index, yield and claims data beat Kalshi's price-ladder price a day out?", against: "Kalshi's traded price (log loss), and after fees", settles: "decided on history (2026-12-07)", kind: "history" },
  { id: "2026-12-07-pm-source-vs-mid-forward", question: "Does any source the site reads beat the quote's middle a day before the close, after fees?", against: "the quote's middle (log loss), and the ask after fees", settles: "100 to 300 settled questions per source, or 2027-12-31", kind: "forward" },
  { id: "2026-12-08-favourite-longshot-bands-forward", question: "In some exchange, subject and price band, does buying a side at the ask pay after the fee? (favourite-longshot lean)", against: "the ask, after fees", settles: "2027-06-30", kind: "forward" },
  { id: "2026-12-08-late-favourite-drift-forward", question: "Does the favourite's price rise over the last day by more than the spread and two fees?", against: "the ask 24 hours out and the bid 1-4 hours out, after fees", settles: "2027-06-30", kind: "forward" },
  { id: "2026-12-23-bets14-stance-first-seen-history", question: "Does buying the side a news story leans to, a day at a time, pay after the spread and fees? (stored history)", against: "the ask in and the bid out, after both fees", settles: "scored once on the stored history after deploy", kind: "history" },
  { id: "2026-12-23-bets14-stance-first-seen-forward", question: "Does buying the side a news story leans to, a day at a time, pay after the spread and fees, going forward?", against: "the ask in and the bid out, after both fees", settles: "2027-06-30", kind: "forward" },
];

/** The plain word on a chip, from a ledger verdict. */
export type EdgeWord = "passed" | "passed in part" | "failed" | "too few to tell" | "void" | "still collecting" | "not yet run" | "descriptive" | "a rule, not a test";
export function edgeWord(verdict: string, kind: PmTest["kind"]): EdgeWord {
  if (kind === "rule") return "a rule, not a test";
  switch (verdict) {
    case "passed":
      return "passed";
    case "passed in part":
      return "passed in part";
    case "did not pass":
      return "failed";
    case "too few to tell":
      return "too few to tell";
    case "void":
    case "withdrawn":
    case "will not be run":
      return "void";
    case "descriptive record":
      return "descriptive";
    case "running":
      return "still collecting";
    case "not yet run":
      return "not yet run";
    default:
      return kind === "forward" ? "still collecting" : "void";
  }
}

/** Site data beside a prediction-market price: whether a registered test has ever compared the two. */
export type DataPair = { data: string; contracts: string; status: "tested" | "registered today" | "forward record" | "not testable yet"; tests: string[]; note: string };

export const DATA_PAIRS: DataPair[] = [
  { data: "Weather Service and model forecasts (NBM, GFS, ECMWF, ICON)", contracts: "Kalshi daily high-temperature ranges", status: "tested", tests: ["2026-12-02-weather-bias-correction", "2026-12-02-weather-corrected-pick-hit", "2026-12-02-weather-forward-nbm"], note: "History and a forward record." },
  { data: "Coin prices and their own recent swing (Coinbase)", contracts: "Kalshi Bitcoin and Ether price ladders", status: "registered today", tests: ["2026-12-07-pm-price-ladder-history"], note: "A bell curve from the last price and the last 30 days' hourly swing." },
  { data: "Coin options (Deribit) implied volatility and chains", contracts: "Kalshi and Polymarket coin price questions", status: "forward record", tests: ["2026-12-02-outside-forward", "2026-12-07-pm-source-vs-mid-forward"], note: "No free point-in-time options history, so forward only." },
  { data: "S&P 500 level and its own recent swing", contracts: "Kalshi S&P 500 close ladders", status: "registered today", tests: ["2026-12-07-pm-price-ladder-history"], note: "Daily closes; the bell curve over the sessions to the close." },
  { data: "Cboe implied volatility (VIX, VIX1D)", contracts: "Kalshi S&P 500 ranges", status: "forward record", tests: ["2026-12-07-pm-source-vs-mid-forward"], note: "Left out of the 2 December record by its allow-list; judged by the new forward test from 2026-12-08." },
  { data: "10-year Treasury yield (Treasury / FRED)", contracts: "Kalshi 10-year yield ladders", status: "registered today", tests: ["2026-12-07-pm-price-ladder-history"], note: "The previous published close only, so traders see a fresher yield than this arm does." },
  { data: "Initial jobless claims (Labor Department / FRED)", contracts: "Kalshi weekly claims questions", status: "registered today", tests: ["2026-12-07-pm-price-ladder-history", "2026-12-07-pm-source-vs-mid-forward"], note: "History is short (81 questions); forward from 2026-12-08." },
  { data: "Fed funds futures and SOFR / OIS curves", contracts: "Kalshi and Polymarket Fed-decision questions", status: "forward record", tests: ["2026-12-02-outside-forward", "2026-12-07-pm-source-vs-mid-forward"], note: "No free point-in-time futures history; forward only." },
  { data: "Cleveland Fed inflation nowcast", contracts: "Kalshi CPI questions", status: "forward record", tests: ["2026-12-02-outside-forward", "2026-12-07-pm-source-vs-mid-forward"], note: "The nowcast's daily history is not kept point-in-time; forward only." },
  { data: "Atlanta Fed GDPNow", contracts: "Kalshi GDP questions", status: "forward record", tests: ["2026-12-07-pm-source-vs-mid-forward"], note: "About four releases a year; it will take years to reach 100 questions." },
  { data: "AAA and EIA gas prices", contracts: "Kalshi weekly and monthly gas questions", status: "tested", tests: ["2026-12-02-gas-weekly-3day"], note: "Forward, 40 weeks." },
  { data: "Freddie Mac rate and the 10-year Treasury", contracts: "Kalshi weekly mortgage-rate questions", status: "tested", tests: ["2026-12-02-mortgage-treasury-conditional"], note: "Forward, 40 weeks." },
  { data: "Sportsbook consensus lines (The Odds API, ESPN, Bovada)", contracts: "Kalshi and Polymarket game winners", status: "forward record", tests: ["2026-12-02-outside-forward", "2026-12-02-archive-same-question", "2026-12-07-pm-source-vs-mid-forward"], note: "Player props tested separately." },
  { data: "Sportsbook player-prop lines", contracts: "Kalshi NFL player props", status: "tested", tests: ["2026-12-02-props-sportsbook-line", "2026-12-02-props-model-gate", "2026-12-07-props-usage-matchup-forward"], note: "" },
  { data: "Other forecasting venues (PredictIt, Smarkets)", contracts: "the same questions on Kalshi and Polymarket", status: "forward record", tests: ["2026-12-02-outside-forward"], note: "" },
  { data: "Live FX and oil prices", contracts: "Kalshi EUR/USD, USD/JPY and WTI ladders", status: "not testable yet", tests: [], note: "The archive's FX and oil questions settle at times the site's daily data does not line up with; not registered." },
];

// ------------------------------------------------------------------ the forward test 2026-12-07-pm-source-vs-mid-forward

export const FORWARD_ID = "2026-12-07-pm-source-vs-mid-forward";
/** Rows written before this instant are never read (the entry was registered on 2026-12-07). */
export const FORWARD_FROM = "2026-12-08T00:00:00Z";
export const FORWARD_NEEDED = 100;
export const FORWARD_DECIDE = 300;
export const FORWARD_LAST_DAY = "2027-12-31";

/** The source family of a reader id: the same grouping as the outside record, plus the prefixes written in the register. */
export function familyOf(source: string): string {
  const s = String(source ?? "");
  for (const p of ["cboe", "deribit", "cleveland", "treasury", "gas", "jobless", "weather", "espn", "bookmaker", "nws"]) if (s === p || s.startsWith(`${p}-`)) return p;
  return s.replace(/-(btc|eth)$/, "");
}

export type ForwardRow = { venue: string; id: string; source: string; event_id: string; at: string; closes_at: string | null; chance: number; bid: number | null; ask: number | null; yes: boolean | null };

/** Per bet and source, the row closest to 24 hours before the close among rows 12 to 36 hours before it. */
export function dayBefore(rows: ForwardRow[]): ForwardRow[] {
  const best = new Map<string, { row: ForwardRow; off: number }>();
  for (const r of rows) {
    if (!r.closes_at || r.at < FORWARD_FROM) continue;
    const lead = (Date.parse(r.closes_at) - Date.parse(r.at)) / 3_600_000;
    if (!(lead >= 12 && lead <= 36)) continue;
    const key = `${r.venue}|${r.id}|${r.source}`;
    const off = Math.abs(lead - 24);
    const had = best.get(key);
    if (!had || off < had.off || (off === had.off && r.at < had.row.at)) best.set(key, { row: r, off });
  }
  return [...best.values()].map((b) => b.row);
}

const hold = (x: number) => Math.min(0.995, Math.max(0.005, x));
const ll = (p: number, yes: boolean) => -Math.log(yes ? hold(p) : 1 - hold(p));

function grouped(xs: Array<{ g: string; x: number }>) {
  const n = xs.length;
  if (!n) return { mean: null as number | null, t: null as number | null };
  const sums = new Map<string, { s: number; c: number }>();
  for (const r of xs) {
    const g = sums.get(r.g) ?? { s: 0, c: 0 };
    g.s += r.x;
    g.c += 1;
    sums.set(r.g, g);
  }
  const mean = xs.reduce((a, r) => a + r.x, 0) / n;
  const G = sums.size;
  if (G < 2) return { mean, t: null };
  let v = 0;
  for (const g of sums.values()) v += (g.s - mean * g.c) ** 2;
  const se = Math.sqrt((v * G) / (G - 1)) / n;
  return { mean, t: se > 0 ? mean / se : null };
}

export type FamilyScore = {
  family: string;
  rows: number;
  settled: number;
  events: number;
  sourceLoss: number | null;
  midLoss: number | null;
  gap: number | null;
  gapT: number | null;
  trades: number;
  tradeMean: number | null;
  tradeT: number | null;
  won: number | null;
  avgFee: number | null;
  verdict: "filling in" | "passed" | "no edge" | "too few to tell";
};

/** The registered scoring, per family. `today` (YYYY-MM-DD) decides only whether the last day has passed. */
export function scoreForward(raw: ForwardRow[], today: string): FamilyScore[] {
  const rows = dayBefore(raw).filter((r) => r.bid != null && r.ask != null && (r.ask as number) > (r.bid as number) && r.chance >= 0 && r.chance <= 1);
  const by = new Map<string, ForwardRow[]>();
  for (const r of rows) {
    const f = familyOf(r.source);
    by.set(f, [...(by.get(f) ?? []), r]);
  }
  const out: FamilyScore[] = [];
  for (const [family, rs] of by) {
    const done = rs.filter((r) => r.yes != null);
    const g = (r: ForwardRow) => `${r.venue}|${r.event_id}`;
    const events = new Set(done.map(g)).size;
    const mid = (r: ForwardRow) => ((r.bid as number) + (r.ask as number)) / 2;
    const gap = grouped(done.map((r) => ({ g: g(r), x: ll(mid(r), !!r.yes) - ll(r.chance, !!r.yes) })));
    const trades: Array<{ g: string; x: number; won: boolean; fee: number }> = [];
    for (const r of done) {
      const e = entryFor(r.venue, r.chance, r.bid, r.ask);
      if (!e) continue;
      const won = e.side === "yes" ? !!r.yes : !r.yes;
      trades.push({ g: g(r), x: ((won ? 1 : 0) - e.price - e.fee) / (e.price + e.fee), won, fee: e.fee });
    }
    const tr = grouped(trades);
    let verdict: FamilyScore["verdict"] = "filling in";
    const pass = (gap.t ?? 0) >= 3 && trades.length >= 30 && (tr.t ?? 0) >= 3;
    if (events >= FORWARD_NEEDED) verdict = pass ? "passed" : events >= FORWARD_DECIDE || today > FORWARD_LAST_DAY ? "no edge" : "filling in";
    else if (today > FORWARD_LAST_DAY) verdict = "too few to tell";
    // Decided-early "no edge" needs the full count; before it, a family with 100 events and no pass keeps filling in.
    out.push({
      family,
      rows: rs.length,
      settled: done.length,
      events,
      sourceLoss: done.length ? done.reduce((a, r) => a + ll(r.chance, !!r.yes), 0) / done.length : null,
      midLoss: done.length ? done.reduce((a, r) => a + ll(mid(r), !!r.yes), 0) / done.length : null,
      gap: gap.mean,
      gapT: gap.t,
      trades: trades.length,
      tradeMean: tr.mean,
      tradeT: tr.t,
      won: trades.length ? trades.filter((t) => t.won).length / trades.length : null,
      avgFee: trades.length ? trades.reduce((a, t) => a + t.fee, 0) / trades.length : null,
      verdict,
    });
  }
  return out.sort((a, b) => b.events - a.events || b.rows - a.rows || a.family.localeCompare(b.family));
}

// ------------------------------------------------------------------ open price-ladder questions -> the tested fair value

export type LadderArm = "btc" | "eth" | "spx";
export type LadderMatch = { arm: LadderArm; band: Band; kind: LevelKind };

const KALSHI_PREFIX: Array<[RegExp, LadderArm]> = [
  [/^KXBTCD?-/i, "btc"],
  [/^KXETHD?-/i, "eth"],
  [/^KXINXU?-/i, "spx"],
];

/**
 * Which underlying an open question is a price ladder on, and the band its "yes" covers. Kalshi by series prefix;
 * Polymarket only when the title names Bitcoin, Ethereum or the S&P 500 and the band reads plainly ("above",
 * "below", "between", or an outcome that is a single number under a title that says above or below). Touch and
 * deadline questions ("hit", "reach", "by") are left out: the bell curve is for where the price ends, not its path.
 */
export function ladderFor(row: { venue: string; id: string; event: string; outcome: string }): LadderMatch | null {
  const title = `${row.event}`;
  if (/\b(hit|reach|touch|dip|by end of|before|all[- ]time high|ath)\b/i.test(`${title} ${row.outcome}`)) return null;
  let arm: LadderArm | null = null;
  if (row.venue === "kalshi") arm = KALSHI_PREFIX.find(([re]) => re.test(row.id))?.[1] ?? null;
  else if (/\bbitcoin\b|\bBTC\b/i.test(title)) arm = "btc";
  else if (/\bethereum\b|\bETH\b/i.test(title)) arm = "eth";
  else if (/S&P\s?500|\bSPX\b/i.test(title)) arm = "spx";
  if (!arm) return null;
  let band = parseBand(row.outcome, title, "price");
  if (!band && /^\s*\$?[\d,]+(?:\.\d+)?k?\s*$/i.test(row.outcome)) {
    const x = Number(row.outcome.replace(/[$,\s]/g, "").replace(/k$/i, "000"));
    if (/\babove\b|\bover\b|greater than/i.test(title)) band = { lo: x, hi: null };
    else if (/\bbelow\b|\bunder\b|less than/i.test(title)) band = { lo: null, hi: x };
  }
  if (!band || (band.lo == null && band.hi == null)) return null;
  return { arm, band, kind: "price" };
}

/** Fee note for a venue at a price, for the tabs' fair-value line. */
export const feeNote = (venue: string, price: number) => feeAt(venue, price);

/**
 * The underlying's last price and its swing. Coins: `sigmaHour`, the standard deviation of the last 720 hourly log
 * returns (the registered method of 2026-12-07-pm-price-ladder-history). The S&P 500: `sigmaDay`, the standard
 * deviation of the last 60 daily log returns (the same entry's method for that arm).
 */
export type LadderInput = { spot: number; sigmaDay?: number | null; sigmaHour?: number | null; asOf: number | null };

const SESSION_MINUTES = CLOSE_MINUTE - OPEN_MINUTE;

/**
 * Sessions of New York stock trading between two instants, in whole sessions (390 minutes each): only the minutes
 * the exchange is open count, so weekends and NYSE holidays add nothing and an early close (1 p.m.) adds 210 minutes,
 * not 390 (math fix 2026-12-07, from the shared NYSE calendar). The swing over a span is the daily swing times the
 * square root of this. Before the math audit of 2026-12-07 anything over three days was counted as calendar days x
 * 5/7; before this fix holidays and early closes were counted as full sessions.
 */
export function sessionsBetween(from: number, to: number): number {
  if (!(to > from)) return 0;
  const minuteOf = (ms: number) => {
    const ny = newYorkNow(ms);
    return { day: ny.day, minute: ny.minute + (((ms % 60_000) + 60_000) % 60_000) / 60_000 };
  };
  const a = minuteOf(from);
  const b = minuteOf(to);
  let minutes = 0;
  for (let day = a.day; day <= b.day; day = addDays(day, 1)) {
    const close = closeMinuteOf(day);
    if (close == null) continue;
    const lo = Math.max(OPEN_MINUTE, day === a.day ? a.minute : 0);
    const hi = Math.min(close, day === b.day ? b.minute : 24 * 60);
    if (hi > lo) minutes += hi - lo;
  }
  return minutes / SESSION_MINUTES;
}

/**
 * The registered bell curve on a live question: coins swing around the clock (the day's swing spread over 24 hours),
 * the S&P 500 only in its sessions. Context only; the history test's verdict travels with it. null when the inputs or
 * the close are missing or the close has passed.
 */
export function liveLadderChance(m: LadderMatch, input: LadderInput | null | undefined, closesAt: string | null, now: number): number | null {
  if (!input || !(input.spot > 0) || !closesAt) return null;
  const close = Date.parse(closesAt);
  if (!Number.isFinite(close) || close <= now) return null;
  if (m.arm === "spx") {
    const sigmaDay = input.sigmaDay ?? 0;
    const tau = sessionsBetween(now, close);
    if (!(sigmaDay > 0) || !(tau > 0)) return null;
    const p = lognormalChanceOf(input.spot, m.band, sigmaDay, tau);
    return p == null ? null : Math.min(0.99, Math.max(0.01, p));
  }
  // Coins: only the tested hourly swing; a daily-close swing is not the tested curve, so nothing is shown without it.
  const sigmaHour = input.sigmaHour ?? 0;
  if (!(sigmaHour > 0)) return null;
  const hours = (close - now) / 3_600_000;
  const p = lognormalChanceOf(input.spot, m.band, sigmaHour, hours);
  return p == null ? null : Math.min(0.99, Math.max(0.01, p));
}

/** The swing per day from daily closes, oldest first: the standard deviation of the last 60 log returns. */
export function sigmaFromCloses(closes: number[], n = 60): number | null {
  const xs = closes.filter((c) => c > 0).slice(-(n + 1));
  if (xs.length < 21) return null;
  const r = xs.slice(1).map((x, i) => Math.log(x / xs[i]));
  const m = r.reduce((a, b) => a + b, 0) / r.length;
  return Math.sqrt(r.reduce((a, b) => a + (b - m) ** 2, 0) / (r.length - 1));
}

/**
 * The swing per hour from hourly closes, oldest first: the standard deviation of the log returns between the last
 * 721 closes (720 returns), as the registered test worked it out (scripts/backtest-pm-price-ladder.mjs). Like the test,
 * it needs at least 600 closes; missing hours are skipped, not filled.
 */
export function sigmaFromHourly(closes: number[], n = 720): number | null {
  const xs = closes.filter((c) => c > 0).slice(-(n + 1));
  if (xs.length < 600) return null;
  return sd(logReturns(xs));
}
