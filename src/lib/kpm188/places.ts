// kpm188 (register 2027-01-01-kpm188-grading-places): bets on coming games that a card could be made for are also written into the
// places still empty in the grading job's last request to Kalshi, two to three minutes before the cards are made. No request is added
// and nobody loses a place. Bets during a game are left out: the score is read after this price. No rule for a card is here. Pure.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import { laterReads, type HotQuote } from "../bets-board.ts";
import { openOnExchange } from "../bets-guard.ts";
import type { CardIn, Card, Maker, NoCard } from "../kpm157/card.ts";
import { COIN_KIND, openKind } from "../kpm157/kinds.ts";

/** The entry's figures. `againMin`: a name asked less long ago stands behind the others. `keepMin`: an older answer is dropped. */
export const GRADING = { perRequest: 100, againMin: 20, keepMin: 90, keep: 200 } as const;
const MIN = 60_000;

/** What is kept between the grading calls: when each name was last asked here, and the last answer for it. Keys are "kalshi|id". */
export type Answered = { v: 1; at: string; asked: Record<string, number>; quotes: Record<string, HotQuote>; last: { free: number; asked: number; answered: number } };

/** The names for the places left behind a request's own; none when it has none of its own, since then it is not sent. */
export function gradingFill(wants: readonly string[], own: readonly string[], had: Answered | null, now: number): string[] {
  const have = new Set(own), free = own.length ? GRADING.perRequest - have.size : 0;
  if (free <= 0) return [];
  const open = [...new Set(wants)].filter((id) => !have.has(id));
  return [...open.filter((id) => !askedLately(had, id, now)), ...open.filter((id) => askedLately(had, id, now))].slice(0, free);
}
/** Whether a name was asked for here in the last `againMin` minutes. */
export const askedLately = (had: Answered | null, id: string, now: number): boolean => now - (had?.asked[`kalshi|${id}`] ?? -Infinity) < GRADING.againMin * MIN;

const unit = (x: unknown): number | null => { const v = x == null || x === "" ? NaN : Number(x); return v > 0 && v < 1 ? v : null; };
const size = (x: unknown): number | null => { const v = x == null || x === "" ? NaN : Number(x); return v > 0 && Number.isFinite(v) ? v : null; };
/** Our names among the markets of the answer, those still trading only. A market that is over is passed over unread. */
export function gradingHeard(asked: readonly string[], markets: unknown, at: number): Record<string, HotQuote> {
  const ours = new Set(asked), out: Record<string, HotQuote> = {};
  for (const m of (Array.isArray(markets) ? markets : []) as Array<Record<string, unknown> | null>) {
    const id = String(m?.ticker ?? "");
    if (!m || !ours.has(id) || !openOnExchange("kalshi", m)) continue;
    const bid = unit(m.yes_bid_dollars), ask = unit(m.yes_ask_dollars), both = bid != null && ask != null;
    if (both && ask < bid) continue;
    out[`kalshi|${id}`] = { at: new Date(at).toISOString(), price: both ? (bid + ask) / 2 : null, bid, ask, bidSize: size(m.yes_bid_size_fp), askSize: size(m.yes_ask_size_fp) };
  }
  return out;
}
/** The answers of this request put to those of the calls before it; what is too old leaves. */
export function merged(had: Answered | null, asked: readonly string[], heard: Record<string, HotQuote>, free: number, now: number): Answered {
  const young = (t: number) => now - t <= GRADING.keepMin * MIN;
  const times = { ...had?.asked, ...Object.fromEntries(asked.map((id) => [`kalshi|${id}`, now])) }, quotes = { ...had?.quotes, ...heard };
  const newest = <T,>(o: Record<string, T>, t: (x: T) => number) => Object.fromEntries(Object.entries(o).filter(([, x]) => young(t(x))).sort((a, b) => t(b[1]) - t(a[1])).slice(0, GRADING.keep));
  return { v: 1, at: new Date(now).toISOString(), asked: newest(times, (x) => x), quotes: newest(quotes, (q) => Date.parse(q.at)), last: { free, asked: asked.length, answered: Object.keys(heard).length } };
}
/** The gap check's answers and ours as one: for each bet the one read later. */
export const laterAnswers = (gap: Record<string, HotQuote>, ours: Record<string, HotQuote>): Record<string, HotQuote> =>
  Object.keys(ours).length ? Object.fromEntries(laterReads(new Map(Object.entries(gap)), new Map(Object.entries(ours)))) : gap;
/** An answer without a price on both sides, read after the price we hold: nobody sells or nobody buys now, and there is no card. */
export const emptied = (q: HotQuote | undefined, priceAt: string | null, now: number): boolean =>
  !!q && (q.bid == null || q.ask == null) && Date.parse(q.at) <= now + MIN && !(Date.parse(priceAt ?? "") >= Date.parse(q.at));

/** Part B. The last thing an exchange said of a coin bet was no price on both sides: then the count says so, and not "too old". */
export const COIN_SAID_MIN = 15;
export const saidNoPrice = (make: Maker, said: Readonly<Record<string, string>>): Maker => (x: CardIn, now: number): { card: Card } | NoCard => {
  const r = make(x, now);
  if (!("why" in r) || r.why !== "oldPrice") return r;
  const at = Date.parse(said[`${x.venue}|${x.id}`] ?? "");
  return at <= now + MIN && now - at <= COIN_SAID_MIN * MIN && !(Date.parse(x.priceAt ?? "") >= at) ? { why: "noPrice" } : r;
};

/** The before and after: how old the price was when a card step looked, by kind and exchange, as counts a day. */
export const AGE_BINS = [5, 10, 20, 45, 90, 180] as const;
export type AgeRow = { looks: number; bets: number; noTime: number; /** up to each of AGE_BINS minutes, and older */ bins: number[] };
export type Ages = { v: 1; days: Record<string, Record<string, AgeRow>> };
export const AGE_DAYS = 8;
export function addAges(had: Ages | null, list: ReadonlyArray<Pick<CardIn, "kind" | "venue" | "priceAt">>, on: boolean, now: number): Ages {
  const day = new Date(now).toISOString().slice(0, 10), days = { ...had?.days }, today = structuredClone(days[day] ?? {}), seen = new Set<string>();
  for (const x of list) {
    const key = `${openKind(x.kind) || x.kind === COIN_KIND.kind ? x.kind : "other"}|${x.venue}|${on ? "on" : "off"}`, row = (today[key] ??= { looks: 0, bets: 0, noTime: 0, bins: Array(AGE_BINS.length + 1).fill(0) as number[] });
    if (!seen.has(key)) { seen.add(key); row.looks += 1; }
    row.bets += 1;
    const age = (now - Date.parse(x.priceAt ?? "")) / MIN;
    if (!Number.isFinite(age)) { row.noTime += 1; continue; }
    const n = AGE_BINS.findIndex((b) => age <= b);
    row.bins[n < 0 ? AGE_BINS.length : n] += 1;
  }
  if (seen.size) days[day] = today;
  return { v: 1, days: Object.fromEntries(Object.entries(days).sort(([a], [b]) => (a < b ? 1 : -1)).slice(0, AGE_DAYS)) };
}
