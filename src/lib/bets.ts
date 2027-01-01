// Turns what the two exchanges publish into one plain shape: a bet is one
// outcome that can be bought, with the price of "yes" between 0 and 1. Pure,
// so the awkward parts of each feed are tested here and nowhere else.
import { kalshiTerms, polymarketTerms, type Terms } from "./bet-terms.ts";
import { storedPoints } from "./kpm177/points.ts";


/**
 * Polymarket's taker fee rate for a market, from its own listing: 0 when it charges none. The site works a fee as
 * rate × price × (1 − price), which is the schedule's form only when its exponent is 1 (every market sampled on
 * 2026-12-08 was). A schedule with any other exponent is not read at that rate: null, and the bet's page
 * says no fee could be worked out for it.
 */
export function polymarketFeeRate(m: Record<string, unknown>): number | null {
  if (m.feesEnabled !== true) return 0;
  const sched = m.feeSchedule as { rate?: unknown; exponent?: unknown } | null | undefined;
  // e2e1: fees switched on with no readable rate (no schedule, a rate that is not a number, or one outside 0 to 1) is an
  // unknown fee, not a free market: null, which every after-fees figure charges at Polymarket's ceiling (takerFeeOne,
  // legFee) and the bet's page names as unknown (bet-detail.server.ts). It was stored as 0, a free market.
  if (sched?.rate == null || (typeof sched.rate === "string" && sched.rate.trim() === "")) return null;
  const rate = Number(sched.rate);
  if (!Number.isFinite(rate) || rate < 0 || rate >= 1) return null;
  if (rate === 0) return 0;
  // The same guard as favourite-quote.ts polyRateOf (math2): a schedule that gives no exponent is read as the standard one.
  return sched?.exponent == null || Number(sched.exponent) === 1 ? rate : null;
}

export type Bet = {
  venue: "kalshi" | "polymarket";
  id: string;
  eventId: string;
  event: string;
  outcome: string;
  category: string;
  /** The midpoint of the best bid and ask when both are quoted, else the last trade. null when neither exists. */
  price: number | null;
  bid: number | null;
  ask: number | null;
  /** Traded in the last day and in total. Kalshi counts contracts; Polymarket counts dollars. */
  volumeDay: number;
  volume: number;
  closesAt: string | null;
  url: string;
  /** One of several outcomes of which exactly one can win. */
  exclusive: boolean;
  /** For a two-sided bet that is not yes-or-no, such as a match, the name of the second side. Empty otherwise. */
  other: string;
  /** The question and outcome in plain sorted words, the same on both exchanges for the same bet. Empty when the bet is not compared. */
  matchKey: string;
  /** The price now less the price a day ago, from the exchange's own figures. null when it does not give one. */
  changeDay: number | null;
  /** Contracts standing at the best bid and ask, when the listing publishes them (Kalshi's does; Polymarket's does not). */
  bidSize?: number | null;
  askSize?: number | null;
  /** Polymarket's listed taker fee rate (0 when it charges none); null on Kalshi, whose rate is set per series. */
  feeRate?: number | null;
  /** The settlement source the listing names, "" when none (settlementSourceOf below). */
  settles?: string;
  /** The start of the listing's own rule text (ruleExcerpt below), kept for a bet that has a match key or traded in the last day (betsnext); "" otherwise. */
  rules?: string;
  /** kpm4: what the whole rule text says about who decides, ties, called-off events, early close and the wait for the money; only where `rules` is kept. */
  terms?: Terms;
  /** When the market opened for trading (Kalshi open_time; Polymarket startDate, else createdAt). null when not given. */
  listedAt?: string | null;
  /** The price now less the price an hour ago, where the exchange gives it (Polymarket only). null otherwise. */
  changeHour?: number | null;
  /** Contracts held open, where the listing gives it per market (Kalshi only). null otherwise. */
  openInterest?: number | null;
};

const MATCH_STOP = new Set("the a an of in on at to for by will be is are who what which and or with from this that it its as than before after during any winner win wins won next".split(" "));
const wordsOf = (text: string) =>
  [
    ...new Set(
      text
        .toLowerCase()
        .replace(/[’']s\b/g, "")
        .replace(/[’']/g, "")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-z0-9.]+/g, " ")
        .split(" ")
        // "U.S." is kept, as "us": a question about the United States is not the same bet as one about the world.
        .map((word) => word.replace(/\.+$/, "").replace(/^u\.s$/, "us"))
        .filter((word) => word && !MATCH_STOP.has(word)),
    ),
  ]
    .sort()
    .join(" ");

/**
 * A key that is equal for the same bet on both exchanges: every word of the question and of the outcome
 * must agree once filler words, accents and word order are set aside. Strict on purpose. "Nominee" and
 * "VP nominee", or "run" and "win", are different bets and must not be paired. Games are left out, because
 * their prices move by the minute and a stored price from one exchange cannot be set against the other's.
 */
export function matchKey(question: string, outcome: string, period = ""): string {
  if (/\bvs\.?(\s|$)/i.test(question)) return "";
  const q = wordsOf(question);
  const o = wordsOf(outcome);
  return q && o && q !== o ? `${q} | ${o}${period ? ` | y${period}` : ""}` : "";
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
/** New York is five hours behind UTC in winter: a close at 04:59 UTC on 1 January is the last minute of 31 December there. */
const ET_SHIFT_MS = 5 * 3600_000;

/**
 * datacheck1 (2026-12-22): the year a question's window ends in, so that the same words over different years are not
 * one bet. matchKey drops "in", "before" and "by" as filler, so "Who will Trump pardon in 2027? (Grants before Jan 1,
 * 2028)" and "Who will Trump pardon before 2027?" made one key, and Kalshi's "Where will Putin and Zelenskyy next meet?
 * (Before Dec 31, 2028)" paired with Polymarket's question that ends on 31 December 2027 (bets12-pairs hand check, 4 of
 * the 50 sampled pairs). In order: the last "before/by <date>" the text states (its last covered day's year: "before Jan
 * 1, 2028" is 2027, "before 2027" is 2026); else the year the text names ("2026-27 season" is 2027; several: the last);
 * else the year of the close in New York; else "". Pure.
 */
export function periodYear(text: string, closesAt: string | null | undefined): string {
  const t = String(text ?? "");
  const deadlines = [...t.matchAll(/\b(before|by)\s+(?:([a-z]{3})[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+)?(20\d\d)\b/gi)];
  const last = deadlines.at(-1);
  if (last) {
    const year = Number(last[4]);
    const month = last[2] ? MONTHS.indexOf(last[2].toLowerCase()) : -1;
    if (last[2] && month < 0) return String(year);
    if (month < 0) return String(year - 1);
    const day = Date.UTC(year, month, Number(last[3]));
    return String(new Date(last[1].toLowerCase() === "before" ? day - 86400_000 : day).getUTCFullYear());
  }
  const years = [...t.replace(/\b(20\d\d)\s*[-/–]\s*(\d\d)\b/g, (_, a: string, b: string) => `${a.slice(0, 2)}${b}`).matchAll(/\b(20\d\d)\b/g)].map((m) => Number(m[1]));
  if (years.length) return String(Math.max(...years));
  const c = closesAt ? Date.parse(closesAt) : NaN;
  return Number.isFinite(c) ? String(new Date(c - ET_SHIFT_MS).getUTCFullYear()) : "";
}

const RUNG_UNITS: Record<string, number> = { k: 1e3, thousand: 1e3, m: 1e6, mm: 1e6, million: 1e6, b: 1e9, bn: 1e9, billion: 1e9, t: 1e12, trillion: 1e12 };
const RUNG_NUMBER = /\$?(-?[\d,]*\.?\d+)\s*(k|m|b|t|bn|mm|thousand|million|billion|trillion)?(?![a-z])/i;
export type Rung = { kind: "up" | "down" | "by"; at: number; shape: string };

/**
 * Reads an outcome's name as one rung of a ladder: "Above 90", "At least $1 trillion", "40+", "Below 3%", "By March 31".
 * `up` means the outcome is the figure being at least that high, so a higher rung is harder; `down` is the reverse;
 * `by` is something happening by a date, so an earlier date is harder. `shape` is the name with the figure taken out:
 * two rungs are only ever compared when their shapes are the same, so "Above 90" is never set against "Above 90 in March".
 * A name with two figures in it ("320 to 339") is a range, not a rung, and gives null.
 */
export function rungOf(label: string): Rung | null {
  const s = label.trim();
  const m = s.match(RUNG_NUMBER);
  if (m && (s.match(/\d[\d,]*\.?\d*/g) ?? []).length === 1) {
    const value = Number(m[1].replace(/,/g, "")) * (RUNG_UNITS[(m[2] ?? "").toLowerCase()] ?? 1);
    const shape = s.replace(RUNG_NUMBER, "#").toLowerCase().replace(/\s+/g, " ");
    if (Number.isFinite(value)) {
      if (/^(above|over|at least|more than|greater than|>=?|≥|↑) ?#/.test(shape) || /^#%? ?(\+|or more|or above|or higher)$/.test(shape)) return { kind: "up", at: value, shape };
      if (/^(below|under|less than|fewer than|<=?|≤|↓) ?#/.test(shape)) return { kind: "down", at: value, shape };
    }
  }
  const d = s.match(/^(?:by|before)\s+(.{3,40})$/i);
  if (d) {
    const t = Date.parse(d[1].replace(/(\d)(st|nd|rd|th)\b/, "$1"));
    if (Number.isFinite(t)) return { kind: "by", at: t, shape: s.toLowerCase().startsWith("by") ? "by" : "before" };
  }
  return null;
}

/** Of two rungs of the same ladder, which is the easier outcome (it happens whenever the harder one does). null when they are the same rung. */
export function easierOf<T extends Rung>(a: T, b: T): { easy: T; hard: T } | null {
  if (a.kind !== b.kind || a.shape !== b.shape || a.at === b.at) return null;
  const [low, high] = a.at < b.at ? [a, b] : [b, a];
  // "Above" a lower figure is easier; "below" a higher figure is easier; "by" a later date is easier.
  return a.kind === "up" ? { easy: low, hard: high } : { easy: high, hard: low };
}

/**
 * Kalshi's standard trading fee for one contract bought at this price: seven cents on the dollar of price times one
 * less price, UNROUNDED. This is the per-contract rate; what an order actually pays is kalshiOrderFee below.
 */
export const kalshiFee = (price: number) => 0.07 * price * (1 - price);

/**
 * What one Kalshi order pays in fees, in dollars: the rate times the number of contracts times price times one less
 * price, rounded UP to the next cent for the whole order (audit M12). Kalshi's fee schedule states the rounding up;
 * it could not be re-read from this machine when this was written, so it is the one assumption here. One contract at
 * 50 cents pays 2 cents, not 1.75; a hundred pay $1.75. null when the inputs are not a price and a count.
 */
/**
 * The fee rate a Kalshi market charges: its stored series rate when one was read (0.07 x the series' fee multiplier;
 * 0 for a fee-free series), else the standard 0.07 (dataaudit3 item 5). A value that is not a rate is not trusted.
 */
export function kalshiRateOf(rate: number | null | undefined): number {
  return typeof rate === "number" && Number.isFinite(rate) && rate >= 0 && rate <= 0.2 ? rate : 0.07;
}

/**
 * A series' taker fee rate from what Kalshi publishes for it (GET /series/{ticker}: fee_type, fee_multiplier). The
 * quadratic schedules charge 0.07 x the multiplier x p x (1 - p) (Kalshi's S&P 500 and Nasdaq-100 series publish 0.5:
 * 0.035); a fee-free series or a zero multiplier charges nothing. Any other fee type (a flat fee) is not one this site
 * can cost: null, and the standard rate is assumed. Pure.
 */
export function kalshiSeriesRate(meta: { feeType?: string | null; feeMultiplier?: number | null } | null | undefined): number | null {
  const type = String(meta?.feeType ?? "").toLowerCase();
  const mult = meta?.feeMultiplier;
  if (type === "fee_free" || type === "free") return 0;
  if (!type.startsWith("quadratic")) return null;
  if (typeof mult !== "number" || !Number.isFinite(mult) || mult < 0 || mult > 3) return null;
  return Math.round(0.07 * mult * 1e6) / 1e6;
}

/** Puts each Kalshi row's stored series rate on it (null: not read yet, or a fee shape not costed; 0.07 is assumed). Pure. */
export function applySeriesFees<T extends { venue: string; id: string; eventId?: string | null; feeRate?: number | null }>(rows: T[], fees: Record<string, { r: number | null }>, seriesOf: (eventId: string, id: string) => string): T[] {
  for (const b of rows) {
    if (b.venue !== "kalshi") continue;
    const r = fees[seriesOf(String(b.eventId ?? ""), b.id)]?.r;
    b.feeRate = typeof r === "number" && Number.isFinite(r) ? r : null;
  }
  return rows;
}

export function kalshiOrderFee(price: number, contracts: number, rate = 0.07): number | null {
  if (!(price >= 0 && price <= 1) || !(contracts > 0) || !Number.isFinite(contracts) || !(rate >= 0)) return null;
  const cents = rate * contracts * price * (1 - price) * 100;
  // A hair is taken off before rounding up so that a fee of exactly 2 cents in floating point is not read as 2.0000001.
  return Math.max(0, Math.ceil(cents - 1e-9)) / 100;
}

const num = (x: unknown): number | null => {
  const n = typeof x === "string" ? Number(x) : typeof x === "number" ? x : NaN;
  return Number.isFinite(n) ? n : null;
};
const unit = (x: unknown): number | null => {
  const n = num(x);
  return n != null && n >= 0 && n <= 1 ? n : null;
};
const when = (x: unknown): string | null => {
  const t = typeof x === "string" ? Date.parse(x) : NaN;
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
};
const clean = (x: unknown, max = 200) => (typeof x === "string" ? x.replace(/\s+/g, " ").trim().slice(0, max) : "");

/** What the Treasury pays on its bills, as a fraction a year, from its "average interest rates" answer, newest month first. */
export function cashRateOf(body: unknown): { rate: number; asOf: string } | null {
  // read1: the row that says it is of bills, not the first one whatever it is of.
  const row = (body as { data?: Array<{ record_date?: string; security_desc?: string; avg_interest_rate_amt?: string }> } | null)?.data?.find((x) => x?.security_desc == null || x.security_desc === "Treasury Bills");
  const rate = Number(row?.avg_interest_rate_amt) / 100;
  return row?.record_date && rate > 0 && rate < 0.25 ? { rate, asOf: row.record_date } : null;
}

/** The price to show: the middle of a real two-sided quote, else the last trade. A one-sided or very wide quote is not a price. */
/**
 * Kalshi's move over the last day, in chance: today's two-sided mid less yesterday's (Kalshi gives yesterday's bid and
 * ask). null unless both days have a real two-sided quote: a last trade may be weeks old, or held inside a wide quote,
 * and would report a move that is not in the quotes. The list (fromKalshi) and the opened question (bet-detail.server.ts)
 * both use this, so the two never show different moves for the same outcome (e2e1; the opened question used the last trade).
 */
export function kalshiDayMove(bid: number | null, ask: number | null, prevBid: number | null, prevAsk: number | null): number | null {
  const before = quoteOf(prevBid, prevAsk, null);
  const nowMid = quoteOf(bid, ask, null);
  return nowMid != null && before != null ? nowMid - before : null;
}

export function quoteOf(bid: number | null, ask: number | null, last: number | null): number | null {
  if (bid != null && ask != null && ask >= bid && bid > 0 && ask < 1 && ask - bid <= 0.2) return (bid + ask) / 2;
  if (last == null || !(last > 0 && last < 1)) return null;
  // An old trade can sit outside what is on offer now. A share that can be bought at 40 cents is not worth 87
  // because someone once paid that, so the last trade is held inside whichever side of the quote exists.
  if (ask != null && ask > 0 && ask < 1 && last > ask) return ask;
  if (bid != null && bid > 0 && bid < 1 && last < bid) return bid;
  return last;
}

/** The settlement source named in a listing's rules: "according to X", "as reported by X", "published by X", or a URL's host. Pure; "" when none. */
export function settlementSourceOf(rules: string | null | undefined, resolutionSource?: string | null): string {
  const src = (resolutionSource ?? "").trim();
  if (src) {
    try {
      return new URL(src).hostname.replace(/^www\./, "").slice(0, 80);
    } catch {
      return src.replace(/\s+/g, " ").slice(0, 80);
    }
  }
  const text = (rules ?? "").replace(/\s+/g, " ").replace(/\bU\.S\.(?=\s)/g, "US");
  const m = text.match(/\b(?:according to|as (?:first )?reported by|reported by|published by|as published by|as determined by|data from|source(?: agency)? is|resolution source (?:is|will be))\s+(?:the\s+)?([A-Z][A-Za-z0-9&.'’()\- ]{2,70}?)(?=[,.;:]|\s+(?:on|for|at|in|and|if|when|by|as)\b|$)/);
  if (m) return m[1].trim().replace(/\s+/g, " ").slice(0, 80);
  // kpm156 (register 2026-12-30-kpm156-party-source-read): "The resolution source for this market will be a consensus of official Democratic Party sources."
  const official = text.match(/\bresolution source(?: for this market)? (?:is|will be) (?:a consensus of )?official ([A-Z][A-Za-z0-9&.'’\- ]{2,70}?) sources\b/);
  if (official) return official[1].trim();
  const url = text.match(/https?:\/\/([a-z0-9.-]+\.[a-z]{2,})/i);
  return url ? url[1].replace(/^www\./, "").slice(0, 80) : "";
}

/** How much of a listing's rule text is kept (bet_rules): enough for the sentence that says how it settles. */
export const RULE_EXCERPT = 400;

/** The start of a listing's rule text, on one line, cut at a word; "" when there is none. Pure. */
export function ruleExcerpt(text: string | null | undefined, max = RULE_EXCERPT): string {
  const t = (typeof text === "string" ? text : "").replace(/\s+/g, " ").trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), max - 40)).trimEnd()}…`;
}


const termsField = (t: Terms | null): { terms?: Terms } => (t ? { terms: t } : {});

type KalshiMarket = Record<string, unknown>;
type KalshiEvent = { event_ticker?: string; series_ticker?: string; title?: string; sub_title?: string; category?: string; mutually_exclusive?: boolean; markets?: KalshiMarket[] };

/** One Kalshi event's open markets as bets. Markets nobody has quoted or traded are left out. `points`: the time now while kpm177's switch is on (more of a game's rule is kept in its terms); absent, nothing differs. */
export function fromKalshi(event: KalshiEvent, points?: number): Bet[] {
  const out: Bet[] = [];
  const title = clean(event.title);
  if (!event.event_ticker || !title) return out;
  for (const m of event.markets ?? []) {
    if (m.status !== "active" && m.status !== "open") continue;
    const bid = unit(m.yes_bid_dollars);
    const ask = unit(m.yes_ask_dollars);
    const price = quoteOf(bid, ask, unit(m.last_price_dollars));
    const volume = num(m.volume_fp) ?? 0;
    // A market with no quote and no trade has nothing to show.
    if (price == null && !(volume > 0)) continue;
    const label = clean(m.yes_sub_title) || clean(m.title) || title;
    out.push({
      venue: "kalshi",
      id: String(m.ticker ?? ""),
      eventId: event.event_ticker,
      event: event.sub_title ? `${title} (${clean(event.sub_title, 60)})` : title,
      outcome: label,
      category: clean(event.category, 40),
      price,
      bid: bid != null && bid > 0 ? bid : null,
      ask: ask != null && ask < 1 ? ask : null,
      volumeDay: num(m.volume_24h_fp) ?? 0,
      volume,
      closesAt: when(m.close_time),
      // The series alone opens a page for every event in it, which shows whichever comes first. The event's own
      // code at the end is what picks the page; the words in the middle are only for reading.
      url: event.series_ticker && event.event_ticker
        ? `https://kalshi.com/markets/${String(event.series_ticker).toLowerCase()}/${title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "event"}/${String(event.event_ticker).toLowerCase()}`
        : `https://kalshi.com/markets/${String(event.series_ticker ?? event.event_ticker).toLowerCase()}`,
      exclusive: event.mutually_exclusive === true,
      other: "",
      matchKey: matchKey(title, label, periodYear(`${title} ${clean(event.sub_title, 60)}`, when(m.close_time))),
      bidSize: bid != null && bid > 0 ? num(m.yes_bid_size_fp) : null,
      askSize: ask != null && ask < 1 ? num(m.yes_ask_size_fp) : null,
      feeRate: null,
      settles: settlementSourceOf(typeof m.rules_primary === "string" ? m.rules_primary : ""),
      // betsnext 2026-12-14: kept for a bet traded in the last day too (not only a matched one), for its card's settlement sentence.
      rules: matchKey(title, label) || (num(m.volume_24h_fp) ?? 0) > 0 ? ruleExcerpt(typeof m.rules_primary === "string" ? m.rules_primary : "") : "",
      ...(matchKey(title, label) || (num(m.volume_24h_fp) ?? 0) > 0 ? termsField(kalshiTerms(m)) : {}),
      listedAt: when(m.open_time),
      changeHour: null,
      openInterest: (() => {
        const oi = num(m.open_interest_fp) ?? num(m.open_interest);
        return oi != null && oi >= 0 ? oi : null;
      })(),
      changeDay: (() => {
        // Kalshi gives yesterday's quote. Only a real two-sided quote a day ago counts: with none, the last trade may be
        // weeks old, and measuring against it would report a move that did not happen today.
        // Today's side measured the same way, a two-sided mid (dataaudit3 B2): a last trade held in a wide quote against
        // yesterday's mid read a move that was not in the quote. e2e1: one function, shared with the opened question.
        return kalshiDayMove(bid, ask, unit(m.previous_yes_bid_dollars), unit(m.previous_yes_ask_dollars));
      })(),
    });
    const last = out[out.length - 1];
    if (points != null && last) out[out.length - 1] = storedPoints(last, m, points);
  }
  return out.filter((bet) => bet.id);
}

type PolyMarket = Record<string, unknown>;
type PolyEvent = { id?: string | number; slug?: string; title?: string; endDate?: string; negRisk?: boolean; tags?: Array<{ label?: string }>; markets?: PolyMarket[] };

/** Polymarket files events under many tags; the first that names a broad subject is used as the category. */
const POLY_SUBJECTS = ["Politics", "Sports", "Crypto", "Economy", "Finance", "Business", "Tech", "Science", "Culture", "Pop Culture", "World", "Geopolitics", "Elections", "Weather", "Climate", "Health", "Earnings"];
function polyCategory(tags: Array<{ label?: string }> | undefined): string {
  const labels = (tags ?? []).map((t) => clean(t.label, 40)).filter(Boolean);
  return labels.find((label) => POLY_SUBJECTS.some((s) => s.toLowerCase() === label.toLowerCase())) ?? labels[0] ?? "";
}

/** One Polymarket event's open yes-or-no markets as bets. The price is for the first outcome, which is "Yes". */
export function fromPolymarket(event: PolyEvent, points?: number): Bet[] {
  const out: Bet[] = [];
  const title = clean(event.title);
  if (event.id == null || !title) return out;
  const category = polyCategory(event.tags);
  for (const m of event.markets ?? []) {
    if (m.closed === true || m.active === false) continue;
    let outcomes: unknown = m.outcomes;
    let prices: unknown = m.outcomePrices;
    try {
      if (typeof outcomes === "string") outcomes = JSON.parse(outcomes);
      if (typeof prices === "string") prices = JSON.parse(prices);
    } catch {
      continue;
    }
    if (!Array.isArray(outcomes) || outcomes.length !== 2) continue;
    const bid = unit(m.bestBid);
    const ask = unit(m.bestAsk);
    const listed = Array.isArray(prices) ? unit(prices[0]) : null;
    const price = quoteOf(bid, ask, unit(m.lastTradePrice) ?? listed);
    const volume = num(m.volumeNum) ?? num(m.volume) ?? 0;
    if (price == null && !(volume > 0)) continue;
    const first = clean(outcomes[0], 40);
    const second = clean(outcomes[1], 40);
    // Two named sides, such as two teams: the bet is on the first, and the second is kept so the likelier one can be named.
    const named = !!first && first.toLowerCase() !== "yes";
    // In a group ("who wins?") each market is one candidate; alone, the question is the bet.
    const label = clean(m.groupItemTitle, 80) || clean(m.question) || title;
    out.push({
      venue: "polymarket",
      id: String(m.id ?? ""),
      eventId: String(event.id),
      // A game carries many side-markets (totals, spreads) beside the result. Each is named, so they are not all titled alike.
      event: named && label && label !== title && !label.startsWith(title) ? `${title}: ${label}` : named && label.startsWith(title) ? label : title,
      outcome: named ? first : label,
      category,
      price,
      bid: bid != null && bid > 0 ? bid : null,
      ask: ask != null && ask < 1 ? ask : null,
      volumeDay: num(m.volume24hr) ?? 0,
      volume,
      closesAt: when(m.endDate) ?? when(event.endDate),
      url: event.slug ? `https://polymarket.com/event/${event.slug}` : "",
      // Polymarket marks winner-take-all groups this way.
      exclusive: event.negRisk === true,
      other: named ? second : "",
      matchKey: named || label === title ? "" : matchKey(title, label, periodYear(title, when(m.endDate) ?? when(event.endDate))),
      bidSize: null,
      askSize: null,
      feeRate: polymarketFeeRate(m),
      settles: settlementSourceOf(typeof m.description === "string" ? m.description : "", typeof m.resolutionSource === "string" ? m.resolutionSource : ""),
      // betsnext 2026-12-14: a bet traded in the last day keeps its rule too (its card's settlement sentence).
      rules: (named || label === title) && !((num(m.volume24hr) ?? 0) > 0) ? "" : ruleExcerpt(typeof m.description === "string" ? m.description : ""),
      ...((named || label === title) && !((num(m.volume24hr) ?? 0) > 0) ? {} : termsField(polymarketTerms(m))),
      listedAt: when(m.startDate) ?? when(m.createdAt),
      changeHour: (() => {
        const change = num(m.oneHourPriceChange);
        return change != null && Math.abs(change) <= 1 ? change : null;
      })(),
      openInterest: null,
      changeDay: (() => {
        const change = num(m.oneDayPriceChange);
        return change != null && Math.abs(change) <= 1 ? change : null;
      })(),
    });
    const last = out[out.length - 1];
    if (points != null && last) out[out.length - 1] = storedPoints(last, m, points);
  }
  return out.filter((bet) => bet.id);
}

export type SureSide = { side: "Yes" | "No"; chance: number; cost: number | null; pays: number | null };

/**
 * The side of a bet the crowd thinks likelier, how likely, what a share of that
 * side costs now and what it pays on top if it wins. A "No" share is bought by
 * selling "Yes", so it costs one dollar less the best bid for "Yes".
 */
export function sureSide(price: number | null, bid: number | null, ask: number | null): SureSide | null {
  if (price == null) return null;
  const yes = price >= 0.5;
  const cost = yes ? ask : bid != null ? 1 - bid : null;
  return { side: yes ? "Yes" : "No", chance: yes ? price : 1 - price, cost, pays: cost != null ? 1 - cost : null };
}

/** What a price says, in words a newcomer can use. */
export function impliedText(price: number | null): string {
  if (price == null) return "No price";
  const pct = Math.round(price * 100);
  if (pct <= 0) return "Under 1 in 100";
  if (pct >= 100) return "Over 99 in 100";
  return `${pct} in 100`;
}

/** One settled bet as it was priced when written down. */
/**
 * `question` is the exchange's event (the question the bet is one outcome of). Outcomes of one question settle
 * together (one wins, the rest lose), so the record's standard error is grouped by it. Missing means the bet is
 * its own question.
 */
export type GradedMark = { price: number; bid: number; ask: number; yes: boolean; question?: string | null };
export type SureBand = {
  /** The crowd's chance for the likelier side, as [low, high). */
  from: number;
  to: number;
  n: number;
  /** How often the likelier side won, and what the price said it would. */
  right: number;
  said: number;
  /** Average cost of a share of the likelier side, and the average result per share, before fees. */
  cost: number;
  result: number;
  /**
   * How many questions the band's bets come from (several outcomes of one question count as one draw). Absent in
   * results files written before 2026-12-07 (bets-backtest.ts), whose figures stay as they were scored.
   */
  questions?: number;
  /**
   * The result in standard errors from zero, the standard error grouped by question (math fix 2026-12-07): outcomes of
   * one question settle together (one wins, the rest lose), so they are one draw, not several. Bets on different
   * questions settling the same day can still move together, so read +2 or -2 as a lean, not as proof.
   */
  t: number;
};

/** How sure the crowd was, in bands, from a coin toss to near-certain. */
export const SURE_BANDS: Array<[number, number]> = [[0.5, 0.6], [0.6, 0.75], [0.75, 0.9], [0.9, 0.97], [0.97, 1.0001]];

/**
 * The record of backing the likelier side of settled bets at the price that
 * was written down: how often it won against how often the price said it
 * would, and what a share made or lost. This is the score for the "most sure
 * to win" ranking. Fees are not taken off.
 */
export function sureRecord(marks: GradedMark[]): SureBand[] {
  return SURE_BANDS.map(([from, to]) => {
    const results: Array<{ r: number; q: string }> = [];
    let right = 0;
    let said = 0;
    let cost = 0;
    marks.forEach((m, i) => {
      const side = sureSide(m.price, m.bid, m.ask);
      if (!side || side.cost == null || side.chance < from || side.chance >= to) return;
      const won = (side.side === "Yes") === m.yes;
      results.push({ r: won ? 1 - side.cost : -side.cost, q: m.question ? `q:${m.question}` : `#${i}` });
      if (won) right += 1;
      said += side.chance;
      cost += side.cost;
    });
    const n = results.length;
    const mean = n ? results.reduce((a, b) => a + b.r, 0) / n : 0;
    const se = clusteredSe(results.map((x) => x.r - mean), results.map((x) => x.q));
    const questions = new Set(results.map((x) => x.q)).size;
    return { from, to, n, questions, right: n ? right / n : 0, said: n ? said / n : 0, cost: n ? cost / n : 0, result: mean, t: se > 0 ? mean / se : 0 };
  });
}

/**
 * The standard error of a mean grouped by cluster (the sandwich estimate with the usual G/(G-1) small-sample factor):
 * deviations are summed within each cluster first, so a question whose outcomes all win or lose together counts as one
 * draw. With every row its own cluster this is exactly the ordinary sample standard error. Needs two clusters.
 */
export function clusteredSe(deviations: number[], clusters: string[]): number {
  const n = deviations.length;
  const sums = new Map<string, number>();
  deviations.forEach((d, i) => sums.set(clusters[i], (sums.get(clusters[i]) ?? 0) + d));
  const g = sums.size;
  if (n === 0 || g < 2) return 0;
  let ss = 0;
  for (const v of sums.values()) ss += v * v;
  return Math.sqrt((ss / (n * n)) * (g / (g - 1)));
}

/** One outcome of a question as stored. */
export type Outcome = { id: string; outcome: string; price: number | null; bid: number | null; ask: number | null; other?: string | null };
export type Leader = {
  /** What is most likely to happen, in words: a candidate's name, or "No" for a yes-or-no question that will probably not happen. */
  label: string;
  chance: number;
  /** What a share of that outcome costs now and pays on top if it wins. null without a two-sided quote. */
  cost: number | null;
  pays: number | null;
  /** True when the leader is the "No" side of a single yes-or-no bet. */
  against: boolean;
  /** True when the leader is a named side, such as a team, and not a yes or a no. */
  named: boolean;
  /**
   * True when the leader is "yes" on the listed outcome whose price this is; false when it is the "No" side or the
   * second of two named sides. A figure stated for the listed outcome's "yes" (its day move, say) is turned round
   * for the leader when this is false. `against` alone misses the second named side.
   */
  yesSide: boolean;
  /** The id of the listed outcome the leader was read from (for "No" or the second named side, the outcome it turns round). */
  id: string;
};

/**
 * Highest price first. Equal prices are put in order by name, then id, so the pick never depends on the order the
 * outcomes arrive in: the list and the question panel each read them from the database, whose order for equal
 * prices is not fixed, and they must name the same pick. Shared with predict() (src/lib/predict.ts).
 */
export function byPriceThenName<T extends { price: number | null; id?: string | null }>(label: (o: T) => string) {
  return (a: T, b: T): number => {
    const d = (b.price ?? -Infinity) - (a.price ?? -Infinity);
    if (d !== 0) return d;
    const byName = label(a).localeCompare(label(b), "en");
    if (byName !== 0) return byName;
    const ai = String(a.id ?? "");
    const bi = String(b.id ?? "");
    return ai < bi ? -1 : ai > bi ? 1 : 0;
  };
}

/**
 * The most likely outcome of a question. For a "who wins?" question with
 * several outcomes it is the highest-priced one. For a single yes-or-no bet it
 * is whichever side the price favors, so a long shot at 0.1 cents reads as
 * "No, 99.9 in 100" and never as a pick of the long shot. Equal prices at the top of a field are settled by name
 * (byPriceThenName), never by the order given.
 */
export function leaderOf(outcomes: Outcome[], exclusive: boolean): Leader | null {
  const priced = outcomes.filter((o) => o.price != null);
  if (!priced.length) return null;
  if (exclusive && priced.length > 1) {
    const top = [...priced].sort(byPriceThenName((o: Outcome) => o.outcome))[0];
    return { label: top.outcome, chance: top.price as number, cost: top.ask, pays: top.ask != null ? 1 - top.ask : null, against: false, named: true, yesSide: true, id: top.id };
  }
  const only = priced[0];
  const side = sureSide(only.price, only.bid, only.ask);
  if (!side) return null;
  // Two named sides: the likelier one is named outright.
  if (only.other) return { label: side.side === "Yes" ? only.outcome : only.other, chance: side.chance, cost: side.cost, pays: side.pays, against: false, named: true, yesSide: side.side === "Yes", id: only.id };
  return { label: side.side, chance: side.chance, cost: side.cost, pays: side.pays, against: side.side === "No", named: false, yesSide: side.side === "Yes", id: only.id };
}

/**
 * What one line of the question list shows, from the list's top outcomes: the pick, its chance, the pick's OWN move
 * over the day, and the runners-up. Kept here, beside leaderOf(), so the list line can be tested:
 *  - the move is the move of the outcome the pick was read from, turned round when the pick is "No" or the second of
 *    two named sides (a fall in the first side's price is a rise for the other);
 *  - the runners-up leave out the pick itself. With two outcomes tied at the top, the database may list either one
 *    first while leaderOf() settles the tie by name, so "the first in the list" is not always the pick.
 */
export type ListLine = { lead: Leader; pick: string; moved: number | null; next: Array<Outcome & { change?: number | null }> };
export function listLine(top: Array<Outcome & { change?: number | null }>, exclusive: boolean): ListLine | null {
  const lead = leaderOf(top, exclusive);
  if (!lead) return null;
  const from = top.find((o) => o.id === lead.id);
  const change = from?.change ?? null;
  const moved = change == null ? null : lead.yesSide ? change : -change;
  const field = exclusive && top.filter((o) => o.price != null).length > 1;
  const next = field ? top.filter((o) => o.price != null && o.id !== lead.id).sort(byPriceThenName((o: Outcome) => o.outcome)).slice(0, 2) : [];
  return { lead, pick: lead.named ? lead.label : lead.against ? "No" : "Yes", moved, next };
}

/**
 * betsnext2 (debug2 B3): a question whose SHOWN leader the exchange has just said is not trading (Kalshi halts a game
 * in play; a market closes before the stored list is re-read) goes to the end of the page, keeping the order of both
 * parts, and is returned in `shut` (venue|key) so its line can say so. Only the leader decides: a runner-up that is
 * shut does not move an open question. `shut` holds venue|id of the outcomes the live check was told are not open.
 */
export function shutLast<T extends { venue: string; key: string; exclusive: boolean; top: Outcome[] }>(rows: readonly T[], shut: ReadonlySet<string>): { rows: T[]; shut: Set<string> } {
  const out = new Set<string>();
  if (!shut.size) return { rows: [...rows], shut: out };
  const open: T[] = [];
  const closed: T[] = [];
  for (const row of rows) {
    const lead = leaderOf(row.top, row.exclusive);
    if (lead && shut.has(`${row.venue}|${lead.id}`)) {
      out.add(`${row.venue}|${row.key}`);
      closed.push(row);
    } else open.push(row);
  }
  return { rows: [...open, ...closed], shut: out };
}
