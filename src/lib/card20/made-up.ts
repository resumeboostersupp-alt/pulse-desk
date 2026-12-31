// card20: made-up rows and cards for the tests and the reading test. No name, price, rule or question here is real.
import { oneList, type Quote } from "../kpm164/one-row.ts";
import { leg, madeRow, noneAdded, partOf, quote, T0 as B0 } from "../kpm164/made-up.ts";
import type { BestBetsPart } from "../best-bets.ts";
import { cardOf, type Card, type CardIn } from "../kpm157/card.ts";
import { madeUp, T0 } from "../kpm157/made-up.ts";

/** Six rows, moved to `now`: low enough, too dear, two sides of one question, a price that moved, news that moved, and an old price. */
export function sixRows(now = B0): BestBetsPart {
  const later = now - B0, back = <T,>(x: T): T => JSON.parse(JSON.stringify(x).replace(/"(2031-0[1-9]-\d\dT[^"]+)"/g, (_, at: string) => `"${new Date(Date.parse(at) + later).toISOString()}"`)) as T;
  const L = (venue: "kalshi" | "polymarket", id: string, side: "yes" | "no", q: Quote) => leg(venue, id, side, q);
  const rows = [
    madeRow({ event: "Who will be mayor of Port Ellery?", outcome: "Ida Marsh", leg: L("polymarket", "ida", "yes", quote(0.41, 0.43, 7)), implied: 0.58 }),
    madeRow({ event: "Will the Sable bridge open by June?", leg: L("kalshi", "SAB", "yes", quote(0.33, 0.35, 4)), implied: 0.38 }),
    madeRow({ key: "lock-in:ferry", type: "lock-in", event: "Will the Ellery ferry run in May?", leg: L("kalshi", "FER", "yes", quote(0.41, 0.43, 6)), second: L("polymarket", "fer", "no", quote(0.48, 0.5, 8)) }),
    madeRow({ type: "divergence", event: "Will Corin Vale host the show?", leg: L("polymarket", "cor", "no", quote(0.67, 0.7, 14)), sentence: "The price moved up 9 points in a day to 68%, and no story matched to this question is stored from the last 7 days." }),
    madeRow({ type: "divergence", event: "Will Asa Dorn run again?", leg: L("kalshi", "DORN", "yes", quote(0.39, 0.41, 14)), sentence: "Matched headlines moved toward yes (6 for yes, 1 for no, 2 neither in 7 days; 2, 2, 1 the week before) while the price moved under a point in a day (40%)." }),
    madeRow({ type: "model-flag", event: "Will egg prices rise in March?", leg: L("kalshi", "EGG", "yes", quote(0.52, 0.54, 180)), implied: 0.63 }),
  ];
  const part = partOf(rows), near = { [rows[0].key]: 0.53, [rows[1].key]: 0.33, [rows[5].key]: 0.6 };
  const made = oneList(part, noneAdded(part, { near }), {}, () => false, B0).part, place = new Map(rows.map((r, i) => [r.key, i + 1]));
  return back({ ...made, easy: true as const, rows: [...made.rows].sort((a, b) => place.get(a.key)! - place.get(b.key)!).map((r, i) => ({ ...r, rank: i + 1 })) });
}

const cardFrom = (x: CardIn): Card => { const r = cardOf(x, T0); if (!("card" in r)) throw new Error(r.why); return r.card; };
const AT = "2030-01-10T22:50:00.000Z";
/** Thursday, 6 p.m. in New York: hockey and basketball tonight, a coin bet tomorrow at 5 p.m., a weather day that ends on Saturday at 1 a.m. */
export function fourCards(): { hockey: Card; nba: Card; coin: Card; weather: Card } {
  const hockey = cardFrom(madeUp());
  const nba = cardFrom(madeUp({ kind: "nba-winner", venue: "polymarket", id: "MADE-UP-2", eventKey: "NBA|2", event: "Kites at Lynx", what: { yes: "Will the Lynx beat the Kites?", no: "Will the Kites beat the Lynx?" }, pick: { yes: "\"Lynx\"", no: "\"Kites\"" }, chance: 0.44, low: 0.36, high: 0.52, bid: 0.27, ask: 0.29, startsAt: "2030-01-11T01:00:00.000Z", endsAt: "2030-01-11T03:30:00.000Z" }));
  const coin: Card = { ...cardFrom(madeUp({ id: "MADE-UP-3", eventKey: "COIN|3", event: "Bitcoin", what: { yes: "Will Bitcoin be above $50,000 at 5 p.m. New York time on Friday, January 11?", no: "" } })), key: "kalshi|MADE-UP-3|yes|coin-day", kind: "coin-day", part: "coin-day", endsAt: "2030-01-11T22:00:00.000Z", coin: { coin: "BTC", name: "Bitcoin", price: 50_600, at: AT, source: "cf", from: 50_350, to: null } };
  const long = cardFrom(madeUp({ id: "MADE-UP-4", eventKey: "WX|4", event: "the high in Lakeside", what: { yes: "Will the day's high at Lakeside Airport on Friday, January 11 be 44 to 45 degrees?", no: "" }, chance: 0.33, low: 0.26, high: 0.4, bid: 0.08, ask: 0.1 }));
  const weather: Card = { ...long, key: "kalshi|MADE-UP-4|yes|wx-high", kind: "wx-high", part: "wx-long-shot", limit: 0.11, endsAt: "2030-01-12T06:00:00.000Z", weather: { city: "Lakeside", place: "Lakeside Airport", day: "2030-01-11", lo: 44, hi: 45, nws: 42, nwsAt: AT, forecastAt: AT } };
  return { hockey, nba, coin, weather };
}
/** Stored rules in the shape the site keeps them: the start of the rule, and the terms read from the whole of it. */
export const GAME_RULE = "If the Bears win by over 1.5 goals in the Foxes vs Bears hockey game originally scheduled for Jan 10, 2030, then the market resolves to Yes.";
export const GAME_TERMS = { v: 1, must: GAME_RULE, off: "If this game is postponed, the market will remain open and close after the rescheduled game has finished (within two weeks).", part: "If the game is cancelled, the market will resolve to a fair market price." };
