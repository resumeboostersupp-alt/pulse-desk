// kpm1 (2026-12-30): a price says its own age, and two exchanges are compared only while both prices are recent.
//   node --experimental-strip-types --test src/lib/quote-age.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { MAX_COMPARE_AGE_MIN, legAges, notCompared, oldestRead, quoteMinutes, tooOldToCompare } from "./quote-age.ts";
import { VERDICT_RULE } from "./bet-verdict.ts";
import { buildCards, compareVenues, currentCard, gapCurrent, opportunities, type CardBet, type Opportunity } from "./bet-value.ts";

const NOW = Date.parse("2026-12-30T05:00:00Z");
const ago = (min: number) => new Date(NOW - min * 60000).toISOString();
const row = (o: Partial<CardBet> & { id: string }): CardBet => ({
  venue: "kalshi", eventId: "NOM", event: "Nominee", outcome: "", category: "Politics", price: 0.3, bid: 0.29, ask: 0.31, bidSize: null, askSize: null, volumeDay: 1000, openInterest: null, changeDay: null, changeHour: null,
  closesAt: new Date(NOW + 9e8).toISOString(), listedAt: null, url: "https://x/ev", settles: "", feeRate: null, matchKey: "", exclusive: true, seenAt: ago(1), otherName: "", ...o,
});
/** The live case: the leading outcome was read 82 minutes ago, another outcome of the event just now; the other exchange a minute ago. */
const live = (kalshiAge: number, polyAge = 1) => [
  row({ id: "K1", outcome: "Alice", price: 0.55, bid: 0.54, ask: 0.55, matchKey: "alice", seenAt: ago(kalshiAge) }),
  row({ id: "K2", outcome: "Bob", price: 0.4, bid: 0.39, ask: 0.41, seenAt: ago(0) }),
  row({ id: "P1", venue: "polymarket", eventId: "p", outcome: "Alice", price: 0.6, bid: 0.6, ask: 0.61, matchKey: "alice", feeRate: 0, seenAt: ago(polyAge) }),
  row({ id: "P2", venue: "polymarket", eventId: "p", outcome: "Robert", price: 0.4, bid: 0.39, ask: 0.41, feeRate: 0, seenAt: ago(0) }),
];
const opts = (venue: "kalshi" | "polymarket" | "both") => ({ venue, matched: new Set(["alice"]), cells: [], rules: [], locks: [], now: NOW });

test("the limit is the verdicts' own", () => {
  assert.equal(MAX_COMPARE_AGE_MIN, VERDICT_RULE.maxQuoteAgeMin);
});

test("one outcome read just now, the shown one 82 minutes ago: the row says 82 minutes", () => {
  const [card] = buildCards(live(82), opts("kalshi"));
  assert.equal(card.pick?.label, "Alice");
  assert.equal(card.seenAt, ago(82));
  assert.equal(card.pick?.seenAt, ago(82));
  assert.equal(card.pick?.there?.seenAt, ago(1));
});

test("with no pick to show, the card is as old as the oldest price it lists", () => {
  const rows = [row({ id: "A", outcome: "A", price: 0.03, seenAt: ago(70) }), row({ id: "B", outcome: "B", price: 0.02, seenAt: ago(0) })];
  const [card] = buildCards(rows, opts("kalshi"));
  assert.equal(card.pick, null);
  assert.equal(card.seenAt, ago(70));
});

test("neither exchange is cheaper, and no gap is money on the table, while a price is over 45 minutes old; both ages are said", () => {
  const [old] = buildCards(live(82), opts("kalshi"));
  const v = compareVenues(old.pick, "kalshi", NOW);
  assert.equal(v.state, "old");
  assert.equal(v.state === "old" && notCompared(v.legs, NOW), "Not compared: Kalshi's price is 82 min old, Polymarket's 1 min old.");
  const shown = currentCard(old, NOW);
  assert.deepEqual(shown.money, []);
  assert.equal(shown.aged.length, 1);
  assert.equal(shown.aged[0].checkedAt, ago(82), "a gap is as old as its older price");
  // The same prices, both recent.
  const [fresh] = buildCards(live(10), opts("kalshi"));
  const f = compareVenues(fresh.pick, "kalshi", NOW);
  assert.equal(f.state === "cheaper" && f.venue, "kalshi");
  assert.equal(currentCard(fresh, NOW).money.length, 1);
  // A board kept while fresh and drawn later.
  assert.equal(compareVenues(fresh.pick, "kalshi", NOW + 40 * 60000).state, "old");
  assert.equal(currentCard(fresh, NOW + 40 * 60000).money.length, 0);
  // The age of the other exchange's price counts the same, from its own tab too.
  const [poly] = buildCards(live(82), opts("polymarket"));
  assert.equal(compareVenues(poly.pick, "polymarket", NOW).state, "old");
});

test("Today's opportunities list a cross-exchange gap only between recent prices, and hand back the ones left out", () => {
  const run = (k: number, p: number) => {
    const agedGaps: Opportunity[] = [];
    const list = opportunities({ rows: live(k, p), matched: new Set(["alice"]), cells: [], locks: [], hourAgo: new Map(), venue: "both", now: NOW, agedGaps }).filter((o) => o.kind === "cross gap");
    return { list, agedGaps };
  };
  assert.equal(run(10, 20).list.length, 1);
  assert.equal(run(10, 20).list[0].at, ago(20), "the older of the two");
  for (const [k, p] of [[82, 1], [1, 82]]) {
    assert.equal(run(k, p).list.length, 0);
    assert.equal(run(k, p).agedGaps.length, 1);
  }
});

test("an old gap does not lift its event above busier ones", () => {
  const busy = row({ id: "Z", eventId: "BUSY", event: "Busy", exclusive: false, volumeDay: 9e6 });
  assert.equal(buildCards([...live(82), busy], opts("kalshi"))[0].eventId, "BUSY");
  // kpm5: a recent gap lifts its event only when the rule check accepts the pair as one bet.
  assert.equal(buildCards([...live(10), busy], { ...opts("kalshi"), checkOf: () => ({ same: true, words: "Same bet." }) })[0].eventId, "NOM");
  assert.equal(buildCards([...live(10), busy], opts("kalshi"))[0].eventId, "BUSY");
});

test("ages: the edge of the limit, unknown times, the list's zone-less stamps, wording", () => {
  const legs = (a: string | null, b: string | null) => [{ venue: "kalshi", at: a }, { venue: "polymarket", at: b }];
  assert.equal(tooOldToCompare(legs(ago(45), ago(0)), NOW), false);
  assert.equal(tooOldToCompare(legs(ago(45.1), ago(0)), NOW), true);
  assert.equal(tooOldToCompare(legs(null, ago(0)), NOW), true);
  assert.equal(notCompared(legs(ago(3), ago(4)), NOW), null);
  assert.equal(notCompared(legs(ago(2), ago(300)), NOW), "Not compared: Polymarket's price is 5 h old, Kalshi's 2 min old.");
  assert.equal(legAges(legs(null, ago(0)), NOW), "Kalshi's price has no known age, Polymarket's under a minute old");
  assert.equal(quoteMinutes("2026-12-30 04:00", NOW), 60);
  assert.equal(oldestRead([ago(3), null, ago(9), ago(1)]), ago(9));
  assert.equal(oldestRead([null]), null);
  assert.equal(gapCurrent({ kind: "cross gap" }, NOW), false, "a board kept before the times were stored");
  assert.equal(gapCurrent({ kind: "lock-in set" }, NOW), true, "the regular check's sets carry their own time");
});

test("the pages use the rule, and the registered records do not", () => {
  const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
  const v = read("../components/bet-value.tsx");
  assert.match(v, /const cards = \(board\?\.cards \?\? \[\]\)\.map\(\(c\) => currentCard\(c, nowMs\)\);/);
  assert.match(v, /betsLead\(opps\)/);
  assert.match(read("../components/bet-board.tsx"), /notCompared\(pairLegs\(row, row\.other\), Date\.now\(\)\)/);
  assert.match(read("../components/bet-mismatch.tsx"), /notCompared\(crossLegs\(c\), Date\.now\(\)\)/);
  assert.match(read("./bets-board.server.ts"), /const seenAt = oldestRead\(/);
  for (const f of ["./bet-verdict.ts", "./bet-verdict-job.server.ts", "./best-bets.ts", "./best-bets-record.ts", "./bets-strategy.ts", "./bets6.ts"]) assert.doesNotMatch(read(f), /quote-age/, `${f} keeps its own registered rule`);
});

test("a set that earns less than Treasury bills is not money on the table: it does not lead, is not first, and the page's first sentence says so", async () => {
  const { buildCards, lockWorth, moneyFor, opportunities, worthMore } = await import("./bet-value.ts");
  const { betsLead } = await import("./tab-leads.ts");
  const now = Date.UTC(2026, 11, 30, 5, 30);
  const lock = (title: string, profit: number, outlay: number, days: number | null, cash: number | null) => ({ kind: "field-yes", venue: "kalshi", title, legs: [{ event: title, url: "" }], profit, outlay, days, cash, checkedAt: "2026-12-30T05:20:00Z", url: "" });
  const slow = lock("Slow", 452, 87_638, 740, 7_000);
  const quick = lock("Quick", 30, 1_000, 10, 1.1);
  const unknown = lock("Unknown", 5, 100, null, null);
  assert.deepEqual([slow, quick, unknown].map((l) => lockWorth(l).beatsBills), [false, true, null]);
  const bet = (event: string, volumeDay: number) => ({ venue: "kalshi" as const, id: event, eventId: event, event, outcome: "Yes", category: "Politics", price: 0.5, bid: 0.49, ask: 0.51, bidSize: 100, askSize: 100, volumeDay, openInterest: 0, changeDay: null, changeHour: null, closesAt: "2027-03-01T00:00:00Z", listedAt: null, url: "", settles: "", feeRate: null, matchKey: "", exclusive: false, seenAt: "2026-12-30T05:20:00Z", otherName: "" });
  const rows = [bet("Slow", 100), bet("Quick", 50), bet("Busy", 90_000)];
  const cards = buildCards(rows as never, { venue: "kalshi", matched: new Set(), cells: [], rules: [], locks: [slow, quick], now });
  assert.deepEqual(cards.map((c) => c.eventId), ["Quick", "Busy", "Slow"], "only the set worth taking moves its event up");
  assert.equal(moneyFor({ venue: "kalshi", title: "Slow", url: "", seenAt: null }, [], [], [slow]).some(worthMore), false);
  const list = (locks: unknown[]) => opportunities({ rows: [], matched: new Set(), cells: [], locks: locks as never, hourAgo: new Map(), venue: "kalshi", now });
  assert.deepEqual(list([slow, unknown, quick]).map((o) => o.title), ["Quick", "Unknown", "Slow"]);
  assert.match(betsLead(list([slow])), /^No set of prices beat Treasury bills at the last check: 1 set would lock in money after fees, but the same dollars earn more in bills by the time it pays\./);
  assert.match(betsLead(list([slow, quick])), /locked in money after fees at the last check: Quick\./);
});

test("the page's first line says live prices are being asked for only on the sub-tab that asks for them", () => {
  const page = readFileSync(new URL("../components/bets.tsx", import.meta.url), "utf8");
  assert.match(page, /if \(!questionsLive\) return;\s+const now = await fetchLive/, "nothing is asked until Questions has been open");
  const line = page.slice(page.indexOf("const liveLine"), page.indexOf("const allLive"));
  assert.equal(line.split("questionsLive").length - 1, 2, "both waiting lines depend on it");
  assert.match(line, /Live ones are asked for in Questions\./);
});
