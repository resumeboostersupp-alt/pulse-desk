// Plain reading stage B (2026-12-13): the builders for Best bets, Potential shortages, Dividends and the bets'
// outside view, and the Simple column pick. They only word figures the card already holds; they never upgrade a
// trust state and never say what to do.
//   node --experimental-strip-types --test src/lib/plain/plain-b.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { DIVIDEND_TRUST_RECORD, OUTSIDE_TRUST_RECORD, SHORTAGE_TRUST_RECORD, dividendTrust, plainBestBet, plainOutsideView, plainShortage, trustKindOfBadge, type BestBetIn } from "./say-b.ts";
import { SIMPLE_MAX_COLUMNS, simpleColumns } from "./reading-mode.ts";
import { trustBadgeOfState } from "./trust.ts";
import type { PlainLine } from "./say.ts";

const ADVICE = /\b(buy now|sell now|you should|we recommend|a good buy|worth buying|bet yes|bet no|take the bet)\b/i;
const all = (l: PlainLine) => `${l.says} ${l.means} ${l.trust.phrase} ${l.trust.line}`;

const bet = (over: Partial<BestBetIn> = {}): BestBetIn => ({
  name: "Fed cuts in January",
  side: "yes",
  venue: "Kalshi",
  cost: 0.42,
  second: null,
  implied: 0.55,
  reasonLabel: "Outside view differs",
  reasonSentence: "Outside sources put it at 55%, more than the cost to act",
  reasonWhat: "Sources outside this exchange price the same outcome differently.",
  badge: "Untested",
  record: "Recorded forward from Dec 12; nothing graded yet",
  testId: "2026-12-12-best-bets-forward",
  stale: false,
  ...over,
});

test("best bets: the badge maps to the fixed trust kinds, and an unknown badge is never upgraded", () => {
  assert.equal(trustKindOfBadge("Passed"), "passed");
  assert.equal(trustKindOfBadge("Did not pass"), "failed");
  assert.equal(trustKindOfBadge("Too few to tell"), "too-few");
  assert.equal(trustKindOfBadge("Untested"), "untested");
  assert.equal(trustKindOfBadge("Pass"), "untested");
  assert.equal(trustKindOfBadge(""), "untested");
});

test("best bets: one leg says the cost, what a share pays, the market's chance, the reason's own estimate and the record", () => {
  const l = plainBestBet(bet());
  assert.match(l.says, /Yes on Kalshi costs 42\.0¢ a share after the fee/);
  assert.match(l.says, /pays \$1 if it happens/);
  assert.match(l.means, /about 42 in 100/);
  assert.match(l.means, /puts it at 55 in 100/);
  assert.match(l.means, /Why it is listed: Outside sources put it at 55%, more than the cost to act\./);
  assert.equal(l.trust.kind, "untested");
  assert.equal(l.trust.phrase, "Not tested yet");
  assert.match(l.trust.line, /nothing graded yet\.$/);
  assert.equal(l.trust.testId, "2026-12-12-best-bets-forward");
  assert.ok(l.scale && Math.abs((l.scale.pos ?? 0) - 0.42) < 1e-9 && Math.abs((l.scale.usualPos ?? 0) - 0.55) < 1e-9);
  assert.doesNotMatch(all(l), ADVICE);
  const no = plainBestBet(bet({ side: "no", implied: null, stale: true }));
  assert.match(no.says, /pays \$1 if it does not happen/);
  assert.doesNotMatch(no.means, /puts it at/);
  assert.match(no.means, /This price is old: check the exchange first\./);
  assert.equal(no.scale?.usualPos, null);
});

test("best bets: a passed reason names what passed; a failed one keeps its label", () => {
  assert.equal(plainBestBet(bet({ badge: "Passed" })).trust.phrase, "Tested and passed for outside view differs rows");
  assert.equal(plainBestBet(bet({ badge: "Did not pass" })).trust.phrase, "Tested, did not pass: treat as a description only");
});

test("best bets: a lock-in says both legs and the condition, with no bar", () => {
  const l = plainBestBet(bet({ cost: 0.973, second: { venue: "Polymarket", side: "no" }, reasonLabel: "Lock-in" }));
  assert.match(l.says, /Buying Yes on Kalshi and No on Polymarket costs 97\.3¢ in all after fees, and one of the two pays \$1/);
  assert.match(l.means, /2\.7¢ a pair, but only if both exchanges settle the question the same way/);
  assert.equal(l.scale, null);
  assert.doesNotMatch(all(l), ADVICE);
});

test("shortages: a score is placed against 50 (normal), worded by its level, and always 'Not tested yet' with the record", () => {
  const l = plainShortage({ name: "Copper", score: 72.4, level: "Tight", reason: "Stocks are 20% below their five-year average", eases: "A rise in exchange stocks", parts: { scored: 4, of: 6 } });
  assert.match(l.says, /Supply of Copper scores 72 of 100 for tightness, where 50 is normal \(tight\)/);
  assert.match(l.means, /Supply reads tighter than usual, from 4 of 6 parts\./);
  assert.match(l.means, /What would ease it: a rise in exchange stocks\./);
  assert.match(l.means, /it is not a price forecast\.$/);
  assert.ok(l.scale && Math.abs((l.scale.pos ?? 0) - 0.724) < 1e-9 && l.scale.usualPos === 0.5);
  assert.equal(l.trust.kind, "untested");
  assert.ok(l.trust.line.endsWith(SHORTAGE_TRUST_RECORD));
  const none = plainShortage({ name: "Cocoa", score: null, level: null, reason: null, eases: null, parts: { scored: 1, of: 5 } });
  assert.match(none.says, /too little fresh data/);
  assert.equal(none.scale, null);
  const noLevel = plainShortage({ name: "Oats", score: 61, level: null, reason: "Two parts read", eases: null, parts: { scored: 2, of: 5 } });
  assert.doesNotMatch(noLevel.means, /reads .* than usual/);
});

test("dividends: the trust line is 'Not tested yet' with the page's own reason", () => {
  const t = dividendTrust();
  assert.equal(t.kind, "untested");
  assert.ok(t.line.endsWith(DIVIDEND_TRUST_RECORD));
});

test("outside view: says both chances, the gap against cost and spread, and stays 'Not tested yet'", () => {
  const base = { label: "Yes", chance: 0.61, market: 0.52, gap: 0.09, cost: 0.03, spread: 0.04, n: 3, beyond: true, change: "A new poll or the other exchange moving", testId: "2026-12-12-bet-outside-view-forward" };
  const l = plainOutsideView(base);
  assert.match(l.says, /3 sources outside this exchange put "Yes" at 61 in 100; this exchange's price says 52 in 100\./);
  assert.match(l.means, /The outside view is 9 points higher\. Acting on it here costs about 3 points\. The gap is bigger than that cost/);
  assert.match(l.means, /What would change it: a new poll or the other exchange moving\.$/);
  assert.equal(l.trust.kind, "untested");
  assert.ok(l.trust.line.endsWith(OUTSIDE_TRUST_RECORD));
  assert.doesNotMatch(all(l), ADVICE);
  const small = plainOutsideView({ ...base, n: 1, gap: -0.02, beyond: false });
  assert.match(small.says, /^One source outside this exchange puts/);
  assert.match(small.means, /2 points lower.*may be noise/);
  const none = plainOutsideView({ ...base, chance: null, n: 0 });
  assert.match(none.says, /No source outside this exchange prices the same question/);
  assert.equal(none.scale, null);
});

test("Simple columns: the table's named key columns, in its own order, never more than five; a table naming none keeps its first five", () => {
  const cols = ["s", "n", "p", "yT", "yF", "ttm", "freq", "flags"];
  assert.deepEqual([...simpleColumns(cols, ["flags", "s", "yT", "n", "p"])], ["s", "n", "p", "yT", "flags"]);
  assert.deepEqual([...simpleColumns(cols, ["s", "n", "p", "yT", "yF", "flags"])].length, SIMPLE_MAX_COLUMNS);
  assert.deepEqual([...simpleColumns(cols, ["zz"])], ["s", "n", "p", "yT", "yF"]);
  assert.deepEqual([...simpleColumns(["a", "b"], [])], ["a", "b"]);
});

test("a list record's state reads in the fixed trust words, and an unknown state is never upgraded", () => {
  assert.equal(trustBadgeOfState("passed"), "Tested and passed");
  assert.equal(trustBadgeOfState("no edge"), "Tested, did not pass");
  assert.equal(trustBadgeOfState("too few"), "Too little data");
  assert.equal(trustBadgeOfState("too few to tell"), "Too little data");
  assert.equal(trustBadgeOfState("collecting"), "Not tested yet");
  assert.equal(trustBadgeOfState("Pass"), "Not tested yet");
  assert.equal(trustBadgeOfState(null), "Not tested yet");
});

// debug2 (2026-12-13): a kept set's whole cost in dollars was read as one share's price ("2513788.6¢ a share").
test("debug2: a kept set reads as the whole set's cost and pay-out in dollars, never a share price in cents", () => {
  const l = plainBestBet({ ...bet(), set: { outlay: 25137.89, pays: 25258.39 } });
  assert.match(l.says, /\$25,137\.89/);
  assert.match(l.says, /\$25,258\.39/);
  assert.match(l.means, /\$120\.50/);
  assert.doesNotMatch(`${l.says} ${l.means}`, /¢/);
  assert.equal(l.scale, null);
});
