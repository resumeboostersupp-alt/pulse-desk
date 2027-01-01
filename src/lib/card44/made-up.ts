// card44: made-up old cards and a made-up record, for the tests, the pictures and the reading test. No game, price or end is real.
import { fourCards } from "../card20/made-up.ts";
import type { Card } from "../kpm157/card.ts";
import { T0 } from "../kpm157/made-up.ts";
import type { CardsView } from "../kpm157/store.server.ts";
import { closedCard } from "../kpm157/words.ts";
import { GROUPS } from "./ids.ts";
import type { Old, Turn } from "./keep.ts";
import { sectionsOf } from "./more.ts";
import type { RecordLine } from "./words.ts";

/** The made-up cards of card20 stand in 2030, after every kind's day; here they stand three years sooner, before any. */
const SOONER = Date.UTC(2030, 0, 10) - Date.UTC(2027, 0, 10), START = T0 - SOONER;
export const sooner = <T,>(x: T): T => JSON.parse(JSON.stringify(x), (_, v) => (typeof v === "string" && /^\d{4}-\d\d-\d\dT[\d:.]+Z$/.test(v) ? new Date(Date.parse(v) - SOONER).toISOString() : typeof v === "string" ? v.replace(/\b2030-01-1/g, "2027-01-1") : v)) as T;
const at = (min: number) => new Date(START + min * 60_000).toISOString(), so = { cards: 3, games: 3, over: 1 };
const VIEW: CardsView = { at: at(0), cards: [], past: [], why: "", when: "", soFar: so, coinsSoFar: so, nbaSoFar: so, wxSoFar: so, easy: true, ends: true };
export function oldOf(c: Card, firstAt: string, turns: Turn[], more: "kept" | "later" | "none" = "kept"): Old {
  const { state, note, what, pay, amount, why } = closedCard(c);
  return { venue: c.venue, id: c.id, side: c.side, kind: c.kind, firstAt, unitDay: "2027-01-10", endsAt: c.endsAt, first: { state, note, what, pay, amount, why, part: c.part, price: c.price, limit: c.limit, shares: c.practice.shares, cost: c.practice.cost, win: c.practice.win, priceAt: c.priceAt }, more: more === "none" ? null : { exact: more === "kept", on: ["easy", "ends"], parts: sectionsOf(c, VIEW, Date.parse(firstAt)) }, turns };
}
/** Read five hours after the first card: a weather card still open, a coin card taken back, a basketball card of before the keeping, a hockey card that is over. */
export const NOW = START + 5 * 3600_000;
export function fourOld(): { weather: Old; coin: Old; nba: Old; hockey: Old } {
  const f = sooner(fourCards());
  return {
    weather: oldOf(f.weather, at(180), []),
    coin: oldOf(f.coin, at(20), [{ at: at(50), is: "open", price: 0.52, limit: 0.54 }, { at: at(80), is: "back", why: "The price is now too high." }], "later"),
    nba: oldOf(f.nba, at(10), [{ at: at(290), is: "over" }], "none"),
    hockey: oldOf(f.hockey, at(0), [{ at: at(50), is: "back", why: "Too late: the game is starting or has begun." }, { at: at(260), is: "over" }]),
  };
}
const CARDS = [37, 12, 5, 1, 0];
/** Every kind still waits for its day. */
export const waiting = (): RecordLine[] => GROUPS.map((k, i) => ({ id: k.id as RecordLine["id"], name: k.name, on: k.parts[0].on, cards: CARDS[i], late: i === 1 ? 2 : 0, due: false, said: null }));
