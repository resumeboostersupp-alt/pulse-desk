// card2 (register 2026-12-31-card2-line-cards-forward): from a bet on who wins a game and the bookmakers' line on that game to a
// practice card. The chance is the bookmakers', never ours. What a card may cost and how much stays kpm159's rule (kpm157/card.ts);
// here are only the stricter ages, the end of a card, and the count of gaps. Pure: no clock, store or network.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import { teamsFor } from "../bet-media/teams.ts";
import type { Found } from "../kpm166/match.ts";
import { cardOf, feeOf, type Card, type CardIn, type Maker, type NoCard } from "../kpm157/card.ts";
import { LINE_KIND, RULE } from "../kpm157/kinds.ts";
import { easternDay } from "../sports-slate.ts";
import { gameName, lineGame, namesOf } from "./games.ts";
import { LEAGUES, LINE, type LineFacts } from "./ids.ts";
import type { Open } from "./plan.ts";

const MIN = 60_000, HOUR = 60 * MIN, r4 = (x: number) => Math.round(x * 1e4) / 1e4, iso = (t: number) => new Date(t).toISOString();
export type Bet = Open & { bidSize: number | null; askSize: number | null; feeRate: number | null };

export function lineIn(b: Bet, f: Found): (CardIn & { line: LineFacts }) | null {
  const { line, side } = f, i = side === "home" ? 0 : 2, game = lineGame(line), league = b.league, names = namesOf(b.q);
  if (side === "draw" || !game || !names) return null;
  const [mine, other] = side === "home" ? [line.home, line.away] : [line.away, line.home], named = b.q.venue === "polymarket";
  const beat = (x: string, y: string) => `Will the ${x} beat the ${y}?`, rest = names.find((n) => n !== b.q.outcome) ?? "";
  return {
    kind: LINE_KIND.kind, venue: b.q.venue, id: b.q.id, eventKey: game, eventDay: easternDay(Date.parse(line.start)), event: `${line.away} at ${line.home}`,
    what: { yes: beat(mine, other), no: named ? beat(other, mine) : beat(mine, other) }, pick: named ? { yes: `"${b.q.outcome}"`, no: `"${rest}"` } : { yes: "YES", no: "NO" },
    chance: r4(line.p[i]!), low: r4(line.low[i]!), high: r4(line.high[i]!), chanceAt: line.said,
    bid: b.bid, ask: b.ask, bidSize: b.bidSize, askSize: b.askSize, feeRate: b.feeRate, priceAt: b.seenAt, startsAt: line.start, endsAt: iso(Date.parse(line.start) + LEAGUES[league].hours * HOUR),
    line: { books: line.books, said: line.said, league },
  };
}

/** The older rule's card inside this entry's ages. `buys`: bets the boards call a BUY now, "venue|id". `taken`: games that have a card of our own chance. */
export const lineMaker = (buys: ReadonlySet<string>, taken: ReadonlySet<string>): Maker => (x, now): { card: Card } | NoCard => {
  const said = Date.parse(x.chanceAt), seen = Date.parse(x.priceAt ?? ""), start = Date.parse(x.startsAt ?? "");
  if (!x.line) return { why: "chance" };
  if (start - now > 24 * HOUR) return { why: "early" };
  if (now >= start - RULE.beforeStartMin * MIN) return { why: "late" };
  if (buys.has(`${x.venue}|${x.id}`)) return { why: "boardBuy" };
  if (taken.has(x.eventKey)) return { why: "sameEvent" };
  if (!(now - said <= LINE.freshMin * MIN)) return { why: "oldLine" };
  if (x.bid == null || x.ask == null) return { why: "noPrice" };
  if (!(now - seen <= LINE.freshMin * MIN) || Math.abs(seen - said) > LINE.apartMin * MIN) return { why: "oldPrice" };
  const r = cardOf(x, now);
  if ("why" in r) return r;
  return { card: { ...r.card, line: x.line, goodUntil: iso(Math.min(Date.parse(r.card.goodUntil), said + LINE.lastsMin * MIN)) } };
};

/** The room after the fee at the near end of a range of `half` either way, on the better side; null without a price on both sides. */
export function roomAt(x: Pick<CardIn, "venue" | "chance" | "bid" | "ask" | "feeRate">, half: number): number | null {
  if (x.bid == null || x.ask == null || !(x.bid > 0) || !(x.ask < 1) || x.ask < x.bid || x.ask - x.bid > RULE.spread + 1e-9) return null;
  const of = (p: number, price: number) => p - half - price - feeOf(x.venue, price, x.feeRate);
  return Math.max(of(x.chance, x.ask), of(1 - x.chance, 1 - x.bid));
}
export type Gaps = { withPrice: number; under15: number; /** of those under 15 minutes: room left at 3, 5 and 8 points either way */ left: number[]; /** the same at any age of the price */ leftAnyAge: number[] };
export function gapsOf(list: readonly CardIn[], now: number): Gaps {
  const out: Gaps = { withPrice: 0, under15: 0, left: LINE.alsoHalf.map(() => 0), leftAnyAge: LINE.alsoHalf.map(() => 0) };
  for (const x of list) {
    if (roomAt(x, 0) == null) continue;
    const seen = Date.parse(x.priceAt ?? ""), said = Date.parse(x.chanceAt), close = now - seen <= LINE.freshMin * MIN && now - said <= LINE.freshMin * MIN && Math.abs(seen - said) <= LINE.apartMin * MIN;
    out.withPrice += 1;
    if (close) out.under15 += 1;
    LINE.alsoHalf.forEach((h, i) => { if (roomAt(x, h)! >= RULE.room - 1e-9) { out.leftAnyAge[i] += 1; if (close) out.left[i] += 1; } });
  }
  return out;
}

/** The game of a card of another kind ("Seattle Kraken at Vancouver Canucks"), in this file's own name for it; null when it is no game of the big leagues. */
export function gameOfCard(c: Pick<Card, "event" | "startsAt"> & { kind: string }): string | null {
  const league = c.kind.startsWith("nhl-") ? "NHL" : c.kind.startsWith("nba-") ? "NBA" : c.kind.startsWith("nfl-") ? "NFL" : c.kind.startsWith("mlb-") ? "MLB" : null, t = c.event.split(" at "), start = Date.parse(c.startsAt ?? "");
  if (!league || t.length !== 2 || !Number.isFinite(start)) return null;
  const [a, h] = t.map((n) => teamsFor(n).filter((x) => x.league === league)).map((x) => (x.length === 1 ? x[0].abbr : null));
  return a && h ? gameName(league, easternDay(start), a, h) : null;
}
