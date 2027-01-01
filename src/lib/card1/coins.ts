// card1 (register 2026-12-31-card1-coin-cards-rule): from a daily Bitcoin or Ether question and our own coin chance (kpm158,
// unchanged) to a practice card. The range is never narrower than 8 points either way, 'pay up to' is the price we saw, and the
// room that is left goes into the coin price at which the card stops holding: the line a reader checks first. Pure.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import { ownChance, type Band, type Past } from "../kpm158/chance.ts";
import { CHOSEN, FITTED, SHOWN } from "../kpm158/fitted.ts";
import type { CoinRead } from "../kpm158/question.ts";
import { cardOf, feeOf, type Card, type CardIn, type Maker, type NoCard, type Shown, type Side } from "../kpm157/card.ts";
import { COIN_KIND, RULE } from "../kpm157/kinds.ts";
import { clockWords, COIN_NAME, dollars, NY, nyDay, type CoinFacts } from "./ids.ts";

/** Every figure is the entry's. Hours, minutes, dollars; `perDay` is a share of the made-up $100. */
export const COIN = { fromHours: 8, toHours: 24, freshMin: 15, apartMin: 10, lastsMin: 40, perDay: 0.05, rowsPerDay: 20, step: 0.0001, farthest: 0.05, round: { BTC: 10, ETH: 1 } } as const;
const MIN = 60_000, HOUR = 60 * MIN, EPS = 1e-9;

export type CoinAsk = { venue: string; id: string; read: CoinRead; past: Past; bid: number | null; ask: number | null; bidSize: number | null; askSize: number | null; feeRate: number | null; seenAt: string | null };

/** Our chance of yes with the card's range, for the coin's price moved by `shift` (log). The same sum as moving the levels the other way. */
export function rangeAt(read: Band & { end: number }, past: Past, shift = 0): { p: number; low: number; high: number } | null {
  const k = Math.exp(-shift), own = ownChance(CHOSEN, { lo: read.lo == null ? null : read.lo * k, hi: read.hi == null ? null : read.hi * k }, past, read.end, FITTED);
  if (!own || !SHOWN[own.group]) return null;
  return { p: own.p, low: Math.max(0, Math.min(own.low, own.p - COIN_KIND.half)), high: Math.min(1, Math.max(own.high, own.p + COIN_KIND.half)) };
}

const dayOf = (t: number) => new Date(t).toLocaleDateString("en-US", { timeZone: NY, weekday: "long", month: "long", day: "numeric" });
/** A level as a person says it: 44,999.99 as a limit from below is "45,000 or more". */
const isCent = (x: number) => Math.abs(x + 0.01 - Math.round(x + 0.01)) < 1e-6 && Math.abs(x - Math.round(x)) > 1e-6;
const whole = (x: number) => (isCent(x) ? Math.round(x + 0.01) : x);
export function coinQuestion(r: CoinRead): string {
  const name = COIN_NAME[r.coin], hour = clockWords(r.end);
  // card47: "midnight on Tuesday" is taken for the night after Tuesday by many; the bet ends as Tuesday starts.
  const when = hour === "midnight" ? `at midnight New York time, as ${dayOf(r.end)}, starts` : `at ${hour} New York time on ${dayOf(r.end)}`;
  if (r.lo != null && r.hi != null) return `Will ${name} be between ${dollars(whole(r.lo))} and ${dollars(whole(r.hi))} ${when}?`;
  if (r.lo != null) return `Will ${name} be ${isCent(r.lo) ? `${dollars(whole(r.lo))} or more` : `above ${dollars(r.lo)}`} ${when}?`;
  return `Will ${name} be below ${dollars(whole(r.hi!))} ${when}?`;
}

/** One question to the shape every card is made from. */
export function coinIn(q: CoinAsk): (CardIn & { coin: CoinFacts }) | null {
  const c = rangeAt(q.read, q.past), now = q.past.hourly[0], what = coinQuestion(q.read), at = new Date(q.past.at).toISOString(), ends = new Date(q.read.end).toISOString();
  if (!c || now == null) return null;
  const r4 = (x: number) => Math.round(x * 1e4) / 1e4;
  return {
    kind: COIN_KIND.kind, venue: q.venue, id: q.id, eventKey: `COIN|${q.read.coin}|${ends}`, eventDay: nyDay(q.read.end), event: `${COIN_NAME[q.read.coin]} at ${clockWords(q.read.end)}`,
    what: { yes: what, no: what }, pick: { yes: "YES", no: "NO" }, chance: r4(c.p), low: r4(c.low), high: r4(c.high), chanceAt: at,
    bid: q.bid, ask: q.ask, bidSize: q.bidSize, askSize: q.askSize, feeRate: q.feeRate, priceAt: q.seenAt, startsAt: null, endsAt: ends,
    coin: { coin: q.read.coin, name: COIN_NAME[q.read.coin], price: Math.exp(now), at, source: q.read.source, from: null, to: null },
  };
}

/** The coin prices between which the near end still leaves the rule's room at `pay`, rounded toward the price we saw; null when not even that rounding fits. */
export function linesOf(read: CoinRead, past: Past, side: Side, venue: string, feeRate: number | null, pay: number): { from: number | null; to: number | null } | null {
  const now = Math.exp(past.hourly[0]!), cost = pay + feeOf(venue, pay, feeRate), unit = COIN.round[read.coin];
  const holds = (shift: number) => { const c = rangeAt(read, past, shift); return c != null && (side === "yes" ? c.low : 1 - c.high) - cost >= RULE.room - EPS; };
  if (!holds(0)) return null;
  const end = (dir: 1 | -1): number | null => {
    for (let k = 1; k * COIN.step <= COIN.farthest + EPS; k++) if (!holds(dir * k * COIN.step)) return now * Math.exp(dir * (k - 1) * COIN.step);
    return null;
  };
  const far = (dir: 1 | -1) => now * Math.exp(dir * COIN.farthest);
  let a = end(-1), b = end(1);
  // Every card names a price to check: where nothing within 5% ends it, the ends of what was looked at are named.
  if (a == null && b == null) [a, b] = [far(-1), far(1)];
  const from = a == null ? null : Math.ceil(a / unit) * unit, to = b == null ? null : Math.floor(b / unit) * unit;
  return (from != null && from >= now) || (to != null && to <= now) ? null : { from, to };
}

/** The maker for a run's questions: the older rule's card, then what this entry adds. */
export function coinMaker(asks: readonly CoinAsk[]): Maker {
  const by = new Map(asks.map((q) => [`${q.venue}|${q.id}`, q]));
  return (x, now): { card: Card } | NoCard => {
    const q = by.get(`${x.venue}|${x.id}`), seen = Date.parse(x.priceAt ?? "");
    if (!q || !x.coin) return { why: "chance" };
    const left = (q.read.end - now) / HOUR;
    if (left < COIN.fromHours || left > COIN.toHours) return { why: "hours" };
    if (now - q.past.at > COIN.freshMin * MIN) return { why: "chance" };
    if (!(now - seen <= COIN.freshMin * MIN) || Math.abs(seen - q.past.at) > COIN.apartMin * MIN) return { why: "oldPrice" };
    // The older rule reads the hours before a start; here the settling minute stands in for it.
    const r = cardOf({ ...x, startsAt: x.endsAt }, now);
    if ("why" in r) return r;
    const c = r.card, limit = Math.min(c.limit, Math.ceil(c.price * 100 - 1e-6) / 100), lines = linesOf(q.read, q.past, c.side, c.venue, c.feeRate, limit);
    if (!lines) return { why: "still" };
    return { card: { ...c, startsAt: null, limit, goodUntil: new Date(Math.min(Date.parse(c.goodUntil), q.past.at + COIN.lastsMin * MIN)).toISOString(), coin: { ...x.coin, ...lines } } };
  };
}

/** Whether a later price of the coin is past the card's line. */
export const pastLine = (c: Pick<CoinFacts, "from" | "to">, price: number) => (c.from != null && price <= c.from) || (c.to != null && price >= c.to);
export const PAST_LINE = (name: string) => `${name} has moved too far since we looked.`;

/** What is left of the made-up $100 for one settling day: every coin card of that day together. */
export const COIN_FULL = { event: RULE.practice * RULE.perEvent, day: RULE.practice * COIN.perDay } as const;
/** Cards shown before, with "today" meaning the same settling day, as the entry's cap runs. */
export const forDay = (had: ReadonlyArray<Shown & { eventDay: string }>, day: string): Shown[] => had.map((h) => ({ ...h, today: h.eventDay === day }));
