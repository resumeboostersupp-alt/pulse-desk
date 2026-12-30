// The decision page's rules (bet-value.ts) on made-up rows: bands, fees, the record, both forward tests' judging, the
// market's pick, the site's pick (passed tests only), money on the table, the cards and the opportunities board.
//   node --experimental-strip-types --test src/lib/bet-value.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  TEST_A,
  TEST_C,
  bandOf,
  bhPass,
  buildCards,
  compareVenues,
  driftScore,
  feePerShare,
  fieldCoverage,
  groupedMean,
  marketPick,
  partialField,
  moneyFor,
  opportunities,
  otherIndex,
  pAbove,
  recordCells,
  recordFor,
  sidesOf,
  sitePick,
  testA,
  testC,
  type CardBet,
  type GradedMark,
  type LateRow,
  type RecordCell,
} from "./bet-value.ts";

const NOW = Date.parse("2026-12-08T20:00:00Z");
const JUDGED = Date.parse("2027-07-01T00:00:00Z");
const close = (h: number) => new Date(NOW + h * 3600000).toISOString();
const near = (a: number, b: number, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);

function bet(o: Partial<CardBet> & { id: string }): CardBet {
  return {
    venue: "kalshi",
    eventId: "EV",
    event: "Event",
    outcome: "",
    category: "Sports",
    price: 0.5,
    bid: 0.49,
    ask: 0.51,
    bidSize: null,
    askSize: null,
    volumeDay: 1000,
    openInterest: null,
    changeDay: null,
    changeHour: null,
    closesAt: close(48),
    listedAt: null,
    url: "https://x/ev",
    settles: "",
    feeRate: null,
    matchKey: "",
    exclusive: false,
    seenAt: "2026-12-08T19:30:00Z",
    otherName: "",
    ...o,
  };
}

test("price bands: half-open, the last closed at 98¢, nothing outside 2 to 98", () => {
  assert.equal(bandOf(0.019), -1);
  assert.equal(bandOf(0.02), 0);
  assert.equal(bandOf(0.0999), 0);
  assert.equal(bandOf(0.1), 1);
  assert.equal(bandOf(0.5), 3);
  assert.equal(bandOf(0.98), 5);
  assert.equal(bandOf(0.981), -1);
  assert.equal(bandOf(null), -1);
});

test("fees: Kalshi per contract on a 100-contract order (rounded up per order), Polymarket at the listed rate or the 5% ceiling", () => {
  near(feePerShare("kalshi", 0.5, null), 0.0175); // ceil(0.07 x 100 x .25 x 100) = 175 cents / 100 contracts
  near(feePerShare("kalshi", 0.94, null), 0.004); // 39.48 cents rounds up to 40 cents on the order
  near(feePerShare("polymarket", 0.5, 0), 0);
  near(feePerShare("polymarket", 0.5, 0.02), 0.005);
  near(feePerShare("polymarket", 0.5, null), 0.0125, 1e-12);
  assert.equal(feePerShare("kalshi", 1, null), 0);
});

test("grouped standard error: one question's outcomes are one draw; unique questions give the ordinary standard error", () => {
  const xs = [1, 0, 1, 1, 0].map((v, i) => ({ v, q: `q${i}` }));
  const g = groupedMean(xs);
  const mean = 0.6;
  const sd = Math.sqrt(xs.reduce((s, x) => s + (x.v - mean) ** 2, 0) / 4);
  near(g.se, sd / Math.sqrt(5), 1e-12);
  // Two outcomes of one question that settle together: the same mean, fewer groups.
  assert.equal(groupedMean([{ v: 1, q: "a" }, { v: 0, q: "a" }, { v: 1, q: "b" }]).groups, 2);
});

test("multiple testing: Benjamini-Hochberg and the normal tail", () => {
  near(pAbove(0), 0.5, 1e-6);
  near(pAbove(1.96), 0.025, 2e-4);
  assert.deepEqual(bhPass([0.001, 0.2, 0.03, 0.04], 0.05), [true, false, false, false]);
  assert.deepEqual(bhPass([0.001, 0.01, 0.02, 0.04], 0.05), [true, true, true, true]);
});

test("a settled bet's two sides: Yes at the ask, No at one less the bid, each after its fee", () => {
  const s = sidesOf({ venue: "kalshi", price: 0.7, bid: 0.69, ask: 0.71, feeRate: null, yes: true });
  const yes = s.find((x) => x.side === "yes")!;
  const no = s.find((x) => x.side === "no")!;
  near(yes.cost, 0.71);
  near(yes.result, 1 - 0.71 - feePerShare("kalshi", 0.71, null));
  near(no.price, 0.3, 1e-12);
  near(no.cost, 0.31, 1e-12);
  assert.equal(no.won, false);
  near(no.result, -0.31 - feePerShare("kalshi", 0.31, null), 1e-12);
});

function marks(n: number, o: { venue?: string; subject?: GradedMark["subject"]; price: number; winEvery: number; day?: (i: number) => string; close?: (i: number) => string; spread?: number }): GradedMark[] {
  const sp = o.spread ?? 0.01;
  return Array.from({ length: n }, (_, i) => ({
    venue: o.venue ?? "kalshi",
    id: `${o.subject ?? "Sports"}-${o.price}-${i}`,
    question: `q-${o.subject ?? "Sports"}-${o.price}-${i}`,
    subject: o.subject ?? "Sports",
    day: o.day ? o.day(i) : "2026-11-20",
    closesAt: o.close ? o.close(i) : "2026-11-25T00:00:00Z",
    price: o.price,
    bid: o.price - sp,
    ask: o.price + sp,
    feeRate: null,
    yes: i % o.winEvery !== 0,
  }));
}

test("our record: a band that won about as often as priced is 'even' after fees; a band that won far more 'beat'; too few is 'too few'", () => {
  // Priced 70: won 4 in 5 (80%) over 200 -> beats 71¢ + fee.
  const strong = marks(200, { price: 0.7, winEvery: 5 });
  // Priced 60 on Politics: won half the time -> short of 61¢ plus the fee.
  const fair = marks(200, { subject: "Politics", price: 0.6, winEvery: 2 });
  const cells = recordCells([...strong, ...fair, ...marks(10, { subject: "Weather", price: 0.8, winEvery: 2 })]);
  const s = cells.find((c) => c.subject === "Sports" && c.band === bandOf(0.7))!;
  assert.equal(s.n, 200);
  near(s.won, 0.8, 1e-12);
  assert.equal(s.verdict, "beat");
  assert.ok(s.wonLo < 0.8 && s.wonHi > 0.8);
  near(s.paid, 0.71 + feePerShare("kalshi", 0.71, null));
  // The No sides of the same bets sit in the 25-50 band, as long shots that lost more than priced.
  assert.equal(cells.find((c) => c.subject === "Sports" && c.band === bandOf(0.3))!.verdict, "short");
  assert.equal(cells.find((c) => c.subject === "Weather" && c.band === bandOf(0.8))!.verdict, "too few");
  assert.equal(cells.find((c) => c.subject === "Politics" && c.band === bandOf(0.6))!.verdict, "short");
  // A cell with too few falls back to every subject on the exchange, and says it was pooled.
  const w = recordFor(cells, "kalshi", "Weather", 0.8)!;
  assert.equal(w.pooled, true);
  assert.equal(w.cell.subject, "All");
  assert.equal(recordFor(cells, "kalshi", "Sports", 0.7)!.pooled, false);
  assert.equal(recordFor(cells, "kalshi", "Sports", 0.99), null);
});

test("test (a): marks before its start day are not read, nothing is judged before 2027-06-30, and a strong cell passes only then", () => {
  // Spread over five months, losers in every month.
  const days = (i: number) => `2027-0${1 + Math.floor(i / 80)}-10`;
  const closes = (i: number) => `2027-0${1 + Math.floor(i / 80)}-20T00:00:00Z`;
  const strong = marks(400, { price: 0.7, winEvery: 5, day: days, close: closes });
  const before = testA(strong, NOW);
  assert.equal(before.state, "collecting");
  assert.equal(before.passed.length, 0, "never a pick before the judge date");
  const after = testA(strong, JUDGED);
  assert.equal(after.state, "passed");
  assert.ok(after.passed.some((c) => c.venue === "kalshi" && c.subject === "Sports" && c.band === bandOf(0.7)));
  assert.ok(after.passed.every((c) => c.mean > 0 && c.early.t >= 2 && c.late.t >= 2 && c.bh));
  // The same marks written before 2026-12-09 are left out entirely.
  const old = testA(marks(400, { price: 0.7, winEvery: 5 }), JUDGED);
  assert.equal(old.questions, 0);
  assert.equal(old.state, "too few to tell");
  // Bets closing after 2027-06-15 wait for a later reading.
  assert.equal(testA(marks(400, { price: 0.7, winEvery: 5, day: () => "2027-06-01", close: () => "2027-06-20T00:00:00Z" }), JUDGED).questions, 0);
  assert.equal(TEST_A.minPerHalf, 60);
});

function late(n: number, o: { venue?: string; entry: number; exitBid: number; exitAsk: number; spread?: number }): LateRow[] {
  const sp = o.spread ?? 0.01;
  return Array.from({ length: n }, (_, i) => ({ venue: o.venue ?? "kalshi", id: `L${i}`, question: `E${i}`, subject: "Sports", entryAt: new Date(NOW + i * 60000).toISOString(), entryPrice: o.entry, entryBid: o.entry - sp, entryAsk: o.entry + sp, entryRate: null, exitAt: new Date(NOW + 86400000).toISOString(), exitBid: o.exitBid + (i % 2 ? 0.02 : -0.02), exitAsk: o.exitAsk + (i % 2 ? 0.02 : -0.02), exitRate: null }));
}

test("test (c): the favourite bought at the entry ask and sold at the exit bid, both fees paid; No side read from the Yes quote", () => {
  const yes = driftScore({ venue: "kalshi", id: "a", question: "a", subject: "Sports", entryAt: "x", entryPrice: 0.7, entryBid: 0.69, entryAsk: 0.71, entryRate: null, exitAt: "y", exitBid: 0.8, exitAsk: 0.81, exitRate: null })!;
  near(yes.result, 0.8 - 0.71 - feePerShare("kalshi", 0.71, null) - feePerShare("kalshi", 0.8, null));
  assert.equal(yes.favourite, "yes");
  const no = driftScore({ venue: "polymarket", id: "b", question: "b", subject: "Politics", entryAt: "x", entryPrice: 0.3, entryBid: 0.29, entryAsk: 0.31, entryRate: 0, exitAt: "y", exitBid: 0.2, exitAsk: 0.22, exitRate: 0 })!;
  assert.equal(no.favourite, "no");
  near(no.buy, 0.71, 1e-12);
  near(no.sell, 0.78, 1e-12);
  near(no.result, 0.07, 1e-12);
  // Out of the 55-95 range, or no exit quote: not scored.
  assert.equal(driftScore({ venue: "kalshi", id: "c", question: "c", subject: "Sports", entryAt: "x", entryPrice: 0.52, entryBid: 0.51, entryAsk: 0.53, entryRate: null, exitAt: null, exitBid: 0.9, exitAsk: 0.91, exitRate: null }), null);
  assert.equal(driftScore({ venue: "kalshi", id: "d", question: "d", subject: "Sports", entryAt: "x", entryPrice: 0.7, entryBid: 0.69, entryAsk: 0.71, entryRate: null, exitAt: null, exitBid: null, exitAsk: null, exitRate: null }), null);
  // graderfix 2026-12-09: an exit read with a side missing is no exit price. Before, the first of these scored as
  // selling a 70-cent favourite for nothing (-0.71 and the fee).
  const base = { venue: "kalshi", id: "e", question: "e", subject: "Sports" as const, entryAt: "x", entryPrice: 0.7, entryBid: 0.69, entryAsk: 0.71, entryRate: null, exitAt: "y", exitRate: null };
  assert.equal(driftScore({ ...base, exitBid: 0, exitAsk: 0.99 }), null, "no bid");
  assert.equal(driftScore({ ...base, exitBid: 0.98, exitAsk: 1 }), null, "no ask");
  assert.equal(driftScore({ ...base, exitBid: null, exitAsk: 0.5 }), null);
  assert.equal(driftScore({ ...base, exitBid: 0.6, exitAsk: 0.5 }), null, "crossed");
  assert.ok(driftScore({ ...base, exitBid: 0.01, exitAsk: 0.02 })!.result < -0.6, "a real collapse with a bid is still a real loss");
  const mixed = testC([{ ...base, exitBid: 0, exitAsk: 0.99 }, { ...base, id: "f", question: "f", exitBid: 0.8, exitAsk: 0.81 }, { ...base, id: "g", question: "g", exitAt: null, exitBid: null, exitAsk: null }], NOW);
  assert.equal(mixed.withExit, 1);
  assert.match(mixed.line, /3 bets entered a day before their close, 1 with a two-sided quote 1 to 4 hours before it \(1 more had a read with no bid or no ask then: no exit price, not scored\)/);
  const rows = late(800, { entry: 0.7, exitBid: 0.85, exitAsk: 0.86 });
  assert.equal(testC(rows, NOW).state, "collecting");
  const judged = testC(rows, JUDGED);
  assert.equal(judged.state, "passed");
  assert.deepEqual(judged.passed.map((v) => v.venue), ["kalshi"]);
  assert.equal(testC(late(800, { entry: 0.7, exitBid: 0.7, exitAsk: 0.71 }), JUDGED).state, "did not pass");
  assert.equal(TEST_C.minPerHalf, 300);
});

test("the market's pick: a field's front-runner, a single bet's likelier side, a named side, the busiest line of a ladder", () => {
  const none = () => null;
  const field = [bet({ id: "A", outcome: "Alice", price: 0.55, bid: 0.54, ask: 0.56, exclusive: true }), bet({ id: "B", outcome: "Bob", price: 0.4, exclusive: true })];
  const p = marketPick(field, true, none)!;
  assert.equal(p.label, "Alice");
  assert.equal(p.side, "yes");
  near(p.breakEven!, 0.56 + feePerShare("kalshi", 0.56, null));
  const single = marketPick([bet({ id: "S", event: "Will it rain?", outcome: "Will it rain?", price: 0.2, bid: 0.19, ask: 0.21 })], false, none)!;
  assert.equal(single.label, "No");
  assert.equal(single.line, null);
  near(single.chance, 0.8, 1e-12);
  near(single.ask!, 0.81, 1e-12);
  // Kalshi's single questions name their one outcome "Yes": the pick reads "No", not "No" on the line "Yes".
  const yesOnly = marketPick([bet({ id: "Y", event: "Government shutdown?", outcome: "Yes", price: 0.28, bid: 0.27, ask: 0.28 })], false, none)!;
  assert.equal(yesOnly.label, "No");
  assert.equal(yesOnly.line, null);
  const named = marketPick([bet({ id: "G", outcome: "Lakers", otherName: "Celtics", price: 0.35, bid: 0.34, ask: 0.36, venue: "polymarket", feeRate: 0 })], false, none)!;
  assert.equal(named.label, "Celtics");
  near(named.fee!, 0);
  const ladder = marketPick([bet({ id: "L1", outcome: "Above 40", price: 0.9, volumeDay: 10 }), bet({ id: "L2", outcome: "Above 50", price: 0.3, bid: 0.29, ask: 0.31, volumeDay: 5000 })], false, none)!;
  assert.equal(ladder.label, "No");
  assert.equal(ladder.line, "Above 50");
});

test("the best price across the two exchanges, after each one's fee", () => {
  const k = bet({ id: "K", outcome: "Yes", event: "Fed cuts?", price: 0.7, bid: 0.69, ask: 0.72, matchKey: "fed" });
  const p = bet({ id: "P", venue: "polymarket", outcome: "Yes", event: "Fed cuts?", price: 0.69, bid: 0.68, ask: 0.7, matchKey: "fed", feeRate: 0 });
  const other = otherIndex([k, p], new Set(["fed"]));
  const pick = marketPick([k], false, other)!;
  const v = compareVenues(pick, "kalshi", NOW);
  assert.equal(v.state === "cheaper" && v.venue, "polymarket");
  near(pick.there!.cost, 0.7);
  near(pick.breakEven!, 0.72 + feePerShare("kalshi", 0.72, null));
});

test("the site's pick: none without a passed test; a passed band cell or drift names a side and the edge", () => {
  const card = { venue: "kalshi" as const, subject: "Sports" as const, title: "Game", closesAt: close(24), exclusive: false, pick: { label: "Yes", line: null, side: "yes" as const, marketId: "x", chance: 0.7, ask: 0.71, fee: 0.01, breakEven: 0.72, there: null }, outcomes: [] };
  assert.deepEqual(sitePick(card, [], NOW), { state: "none" });
  const band = sitePick(card, [{ kind: "band", testId: TEST_A.id, venue: "kalshi", subject: "Sports", band: bandOf(0.7), edge: 0.03 }], NOW);
  assert.equal(band.state, "pick");
  assert.equal(band.state === "pick" && band.edge, 0.03);
  // Another subject's cell, or another exchange's, names nothing here.
  assert.deepEqual(sitePick(card, [{ kind: "band", testId: TEST_A.id, venue: "kalshi", subject: "Politics", band: bandOf(0.7), edge: 0.03 }], NOW), { state: "none" });
  assert.equal(sitePick(card, [{ kind: "drift", testId: TEST_C.id, venue: "kalshi", edge: 0.02 }], NOW).state, "pick");
  assert.equal(sitePick({ ...card, closesAt: close(60) }, [{ kind: "drift", testId: TEST_C.id, venue: "kalshi", edge: 0.02 }], NOW).state, "none");
  assert.equal(sitePick(card, [{ kind: "model", testId: "m", matches: (c) => c.subject === "Sports", note: "n" }], NOW).state, "model");
});

test("money on the table: kept lock-in sets naming this event, cross gaps after fees, Yes+No under $1 after fees", () => {
  const rows = [bet({ id: "X", outcome: "Crossed", event: "Q", bid: 0.6, ask: 0.5, price: 0.55 }), bet({ id: "Y", outcome: "Normal", event: "Q" })];
  const outs = rows.map((r) => ({ id: r.id, label: r.outcome, price: r.price, bid: r.bid, ask: r.ask, volumeDay: 0, changeDay: null, changeHour: null, other: r.id === "Y" ? { venue: "polymarket", id: "P", bid: 0.6, ask: 0.61, price: 0.6, feeRate: 0, url: "u", seenAt: null, afterFees: 0.06 } : null }));
  const items = moneyFor({ venue: "kalshi", title: "Q", url: "u", seenAt: "t" }, rows, outs, [
    { kind: "field-yes", venue: "kalshi", title: "Q", legs: [{ event: "Q", url: "u" }], profit: 3.2, outlay: 90, checkedAt: "c", url: "u" },
    { kind: "field-yes", venue: "kalshi", title: "Other", legs: [{ event: "Other", url: "u" }], profit: 9, outlay: 90, checkedAt: "c", url: "u" },
  ]);
  assert.deepEqual(items.map((i) => i.kind), ["lock-in set", "yes+no under $1", "cross gap"]);
  near(items[1].profit, 1 - (0.5 + feePerShare("kalshi", 0.5, null) + 0.4 + feePerShare("kalshi", 0.4, null)), 1e-12);
});

test("cards: one per event, a matched Kalshi event stands for the pair on 'both', money first then volume, closed events left out", () => {
  const rows = [
    bet({ id: "K1", eventId: "FED", event: "Fed cuts?", outcome: "Yes", matchKey: "fed", volumeDay: 100 }),
    bet({ id: "P1", venue: "polymarket", eventId: "pfed", event: "Fed cuts?", outcome: "Yes", matchKey: "fed", volumeDay: 5000, feeRate: 0 }),
    bet({ id: "G1", eventId: "GAME", event: "Lakers vs Celtics", outcome: "Lakers", exclusive: true, price: 0.6, volumeDay: 9000 }),
    bet({ id: "G2", eventId: "GAME", event: "Lakers vs Celtics", outcome: "Celtics", exclusive: true, price: 0.4, volumeDay: 9000 }),
    bet({ id: "OLD", eventId: "OLD", event: "Closed", closesAt: close(-1) }),
  ];
  const matched = new Set(["fed"]);
  const both = buildCards(rows, { venue: "both", matched, cells: [], rules: [], locks: [], now: NOW });
  assert.deepEqual(both.map((c) => c.key), ["kalshi|GAME", "kalshi|FED"]);
  const game = both[0];
  assert.equal(game.pick?.label, "Lakers");
  assert.equal(game.outcomeCount, 2);
  assert.deepEqual(game.site, { state: "none" });
  const fed = both[1];
  assert.equal(fed.onBoth, true);
  assert.equal(fed.outcomes[0].other?.venue, "polymarket");
  const poly = buildCards(rows, { venue: "polymarket", matched, cells: [], rules: [], locks: [], now: NOW });
  assert.deepEqual(poly.map((c) => c.key), ["polymarket|pfed"]);
  const withLock = buildCards(rows, { venue: "kalshi", matched, cells: [], rules: [], locks: [{ check: { same: true, words: "Same bet." }, kind: "cross", venue: "both", title: "Fed", legs: [{ event: "Fed cuts?", url: "" }], profit: 1, outlay: 50, checkedAt: "c", url: "" }], now: NOW });
  assert.equal(withLock[0].key, "kalshi|FED", "money on the table first");
});

test("today's opportunities: lock-ins, cross gaps, bands that beat the price, the hour's moves, closing near even", () => {
  const rows = [
    bet({ id: "K", event: "Fed", outcome: "Yes", eventId: "F", price: 0.7, bid: 0.69, ask: 0.7, matchKey: "fed", volumeDay: 10000 }),
    bet({ id: "P", venue: "polymarket", event: "Fed", outcome: "Yes", eventId: "PF", price: 0.8, bid: 0.79, ask: 0.81, matchKey: "fed", volumeDay: 10000, feeRate: 0 }),
    bet({ id: "M", event: "Mover", eventId: "M", price: 0.6, bid: 0.59, ask: 0.61, volumeDay: 5000 }),
    bet({ id: "E", event: "Even", eventId: "E", price: 0.5, closesAt: close(5), volumeDay: 5000 }),
  ];
  const cells = recordCells(marks(200, { price: 0.7, winEvery: 5 }));
  const opp = opportunities({ rows, matched: new Set(["fed"]), cells, locks: [{ kind: "field-yes", venue: "kalshi", title: "Set", legs: [], profit: 2, outlay: 40, checkedAt: "c", url: "" }], hourAgo: new Map([["kalshi|M", 0.5]]), venue: "both", now: NOW });
  const kinds = new Set(opp.map((o) => o.kind));
  for (const k of ["lock-in set", "cross gap", "beat the price", "moved in the hour", "closing near even"]) assert.ok(kinds.has(k as never), `missing ${k}`);
  const moved = opp.find((o) => o.kind === "moved in the hour")!;
  assert.match(moved.detail, /\+10 points/);
  assert.match(opp.find((o) => o.kind === "beat the price")!.detail, /not a tested edge/);
  // One exchange's tab keeps its own and the pairs.
  assert.ok(opportunities({ rows, matched: new Set(["fed"]), cells, locks: [], hourAgo: new Map(), venue: "polymarket", now: NOW }).every((o) => o.venue === "polymarket" || o.venue === "both"));
});

// dataaudit W3, M2, M3 (2026-12-12).
import { PAIR_GAP_CEILING, pairGapShown, provenLocks, utcStamp } from "./bet-value.ts";
test("a zone-less stored time is read as UTC, not as the reader's local time", () => {
  assert.equal(utcStamp("2026-12-12 20:32"), "2026-12-12T20:32:00Z");
  assert.equal(utcStamp("2026-12-12T20:32:10"), "2026-12-12T20:32:10Z");
  assert.equal(utcStamp("2026-12-12T20:32:10Z"), "2026-12-12T20:32:10Z");
  assert.equal(utcStamp("2026-12-12T15:32:10-05:00"), "2026-12-12T15:32:10-05:00");
  assert.equal(utcStamp(null), "");
  assert.equal(new Date(Date.parse(utcStamp("2026-12-12 20:32"))).toLocaleString("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" }), "3:32 PM", "was shown as 8:32 PM ET");
});
test("a set that pays only if one of its listed outcomes happens is not called a lock", () => {
  const kept = [
    { kind: "field-yes", venue: "polymarket", title: "Which will be first on Text Arena before 2027?", legs: [], profit: 1106, outlay: 777, checkedAt: "2026-12-12 20:32", url: "" },
    { kind: "cross", venue: "both", title: "Fed", legs: [], profit: 1, outlay: 50, checkedAt: "2026-12-12 20:32", url: "" },
    { kind: "ladder", venue: "kalshi", title: "CPI", legs: [], profit: 2, outlay: 80, checkedAt: "2026-12-12T20:32:00Z", url: "" },
  ];
  const shown = provenLocks([...kept, { kind: "field-yes", venue: "kalshi", title: "Who will win the 2028 election?", legs: [], labels: ["A", "B", "Other"], rule: 2, profit: 3, outlay: 90, checkedAt: "c", url: "" }]);
  assert.deepEqual(shown.map((l) => l.kind), ["cross", "ladder", "field-yes"], "a field that must have a winner stays");
  assert.equal(shown[0].checkedAt, "2026-12-12T20:32:00Z");
});
test("a pair is held back when one book has no bid or the gap is too wide to be one bet priced twice", () => {
  // Victoria third place: Kalshi bid 0, ask 15c; Polymarket 96c bid. Read "+79.7c a pair".
  assert.equal(pairGapShown({ venue: "kalshi", bid: 0, ask: 0.15, feeRate: null }, { venue: "polymarket", bid: 0.96, ask: 0.97, feeRate: null }), null);
  assert.equal(pairGapShown({ venue: "kalshi", bid: null, ask: 0.15, feeRate: null }, { venue: "polymarket", bid: 0.96, ask: 0.97, feeRate: null }), null);
  assert.equal(pairGapShown({ venue: "kalshi", bid: 0.14, ask: 0.15, feeRate: null }, { venue: "polymarket", bid: 0.96, ask: 0.97, feeRate: null }), null, "past the ceiling");
  const g = pairGapShown({ venue: "kalshi", bid: 0.44, ask: 0.45, feeRate: null }, { venue: "polymarket", bid: 0.52, ask: 0.53, feeRate: 0 });
  assert.ok(g != null && g > 0 && g <= PAIR_GAP_CEILING, "an ordinary gap still shows");
});

// Patch B, M3: a pair is also held back when a listing has closed or has not traded in a day.
test("a pair with a closed or untraded listing is held back", () => {
  const now = Date.parse("2026-12-12T20:00:00Z");
  const k = { venue: "kalshi", bid: 0.44, ask: 0.45, feeRate: null, closesAt: "2027-01-01T00:00:00Z", volumeDay: 900 };
  const p = { venue: "polymarket", bid: 0.52, ask: 0.53, feeRate: 0, closesAt: "2027-01-01T00:00:00Z", volumeDay: 5000 };
  assert.ok((pairGapShown(k, p, now) as number) > 0);
  assert.equal(pairGapShown(k, { ...p, closesAt: "2026-11-28T00:00:00Z" }, now), null, "the event is over");
  assert.equal(pairGapShown({ ...k, volumeDay: 0 }, p, now), null, "no trade in a day");
  assert.ok((pairGapShown({ ...k, volumeDay: undefined }, { ...p, closesAt: null }, now) as number) > 0, "unknown is not held back");
});

test("the market's pick: none from a field of which only a part is stored (data audit M4)", () => {
  const none = () => null;
  // Kalshi stored two outcomes of a baseball field adding to 5%: the top one is not the market's favourite.
  const part = [bet({ id: "N", outcome: "Nationals", price: 0.03, bid: 0.02, ask: 0.04, exclusive: true }), bet({ id: "O", outcome: "Orioles", price: 0.02, exclusive: true })];
  assert.equal(marketPick(part, true, none), null);
  near(partialField(part)!, 0.05, 1e-12);
  // One stored outcome of a race (Gemini 24%): "No on Gemini 76%" is not the question's pick either.
  const one = [bet({ id: "G", event: "Which AI will be first?", outcome: "Gemini", price: 0.24, bid: 0.23, ask: 0.25, exclusive: true })];
  assert.equal(marketPick(one, false, none), null);
  // A whole field and a plain yes-or-no question are untouched.
  const whole = [bet({ id: "A", outcome: "Alice", price: 0.55, exclusive: true }), bet({ id: "B", outcome: "Bob", price: 0.4, exclusive: true })];
  assert.equal(partialField(whole), null);
  assert.equal(marketPick(whole, true, none)!.label, "Alice");
  assert.equal(partialField([bet({ id: "S", outcome: "Yes", price: 0.1 })]), null);
  // dataaudit2 M1 (debug2 C1): one rule for a partial field, the cards' 85% (FIELD_WHOLE). A field stored to 70% named a
  // pick inside marketPick (its own rule was 50%) while the card said the list was partial.
  const seventy = [bet({ id: "A", outcome: "Alice", price: 0.4, exclusive: true }), bet({ id: "B", outcome: "Bob", price: 0.3, exclusive: true })];
  near(partialField(seventy)!, 0.7, 1e-12);
  assert.equal(marketPick(seventy, true, none), null);
});

test("M4: a one-winner question whose stored outcomes are only part of it names no market's pick", () => {
  // "Market's pick: Nationals 3.0%" from stored outcomes totalling 5%; "No on Gemini 76%" from one stored outcome.
  const rows = [
    bet({ id: "N1", eventId: "WS", event: "World Series winner", outcome: "Nationals", exclusive: true, price: 0.03 }),
    bet({ id: "N2", eventId: "WS", event: "World Series winner", outcome: "Rockies", exclusive: true, price: 0.02 }),
    bet({ id: "AI", eventId: "ARENA", event: "First AI to 1550 on Text Arena?", outcome: "Gemini", exclusive: true, price: 0.24, bid: 0.23, ask: 0.25 }),
    bet({ id: "G1", eventId: "GAME", event: "Lakers vs Celtics", outcome: "Lakers", exclusive: true, price: 0.6 }),
    bet({ id: "G2", eventId: "GAME", event: "Lakers vs Celtics", outcome: "Celtics", exclusive: true, price: 0.38 }),
  ];
  const cards = buildCards(rows, { venue: "kalshi", matched: new Set(), cells: [], rules: [], locks: [], now: NOW });
  const by = (k: string) => cards.find((c) => c.key === k)!;
  assert.equal(by("kalshi|WS").pick, null);
  assert.match(by("kalshi|WS").partial!.line, /Only 2 of this question's outcomes are stored, totalling 5%/);
  assert.equal(by("kalshi|ARENA").pick, null);
  assert.equal(by("kalshi|ARENA").partial?.n, 1);
  assert.equal(by("kalshi|GAME").pick?.label, "Lakers");
  assert.equal(by("kalshi|GAME").partial, null);
  assert.equal(fieldCoverage([{ price: 0.5, exclusive: false }]), null);
  assert.equal(fieldCoverage([{ price: 0.6, exclusive: true }, { price: 0.25, exclusive: true }])?.whole, true);
});

test("betsread: a Kalshi game played on an earlier New York day goes after every event still to be decided (debug2 B3)", () => {
  // NOW is 3 PM on 8 December in New York: the 7 December game is played, the 8 December one is today.
  const rows = [
    bet({ id: "P-A", eventId: "KXNBAGAME-26DEC07LALBOS", event: "Lakers vs Celtics (Dec 7)", outcome: "Lakers", exclusive: true, price: 0.99, volumeDay: 900000, closesAt: "2026-12-10T03:00:00Z" }),
    bet({ id: "P-B", eventId: "KXNBAGAME-26DEC07LALBOS", event: "Lakers vs Celtics (Dec 7)", outcome: "Celtics", exclusive: true, price: 0.01, volumeDay: 900000, closesAt: "2026-12-10T03:00:00Z" }),
    bet({ id: "T-A", eventId: "KXNBAGAME-26DEC08NYKMIA", event: "Knicks vs Heat (Dec 8)", outcome: "Knicks", exclusive: true, price: 0.5, volumeDay: 1000, closesAt: "2026-12-11T03:00:00Z" }),
    bet({ id: "D", eventId: "KXFEDDECISION-26DEC09", event: "Fed decision", outcome: "Hold", volumeDay: 10, closesAt: "2026-12-09T19:00:00Z" }),
  ];
  const cards = buildCards(rows, { venue: "kalshi", matched: new Set(), cells: [], rules: [], locks: [], now: NOW });
  assert.deepEqual(cards.map((c) => c.eventId), ["KXNBAGAME-26DEC08NYKMIA", "KXFEDDECISION-26DEC09", "KXNBAGAME-26DEC07LALBOS"]);
});

test("betsread: a Polymarket game's side markets keep their kind beside the team (was 'Pelicans, Pelicans, Over')", () => {
  const p = (id: string, event: string, outcome: string, price: number, volumeDay: number) => bet({ id, venue: "polymarket", eventId: "1477090", event, outcome, price, volumeDay, feeRate: 0 });
  const rows = [
    p("m1", "Pelicans vs. Kings", "Pelicans", 0.635, 500),
    p("m2", "Pelicans vs. Kings: Spread: Pelicans (-1.5)", "Pelicans", 0.525, 400),
    p("m3", "Pelicans vs. Kings: O/U 228.5", "Over", 0.515, 300),
  ];
  const [card] = buildCards(rows, { venue: "polymarket", matched: new Set(), cells: [], rules: [], locks: [], now: NOW });
  assert.equal(card.title, "Pelicans vs. Kings");
  assert.deepEqual(card.outcomes.map((o) => o.label), ["Pelicans", "Pelicans (Spread: Pelicans (-1.5))", "Over (O/U 228.5)"]);
});

test("luckyBeats: how many read cells would beat the price by luck alone (models8 H4)", async () => {
  const { luckyBeats } = await import("./bet-value.ts");
  const cell = (venue: string, verdict: RecordCell["verdict"]) => ({ venue, subject: "All", band: 0, n: 40, questions: 40, won: 0, wonLo: 0, wonHi: 0, price: 0, paid: 0, result: 0, resultLo: 0, resultHi: 0, verdict, from: null, to: null }) as RecordCell;
  const cells = [...Array.from({ length: 78 }, () => cell("kalshi", "even")), cell("kalshi", "beat"), cell("kalshi", "beat"), cell("kalshi", "too few"), cell("polymarket", "beat")];
  assert.deepEqual(luckyBeats(cells, "kalshi"), { read: 80, beat: 2, byLuck: 2 });
  assert.deepEqual(luckyBeats(cells, "both"), { read: 81, beat: 3, byLuck: 2 });
  assert.deepEqual(luckyBeats([], "kalshi"), { read: 0, beat: 0, byLuck: 0 });
});
