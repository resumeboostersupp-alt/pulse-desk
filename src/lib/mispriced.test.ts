import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { deadlineOf, disagreeRows, fieldComplete, fieldLocked, fieldYesSet, findDeadlinePairs, findFieldYes, findThresholdPairs, fromGapLog, lockedHeadline, pairLocked, sortLocked, suffixRungOf, withCash, type FieldRow, type LockedRow, type StoredBet } from "./mispriced.ts";
import { feeAt } from "./outside-ledger.ts";
import type { OutsideGap, OutsideSource } from "./outside-record.ts";

const near = (a: number, b: number, e = 1e-6) => assert.ok(Math.abs(a - b) < e, `${a} is not ${b}`);

let n = 0;
const bet = (over: Partial<StoredBet>): StoredBet => ({ venue: "polymarket", id: `b${++n}`, eventId: "e1", event: "", outcome: "", exclusive: false, bid: 0.1, ask: 0.11, closesAt: "2026-12-31T23:59:00Z", url: "https://example.test/e", ...over });

describe("deadlineOf", () => {
  it("reads a blank question whose outcome is the date, inferring a missing year from the closing date", () => {
    const d = deadlineOf(bet({ event: "Jensen Huang out as NVIDIA CEO again by...?", outcome: "December 31", closesAt: "2026-12-31T12:00:00Z" }))!;
    assert.equal(d.day, "2026-12-31");
    const m = deadlineOf(bet({ event: "Jensen Huang out as NVIDIA CEO again by...?", outcome: "March 31, 2027", closesAt: "2027-03-31T12:00:00Z" }))!;
    assert.equal(m.day, "2027-03-31");
    // A year-less date and a dated one share the key: both are written as month and day.
    assert.equal(d.key, m.key);
  });

  it("puts a year-less month and day in the year nearest the close", () => {
    assert.equal(deadlineOf(bet({ event: "Kim Jong Un visits China by...?", outcome: "January 31", closesAt: "2027-01-31T00:00:00Z" }))!.day, "2027-01-31");
    assert.equal(deadlineOf(bet({ event: "Kim Jong Un visits China by...?", outcome: "December 15", closesAt: "2026-12-15T00:00:00Z" }))!.day, "2026-12-15");
    assert.equal(deadlineOf(bet({ event: "X by...?", outcome: "March 31", closesAt: null })), null);
  });

  it("reads 'by' or 'before' a date inside the question, and keys on the words around it", () => {
    const a = deadlineOf(bet({ event: "Will the U.S. invade Iran before 2027?", outcome: "Will the U.S. invade Iran before 2027?" }))!;
    const b = deadlineOf(bet({ event: "Will the U.S. invade Iran before 2028?", outcome: "Will the U.S. invade Iran before 2028?" }))!;
    assert.equal(a.key, b.key);
    assert.ok(a.at < b.at);
    // A different subject is a different key.
    const c = deadlineOf(bet({ event: "Will the U.S. invade Cuba before 2028?", outcome: "Will the U.S. invade Cuba before 2028?" }))!;
    assert.notEqual(c.key, b.key);
  });

  it("never sets 'by' against 'before', or one way of writing a date against another", () => {
    const by = deadlineOf(bet({ event: "Rubio out by 2027?", outcome: "Rubio out by 2027?" }))!;
    const before = deadlineOf(bet({ event: "Rubio out before 2027?", outcome: "Rubio out before 2027?" }))!;
    const md = deadlineOf(bet({ event: "Rubio out by March 31, 2027?", outcome: "Rubio out by March 31, 2027?" }))!;
    assert.notEqual(by.key, before.key);
    assert.notEqual(by.key, md.key);
  });

  it("reads a Kalshi question whose sub-title and outcome repeat the date, and refuses two different dates", () => {
    const k = deadlineOf(bet({ venue: "kalshi", event: "Will X happen before 2027? (Before 2027)", outcome: "Before 2027" }))!;
    assert.equal(k.day, "2027-01-01");
    assert.equal(deadlineOf(bet({ event: "Will X happen by March 31, 2026 or by June 30, 2026?", outcome: "Yes" })), null);
  });

  it("does not read one-winner fields, figures that are not years, or questions with no deadline", () => {
    assert.equal(deadlineOf(bet({ event: "Next leader out of power before 2027?", outcome: "Netanyahu", exclusive: true })), null);
    assert.equal(deadlineOf(bet({ event: "Will the index fall by 2000 points?", outcome: "Yes" })), null);
    assert.equal(deadlineOf(bet({ event: "Who will win the election?", outcome: "Smith" })), null);
    assert.equal(deadlineOf(bet({ event: "X by...?", outcome: "February 30, 2027" })), null);
  });
});

describe("findDeadlinePairs", () => {
  it("finds an earlier deadline priced above a later one, and the trade is yes-later, no-earlier", () => {
    const early = bet({ event: "Ceasefire by...?", outcome: "December 31", bid: 0.3, ask: 0.31, closesAt: "2026-12-31T00:00:00Z" });
    const late = bet({ event: "Ceasefire by...?", outcome: "March 31, 2027", bid: 0.24, ask: 0.25, closesAt: "2027-03-31T00:00:00Z" });
    const ok = bet({ event: "Ceasefire by...?", outcome: "June 30, 2027", bid: 0.5, ask: 0.51, closesAt: "2027-06-30T00:00:00Z" });
    const { pairs, groups } = findDeadlinePairs([early, late, ok]);
    assert.equal(groups, 1);
    assert.equal(pairs.length, 1);
    assert.equal(pairs[0].yes.id, late.id);
    assert.equal(pairs[0].no.id, early.id);
    near(pairs[0].gap, 0.3 - 0.25);
    near(pairs[0].no.price, 0.7);
    // Money is tied up until the later of the two closes.
    assert.equal(pairs[0].closesAt, "2027-03-31T00:00:00Z");
  });

  it("finds nothing when the later deadline is dearer, or a quote is one-sided", () => {
    const a = bet({ event: "X by...?", outcome: "December 31", bid: 0.1, ask: 0.11 });
    const b = bet({ event: "X by...?", outcome: "March 31, 2027", bid: 0.2, ask: 0.21, closesAt: "2027-03-31T00:00:00Z" });
    assert.equal(findDeadlinePairs([a, b]).pairs.length, 0);
    const c = bet({ event: "Y by...?", outcome: "December 31", bid: 0.4, ask: null });
    const d = bet({ event: "Y by...?", outcome: "March 31, 2027", bid: 0.2, ask: 0.21, closesAt: "2027-03-31T00:00:00Z" });
    assert.equal(findDeadlinePairs([c, d]).pairs.length, 0);
  });

  it("pairs separate questions that differ only in the date", () => {
    const a = bet({ eventId: "e1", event: "Will the U.S. invade Iran before 2027?", outcome: "Will the U.S. invade Iran before 2027?", bid: 0.06, ask: 0.07 });
    const b = bet({ eventId: "e2", event: "Will the U.S. invade Iran before 2028?", outcome: "Will the U.S. invade Iran before 2028?", bid: 0.04, ask: 0.05, closesAt: "2027-12-31T00:00:00Z" });
    const { pairs } = findDeadlinePairs([a, b]);
    assert.equal(pairs.length, 1);
    assert.equal(pairs[0].yes.id, b.id);
    near(pairs[0].gap, 0.01);
  });

  it("leaves to the ladder check two 'By <date>' outcomes of one question", () => {
    const a = bet({ event: "Will X happen?", outcome: "By March 31, 2027", bid: 0.4, ask: 0.41 });
    const b = bet({ event: "Will X happen?", outcome: "By June 30, 2027", bid: 0.2, ask: 0.21 });
    assert.equal(findDeadlinePairs([a, b]).pairs.length, 0);
  });
});

describe("suffixRungOf and findThresholdPairs", () => {
  it("reads only what the ladder check cannot", () => {
    assert.equal(suffixRungOf("Above 90"), null);
    assert.equal(suffixRungOf("3% or more"), null);
    assert.deepEqual(suffixRungOf("3% or below"), { kind: "down", at: 3, shape: "%|or below" });
    assert.equal(suffixRungOf("250 points or more")!.kind, "up");
    assert.equal(suffixRungOf("$100k or greater")!.at, 100000);
    assert.equal(suffixRungOf("320 to 339 or more"), null);
  });

  it("finds an easier threshold priced below a harder one", () => {
    // "3% or below" happens whenever "2% or below" does, so it cannot be cheaper.
    const easy = bet({ event: "CPI in March", outcome: "3% or below", bid: 0.3, ask: 0.32 });
    const hard = bet({ event: "CPI in March", outcome: "2% or below", bid: 0.4, ask: 0.42 });
    const { pairs } = findThresholdPairs([easy, hard]);
    assert.equal(pairs.length, 1);
    assert.equal(pairs[0].kind, "threshold");
    assert.equal(pairs[0].yes.id, easy.id);
    assert.equal(pairs[0].no.id, hard.id);
    near(pairs[0].gap, 0.08);
  });

  it("finds nothing on a ladder in order, across different units, or in a one-winner field", () => {
    assert.equal(findThresholdPairs([bet({ event: "Q", outcome: "3% or below", bid: 0.5, ask: 0.52 }), bet({ event: "Q", outcome: "2% or below", bid: 0.3, ask: 0.32 })]).pairs.length, 0);
    assert.equal(findThresholdPairs([bet({ event: "Q", outcome: "3% or below", bid: 0.3, ask: 0.32 }), bet({ event: "Q", outcome: "2 or below", bid: 0.4, ask: 0.42 })]).pairs.length, 0);
    assert.equal(findThresholdPairs([bet({ event: "Q", outcome: "3% or below", bid: 0.3, ask: 0.32, exclusive: true }), bet({ event: "Q", outcome: "2% or below", bid: 0.4, ask: 0.42, exclusive: true })]).pairs.length, 0);
  });
});

describe("one-winner fields priced under a dollar", () => {
  const field = (labels: string[], asks: Array<number | null>, venue = "polymarket"): FieldRow => ({ venue, eventId: `f${++n}`, event: "Who wins?", url: "", closesAt: "2027-01-01T00:00:00Z", outcomes: labels.map((label, i) => ({ id: `${label}-${n}`, label, ask: asks[i] })) });

  it("counts a field with a catch-all, and sets aside one without", () => {
    const r = findFieldYes([field(["A", "B", "Other"], [0.3, 0.3, 0.3]), field(["A", "B", "C"], [0.3, 0.3, 0.3]), field(["A", "B", "Other"], [0.4, 0.4, 0.3])]);
    assert.equal(r.looked, 3);
    assert.equal(r.found.length, 1);
    near(r.found[0].net, 0.1);
    assert.equal(r.setAside, 1);
  });

  it("charges Kalshi's fee in the stored screen and needs every ask", () => {
    const r = findFieldYes([field(["A", "Someone else"], [0.45, 0.45], "kalshi")]);
    near(r.found[0].fees, 2 * 0.07 * 0.45 * 0.55);
    near(r.found[0].net, 1 - 0.9 - 2 * 0.07 * 0.45 * 0.55);
    // At 49 and 49 the fee takes more than the two cents left.
    assert.equal(findFieldYes([field(["A", "Someone else"], [0.49, 0.49], "kalshi")]).found.length, 0);
    assert.equal(findFieldYes([field(["A", "Other"], [0.4, null])]).found.length, 0);
  });

  it("fieldYesSet buys the smallest size standing at every ask, rounding Kalshi's fee up per order", () => {
    const set = fieldYesSet([{ ask: 0.4, size: 100, rate: 0.07, roundUp: true }, { ask: 0.5, size: 30, rate: 0.07, roundUp: true }])!;
    assert.equal(set.sets, 30);
    const fees = Math.ceil(0.07 * 0.4 * 0.6 * 30 * 100 - 1e-9) / 100 + Math.ceil(0.07 * 0.5 * 0.5 * 30 * 100 - 1e-9) / 100;
    near(set.outlay, 30 * 0.9 + fees);
    near(set.profit, 30 - 30 * 0.9 - fees);
    // A size missing: the figures are for one set.
    assert.equal(fieldYesSet([{ ask: 0.4, size: null, rate: 0, roundUp: false }, { ask: 0.5, size: 9, rate: 0, roundUp: false }])!.sets, null);
  });

  it("fieldLocked shows nothing once the live asks add to a dollar or more", () => {
    const f = findFieldYes([field(["A", "Other"], [0.45, 0.45])]).found[0];
    assert.equal(fieldLocked(f, [{ ask: 0.5, size: 10, rate: 0, roundUp: false }, { ask: 0.5, size: 10, rate: 0, roundUp: false }], "2026-12-02T00:00:00Z", 0), null);
    const row = fieldLocked(f, [{ ask: 0.45, size: 10, rate: 0, roundUp: false }, { ask: 0.45, size: 20, rate: 0, roundUp: false }], "2026-12-02T00:00:00Z", Date.parse("2026-12-02T00:00:00Z"))!;
    assert.equal(row.sets, 10);
    near(row.profit, 1);
    near(row.outlay, 9);
    assert.ok(row.condition);
    assert.equal(row.days, 30);
  });
});

describe("pairLocked", () => {
  const c = findDeadlinePairs([
    bet({ event: "Z by...?", outcome: "December 31", bid: 0.3, ask: 0.31, closesAt: "2026-12-31T00:00:00Z" }),
    bet({ event: "Z by...?", outcome: "March 31, 2027", bid: 0.24, ask: 0.25, closesAt: "2027-03-31T00:00:00Z" }),
  ]).pairs[0];

  it("walks both books with the exchange's fee and reports pairs, outlay and profit", () => {
    const row = pairLocked(c, [{ price: 0.25, size: 100 }, { price: 0.28, size: 100 }], [{ price: 0.7, size: 50 }, { price: 0.72, size: 500 }], { yes: 0, no: 0 }, "2026-12-02T00:00:00Z", Date.parse("2026-12-02T00:00:00Z"))!;
    // 50 at 0.25 + 0.70, then 50 at 0.25 + 0.72; the next pair (0.28 + 0.72) costs a dollar.
    assert.equal(row.sets, 100);
    near(row.outlay, 50 * 0.95 + 50 * 0.97);
    near(row.profit, 100 - (50 * 0.95 + 50 * 0.97));
    assert.equal(row.legs[0].side, "yes");
    assert.equal(row.legs[1].side, "no");
    assert.equal(row.how, "live");
  });

  it("gives nothing when the fees eat the gap", () => {
    assert.equal(pairLocked(c, [{ price: 0.49, size: 100 }], [{ price: 0.5, size: 100 }], { yes: 0.07, no: 0.07 }, "x", 0), null);
  });
});

describe("the regular check's rows and the order of part 1", () => {
  const log = [
    { key: "cross|KX-1|123", kind: "cross", label: "A · Q", url: "k", profit: 4, outlay: 100 },
    { key: "ladder|kalshi|KX-2|KX-3", kind: "ladder", label: "L", url: "l", profit: 2, outlay: 50 },
    { key: "field|polymarket|9", kind: "field", label: "F", url: "f", profit: 9, outlay: 300 },
  ];
  it("keeps a cross pair on both tabs and the others on their own exchange's", () => {
    assert.deepEqual(fromGapLog(log, "2026-12-02T00:00:00Z", {}, "kalshi", 0).map((r) => r.kind), ["cross", "ladder"]);
    assert.deepEqual(fromGapLog(log, "2026-12-02T00:00:00Z", {}, "polymarket", 0).map((r) => r.kind), ["cross", "field-no"]);
    assert.equal(fromGapLog(log, null, {}, undefined, 0).length, 0);
  });
  it("takes the later closing date of the bets in a row", () => {
    const rows = fromGapLog(log, "t", { "kalshi|KX-2": "2026-12-10T00:00:00Z", "kalshi|KX-3": "2026-12-20T00:00:00Z" }, "kalshi", Date.parse("2026-12-02T00:00:00Z"));
    assert.equal(rows[1].closesAt, "2026-12-20T00:00:00Z");
    assert.equal(rows[1].days, 18);
  });
  it("sorts by dollars locked in, keeps a key once preferring the live reading, and sums the headline", () => {
    const rows = fromGapLog(log, "t", {}, undefined, 0);
    const live: LockedRow = { ...rows[1], how: "live", profit: 1 };
    const sorted = sortLocked([...rows, live]);
    // The Polymarket field has no size: last, and in no sum.
    assert.deepEqual(sorted.map((r) => [r.profit, r.noSize === true]), [[4, false], [1, false], [9, true]]);
    assert.deepEqual(lockedHeadline(sorted), { count: 2, profit: 5, outlay: 150, beatCash: 0, cashKnown: 0 });
  });
  it("sets what the outlay would earn in cash until it pays, and counts the sets that beat it", () => {
    const rows = withCash(fromGapLog(log, "t", { "kalshi|KX-1": "2027-12-02T00:00:00Z", "polymarket|123": "2027-12-02T00:00:00Z", "polymarket|9": "2026-12-09T00:00:00Z" }, undefined, Date.parse("2026-12-02T00:00:00Z")), 0.04);
    // $100 for 365 days at 4% a year earns just under $4, so the $4 locked in beats it, barely.
    near(rows[0].cash!, 100 * (Math.pow(1.04, 365 / 365.25) - 1));
    assert.equal(rows[1].cash, null);
    near(rows[2].cash!, 300 * (Math.pow(1.04, 7 / 365.25) - 1));
    const h = lockedHeadline(rows);
    assert.equal(h.cashKnown, 1);
    assert.equal(h.beatCash, 1);
    assert.equal(lockedHeadline(withCash(rows, null)).cashKnown, 0);
  });
});

describe("disagreeRows", () => {
  const gap = (over: Partial<OutsideGap>): OutsideGap => ({ venue: "kalshi", event: "E", outcome: "O", url: "", source: "Fed funds futures", chance: 0.8, bid: 0.6, ask: 0.62, side: "yes", price: 0.62, edge: 0.1, closesAt: null, at: "2026-12-01T00:00:00Z", ...over });
  const tallyOf = (blocks: number) => ({ entries: blocks, blocks, mean: 0.02, se: 0.01, t: 2, won: 0.5, paid: 0.5, fee: 0.01 });
  const source: OutsideSource = { source: "fed-futures", name: "Fed funds futures", marks: 40, open: 2, settled: tallyOf(12), verdict: "filling in", sourceLoss: null, priceLoss: null, scored: 0 };

  it("states both returns and the source's record beside each gap", () => {
    const { rows, total } = disagreeRows([gap({})], [source], undefined);
    assert.equal(total, 1);
    const fee = feeAt("kalshi", 0.62);
    near(rows[0].ifSourceRight, 0.8 / (0.62 + fee) - 1);
    near(rows[0].ifExchangeRight!, 0.61 / (0.62 + fee) - 1);
    near(rows[0].ifWins, (1 - 0.62 - fee) / (0.62 + fee));
    assert.ok(rows[0].ifExchangeRight! < 0);
    assert.deepEqual(rows[0].record, { settled: 12, needed: 100, mean: 0.02, verdict: "filling in" });
  });

  it("flips a 'no' gap to the side bought, filters by tab, and orders by the return if the source is right", () => {
    const no = gap({ side: "no", chance: 0.1, price: 0.4, bid: 0.6, ask: 0.62, venue: "polymarket" });
    const { rows } = disagreeRows([gap({}), no], [source], undefined);
    assert.equal(rows[0].side, "no");
    near(rows[0].sourceChance, 0.9);
    near(rows[0].ifExchangeRight!, 0.39 / (0.4 + feeAt("polymarket", 0.4)) - 1);
    assert.equal(disagreeRows([gap({}), no], [source], "kalshi").rows.length, 1);
    assert.equal(disagreeRows([gap({ source: "Unknown" })], [source], undefined).rows[0].record, null);
  });
});

describe("review: false contradictions that must not appear", () => {
  it("never pairs deadline questions about a state on the day, which can be yes early and no later", () => {
    assert.equal(deadlineOf(bet({ event: "Will Jerome Powell still be Fed chair by June 30, 2026?", outcome: "Yes" })), null);
    assert.equal(deadlineOf(bet({ event: "Will the unemployment rate be above 5% by March 31, 2027?", outcome: "Yes" })), null);
    assert.equal(deadlineOf(bet({ event: "Will NVIDIA be the largest company by December 31, 2026?", outcome: "Yes" })), null);
    const rows = [
      bet({ id: "s1", eventId: "x1", event: "Will Bitcoin be above $150k by March 31, 2027?", outcome: "Yes", bid: 0.3, ask: 0.31 }),
      bet({ id: "s2", eventId: "x2", event: "Will Bitcoin be above $150k by June 30, 2027?", outcome: "Yes", bid: 0.2, ask: 0.21 }),
    ];
    assert.equal(findDeadlinePairs(rows).pairs.length, 0);
    // A thing that happens once is still read.
    assert.ok(deadlineOf(bet({ event: "Will Bitcoin hit $150k by March 31, 2027?", outcome: "Yes" })));
  });

  it("never pairs dates that differ in more than the date, or 'by' against 'before'", () => {
    const rows = [
      bet({ id: "w1", eventId: "y1", event: "Will Russia capture Kostiantynivka by March 31, 2027?", outcome: "Yes", bid: 0.4, ask: 0.41 }),
      bet({ id: "w2", eventId: "y2", event: "Will Russia capture Kramatorsk by June 30, 2027?", outcome: "Yes", bid: 0.2, ask: 0.21 }),
      bet({ id: "w3", eventId: "y3", event: "Will Russia capture Kostiantynivka before June 30, 2027?", outcome: "Yes", bid: 0.2, ask: 0.21 }),
    ];
    assert.equal(findDeadlinePairs(rows).pairs.length, 0);
  });

  it("never mixes 'or more' with 'or greater' on a threshold ladder", () => {
    const rows = [
      bet({ id: "t1", eventId: "z", outcome: "250 points or more", bid: 0.4, ask: 0.41 }),
      bet({ id: "t2", eventId: "z", outcome: "200 points or greater", bid: 0.2, ask: 0.21 }),
    ];
    assert.equal(findThresholdPairs(rows).pairs.length, 0);
  });

  it("re-derives a deadline pair by hand on Kalshi: yes later at 30, no earlier at 1 less a bid of 35, 7% fee rounded up per order", () => {
    const c = findDeadlinePairs([
      bet({ venue: "kalshi", id: "K-MAR", eventId: "K1", event: "Will X happen before Mar 31, 2027?", outcome: "Before Mar 31, 2027", bid: 0.35, ask: 0.36, closesAt: "2027-03-31T00:00:00Z" }),
      bet({ venue: "kalshi", id: "K-JUN", eventId: "K2", event: "Will X happen before Jun 30, 2027?", outcome: "Before Jun 30, 2027", bid: 0.29, ask: 0.3, closesAt: "2027-06-30T00:00:00Z" }),
    ]).pairs[0];
    assert.equal(c.yes.id, "K-JUN");
    assert.equal(c.no.id, "K-MAR");
    const row = pairLocked(c, [{ price: 0.3, size: 100 }], [{ price: 0.65, size: 100 }], { yes: 0.07, no: 0.07 }, "2026-12-02T00:00:00Z", Date.parse("2026-12-02T00:00:00Z"))!;
    // 100 pairs: 30 + 65 = 95 dollars; fees ceil(0.07*0.3*0.7*100)=1.47, ceil(0.07*0.65*0.35*100)=1.60 (1.5925 up); 100 - 98.07 = 1.93.
    near(row.outlay, 98.07, 1e-6);
    near(row.profit, 1.93, 1e-6);
    assert.equal(row.sets, 100);
    assert.match(row.condition ?? "", /same rules/);
  });
});

describe("review: a field is only money when every outcome that can win is in the set", () => {
  it("fieldComplete needs the exchange's whole list, every open outcome in the set, and no outcomes to come", () => {
    const live = [
      { id: "a", state: "open" as const },
      { id: "b", state: "open" as const },
      { id: "other", state: "open" as const, rest: true },
      { id: "gone", state: "no" as const },
    ];
    assert.equal(fieldComplete(["a", "b", "other"], live, false), "complete");
    assert.equal(fieldComplete(["a", "other"], live, false), "missing");
    assert.equal(fieldComplete(["a", "b", "other", "gone"], live, false), "missing");
    assert.equal(fieldComplete(["a", "b", "other"], live, true), "open-ended");
    assert.equal(fieldComplete(["a", "b", "other"], null, false), "unknown");
    // An unnamed placeholder that has not opened can still be named and win.
    assert.equal(fieldComplete(["a", "b", "other"], [...live, { id: "person-q", state: "could" as const }], false), "missing");
  });
});

// dataaudit M2 (2026-12-12): a race to a date can end with nobody winning; "yes" on every outcome is then no lock.
import { fieldMayEndWithNoWinner } from "./mispriced.ts";
import { test as plainTest } from "node:test";
plainTest("a one-winner field that can end with no winner is not a locked set", () => {
  assert.equal(fieldMayEndWithNoWinner("Which AI will be the first to hit 1550 on Text Arena? (Before 2027)"), true);
  assert.equal(fieldMayEndWithNoWinner("Which company reaches a $6T value by December 31?"), true);
  assert.equal(fieldMayEndWithNoWinner("Which company reaches a $6T value by December 31?"), true, "a label such as None of the above can be a name");
  assert.equal(fieldMayEndWithNoWinner("Who will win the 2028 presidential election?"), false);
  assert.equal(fieldMayEndWithNoWinner("Which party wins the House in 2026?"), false);
  const f = { venue: "kalshi", eventId: "KXARENA", event: "Which AI will be the first to hit 1550 on Text Arena? (Before 2027)", url: "u", closesAt: "2027-01-01T00:00:00Z", outcomes: [{ label: "Gemini", ask: 0.25 }, { label: "Other", ask: 0.2 }] } as unknown as Parameters<typeof fieldLocked>[0];
  assert.equal(fieldLocked(f, [{ ask: 0.25, size: 1000, rate: 0, roundUp: false }, { ask: 0.2, size: 1000, rate: 0, roundUp: false }], "2026-12-12T20:32:00Z", Date.parse("2026-12-12T20:32:00Z")), null, "read: locks in $1,106 on $777");
});

// kpm2 (2026-12-30): "locks in $54.36 on $16.64 after fees: 327%" was shown for a film chart, ten titles with no bid.
import { FIELD_RULE, outcomeState, restStated, setFresh, setProven, type OutcomeState } from "./mispriced.ts";
// The field as stored at 07:03 UTC on 2026-12-30, row for row: [ticker's last part, title, ask]; no title had a bid.
const FILMS: Array<[string, string, number]> = [["DRS", "Dr. Seuss' The Grinch", 0.13], ["BAD", "Bad Day", 0.01], ["DAD", "Daddy's Home 2", 0.01], ["EVE", "Ever After: A Cinderella Story", 0.01], ["KRA", "Krampus", 0.01], ["NOB", "Nobody", 0.01], ["REA", "Real Steel", 0.01], ["RIO", "Rio", 0.01], ["RIO2", "Rio 2", 0.01], ["STE", "Steps", 0.01]];
const CHART = "#1 Netflix movie in Mexico · Dec 21 to 27, 2026? (Week of Dec 21 to 27, 2026)";
const field = (event: string, outs: Array<[string, string, number]>) => ({ venue: "kalshi", eventId: "KXNETFLIXMXMOVIE-26DEC27", event, url: "u", closesAt: "2027-01-03T15:00:00Z", outcomes: outs.map(([id, label, ask]) => ({ id, label, ask, feeRate: 0.07 })) });
const lock = (f: ReturnType<typeof field>) => fieldLocked(f as unknown as Parameters<typeof fieldLocked>[0], f.outcomes.map((o) => ({ ask: o.ask, size: 71, rate: 0.07, roundUp: true })), "2026-12-30T05:09:47Z", Date.parse("2026-12-30T05:09:47Z"));
plainTest("the film chart whose list has a film called Nobody is not a set that must pay", () => {
  const got = findFieldYes([field(CHART, FILMS)]);
  assert.equal(got.found.length, 0);
  assert.equal(got.setAside, 1, "counted, not shown");
  // Whatever a title says, its rules only name the film: the set is not whole even with every title trading.
  const rules = (title: string) => ({ rules_primary: `If ${title} is the #1 film on Netflix in Mexico for the week of Dec 21 to 27, 2026, then the market resolves to Yes.` });
  assert.equal(fieldComplete(FILMS.map((f) => f[0]), FILMS.map(([id, title]) => ({ id, state: "open", rest: restStated("kalshi", rules(title)) })), false), "no catch-all");
  assert.equal(lock(field(CHART, [...FILMS, ["OTH", "Other", 0.3]]))?.rule, FIELD_RULE, "a set that is shown says which rule made it");
});
plainTest("an outcome covers everyone not named only when the exchange says so, not by its label", () => {
  const k = (rules_primary: string) => restStated("kalshi", { yes_sub_title: "Other", rules_primary });
  assert.equal(k("If a candidate not listed wins the election, then the market resolves to Yes."), true);
  assert.equal(k("If someone other than those named above wins, then the market resolves to Yes."), true);
  assert.equal(k("If none of the listed teams wins, then the market resolves to Yes."), true);
  assert.equal(k("If Other is the #1 film, then the market resolves to Yes."), false, "a film can be called Other");
  assert.equal(k("If a person not listed wins, then the market resolves to No."), false);
  assert.equal(k("If Alice wins, the market resolves to Yes. Candidates not listed may be added later."), false);
  assert.equal(k("If anyone other than Alice wins, then the market resolves to Yes."), false, "leaves out only Alice");
  assert.equal(restStated("polymarket", { groupItemTitle: "Other" }), false);
  assert.equal(restStated("polymarket", { groupItemTitle: "Other", negRiskOther: true }), true);
  for (const label of ["Nobody", "None", "Draw", "Tie", "No one"]) assert.equal(findFieldYes([field("Who?", [["A", "A", 0.2], ["X", label, 0.2]])]).found.length, 0, label);
});
plainTest("only a stored final No means an outcome cannot win", () => {
  const k = (status: string, result = "") => outcomeState("kalshi", { status, result });
  assert.deepEqual([k("active"), k("closed"), k("determined"), k("inactive"), k("initialized"), k("disputed", "no"), k("a new word")], ["open", "could", "could", "could", "could", "could", "could"]);
  assert.deepEqual([k("determined", "no"), k("finalized", "no"), k("finalized", "yes"), k("finalized", "")], ["no", "no", "yes", "could"]);
  const p = (m: Record<string, unknown>) => outcomeState("polymarket", m);
  assert.deepEqual([p({}), p({ active: false }), p({ closed: true }), p({ closed: true, outcomePrices: '["0", "1"]' }), p({ closed: true, outcomePrices: '["1", "0"]' }), p({ closed: true, outcomePrices: '["0.5", "0.5"]' })], ["open", "could", "could", "no", "yes", "could"]);
  const rest: Array<{ id: string; state: OutcomeState; rest?: boolean }> = [{ id: "a", state: "open" }, { id: "other", state: "open", rest: true }];
  const whole = (state: OutcomeState) => fieldComplete(["a", "other"], [...rest, { id: "x", state }], false);
  assert.equal(whole("yes"), "decided", "one has already won: no set at all");
  assert.equal(whole("could"), "missing", "closed and waiting, or paused");
  assert.equal(whole("no"), "complete");
  assert.equal(fieldComplete(["a", "x"], [{ id: "a", state: "open" }, { id: "x", state: "could" }], false), "missing", "a leg that is not trading cannot be bought");
});
plainTest("a kept set is judged again when it is read: by the rule that made it, and by its age", () => {
  assert.equal(setProven({ kind: "field-yes", title: "Who wins?" }), false, "kept before the rule");
  assert.equal(setProven({ kind: "field-yes", title: "Who wins?", rule: FIELD_RULE }), true);
  assert.equal(setProven({ kind: "field-yes", title: "Who will be first before 2027?", rule: FIELD_RULE }), false);
  assert.equal(setProven({ kind: "ladder", title: "CPI" }), true);
  const now = Date.parse("2026-12-30T07:02:00Z");
  assert.equal(setFresh("2026-12-30T05:09:47.418Z", now), false, "it was served 112 minutes after its check");
  assert.equal(setFresh("2026-12-30T06:20:00Z", now), true);
  assert.equal(setFresh("2026-12-30 06:20", now), true, "UTC without its zone");
  assert.equal(setFresh("", now), false);
});

import { restCovers, restGaps, type NamedOutcome } from "./mispriced.ts";
// The four wordings read on the live site at 09:01 UTC on 2026-12-30; the named outcomes' own rules are made up.
const CFP = "wins the 2026-27 College Football National Championship";
const conf = (names: string[], clause = CFP): NamedOutcome[] => names.map((n) => ({ id: n, label: n, rule: `If a team from the ${n} ${clause}, then the market resolves to Yes.` }));
const covers = (rule: string, listed: NamedOutcome[], ours = [...listed.map((o) => o.id), "OTHER"]) => {
  const rest = { id: "OTHER", label: "Other", rule };
  return restCovers(rest, [...listed, rest], ours);
};
plainTest("a conference catch-all covers the rest only when each conference it names is in the set and settles on the same title", () => {
  const four = ["Big Ten", "SEC", "ACC", "Big 12"];
  const rule = `If an Independent or a team from any conference other than the Big Ten, SEC, ACC, and Big 12 ${CFP}, then the market resolves to Yes.`;
  assert.equal(covers(rule, conf(four)), true);
  assert.equal(covers(rule, conf([...four, "American"])), true, "one more in the set leaves nobody out");
  assert.equal(covers(rule, conf(["Big Ten", "SEC", "ACC"])), false, "the Big 12 is named and not listed");
  assert.equal(covers(rule, conf(four), ["Big Ten", "SEC", "ACC", "OTHER"]), false, "listed by the exchange, not in the set");
  assert.equal(covers(rule, conf(four), four), false, "the catch-all itself is not in the set");
  assert.equal(covers(rule.replace("an Independent or ", ""), conf(four)), false, "a team of no conference would win nothing");
  assert.equal(covers(rule.replace("to Yes", "to No"), conf(four)), false);
  assert.equal(covers(rule, [...conf(["Big Ten", "SEC", "ACC"]), ...conf(["Big 12"], "wins the 2026-27 Big 12 Championship")]), false, "another title");
  assert.equal(covers(rule, [...conf(["Big Ten", "SEC", "ACC"]), ...conf(["Big 12"], `${CFP} by 10 or more points`)]), false, "the same title and a condition more");
  assert.equal(covers(rule.replace(", and Big 12", ", Big 12, and any conference without a title game"), conf(four)), false);
});
plainTest("any team outside the named conferences, the same way", () => {
  const D1 = "wins the DI men's college basketball national championship in the 2026-27 season";
  const five = ["Big East", "Big Ten", "Big 12", "ACC", "SEC"];
  const rule = `If any men's basketball team outside the Big East, Big Ten, Big 12, ACC, and SEC ${D1}, then the market resolves to Yes.`;
  assert.equal(covers(rule, conf(five, D1)), true);
  assert.equal(covers(rule.replace("men's", "men\u2019s"), conf(five, D1)), true, "a curly apostrophe");
  assert.equal(covers(rule, conf(five.slice(1), D1)), false);
  assert.equal(covers(rule, conf(five, D1.replace("men's", "women's"))), false);
  assert.equal(covers(rule.replace("any men's basketball team outside", "a men's basketball team ranked outside"), conf(five, D1)), false);
  assert.equal(covers(rule.replace("If any", "If the top seed loses and any"), conf(five, D1)), false);
});
plainTest("a refusal names what the set lacks: an outcome not there, one with no stored rule, one on other words (kpm4)", () => {
  const rule = `If any team outside the Big East, SEC and ACC ${CFP}, then the market resolves to Yes.`;
  const why = (listed: NamedOutcome[]) => restGaps({ id: "OTHER", label: "Other", rule }, listed, [...listed.map((o) => o.id), "OTHER"]);
  const [east, sec, acc] = conf(["Big East", "SEC", "ACC"]);
  assert.deepEqual(why([east, sec, acc]), []);
  assert.deepEqual(why([{ ...east, rule: "" }, sec]), ["Big East: no rule stored", "acc: not an outcome of the set"]);
  assert.deepEqual(why([east, sec, ...conf(["ACC"], "wins the ACC Championship")]), ["ACC: settles on other words"]);
  assert.equal(restGaps({ id: "OTHER", label: "Other", rule: "If Other wins, then the market resolves to Yes." }, [east], ["Big East", "OTHER"]), null);
});
plainTest("none of the people named in this event: every one listed must be in the set, for the same act by the same date", () => {
  const act = "impeached by the U.S. House of Representatives after Issuance and before Jan 1, 2028 (ET)";
  const who = (name: string, a = act): NamedOutcome => ({ id: name, label: name, rule: `If ${name} is the first official ${a}, then the market resolves to Yes.` });
  const rule = `If none of the officials named in this event is ${act}, then the market resolves to Yes.`;
  assert.equal(covers(rule, [who("A"), who("B")]), true);
  assert.equal(covers(rule, [who("A"), who("B")], ["A", "OTHER"]), false, "B is named in the event and not in the set");
  assert.equal(covers(rule, [who("A"), who("B", act.replace("2028", "2027"))]), false, "B by an earlier date: between the two dates nothing pays");
  assert.equal(covers(rule, [who("A"), who("B", act.replace("impeached", "convicted"))]), false);
  assert.equal(covers(rule, [who("A"), { ...who("B"), rule: who("B").rule.replace("is the first official", "is not") }]), false, "B pays when it does not happen");
  assert.equal(covers(rule, [who("A"), { ...who("B"), rule: who("C").rule }]), false, "B's rule speaks of someone else");
  assert.equal(covers(rule, []), false);
  assert.equal(covers(rule.replace("named in this event", "in the cabinet"), [who("A")]), false);
  assert.equal(covers(rule.replace("none", "one"), [who("A")]), false);
});
plainTest("a name is still not a promise", () => {
  const rule = "If a model by Other is the first to hit 1550 on Text Arena before Jan 1, 2027, then the market resolves to Yes.";
  assert.equal(covers(rule, [{ id: "X", label: "X", rule: rule.replace("Other", "X") }]), false);
  assert.equal(restStated("kalshi", { rules_primary: rule }), false);
});
