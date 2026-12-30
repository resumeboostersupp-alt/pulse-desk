// kpm1 (register 2026-12-30-kpm1-matched-pair-quotes): the Kalshi side of the questions both exchanges list, re-read
// each half hour. Kalshi's list takes more than one collector pass, so a matched question's Kalshi price was usually
// over 45 minutes old and could not be compared with Polymarket's. The job (pair-quotes.server.ts) asks for up to 100
// tickers in one request; the board (bets-board.server.ts) lays a quote over the stored one only when it is newer.
// Kept in a kv row of its own: tables bets and bet_snaps, which other records read, are never written from here.
//
// This file is the pure part: the plan, the limits, one answer read, two sets merged, the ages counted.
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import { quoteOf } from "./bets.ts";
import { openOnExchange } from "./bets-guard.ts";
import { tooOldToCompare } from "./quote-age.ts";

/** kv: {on, since}. Absent or on: false = off. */
export const PAIR_SWITCH_KEY = "bets-pair-switch";
/** kv: the quotes the board lays over its rows. Its time makes a kept board stale (bet-value.server.ts VALUE_BASIS_KEYS). */
export const PAIR_QUOTES_KEY = "bets-pair-quotes";
/** kv: the moments of this job's own requests over the last day, and its last run. */
export const PAIR_STATE_KEY = "bets-pair-state";
export const PAIR_LEASE_KEY = "bets-pair-lease";

export const PAIR_LIMITS = {
  /** This job's own hard cap on requests over any 24 hours. */
  perDay: 100,
  /** Tickers in one request (Kalshi's /markets page). */
  perRequest: 100,
  /** Requests in one run: 48 runs a day at 2 is 96. */
  perRun: 2,
  /** A quote read this recently, by anyone, is not asked again. */
  freshMin: 10,
  /** Kalshi refused anyone on this site this recently: the job asks nothing. */
  afterRefusalMin: 30,
  /** The whole site sent Kalshi this many requests in the last hour (a usual hour is 180 to 540): the job gives way. */
  busyHour: 1000,
  /** A kept quote older than this is dropped (the board shows no stored row older than it either). */
  keepHours: 12,
} as const;

export type PairQuote = { at: string; price: number; bid: number | null; ask: number | null; bidSize: number | null; askSize: number | null };
export type PairQuotes = Record<string, PairQuote>;
/** One matched question: its Kalshi ticker and when each side was last read, by whichever reader read it last. */
export type PairLeg = { ticker: string; kalshiAt: string | null; polymarketAt: string | null };

const ms = (iso: string | null | undefined): number => (iso ? Date.parse(iso) : NaN);

/** The requests this job made in the 24 hours to `now`. */
export const sentInDay = (sent: readonly number[], now: number): number[] => sent.filter((t) => Number.isFinite(t) && t <= now && now - t < 24 * 3600_000);

/** Why the job must ask nothing now, or null. `site` is the whole site's Kalshi count (exchange-pacer.ts sumCounts). */
export function giveWay(site: { hour: number; lastRefusalAt: string | null }, paused: boolean, sent: readonly number[], now: number): string | null {
  if (paused) return "Kalshi is paused after a refusal";
  const refused = ms(site.lastRefusalAt);
  if (Number.isFinite(refused) && now - refused < PAIR_LIMITS.afterRefusalMin * 60_000) return `Kalshi refused a request in the last ${PAIR_LIMITS.afterRefusalMin} minutes`;
  if (site.hour >= PAIR_LIMITS.busyHour) return `the site sent Kalshi ${site.hour} requests in the last hour`;
  if (sentInDay(sent, now).length >= PAIR_LIMITS.perDay) return `this job's own ${PAIR_LIMITS.perDay} requests a day are used`;
  return null;
}

/** The tickers to ask, in requests: the stalest first, none read in the last few minutes, never past the run or day cap. */
export function planBatches(legs: readonly PairLeg[], sent: readonly number[], now: number): string[][] {
  const requests = Math.min(PAIR_LIMITS.perRun, Math.max(0, PAIR_LIMITS.perDay - sentInDay(sent, now).length));
  const age = (l: PairLeg) => {
    const t = ms(l.kalshiAt);
    return Number.isFinite(t) ? now - t : Infinity;
  };
  const due = legs
    .filter((l) => /^[A-Za-z0-9._-]{1,80}$/.test(l.ticker) && age(l) >= PAIR_LIMITS.freshMin * 60_000)
    .sort((a, b) => (age(a) === age(b) ? 0 : age(b) - age(a)));
  const ids = [...new Set(due.map((l) => l.ticker))].slice(0, requests * PAIR_LIMITS.perRequest);
  const out: string[][] = [];
  for (let i = 0; i < ids.length; i += PAIR_LIMITS.perRequest) out.push(ids.slice(i, i + PAIR_LIMITS.perRequest));
  return out;
}

const num = (x: unknown): number | null => {
  const v = typeof x === "string" && x.trim() ? Number(x) : typeof x === "number" ? x : NaN;
  return Number.isFinite(v) ? v : null;
};
const unit = (x: unknown): number | null => {
  const v = num(x);
  return v != null && v >= 0 && v <= 1 ? v : null;
};

/**
 * One answer: the priced quotes of the markets asked for, each with the moment the answer came, and the tickers Kalshi
 * said are not trading. Read as the page's live reader reads them (bets.server.ts liveQuotes): no bid at nothing, no ask
 * at a dollar, and a bid above the ask is a book caught mid-change, not a quote.
 */
export function readPairAnswer(asked: readonly string[], body: unknown, at: number): { quotes: PairQuotes; shut: string[]; answered: number } {
  const quotes: PairQuotes = {};
  const shut: string[] = [];
  const want = new Set(asked);
  const seen = new Set<string>();
  const markets = (body as { markets?: unknown } | null)?.markets;
  for (const m of Array.isArray(markets) ? (markets as Array<Record<string, unknown>>) : []) {
    if (!m || typeof m.ticker !== "string" || !want.has(m.ticker) || seen.has(m.ticker)) continue;
    seen.add(m.ticker);
    if (!openOnExchange("kalshi", m)) {
      shut.push(m.ticker);
      continue;
    }
    const b = unit(m.yes_bid_dollars);
    const a = unit(m.yes_ask_dollars);
    let bid = b != null && b > 0 ? b : null;
    let ask = a != null && a < 1 ? a : null;
    if (bid != null && ask != null && bid > ask) bid = ask = null;
    const price = quoteOf(bid, ask, unit(m.last_price_dollars));
    if (price == null) continue;
    quotes[m.ticker] = { at: new Date(at).toISOString(), price, bid, ask, bidSize: bid != null ? num(m.yes_bid_size_fp) : null, askSize: ask != null ? num(m.yes_ask_size_fp) : null };
  }
  return { quotes, shut, answered: seen.size };
}

/** The kept quotes with this run's laid in: the newer of the two for each market, none past keepHours, none now shut. */
export function mergeQuotes(kept: PairQuotes, fresh: PairQuotes, shut: readonly string[], now: number): PairQuotes {
  const out: PairQuotes = {};
  for (const [t, q] of [...Object.entries(kept), ...Object.entries(fresh)]) {
    const at = ms(q?.at);
    if (!Number.isFinite(at) || now - at > PAIR_LIMITS.keepHours * 3600_000 || at > now + 60_000) continue;
    if (out[t] && ms(out[t].at) >= at) continue;
    out[t] = q;
  }
  for (const t of shut) delete out[t];
  return out;
}

export type PairAges = { pairs: number; comparable: number; kalshiOld: number; polymarketOld: number; kalshiMedianMin: number | null; kalshiOldestMin: number | null };

/** How many matched questions could be compared at `now` (quote-age.ts: both sides within the verdicts' limit), and Kalshi's ages. */
export function pairAges(legs: readonly PairLeg[], fresh: PairQuotes, now: number): PairAges {
  const kalshiAt = (l: PairLeg) => {
    const f = fresh[l.ticker]?.at ?? null;
    return f && !(ms(l.kalshiAt) >= ms(f)) ? f : l.kalshiAt;
  };
  const old = (venue: string, at: string | null) => tooOldToCompare([{ venue, at }], now);
  const ages = legs.map((l) => (now - ms(kalshiAt(l))) / 60_000).filter(Number.isFinite).sort((a, b) => a - b);
  return {
    pairs: legs.length,
    comparable: legs.filter((l) => !old("kalshi", kalshiAt(l)) && !old("polymarket", l.polymarketAt)).length,
    kalshiOld: legs.filter((l) => old("kalshi", kalshiAt(l))).length,
    polymarketOld: legs.filter((l) => old("polymarket", l.polymarketAt)).length,
    kalshiMedianMin: ages.length ? Math.round(ages[Math.floor((ages.length - 1) / 2)]) : null,
    kalshiOldestMin: ages.length ? Math.round(ages[ages.length - 1]) : null,
  };
}

/** A kv value read back as quotes; anything of another shape is left out. */
export function asPairQuotes(value: unknown): PairQuotes {
  let v = value;
  try {
    if (typeof v === "string") v = JSON.parse(v);
  } catch {
    return {};
  }
  const out: PairQuotes = {};
  if (!v || typeof v !== "object" || Array.isArray(v)) return out;
  for (const [t, q] of Object.entries(v as Record<string, Partial<PairQuote> | null>)) {
    const price = unit(q?.price);
    if (!q || price == null || typeof q.at !== "string" || !Number.isFinite(Date.parse(q.at))) continue;
    out[t] = { at: q.at, price, bid: unit(q.bid), ask: unit(q.ask), bidSize: num(q.bidSize), askSize: num(q.askSize) };
  }
  return out;
}
