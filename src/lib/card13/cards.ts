// card13 (register 2026-12-31-card13-weather-cards-forward): from a weather question and our chance to a practice card, by the older
// card rule (kpm159) and what this entry adds: long shots only, one card a city and day, the evening before only, none on a BUY of
// the boards, and one cent over the price at most. Pure.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import { cardOf, chooseCards, laterState, type Card, type CardIn, type Maker, type NoCard, type Shown, type Why } from "../kpm157/card.ts";
import { amountB, limitB } from "../kpm157/card-b.ts";
import { RULE, WX_KIND } from "../kpm157/kinds.ts";
import { LIVE, WX_JUDGE } from "./ids.ts";
import type { CityNow, Line } from "./live.server.ts";
import { degrees } from "./wx.ts";

const HOUR = 3_600_000, iso = (t: number) => new Date(t).toISOString(), r4 = (x: number) => Math.min(1, Math.max(0, Math.round(x * 1e4) / 1e4));
/** The day's last moment at the station, in standard time. */
export const endOfDay = (day: string, off: number) => Date.parse(`${day}T00:00:00Z`) + (24 + off) * HOUR;
/** One range to the shape every card is made from. */
export function wxIn(x: CityNow, l: Line, day: string, at: number): CardIn {
  const said = new Date(`${day}T12:00:00Z`), named = said.toLocaleDateString("en-US", { timeZone: "UTC", weekday: "long", month: "long", day: "numeric" });
  const what = `Will the day's high at ${x.c.place} on ${named} be ${degrees(l.range)}?`, p = r4(l.p);
  return {
    kind: WX_KIND.kind, venue: "kalshi", id: l.bet.id, eventKey: `WX|${x.c.station}|${day}`, eventDay: day, event: `the high in ${x.c.name}`,
    what: { yes: what, no: what }, pick: { yes: "YES", no: "NO" }, chance: p, low: r4(p - WX_KIND.half), high: r4(p + WX_KIND.half), chanceAt: iso(at),
    bid: l.bet.bid, ask: l.bet.ask, bidSize: l.bet.bidSize, askSize: l.bet.askSize, feeRate: l.bet.feeRate, priceAt: l.bet.seenAt,
    // The evening ends at 05:00 UTC, before the first of the seven station days begins.
    startsAt: `${day}T0${LIVE.toHour}:00:00.000Z`, endsAt: iso(endOfDay(day, x.c.off)),
    weather: { city: x.c.name, place: x.c.place, day, lo: l.range.lo, hi: l.range.hi, nws: x.nws?.value ?? null, nwsAt: x.nws ? iso(x.nws.at) : null, forecastAt: iso(x.forecastAt!), by: l.source },
  };
}
/** Never more than one cent over the price seen, 20 cents, or the older rule's own limit. */
export const wxLimit = (price: number, base: number) => Math.min(base, RULE.longShotTo, Math.max(price, Math.floor((price + LIVE.payMore) * 100 + 1e-6) / 100));
/** The maker for a run. `buys`: the bets that carry a BUY on the boards at this moment, "venue|id". */
export const wxMaker = (buys: ReadonlySet<string>): Maker => (x, now): { card: Card } | NoCard => {
  if (now < Date.parse(`${x.eventDay}T0${LIVE.fromHour}:00:00Z`)) return { why: "evening" };
  if (buys.has(`${x.venue}|${x.id}`)) return { why: "boardBuy" };
  const r = cardOf(x, now);
  if ("why" in r) return r;
  return r.card.price > RULE.longShotTo + 1e-9 ? { why: "notCheap" } : { card: { ...r.card, limit: wxLimit(r.card.price, r.card.limit), weather: x.weather } };
};
/** The cards of a run: of each city's ranges the one with the most room over all prices, as in the history; a city that has had its card this day gets no other. */
export function chooseWx(list: readonly CardIn[], had: readonly Shown[], now: number, buys: ReadonlySet<string>) {
  const make = wxMaker(buys), none: Partial<Record<Why, number>> = {}, picked: CardIn[] = [], by = new Map<string, CardIn[]>();
  const no = (w: Why) => { none[w] = (none[w] ?? 0) + 1; };
  for (const x of list) by.set(x.eventKey, [...(by.get(x.eventKey) ?? []), x]);
  for (const [event, xs] of by) {
    const before = had.find((h) => h.eventKey === event);
    if (before) {
      for (const x of xs) { const r = make(x, now); if ("card" in r && r.card.key === before.key) picked.push(x); else no("card" in r ? "sameEvent" : r.why); }
      continue;
    }
    const good: Array<{ x: CardIn; card: Card }> = [];
    for (const x of xs) { const r = cardOf(x, now); if ("why" in r) no(r.why); else good.push({ x, card: r.card }); }
    good.sort((a, b) => b.card.room - a.card.room || (a.card.key < b.card.key ? -1 : 1));
    for (const [i, g] of good.entries()) { if (i) { no("sameEvent"); continue; } const r = make(g.x, now); if ("why" in r) no(r.why); else picked.push(g.x); }
  }
  const c = chooseCards(picked, had, now, make);
  for (const [w, n] of Object.entries(c.none[WX_KIND.kind] ?? {}) as Array<[Why, number]>) none[w] = (none[w] ?? 0) + n;
  return { cards: c.cards, none, make };
}
/** The second program over every card made now: never above either limit, never more than its amount. */
export const wxDiffer = (cards: readonly Card[]) => cards.filter((c) => {
  const b = limitB(c.near, c.venue, c.feeRate), a = amountB(c, RULE.practice, RULE.practice * RULE.perEvent, RULE.practice * RULE.perDay);
  return b == null || c.limit > Math.min(b, 0.2) + 1e-9 || c.limit > c.price + 0.01 + 1e-9 || c.price > c.limit + 1e-9 || c.price > 0.2 + 1e-9 || (!c.firstAt && c.practice.shares > a.shares) || c.practice.cost > 1 + 1e-9;
}).length;
/** A weather card shown before, as it stands now, in its own words. */
export function wxLater(c: Card, now: number, fresh: CardIn | null, free: boolean, won: boolean | null, make?: Maker): Card {
  const x = laterState(c, now, fresh, WX_JUDGE.on, free, won, make);
  return x.state === "PASS" && x.stateWhy?.startsWith("Too late") ? { ...x, stateWhy: "Too late: this card was only for the evening before that day." } : x;
}
