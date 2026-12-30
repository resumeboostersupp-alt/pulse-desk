// kpm156: the way from every stored question to a board's BUYs, and the line an empty board shows, on made-up rows.
import test from "node:test";
import assert from "node:assert/strict";
import { emptyLine, funnelOf, type FunnelDeps } from "./funnel.ts";
import { chanceFill } from "./reading.ts";
import { planWeight } from "../reading-plan.ts";
import type { BoardBet, OtherSide } from "../bets-board.ts";
import type { FairRef } from "../bet-verdict.ts";
import { settlementSourceOf } from "../bets.ts";
import { comparable } from "../best-bets.ts";

const NOW = Date.parse("2030-03-01T12:00:00Z");
const ago = (min: number) => new Date(NOW - min * 60_000).toISOString();
const bet = (venue: string, id: string, o: object = {}): BoardBet => ({ venue, id, eventId: `E${id}`, event: "Will it rain", outcome: "Yes", category: "Weather", url: "", price: 0.5, bid: 0.49, ask: 0.51, bidSize: 500, askSize: 500, feeRate: null, closesAt: "2030-03-20T00:00:00Z", seenAt: ago(5), volumeDay: 100, ...o }) as unknown as BoardBet;
const side = (o: object = {}): OtherSide => ({ venue: "polymarket", id: "p", bid: 0.49, ask: 0.51, price: 0.5, feeRate: 0, url: "", seenAt: ago(5), ...o }) as OtherSide;
const deps = (o: Partial<FunnelDeps> = {}): FunnelDeps => ({ other: () => null, oneBet: () => true, ref: () => null, cells: [], ladders: new Map(), shown: new Map(), own: null, ...o });
const gates = (f: ReturnType<typeof funnelOf>, kind: string) => f.kinds.find((k) => k.kind === kind)!.gates.map((g) => g.n);

test("each gate counts what the verdict's own rule lets through", () => {
  const rows = [bet("kalshi", "young"), bet("kalshi", "old", { seenAt: ago(60) }), bet("kalshi", "one-side", { bid: null }), bet("kalshi", "over", { closesAt: ago(5) }), bet("polymarket", "p")];
  const others: Record<string, OtherSide> = { young: side(), old: side(), "one-side": side() };
  const ref = (p: number, o: object = {}): FairRef => ({ family: "crypto", p, low: p - 0.01, high: p + 0.01, at: ago(1), asOf: ago(20), sources: ["x"], ...o }) as unknown as FairRef;
  const d = deps({ other: (r) => others[r.id] ?? null, ref: (k) => (k === "kalshi|young" ? ref(0.5) : k === "kalshi|old" ? ref(0.9) : null) });
  const k = funnelOf("kalshi", rows, d, NOW);
  assert.deepEqual([k.stored, k.open, k.payable, k.buys], [4, 3, 1, 0]);
  assert.deepEqual(k.notPayable, { "price over 45 minutes old": 1, "a price on one side only": 1 });
  assert.deepEqual(gates(k, "cross"), [3, 1, 0, 0, 0]);
  assert.deepEqual(gates(k, "fair"), [2, 2, 1, 0, 0], "the good gap rests on an old price, so it does not reach the last gate");
  assert.equal(k.together, 2);
  const line = emptyLine(k, NOW)!;
  assert.match(line, /^No BUY right now\. 1 of 3 open outcomes here have a price from the last 45 minutes that one could pay\. 1 of those has an outside chance, and none beats its price by 2¢ after the fee; of 1 also priced on the other exchange, the cheapest costs \d\.\d¢ more than the \$1 it pays, after fees\.$/);

  const both = funnelOf("both", rows, d, NOW);
  assert.deepEqual([both.stored, both.open, both.payable], [3, 3, 1]);
  assert.match(emptyLine(both, NOW)!, /^No BUY right now\. Of 3 questions on both exchanges, 1 has two prices from the last 45 minutes; the cheapest costs/);
});

test("a pair under $1 stops at the rule check; an exchange whose every price is old is named; a board with a BUY says nothing", () => {
  const rows = [bet("kalshi", "a", { bid: 0.39, ask: 0.4, price: 0.395 })], other = () => side({ bid: 0.5, ask: 0.51 });
  const f = funnelOf("both", rows, deps({ other, oneBet: () => false }), NOW);
  assert.deepEqual(gates(f, "cross"), [1, 1, 1, 0, 0]);
  assert.match(emptyLine(f, NOW)!, /1 adds up to under \$1 after fees, but the two rules are not the same bet/);
  const old = funnelOf("both", [bet("kalshi", "a", { seenAt: ago(57) })], deps({ other }), NOW);
  assert.match(emptyLine(old, NOW)!, /0 have two prices from the last 45 minutes\. Kalshi's newest price is from 11:03 UTC\.$/);
  const buy = funnelOf("kalshi", rows, deps({ shown: new Map([["kalshi|a", { call: "BUY YES", kind: "fair" } as never]]) }), NOW);
  assert.deepEqual([buy.buys, emptyLine(buy, NOW)], [1, null]);
  assert.match(emptyLine(funnelOf("kalshi", [], deps(), NOW), NOW)!, /^No BUY right now\. 0 of 0 open outcomes/);
});

test("the free places go to kept references first, the longest unread first, never past the places there are", () => {
  const l = (id: string, min: number | null, kept = false) => ({ id, seenAt: min == null ? null : ago(min), kept });
  const list = [l("new", 10, true), l("mid", 90), l("ref", 40, true), l("never", null), l("taken", 500, true), l("bad id!", 500), l("over", 80)];
  const store = { "kalshi|over": { at: ago(3), why: "settled" } } as never;
  assert.deepEqual(chanceFill(list, new Set(["taken"]), store, 10, NOW), ["ref", "never", "mid"]);
  assert.deepEqual(chanceFill(list, new Set(["taken"]), store, 1, NOW), ["ref"]);
  assert.deepEqual(chanceFill(list, new Set(), store, 0, NOW), []);
  const r = { id: "a", seenAt: ago(100), closesAt: null, place: 500, change: null, matched: false };
  assert.equal(planWeight({ ...r, chance: true }, NOW), 3 * planWeight(r, NOW));
});

test("a party named as the source is read, a vague consensus still is not, and the check itself is as it was", () => {
  const rule = (who: string) => `This market will resolve to "Yes" if the named individual wins and accepts the 2028 nomination. The resolution source for this market will be a consensus of ${who}. Any replacement will not change the resolution.`;
  assert.equal(settlementSourceOf(rule("official Democratic Party sources")), "Democratic Party");
  for (const vague of ["credible reporting", "official sources", "official government sources", "major media"]) assert.equal(settlementSourceOf(rule(vague)), "");
  const k = { settles: "Republican Party (gop.com) / Democratic Party (democrats.org)", closesAt: "2028-11-07T15:00:00Z" };
  assert.equal(comparable(k, { settles: "Democratic Party", closesAt: "2028-11-08T05:00:00Z" }).verdict, "same");
  assert.equal(comparable(k, { settles: "", closesAt: "2028-11-08T05:00:00Z" }).verdict, "not comparable");
  assert.equal(comparable(k, { settles: "Democratic Party", closesAt: "2028-11-20T05:00:00Z" }).verdict, "differ");
  assert.equal(comparable(k, { settles: "Democratic Party", closesAt: "2028-11-08T05:00:00Z" }, ["They pay on different things."]).verdict, "differ");
});
