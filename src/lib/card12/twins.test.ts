// card12: which listings are the same game bet on both exchanges, when the two rules make them one bet, and what the two prices say.
import { test } from "node:test";
import assert from "node:assert/strict";
import { chooseCards, feeOf, type CardIn } from "../kpm157/card.ts";
import { RULE } from "../kpm157/kinds.ts";
import { answerOf, pairsOf, pricesOf, readAll, tally, whyNotOne, type Listing } from "./twins.ts";
import { K_RULE, listing, NOW, P_RULE, slate } from "./made-up.ts";

test("the same game, side and line on both are paired; another line, half, day or a player is not", () => {
  const { pairs, several } = pairsOf(readAll(slate()));
  assert.equal(several, 0);
  assert.deepEqual(pairs.map((p) => [p.league, p.kind, p.kalshi.q.id.split("-").pop(), p.polymarket.q.id]).sort(), [
    ["NBA", "spread", "PHX4", "p2"], ["NBA", "total", "223", "p3"], ["NBA", "winner", "PHX", "p1"], ["NHL", "winner", "VAN", "p8"],
  ]);
});

test("two listings of one key on one side are no pair, and are counted", () => {
  const all = slate(), twice = { ...all.find((r) => r.q.id === "p1")!, q: { ...all.find((r) => r.q.id === "p1")!.q, id: "p1b" } }, got = pairsOf(readAll([...all, twice]));
  assert.equal(got.several, 1);
  assert.equal(got.pairs.some((p) => p.league === "NBA" && p.kind === "winner"), false);
});

test("what a rule says of a move and a call-off", () => {
  const h = (rule: string) => ({ rule, terms: null });
  assert.deepEqual([answerOf(h(K_RULE), "moved"), answerOf(h(K_RULE), "off"), answerOf(h(K_RULE), "tie")], ["waits two weeks", "fair price", "50-50"]);
  assert.deepEqual([answerOf(h(P_RULE), "moved"), answerOf(h(P_RULE), "off"), answerOf(h(P_RULE), "tie")], ["waits", "50-50", null]);
  assert.deepEqual([answerOf(undefined, "off"), answerOf(h("If the Suns win, the market will resolve to \"Suns\"."), "off")], [null, null]);
  assert.equal(answerOf(h("If the game is canceled, the league decides what this market does."), "off"), "other");
});

test("one bet only where both rules say the same: a silent rule, other words or another answer never are", () => {
  const x = pairsOf(readAll(slate())).pairs.find((y) => y.league === "NBA" && y.kind === "winner")!, held = (rule: string | null) => (rule == null ? undefined : { rule, terms: null });
  const pair = (k: string | null, p: string | null, league = "NBA") => ({ ...x, league, kalshi: { ...x.kalshi, held: held(k) }, polymarket: { ...x.polymarket, held: held(p) } });
  assert.deepEqual(whyNotOne(pair(K_RULE, P_RULE)), ["moved: waits two weeks on Kalshi, waits on Polymarket", "called off: fair price on Kalshi, 50-50 on Polymarket"]);
  assert.deepEqual(whyNotOne(pair(P_RULE, P_RULE)), []);
  assert.deepEqual(whyNotOne(pair(P_RULE, null)), ["moved: Polymarket's rule as we hold it does not say", "called off: Polymarket's rule as we hold it does not say"]);
  assert.deepEqual(whyNotOne(pair(null, null)), ["moved: neither rule we hold says", "called off: neither rule we hold says"]);
  const odd = "If the game is postponed or canceled, the league decides what this market does.";
  assert.deepEqual(whyNotOne(pair(odd, odd)), ["moved: both in words we do not read", "called off: both in words we do not read"]);
  assert.deepEqual(whyNotOne(pair(P_RULE, P_RULE, "NFL")), ["tied: neither rule we hold says"], "a football game can end level");
});

test("the cheaper side after each one's own fee, and both ages at one moment", () => {
  const k = listing("kalshi", "k", "", "", 0.49, 0.5, 10), p = listing("polymarket", "p", "", "", 0.45, 0.46, 30), x = pricesOf({ kalshi: k, polymarket: p }, NOW);
  assert.deepEqual([x.ageK, x.ageP, x.both, x.yes!.on, x.no!.on], [10, 30, true, "polymarket", "kalshi"]);
  assert.equal(x.yes!.gap, Math.round((0.5 + feeOf("kalshi", 0.5, null) - 0.46 - feeOf("polymarket", 0.46, null)) * 1e4) / 100);
  assert.equal(pricesOf({ kalshi: { ...k, seenAt: new Date(NOW - 46 * 60_000).toISOString() }, polymarket: p }, NOW).both, false);
  assert.equal(pricesOf({ kalshi: { ...k, seenAt: null }, polymarket: p }, NOW).both, false);
  assert.equal(pricesOf({ kalshi: { ...k, ask: null }, polymarket: p }, NOW).yes, null);
  const two = pairsOf(readAll(slate())).pairs, t = tally(two, NOW);
  assert.deepEqual([t.games, t.pairs, t.oneBet], [2, 4, 0]);
  assert.deepEqual([tally([], NOW).prices.medianAgeKalshi, tally([], NOW).pairs], [null, 0]);
});

test("500 made-up bets on both exchanges: a card already stands on the exchange that costs less after its fee", () => {
  let seed = 12, cards = 0, tested = 0;
  const r = () => (seed = (seed * 48271) % 2147483647) / 2147483647, c = (x: number) => Math.round(x * 100) / 100, iso = (t: number) => new Date(t).toISOString();
  for (let i = 0; i < 500; i++) {
    const chance = 0.25 + r() * 0.5, ask = () => c(Math.min(0.94, Math.max(0.04, chance - 0.13 + (r() - 0.5) * 0.08))), one = (venue: string): CardIn => {
      const a = ask();
      return { kind: "nba-winner", venue, id: `${venue}-${i}`, eventKey: `g${i}`, eventDay: "2027-02-10", what: { yes: "q", no: "q" }, pick: { yes: "YES", no: "NO" }, event: "e", chance, low: chance - 0.08, high: chance + 0.08, chanceAt: iso(NOW), bid: c(a - 0.01), ask: a, bidSize: 9000, askSize: 9000, feeRate: null, priceAt: iso(NOW), startsAt: iso(NOW + 5 * 3600_000), endsAt: iso(NOW + 8 * 3600_000) };
    };
    const both = [one("kalshi"), one("polymarket")], got = chooseCards(both, [], NOW).cards;
    assert.ok(got.length <= 1);
    if (!got.length) continue;
    cards++;
    const other = both.find((x) => x.venue !== got[0].venue)!, price = got[0].side === "yes" ? other.ask! : 1 - other.bid!;
    if (price < RULE.lowest) continue;
    tested++;
    assert.ok(got[0].price + got[0].fee <= price + feeOf(other.venue, price, null) + 1e-9, `${i}`);
  }
  assert.ok(cards > 200 && tested === cards, `${cards} cards`);
});
