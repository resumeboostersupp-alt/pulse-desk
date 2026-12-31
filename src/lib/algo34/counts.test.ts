// algo34: the rule of the count, by hand, and its figures against the entry's own words. No network, no database.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { controlsFor, COUNTS_ID, daysNeeded, decide, groupOf, kindOf, KINDS, laterOf, moveOf, RULE, safeUntil, spreadOf, type Bet, type Quoted } from "./counts.ts";
import { pooled, type Answer } from "./pool.ts";

const H = 3600_000, T = Date.parse("2027-01-20T15:00:00Z"), iso = (t: number) => new Date(t).toISOString();
const bet = (o: Partial<Bet> = {}): Bet => ({ venue: "kalshi", id: "KXPRES-28-A", subject: "Politics", closesAt: iso(T + 900 * H), ...o });

test("the code's figures are the entry's", () => {
  const e = (JSON.parse(readFileSync(new URL("../../../research/register.json", import.meta.url), "utf8")) as { entries: Array<Record<string, unknown> & { id: string }> }).entries.find((x) => x.id === COUNTS_ID)!;
  assert.deepEqual(Object.keys(e.kinds as object), KINDS.map((k) => k.kind));
  assert.match(String(e.oneMeasure), /nearest to 24 hours, from 22 to 26.*nearest to 60 minutes, from 45 to 90/);
  assert.match(String(e.control), /Up to 5 bets.*within 5 cents.*between half and double.*at most 10 cents apart.*45 minutes before to 10 minutes after/);
  assert.match(JSON.stringify(e.theCut), /at least 30 hours before the close.*at least one hour before the close/);
  assert.match(String(e.decision), /14 days since its first row, from 2027-01-14 on and by 2027-02-28.*last 7 full days.*at most 183.*under 30 measured control groups.*under 70 in 100/);
  assert.match(String(e.effect), /^2 cents/);
  assert.deepEqual([RULE.controls, RULE.within, RULE.spread, RULE.apartTimes, RULE.before / 60_000, RULE.after / 60_000, RULE.weatherBefore / H, RULE.closeBefore / H, RULE.effect, RULE.mostDays, RULE.groups], [5, 0.05, 0.1, 2, 45, 10, 30, 1, 2, 183, 30]);
  for (const [cases, by] of Object.entries((e.power as { daysNeeded: Record<string, Record<string, number>> }).daysNeeded)) for (const [k, days] of Object.entries(by)) {
    const [, sd, effect] = /of (\d+) cents, looking for (\d)/.exec(k)!;
    assert.ok(Math.abs(daysNeeded(parseInt(cases), Number(sd) * Math.sqrt(1.2), Number(effect))! - days) <= 1, `${cases} ${k}`);
  }
});

test("which rows the question fits: a bet of two legs does not, and an unnamed kind is told apart", () => {
  const k = (what: string, kind: string) => kindOf({ what, kind });
  assert.deepEqual([k("buy", "fair"), k("buy", "own"), k("buy", "cross"), k("buy", "ladder"), k("buy", "history")], ["fair", "own", "pair", "pair", null]);
  assert.deepEqual([k("lean", "best-outside-view"), k("lean", "best-lock-in"), k("lean", "best-price-saving"), k("lean", "best-divergence")], ["leans", "pair", "pair", "leans"]);
  assert.deepEqual([k("card", "nhl-winner-live"), k("card", "coin-day"), k("card", "nba-total"), k("card", "line-winner"), k("card", "nfl2-winner")], ["hockey", "coins", "nba", "lines", null]);
});

test("the cut: no price from the start of a game on, none near a close, none once the exchange says it is over", () => {
  const later = (b: Bet, hours: number, wait: "hour" | "day" = "day") => laterOf(b, [T + hours * H], T, wait);
  assert.deepEqual(later(bet(), 24), { at: T + 24 * H });
  assert.deepEqual([later(bet(), 21.9), later(bet(), 26.1)], [{ none: true }, { none: true }]);
  // A game with a known start: a price one minute before it counts, one at the start or after it never does.
  const game = (start: number) => bet({ venue: "polymarket", id: "88", subject: "Sports", stated: [iso(start)], closesAt: iso(T + 90 * H) });
  assert.deepEqual(later(game(T + 24 * H + 60_000), 24), { at: T + 24 * H });
  assert.deepEqual([later(game(T + 24 * H), 24), later(game(T + 23 * H), 24)], [{ none: true }, { none: true }]);
  assert.deepEqual(later(game(T + 3 * H), 24), { cut: "ends too soon" });
  assert.deepEqual(later(game(T + 3 * H), 1, "hour"), { at: T + H });
  assert.deepEqual(later(game(T - H), 1, "hour"), { cut: "ends too soon" }, "shown during the game");
  assert.deepEqual(later(bet({ id: "KXNHLGAME-27JAN21BOSNYR-BOS", subject: "Sports", stated: [iso(T + 3 * H)] }), 24), { cut: "start not known" }, "a start that does not fit the ticker's day");
  // Only the day is known: nothing from its first minute in New York on. Not even the day: nothing at all.
  assert.equal(safeUntil(bet({ id: "KXNHLGAME-27JAN21BOSNYR-BOS", subject: "Sports" })).until, Date.parse("2027-01-21T05:00:00Z"));
  assert.deepEqual(later(bet({ venue: "polymarket", id: "77", subject: "Sports" }), 24), { cut: "start not known" });
  assert.deepEqual(later(bet({ subject: "Sports" }), 24), { cut: "start not known" }, "a season's winner has no start either");
  // By the close.
  assert.deepEqual([later(bet({ closesAt: iso(T + 24.9 * H) }), 24), later(bet({ closesAt: iso(T + 25.1 * H) }), 24)], [{ none: true }, { at: T + 24 * H }]);
  assert.deepEqual(later(bet({ closesAt: iso(T + 10 * H) }), 24), { cut: "ends too soon" });
  assert.deepEqual(later(bet({ subject: "Weather", closesAt: iso(T + 50 * H) }), 24), { cut: "ends too soon" });
  assert.deepEqual([later(bet({ closesAt: null }), 24), later(bet({ subject: null }), 24)], [{ cut: "no close known" }, { cut: "kind of bet not known" }]);
  assert.deepEqual([later(bet({ shutAt: iso(T + 23 * H) }), 24), later(bet({ shutAt: iso(T + 2 * H) }), 24)], [{ none: true }, { cut: "not trading" }]);
  assert.deepEqual(laterOf(bet(), [T + 22.5 * H, T + 23.8 * H, T + 25 * H], T, "day"), { at: T + 23.8 * H }, "the nearest to a day");
});

const q = (id: string, p: number, o: Partial<Quoted> = {}): Quoted => ({ ...bet({ id }), event: id, bid: p - 0.01, ask: p + 0.01, ...o });
test("a control is like ours at the showing, one a question, and never on a question of ours", () => {
  const ours = q("OURS", 0.4), ids = (all: Quoted[], not: string[] = []) => controlsFor(ours, all, T, "day", new Set(not)).map((x) => x.id);
  assert.deepEqual(ids([q("A", 0.44), q("B", 0.41), q("C", 0.46), q("D", 0.35)]), ["B", "A", "D"], "closest first; 6 cents off is too far, 5 is not");
  assert.deepEqual(ids([q("A", 0.4, { venue: "polymarket" }), q("B", 0.4, { subject: "Crypto" }), q("C", 0.4, { event: "OURS" }), q("D", 0.4), q("E", 0.4, { bid: 0.34, ask: 0.46 })], ["kalshi|D"]), []);
  assert.deepEqual(ids([q("A", 0.4, { closesAt: iso(T + 440 * H) }), q("B", 0.4, { closesAt: iso(T + 1801 * H) }), q("C", 0.4, { closesAt: iso(T + 1799 * H) })]), ["C"], "half to double the time left");
  assert.deepEqual(ids([q("A", 0.42, { event: "X" }), q("B", 0.41, { event: "X" })]), ["B"]);
  assert.equal(ids(Array.from({ length: 9 }, (_, i) => q(`N${i}`, 0.4))).length, 5);
});

test("the size of moves: what all share is gone, and a price that may be an ending is no move", () => {
  assert.equal(moveOf({ bid: 0.4, ask: 0.42 }, { bid: 0.44, ask: 0.46 })!.toFixed(6), "4.000000");
  assert.equal(moveOf({ bid: 0.4, ask: 0.42 }, { bid: 0.98, ask: 1 }), null);
  assert.equal(moveOf({ bid: 0.4, ask: 0.42 }, { bid: 0, ask: 0.02 }), null);
  assert.equal(moveOf({ bid: 0.01, ask: 0.02 }, { bid: 0, ask: 0.01 })!.toFixed(6), "-1.000000", "it stood there before");
  const key = { kind: "leans" as const, wait: "day" as const, unit: "u", shownAt: iso(T) };
  assert.equal(groupOf(key, [3]), null);
  // 1, 3, 5: middle 3, squares 8, two degrees: 2 cents; a case with three controls 2 x root(4/3).
  const g = groupOf(key, [1, 3, 5])!;
  assert.deepEqual(g, groupOf(key, [11, 13, 15]), "a shared rise of 10 cents changes nothing");
  const s = spreadOf([g]);
  assert.deepEqual([s.groups, s.one, s.ofACase!.toFixed(4)], [1, 2, "2.3094"]);
  assert.deepEqual(spreadOf([]), { groups: 0, one: null, ofACase: null });
});

test("the days, by hand, and the decision", () => {
  // (3.74 x 10 / 2)^2 = 349.69; one case every two days doubles it; five a day leave 0.36 of it.
  assert.deepEqual([daysNeeded(1, 10, 2), daysNeeded(0.5, 10, 2), daysNeeded(5, 10, 2), daysNeeded(0, 10, 2)], [350, 700, 126, null]);
  const d = (o: Partial<Parameters<typeof decide>[0]>) => decide({ today: "2027-01-14", daysOfRows: 14, groups: 30, stored: 0.9, controlled: 0.9, days: 183, ...o });
  assert.deepEqual([d({}), d({ days: 184 }), d({ today: "2027-01-13" }), d({ stored: 0.69 }), d({ controlled: 0.6 }), d({ days: null })], ["A TEST MAY BE BUILT", "NOT JUDGEABLE", "NOT READ YET", "KEEP THE PRICES FIRST", "KEEP THE PRICES FIRST", "NOT JUDGEABLE"]);
  assert.deepEqual([d({ groups: 29 }), d({ groups: 29, today: "2027-03-01" }), d({ daysOfRows: 13 }), d({ daysOfRows: 13, today: "2027-03-01" })], ["NOT READ YET", "TOO EARLY", "NOT READ YET", "TOO EARLY"]);
});

test("several calls together: a showing seen twice counts once, and the last call gives the pace", () => {
  const none = { over: 0, cut: {}, stored: 0, notStored: 0 }, call = (at: string, from: number, to: number, newADay: number) => ({
    ok: true, at, groups: Array.from({ length: to - from }, (_, i) => ({ kind: "leans", wait: "day", unit: `u${from + i}`, shownAt: iso(T), n: 3, sumSq: 8 })),
    kinds: KINDS.map(({ kind }) => ({ kind, newADay: kind === "leans" ? newADay : 0, daysOfRows: kind === "leans" ? 20 : 0, laterPrice: { oneHour: none, oneDay: { ...none, stored: 8, notStored: 2 } }, controls: { oneHour: null, oneDay: { cases: 10, noFirstPrice: 0, under2: 1, with2: 9 } } })),
  }) as unknown as Answer;
  const [leans] = pooled([call("2027-01-15T17:00:00Z", 15, 35, 2), call("2027-01-14T17:00:00Z", 0, 20, 9)]).filter((k) => k.kind === "leans");
  assert.deepEqual([leans.showings, leans.newADay, leans.stored, leans.controlled, leans.days, leans.decision], [35, 2, 0.8, 0.9, daysNeeded(2, 2 * Math.sqrt(4 / 3), 2), "A TEST MAY BE BUILT"]);
  assert.deepEqual(pooled([]), []);
});
