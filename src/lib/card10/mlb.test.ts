// card10: the sums of our own baseball chance by hand, the frozen fit, which bet asks what about which game, the closed cards and
// their words, and the judge. Made-up games, but for the frozen numbers.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { Game } from "../card7/bets.ts";
import type { ChanceRow } from "../card8/judge.server.ts";
import { cardOf } from "../kpm157/card.ts";
import { CLOSED, MLB_KINDS, openKind } from "../kpm157/kinds.ts";
import { hardWords } from "../kpm157/words.ts";
import { askMlb, gameName, mlbOther, mlbQuestion, mlbTeam, type MlbBet } from "./bets.ts";
import { mlbIn } from "./cards.ts";
import { COUNTS, FITTED, PARK_OF, START } from "./fit.ts";
import { RECORD_JUDGE } from "./ids.ts";
import { howSure, kindCell } from "./judge.server.ts";
import { mlbBeforeStart } from "./mlb-before-start-results.ts";
import { cameTrue, chance, copyWalk, emptyWalk, look, plainShare, QUESTIONS, raw, RULE, takeDay, type Ask, type Played } from "./mlb.ts";
import { MLB_FIRST, mlbMore } from "./words.ts";

const near = (a: number, b: number, e = 1e-9) => assert.ok(Math.abs(a - b) < e, `${a} and ${b}`);
const fit = { K: 0.01, S: 0.5, C: 6, B: 0.2, J: 0.01, T: 0.5, Q: 0.02, A: 0.001, a: 1, b: 1 };
const game = (o: Partial<Played> = {}): Played => ({ day: "2021-04-01", season: 2021, home: "A", away: "B", park: "P", homeRuns: 7, awayRuns: 4, ...o });
const q = (kind: Ask["kind"], side: Ask["side"], line: number): Ask => ({ kind, side, line });

test("one day by hand: margin, runs in all, the park, home, the cap, two games on a day, who played yesterday, a new season", () => {
  const w = emptyWalk();
  takeDay(w, [game()], fit); // expected 0.15 and 9; came 3 and 11
  near(w.teams.A.r, 0.0285); near(w.teams.B.r, -0.0285); near(w.teams.A.d, 0.02); near(w.parks.P, 0.04); near(w.H, 0.15 + 0.0005 * 2.85); near(w.L, 9.002);
  const big = emptyWalk(); takeDay(big, [game({ homeRuns: 20 })], fit); near(big.teams.A.r, 0.06);
  const two = emptyWalk(); takeDay(two, [game(), game({ homeRuns: 1, awayRuns: 3 })], fit);
  near(two.teams.A.r, 0.0285 - 0.0215); assert.deepEqual([two.teams.A.n, two.teams.A.last], [2, "2021-04-01"]);
  const next = { day: "2021-04-02", season: 2021, home: "A", away: "C", park: "P" };
  near(raw(w, next, fit).gap, 0.0285 - 0.2); near(raw(w, next, fit, { home: false, away: true }).gap, 0.0285); near(raw(w, { ...next, day: "2021-04-03" }, fit).gap, 0.0285);
  near(raw(w, { ...next, day: "2022-04-03", season: 2022 }, fit).gap, 0.0285 / 2);
  assert.deepEqual([raw(w, { ...next, away: "B" }, fit).games, raw(w, { ...next, away: "B", day: "2022-04-03", season: 2022 }, fit).games], [1, 0], "a hole of over 200 days starts the count of results again");
});
test("shares of real scores: they add up, stand at the asked middle, and the six questions have the right answers", () => {
  const s = look(copyWalk(START), { day: "2027-04-01", season: 2027, home: "LAD", away: "COL", park: PARK_OF.LAD }, FITTED, COUNTS);
  near(s.margins.reduce((a, x) => a + x, 0), 1); near(s.margins.reduce((a, x, i) => a + x * (i - 30), 0), s.margin, 1e-6); near(s.totals.reduce((a, x, i) => a + x * i, 0), s.total, 1e-6);
  near(chance(s, q("winner", "home", 0)) + chance(s, q("winner", "away", 0)), 1);
  near(chance(s, q("spread", "home", 1.5)) + chance(s, q("spread", "away", -1.5)), 1);
  assert.ok(chance(s, q("winner", "home", 0)) > 0.5 && chance(s, q("total", "over", 7.5)) > chance(s, q("total", "over", 9.5)));
  assert.deepEqual([cameTrue(q("winner", "home", 0), { home: 4, away: 4 }), cameTrue(q("spread", "away", 1.5), { home: 0, away: 2 }), cameTrue(q("total", "over", 7.5), { home: 7, away: 0 })], [null, true, false]);
  assert.deepEqual([QUESTIONS.length, new Set(QUESTIONS.map((x) => JSON.stringify(x))).size], [6, 6]);
  const w = { ...emptyWalk(), L: 9, past: [[2, 1], [-1, -2], [1, 3], [0, 0.4]] as Array<[number, number]> };
  assert.deepEqual([plainShare(w, q("winner", "home", 0)), plainShare(w, q("spread", "home", 1.5)), plainShare(w, q("total", "over", 9.5))], [2 / 3, 0.25, 0.5]);
});
test("the frozen numbers: the one fit, 30 teams, a park each, the last 2,430 games; and what passed", () => {
  assert.deepEqual(FITTED, mlbBeforeStart.fit);
  assert.deepEqual([START.day, Object.keys(START.teams).length, Object.keys(PARK_OF).length, START.past.length], ["2026-10-28", 30, 30, RULE.share]);
  assert.deepEqual(mlbBeforeStart.kinds.map((k) => [k.kind, k.passes]), [["winner", false], ["spread", true], ["total", false]]);
});

const at = Date.parse("2027-06-12T17:05:00Z"), late = Date.parse("2027-06-12T23:10:00Z");
const g = (o: Partial<Game> = {}): Game => ({ id: "x1", day: "2027-06-12", start: late, home: "BOS", away: "NYY", ...o });
const one = [g(), g({ id: "x9", home: "ARI", away: "CHC" })], twice = [g({ id: "x0", start: at }), g()];
const k = (id: string, outcome = ""): MlbBet => ({ venue: "kalshi", id, event: "", outcome, other: null, url: "" });
const p = (event: string, outcome: string, other: string, url = "https://polymarket.com/event/mlb-nyy-bos-2027-06-12"): MlbBet => ({ venue: "polymarket", id: "0x", event, outcome, other, url });
const said = (b: MlbBet, games: readonly Game[]) => { const a = askMlb(b, games); return a && [a.g.id, a.ask.kind, a.ask.side, a.ask.line]; };
test("a stored bet is set beside its game and its question; anything unclear beside none", () => {
  assert.deepEqual(said(k("KXMLBGAME-27JUN121910NYYBOS-NYY"), one), ["x1", "winner", "away", 0]);
  assert.deepEqual(said(k("KXMLBGAME-27JUN12NYYBOS-BOS"), one), ["x1", "winner", "home", 0]);
  assert.deepEqual(said(k("KXMLBGAME-27JUN121910CHCAZ-AZ"), one), ["x9", "winner", "home", 0], "Arizona is written two ways");
  assert.deepEqual(said(k("KXMLBSPREAD-27JUN121910NYYBOS-NYY2", "New York Y wins by over 1.5 runs"), one), ["x1", "spread", "away", 1.5]);
  assert.deepEqual(said(k("KXMLBTOTAL-27JUN121910NYYBOS-9", "Over 8.5 runs scored"), one), ["x1", "total", "over", 8.5]);
  assert.deepEqual(said(p("New York Yankees vs. Boston Red Sox", "New York Yankees", "Boston Red Sox"), one), ["x1", "winner", "away", 0]);
  assert.deepEqual(said(p("New York Yankees vs. Boston Red Sox: O/U 8.5", "Over", "Under"), one), ["x1", "total", "over", 8.5]);
  assert.deepEqual(said(p("New York Yankees vs. Boston Red Sox: Spread: Boston Red Sox (-1.5)", "New York Yankees", "Boston Red Sox"), one), ["x1", "spread", "away", -1.5]);
  for (const [b, games] of [
    [k("KXMLBGAME-27JUN13NYYBOS-NYY"), one], [k("KXMLBF5-27JUN121910NYYBOS-NYY"), one], [k("KXMLBTOTAL-27JUN121910NYYBOS-9", "Over 8 runs scored"), one], [k("KXMLBGAME-27JUN121910NYYBOS-TIE"), one],
    [p("New York Yankees vs. Boston Red Sox", "Yes", "No"), one], [p("New York Yankees vs. Boston Red Sox: 1st 5 Innings", "New York Yankees", "Boston Red Sox"), one],
  ] as const) assert.equal(said(b, games), null, b.id + b.event);
});
test("two games of the same teams on a day: only a listing that tells the start is set beside one", () => {
  assert.deepEqual([said(k("KXMLBGAME-27JUN121910NYYBOS-NYY"), twice)?.[0], said(k("KXMLBGAME-27JUN121305NYYBOS-NYY"), twice)?.[0]], ["x1", "x0"]);
  assert.deepEqual([said(k("KXMLBGAME-27JUN12NYYBOS-NYY"), twice), said(p("New York Yankees vs. Boston Red Sox", "New York Yankees", "Boston Red Sox"), twice)], [null, null]);
  assert.notEqual(gameName(twice[0]), gameName(twice[1]));
  assert.deepEqual([mlbTeam("Oakland Athletics"), mlbTeam("Athletics"), mlbTeam("New York"), mlbTeam("American League")], ["ATH", "ATH", null, null]);
});

test("baseball cards are ready and closed: the bet turns into a card's input, and the card rule turns it away", () => {
  const bet = { venue: "kalshi", id: "X", outcome: "New York Y", other: null, bid: 0.4, ask: 0.42, bidSize: 900, askSize: 900, feeRate: null, seenAt: "2027-06-12T20:05:00Z" };
  for (const ask of [q("winner", "home", 0), q("spread", "home", 1.5), q("spread", "away", -1.5), q("total", "over", 8.5)]) {
    const x = mlbIn({ bet, g: g(), ask, p: 0.6 }, 0.08, late - 3 * 3_600_000)!;
    assert.deepEqual([x.event, x.eventKey, x.low, x.high, MLB_KINDS.some((m) => m.kind === x.kind)], ["Yankees at Red Sox", "MLB|2027-06-12|NYY|BOS", 0.52, 0.68, true]);
    assert.deepEqual([openKind(x.kind), cardOf(x, late - 3 * 3_600_000)], [null, { why: "kind" }]);
    for (const line of [x.what.yes, mlbOther(ask, "Red Sox", "Yankees")]) assert.deepEqual(hardWords(line, ["Yankees", "Red", "Sox"]), [], line);
  }
  assert.deepEqual([mlbQuestion(q("spread", "away", 1.5), "Red Sox", "Yankees"), mlbOther(q("spread", "away", 1.5), "Red Sox", "Yankees")], ["Will the Yankees beat the Red Sox by 2 runs or more?", "Will the Red Sox win, or lose by no more than 1 run?"]);
  assert.deepEqual([mlbQuestion(q("total", "over", 8.5), "Red Sox", "Yankees"), mlbOther(q("total", "over", 8.5), "Red Sox", "Yankees")], ["Will the Yankees and the Red Sox score 9 runs or more in all?", "Will the Yankees and the Red Sox score 8 runs or fewer in all?"]);
  assert.ok((CLOSED.mlb.entries as readonly string[]).includes("2026-12-31-card10-mlb-cards-rule"));
  const m = mlbMore("52¢", "November 20, 2029");
  for (const line of [MLB_FIRST, m.lean, m.rests, m.change, m.soFar({ cards: 3, games: 2, over: 1 }), CLOSED.mlb.why]) { assert.deepEqual(hardWords(line), [], line); assert.doesNotMatch(line, /goal|hockey|basketball|football/); }
  assert.match(MLB_FIRST, /We do not know who pitches/);
});

const day = (i: number) => new Date(Date.parse("2027-04-01T12:00:00Z") + i * 86_400_000).toISOString().slice(0, 10);
/** Game i: in 2 of 3 the home side wins 9 times in 10, in the third 3 in 10; `say` is our chance for each sort. */
const row = (i: number, say: readonly [number, number] = [0.9, 0.3]): ChanceRow => { const good = i % 3 !== 0, won = Math.floor(i / 3) % 10 < (good ? 9 : 3); return { game: `G${i}`, day: day(i % 210), kind: "winner", side: "home", line: 0, p: good ? say[0] : say[1], p_plain: 0.7, bid: null, ask: null, home: won ? 5 : 2, away: 3 }; };
const many = (n: number, say?: readonly [number, number], o: (i: number) => Partial<ChanceRow> = () => ({})) => Array.from({ length: n }, (_, i) => ({ ...row(i, say), ...o(i) }));
test("the judge: enough games and days, better, honest, and as sure as it should be; all of them", () => {
  const word = (rows: ChanceRow[]) => kindCell(rows).own!.verdict, n = RECORD_JUDGE.games;
  assert.equal(word(many(n)), "PASSES");
  assert.equal(word(many(n - 1)), "TOO FEW TO TELL");
  assert.equal(word(many(n, undefined, (i) => ({ day: day(i % 199) }))), "TOO FEW TO TELL");
  assert.equal(word(many(n, [0.3, 0.9])), "DID NOT PASS");
  assert.equal(word(many(n, [0.95, 0.12])), "DID NOT PASS", "too sure");
  assert.equal(word(many(n, [0.8, 0.5])), "DID NOT PASS", "too careful");
  near(howSure(many(n).map((r) => ({ ...r, came: r.home > r.away })))!, 1, 1e-6);
  assert.equal(howSure([]), null);
});
