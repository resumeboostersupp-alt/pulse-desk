// card8: the sums of our own NFL chance by hand, the frozen fit, the closed cards and their words, and the judge. Made-up games, but
// for the frozen numbers.
import { test } from "node:test";
import assert from "node:assert/strict";
import { cardOf } from "../kpm157/card.ts";
import { CLOSED, NFL_KINDS, openKind } from "../kpm157/kinds.ts";
import { hardWords } from "../kpm157/words.ts";
import { nflIn } from "./cards.ts";
import { COUNTS, FITTED, START } from "./fit.ts";
import { RECORD_JUDGE } from "./ids.ts";
import { besidePrice, bySeason, cases, gains, kindCell, slopeOf, type ChanceRow, type Views } from "./judge.server.ts";
import { nflV2Fit } from "./nfl-v2-fit-results.ts";
import { cameTrue, chance, copyWalk, emptyWalk, look, margins, plainShare, QUESTIONS, RULE, takeWeek, totals, type Ask, type Played, type Seen } from "./nfl.ts";
import { NFL_FIRST, nflMore } from "./words.ts";

const near = (a: number, b: number, e = 1e-9) => assert.ok(Math.abs(a - b) < e, `${a} and ${b}`);
const fit = { K: 0.1, S: 0.5, C: 14, J: 0.1, T: 0.5, A: 0.01, a: 1, ga: 0, b: 1, gb: 0 };
const game = (o: Partial<Played> = {}): Played => ({ season: 2020, week: 1, home: "A", away: "B", neutral: false, homePts: 30, awayPts: 20, ...o });
const q = (kind: Ask["kind"], side: Ask["side"], line: number): Ask => ({ kind, side, line });

test("one week by hand: margin, total, home, the level, the cap on a big win, a neutral floor and a new season", () => {
  const w = emptyWalk();
  takeWeek(w, [game()], fit); // expected 2.5 and 45; came 10 and 50
  near(w.teams.A.r, 0.75); near(w.teams.B.r, -0.75); near(w.teams.A.d, 0.5); near(w.H, 2.5 + 0.002 * 7.5); near(w.L, 45.05);
  assert.deepEqual([w.past, w.season, w.week], [[[10, 5]], 2020, 1]);
  const big = emptyWalk(); takeWeek(big, [game({ homePts: 60 })], fit); near(big.teams.A.r, 1.4);
  const flat = emptyWalk(); takeWeek(flat, [game({ neutral: true })], fit); assert.deepEqual([flat.H, flat.past.length], [2.5, 0]);
  const s = look(w, { season: 2022, week: 1, home: "A", away: "C", neutral: true }, fit, COUNTS); near(s.margin, 0.75 / 4); near(s.total, 45.05 + 0.5 / 4);
  const g2 = game({ home: "C", away: "D", homePts: 7, awayPts: 10 }), one = emptyWalk(), two = emptyWalk();
  takeWeek(one, [game(), g2], fit); takeWeek(two, [g2, game()], fit); near(one.L, two.L); assert.deepEqual(one.teams.A, two.teams.A);
  const moved = emptyWalk(); takeWeek(moved, [game({ home: "OAK" })], fit); assert.ok(moved.teams.LV && !moved.teams.OAK);
});
test("shares and not a curve: they add up to 1, stand at the asked middle, and 3 and 7 stay the common margins", () => {
  for (const mean of [-9, 0, 2.5, 7.3]) { const m = margins(COUNTS, mean, FITTED.ga); near(m.reduce((a, x) => a + x[1], 0), 1); near(m.reduce((a, x) => a + x[0] * x[1], 0), mean, 1e-6); }
  const t = totals(COUNTS, 47.2, FITTED.gb); near(t.reduce((a, x) => a + x[0] * x[1], 0), 47.2, 1e-6);
  const at = new Map(margins(COUNTS, 2, FITTED.ga)); assert.ok(at.get(3)! > 2 * at.get(2)! && at.get(3)! > 1.5 * at.get(4)! && at.get(7)! > at.get(5)! && at.get(-3)! > at.get(-1)!);
  const s: Seen = look(copyWalk(START), { season: 2026, week: 17, home: "KC", away: "NYJ", neutral: false }, FITTED, COUNTS);
  near(chance(s, q("winner", "home", 0)) + chance(s, q("winner", "away", 0)), 1);
  near(chance(s, q("spread", "home", 3.5)) + chance(s, q("spread", "away", -3.5)), 1);
  assert.ok(chance(s, q("total", "over", 37.5)) > chance(s, q("total", "over", 51.5)));
});
test("the plain share, a level game, and the 14 questions", () => {
  const w = { ...emptyWalk(), L: 45, past: [[5, 3], [-2, -4], [9, 20], [0, 0.4]] as Array<[number, number]> };
  assert.deepEqual([plainShare(w, q("winner", "home", 0)), plainShare(w, q("spread", "home", 4.5)), plainShare(w, q("total", "over", 45.5))], [2 / 3, 0.5, 0.5]);
  assert.deepEqual([cameTrue(q("winner", "home", 0), { home: 20, away: 20 }), cameTrue(q("spread", "away", -3.5), { home: 23, away: 20 }), cameTrue(q("total", "over", 43.5), { home: 24, away: 20 })], [null, true, true]);
  assert.deepEqual([QUESTIONS.length, QUESTIONS.filter((x) => x.kind === "spread").length, new Set(QUESTIONS.map((x) => JSON.stringify(x))).size], [14, 8, 14]);
});
test("the frozen numbers: the one fit, 32 teams, the last 800 games", () => {
  assert.deepEqual(FITTED, nflV2Fit.fit);
  assert.deepEqual([START.season, START.week, Object.keys(START.teams).length, START.past.length], [2026, 16, 32, RULE.share]);
  assert.equal(COUNTS.margin.reduce((a, b) => a + b, 0), nflV2Fit.shareGames);
  assert.equal(COUNTS.total.reduce((a, b) => a + b, 0), nflV2Fit.shareGames);
});

test("football cards are ready and closed: the bet turns into a card's input, and the card rule turns it away", () => {
  const start = Date.parse("2027-01-10T18:00:00Z"), bet = { venue: "kalshi", id: "X", outcome: "Los Angeles R", other: null, bid: 0.4, ask: 0.42, bidSize: 900, askSize: 900, feeRate: null, seenAt: "2027-01-10T14:55:00Z" };
  for (const ask of [q("winner", "home", 0), q("spread", "home", 3.5), q("total", "over", 44.5)]) {
    const x = nflIn({ bet, g: { day: "2027-01-10", start, home: "LA", away: "CHI" }, ask, p: 0.6 }, 0.08, start - 3 * 3_600_000)!;
    assert.deepEqual([x.event, x.eventKey, x.low, x.high, NFL_KINDS.some((k) => k.kind === x.kind)], ["Bears at Rams", "NFL|2027-01-10|CHI|LA", 0.52, 0.68, true]);
    assert.deepEqual([openKind(x.kind), cardOf(x, start - 3 * 3_600_000)], [null, { why: "kind" }]);
    assert.deepEqual(hardWords(x.what.yes, ["Bears", "Rams"]), []);
  }
  assert.ok((CLOSED.nfl.entries as readonly string[]).includes("2026-12-31-card8-nfl-cards-rule"));
  const m = nflMore("52¢", "February 20, 2030");
  for (const line of [NFL_FIRST, m.lean, m.rests, m.change, m.soFar({ cards: 3, games: 2, over: 1 })]) { assert.deepEqual(hardWords(line), [], line); assert.doesNotMatch(line, /goal|hockey|basketball/); }
  assert.match(NFL_FIRST, /who is hurt, and who plays quarterback/);
});

const day = (i: number) => new Date(Date.parse("2027-09-01T12:00:00Z") + i * 86_400_000).toISOString().slice(0, 10);
/** Game i: the home side wins two in three, and our chance says so. */
const row = (i: number, o: Partial<ChanceRow> = {}): ChanceRow => ({ game: `2027_1_G${i}`, day: day(i % 70), kind: "winner", side: "home", line: 0, p: i % 3 ? 0.98 : 0.02, p_plain: 0.6, bid: null, ask: null, home: i % 3 ? 30 : 10, away: 20, ...o });
const many = (n: number, o: (i: number) => Partial<ChanceRow> = () => ({})) => Array.from({ length: n }, (_, i) => row(i, o(i)));
/** What was expected: `by` times what then came. */
const views = (rows: readonly ChanceRow[], by = 1): Views => Object.fromEntries(rows.map((r) => [r.game, [0, (r.home - r.away) * by, 0, (r.home + r.away) * by]]));
test("the judge: one game one case, enough games, better, honest, and as sure as it should be; all of them", () => {
  const word = (rows: ChanceRow[], v = views(rows)) => kindCell("winner", rows, v).own!.verdict;
  assert.equal(gains(cases([row(1), row(1, { line: 3.5, kind: "spread" }), row(2)])).length, 2);
  assert.equal(cases([row(1, { home: 20 })]).length, 0, "a level game has no winner");
  assert.equal(word(many(450)), "PASSES");
  assert.equal(word(many(449)), "TOO FEW TO TELL");
  assert.equal(word(many(450, (i) => ({ day: day(i % 59) }))), "TOO FEW TO TELL");
  assert.equal(word(many(450, (i) => ({ p: i % 3 ? 0.1 : 0.9 }))), "DID NOT PASS");
  assert.equal(word(many(450, (i) => ({ p: i % 3 ? 0.8 : 0.2 }))), "DID NOT PASS", "its 80 comes true every time");
  // Expected 1.5 times what came: too sure, the slope is two thirds. A game whose expected view is lost stops a pass.
  const rows = many(450), lost = views(rows); delete lost[rows[0].game];
  assert.deepEqual([word(rows, views(rows, 1.5)), word(rows, views(rows, 1.2)), word(rows, lost)], ["DID NOT PASS", "PASSES", "DID NOT PASS"]);
  near(slopeOf("winner", cases(rows), views(rows, 1.5)).slope!, 2 / 3);
  near(slopeOf("total", cases(rows), views(rows, 0.5)).slope!, 2);
  assert.deepEqual([RECORD_JUDGE.winner.on, RECORD_JUDGE.spread.on, RECORD_JUDGE.total.on, RECORD_JUDGE.total.games], ["2029-02-20", "2029-02-20", "2031-02-20", 900]);
  const b = besidePrice([row(1, { bid: 0.5, ask: 0.54 }), row(2)]); assert.deepEqual([b.betsWithAPrice, b.betsWithout, b.ourGainAGame! > 0], [1, 1, true]);
  assert.equal(bySeason(cases(rows))["2027"].games, 450);
});
