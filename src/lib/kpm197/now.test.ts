// kpm197: the three faults the second look found on the live site, made again from the stored shapes, old and new side by side; and
// that the exchange's rounding is the one reason a right fee was called wrong. Every row here is made up.
//   node --experimental-strip-types --test src/lib/kpm197/now.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { shownBest } from "../best-bets-shown.ts";
import type { BestBet } from "../best-bets.ts";
import { leg, madeRow, noneAdded, partOf, quote, T0, ago } from "../kpm164/made-up.ts";
import { oneList, type Added, type Quotes } from "../kpm164/one-row.ts";
import { fromBest } from "../kpm195/from.ts";
import { buyFaults } from "../kpm195/trace.ts";
import { realCost } from "../real-cost.ts";
import { NO_LEAN } from "./now.ts";

const LEAN = "Our lean: Yes (untested)", c = (x: number) => `${(x * 100).toFixed(1)}¢`, pct = (x: number) => `${Math.round(x * 100)}%`;
const yes = (id: string, bid: number, ask: number, min = 50, size = 500) => leg("polymarket", id, "yes", quote(bid, ask, min, { feeRate: 0, askSize: size }));
const said = (chance: number, cost: number, market: number) => `One outside source puts Yes at ${pct(chance)} (Made-up Desk ${pct(chance)}) against ${c(cost)} here with the fee: ${c(chance - market)} from the market's ${pct(market)}, more than the cost to act (2.0¢) and what the quote's age can move (0.0¢) together. It rests on one source.`;
const row = (id: string, chance: number, bid: number, ask: number, more: Partial<Parameters<typeof madeRow>[0]> = {}) => { const l = yes(id, bid, ask); return madeRow({ event: `Will the made-up ${id} open?`, leg: l, implied: chance, lead: LEAN, sentence: said(chance, l.cost, (bid + ask) / 2), ...more }); };
const show = (rows: BestBet[], quotes: Quotes, added: Partial<Added> = {}) => { const part = partOf(rows); return shownBest(oneList(part, noneAdded(part, added), quotes, () => false, T0).part, T0).part; };
/** What the page showed before: the stored lead and sentence beside the newest price. */
const before = (r: BestBet, stored: BestBet): BestBet => ({ ...r, lead: stored.lead, reason: stored.reason });
const check = (r: BestBet) => buyFaults(fromBest(r, null));

test("words: a price read again, 45¢ when the list was made and 52¢ now; the row said 45¢", () => {
  const stored = row("pier", 0.6, 0.43, 0.45), r = show([stored], { "polymarket|pier": quote(0.5, 0.52, 4, { feeRate: 0 }) }).rows[0];
  assert.deepEqual(check(before(r, stored)), ["words"]);
  assert.deepEqual(check(r), []);
  assert.match(r.reason.sentence, /^One outside source puts Yes at 60% \(Made-up Desk 60%\) against 52\.0¢ now with the fee\. When the list was made, 100 shares cost 45\.0¢ each: 16\.0¢ from the market's 44%, /);
  assert.equal(r.lead, LEAN, "60% still beats 52¢");
  assert.match(stored.reason.sentence, /against 45\.0¢ here/, "the stored row is not touched");
});
test("words: a row whose price did not move is letter for letter as it was", () => {
  const stored = row("quay", 0.6, 0.43, 0.45), r = show([stored], {}).rows[0];
  assert.deepEqual([r.reason.sentence, r.lead], [stored.reason.sentence, LEAN]);
});
test("noLead: 56¢ now against a chance of 55%: the row stays, says it has no lean, and is not counted as a gap beyond cost", () => {
  const stored = row("mill", 0.55, 0.43, 0.45), other = row("dock", 0.6, 0.43, 0.45), part = show([stored, other], { "polymarket|mill": quote(0.54, 0.56, 4, { feeRate: 0 }) }), r = part.rows.find((x) => x.leg.id === "mill")!;
  assert.deepEqual(check(before(r, stored)).sort(), ["noLead", "words"]);
  assert.deepEqual(check(r), []);
  assert.deepEqual([r.lead, part.rows.length, part.header.outsideGaps], [NO_LEAN, 2, 1]);
  assert.match(part.header.line, /; 1 row below with a chance that does not beat the cost now$/);
  assert.equal(part.rows.find((x) => x.leg.id === "dock")!.lead, LEAN);
  // A row that says so while its chance does beat the cost is a fault too.
  assert.deepEqual(check({ ...r, leg: { ...r.leg, price: 0.5, cost: 0.5 }, cost: 0.5 }).filter((f) => f === "noLead"), ["noLead"]);
});
test("noLead: a model flag the same way; rows with no chance of their own, and pairs, are left alone", () => {
  const l = yes("egg", 0.52, 0.54), flag = madeRow({ type: "model-flag", event: "Will made-up egg prices rise?", leg: l, implied: 0.63, lead: LEAN, sentence: `The site's gas reference puts Yes at 63% (its own range 60% to 66%) against a cost of ${c(l.cost)} with the fee: 6.0¢ a share is left even at the range's near end.` });
  const news = madeRow({ type: "divergence", event: "Will the made-up host stay?", leg: yes("host", 0.3, 0.33), lead: LEAN, sentence: "The price moved up 9 points in a day." });
  const pair = madeRow({ key: "lock-in:ferry", type: "lock-in", event: "Will the made-up ferry run?", leg: leg("kalshi", "FER", "yes", quote(0.4, 0.42, 5)), second: leg("polymarket", "fer", "no", quote(0.48, 0.5, 5)), lead: "Lock-in as listed (untested)", sentence: "Both." });
  const rows = show([flag, news, pair], { "polymarket|egg": quote(0.62, 0.64, 4, { feeRate: 0 }), "polymarket|host": quote(0.93, 0.95, 4, { feeRate: 0 }) }).rows, of = (t: string) => rows.find((r) => r.reason.type === t)!;
  assert.equal(of("model-flag").lead, NO_LEAN);
  assert.match(of("model-flag").reason.sentence, /against a cost of 64\.0¢ now with the fee\. When the list was made, 100 shares cost 54\.0¢ each: 6\.0¢ a share is left/);
  assert.deepEqual(check(of("model-flag")), []);
  assert.deepEqual([of("divergence").lead, of("lock-in").lead], [LEAN, "Lock-in as listed (untested)"]);
});
test("words: few shares on offer on Kalshi: one cost in the sentence, the one for what is there", () => {
  const l = leg("kalshi", "TEN", "yes", quote(0.43, 0.45, 5, { askSize: 1 })), stored = madeRow({ event: "Will the made-up tram run?", leg: l, implied: 0.6, lead: LEAN, sentence: said(0.6, l.cost, 0.44) }), r = show([stored], {}).rows[0];
  assert.match(r.reason.sentence, /against 47\.0¢ now with the fee, for the 1 on offer\. When the list was made, 100 shares cost 46\.7¢ each:/);
  assert.doesNotMatch(r.reason.sentence, /That was worked out/);
  assert.deepEqual(check(r), []);
});
test("the newer coin chance of ours that took an old figure's place is the one held against the cost", () => {
  const stored = row("coin", 0.7, 0.43, 0.45, { noFresh: "Made up: old." }), newer = { p: 0.48, low: 0.4, high: 0.56, at: ago(5), settles: ago(-600) };
  const r = show([stored], { "polymarket|coin": quote(0.5, 0.52, 4, { feeRate: 0 }) }, { newer: { "polymarket|coin": newer } }).rows[0];
  assert.deepEqual([r.one?.newer, r.lead], [newer, NO_LEAN]);
  assert.deepEqual(check(r), []);
});
test("a saving after a new price names both costs of now", () => {
  const l = yes("oat", 0.58, 0.6), stored = madeRow({ key: "price-saving:oat:yes", type: "price-saving", event: "Will the made-up bowl sell out?", leg: l, lead: "Cheapest Yes: Polymarket", sentence: "Yes on the made-up bowl costs 60.0¢ with the fee on Polymarket against 66.0¢ on Kalshi: 6.0¢ less for the same contract (about 500 shares at that price). A saving on a bet you already want, not an edge: it says nothing about whether Yes is right." });
  const r = show([stored], { "polymarket|oat": quote(0.6, 0.62, 4, { feeRate: 0 }), "kalshi|OAT": quote(0.64, 0.66, 4, { feeRate: 0 }) }, { mates: { "polymarket|oat": "kalshi|OAT", "kalshi|OAT": "polymarket|oat" } }).rows[0];
  assert.deepEqual(check(before(r, stored)), ["words"]);
  assert.match(r.reason.sentence, /costs 62\.0¢ with the fee on Polymarket against 66\.0¢ on Kalshi: 4\.0¢ less for the same contract\. A saving/);
  assert.deepEqual(check(r), []);
});

test("fee: the check was wrong, and only where less than one share is on offer", () => {
  // The older rule of the check allowed the rounding of one cent over at least one whole share.
  const older = (fee: number, price: number, rate: number, shares: number) => fee <= rate * price * (1 - price) + 0.01 / Math.max(1, Math.min(shares, 100)) + 0.00011;
  let under = 0, whole = 0;
  for (const rate of [0, 0.035, 0.07, 0.14]) for (let p = 1; p < 100; p++) for (const shares of [0.01, 0.05, 0.3, 0.95, 1, 1.5, 7, 12.34, 99.9, 100, 5000]) {
    const r = realCost("kalshi", p / 100, shares, rate)!, l = { ...leg("kalshi", "K", "yes", quote(0.01, 0.5, 5)), price: r.price, fee: r.fee, cost: r.cost, size: shares, feeRate: rate, real: r };
    const got = buyFaults(fromBest({ ...madeRow({ type: "divergence", event: "Made up?", leg: l, sentence: "The price moved up 9 points in a day." }) }, null));
    assert.deepEqual(got, [], `${p}¢, ${shares} shares, rate ${rate}`);
    if (!older(r.fee, r.price, rate, r.shares)) { if (shares < 1) under++; else whole++; }
  }
  assert.ok(under > 0);
  assert.equal(whole, 0);
  // A fee that is not the exchange's is still found, on one share and on a part of one.
  for (const shares of [0.5, 1, 100]) { const r = realCost("kalshi", 0.5, shares, 0.07)!, l = { ...leg("kalshi", "K", "yes", quote(0.48, 0.5, 5)), fee: r.fee + 0.03, cost: r.cost + 0.03, feeRate: 0.07, size: shares, real: r }; assert.deepEqual(buyFaults(fromBest(madeRow({ type: "divergence", event: "Made up?", leg: l, sentence: "The price moved up." }), null)), ["fee"], String(shares)); }
});
