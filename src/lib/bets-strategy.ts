// The arithmetic behind the strategy view on the prediction-market tabs (Kalshi, Polymarket, Both exchanges,
// Politics, Economy, Weather). Pure: no database, no network, so every rule is tested on made-up rows.
//
// What is here, and what it is NOT:
//   - market quality (spread, spread after the fee, depth, day volume, time to close, settlement source) and the
//     filter the strategy brief names (3-8 cents of spread, at least $1,000 a day, a named settlement source);
//   - the fee rules: Kalshi taker 0.07 x p x (1 - p) per contract, rounded up per order (kalshiOrderFee in bets.ts),
//     Kalshi maker 0 except designated series at 0.0175 x p x (1 - p); Polymarket the rate in each market's own
//     listing (feesEnabled + feeSchedule.rate), the same p x (1 - p) shape (gap-math.ts);
//   - the doc's expected profit per contract, q - p - fee, where q is a chance from a TESTED source only;
//   - warnings (adverse selection): a scheduled release inside N hours, the market's own close inside N hours, a jump;
//   - groups of questions that move together (the Fed's months, one election, one city's weather);
//   - the frozen measures of the four forward tests registered on 2026-12-06 (H10 gap log, cross-venue lead/lag,
//     large-trade imbalance, paper market making). Nothing here sizes a stake, places an order or advises anyone.
import { kalshiOrderFee, kalshiRateOf } from "./bets.ts";
import { nextFomcDecision } from "./outside/release-calendar.ts";
import { nextClaimsRelease } from "./outside/release-times.ts";

export const STRATEGY_TESTS = {
  h10: "2026-12-06-h10-gap-sightings",
  leadLag: "2026-12-06-cross-venue-lead-lag",
  imbalance: "2026-12-06-large-trade-imbalance",
  paperMM: "2026-12-06-paper-market-making",
  h9: "2026-12-06-h9-maker-taker-split",
} as const;

// ------------------------------------------------------------------ fees

export const KALSHI_TAKER_RATE = 0.07;
/** Kalshi's maker fee on the series it designates; every other series charges makers nothing. */
export const KALSHI_MAKER_RATE = 0.0175;

/** Kalshi's taker fee for one order of `contracts` at price p, rounded up to the cent for the order. null when not a price. */
export const kalshiTakerFee = (p: number, contracts = 1, rate = KALSHI_TAKER_RATE) => kalshiOrderFee(p, contracts, rate);

/** Kalshi's maker fee for one order: zero unless the series is designated, then 0.0175 x p x (1 - p), rounded up per order. */
export function kalshiMakerFee(p: number, contracts = 1, designated = false): number | null {
  if (!designated) return p >= 0 && p <= 1 ? 0 : null;
  return kalshiOrderFee(p, contracts, KALSHI_MAKER_RATE);
}

/** Polymarket's taker fee per share at price p and the market's listed rate (0 when the listing charges none). */
export function polymarketFee(p: number, rate: number | null | undefined): number {
  const r = typeof rate === "number" && Number.isFinite(rate) && rate > 0 && rate < 1 ? rate : 0;
  return p >= 0 && p <= 1 ? r * p * (1 - p) : 0;
}

/**
 * The taker fee per contract for a one-contract order on either exchange, at the market's own rate (Kalshi: its
 * series rate when stored, else 0.07, dataaudit3 item 5; Polymarket: the listing's). Kalshi's rounds up to a whole cent.
 */
export function takerFeeOne(venue: string, p: number, rate?: number | null): number {
  if (venue === "kalshi") return kalshiTakerFee(p, 1, kalshiRateOf(rate)) ?? 0;
  // An unknown rate (null: fees on with a schedule the reader does not take as standard) is charged at the ceiling,
  // as legFee and favourite-quote.ts do, so no "after fees" figure is overstated (formulas1, 2026-12-21; it charged 0).
  return polymarketFee(p, rate == null ? POLY_RATE_CEILING : rate);
}

/** Polymarket's highest listed taker rate, charged where a market's own rate is unknown (null): an "after fees" figure is never overstated. */
export const POLY_RATE_CEILING = 0.05;

/**
 * dataaudit9 stage B: the one fee rule for a leg of a gap or a pair, per share, for an order of `contracts`, rounded as
 * each exchange rounds an order. Kalshi: rate x contracts x p x (1 - p) rounded UP to the cent for the order, at the
 * series' own rate (0.035 on its S&P 500 and Nasdaq-100 series; 0.07 when not stored). Polymarket (docs.polymarket.com
 * "Fees", read 2026-12-14): C x feeRate x p x (1 - p) in USDC, rounded to 5 decimal places, at the listing's rate (0 when
 * it charges none; the 0.05 ceiling when unknown). 0 outside (0, 1).
 */
export function legFee(venue: string, p: number, rate: number | null | undefined, contracts = 1): number {
  if (!(p > 0 && p < 1) || !(contracts > 0)) return 0;
  if (venue === "kalshi") return (kalshiOrderFee(p, contracts, kalshiRateOf(rate)) ?? 0) / contracts;
  const r = typeof rate === "number" && Number.isFinite(rate) ? (rate > 0 && rate < 1 ? rate : 0) : POLY_RATE_CEILING;
  // audit16: a hair added before rounding, as kalshiOrderFee takes one off before rounding up, so that an exact half
  // (rate 0.05 at 3.7c: 0.178155 on 100 contracts) rounds up as the published rule and the database do, not down because
  // floating point holds it as 17815.4999999. The live value check named 6 of 4,000 quotes off by 1e-7 a share on 12-23.
  return Math.round(contracts * r * p * (1 - p) * 1e5 + 1e-6) / 1e5 / contracts;
}

/**
 * audit16: the gap list's cross pair from both stored quotes (bets.server.ts betGaps): "yes" where it is cheaper to buy,
 * "no" on the other at one dollar less its bid, and what is left after both legs' fees, each a one-contract order at its
 * own market's rate (legFee). At most one way has a gap above zero (the two gaps add to minus both spreads), so the way
 * with the bigger gap before fees is also the better one after them. Pure; the gap recompute check calls it.
 */
export function crossLegs(kBid: number, kAsk: number, kRate: number | null | undefined, pBid: number, pAsk: number, pRate: number | null | undefined): { cheap: "kalshi" | "polymarket"; gap: number; net: number } {
  const cheap = pBid - kAsk >= kBid - pAsk ? "kalshi" : "polymarket";
  const gap = cheap === "kalshi" ? pBid - kAsk : kBid - pAsk;
  const net = gap - (cheap === "kalshi" ? legFee("kalshi", kAsk, kRate) + legFee("polymarket", 1 - pBid, pRate) : legFee("kalshi", 1 - kBid, kRate) + legFee("polymarket", pAsk, pRate));
  return { cheap, gap, net };
}

/**
 * audit16: the fee of betting against every outcome of a one-winner question: a No on each at one dollar less its bid,
 * `contracts` each, at each outcome's own rate (legFee: Kalshi's order fee rounded up to the cent, Polymarket's listed
 * rate, the 5% ceiling when not stored). Before, the stored list charged Kalshi's rate unrounded and Polymarket nothing,
 * and the live check charged the rate unrounded on both: a field of ten 11-cent bids showed 3 cents a set left over
 * where the published fees leave none.
 */
export function fieldFee(venue: string, legs: ReadonlyArray<{ bid: number; rate: number | null | undefined }>, contracts = 1): number {
  return legs.reduce((sum, leg) => sum + (leg.bid > 0 && leg.bid < 1 ? legFee(venue, 1 - leg.bid, leg.rate, contracts) : 0), 0);
}

/**
 * audit17: a field costed at the sets standing at its bids (the smallest bid size across the legs): each leg one order
 * of `sets` contracts, so Kalshi's round-up to the cent is paid once an order, not once a contract. Per set and for all
 * of them; null when the depth is unknown (Polymarket's listing gives none) or under two sets (the one-set figure stands).
 */
export function fieldAtSets(venue: string, legs: ReadonlyArray<{ bid: number; rate: number | null | undefined }>, sets: number | null): { sets: number; fees: number; net: number; total: number } | null {
  if (sets == null || !Number.isFinite(sets) || sets < 2) return null;
  const n = Math.floor(sets);
  const bids = legs.reduce((sum, leg) => sum + leg.bid, 0);
  const fees = fieldFee(venue, legs, n);
  const net = bids - 1 - fees;
  return { sets: n, fees, net, total: Math.round(net * n * 1e6) / 1e6 };
}

/**
 * A ladder pair's two fees: Yes on the easier rung at its ask and No on the harder rung (one less its bid), each an
 * order of `contracts` (one by default; audit21: the list's ladders cost LIST_CONTRACTS) at that rung's own rate (bets-strategy.ts legFee). (dataaudit9 stage B: the gap scanner's stored and live figures).
 */
export function ladderFee(venue: string, easyAsk: number, easyRate: number | null | undefined, hardBid: number, hardRate: number | null | undefined, contracts = 1): number {
  return legFee(venue, easyAsk, easyRate, contracts) + legFee(venue, 1 - hardBid, hardRate, contracts);
}

/**
 * The money a matched pair (Yes on one listing, No on the other, or the reverse) leaves per $1 after both legs' fees,
 * the better of the two ways, from legFee on a `contracts` order (dataaudit9 stage B: the Both board's crossGap and the
 * event cards' pairAfterFees read this one function). null when neither way has both prices.
 */
export function pairBest(here: { venue: string; bid: number | null; ask: number | null; feeRate?: number | null }, there: { venue: string; bid: number | null; ask: number | null; feeRate?: number | null }, contracts = 100): { pays: number; way: "yes here, no there" | "no here, yes there" } | null {
  const leg = (venue: string, p: number, rate: number | null | undefined) => p + legFee(venue, p, rate, contracts);
  let best: { pays: number; way: "yes here, no there" | "no here, yes there" } | null = null;
  if (here.ask != null && there.bid != null) best = { pays: 1 - (leg(here.venue, here.ask, here.feeRate) + leg(there.venue, 1 - there.bid, there.feeRate)), way: "yes here, no there" };
  if (here.bid != null && there.ask != null) {
    const pays = 1 - (leg(here.venue, 1 - here.bid, here.feeRate) + leg(there.venue, there.ask, there.feeRate));
    if (!best || pays > best.pays) best = { pays, way: "no here, yes there" };
  }
  return best;
}

/**
 * audit20 (owner 2026-12-24, "Yes to everything"; the integrator's pick of the size): the gap list's one figure. A pair's
 * net per pair is costed as one order a leg of LIST_CONTRACTS contracts, Kalshi's round-up to the cent falling once on
 * each order, the same figure the board shows (bets-board.ts crossGap, pairBest at 100). Live, the size is limited by
 * the depth the walk finds (pairContracts). Before, the list charged a one-contract order a leg, so 23 of 123 stored
 * pairs on 2026-12-24 read "eaten by fees" on the list and paying on the board; the one-contract figure is kept only as
 * a hover note.
 */
export const LIST_CONTRACTS = 100;

/** How many contracts a leg the live figure is costed at: the walk's paying depth, else the size at the best prices, capped at LIST_CONTRACTS. */
export function pairContracts(walkPairs: number | null | undefined, shares: number | null | undefined): number {
  const depth = walkPairs != null && walkPairs >= 1 ? walkPairs : shares != null && shares >= 1 ? shares : LIST_CONTRACTS;
  return Math.max(1, Math.min(LIST_CONTRACTS, Math.floor(depth)));
}

/**
 * audit21 (owner yes 2026-12-24, item 2: "ladders and fields cap at 100 contracts a side, like the gaps list"): how many
 * contracts a side a ladder pair or a one-winner field is costed at, the same rule as a cross pair's (pairContracts with
 * no walk): the size on offer, at most LIST_CONTRACTS, and LIST_CONTRACTS where no size is published. Before, a ladder's
 * and a field's per-pair figure was a one-contract order a side while its "locks in" line used the whole size on offer
 * (audit19 ladderLocked, audit17 fieldAtSets): two figures on one row, neither the list's 100.
 */
export const sideContracts = (onOffer: number | null | undefined): number => pairContracts(null, onOffer);

/** The list's figure for a stored pair: pairBest at `contracts` a leg (the board's own function), with the way it runs. */
export function crossAtSize(kBid: number, kAsk: number, kRate: number | null | undefined, pBid: number, pAsk: number, pRate: number | null | undefined, contracts = LIST_CONTRACTS): { cheap: "kalshi" | "polymarket"; net: number } | null {
  const best = pairBest({ venue: "kalshi", bid: kBid, ask: kAsk, feeRate: kRate }, { venue: "polymarket", bid: pBid, ask: pAsk, feeRate: pRate }, contracts);
  return best ? { cheap: best.way === "yes here, no there" ? "kalshi" : "polymarket", net: best.pays } : null;
}

/** The doc's expected profit per contract: the chance q, less the price paid, less the fee. Arithmetic, not a forecast. */
export const expectedProfit = (q: number, p: number, fee: number) => q - p - fee;

// ------------------------------------------------------------------ market quality

export type QualityInput = {
  venue: string;
  bid: number | null;
  ask: number | null;
  bidSize?: number | null;
  askSize?: number | null;
  /** Kalshi: contracts traded in the last day; Polymarket: dollars. */
  volumeDay: number;
  price: number | null;
  closesAt: string | null;
  /** The settlement source as the listing names it; "" when none is named. */
  settles?: string | null;
  /** Polymarket's listed taker rate. */
  feeRate?: number | null;
};

export type Quality = {
  /** Ask less bid, in cents. null without a two-sided quote. */
  spreadC: number | null;
  /** The spread plus a one-contract taker fee on each side (buy at the ask, sell at the bid), in cents: the cost of a round trip. */
  roundTripC: number | null;
  /** Contracts standing at the best bid and ask, when the listing publishes them (Kalshi does; Polymarket's listing does not). */
  depthBid: number | null;
  depthAsk: number | null;
  /** The day's trading in dollars. Kalshi counts contracts, so it is contracts x price, an approximation. */
  dayDollars: number;
  dayDollarsApprox: boolean;
  hoursToClose: number | null;
  settles: string;
  /** Meets the brief's filter: 3-8 cents of spread, at least $1,000 traded in the day, a named settlement source. */
  passes: boolean;
  /** Why it does not, in a few words each. */
  misses: string[];
};

export const QUALITY_FILTER = { minSpreadC: 3, maxSpreadC: 8, minDayDollars: 1000 } as const;

const finite = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);

export function qualityOf(m: QualityInput, now: number): Quality {
  const twoSided = finite(m.bid) && finite(m.ask) && m.bid > 0 && m.ask < 1 && m.ask >= m.bid;
  const spreadC = twoSided ? Math.round(((m.ask as number) - (m.bid as number)) * 1000) / 10 : null;
  const roundTripC = twoSided ? Math.round(((m.ask as number) - (m.bid as number) + takerFeeOne(m.venue, m.ask as number, m.feeRate) + takerFeeOne(m.venue, 1 - (m.bid as number), m.feeRate)) * 1000) / 10 : null;
  const approx = m.venue === "kalshi";
  const unitPrice = finite(m.price) ? m.price : twoSided ? ((m.bid as number) + (m.ask as number)) / 2 : null;
  const dayDollars = approx ? (unitPrice != null ? Math.max(0, m.volumeDay) * unitPrice : 0) : Math.max(0, m.volumeDay || 0);
  const close = m.closesAt ? Date.parse(m.closesAt) : NaN;
  const hoursToClose = Number.isFinite(close) ? (close - now) / 3600000 : null;
  const settles = (m.settles ?? "").trim();
  const misses: string[] = [];
  if (spreadC == null) misses.push("no two-sided quote");
  else if (spreadC < QUALITY_FILTER.minSpreadC) misses.push(`spread under ${QUALITY_FILTER.minSpreadC}¢`);
  else if (spreadC > QUALITY_FILTER.maxSpreadC) misses.push(`spread over ${QUALITY_FILTER.maxSpreadC}¢`);
  if (dayDollars < QUALITY_FILTER.minDayDollars) misses.push("under $1,000 traded in the day");
  if (!settles) misses.push("no settlement source named in the listing");
  return {
    spreadC,
    roundTripC,
    depthBid: finite(m.bidSize) && m.bidSize > 0 ? m.bidSize : null,
    depthAsk: finite(m.askSize) && m.askSize > 0 ? m.askSize : null,
    dayDollars,
    dayDollarsApprox: approx,
    hoursToClose,
    settles,
    passes: misses.length === 0,
    misses,
  };
}

/**
 * One market's "yes" ask plus its "no" ask. On both exchanges one book serves both sides (a "no" is bought by selling
 * "yes" at the bid), so this is always one dollar plus the spread: buying both sides of ONE market can never cost less
 * than a dollar. Shown so the reader sees why the scanner never lists such a case.
 */
export function bothSidesCost(bid: number, ask: number): number {
  return ask + (1 - bid);
}

export { settlementSourceOf } from "./bets.ts";

// ------------------------------------------------------------------ warnings (adverse selection)

export type Flag = { kind: "release" | "closing" | "jump"; text: string };

const FED = /\b(fed(eral reserve)?|fomc|federal funds|fed funds|rate (cut|hike)s?|interest rates?)\b/i;
const CLAIMS = /\b(jobless|initial) claims\b/i;
export const JUMP = 0.1;

/**
 * Reasons a resting order here is likely to be picked off: news is scheduled before the next check, or the price has
 * just jumped. A scheduled release comes from the site's own calendar (FOMC statements, weekly jobless claims); the
 * market's own close is treated as its deciding moment. N is in hours.
 */
export function adverseFlags(m: { title: string; closesAt: string | null; changeDay: number | null }, now: number, hours = 24): Flag[] {
  const out: Flag[] = [];
  const within = (at: number) => at > now && at - now <= hours * 3600000;
  const h = (at: number) => Math.max(1, Math.round((at - now) / 3600000));
  if (FED.test(m.title)) {
    const fomc = nextFomcDecision(now);
    const at = fomc ? Date.parse(fomc.statementAt) : NaN;
    if (Number.isFinite(at) && within(at)) out.push({ kind: "release", text: `Fed statement in about ${h(at)}h` });
  }
  if (CLAIMS.test(m.title)) {
    const c = nextClaimsRelease(now);
    const at = c ? Date.parse(c.at) : NaN;
    if (Number.isFinite(at) && within(at)) out.push({ kind: "release", text: `jobless claims out in about ${h(at)}h` });
  }
  const close = m.closesAt ? Date.parse(m.closesAt) : NaN;
  if (Number.isFinite(close) && within(close)) out.push({ kind: "closing", text: `closes in about ${h(close)}h` });
  if (finite(m.changeDay) && Math.abs(m.changeDay) >= JUMP) out.push({ kind: "jump", text: `moved ${m.changeDay > 0 ? "up" : "down"} ${Math.round(Math.abs(m.changeDay) * 100)} points today` });
  return out;
}

// ------------------------------------------------------------------ groups that move together

const TOPICS: Array<[RegExp, string]> = [
  [/\b(fed(eral reserve)?|fomc|federal funds|fed funds|powell|rate (cut|hike)s?)\b/i, "Federal Reserve decisions"],
  [/\b(cpi|inflation|pce)\b/i, "Inflation readings"],
  [/\b(unemployment|jobs report|payrolls?|jobless claims|nonfarm)\b/i, "Jobs figures"],
  [/\b(gdp|recession)\b/i, "Growth and recession"],
  [/\b(president(ial)?|white house)\b.*\b20(28|32)\b|\b20(28|32)\b.*\bpresident/i, "Next presidential election"],
  [/\b(senate|house|midterms?|congress)\b/i, "Control of Congress"],
  [/\b(bitcoin|btc)\b/i, "Bitcoin price"],
  [/\b(ethereum|eth)\b/i, "Ether price"],
  [/\b(s&p ?500|nasdaq|dow jones|spx)\b/i, "Stock indexes"],
  [/\b(gas prices?|gasoline|oil|wti|brent)\b/i, "Energy prices"],
];

/** The topic a question belongs to, for grouping questions whose prices move together. Weather is grouped by city. */
export function topicOf(title: string, category = ""): string | null {
  const weather = title.match(/\b(?:high(?:est)? temp(?:erature)?|temperature|rain|snow)\b.*?\bin ([A-Z][a-zA-Z .]+?)(?:\s+(?:on|today|tomorrow|for|this|be|above|below)\b|[?,]|$)/);
  if (weather && /weather|climate|temp|rain|snow/i.test(`${category} ${title}`)) return `Weather: ${weather[1].trim()}`;
  for (const [re, label] of TOPICS) if (re.test(title)) return label;
  return null;
}

export type GroupRow = { venue: string; eventId: string; title: string; category: string; volumeDay: number };
export type Group = { label: string; questions: number; venues: string[]; examples: string[] };

/** Topics holding two or more different questions. Several bets on one Fed meeting count as one question; several months count apart. */
export function correlatedGroups(rows: GroupRow[], limit = 12): Group[] {
  const by = new Map<string, { events: Map<string, { title: string; vol: number }>; venues: Set<string> }>();
  for (const r of rows) {
    const t = topicOf(r.title, r.category);
    if (!t) continue;
    const g = by.get(t) ?? { events: new Map(), venues: new Set<string>() };
    const k = `${r.venue}|${r.eventId}`;
    const e = g.events.get(k);
    g.events.set(k, { title: r.title, vol: (e?.vol ?? 0) + (r.volumeDay || 0) });
    g.venues.add(r.venue);
    by.set(t, g);
  }
  return [...by.entries()]
    .filter(([, g]) => g.events.size >= 2)
    .map(([label, g]) => ({ label, questions: g.events.size, venues: [...g.venues].sort(), examples: [...g.events.values()].sort((a, b) => b.vol - a.vol).slice(0, 3).map((e) => e.title) }))
    .sort((a, b) => b.questions - a.questions || a.label.localeCompare(b.label))
    .slice(0, limit);
}

/** Which tab a category belongs to, for the Politics, Economy and Weather tabs. */
export function topicTab(category: string, title = ""): "politics" | "economy" | "weather" | null {
  const c = `${category} ${title}`;
  if (/weather|climate|temperature/i.test(category) || /\bhigh(?:est)? temp/i.test(title)) return "weather";
  if (/politic|election/i.test(category)) return "politics";
  if (/econ|financ|fed\b|inflation/i.test(category) || /\b(fed|cpi|gdp|unemployment|payrolls|jobless claims|recession|inflation)\b/i.test(c)) return "economy";
  return null;
}

// ------------------------------------------------------------------ statistics shared by the forward tests

export type Stat = {
  n: number;
  clusters: number;
  mean: number | null;
  se: number | null;
  t: number | null;
  /** Set only when the rows carry outcomes and every one agrees; se is then at least `floor` (see clusteredMean). */
  oneWay?: "won" | "lost";
  floor?: number;
};

/**
 * Mean of x with a standard error grouped by cluster (each cluster's summed residual; CR1 scaling). When every row
 * carries its outcome (`won`) and price paid (`p`) and all outcomes agree, the residuals hold only the spread of prices
 * paid, so the error is at least the coin-flip floor sqrt(p(1-p)/clusters) at the mean price (bets11; bets10 found a t
 * of 38.5 on 18 markets that all won). Rows without outcomes read exactly as they always have.
 */
export function clusteredMean(rows: ReadonlyArray<{ cluster: string; x: number; won?: boolean; p?: number }>): Stat {
  const n = rows.length;
  if (!n) return { n: 0, clusters: 0, mean: null, se: null, t: null };
  const mean = rows.reduce((a, r) => a + r.x, 0) / n;
  const g = new Map<string, number>();
  for (const r of rows) g.set(r.cluster, (g.get(r.cluster) ?? 0) + (r.x - mean));
  const G = g.size;
  if (G < 2) return { n, clusters: G, mean, se: null, t: null };
  let ss = 0;
  for (const v of g.values()) ss += v * v;
  const se = Math.sqrt((G / (G - 1)) * ss) / n;
  const first = rows[0].won;
  if (first != null && rows.every((r) => r.won === first && r.p != null)) {
    const p = rows.reduce((a, r) => a + (r.p as number), 0) / n;
    const floor = Math.sqrt(Math.max(0, p * (1 - p)) / G);
    const wide = Math.max(se, floor);
    return { n, clusters: G, mean, se: wide, t: wide > 0 ? mean / wide : null, oneWay: first ? "won" : "lost", floor };
  }
  return { n, clusters: G, mean, se, t: se > 0 ? mean / se : null };
}

export type Slope = { n: number; clusters: number; slope: number | null; se: number | null; t: number | null };

/** Least-squares slope of y on x (with an intercept), standard error grouped by cluster. */
export function clusteredSlope(rows: Array<{ cluster: string; x: number; y: number }>): Slope {
  const n = rows.length;
  if (n < 3) return { n, clusters: new Set(rows.map((r) => r.cluster)).size, slope: null, se: null, t: null };
  const mx = rows.reduce((a, r) => a + r.x, 0) / n;
  const my = rows.reduce((a, r) => a + r.y, 0) / n;
  let sxx = 0;
  let sxy = 0;
  for (const r of rows) {
    sxx += (r.x - mx) ** 2;
    sxy += (r.x - mx) * (r.y - my);
  }
  const g = new Map<string, number>();
  if (!(sxx > 0)) return { n, clusters: new Set(rows.map((r) => r.cluster)).size, slope: null, se: null, t: null };
  const b = sxy / sxx;
  const a = my - b * mx;
  for (const r of rows) g.set(r.cluster, (g.get(r.cluster) ?? 0) + (r.x - mx) * (r.y - a - b * r.x));
  const G = g.size;
  if (G < 2) return { n, clusters: G, slope: b, se: null, t: null };
  let ss = 0;
  for (const v of g.values()) ss += v * v;
  const se = Math.sqrt((G / (G - 1)) * ss) / sxx;
  return { n, clusters: G, slope: b, se, t: se > 0 ? b / se : null };
}

/** Splits rows into an earlier and a later half at the median time. */
export function halves<T extends { at: number }>(rows: T[]): [T[], T[]] {
  const sorted = [...rows].sort((a, b) => a.at - b.at);
  const mid = Math.floor(sorted.length / 2);
  return [sorted.slice(0, mid), sorted.slice(mid)];
}

/** A small deterministic hash in [0, 1), for placebos that must give the same answer every time. */
export function unitHash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 1000003) / 1000003;
}

export type ForwardState = "filling in" | "passed" | "did not pass" | "too few to tell";

// ------------------------------------------------------------------ H10: gaps that lock in money, how often and how long

export type Sighting = { kind: string; firstSeen: number; lastSeen: number; checks: number; bestProfit: number; outlay: number };
export type H10Row = { kind: string; spells: number; seenOnce: number; medianMinutes: number | null; p90Minutes: number | null; longestMinutes: number | null; medianProfit: number | null; totalProfit: number };
export type H10Table = { rows: H10Row[]; checks: number; checksWithAny: number; since: string | null };

const quantile = (xs: number[], q: number): number | null => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const pos = (s.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return s[lo] + (s[hi] - s[lo]) * (pos - lo);
};

/**
 * The H10 frequency table: per kind of gap (cross-exchange pair, ladder, one-winner field), how many spells were seen,
 * how many were seen at one check only (so lasted under one check interval), how long the rest stayed open, and the
 * dollars they locked in at the depth on offer, after fees. A spell's length is first to last sighting.
 */
export function h10Table(sightings: Sighting[], checks: { total: number; withAny: number; since: string | null }): H10Table {
  const kinds = [...new Set(sightings.map((s) => s.kind))].sort();
  const rows = kinds.map((kind) => {
    const xs = sightings.filter((s) => s.kind === kind);
    const minutes = xs.map((s) => Math.max(0, (s.lastSeen - s.firstSeen) / 60000));
    return {
      kind,
      spells: xs.length,
      seenOnce: xs.filter((s) => s.checks <= 1).length,
      medianMinutes: quantile(minutes, 0.5),
      p90Minutes: quantile(minutes, 0.9),
      longestMinutes: minutes.length ? Math.max(...minutes) : null,
      medianProfit: quantile(xs.map((s) => s.bestProfit), 0.5),
      totalProfit: xs.reduce((a, s) => a + (finite(s.bestProfit) ? s.bestProfit : 0), 0),
    };
  });
  return { rows, checks: checks.total, checksWithAny: checks.withAny, since: checks.since };
}

// ------------------------------------------------------------------ the stored ticks and trades

/** One read of a market's best quote. `at` is the run's moment, the same for every market read in that run. */
export type Tick = { venue: string; id: string; at: number; bid: number | null; ask: number | null; pair?: string | null };
/** One trade from the exchange's public tape, in "yes" terms: the taker bought "yes" (takerSide "yes") or "no". */
export type TapeTrade = { venue: string; id: string; tradeId: string; at: number; yesPrice: number; size: number; takerSide: "yes" | "no" };

export const midOf = (t: { bid: number | null; ask: number | null }, maxSpread = 0.1): number | null =>
  finite(t.bid) && finite(t.ask) && t.bid > 0 && t.ask < 1 && t.ask >= t.bid && t.ask - t.bid <= maxSpread + 1e-9 ? (t.bid + t.ask) / 2 : null;

// ------------------------------------------------------------------ paper market making (registered rule)

export const MM_RULE = { minSpread: 0.02, maxSpread: 0.1, lifeMs: 30 * 60000 } as const;
export type PaperFill = { venue: string; id: string; at: number; side: "bought yes" | "sold yes"; price: number };

/**
 * The registered fill rule: at each tick a paper bid for one "yes" at the best bid and a paper offer at the best ask
 * (only when the spread is 2 to 10 cents). The quote lives until the market's next tick, at most 30 minutes. The bid
 * is filled when a later trade on the tape prints strictly BELOW it with the taker selling "yes" (takerSide "no");
 * the offer when a trade prints strictly ABOVE it with the taker buying "yes". At most one fill per side per quote.
 * Trading strictly through the price is what says a resting order there would have been reached whatever its place
 * in the queue; it still assumes the paper order was there, its size was available, and nobody reacted to it.
 */
export function paperFills(ticks: Tick[], trades: TapeTrade[], rule: { minSpread: number; maxSpread: number; lifeMs: number } = MM_RULE): PaperFill[] {
  const byMarket = new Map<string, Tick[]>();
  for (const t of ticks) {
    const k = `${t.venue}|${t.id}`;
    const list = byMarket.get(k) ?? [];
    list.push(t);
    byMarket.set(k, list);
  }
  const tape = new Map<string, TapeTrade[]>();
  for (const tr of trades) {
    const k = `${tr.venue}|${tr.id}`;
    const list = tape.get(k) ?? [];
    list.push(tr);
    tape.set(k, list);
  }
  const out: PaperFill[] = [];
  for (const [k, list] of byMarket) {
    list.sort((a, b) => a.at - b.at);
    const tt = (tape.get(k) ?? []).sort((a, b) => a.at - b.at);
    for (let i = 0; i < list.length; i++) {
      const q = list[i];
      if (!finite(q.bid) || !finite(q.ask) || !(q.bid > 0) || !(q.ask < 1)) continue;
      const spread = q.ask - q.bid;
      if (spread < rule.minSpread - 1e-9 || spread > rule.maxSpread + 1e-9) continue;
      const end = Math.min(i + 1 < list.length ? list[i + 1].at : Infinity, q.at + rule.lifeMs);
      let bought = false;
      let sold = false;
      for (const tr of tt) {
        if (tr.at <= q.at) continue;
        if (tr.at > end) break;
        if (!bought && tr.takerSide === "no" && tr.yesPrice < q.bid - 1e-9) {
          bought = true;
          out.push({ venue: q.venue, id: q.id, at: tr.at, side: "bought yes", price: q.bid });
        }
        if (!sold && tr.takerSide === "yes" && tr.yesPrice > q.ask + 1e-9) {
          sold = true;
          out.push({ venue: q.venue, id: q.id, at: tr.at, side: "sold yes", price: q.ask });
        }
        if (bought && sold) break;
      }
    }
  }
  return out.sort((a, b) => a.at - b.at || a.id.localeCompare(b.id));
}

/** The maker fee charged on a paper fill: Kalshi at the designated-series rate on every fill (the higher case, since which series are designated is not stored), Polymarket none. */
export const paperMakerFee = (venue: string, price: number) => (venue === "kalshi" ? KALSHI_MAKER_RATE * price * (1 - price) : 0);

/** One fill held to settlement, per contract, after the maker fee. */
export function fillResult(f: PaperFill, yes: boolean): number {
  const fee = paperMakerFee(f.venue, f.side === "bought yes" ? f.price : 1 - f.price);
  return f.side === "bought yes" ? (yes ? 1 : 0) - f.price - fee : f.price - (yes ? 1 : 0) - fee;
}

export const MM_BAR = { minFills: 300, minMarkets: 40, judgeOn: "2027-06-30" } as const;

/**
 * `markets` counts the markets with a SETTLED fill (the bar's 40); `fillMarkets` counts every market with any paper fill.
 * The board once printed "0 markets" beside 92 fills: that was the settled count, read as if it were the fills' count.
 */
export type MMStatus = { fills: number; settled: number; markets: number; fillMarkets: number; all: Stat; early: Stat; late: Stat; placebo: Stat; state: ForwardState; why: string };

/**
 * The registered verdict. PASSED: the settled result per contract is above zero by 2 standard errors (grouped by
 * market) over all fills and in each time half, with at least 300 settled fills in 40 markets, and the placebo
 * (each fill's outcome taken from another settled market) is not. Judged once the bar is met or on 2027-06-30.
 */
export function mmStatus(fills: PaperFill[], results: Map<string, boolean>, now: number): MMStatus {
  const settled = fills.filter((f) => results.has(`${f.venue}|${f.id}`));
  const rows = settled.map((f) => ({ cluster: `${f.venue}|${f.id}`, x: fillResult(f, results.get(`${f.venue}|${f.id}`) as boolean), at: f.at }));
  const markets = new Set(rows.map((r) => r.cluster));
  const outcomes = [...results.entries()].filter(([k]) => markets.has(k)).sort(([a], [b]) => a.localeCompare(b));
  // Placebo: each fill scored on the outcome of the next settled market in name order, which knows nothing of it.
  const placeboRows = settled.map((f) => {
    const other = outcomes.length > 1 ? outcomes[(outcomes.findIndex(([k]) => k === `${f.venue}|${f.id}`) + 1) % outcomes.length] : null;
    return { cluster: `${f.venue}|${f.id}`, x: other ? fillResult(f, other[1]) : 0 };
  });
  const [e, l] = halves(rows);
  const all = clusteredMean(rows);
  const early = clusteredMean(e);
  const late = clusteredMean(l);
  const placebo = clusteredMean(placeboRows);
  const enough = rows.length >= MM_BAR.minFills && markets.size >= MM_BAR.minMarkets;
  const due = now >= Date.parse(`${MM_BAR.judgeOn}T00:00:00Z`);
  let state: ForwardState = "filling in";
  if (enough || due) {
    if (!enough) state = "too few to tell";
    else {
      const ok = [all, early, late].every((s) => s.t != null && s.t >= 2) && !(placebo.t != null && Math.abs(placebo.t) >= 2);
      state = ok ? "passed" : "did not pass";
    }
  }
  const why = `${rows.length} settled paper fills in ${markets.size} markets (the bar is ${MM_BAR.minFills} in ${MM_BAR.minMarkets}); ${fills.length - settled.length} more wait for their market to settle.`;
  const fillMarkets = new Set(fills.map((f) => `${f.venue}|${f.id}`)).size;
  return { fills: fills.length, settled: rows.length, markets: markets.size, fillMarkets, all, early, late, placebo, state, why };
}

// ------------------------------------------------------------------ cross-venue lead/lag (registered rule)

export const LEAD_RULE = { minGapMs: 10 * 60000, maxGapMs: 40 * 60000, minPairs: 30, minIntervals: 2000, judgeOn: "2027-06-30" } as const;
export type LeadRow = { pair: string; at: number; dK: number; dP: number; nextK: number; nextP: number };

/**
 * From ticks of strictly matched pairs, read in the same run on both exchanges: for each pair and three consecutive
 * runs 10 to 40 minutes apart, the change in each exchange's mid over the first interval and over the next one. A run
 * where the pair lacked a quote is still a run: the ones either side of it are not consecutive (algo12).
 */
export function leadRows(ticks: Tick[], rule: { minGapMs: number; maxGapMs: number } = LEAD_RULE): LeadRow[] {
  const by = new Map<string, Map<number, { k?: number; p?: number }>>();
  for (const t of ticks) {
    if (!t.pair) continue;
    const mid = midOf(t);
    if (mid == null) continue;
    const m = by.get(t.pair) ?? new Map();
    const at = m.get(t.at) ?? {};
    if (t.venue === "kalshi") at.k = mid;
    else at.p = mid;
    m.set(t.at, at);
    by.set(t.pair, m);
  }
  const runs = new Map([...new Set(ticks.filter((t) => t.pair).map((t) => t.at))].sort((a, b) => a - b).map((at, i) => [at, i]));
  const out: LeadRow[] = [];
  for (const [pair, m] of by) {
    const pts = [...m.entries()].filter(([, v]) => v.k != null && v.p != null).sort((a, b) => a[0] - b[0]);
    for (let i = 0; i + 2 < pts.length; i++) {
      const [t0, a] = pts[i];
      const [t1, b] = pts[i + 1];
      const [t2, c] = pts[i + 2];
      if (runs.get(t2) !== (runs.get(t0) as number) + 2) continue;
      const g1 = t1 - t0;
      const g2 = t2 - t1;
      if (g1 < rule.minGapMs || g1 > rule.maxGapMs || g2 < rule.minGapMs || g2 > rule.maxGapMs) continue;
      out.push({ pair, at: t1, dK: (b.k as number) - (a.k as number), dP: (b.p as number) - (a.p as number), nextK: (c.k as number) - (b.k as number), nextP: (c.p as number) - (b.p as number) });
    }
  }
  return out;
}

export type LeadStatus = { intervals: number; pairs: number; polyLeads: Slope; kalshiLeads: Slope; polyEarly: Slope; polyLate: Slope; kalshiEarly: Slope; kalshiLate: Slope; placebo: Slope; state: ForwardState; finding: string };

/**
 * The registered verdict. "Polymarket leads": the slope of Kalshi's next change on Polymarket's last change is above
 * zero by 2 standard errors (grouped by pair) over all intervals and in each time half, and larger than the reverse
 * slope; "Kalshi leads" the same the other way round. Placebo: Polymarket's change taken from a different pair at the
 * same moment must not pass. Judged at 2,000 intervals over 30 pairs, or on 2027-06-30.
 */
export function leadStatus(rows: LeadRow[], now: number): LeadStatus {
  const pairs = new Set(rows.map((r) => r.pair));
  const pk = (xs: LeadRow[]) => clusteredSlope(xs.map((r) => ({ cluster: r.pair, x: r.dP, y: r.nextK })));
  const kp = (xs: LeadRow[]) => clusteredSlope(xs.map((r) => ({ cluster: r.pair, x: r.dK, y: r.nextP })));
  const [e, l] = halves(rows);
  const sortedPairs = [...pairs].sort();
  const byKey = new Map(rows.map((r) => [`${r.pair}|${r.at}`, r]));
  const placeboRows: Array<{ cluster: string; x: number; y: number }> = [];
  for (const r of rows) {
    // The next pair in name order read at the same moment, if any.
    const i = sortedPairs.indexOf(r.pair);
    for (let j = 1; j < sortedPairs.length; j++) {
      const o = byKey.get(`${sortedPairs[(i + j) % sortedPairs.length]}|${r.at}`);
      if (o) {
        placeboRows.push({ cluster: r.pair, x: o.dP, y: r.nextK });
        break;
      }
    }
  }
  const s = { polyLeads: pk(rows), kalshiLeads: kp(rows), polyEarly: pk(e), polyLate: pk(l), kalshiEarly: kp(e), kalshiLate: kp(l), placebo: clusteredSlope(placeboRows) };
  const enough = rows.length >= LEAD_RULE.minIntervals && pairs.size >= LEAD_RULE.minPairs;
  const due = now >= Date.parse(`${LEAD_RULE.judgeOn}T00:00:00Z`);
  const leads = (a: Slope, x: Slope, y: Slope, rev: Slope) => [a, x, y].every((v) => v.t != null && v.t >= 2) && (a.slope ?? 0) > (rev.slope ?? 0);
  const poly = leads(s.polyLeads, s.polyEarly, s.polyLate, s.kalshiLeads);
  const kal = leads(s.kalshiLeads, s.kalshiEarly, s.kalshiLate, s.polyLeads);
  const placeboPasses = s.placebo.t != null && s.placebo.t >= 2;
  let state: ForwardState = "filling in";
  if (enough || due) state = !enough ? "too few to tell" : (poly || kal) && !placeboPasses ? "passed" : "did not pass";
  const finding = state === "passed" ? (poly ? "Polymarket's moves came first and Kalshi's followed." : "Kalshi's moves came first and Polymarket's followed.") : state === "did not pass" ? "Neither exchange's moves reliably came first." : "";
  return { intervals: rows.length, pairs: pairs.size, ...s, state, finding };
}

// ------------------------------------------------------------------ large-trade imbalance (registered rule)

export const FLOW_RULE = { largeUsd: 500, windowMs: 3600000, horizonMs: 2 * 3600000, slackMs: 20 * 60000, minGrossUsd: 1000, minImbalance: 0.5, minEvents: 200, minMarkets: 30, judgeOn: "2027-06-30" } as const;
export type FlowEvent = { market: string; at: number; sign: 1 | -1; move: number; afterCost: number; imbalance: number };

/**
 * At each tick: the large trades (at least $500 paid by the taker) in the hour before. Imbalance = (dollars of large
 * takers buying "yes" less dollars buying "no") / all large dollars; an event when large dollars reach $1,000 and the
 * imbalance is at least 0.5 either way. Its move is the mid two hours later (the tick nearest, within 20 minutes) less
 * the mid now, signed by the imbalance; after cost it also pays half the spread at each end and a one-contract taker
 * fee at each end. The way out is sold into the quote of that tick however wide it is (algo12: an exit with a spread over
 * 10 cents was left out, though the entry sells it at the bid). Events in one market are at least two hours apart (the first is kept), so none overlap.
 */
export function flowEvents(ticks: Tick[], trades: TapeTrade[], rule: typeof FLOW_RULE = FLOW_RULE, polyRate: (id: string) => number | null = () => null): FlowEvent[] {
  const byMarket = new Map<string, Tick[]>();
  for (const t of ticks) {
    const k = `${t.venue}|${t.id}`;
    byMarket.set(k, [...(byMarket.get(k) ?? []), t]);
  }
  const tape = new Map<string, TapeTrade[]>();
  for (const tr of trades) {
    const k = `${tr.venue}|${tr.id}`;
    tape.set(k, [...(tape.get(k) ?? []), tr]);
  }
  const out: FlowEvent[] = [];
  for (const [k, list] of byMarket) {
    list.sort((a, b) => a.at - b.at);
    const tt = tape.get(k) ?? [];
    let lastEvent = -Infinity;
    for (const t of list) {
      if (t.at - lastEvent < rule.horizonMs) continue;
      const mid0 = midOf(t);
      if (mid0 == null) continue;
      let buy = 0;
      let sell = 0;
      for (const tr of tt) {
        if (tr.at > t.at || tr.at <= t.at - rule.windowMs) continue;
        const paid = tr.size * (tr.takerSide === "yes" ? tr.yesPrice : 1 - tr.yesPrice);
        if (paid < rule.largeUsd) continue;
        if (tr.takerSide === "yes") buy += paid;
        else sell += paid;
      }
      const gross = buy + sell;
      if (gross < rule.minGrossUsd) continue;
      const imbalance = (buy - sell) / gross;
      if (Math.abs(imbalance) < rule.minImbalance) continue;
      const target = t.at + rule.horizonMs;
      let later: Tick | null = null;
      for (const u of list) if (Math.abs(u.at - target) <= rule.slackMs && (!later || Math.abs(u.at - target) < Math.abs(later.at - target))) later = u;
      if (!later || !finite(later.bid) || !finite(later.ask) || !(later.bid > 0) || !(later.ask < 1) || later.ask < later.bid) continue;
      const mid1 = (later.bid + later.ask) / 2;
      const sign: 1 | -1 = imbalance > 0 ? 1 : -1;
      const move = sign * (mid1 - mid0);
      const venue = t.venue;
      const entry = sign > 0 ? (t.ask as number) : 1 - (t.bid as number);
      const exit = sign > 0 ? later.bid : 1 - later.ask;
      const fee = takerFeeOne(venue, entry, polyRate(t.id)) + takerFeeOne(venue, 1 - exit, polyRate(t.id));
      out.push({ market: k, at: t.at, sign, move, afterCost: exit - entry - fee, imbalance });
      lastEvent = t.at;
    }
  }
  return out.sort((a, b) => a.at - b.at);
}

export type FlowStatus = { events: number; markets: number; move: Stat; afterCost: Stat; early: Stat; late: Stat; placebo: Stat; state: ForwardState };

/**
 * The registered verdict. PASSED: the after-cost result (taking the side the large flow took, entering at the quote
 * and leaving two hours later at the quote, fees paid both ways) is above zero by 2 standard errors grouped by market,
 * over all events and in each time half, at 200 events in 30 markets or more; and the placebo (the side from a coin
 * hashed from the market and moment) does not pass. Judged once the bar is met or on 2027-06-30.
 */
export function flowStatus(events: FlowEvent[], now: number): FlowStatus {
  const markets = new Set(events.map((e) => e.market));
  const rows = events.map((e) => ({ cluster: e.market, x: e.afterCost, at: e.at }));
  const [e1, e2] = halves(rows);
  const placebo = clusteredMean(events.map((e) => ({ cluster: e.market, x: (unitHash(`${e.market}|${e.at}`) < 0.5 ? 1 : -1) * e.sign * e.move })));
  const s = { move: clusteredMean(events.map((e) => ({ cluster: e.market, x: e.move }))), afterCost: clusteredMean(rows), early: clusteredMean(e1), late: clusteredMean(e2), placebo };
  const enough = events.length >= FLOW_RULE.minEvents && markets.size >= FLOW_RULE.minMarkets;
  const due = now >= Date.parse(`${FLOW_RULE.judgeOn}T00:00:00Z`);
  let state: ForwardState = "filling in";
  if (enough || due) state = !enough ? "too few to tell" : [s.afterCost, s.early, s.late].every((x) => x.t != null && x.t >= 2) && !(placebo.t != null && Math.abs(placebo.t) >= 2) ? "passed" : "did not pass";
  return { events: events.length, markets: markets.size, ...s, state };
}

// ------------------------------------------------------------------ parsing the public tapes

const num = (x: unknown): number | null => {
  const n = typeof x === "string" ? Number(x) : typeof x === "number" ? x : NaN;
  return Number.isFinite(n) ? n : null;
};

/**
 * Kalshi's public trades for one market. Each row's price may come as `yes_price_dollars` (a string of dollars) or as
 * `yes_price` (whole cents), and its size as `count_fp` or `count`; both forms are read. taker_side is "yes" or "no".
 */
export function parseKalshiTrades(body: unknown, ticker: string): TapeTrade[] {
  const list = (body as { trades?: unknown })?.trades;
  const out: TapeTrade[] = [];
  for (const r of Array.isArray(list) ? (list as Array<Record<string, unknown>>) : []) {
    if (!r || (r.ticker != null && String(r.ticker) !== ticker)) continue;
    const dollars = num(r.yes_price_dollars);
    const cents = num(r.yes_price);
    const yesPrice = dollars != null ? dollars : cents != null ? cents / 100 : null;
    const size = num(r.count_fp) ?? num(r.count);
    const side = r.taker_side === "yes" || r.taker_side === "no" ? r.taker_side : null;
    const at = typeof r.created_time === "string" ? Date.parse(r.created_time) : NaN;
    const id = typeof r.trade_id === "string" ? r.trade_id : "";
    if (yesPrice == null || !(yesPrice > 0 && yesPrice < 1) || size == null || !(size > 0) || !side || !Number.isFinite(at) || !id) continue;
    out.push({ venue: "kalshi", id: ticker, tradeId: id, at, yesPrice, size, takerSide: side });
  }
  return out;
}

/**
 * Polymarket's public trades for one market (data-api /v2/trades?condition=, shape as in
 * src/lib/__fixtures__/free-feeds/sweep-pm-trades.json). Each row is taken as one taker's side of one outcome token:
 * buying the first outcome ("Yes", or the first named side) is a taker buying "yes"; selling it is a taker buying
 * "no" at one less the price; the second outcome the other way round. The id is the transaction hash plus the row's
 * place within it, since one transaction can carry several fills.
 */
export function parsePolymarketTrades(body: unknown, marketId: string, firstOutcome: string, secondOutcome: string): TapeTrade[] {
  const list = Array.isArray(body) ? body : (body as { data?: unknown })?.data;
  const out: TapeTrade[] = [];
  const seen = new Map<string, number>();
  for (const r of Array.isArray(list) ? (list as Array<Record<string, unknown>>) : []) {
    const side = r?.side === "BUY" || r?.side === "SELL" ? r.side : null;
    const price = num(r?.price);
    const size = num(r?.size);
    const ts = num(r?.timestamp);
    const outcome = typeof r?.outcome === "string" ? r.outcome.trim().toLowerCase() : "";
    // The v2 rows carry outcome_index (0 is the first outcome); older rows only the outcome's name.
    const index = num(r?.outcome_index);
    const first = index != null ? index === 0 : outcome === firstOutcome.trim().toLowerCase();
    const second = index != null ? index === 1 : outcome === secondOutcome.trim().toLowerCase();
    if (!side || price == null || !(price > 0 && price < 1) || size == null || !(size > 0) || ts == null || (!first && !second)) continue;
    const yesPrice = first ? price : 1 - price;
    const takerSide: "yes" | "no" = (first && side === "BUY") || (second && side === "SELL") ? "yes" : "no";
    const base = `${typeof r.transactionHash === "string" ? r.transactionHash : ts}|${outcome}|${side}|${price}|${size}`;
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    out.push({ venue: "polymarket", id: marketId, tradeId: `${base}|${n}`.slice(0, 200), at: ts > 1e12 ? ts : ts * 1000, yesPrice, size, takerSide });
  }
  return out;
}

/** A refusal status that pauses this module's reads of a host for a whole day. */
export const isDayRefusal = (status: number) => status === 403 || status === 418 || status === 429 || status === 451;
export const PAUSE_MS = 24 * 3600000;

/**
 * bets9 4b (tabs17's live check: Kalshi depth "1,390,893.27 / 1,266,823.31" with no unit): a depth figure, which Kalshi
 * lists in contracts (yes_bid_size_fp, fractional), rounded as the board's depth line rounds it (1.4M, 39.5K, 12, under 1).
 * The caller writes "contracts" after the pair.
 */
export function contractsText(x: number | null | undefined): string {
  if (x == null || !Number.isFinite(x)) return "–";
  if (x >= 1e6) return `${(x / 1e6).toFixed(1)}M`;
  if (x >= 1e3) return `${(x / 1e3).toFixed(1)}K`;
  if (x >= 1) return `${Math.round(x)}`;
  return x > 0 ? "under 1" : "0";
}
