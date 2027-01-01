// kpm191 (register 2027-01-01-kpm191-pairs-funnel): the wider joining on the labelled lot, the steps, the looks and the worth.
//   node --experimental-strip-types --test src/lib/kpm191/funnel.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { countSteps, leaves, looksOf, passed, STEPS, worthOf, type FunnelPair, type Leg } from "./funnel.ts";
import { sameAsked, sameOutcome, sidesOf } from "./join.ts";

type Side = [string, string, string, string];
type Lot = { set: "refused" | "never"; third: number | null; a: string[]; b: string[]; kalshi: Side; polymarket: Side };
const LOT = JSON.parse(readFileSync(new URL("../../../data/fixtures/kpm191-pair-labels.json", import.meta.url), "utf8")) as Lot[];
const joins = (r: Lot) => sameAsked({ title: r.kalshi[0], closesAt: r.kalshi[3] }, { title: r.polymarket[0], closesAt: r.polymarket[3] }) && sameOutcome(r.kalshi[1], r.polymarket[1], sidesOf(r.kalshi[0]) != null);

test("the lot: 370 pairs, both readers; every pair the rule check refused reads as the same question", () => {
  assert.equal(LOT.length, 370);
  const refused = LOT.filter((r) => r.set === "refused");
  assert.equal(refused.length, 120);
  assert.ok(refused.every((r) => r.a[0] === "SAME" && r.b[0] === "SAME"));
});

test("today's other 142 pairs: 76 of four questions pay on something different, and the stored rule reading says so for none of them", () => {
  const today = JSON.parse(readFileSync(new URL("../../../data/fixtures/kpm191-pair-labels-today.json", import.meta.url), "utf8")) as Array<{ site: string; a: string[]; b: string[] }>;
  assert.equal(today.length, 142);
  assert.ok(today.every((r) => r.a[0] === r.b[0]));
  const apart = today.filter((r) => r.a[0] === "NOT");
  assert.equal(apart.length, 76);
  assert.equal(apart.filter((r) => r.site === "pays" || r.site === "rules").length, 0);
});

test("the wider joining on the third kept aside: 13 of 17 found, none wrongly; no worse on the two it was written from", () => {
  const count = (held: boolean) => {
    const l = LOT.filter((r) => r.set === "never" && (r.third === 0) === held);
    return { same: l.filter((r) => r.a[0] === "SAME").length, found: l.filter((r) => r.a[0] === "SAME" && joins(r)).length, wrong: l.filter((r) => r.a[0] !== "SAME" && joins(r)).length };
  };
  assert.deepEqual(count(true), { same: 17, found: 13, wrong: 0 });
  assert.deepEqual(count(false), { same: 38, found: 34, wrong: 3 });
});

test("another last day, a nominee, a spread and another game are not joined", () => {
  const q = (title: string, closesAt = "2027-12-31T15:00:00Z") => ({ title, closesAt });
  assert.equal(sameAsked(q("Oscar Winner: Best Picture (In 2027)"), q("Oscars 2027: Best Picture Winner")), true);
  assert.equal(sameAsked(q("Oscar nominees: Best Picture (In 2027)"), q("Oscars 2027: Best Picture Winner")), false);
  assert.equal(sameAsked(q("Who will announce a presidential run before Apr 2027? (Before Apr 1, 2027)"), q("Who will announce Presidential run before 2028?")), false);
  assert.equal(sidesOf("Iowa vs. Notre Dame: Spread -10.5"), null);
  assert.equal(sameAsked(q("Kopp vs De Krom (Kopp vs De Krom (Dec 30))"), q("M25 Marrakech: Sandro Kopp vs Michiel De Krom")), true);
  assert.equal(sameAsked(q("Kopp vs De Krom (Kopp vs De Krom (Dec 30))"), q("M25 Marrakech: Sandro Kopp vs Ryan Nijboer")), false);
});

const NOW = Date.UTC(2027, 0, 1, 8), MIN = 60_000;
const leg = (bid: number | null, ask: number | null, age = 5, size: number | null = 500): Leg => ({ bid, ask, bidSize: size, askSize: size, feeRate: 0, at: NOW - age * MIN });
const pair = (kalshi: Leg, polymarket: Leg, refused: string | null = null): FunnelPair => ({ by: "site", kind: "Politics", name: "x", kalshi, polymarket, days: 365, refused, differs: null });

test("a pair's steps: each is counted alone and in order; a missing price or size is never filled in", () => {
  const good = pair(leg(0.38, 0.4), leg(0.45, 0.47));
  assert.ok(Object.values(passed(good, NOW)).every(Boolean));
  const list = [good, pair(leg(0.38, 0.4), leg(0.45, 0.47), "rules differ"), pair(leg(0.38, 0.4), leg(0.45, 0.47, 30)), pair(leg(null, 0.4), leg(0.45, 0.47)), pair(leg(0.38, 0.4), leg(0.45, 0.47, 5, null)), pair(leg(0.38, 0.4), leg(0.38, 0.4))];
  const c = countSteps(list, NOW);
  assert.deepEqual(STEPS.map((s) => c.inOrder[s]), [6, 5, 4, 3, 3, 2, 1]);
  assert.equal(c.alone.accepted, 5);
  assert.equal(c.alone.freshTogether, 5);
});

test("both fees are taken, at 100 a side, whichever exchange the Yes is bought on", () => {
  const l = leaves({ ...leg(0.49, 0.5), feeRate: 0.07 }, leg(0.51, 0.53))!;
  assert.ok(l.before > 0 && l.after < 0, "1 cent before fees is eaten by Kalshi's 1.75");
  assert.equal(leaves(leg(0.6, 0.62), leg(0.5, 0.52))!.yesOn, "polymarket");
});

test("worth: a small gain over two years is less than Treasury bills pay", () => {
  const w = worthOf(0.00663, 678, 0.04);
  assert.ok(Math.abs(w.dollars - 0.663) < 1e-9 && w.yearlyPct! > 0.35 && w.yearlyPct! < 0.37);
  assert.equal(w.overBills, false);
  assert.equal(worthOf(0.02, 3, null).overBills, null);
  assert.equal(worthOf(0.02, null, 0.04).yearlyPct, null);
  assert.equal(worthOf(0.02, 3, 0.04, 7).pairs, 7);
});

test("the next look: only reads close together make a look, and one round of reads is one look", () => {
  const s = (min: number, bid: number, ask: number) => ({ at: NOW + min * MIN, bid, ask });
  const r = looksOf([s(0, 0.38, 0.4), s(30, 0.38, 0.4), s(60, 0.44, 0.46)], [s(2, 0.45, 0.47), s(33, 0.45, 0.47), s(62, 0.45, 0.47)], 0, 0);
  assert.deepEqual(r, { looks: 3, under: 2, withNext: 2, still: 1 });
  assert.equal(looksOf([s(0, 0.38, 0.4)], [s(20, 0.45, 0.47)], 0, 0).looks, 0);
});
