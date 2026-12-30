// The arithmetic behind the market board that leads the Kalshi and Polymarket tabs (owner 2026-12-06: "lets also
// update our kalshi and polymarket tabs"). Pure: no database, no network, so every rule is tested on made-up rows
// (bets-board.test.ts). What is here:
//   - the seven subjects every tab is cut into (Politics, Economy, Weather, Sports, Crypto, Culture, Other);
//   - the lead lists: biggest movers, newly listed, closing in the next 24 hours, highest volume;
//   - the filters: closing soon, spread at most 3 cents, $1,000 a day or more, matched on the other exchange, has a
//     site model;
//   - a market's spread after fees, the matched market's gap after fees, the "markets at this price came true N in
//     100" band, the sum check on one-winner fields, and a descriptive Brier score;
//   - the parsers for the reads made when a market is opened: Kalshi's order book, a Kalshi series' settled markets,
//     Polymarket's closed markets and its largest trades.
// Nothing here is a forecast, sizes a stake, places an order or advises anyone. Every figure is display only.
import { kalshiOrderFee, kalshiRateOf } from "./bets.ts";
import { moveBesideLive } from "./quote-age.ts";
import { legFee, LIST_CONTRACTS, pairBest, takerFeeOne } from "./bets-strategy.ts";

// ------------------------------------------------------------------ subjects

export const SUBJECTS = ["Politics", "Economy", "Weather", "Sports", "Crypto", "Culture", "Other"] as const;
export type Subject = (typeof SUBJECTS)[number];

/**
 * The subject of a stored market, from the exchange's own category and, where the category says nothing, the title.
 * The category wins: Kalshi files under "Politics", "Economics", "Financials", "Climate and Weather", "Sports",
 * "Crypto", "Entertainment" and so on; Polymarket under its first broad tag (bets.ts polyCategory).
 */
export function subjectOf(category: string, title = ""): Subject {
  const c = (category ?? "").toLowerCase();
  if (/weather|climate/.test(c)) return "Weather";
  if (/crypto/.test(c)) return "Crypto";
  if (/sport|nfl|nba|mlb|nhl|soccer|football|tennis|golf|esports|ufc|f1\b/.test(c)) return "Sports";
  if (/politic|election|geopolit|world|government/.test(c)) return "Politics";
  if (/econ|financ|business|earning|compan|fed\b|rates|tech|science/.test(c)) return "Economy";
  if (/culture|entertain|music|movie|film|award|celebr|media|mentions|social/.test(c)) return "Culture";
  const t = (title ?? "").toLowerCase();
  if (/\b(high(?:est)? temp|temperature|rain|snow|hurricane)\b/.test(t)) return "Weather";
  if (/\b(bitcoin|btc|ethereum|eth|solana|xrp|crypto)\b/.test(t)) return "Crypto";
  if (/\b(vs\.?|nfl|nba|mlb|nhl|super bowl|world cup|premier league|champions league|grand slam)\b/.test(t)) return "Sports";
  if (/\b(election|president|senate|house|governor|nominee|prime minister|parliament|trump|congress)\b/.test(t)) return "Politics";
  if (/\b(fed|cpi|gdp|inflation|unemployment|payrolls|recession|rate cut|s&p|nasdaq|earnings)\b/.test(t)) return "Economy";
  if (/\b(oscar|grammy|emmy|album|movie|box office|song|billboard|netflix|spotify)\b/.test(t)) return "Culture";
  return "Other";
}

// ------------------------------------------------------------------ one stored market

/** One stored market as the board reads it from the bets table. Kalshi counts volume in contracts; Polymarket in dollars. */
export type BoardBet = {
  venue: "kalshi" | "polymarket";
  id: string;
  eventId: string;
  event: string;
  outcome: string;
  category: string;
  price: number | null;
  bid: number | null;
  ask: number | null;
  bidSize: number | null;
  askSize: number | null;
  volumeDay: number;
  openInterest: number | null;
  changeDay: number | null;
  changeHour: number | null;
  closesAt: string | null;
  listedAt: string | null;
  url: string;
  settles: string;
  feeRate: number | null;
  matchKey: string;
  exclusive: boolean;
  /** When the stored quote was read from the exchange (ISO). */
  seenAt: string | null;
  /** The list's own price, when a newer read was laid over it: changeDay and changeHour are moves up to THIS price (kpm2). */
  storedPrice?: number | null;
  /** The second named side of a two-sided bet (a game's other team), '' when the listing names one side only. */
  otherName?: string;
};

/** Dollars traded in the last day: Polymarket's figure as given, Kalshi's contracts priced at the price (null price: 50¢). */
export function dollarsDay(b: Pick<BoardBet, "venue" | "volumeDay" | "price">): number {
  const v = Number.isFinite(b.volumeDay) && b.volumeDay > 0 ? b.volumeDay : 0;
  return b.venue === "kalshi" ? v * (b.price ?? 0.5) : v;
}

/** Ask less bid, null without a two-sided quote. */
export const spreadOf = (bid: number | null, ask: number | null): number | null => (bid != null && ask != null && ask >= bid ? ask - bid : null);

/**
 * The spread after fees: what buying one Yes at the ask and selling it straight back at the bid costs, with the taker
 * fee for a one-contract order paid each way (Kalshi's rounds up to a whole cent per order; Polymarket's is the
 * listing's rate x p x (1 - p)). null without a two-sided quote.
 */
export function spreadAfterFees(venue: string, bid: number | null, ask: number | null, feeRate: number | null = null): number | null {
  const spread = spreadOf(bid, ask);
  if (spread == null || bid == null || ask == null) return null;
  return spread + takerFeeOne(venue, ask, feeRate) + takerFeeOne(venue, bid, feeRate);
}

/**
 * bets10: what buying one share now costs over the middle of the quote: the ask's distance above the mid plus the
 * one-contract taker fee at the ask, for Yes; the bid's distance below the mid plus the fee at 1 - bid, for No. Held to
 * settlement, a side must beat its price's own error by this much before it pays. null without a two-sided quote.
 */
export function costNow(venue: string, bid: number | null, ask: number | null, feeRate: number | null = null): { yes: number; no: number } | null {
  if (bid == null || ask == null || !(bid > 0 && ask < 1 && ask >= bid)) return null;
  const half = (ask - bid) / 2;
  return { yes: half + takerFeeOne(venue, ask, feeRate), no: half + takerFeeOne(venue, 1 - bid, feeRate) };
}

/**
 * tabs26: the chance at which buying each side now and holding it to settlement neither makes nor loses money after the
 * taker fee: Yes above `yes`, No below `no` (both as the chance of Yes). Between the two, neither side pays.
 */
export function breakEven(venue: string, bid: number | null, ask: number | null, feeRate: number | null = null): { yes: number; no: number } | null {
  if (bid == null || ask == null || !(bid > 0 && ask < 1 && ask >= bid)) return null;
  return { yes: ask + takerFeeOne(venue, ask, feeRate), no: bid - takerFeeOne(venue, 1 - bid, feeRate) };
}

/** bets10: the learn6 study's widest measured price error (research/learn6/bets-why.json, 2026-12-21): in every price band on both exchanges a side won within this much of its marked price. */
export const LEARN6_MAX_EDGE = 0.009;

/** Kalshi's taker fee in cents for an order of 1, 10 and 100 contracts at this price (rounded up per order), at the series' rate when stored. */
export function kalshiFeeCents(price: number | null, rate: number | null = null): Array<{ contracts: number; cents: number }> | null {
  if (price == null || !(price > 0 && price < 1)) return null;
  return [1, 10, 100].map((contracts) => ({ contracts, cents: Math.round((kalshiOrderFee(price, contracts, kalshiRateOf(rate)) ?? 0) * 100) }));
}

/** tabs27: a board reads each row's close about ten times a visit and most rows share their event's; a parsed time is kept. */
const PARSED = new Map<string, number>();
export function msOf(iso: string): number {
  let t = PARSED.get(iso);
  if (t === undefined) {
    if (PARSED.size >= 40_000) PARSED.clear();
    PARSED.set(iso, (t = Date.parse(iso)));
  }
  return t;
}
const hoursTo = (iso: string | null, now: number): number | null => {
  const t = iso ? msOf(iso) : NaN;
  return Number.isFinite(t) ? (t - now) / 3600000 : null;
};

// ------------------------------------------------------------------ lead lists and filters

export const FILTERS = ["closing", "tight", "traded", "matched", "model"] as const;
export type BoardFilter = (typeof FILTERS)[number];
export const FILTER_NAMES: Record<BoardFilter, string> = {
  closing: "Closing in 24h",
  tight: "Spread ≤ 3¢",
  traded: "≥ $1k a day",
  matched: "Matched on the other exchange",
  model: "Has a site model",
};
/** The filters' thresholds, kept in one place so the page can state them. */
export const BOARD_RULE = { closingHours: 24, maxSpread: 0.03, minDollarsDay: 1000, moverMin: 0.02, moverMinDollars: 500, /** Movers leave out questions all but decided (price at or beyond 3¢/97¢). */ moverDecided: 0.03, /** A mover's quote wider than this is not a move anyone could trade (tabs upgrade 2026-12-07). */ moverMaxSpread: 0.1, /** The closing and most-traded lists set aside markets priced at or beyond 1.5¢/98.5¢: a game already over, not yet settled. */ settled: 0.015, newHours: 72, lead: 6 } as const;

/** A market can still be traded: a price, and a close in the future (or none given). */
export const isOpen = (b: Pick<BoardBet, "price" | "closesAt">, now: number) => b.price != null && (hoursTo(b.closesAt, now) ?? 1) > 0;

/** Whether a market passes one filter. `matched` is the set of match keys stored on BOTH exchanges; `modelled` is "venue|id". */
export function passes(b: BoardBet, filter: BoardFilter | "" | null | undefined, now: number, matched: Set<string>, modelled: Set<string>): boolean {
  switch (filter) {
    case "closing": {
      const h = hoursTo(b.closesAt, now);
      return h != null && h > 0 && h <= BOARD_RULE.closingHours;
    }
    case "tight": {
      const s = spreadOf(b.bid, b.ask);
      return s != null && s <= BOARD_RULE.maxSpread + 1e-9;
    }
    case "traded":
      return dollarsDay(b) >= BOARD_RULE.minDollarsDay;
    case "matched":
      return !!b.matchKey && matched.has(b.matchKey);
    case "model":
      return modelled.has(`${b.venue}|${b.id}`);
    default:
      return true;
  }
}

/** The match keys held by markets on both exchanges, each key once per exchange (a key held twice on one side cannot say which is meant). */
export function matchedKeys(rows: Array<Pick<BoardBet, "venue" | "matchKey">>): Set<string> {
  const per = new Map<string, Map<string, number>>();
  for (const r of rows) {
    if (!r.matchKey) continue;
    const m = per.get(r.matchKey) ?? new Map<string, number>();
    m.set(r.venue, (m.get(r.venue) ?? 0) + 1);
    per.set(r.matchKey, m);
  }
  return new Set([...per].filter(([, m]) => m.get("kalshi") === 1 && m.get("polymarket") === 1).map(([k]) => k));
}

export type Lead = { movers: BoardBet[]; fresh: BoardBet[]; closing: BoardBet[]; volume: BoardBet[]; /** Open markets set aside from the closing and most-traded lists as all but decided. */ setAside: number };

/** All but decided: the stored price is at or beyond 1.5¢ or 98.5¢ (a game that has ended and not yet settled). */
export const allButDecided = (b: Pick<BoardBet, "price">): boolean => b.price != null && (b.price <= BOARD_RULE.settled + 1e-9 || b.price >= 1 - BOARD_RULE.settled - 1e-9);

/** The first n of a list under an order, in one pass (a full sort of 12,000 markets for each list of six took most of the board's lead work). */
export function firstBy<T>(rows: readonly T[], order: (a: T, b: T) => number, n: number): T[] {
  const out: T[] = [];
  if (n <= 0) return out;
  for (const r of rows) {
    if (out.length === n && order(r, out[n - 1]) >= 0) continue;
    let i = out.length;
    while (i > 0 && order(r, out[i - 1]) < 0) i -= 1;
    out.splice(i, 0, r);
    if (out.length > n) out.pop();
  }
  return out;
}

/**
 * The four lists each tab leads with, from open markets only:
 *  - movers: the largest day move (two points or more) on markets trading at least $500 a day, by the exchange's own figure,
 *    leaving out questions all but decided (priced 3¢ or less, or 97¢ or more) and quotes wider than 10¢ (a 65¢-wide
 *    quote "moving" 70 points is a stray trade, not a move);
 *  - fresh: opened for trading in the last three days, newest first;
 *  - closing: closing in the next 24 hours, most traded first, leaving out markets priced 1.5¢ or less or 98.5¢ or more;
 *  - volume: most traded in the last day, in dollars, leaving out the same all-but-decided markets.
 * Ties fall back to the id so the lists never depend on the order the database returned.
 */
export function leadLists(rows: BoardBet[], now: number, n: number = BOARD_RULE.lead): Lead {
  const open = rows.filter((b) => isOpen(b, now));
  const byId = (a: BoardBet, b: BoardBet) => (a.venue + a.id < b.venue + b.id ? -1 : a.venue + a.id > b.venue + b.id ? 1 : 0);
  const movers = firstBy(open.filter((b) => b.changeDay != null && moveBesideLive(b.storedPrice ?? null, b.price, b.changeDay) != null && Math.abs(b.changeDay) >= BOARD_RULE.moverMin - 1e-9 && dollarsDay(b) >= BOARD_RULE.moverMinDollars && b.price != null && b.price > BOARD_RULE.moverDecided && b.price < 1 - BOARD_RULE.moverDecided && (spreadOf(b.bid, b.ask) ?? 0) <= BOARD_RULE.moverMaxSpread + 1e-9), (a, b) => Math.abs(b.changeDay as number) - Math.abs(a.changeDay as number) || byId(a, b), n);
  const opened = open.filter((b) => {
    const h = hoursTo(b.listedAt, now);
    return h != null && h <= 0 && h >= -BOARD_RULE.newHours;
  });
  const fresh = firstBy(opened, (a, b) => msOf(b.listedAt as string) - msOf(a.listedAt as string) || byId(a, b), n);
  const live = open.filter((b) => !allButDecided(b));
  const mostTraded = (a: BoardBet, b: BoardBet) => dollarsDay(b) - dollarsDay(a) || byId(a, b);
  const none = new Set<string>();
  const closing = firstBy(live.filter((b) => passes(b, "closing", now, none, none)), mostTraded, n);
  const volume = firstBy(live, mostTraded, n);
  return { movers, fresh, closing, volume, setAside: open.length - live.length };
}

/** How many open markets each subject holds, and how many of those pass each filter. */
export type SubjectCount = { subject: Subject; n: number; filters: Record<BoardFilter, number> };
export function subjectCounts(rows: BoardBet[], now: number, matched: Set<string>, modelled: Set<string>): SubjectCount[] {
  const zero = () => Object.fromEntries(FILTERS.map((f) => [f, 0])) as Record<BoardFilter, number>;
  const by = new Map<Subject, SubjectCount>(SUBJECTS.map((s) => [s, { subject: s, n: 0, filters: zero() }]));
  for (const b of rows) {
    if (!isOpen(b, now)) continue;
    const c = by.get(subjectOf(b.category, b.event)) as SubjectCount;
    c.n += 1;
    for (const f of FILTERS) if (passes(b, f, now, matched, modelled)) c.filters[f] += 1;
  }
  return SUBJECTS.map((s) => by.get(s) as SubjectCount);
}

/** One subject's open markets passing one filter, most traded first. */
export function subjectRows(rows: BoardBet[], q: { subject?: string | null; filter?: string | null }, now: number, matched: Set<string>, modelled: Set<string>): BoardBet[] {
  const subject = SUBJECTS.find((s) => s === q.subject) ?? null;
  const filter = (FILTERS as readonly string[]).includes(q.filter ?? "") ? (q.filter as BoardFilter) : null;
  return rows
    .filter((b) => isOpen(b, now) && (!subject || subjectOf(b.category, b.event) === subject) && passes(b, filter, now, matched, modelled))
    .sort((a, b) => dollarsDay(b) - dollarsDay(a) || (a.id < b.id ? -1 : 1));
}

/** "Closes within" choices, in hours (0 = any), and "traded at least" choices, in dollars a day (0 = any). */
export const WITHIN_HOURS = [0, 6, 24, 168, 720] as const;
export const MIN_DOLLARS = [0, 1000, 10000, 100000] as const;
export const SORTS = ["volume", "closing", "spread", "chance", "gap", "edge"] as const;
export type BoardSort = (typeof SORTS)[number];
export const SORT_NAMES: Record<BoardSort, string> = { volume: "Most traded", closing: "Closing soonest", spread: "Tightest spread", chance: "Clearest favourite", gap: "Widest gap to the other exchange", edge: "Largest edge after fees" };
export type Narrow = { q?: string | null; within?: number | null; minDollars?: number | null };

/** The words of a search, lower-cased; at most 8, each at most 40 characters. */
export const searchWords = (q: string | null | undefined): string[] =>
  String(q ?? "")
    .toLowerCase()
    .split(/\s+/)
    .map((w) => w.trim().slice(0, 40))
    .filter(Boolean)
    .slice(0, 8);

/** Rows matching every search word (in the question, outcome, category or id), closing within the hours, trading at least the dollars. */
export function narrowRows<T extends BoardBet>(rows: T[], n: Narrow, now: number): T[] {
  const words = searchWords(n.q);
  const within = Number(n.within) > 0 ? Number(n.within) : 0;
  const minDollars = Number(n.minDollars) > 0 ? Number(n.minDollars) : 0;
  if (!words.length && !within && !minDollars) return rows;
  return rows.filter((b) => {
    if (within) {
      const h = hoursTo(b.closesAt, now);
      if (h == null || h <= 0 || h > within) return false;
    }
    if (minDollars && dollarsDay(b) < minDollars) return false;
    if (words.length) {
      const text = `${b.event} ${b.outcome} ${b.category} ${b.id}`.toLowerCase();
      if (!words.every((w) => text.includes(w))) return false;
    }
    return true;
  });
}

/** Rows in the chosen order: most traded (the default), closing soonest, tightest spread, clearest favourite, or widest after-fee gap (rows with no gap last). */
export function sortRows<T extends BoardBet>(rows: T[], sort: string | null | undefined, gapOf: (r: T) => number | null): T[] {
  if (sort === "closing") return [...rows].sort((a, b) => (Date.parse(a.closesAt ?? "") || Infinity) - (Date.parse(b.closesAt ?? "") || Infinity) || dollarsDay(b) - dollarsDay(a));
  // Tightest spread first; a market without a two-sided quote goes last (tabs upgrade 2026-12-07).
  if (sort === "spread") return [...rows].sort((a, b) => (spreadOf(a.bid, a.ask) ?? Infinity) - (spreadOf(b.bid, b.ask) ?? Infinity) || dollarsDay(b) - dollarsDay(a));
  // The clearest favourite first: the likelier side's price, max(p, 1 − p); no price last.
  if (sort === "chance") {
    const fav = (r: T) => (r.price == null ? -Infinity : Math.max(r.price, 1 - r.price));
    return [...rows].sort((a, b) => fav(b) - fav(a) || dollarsDay(b) - dollarsDay(a));
  }
  if (sort === "gap") {
    const g = new Map(rows.map((r) => [r, gapOf(r)]));
    return [...rows].sort((a, b) => (g.get(b) ?? -Infinity) - (g.get(a) ?? -Infinity) || dollarsDay(b) - dollarsDay(a));
  }
  return rows;
}

// ------------------------------------------------------------------ the other exchange

export type OtherSide = { venue: string; id: string; bid: number | null; ask: number | null; price: number | null; feeRate: number | null; url: string; seenAt: string | null; /** bets5: contracts resting at the best bid and ask, the close and the day's volume (absent from an older server). */ bidSize?: number | null; askSize?: number | null; closesAt?: string | null; volumeDay?: number | null };
export type CrossGap = {
  /** This market's price less the other's, in points of chance. null without both prices. */
  gap: number | null;
  /**
   * The better of the two ways to hold both sides (Yes here and No there, or the reverse) at the asking prices, after
   * a one-contract taker fee on each leg: what it pays per pair, $1 less the cost. Positive means the two prices
   * cannot both be right after fees; negative is the usual case. null without two-sided quotes on both.
   */
  afterFees: number | null;
  /** Which way that better pair runs. */
  way: "yes here, no there" | "no here, yes there" | null;
};

/** The gap between a market and the same bet on the other exchange, before and after fees. The rules may differ. */
export function crossGap(here: Pick<BoardBet, "venue" | "price" | "bid" | "ask" | "feeRate">, there: OtherSide): CrossGap {
  const gap = here.price != null && there.price != null ? here.price - there.price : null;
  // dataaudit9 stage B: the same function as the event cards' pairAfterFees (bets-strategy.ts pairBest): both legs'
  // fees on a 100-contract order, Polymarket's ceiling where its rate is unknown. Before, this charged a 1-contract
  // Kalshi fee and no Polymarket fee when the rate was unknown, and could disagree in sign with the card.
  const best = pairBest(here, there, 100);
  return { gap, afterFees: best ? best.pays : null, way: best?.way ?? null };
}

// ------------------------------------------------------------------ calibration band

/** A band of settled prices: markets priced from..to came true `came` of the time, over n. */
export type CalBand = {
  from: number;
  to: number;
  n: number;
  came: number;
  /**
   * The standard error of `came` grouped by question, when the source has one (the atlas's per-cell event standard
   * error). Several markets of one question settle together, so the range is worked out from this rather than from n
   * markets as if each were a separate draw.
   */
  se?: number | null;
};
export type CalView = { from: number; to: number; n: number; came: number; lo: number; hi: number; source: string };

/** The 95% Wilson range of a share over n. */
export function wilson(p: number, n: number): { lo: number; hi: number } {
  if (!(n > 0)) return { lo: 0, hi: 1 };
  const z = 1.96;
  const d = 1 + (z * z) / n;
  const mid = (p + (z * z) / (2 * n)) / d;
  const half = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d;
  return { lo: Math.max(0, mid - half), hi: Math.min(1, mid + half) };
}

/** "[10,20)" (cents) as 0.1..0.2. null for anything else. */
export function bandOf(text: string): { from: number; to: number } | null {
  const m = /^\[(\d+(?:\.\d+)?),(\d+(?:\.\d+)?)\)$/.exec(text.trim());
  if (!m) return null;
  const from = Number(m[1]) / 100;
  const to = Number(m[2]) / 100;
  return to > from ? { from, to } : null;
}

/**
 * Pools the shown cells of the archive calibration atlas (register 2026-12-02-archive-calibration-atlas, Kalshi only)
 * at one horizon across every category: each band's share that came true, weighted by markets. Descriptive.
 */
export function poolAtlas(cells: Array<{ exchange: string; horizon: string; band: string; markets: number; cameTrue: number | null; shown: boolean; seEvent?: number | null }>, exchange: string, horizon = "1d"): CalBand[] {
  // var: sum over cells of (markets x the cell's question-grouped standard error)^2, divided by n^2 at the end; the
  // cells are separate subjects, so their questions do not overlap. A cell without one leaves the band without a se.
  const by = new Map<string, { from: number; to: number; n: number; yes: number; v: number; seAll: boolean }>();
  for (const c of cells) {
    if (c.exchange !== exchange || c.horizon !== horizon || !c.shown || c.cameTrue == null || !(c.markets > 0)) continue;
    const b = bandOf(c.band);
    if (!b) continue;
    const k = c.band;
    const g = by.get(k) ?? { ...b, n: 0, yes: 0, v: 0, seAll: true };
    g.n += c.markets;
    g.yes += c.markets * c.cameTrue;
    if (c.seEvent != null && Number.isFinite(c.seEvent)) g.v += (c.markets * c.seEvent) ** 2;
    else g.seAll = false;
    by.set(k, g);
  }
  return [...by.values()].map((g) => ({ from: g.from, to: g.to, n: g.n, came: g.yes / g.n, se: g.seAll ? Math.sqrt(g.v) / g.n : null })).sort((a, b) => a.from - b.from);
}

/**
 * The 95% range of a band's share. With a question-grouped standard error, Wilson's range on the effective count
 * (the count of independent draws that would give that standard error: share x (1 - share) / se^2, never above n),
 * so several markets of one question are not counted as separate draws. Without one, Wilson on n.
 */
export function bandRange(b: CalBand): { lo: number; hi: number } {
  const se = b.se ?? null;
  const pq = b.came * (1 - b.came);
  const nEff = se != null && se > 0 && pq > 0 ? Math.min(b.n, pq / (se * se)) : b.n;
  return wilson(b.came, nEff);
}

/** The band holding a price, with its share and 95% range. null for no price, no band, or fewer than minN markets. */
export function calibrationAt(price: number | null | undefined, bands: CalBand[], source: string, minN = 10): CalView | null {
  if (price == null || !Number.isFinite(price) || price < 0 || price > 1) return null;
  const b = bands.find((x) => price >= x.from && (price < x.to || (x.to >= 1 && price <= 1)));
  if (!b || !(b.n >= minN)) return null;
  return { from: b.from, to: b.to, n: b.n, came: b.came, ...bandRange(b), source };
}

// ------------------------------------------------------------------ one event

export type EventOutcome = { id: string; outcome: string; price: number | null; bid: number | null; ask: number | null; feeRate: number | null };
export type SumCheck = {
  /** The outcomes that had an asking price; a field with any outcome unquoted cannot be summed. */
  quoted: number;
  of: number;
  /** The Yes asks added up, and with the taker fee on one order of 100 of each (audit21; asksAfterFees1: one of each). null unless every outcome is quoted. */
  asks: number | null;
  asksAfterFees: number | null;
  asksAfterFees1?: number | null;
  /** The prices added up (they should come to about $1 in a one-winner field). */
  prices: number;
  /** Buying one Yes of every outcome costs less than the $1 it pays if one of them wins, after fees. */
  under: boolean;
};

/**
 * The sum check for a one-winner field: at most one of the outcomes wins, so a Yes of every outcome pays $1 if one
 * does and nothing if none does (kpm2: it said one must; the exchanges do not say so). If the asks, fees in, add up to
 * less than $1, either the prices disagree with each other or the market expects a winner who is not listed. Only stored or just-read quotes are used,
 * so a flag is "seen at <time>, may be gone"; a field with any outcome unquoted is never flagged.
 */
export function sumCheck(venue: string, outcomes: EventOutcome[]): SumCheck {
  const quoted = outcomes.filter((o) => o.ask != null && o.ask > 0 && o.ask < 1);
  const all = outcomes.length > 1 && quoted.length === outcomes.length;
  const asks = all ? quoted.reduce((s, o) => s + (o.ask as number), 0) : null;
  // audit21 (owner yes 2026-12-24, one figure everywhere): the fees on one order of LIST_CONTRACTS of each, as the gaps
  // list's cross pairs, ladders and fields are costed; the one-contract sum stays beside it (asksAfterFees1).
  const asksAfterFees = all ? quoted.reduce((s, o) => s + (o.ask as number) + legFee(venue, o.ask as number, o.feeRate, LIST_CONTRACTS), 0) : null;
  const asksAfterFees1 = all ? quoted.reduce((s, o) => s + (o.ask as number) + takerFeeOne(venue, o.ask as number, o.feeRate), 0) : null;
  return { quoted: quoted.length, of: outcomes.length, asks, asksAfterFees, asksAfterFees1, prices: outcomes.reduce((s, o) => s + (o.price ?? 0), 0), under: asksAfterFees != null && asksAfterFees < 1 - 1e-9 };
}

/** The stacked bar of a field: the largest outcomes by chance, the rest as one "Others" piece. Shares of the sum, so they fill the bar. */
export function stackedShares(outcomes: Array<{ outcome: string; price: number | null }>, keep = 6): Array<{ label: string; price: number; share: number }> {
  const priced = outcomes.filter((o) => o.price != null && (o.price as number) > 0).sort((a, b) => (b.price as number) - (a.price as number) || a.outcome.localeCompare(b.outcome));
  const total = priced.reduce((s, o) => s + (o.price as number), 0);
  if (!(total > 0)) return [];
  const head = priced.slice(0, keep).map((o) => ({ label: o.outcome, price: o.price as number, share: (o.price as number) / total }));
  const rest = priced.slice(keep).reduce((s, o) => s + (o.price as number), 0);
  return rest > 0 ? [...head, { label: `${priced.length - keep} others`, price: rest, share: rest / total }] : head;
}

// ------------------------------------------------------------------ resolved recently

export type Resolved = { venue: string; id: string; title: string; closedAt: string | null; before: number | null; yes: boolean; source: "site" | "exchange" };

/** The Brier score of the prices a day before close against what happened: the mean of (price - outcome)^2. null when none. Descriptive. */
export function brier(rows: Array<{ before: number | null; yes: boolean }>): { n: number; score: number | null } {
  const scored = rows.filter((r) => r.before != null && r.before >= 0 && r.before <= 1);
  if (!scored.length) return { n: 0, score: null };
  return { n: scored.length, score: scored.reduce((s, r) => s + ((r.before as number) - (r.yes ? 1 : 0)) ** 2, 0) / scored.length };
}

/** Polymarket's closedTime ("2026-12-06 14:01:54.22885+00") or an ISO time, as ISO. null when unreadable. */
export function pmTime(x: unknown): string | null {
  if (typeof x !== "string" || !x.trim()) return null;
  let s = x.trim().replace(" ", "T");
  if (/[+-]\d\d$/.test(s)) s += ":00";
  const t = Date.parse(s);
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
}

const arr = (x: unknown): unknown[] => {
  if (Array.isArray(x)) return x;
  if (typeof x === "string") {
    try {
      const v = JSON.parse(x);
      return Array.isArray(v) ? v : [];
    } catch {
      return [];
    }
  }
  return [];
};
const num = (x: unknown): number | null => {
  if (x == null || x === "") return null;
  const n = typeof x === "string" ? Number(x) : typeof x === "number" ? x : NaN;
  return Number.isFinite(n) ? n : null;
};

export type ClosedPick = { id: string; question: string; slug: string; token: string; closedAt: string; yes: boolean };

/**
 * Polymarket's recently closed yes-or-no markets (gamma /markets?closed=true, newest close first) that have a posted
 * result (outcome prices 1 and 0) and were open at least `minOpenHours` before they closed, so a price a day before
 * close can exist. Pure.
 */
export function parseClosedMarkets(json: unknown, now: number, opts: { days?: number; minOpenHours?: number; max?: number } = {}): ClosedPick[] {
  const days = opts.days ?? 7;
  const minOpen = opts.minOpenHours ?? 30;
  const out: ClosedPick[] = [];
  for (const m of Array.isArray(json) ? (json as Array<Record<string, unknown>>) : []) {
    if (!m || m.closed !== true) continue;
    const outcomes = arr(m.outcomes).map((x) => String(x).toLowerCase());
    if (outcomes.length !== 2) continue;
    const prices = arr(m.outcomePrices).map(num);
    const yes = prices[0] === 1 && prices[1] === 0 ? true : prices[0] === 0 && prices[1] === 1 ? false : null;
    if (yes == null) continue;
    const closedAt = pmTime(m.closedTime) ?? pmTime(m.endDate);
    const opened = pmTime(m.startDate) ?? pmTime(m.createdAt);
    if (!closedAt || !opened) continue;
    const c = Date.parse(closedAt);
    if (c > now || now - c > days * 86400000) continue;
    if (c - Date.parse(opened) < minOpen * 3600000) continue;
    const token = String(arr(m.clobTokenIds)[0] ?? "");
    if (!/^\d{6,}$/.test(token)) continue;
    const question = typeof m.question === "string" ? m.question.replace(/\s+/g, " ").trim().slice(0, 200) : "";
    const ev = arr(m.events)[0] as { slug?: unknown } | undefined;
    const slug = typeof ev?.slug === "string" ? ev.slug : typeof m.slug === "string" ? m.slug : "";
    out.push({ id: String(m.id ?? ""), question, slug, token, closedAt, yes });
    if (out.length >= (opts.max ?? 16)) break;
  }
  return out.filter((p) => p.id && p.question);
}

/** The price nearest to `at` (seconds) within `slackS`, from prices-history {history:[{t,p}]}. null when none. Pure. */
export function priceNear(json: unknown, at: number, slackS = 3 * 3600): number | null {
  const h = (json as { history?: unknown } | null)?.history;
  let best: { d: number; p: number } | null = null;
  for (const x of Array.isArray(h) ? (h as Array<{ t?: unknown; p?: unknown }>) : []) {
    const t = num(x?.t);
    const p = num(x?.p);
    if (t == null || p == null || p < 0 || p > 1) continue;
    const d = Math.abs(t - at);
    if (d <= slackS && (!best || d < best.d)) best = { d, p };
  }
  return best ? best.p : null;
}

// ------------------------------------------------------------------ Polymarket's largest trades

export type BigTrade = { title: string; slug: string; outcome: string; side: "BUY" | "SELL"; usd: number; price: number; at: string; tx: string };

/**
 * The largest trades of the last 24 hours from data-api /v2/trades (newest first, cash floor set in the request).
 * Wallets and names are left out on purpose. `covers` is the hours the rows reach back: under 24 means the floor let
 * in too many and the list is the largest of that shorter stretch. Pure.
 */
export function parseBigTrades(json: unknown, now: number, n = 10): { trades: BigTrade[]; covers: number } {
  const data = (json as { data?: unknown } | null)?.data;
  const hasMore = (json as { pagination?: { has_more?: unknown } } | null)?.pagination?.has_more === true;
  const rows: BigTrade[] = [];
  let oldest = Infinity;
  for (const r of Array.isArray(data) ? (data as Array<Record<string, unknown>>) : []) {
    const side = r?.side === "BUY" || r?.side === "SELL" ? r.side : null;
    const size = num(r?.size);
    const price = num(r?.price);
    const ts = num(r?.timestamp);
    if (!side || size == null || price == null || ts == null || !(size > 0) || !(price > 0 && price < 1)) continue;
    const ms = ts > 1e12 ? ts : ts * 1000;
    oldest = Math.min(oldest, ms);
    if (ms < now - 86400000 || ms > now + 600000) continue;
    rows.push({
      title: typeof r.title === "string" ? r.title.replace(/\s+/g, " ").trim().slice(0, 160) : "",
      slug: typeof r.event_slug === "string" ? r.event_slug : typeof r.slug === "string" ? r.slug : "",
      outcome: typeof r.outcome === "string" ? r.outcome.trim().slice(0, 40) : "",
      side,
      usd: size * price,
      price,
      at: new Date(ms).toISOString(),
      tx: typeof r.transaction_hash === "string" && /^0x[0-9a-fA-F]{64}$/.test(r.transaction_hash) ? r.transaction_hash : "",
    });
  }
  const covers = !hasMore || oldest <= now - 86400000 ? 24 : Number.isFinite(oldest) ? Math.max(0, (now - oldest) / 3600000) : 0;
  return { trades: rows.sort((a, b) => b.usd - a.usd).slice(0, n), covers };
}

// ------------------------------------------------------------------ Kalshi's order book and series

export type DepthLevel = { price: number; size: number; total: number };
export type Depth = { bids: DepthLevel[]; asks: DepthLevel[] };

/**
 * Kalshi's order book for one market (GET /markets/{ticker}/orderbook) as Yes bids and Yes asks with running totals.
 * Kalshi lists resting Yes bids and resting No bids; a No bid at q is a Yes offer at 1 - q. Both the fixed-point shape
 * (orderbook_fp: {yes_dollars: [["0.45","100"]], no_dollars: ...}) and the older cents shape (orderbook: {yes: [[45, 100]]})
 * are read. Pure.
 */
export function parseKalshiBook(body: unknown, levels = 12): Depth | null {
  const b = body as { orderbook_fp?: { yes_dollars?: unknown; no_dollars?: unknown }; orderbook?: { yes?: unknown; no?: unknown; yes_dollars?: unknown; no_dollars?: unknown } } | null;
  if (!b || typeof b !== "object") return null;
  const read = (list: unknown, cents: boolean) =>
    (Array.isArray(list) ? list : [])
      .map((x) => (Array.isArray(x) ? { price: num(x[0]), size: num(x[1]) } : null))
      .filter((x): x is { price: number; size: number } => x != null && x.price != null && x.size != null && x.size > 0)
      .map((x) => ({ price: cents ? x.price / 100 : x.price, size: x.size }))
      .filter((x) => x.price > 0 && x.price < 1);
  const fp = b.orderbook_fp ?? (b.orderbook?.yes_dollars || b.orderbook?.no_dollars ? b.orderbook : null);
  const yes = fp ? read(fp.yes_dollars, false) : read(b.orderbook?.yes, true);
  const no = fp ? read(fp.no_dollars, false) : read(b.orderbook?.no, true);
  if (!fp && !b.orderbook) return null;
  const run = (xs: Array<{ price: number; size: number }>) => {
    let total = 0;
    return xs.slice(0, levels).map((x) => ({ ...x, total: (total += x.size) }));
  };
  return {
    bids: run([...yes].sort((x, y) => y.price - x.price)),
    asks: run(no.map((x) => ({ price: Math.round((1 - x.price) * 10000) / 10000, size: x.size })).sort((x, y) => x.price - y.price)),
  };
}

/** How far from the best price "near" reaches: two cents, the width a single order of a few hundred dollars usually walks. */
export const NEAR_WIDTH = 0.02;
export type Near = { within: number; bestBid: number | null; bestAsk: number | null; /** Dollars of Yes wanted at prices within `within` below the best bid. */ bid: number; /** Dollars of Yes on offer at prices within `within` above the best ask. */ ask: number };

/**
 * Money near the best price (betsnext stage C): the dollars standing within two cents of the best bid and of the best
 * ask, price times shares at each level, from a book already read (parseKalshiBook, parsePolyBook). It says how much
 * can change hands before the price moves by two cents; it is a reading of the book at one moment. null without a book
 * or with nothing on either side. Pure.
 */
export function nearDollars(depth: Depth | null | undefined, within = NEAR_WIDTH): Near | null {
  if (!depth || (!depth.bids.length && !depth.asks.length)) return null;
  const eps = 1e-9;
  const bestBid = depth.bids.length ? Math.max(...depth.bids.map((l) => l.price)) : null;
  const bestAsk = depth.asks.length ? Math.min(...depth.asks.map((l) => l.price)) : null;
  const bid = bestBid == null ? 0 : depth.bids.filter((l) => l.price >= bestBid - within - eps).reduce((s, l) => s + l.price * l.size, 0);
  const ask = bestAsk == null ? 0 : depth.asks.filter((l) => l.price <= bestAsk + within + eps).reduce((s, l) => s + l.price * l.size, 0);
  return { within, bestBid, bestAsk, bid, ask };
}

const nearUsd = (x: number) => (x >= 1e6 ? `$${(x / 1e6).toFixed(1)}M` : x >= 1e4 ? `$${Math.round(x / 1e3)}K` : x >= 1e3 ? `$${(x / 1e3).toFixed(1)}K` : `$${Math.round(x)}`);
const nearCents = (p: number) => `${(p * 100).toFixed(p < 0.1 || p > 0.9 ? 1 : 0)}¢`;
/** The money-near-the-price line in words, for the board's opened market and the drawer alike. */
export function nearSentence(n: Near, of?: string): string {
  const w = Math.round(n.within * 100);
  const who = of ? ` for "${of}"` : "";
  const ask = n.bestAsk == null ? "nothing offered" : `${nearUsd(n.ask)} of Yes offered from ${nearCents(n.bestAsk)} to ${nearCents(Math.min(0.99, n.bestAsk + n.within))}`;
  const bid = n.bestBid == null ? "nothing bid" : `${nearUsd(n.bid)} bid from ${nearCents(n.bestBid)} down to ${nearCents(Math.max(0.01, n.bestBid - n.within))}`;
  return `Money within ${w}¢ of the best price${who}: ${ask}; ${bid}. Read from the order book just now; it changes by the second.`;
}

export type SeriesPast = { ticker: string; title: string; result: "yes" | "no" | null; closedAt: string | null; last: number | null };

/** A Kalshi series' settled markets (GET /markets?series_ticker=..&status=settled), newest close first. Pure. */
export function parseSeriesHistory(body: unknown, n = 12): SeriesPast[] {
  const markets = (body as { markets?: unknown } | null)?.markets;
  const out: SeriesPast[] = [];
  for (const m of Array.isArray(markets) ? (markets as Array<Record<string, unknown>>) : []) {
    if (!m || typeof m.ticker !== "string") continue;
    const result = m.result === "yes" ? "yes" : m.result === "no" ? "no" : null;
    const closeT = typeof m.close_time === "string" ? Date.parse(m.close_time) : NaN;
    const last = num(m.last_price_dollars) ?? (num(m.last_price) != null ? (num(m.last_price) as number) / 100 : null);
    const label = [m.title, m.yes_sub_title].filter((x) => typeof x === "string" && x).join(" · ");
    out.push({ ticker: m.ticker, title: String(label).replace(/\s+/g, " ").slice(0, 160), result, closedAt: Number.isFinite(closeT) ? new Date(closeT).toISOString() : null, last: last != null && last >= 0 && last <= 1 ? last : null });
  }
  return out.sort((a, b) => (b.closedAt ?? "").localeCompare(a.closedAt ?? "")).slice(0, n);
}

/** Kalshi's settlement sources for a series (GET /series/{ticker}: series.settlement_sources [{name, url}]). Pure. */
export function parseSettlementSources(body: unknown): Array<{ name: string; url: string }> {
  const list = (body as { series?: { settlement_sources?: unknown } } | null)?.series?.settlement_sources;
  return (Array.isArray(list) ? (list as Array<Record<string, unknown>>) : [])
    .map((s) => ({ name: typeof s?.name === "string" ? s.name.slice(0, 80) : "", url: typeof s?.url === "string" && /^https?:\/\//.test(s.url) ? s.url : "" }))
    .filter((s) => s.name || s.url)
    .slice(0, 4);
}

/** Kalshi hourly candlesticks as a list of prices (two-sided close mid, else the close trade), oldest first. Pure. */
export function parseKalshiCandles(body: unknown): number[] {
  const list = (body as { candlesticks?: unknown } | null)?.candlesticks;
  const unit = (x: unknown) => {
    const v = num(x);
    return v != null && v >= 0 && v <= 1 ? v : null;
  };
  const out: Array<{ t: number; p: number }> = [];
  for (const c of Array.isArray(list) ? (list as Array<Record<string, unknown>>) : []) {
    const bid = unit((c?.yes_bid as { close_dollars?: unknown } | undefined)?.close_dollars);
    const ask = unit((c?.yes_ask as { close_dollars?: unknown } | undefined)?.close_dollars);
    const last = unit((c?.price as { close_dollars?: unknown } | undefined)?.close_dollars);
    const p = bid != null && ask != null && ask >= bid && ask - bid <= 0.2 && bid > 0 ? (bid + ask) / 2 : last;
    const t = num(c?.end_period_ts);
    if (p != null && t != null) out.push({ t, p });
  }
  return out.sort((a, b) => a.t - b.t).map((x) => x.p);
}

/** Polymarket prices-history as a list of prices, oldest first, every `step`th point and the last. Pure. */
export function historyPrices(json: unknown, step = 2, max = 84): number[] {
  const h = (json as { history?: unknown } | null)?.history;
  const pts = (Array.isArray(h) ? (h as Array<{ t?: unknown; p?: unknown }>) : [])
    .map((x) => ({ t: num(x?.t), p: num(x?.p) }))
    .filter((x): x is { t: number; p: number } => x.t != null && x.p != null && x.p >= 0 && x.p <= 1)
    .sort((a, b) => a.t - b.t)
    .map((x) => x.p);
  return pts.filter((_, i) => i % step === 0 || i === pts.length - 1).slice(-max);
}

// ------------------------------------------------------------------ stage E: the most traded, re-read in each window
// (betsnext2). Kalshi's list is too long for one collector pass, so a most-traded Kalshi bet can show a quote hours
// old. The hot job (bets.server.ts runBetsHotJob, first step of bets-grade.yml) re-reads the most traded open bets of
// each exchange through the page's own live reader and writes them into bet_snaps with src 'hot'. The stored list
// (table bets) is NOT changed: registered recorders (bet_late, bet_view_marks) keep reading it as before. Only the
// board and the event cards lay the newer read over the quote they show.

/**
 * The hot job's picks per exchange (bets4, from betsnext2's 100): the HOT_TOP most traded open priced bets, then up to
 * HOT_CLOSING more traded bets closing within 24 hours (they move most and were the stalest), in one query. 200 is the
 * live reader's own cap per exchange: two requests to each, inside the same window, pacer and refusal rules.
 */
export const HOT_TOP = 150;
export const HOT_CLOSING = 50;
export const HOT_PER_VENUE = HOT_TOP + HOT_CLOSING;
const HOT_OPEN = `venue = $1 and price is not null and volume_day > 0 and (closes_at is null or closes_at > now()) and seen_at > now() - interval '12 hours'`;
/** The bets the hot job asks about, per exchange ($1), each with why it was picked ('top' or 'closing'). */
export const HOT_PICK_SQL = `with top as (select id from bets where ${HOT_OPEN} order by volume_day desc limit ${HOT_TOP})
  select id, 'top' as why from top
  union all
  select id, 'closing' as why from (select id from bets where ${HOT_OPEN} and closes_at <= now() + interval '24 hours' and id not in (select id from top) order by closes_at limit ${HOT_CLOSING}) c`;
/** The newest hot read of each bet in the last 40 minutes (bet_snaps_at index); the board lays it over the stored quote. */
export const HOT_READ_SQL = `select distinct on (venue, id) venue, id, at, price, bid, ask from bet_snaps where src = 'hot' and at > now() - interval '40 minutes' and price is not null order by venue, id, at desc`;

/** A re-read. kpm1: a matched question's (pair-quotes.ts) also carries the sizes resting at its bid and ask; the most-traded one has none and leaves the stored sizes. */
export type HotQuote = { at: string; price: number | null; bid: number | null; ask: number | null; bidSize?: number | null; askSize?: number | null };

/** Two sets of re-reads as one: for each market the one read later. Neither input is edited. Pure. */
export function laterReads(hot: ReadonlyMap<string, HotQuote>, pair: ReadonlyMap<string, HotQuote>): ReadonlyMap<string, HotQuote> {
  if (!pair.size) return hot;
  const out = new Map(hot);
  for (const [key, q] of pair) {
    const h = out.get(key);
    if (!h || !(Date.parse(h.at) >= Date.parse(q.at))) out.set(key, q);
  }
  return out;
}

/** The live reader's answer as bet_snaps rows: priced quotes only, keyed venue|id with a known exchange. Pure. */
export function hotSnapRows(quotes: Record<string, { price: number | null; bid: number | null; ask: number | null }>): Array<{ venue: string; id: string; price: number; bid: number | null; ask: number | null }> {
  const out: Array<{ venue: string; id: string; price: number; bid: number | null; ask: number | null }> = [];
  for (const [key, q] of Object.entries(quotes)) {
    const bar = key.indexOf("|");
    const venue = bar > 0 ? key.slice(0, bar) : "";
    const id = bar > 0 ? key.slice(bar + 1) : "";
    if ((venue !== "kalshi" && venue !== "polymarket") || !id || q?.price == null || !Number.isFinite(q.price)) continue;
    out.push({ venue, id, price: q.price, bid: q.bid ?? null, ask: q.ask ?? null });
  }
  return out;
}

/**
 * The rows with each bet's newer hot read laid over its stored quote: price, bid, ask and the read time move together
 * (a half-new quote would be neither). A hot read older than the stored one, or with no price, changes nothing. Returns
 * new objects for the changed rows only; the input is never edited. Pure.
 */
export function withHot<T extends { venue: string; id: string; price: number | null; bid: number | null; ask: number | null; seenAt: string | null }>(rows: T[], hot: ReadonlyMap<string, HotQuote>): T[] {
  if (!hot.size) return rows;
  return rows.map((r) => {
    const h = hot.get(`${r.venue}|${r.id}`);
    if (!h || h.price == null) return r;
    const at = Date.parse(h.at);
    const seen = r.seenAt ? Date.parse(r.seenAt) : NaN;
    if (!Number.isFinite(at) || (Number.isFinite(seen) && at <= seen)) return r;
    return { ...r, storedPrice: r.price, price: h.price, bid: h.bid, ask: h.ask, ...(h.bidSize !== undefined ? { bidSize: h.bidSize, askSize: h.askSize ?? null } : {}), seenAt: new Date(at).toISOString() };
  });
}

// ------------------------------------------------------------------ settling (bets4: resolution tracking)

export type SettleSummary = { waiting: number; oldestClose: string | null; found: number; voided: number; medianHours: number | null; p90Hours: number | null };

/** Nearest-rank percentile of sorted numbers (q in 0..1); null for none. */
const rank = (sorted: number[], q: number): number | null => (sorted.length ? sorted[Math.max(0, Math.ceil(q * sorted.length) - 1)] : null);

/**
 * The settling picture of one exchange from the grading pass's own records: markets past their close still waiting for
 * a result (bet_grade_checks: asked at least once, not settled yet), and, over the last 7 days, how long after the
 * close the site FOUND each result (bet_results.checked_at less the close; the grading pass asks a pending market again
 * after an hour, so this is when the site learned it, not the exchange's own settlement time). A result found before the
 * stored close (a market settled early) counts as 0 hours. Pure.
 */
export function settleSummary(open: { waiting: number; oldestClose: string | null }, found: ReadonlyArray<{ lagHours: number; voided: boolean }>): SettleSummary {
  // Voids are counted, not timed: a void can be written at the grading ceiling long after the close.
  const lags = found.filter((f) => !f.voided && Number.isFinite(f.lagHours)).map((f) => Math.max(0, f.lagHours)).sort((a, b) => a - b);
  const round = (x: number | null) => (x == null ? null : Math.round(x * 10) / 10);
  return { waiting: Math.max(0, open.waiting | 0), oldestClose: open.oldestClose, found: found.length, voided: found.filter((f) => f.voided).length, medianHours: round(rank(lags, 0.5)), p90Hours: round(rank(lags, 0.9)) };
}

const ageWords = (ms: number) => {
  const h = ms / 3_600_000;
  return h < 48 ? `${Math.max(1, Math.round(h))} h ago` : `${Math.round(h / 24)} days ago`;
};
const hoursWords = (h: number) => (h < 48 ? `${h} h` : `${Math.round(h / 24)} days`);

/** The settling line under the resolved fold's heading, in plain words. */
export function settleLine(s: SettleSummary, now = Date.now()): string {
  const oldest = s.oldestClose ? Date.parse(s.oldestClose) : NaN;
  const waiting = s.waiting
    ? `${s.waiting.toLocaleString("en-US")} ${s.waiting === 1 ? "market the site has asked about is past its close and" : "markets the site has asked about are past their close and"} waiting for a result${Number.isFinite(oldest) ? `; the oldest closed ${ageWords(now - oldest)}` : ""}.`
    : "No market is waiting past its close";
  if (!s.found) return s.waiting ? `${waiting} No result was found in the last 7 days.` : `${waiting}, and no result was found in the last 7 days.`;
  const found = `${s.found.toLocaleString("en-US")} ${s.found === 1 ? "result" : "results"} found in the last 7 days${s.medianHours == null ? "" : `, the settled ones a median ${hoursWords(s.medianHours)} after the close (9 in 10 within ${hoursWords(s.p90Hours ?? s.medianHours)})`}${s.voided ? `; ${s.voided} voided` : ""}.`;
  return s.waiting ? `${waiting} ${found}` : `${waiting}. ${found}`;
}
