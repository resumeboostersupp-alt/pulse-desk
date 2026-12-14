import assert from "node:assert/strict";
import { test } from "node:test";
import { impliedMiddle, matchFields, nameKey, polyFieldOutcomes, spellingTwin, withCursor, type Field } from "./odds.ts";

test("the middle of a ladder is where the price crosses 50%", () => {
  const middle = impliedMiddle([{ strike: 2.8, p: 0.95 }, { strike: 3.0, p: 0.7 }, { strike: 3.2, p: 0.3 }, { strike: 3.4, p: 0.05 }])!;
  assert.ok(Math.abs(middle - 3.1) < 1e-9, String(middle));
  assert.equal(impliedMiddle([{ strike: 1, p: 0.9 }, { strike: 2, p: 0.8 }]), null);
  // Order in does not matter.
  assert.ok(Math.abs(impliedMiddle([{ strike: 3.2, p: 0.3 }, { strike: 3.0, p: 0.7 }])! - 3.1) < 1e-9);
});

test("names match across accents, case and titles", () => {
  assert.equal(nameKey("Pedro Sánchez"), nameKey("pedro sanchez"));
  assert.equal(nameKey("Gov. Gavin Newsom"), nameKey("Gavin Newsom"));
  assert.notEqual(nameKey("Gavin Newsom"), nameKey("Gavin Newsome"));
});

const field = (venue: Field["venue"], id: string, names: Array<[string, number]>, title = "Next Prime Minister of Atlantis"): Field => ({ venue, id, title, volume: 0, closes: null, outcomes: names.map(([name, p]) => ({ name, p })) });

test("two events are paired only when they share at least three names", () => {
  const k = [field("Kalshi", "k1", [["Ann Lee", 0.4], ["Bo Cruz", 0.3], ["Cy Diaz", 0.2], ["Other", 0.1]])];
  const p = [
    field("Polymarket", "p1", [["Ann Lee", 0.5], ["Bo Cruz", 0.25], ["Di Park", 0.1], ["Other", 0.1]]),
    field("Polymarket", "p2", [["ann lee", 0.45], ["Bo Cruz", 0.28], ["Cý Díaz", 0.2]]),
  ];
  const matches = matchFields(k, p);
  assert.equal(matches.length, 1);
  assert.equal(matches[0].poly.id, "p2");
  assert.deepEqual(matches[0].shared.map((s) => s.name), ["ann lee", "Bo Cruz", "Cý Díaz"]);
  assert.ok(Math.abs(matches[0].shared[0].gap - (0.4 - 0.45)) < 1e-9);
});

test("yes, no and catch-all rows never count as a shared name", () => {
  const k = [field("Kalshi", "k1", [["Yes", 0.5], ["No", 0.5], ["Other", 0.1]])];
  const p = [field("Polymarket", "p1", [["Yes", 0.4], ["No", 0.6], ["Other", 0.2]])];
  assert.equal(matchFields(k, p).length, 0);
});

test("the same names under different contests are not paired", () => {
  const names: Array<[string, number]> = [["Ann Lee", 0.4], ["Bo Cruz", 0.3], ["Cy Diaz", 0.2]];
  const chair = [field("Kalshi", "k1", names, "Who will be the next DNC Chair?")];
  const nominee = [field("Polymarket", "p1", names, "Democratic Presidential Nominee 2028")];
  assert.equal(matchFields(chair, nominee).length, 0);
  const leader = [field("Polymarket", "p2", names, "DNC leadership vote")];
  assert.equal(matchFields(chair, leader).length, 0, "one shared word is not enough");
  assert.equal(matchFields(chair, [field("Polymarket", "p4", names, "DNC Chair election winner")]).length, 1, "the same contest in other words is paired");
  assert.equal(matchFields([field("Kalshi", "k3", names, "Who will succeed Netanyahu as Prime Minister of Israel?")], [field("Polymarket", "p3", names, "Prime Minister of Israel after the next election?")]).length, 1);
});

test("an event is used in one pairing only", () => {
  const names: Array<[string, number]> = [["Ann Lee", 0.4], ["Bo Cruz", 0.3], ["Cy Diaz", 0.2]];
  const matches = matchFields([field("Kalshi", "k1", names), field("Kalshi", "k2", names)], [field("Polymarket", "p1", names)]);
  assert.equal(matches.length, 1);
});

test("M7: Kalshi's place in the list is passed encoded", () => {
  assert.equal(withCursor("/events?limit=200", "ab+c/d=="), "/events?limit=200&cursor=ab%2Bc%2Fd%3D%3D");
  assert.equal(withCursor("/events", "x"), "/events?cursor=x");
  assert.equal(withCursor("/events?limit=200", ""), "/events?limit=200");
  assert.equal(withCursor("/events?limit=200", null), "/events?limit=200");
});

test("the same person spelled one letter apart on the two venues is paired; a different surname is not (2026-12-07)", () => {
  const k = [field("Kalshi", "k1", [["Gadi Eisenkot", 0.94], ["Avigdor Lieberman", 0.03], ["Israel Katz", 0.03], ["Yair Lapid", 0.01]], "Who will succeed Netanyahu as Prime Minister of Israel?")];
  const p = [field("Polymarket", "p1", [["Gadi Eizenkot", 0.92], ["Avigdor Lieberman", 0.01], ["Israel Katz", 0.004], ["Yair Lapid", 0.004]], "Prime Minister of Israel after the next election?")];
  const m = matchFields(k, p);
  assert.equal(m.length, 1);
  const gadi = m[0].shared.find((s) => s.name === "Gadi Eizenkot");
  assert.ok(gadi, "the one-letter spelling is paired");
  assert.equal(gadi.kalshi, 0.94);
  assert.equal(spellingTwin("ann lee", ["ann lea"]), null, "a short surname is never stretched");
  assert.equal(spellingTwin("john smith", ["jane smith"]), null, "a different first name is a different person");
  assert.equal(spellingTwin("mark kellys", ["mark kelly", "mark kellyx"]), null, "two near names: neither is taken");
});

// debug2 (2026-12-13): live, Politics "On both exchanges" paired Kalshi's "Who will run for the Democratic
// presidential nomination in 2028?" with Polymarket's "Presidential Election Winner 2028" (Ro Khanna 94% against 1%)
// because that pair shared the most names, and so left Kalshi's own election-winner event to pair with "Who will
// announce Presidential run before 2028?" (J.B. Pritzker 3% against 94%). Both false pairs led the page.
test("debug2: the closest titles pair first, and two questions priced far apart on most shared names are not one", () => {
  const many: Array<[string, number]> = [["Ro Khanna", 0.01], ["Rahm Emanuel", 0.01], ["Pete Buttigieg", 0.05], ["Andy Beshear", 0.02], ["Josh Shapiro", 0.03]];
  const runK = field("Kalshi", "run", [["Ro Khanna", 0.94], ["Rahm Emanuel", 0.92], ["Pete Buttigieg", 0.95], ["Andy Beshear", 0.92], ["Josh Shapiro", 0.91]], "Who will run for the Democratic presidential nomination in 2028? (For the 2028 election)");
  const winK = field("Kalshi", "win", [["Ro Khanna", 0.01], ["Rahm Emanuel", 0.01], ["Pete Buttigieg", 0.05], ["J.B. Pritzker", 0.03]], "2028 U.S. Presidential Election winner? (In 2028)");
  const winP = field("Polymarket", "pwin", [...many, ["J.B. Pritzker", 0.02]], "Presidential Election Winner 2028");
  const announceP = field("Polymarket", "pann", [["J.B. Pritzker", 0.94], ["Ro Khanna", 0.92], ["Rahm Emanuel", 0.9], ["Pete Buttigieg", 0.92]], "Who will announce Presidential run before 2028?");
  const matches = matchFields([runK, winK], [winP, announceP]);
  const pairs = matches.map((m) => `${m.kalshi.id}~${m.poly.id}`).sort();
  assert.deepEqual(pairs, ["run~pann", "win~pwin"]);
  // The same names on two questions with different horizons, priced tens of points apart, are not one question.
  const pardonK = field("Kalshi", "pk", [["Howard Lutnick", 0.68], ["Jensen Huang", 0.61], ["Elon Musk", 0.5], ["Steve Bannon", 0.38]], "Who will Trump pardon? (Before Jan 21, 2029)");
  const pardonP = field("Polymarket", "pp", [["Howard Lutnick", 0.01], ["Jensen Huang", 0.03], ["Elon Musk", 0.01], ["Steve Bannon", 0.03]], "Who will Trump pardon before 2027?");
  assert.equal(matchFields([pardonK], [pardonP]).length, 0);
});

test("dataaudit2 W1: an inactive Polymarket placeholder never prices a name (RFK Jr. read 49% against 0.35%)", () => {
  // Gamma, 2026-12-13, "Republican Presidential Nominee 2028": two markets named Robert F. Kennedy Jr.
  const markets = [
    { groupItemTitle: "J.D. Vance", outcomePrices: '["0.3415", "0.6585"]', bestBid: 0.341, bestAsk: 0.342, lastTradePrice: 0.342, closed: false, active: true, volumeNum: 17979454 },
    { groupItemTitle: "Robert F. Kennedy Jr.", outcomePrices: '["0.0035", "0.9965"]', bestBid: 0.003, bestAsk: 0.004, lastTradePrice: 0.003, closed: false, active: true, volumeNum: 17244310 },
    { groupItemTitle: "Robert F. Kennedy Jr.", outcomePrices: '["0.49", "0.51"]', bestAsk: 0.98, closed: false, active: false },
    { groupItemTitle: "Wide book", outcomePrices: '["0.5", "0.5"]', bestBid: 0.01, bestAsk: 0.9, lastTradePrice: 0.04, closed: false, active: true, volumeNum: 10 },
    { groupItemTitle: "Nobody traded", outcomePrices: '["0.5", "0.5"]', bestBid: 0.01, bestAsk: 0.99, closed: false, active: true },
  ];
  const out = polyFieldOutcomes(markets);
  const rfk = out.filter((o) => o.name === "Robert F. Kennedy Jr.");
  assert.equal(rfk.length, 1, "one row per name");
  assert.ok(Math.abs(rfk[0].p - 0.0035) < 1e-9, `RFK reads the live book's mid, not 49% (got ${rfk[0].p})`);
  assert.ok(Math.abs(out.find((o) => o.name === "J.D. Vance")!.p - 0.3415) < 1e-9);
  // A wide book falls back to the last trade held inside the quote, never to the listing's placeholder 0.5.
  assert.ok(Math.abs(out.find((o) => o.name === "Wide book")!.p - 0.04) < 1e-9);
  assert.equal(out.find((o) => o.name === "Nobody traded"), undefined, "no trade and a wide book: no price");
});

// charts-d (audit-bets-sports-weather 3.3): the whole Economy ladder as one cumulative chance curve.
test("ladderCurve: rungs sorted by strike, chances clamped to the ladder's own order, the middle on the curve", async () => {
  const { ladderCurve } = await import("./odds.ts");
  const c = ladderCurve([[3.2, 0.3], [2.8, 0.95], [3.4, 0.05], [3.0, 0.7], [3.1, 0.72]])!;
  assert.deepEqual(c.points.map((p) => p[0]), [2.8, 3.0, 3.1, 3.2, 3.4]);
  // A rung priced above the one below it (3.1 at 72 after 3.0 at 70) cannot be: "above 3.1" is the narrower bet. It is
  // drawn at the lower rung's chance and counted, not hidden.
  assert.deepEqual(c.points.map((p) => p[1]), [0.95, 0.7, 0.7, 0.3, 0.05]);
  assert.equal(c.crossed, 1);
  assert.ok(c.middle != null && c.middle > 3.1 && c.middle < 3.2);
  assert.equal(ladderCurve([[1, 0.5], [2, 0.4]]), null, "fewer than 3 rungs: no curve");
  assert.equal(ladderCurve([[1, 0.9], [2, Number.NaN], [3, 0.2]]), null);
});
