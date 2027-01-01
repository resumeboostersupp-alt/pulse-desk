// kpm186: where a question stops on its way from our chance to a card, one reason each, and what size and age alone cost. Counts for
// /api/jobs?mode=card-funnel. It decides nothing: the card's own rule (the maker) is asked, and never changed. Pure.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import { WHY, type CardIn, type Maker, type Why } from "../kpm157/card.ts";
import { openKind, RULE } from "../kpm157/kinds.ts";
import { asIfReady } from "./places.ts";

export type Falls = Record<string, number>;
/** How many questions are left after each step. `chances`: with a chance of ours of a kind that may have a card. */
export type Steps = { chances: number; /** not too early, too late or beside an old chance */ inTime: number; priceOnBothSides: number; priceFresh: number; sizeKnown: number; insideTheLimit: number; cards: number; games: number; whyOut: Falls; /** would be a card if only the size were known and enough */ butForTheSize: number; /** if only the price were fresh, and the size enough */ butForTheAge: number; gamesButForThese: number };
const TIMING: readonly Why[] = ["kind", "chance", "oldScore", "late", "notYet", "hours", "early", "oldLine", "evening", "boardBuy"];
const MIN = 60_000, EPS = 1e-9;
const up = (o: Falls, k: string) => { o[k] = (o[k] ?? 0) + 1; };

/** `freshMin`: the kind's own limit for a price; `at`: what the price must stand beside (a coin's price, a bookmaker's line). */
export function stepsOf(list: readonly CardIn[], make: Maker, now: number, freshMin?: number): Steps {
  const s: Steps = { chances: list.length, inTime: 0, priceOnBothSides: 0, priceFresh: 0, sizeKnown: 0, insideTheLimit: 0, cards: 0, games: 0, whyOut: {}, butForTheSize: 0, butForTheAge: 0, gamesButForThese: 0 }, games = new Set<string>(), near = new Set<string>();
  for (const x of list) {
    const beside = x.coin?.at ?? x.line?.said, ready = { ...asIfReady(x, now), ...(beside ? { priceAt: beside } : {}) }, r = make(ready, now), ok = "card" in r, out = (w: string) => up(s.whyOut, w);
    if (!ok && TIMING.includes(r.why)) { out(WHY[r.why]); continue; }
    s.inTime++;
    const { bid, ask } = x;
    if (bid == null || ask == null || !(bid > 0) || !(ask < 1) || ask < bid) { out(WHY.noPrice); continue; }
    if (ask - bid > RULE.spread + EPS) { out(WHY.wide); continue; }
    s.priceOnBothSides++;
    const limit = freshMin ?? (openKind(x.kind)?.live ? RULE.livePriceMin : RULE.priceMin), one = make(x, now), age = now - Date.parse(x.priceAt ?? "");
    if (!(age <= limit * MIN) || ("why" in one && one.why === "oldPrice")) { out(WHY.oldPrice); if (ok) { s.butForTheAge++; near.add(x.eventKey); } continue; }
    s.priceFresh++;
    if (x.bidSize == null && x.askSize == null) { out("The list does not say how many shares are for sale."); if (ok) { s.butForTheSize++; near.add(x.eventKey); } continue; }
    s.sizeKnown++;
    if (!ok) { out(WHY[r.why]); continue; }
    s.insideTheLimit++;
    if ("why" in one) { out(WHY[one.why]); continue; }
    s.cards++; games.add(x.eventKey);
  }
  return { ...s, games: games.size, gamesButForThese: near.size };
}

/** One stored chance of the hockey record, as it was written just before a start or during a game. No ending is in it. */
export type Kept = { day: string; venue: string; kind: string; game: string; p: number; bid: number | null; ask: number | null; age: number | null };
export type Day = { day: string; venue: string; kind: string; chances: number; priceOnBothSides: number; priceFresh: number; insideTheLimit: number; gamesInside: number; insideAtAnyAge: number; gamesAtAnyAge: number };
/** The days kept: at the standard fee, and without the size, which that record does not hold. */
export function daysOf(rows: readonly Kept[], cost: (venue: string, price: number) => number): Day[] {
  const by = new Map<string, Day & { in: Set<string>; any: Set<string> }>();
  for (const r of rows) {
    const k = openKind(r.kind), key = `${r.day}|${r.venue}|${r.kind}`;
    if (!k) continue;
    const d = by.get(key) ?? { day: r.day, venue: r.venue, kind: r.kind, chances: 0, priceOnBothSides: 0, priceFresh: 0, insideTheLimit: 0, gamesInside: 0, insideAtAnyAge: 0, gamesAtAnyAge: 0, in: new Set<string>(), any: new Set<string>() };
    by.set(key, d);
    d.chances++;
    if (r.bid == null || r.ask == null || !(r.bid > 0) || !(r.ask < 1) || r.ask < r.bid || r.ask - r.bid > RULE.spread + EPS) continue;
    d.priceOnBothSides++;
    const fresh = r.age != null && r.age <= (k.live ? RULE.livePriceMin : RULE.priceMin), yes = r.p - k.half - r.ask - cost(r.venue, r.ask), no = r.bid - (r.p + k.half) - cost(r.venue, 1 - r.bid), price = yes >= no ? r.ask : 1 - r.bid;
    if (fresh) d.priceFresh++;
    if (Math.max(yes, no) < RULE.room - EPS || price < RULE.lowest - EPS || price > RULE.highest + EPS) continue;
    d.insideAtAnyAge++; d.any.add(r.game);
    if (fresh) { d.insideTheLimit++; d.in.add(r.game); }
  }
  return [...by.values()].map(({ in: a, any, ...d }) => ({ ...d, gamesInside: a.size, gamesAtAnyAge: any.size })).sort((a, b) => (a.day + a.venue + a.kind < b.day + b.venue + b.kind ? -1 : 1));
}
