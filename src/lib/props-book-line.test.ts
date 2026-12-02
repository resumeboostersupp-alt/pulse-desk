import assert from "node:assert/strict";
import { test } from "node:test";
import { DECIDE_BY, decideBook, gameKeyOf, kalshiEventFor, nearEvenRung, pairStat, parseBookProps, parseNflList, powerTwoWay, rungsOf, scheduleGameOf, slotOf, weekOfKickoff, type BookUnit } from "./props-book-line.ts";
import { rng } from "./props-score.ts";

// The shape of Bovada's answer, as read on 2026-12-02 (trimmed to a few markets; prices as listed that day).
const ou = (description: string, period: string, line: string, over: [string, string], under: [string, string]) => ({
  description,
  key: "2W-OU",
  status: "O",
  period: { description: period, live: false, main: period === "Game" },
  outcomes: [
    { description: "Over", status: "O", type: "O", price: { handicap: line, american: over[0], decimal: over[1] } },
    { description: "Under", status: "O", type: "U", price: { handicap: line, american: under[0], decimal: under[1] } },
  ],
});
const EVENT = [{
  path: [{ description: "NFL" }],
  events: [{
    type: "GAMEEVENT", live: false, link: "/football/nfl/kansas-city-chiefs-los-angeles-rams-202612032015", startTime: 1796346900000, description: "Kansas City Chiefs @ Los Angeles Rams",
    displayGroups: [
      { description: "Rushing Yards", markets: [
        ou("Total Rushing Yards - Kenneth Walker (KC)", "Game", "62.5", ["-115", "1.870"], ["-115", "1.870"]),
        ou("Total Rushing Yards - Blake Corum (LAR)", "1st Quarter", "14.5", ["-120", "1.833333"], ["-110", "1.909091"]),
        { description: "Alternate Rushing Yards - Blake Corum (LAR)", key: "GAME-PROP-12", status: "O", period: { description: "Game" }, outcomes: [{ description: "40+ Rushing Yards", type: "X", status: "O", price: { american: "-700", decimal: "1.142857" } }] },
        ou("Longest Rushing Attempt - Blake Corum (LAR)", "Game", "15.5", ["-105", "1.952381"], ["-125", "1.800"]),
      ] },
      { description: "Receiving Props", markets: [
        ou("Total Receptions - Travis Kelce (KC)", "Game", "3.5", ["-165", "1.606061"], ["+125", "2.250"]),
        ou("Total Receptions - Josh Downs (KC)", "Game", "3.5", ["EVEN", ""], ["-130", "1.769230"]),
      ] },
    ],
  }],
}];

test("Bovada: only full-game over/unders for the three stats are read", () => {
  const props = parseBookProps(EVENT);
  assert.deepEqual(props.map((p) => `${p.stat} ${p.player} ${p.team} ${p.line}`).sort(), ["rec Josh Downs KC 3.5", "rec Travis Kelce KC 3.5", "rush Kenneth Walker KC 62.5"]);
  // "EVEN" with no decimal reads as 2.0.
  assert.equal(props.find((p) => p.player === "Josh Downs")!.overDec, 2);
  assert.deepEqual(parseNflList(EVENT).map((e) => e.start), ["2026-12-04T01:15:00.000Z"]);
  assert.deepEqual(parseBookProps({}), []);
});

test("power method: two sides add to one and the favourite keeps more than proportional", () => {
  const f = powerTwoWay([1.606061, 2.25])!;
  assert.ok(Math.abs(f.p[0] + f.p[1] - 1) < 1e-12);
  const prop = (1 / 1.606061) / (1 / 1.606061 + 1 / 2.25);
  assert.ok(f.p[0] > prop && f.k > 1);
  const even = powerTwoWay([1.87, 1.87])!;
  assert.ok(Math.abs(even.p[0] - 0.5) < 1e-12);
  assert.equal(powerTwoWay([2.1, 2.1]), null); // no margin
  assert.equal(powerTwoWay([1.3, 1.3]), null); // margin above 20%
});

const k = (name: string, t: number, bid: string, ask: string) => ({ ticker: `KXNFLREC-26DEC03KCLA-${name.split(" ")[1].toUpperCase()}${t}`, yes_sub_title: `${name}: ${t}+`, yes_bid_dollars: bid, yes_ask_dollars: ask });

test("the near-even rung is the usable quote nearest one half; a wide quote never counts", () => {
  const rungs = rungsOf([k("Travis Kelce", 3, "0.70", "0.74"), k("Travis Kelce", 4, "0.40", "0.62"), k("Travis Kelce", 5, "0.30", "0.34")]);
  assert.equal(nearEvenRung(rungs)!.threshold, 5);
  assert.equal(nearEvenRung(rungsOf([k("Travis Kelce", 4, "0.30", "0.70")])), null);
});

test("a rung 'X or more' pairs only with a book line of exactly X - 0.5", () => {
  const props = parseBookProps(EVENT);
  const markets = [k("Travis Kelce", 4, "0.58", "0.62"), k("Josh Downs", 5, "0.48", "0.52"), k("Josh Downs", 4, "0.66", "0.72"), k("Xavier Worthy", 3, "0.40", "0.70")];
  const { pairs, tally } = pairStat("rec", rungsOf(markets), props);
  assert.deepEqual(pairs.map((p) => `${p.player} ${p.threshold} ${p.bookLine}`), ["Travis Kelce 4 3.5"]);
  assert.ok(Math.abs(pairs[0].crowd - 0.6) < 1e-12 && pairs[0].book > 0.58 && pairs[0].book < 0.6);
  // Downs' near-even rung is 5+ but the book's line is 3.5: no interpolation. Worthy's only quote is wide.
  assert.deepEqual(tally, { players: 3, paired: 1, noExactMatch: 1, wideDrops: 1, oddBook: 0 });
});

test("a Bovada game is matched to the schedule and to Kalshi's event, in either spelling", () => {
  const event = parseNflList(EVENT)[0];
  const games = [{ away: "KC", home: "LAR", when: "2026-12-04T01:15Z" }, { away: "DAL", home: "SEA", when: "2026-12-08T01:15Z" }];
  const game = scheduleGameOf(event, ["KC", "LAR"], games)!;
  assert.equal(game.home, "LAR");
  assert.equal(scheduleGameOf(event, ["KC", "SEA"], games), null);
  const tickers = ["KXNFLREC-26DEC03KCLA", "KXNFLREC-26DEC07DALSEA", "KXNFLRSHYDS-26DEC03KCLA"];
  assert.equal(kalshiEventFor(tickers, "KXNFLREC", game), "KXNFLREC-26DEC03KCLA");
  assert.equal(gameKeyOf("KXNFLREC-26DEC03KCLA"), "26DEC03KCLA");
  assert.equal(slotOf(Date.parse("2026-12-03T14:17:30Z")), "2026-12-03T14:10");
  assert.deepEqual(weekOfKickoff(event.start), { season: 2026, week: 13 });
});

function units(n: number, edge: number, seed: number): BookUnit[] {
  const r = rng(seed);
  return Array.from({ length: n }, (_, i) => {
    const truth = 0.3 + 0.4 * r();
    const yes = r() < truth;
    const crowd = Math.min(0.95, Math.max(0.05, truth + (r() - 0.5) * 0.3));
    const book = Math.min(0.95, Math.max(0.05, truth + (crowd - truth) * (1 - edge)));
    return { subject: `s${i}`, game: `g${Math.floor(i / 12)}`, stat: (["rush", "recyds", "rec"] as const)[i % 3], player: `p${i}`, pos: ["RB", "WR", "TE"][i % 3], week: 1 + (i % 8), season: 2027, kickoff: new Date(Date.UTC(2027, 8, 10) + i * 60000).toISOString(), hoursBefore: 3, crowd, book, result: yes ? "yes" : "no" };
  });
}

test("decision: running until 1,500 settled units or the deadline; void under 600", () => {
  assert.equal(decideBook(units(100, 0, 1), Date.UTC(2026, 11, 2)).verdict, "running");
  assert.equal(decideBook(units(100, 0, 1), DECIDE_BY + 1).verdict, "void");
  const unsettled = units(1600, 0, 1).map((u) => ({ ...u, result: null }));
  assert.equal(decideBook(unsettled, Date.UTC(2026, 11, 2)).verdict, "running");
});

test("decision: a book that removes the crowd's noise passes; the first 1,500 are scored", () => {
  const d = decideBook(units(1700, 0.8, 5), Date.UTC(2026, 11, 2));
  assert.equal(d.scoredUnits, 1500);
  assert.equal(d.verdict, "passed", d.reason);
  assert.ok(d.placeboNull!.ok && d.placeboShuffle!.ok);
});
