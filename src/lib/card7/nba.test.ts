// card7: the sums of our own NBA chance, the bets it is set beside, the card and its words. Made-up games, but for the kept state.
import { test } from "node:test";
import assert from "node:assert/strict";
import { cardOf, chooseCards, type Card } from "../kpm157/card.ts";
import { NBA_KINDS } from "../kpm157/kinds.ts";
import { closedCard, hardWords, moreOf } from "../kpm157/words.ts";
import { askNba, nbaOther, nbaQuestion, nbaTeam, type Game } from "./bets.ts";
import { nbaMaker } from "./cards.ts";
import { FITTED, HALF, START } from "./fit.ts";
import { madeNba, N0 } from "./made-up.ts";
import { besidePrice, gains, kindCell, tenths, type ChanceRow } from "./judge.server.ts";
import { nbaBeforeStart } from "./nba-before-start-results.ts";
import { below, cameTrue, chance, copyWalk, emptyWalk, KINDS, look, plainShare, RULE, seasonOf, takeDay, type Played } from "./nba.ts";

const near = (a: number, b: number, e = 1e-9) => assert.ok(Math.abs(a - b) < e, `${a} and ${b}`);
const fit = { K: 0.1, S: 0.5, C: 20, B: 2, J: 0.1, T: 0.5, A: 0.01 };
const game = (o: Partial<Played> = {}): Played => ({ day: "2020-01-01", season: 2020, home: "A", away: "B", neutral: false, homePts: 110, awayPts: 97, ...o });

test("one day by hand: margin, total, home, the usual miss, and the cap on a big win", () => {
  const w = emptyWalk();
  takeDay(w, [game()], fit); // expected 3 and 190; came 13 and 207
  near(w.teams.A.r, 1); near(w.teams.B.r, -1); near(w.teams.A.d, 1.7); near(w.H, 3 + 0.002 * 10); near(w.L, 190.17);
  near(w.V, 144 + (100 - 144) / 800); near(w.W, 324 + (289 - 324) / 800);
  assert.deepEqual(w.past, [[13, 17]]);
  const big = emptyWalk(); takeDay(big, [game({ homePts: 150 })], fit); near(big.teams.A.r, 2);
  const flat = emptyWalk(); takeDay(flat, [game({ neutral: true })], fit); assert.deepEqual([flat.H, flat.past.length], [3, 0]);
  // The day after, a new season, and the same day in another order.
  near(look(w, { day: "2020-01-02", season: 2020, home: "C", away: "A", neutral: false }, fit).margin, w.H - 1 + 2);
  near(look(w, { day: "2020-01-05", season: 2020, home: "C", away: "A", neutral: false }, fit, { home: true, away: false }).margin, w.H - 1 - 2);
  near(look(w, { day: "2021-01-05", season: 2022, home: "A", away: "C", neutral: true }, fit).margin, 0.25);
  const g2 = game({ home: "C", away: "D", homePts: 90, awayPts: 99 }), one = emptyWalk(), two = emptyWalk();
  takeDay(one, [game(), g2], fit); takeDay(two, [g2, game()], fit); near(one.L, two.L); assert.deepEqual(one.teams.A, two.teams.A);
});
test("ten games: counted per team, and again from nothing after a long hole", () => {
  const w = emptyWalk();
  for (let i = 1; i <= 10; i++) takeDay(w, [game({ day: `2020-01-${String(i).padStart(2, "0")}` })], fit);
  const g = { season: 2020, home: "A", away: "B", neutral: false };
  assert.deepEqual([look(w, { ...g, day: "2020-01-12" }, fit).games, look(w, { ...g, day: "2020-01-12", away: "C" }, fit).games, look(w, { ...g, day: "2020-12-12", season: 2021 }, fit).games], [10, 0, 0]);
  takeDay(w, [game({ day: "2020-12-12", season: 2021 })], fit);
  assert.equal(w.teams.A.n, 1);
});
test("chances: the curve, both sides of a bet, and the plain share at the same distance", () => {
  near(below(0), 0.5, 1e-12); near(below(1.959963984540054), 0.975, 1e-12); near(below(-8) * 1e15, 0.622096057427178, 1e-7);
  const s = { margin: 4, total: 220, sdMargin: 12, sdTotal: 18, L: 215, games: 20 };
  near(chance(s, { kind: "winner", side: "home", line: 0 }) + chance(s, { kind: "winner", side: "away", line: 0 }), 1);
  near(chance(s, { kind: "spread", side: "home", line: 3.5 }) + chance(s, { kind: "spread", side: "away", line: -3.5 }), 1);
  near(chance(s, { kind: "total", side: "over", line: 220 }), 0.5);
  const w = { ...emptyWalk(), L: 200, past: [[5, 3], [-2, -4], [9, 20], [1, 0.4]] as Array<[number, number]> };
  assert.deepEqual([plainShare(w, { kind: "winner", side: "home", line: 0 }), plainShare(w, { kind: "spread", side: "home", line: 4.5 }), plainShare(w, { kind: "total", side: "over", line: 200.5 })], [0.75, 0.5, 0.5]);
  assert.deepEqual([cameTrue({ kind: "spread", side: "away", line: -4.5 }, { home: 104, away: 100 }), cameTrue({ kind: "total", side: "over", line: 204.5 }, { home: 104, away: 100 })], [true, false]);
  assert.deepEqual(["2026-12-31", "2027-06-10", "2027-10-20", "2020-08-20", "2020-12-22", "2021-07-20"].map(seasonOf), [2027, 2027, 2028, 2020, 2021, 2021]);
});
test("the kept state: thirty teams, the last game of the file, a share of 2,460 games, and only kinds that passed", () => {
  assert.deepEqual([START.day, Object.keys(START.teams).length, START.past.length], ["2025-04-13", 30, RULE.share]);
  assert.deepEqual(KINDS.filter((k) => HALF[k] != null), nbaBeforeStart.kinds.filter((k) => k.passes).map((k) => k.kind));
  for (const k of nbaBeforeStart.kinds) assert.ok(k.vs.share.t >= 3 && k.vs.plain.t >= 3 && k.worst! <= 0.06 && k.meanGap <= 0.025 && [k.vs.share, k.vs.plain].every((v) => Object.values(v.byPart).length === 6 && Object.values(v.byPart).every((x) => x > 0)), k.kind);
  for (const k of NBA_KINDS) assert.equal(k.half, HALF[k.kind.slice(4) as "winner"]);
  assert.deepEqual(FITTED, nbaBeforeStart.fit);
  const w = copyWalk(START); w.teams.BOS.r = 99; w.past.pop(); assert.ok(START.teams.BOS.r < 99 && START.past.length === RULE.share);
});

const G: Game[] = [{ id: "1", day: "2026-12-30", start: Date.parse("2026-12-31T02:00:00Z"), home: "PHX", away: "PHI" }, { id: "2", day: "2026-12-30", start: Date.parse("2026-12-31T03:00:00Z"), home: "GSW", away: "HOU" }];
const k = (id: string, outcome: string) => askNba({ venue: "kalshi", id, event: "", outcome, other: null, url: "" }, G);
const p = (event: string, outcome: string, other: string, slug = "nba-phi-phx-2026-12-30") => askNba({ venue: "polymarket", id: "0x", event, outcome, other, url: `https://polymarket.com/event/${slug}` }, G);
test("bets: the game, the side and the line, on both exchanges; anything else is left alone", () => {
  assert.deepEqual(k("KXNBAGAME-26DEC30PHIPHX-PHX", "Phoenix"), { g: G[0], ask: { kind: "winner", side: "home", line: 0 } });
  assert.deepEqual(k("KXNBASPREAD-26DEC30PHIPHX-PHI4", "Philadelphia wins by over 3.5 points")?.ask, { kind: "spread", side: "away", line: 3.5 });
  assert.deepEqual(k("KXNBATOTAL-26DEC30HOUGSW-223", "Over 222.5 points"), { g: G[1], ask: { kind: "total", side: "over", line: 222.5 } });
  for (const [id, o] of [["KXNBAGAME-26DEC31PHIPHX-PHX", "Phoenix"], ["KXNBA1HTOTAL-26DEC30HOUGSW-112", "Over 111.5 points"], ["KXNBAPTS-26DEC30HOUGSW-X25", "25+"], ["KXNCAAMBGAME-26DEC30PHIPHX-PHX", "Phoenix"], ["KXNBATOTAL-26DEC30HOUGSW-222", "Over 222 points"]]) assert.equal(k(id, o), null, id);
  assert.deepEqual(p("76ers vs. Suns", "76ers", "Suns")?.ask, { kind: "winner", side: "away", line: 0 });
  assert.deepEqual(p("76ers vs. Suns: O/U 224.5", "Over", "Under")?.ask, { kind: "total", side: "over", line: 224.5 });
  assert.deepEqual(p("76ers vs. Suns: Spread: Suns (-3.5)", "Suns", "76ers")?.ask, { kind: "spread", side: "home", line: 3.5 });
  assert.deepEqual(p("76ers vs. Suns: Spread: Suns (-3.5)", "76ers", "Suns")?.ask, { kind: "spread", side: "away", line: -3.5 });
  assert.equal(p("76ers vs. Suns: 1H O/U 110.5", "Over", "Under"), null);
  assert.equal(p("76ers vs. Suns", "76ers", "Suns", "nba-phi-phx-2026-12-31"), null);
  assert.deepEqual(["Los Angeles Clippers", "Los Angeles Lakers", "Portland Trail Blazers", "Philadelphia 76ers", "New York Knicks", "Boston", "Los Angeles", "Duke Blue Devils"].map(nbaTeam), ["LAC", "LAL", "POR", "PHI", "NYK", "BOS", null, null]);
});
test("questions in plain words, from either side", () => {
  assert.equal(nbaQuestion({ kind: "spread", side: "home", line: 3.5 }, "Bears", "Foxes"), "Will the Bears beat the Foxes by 4 points or more?");
  assert.equal(nbaOther({ kind: "spread", side: "home", line: 3.5 }, "Bears", "Foxes"), "Will the Foxes win, or lose by no more than 3 points?");
  assert.equal(nbaQuestion({ kind: "total", side: "over", line: 222.5 }, "Bears", "Foxes"), "Will the Foxes and the Bears score 223 points or more in all?");
  assert.equal(nbaOther({ kind: "total", side: "over", line: 222.5 }, "Bears", "Foxes"), "Will the Foxes and the Bears score 222 points or fewer in all?");
  assert.equal(nbaOther({ kind: "winner", side: "away", line: 0 }, "Bears", "Foxes"), "Will the Bears beat the Foxes?");
});

test("cards: at most a day ahead, never at the start, never beside a BUY on the boards, one a game", () => {
  const why = (x: ReturnType<typeof madeNba>, buys: string[] = []) => { const r = nbaMaker(new Set(buys))(x, N0); return "why" in r ? r.why : r.card.part; };
  assert.deepEqual([why(madeNba()), why(madeNba({ startsAt: new Date(N0 + 25 * 3_600_000).toISOString() })), why(madeNba({ startsAt: new Date(N0 + 9 * 60_000).toISOString() })), why(madeNba(), ["kalshi|MADE-UP-N1"]), why(madeNba({ ask: 0.57, bid: 0.55 }))], ["nba-spread", "early", "late", "boardBuy", "tooDear"]);
  assert.equal(why(madeNba({ chance: 0.24, low: 0.16, high: 0.32, bid: 0.08, ask: 0.1, askSize: 5000 })), "nba-long-shot");
  const two = [madeNba(), madeNba({ kind: "nba-total", venue: "polymarket", id: "B", ask: 0.46, bid: 0.44 })], c = chooseCards(two, [], N0, nbaMaker(new Set()));
  assert.deepEqual([c.cards.map((x) => x.id), c.none["nba-spread"]], [["B"], { sameEvent: 1 }]);
});
test("every line of a basketball card is easy to read, speaks of points and hurt players, and never of hockey", () => {
  const r = cardOf(madeNba(), N0); assert.ok("card" in r);
  for (const state of ["PRACTICE ONLY", "BET", "PASS", "DONE"] as const) {
    const c: Card = { ...r.card, state }, w = closedCard(c, { shares: 3, cost: 1.5, win: 1.5 });
    for (const line of [w.note ?? "", w.what, w.pay, w.amount, w.why, ...moreOf(c, N0, { cards: 3, games: 2, over: 1 }).map((m) => `${m.label}. ${m.text}`)]) { assert.deepEqual(hardWords(line, ["Bears", "Foxes"]), [], line); assert.doesNotMatch(line, /goal|hockey|2027/); }
  }
  assert.match(closedCard(r.card).note!, /^Check first: who is hurt or resting\./);
  assert.match(closedCard(r.card).amount, /^\$0 of real money: not proven yet\./);
  assert.match(moreOf(r.card, N0, { cards: 1, games: 1, over: 1 }).at(-1)!.text, /^1 practice basketball card so far; 1 is over\. How they ended is counted once, on July 1, 2028\./);
});

const day = (i: number) => new Date(Date.parse("2027-02-01T12:00:00Z") + i * 86_400_000).toISOString().slice(0, 10);
/** Game i: the home side wins two in three, and our chance says so. */
const row = (i: number, o: Partial<ChanceRow> = {}): ChanceRow => ({ game: `g${i}`, day: day(i % 60), kind: "winner", side: "home", line: 0, p: i % 3 ? 0.98 : 0.02, p_plain: 0.6, bid: null, ask: null, home: i % 3 ? 110 : 90, away: 100, ...o });
const many = (n: number, o: (i: number) => Partial<ChanceRow> = () => ({})) => Array.from({ length: n }, (_, i) => row(i, o(i)));
test("the judge of the chance: one game one case, too few, better, and honest", () => {
  assert.equal(gains([row(1), row(1, { line: 3.5, kind: "spread" }), row(2)]).length, 2);
  assert.equal(kindCell(many(240)).own!.verdict, "PASSES");
  assert.equal(kindCell(many(199)).own!.verdict, "TOO FEW TO TELL");
  assert.equal(kindCell(many(240, (i) => ({ day: day(i % 39) }))).own!.verdict, "TOO FEW TO TELL");
  assert.equal(kindCell(many(240, (i) => ({ p: i % 3 ? 0.1 : 0.9 }))).own!.verdict, "DID NOT PASS");
  // Better than the plain share, but its 80 comes true every time: not honest.
  const shy = many(240, (i) => ({ p: i % 3 ? 0.8 : 0.2 }));
  assert.ok(tenths(shy).meanGap! > 0.05);
  assert.equal(kindCell(shy).own!.verdict, "DID NOT PASS");
  const b = besidePrice([row(1, { bid: 0.5, ask: 0.54 }), row(2)]);
  assert.deepEqual([b.rowsWithAPrice, b.rowsWithout, b.ourGainAGame! > 0], [1, 1, true]);
});
