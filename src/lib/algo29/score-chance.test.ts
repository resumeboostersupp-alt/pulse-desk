// algo29: the chance from the score, the BUY rule and the words beside a BUY. Pure.
import { test } from "node:test";
import assert from "node:assert/strict";
import { buyOf, scoreWords, SHOW_MIN, type ScoreLine } from "./buy.ts";
import { FITS, START } from "./fit.ts";
import { scoreChanceHistory as H } from "./score-chance-results.ts";
import { alreadyPast, beforeChances, cameTrue, LEADS, paceChances, pointsLeft, scoreChances, type Ask, type League } from "./score-chance.ts";

const home: Ask = { kind: "winner", side: "home", line: 0 }, away: Ask = { kind: "winner", side: "away", line: 0 };
const near = (a: number, b: number, d = 1e-6) => assert.ok(Math.abs(a - b) <= d, `${a} is not ${b}`);

test("the frozen numbers are whole, and only the kinds that passed may write a BUY", () => {
  for (const l of ["NFL", "NHL"] as const) {
    const f = FITS[l].score;
    assert.equal(f.r.length, f.minutes.length);
    assert.ok(f.r.every((r) => r.length === LEADS[l]));
    assert.deepEqual([f.all[0], f.all.at(-1)], [1, 0]);
    assert.deepEqual([...FITS[l].passed], ["winner", "total"]);
    assert.deepEqual([...FITS[l].passed], H.kinds.filter((k) => k.league === l && k.passes).map((k) => k.kind));
    assert.ok(START[l].totals.length >= 500);
  }
  for (const k of H.kinds) assert.equal(k.passes, k.better && k.calibrated);
});
test("points still to come add up to one with the right mean", () => {
  for (const [l, m] of [["NFL", 11.5], ["NHL", 1.4]] as Array<[League, number]>) {
    const f = pointsLeft(m, FITS[l].score.mix);
    near(f.reduce((a, b) => a + b, 0), 1, 1e-6);
    near(f.reduce((a, p, i) => a + p * i, 0), m, 1e-4);
  }
});
test("the chance follows the score and the clock", () => {
  const b = { home: 3.1, away: 2.9 }, p = (played: number, h: number, a: number, q = home) => scoreChances("NHL", FITS.NHL.score, b, { played, home: h, away: a }, [q])[0];
  assert.ok(p(50, 2, 1) > p(20, 2, 1) && p(20, 2, 1) > p(20, 1, 1) && p(20, 1, 1) > p(20, 1, 2));
  near(p(30, 2, 1) + p(30, 2, 1, away), 1);
  assert.ok(p(59.9, 3, 1) > 0.99);
  const total: Ask = { kind: "total", side: "over", line: 5.5 };
  assert.ok(p(40, 3, 2, total) > p(40, 1, 0, total));
  const level = p(60, 2, 2);
  assert.ok(level > 0.4 && level < 0.6, "level at the end: overtime's shares");
  near(beforeChances("NHL", FITS.NHL.score, b, [home])[0] + beforeChances("NHL", FITS.NHL.score, b, [away])[0], 1);
  assert.ok(paceChances("NHL", FITS.NHL.score, b, { played: 30, home: 3, away: 0 }, [home])[0] > 0.95);
  assert.equal(cameTrue(home, { home: 20, away: 20 }), null);
  assert.equal(cameTrue({ kind: "spread", side: "away", line: -3.5 }, { home: 23, away: 20 }), true, "away +3.5 when home wins by 3");
  assert.equal(alreadyPast(total, { home: 4, away: 2 }), true);
});

const now = Date.parse("2027-01-10T01:05:00Z"), at = (min: number) => new Date(now - min * 60_000).toISOString();
const q = { venue: "polymarket", bid: 0.5, ask: 0.52, bidSize: 1000, askSize: 1000, feeRate: 0, seenAt: at(3) };
test("a BUY of 'score-v1' needs every registered limit; otherwise the reason is kept", () => {
  const f = (p: number, o: object = {}, score = 0, passed = true) => buyOf(p, { ...q, ...o }, now - score * 60_000, now, passed);
  assert.deepEqual([f(0.6).side, f(0.6).cost, f(0.4).side], ["yes", 0.52, "no"]);
  assert.match(f(0.6, {}, 0, false).why!, /did not pass/);
  assert.match(f(0.53).why!, /4 cents/);
  assert.match(f(0.6, {}, 21).why!, /score is too old/);
  assert.match(f(0.6, { seenAt: at(21) }).why!, /price is too old/);
  assert.match(f(0.6, { seenAt: at(18) }).why!, /too far apart/);
  assert.match(f(0.7, { bid: 0.4 }).why!, /bid and ask/);
  assert.match(f(0.7, { askSize: 10 }).why!, /\$25/);
  assert.match(f(0.7, { seenAt: null }).why!, /time/);
  assert.equal(f(0.7, { askSize: null }).side, "yes", "no size given: written");
});
test("the line on a row gives the chance for that side, or says the BUY does not know the score", () => {
  const l: ScoreLine = { league: "NHL", kind: "winner", pre: false, startsAt: at(95), p: 0.7, home: 3, away: 2, homeName: "Panthers", awayName: "Bruins", clock: "period 3, 8:12 left", scoreAt: at(4), why: null };
  assert.equal(scoreWords(l, "yes", now), "Our own chance with the score (Bruins 2, Panthers 3, period 3, 8:12 left, read 4 min ago): 70% for this side. Untested on live games.");
  assert.match(scoreWords(l, "no", now)!, /: 30% for this side/);
  assert.match(scoreWords(l, null, now)!, /: 70% for this outcome/);
  assert.equal(scoreWords(l, "yes", now + SHOW_MIN * 60_000), `This BUY does not know the score: it was last read ${SHOW_MIN + 4} minutes ago.`);
  assert.equal(scoreWords({ ...l, p: null, why: "overtime is not part of the test" }, "yes", now), "This BUY does not know the score: overtime is not part of the test.");
  assert.equal(scoreWords({ ...l, p: null, why: "x" }, null, now), null, "under NO BET nothing is said when there is no chance");
});
