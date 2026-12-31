// algo30: the look-back's parts.   node --experimental-strip-types --test src/lib/algo30/algo30.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createElement as h, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { clustered, decimalOf, gamesOf, judge, rowsOf } from "../../../research/algo30/devig.ts";
import { looksOf } from "../algo10/calendar.ts";
import { readingGrade } from "../plain/readability.ts";
import { LEDGER, verdictFor, verdictState, type RegisterEntry, type Verdict } from "../test-ledger.ts";
import { tsxImports, wordsOf } from "../test-tsx.ts";
import { countOf, isLive, passOf } from "./count.ts";
import { devigTwoWay } from "./devig-results.ts";
import { GUESSES, guessTable } from "./guesses.ts";
import { ASKS, nextAnswers } from "./next-answers.ts";
import { standingOf, standingWords } from "./standing.ts";
import { agreementOf, compareRanking } from "./value-ranking.ts";

tsxImports();
const { StandingCard, dayWords } = await import("../../components/standing.tsx");
const register = (JSON.parse(readFileSync(new URL("../../../research/register.json", import.meta.url), "utf8")) as { entries: RegisterEntry[] }).entries;
const by = new Map(register.map((e) => [e.id, e]));
const judged = await Promise.all(register.map(async (e) => ({ id: e.id, verdict: (await verdictFor(e.id, register)).verdict })));
const DAY = "2026-12-31", CLOSED = "2026-12-31-algo30-three-tests-will-not-be-run";

test("a closed test is neither a pass nor a fail, gives its reason, and still counts as tried", async () => {
  const ids = (by.get(CLOSED)!.closed as Array<{ id: string }>).map((c) => c.id);
  assert.equal(ids.length, 3);
  for (const id of ids) {
    const v = await verdictFor(id, register);
    assert.equal(v.verdict, "will not be run");
    assert.equal(verdictState(v.verdict), "closed");
    assert.match(v.said ?? "", /^Closed on 2026-12-31 without a run: neither a pass nor a fail\. /);
    assert.equal((await verdictFor(id, register.filter((e) => e.id !== CLOSED))).verdict, "not yet run", "closed by the entry, not by hand");
  }
  // every place that corrects for the number of tries lists what it leaves out; a closed test is on none of those lists
  for (const f of ["whole-register.mjs", "m6-register-fdr.mjs", "audit21-register-fdr.mjs"]) assert.doesNotMatch(readFileSync(new URL(`../../../scripts/${f}`, import.meta.url), "utf8"), /will not be run/, f);
  const closed = register.flatMap((e) => (Array.isArray(e.closed) ? (e.closed as Array<{ id: string }>).map((c) => c.id) : []));
  assert.deepEqual(judged.filter((j) => j.verdict === "will not be run").map((j) => j.id).sort(), [...closed].sort(), "every test a dated entry closed, and no other");
  for (const { id } of by.get(CLOSED)!.notClosed as Array<{ id: string }>) assert.notEqual((await verdictFor(id, register)).verdict, "will not be run");
});

test("the count: a pass on past days is never counted as one on new days, and a good chance never as a gain", () => {
  const e = (id: string, strategyMap: unknown): RegisterEntry => ({ id, strategyMap });
  const xs = [e("x-a-history", [["OWN", "w", "score"]]), e("x-b-history", [["REV", "L K", "after"]]), e("x-c-forward", [["OWN", "km", "after"]]), e("x-d-forward", [["OWN", "w", "score"]]), e("x-walkforward-family", "size"), e("x-e-history", [["REV", "L", "after", "did not pass"], ["REV", "C", "before"]])];
  const c = countOf(xs, xs.map((x) => ({ id: x.id, verdict: (x.id === "x-d-forward" ? "running" : "passed") as Verdict })));
  assert.deepEqual(c.past, { money: 1, chance: 1, "size of moves": 1, other: 1 });
  assert.deepEqual(c.live, { money: 1, chance: 0, "size of moves": 0, other: 0 });
  assert.deepEqual([c.liveOpen, c.liveJudged], [1, 1]);
  assert.deepEqual(passOf(xs[1], "passed").areas, ["Stocks and funds", "Coins"]);
  assert.match(standingWords(c).lead, /^1 thing has made money after costs on days still to come/);
  assert.equal(isLive("2026-12-01-walkforward-family"), false);
  const real = countOf(register, judged), all = Object.values(real.states).reduce((a, b) => a + b, 0), kinds = [real.past, real.live].flatMap((k) => Object.values(k)).reduce((a, b) => a + b, 0);
  assert.equal(all, register.length);
  assert.equal(kinds, real.states.pass + real.states.part, "every pass is counted once");
});

test("our guesses: each number is in its entry, and none is about an open test", () => {
  for (const [id, , told] of GUESSES) {
    const said = JSON.stringify(by.get(id)?.expected ?? "");
    for (const [n] of told) assert.ok(said.includes(`${n}%`) || said.includes(`${100 - n}%`), `${id}: ${n}`);
    assert.notEqual(verdictState(judged.find((j) => j.id === id)!.verdict), "open", id);
  }
  const t = guessTable();
  assert.equal(t.tens.reduce((s, r) => s + r.guesses, 0), t.total.guesses);
  assert.equal(t.areas.reduce((s, r) => s + r.right, 0), t.total.right);
});

test("the next answers: every test is in the register with a day of its own, in order, and one with an answer drops off", () => {
  for (const id of ASKS.flatMap((a) => a.ids)) { assert.ok(by.has(id) && id in LEDGER, id); assert.ok(looksOf(by.get(id)!).length, `${id} has no day`); }
  const next = nextAnswers(register, () => true, DAY), dated = next.filter((n) => !n.count);
  assert.equal(next.length, ASKS.length);
  assert.deepEqual(dated.map((n) => n.day), dated.map((n) => n.day).sort());
  assert.ok(next.filter((n) => n.money).every((n) => n.main && /practice/.test(n.ask)));
  // only cards may name an amount, and only their own entries say so
  for (const a of ASKS) assert.equal(a.money === true, a.ids.every((id) => /cards-forward$/.test(id)), a.ask);
  const gone = ASKS[0].ids[0];
  assert.equal(nextAnswers(register, (id) => id !== gone, DAY).length, ASKS.length - 1);
  const props = "2026-12-28-bp13-props-after-fees-forward", at = (d: string) => nextAnswers(register, (id) => id === props, d)[0];
  const [first, second] = looksOf(by.get(props)!).map((l) => l.date);
  assert.deepEqual([at(first).day, at(first).again], [first, second]);
  assert.equal(at(second).day, second);
  assert.equal(nextAnswers(register, () => true, "2099-01-01").length, 0);
  // a question read on one day must really be one day
  for (const a of ASKS) assert.equal(new Set(a.ids.map((id) => looksOf(by.get(id)!)[0].date)).size, 1, a.ask);
  for (const a of ASKS) assert.ok(readingGrade(`${a.ask} ${a.yes} ${a.no}`) <= 9, `${a.ask} ${readingGrade(`${a.ask} ${a.yes} ${a.no}`)}`);
});

test("the card: the plain answer first, no broken word, and no promise", () => {
  const draw = (view: unknown) => wordsOf(renderToStaticMarkup(h(StandingCard as ComponentType<Record<string, unknown>>, { view, year: "2026" })));
  const view = standingOf(register, judged, DAY), t = draw(view);
  assert.ok(t.startsWith(standingWords(view.count).lead));
  assert.doesNotMatch(t, /NaN|undefined|null|Infinity|guarantee|\bsure win/);
  assert.match(t, /Decides money/);
  assert.match(draw({ ...view, next: [] }), /How good were our own guesses/);
  assert.equal(dayWords("2027-02-17", "2027"), "Feb 17");
  assert.equal(dayWords("2028-01-08", "2027"), "Jan 8, 2028");
});

const HEAD = "game_id,season,week,gameday,gametime,away_score,home_score,result,away_moneyline,home_moneyline";
test("the margin test's program: what it leaves out, by hand", () => {
  assert.deepEqual([decimalOf("150"), decimalOf("-200"), decimalOf("99"), decimalOf("NA"), decimalOf("")], [2.5, 1.5, null, null, null]);
  const g = gamesOf(rowsOf([HEAD, "b,2020,1,2020-09-02,13:00,10,20,10,150,-200", "a,2020,1,2020-09-01,13:00,20,10,-10,150,-200", "c,2020,1,2020-09-03,13:00,10,10,0,150,-200", "d,2020,1,2020-09-03,13:00,10,20,-10,150,-200", "e,2020,1,2020-09-03,13:00,10,20,10,NA,-200", "f,2020,1,2020-09-03,13:00,10,20,10,-300,-300", "g,2026,1,2026-09-03,13:00,10,20,10,150,-200", "h,2020,1,2020-09-03,13:00,,,,150,-200"].join("\n")));
  assert.deepEqual(g.left, { tie: 1, "result and scores disagree": 1, "missing or unreadable line": 1, "margin outside 0 to 25%": 1, "season not finished": 1, "no final score": 1 });
  assert.deepEqual(g.games.map((x) => [x.key.slice(-1), x.home]), [["a", false], ["b", true]]);
  assert.ok(Math.abs(g.games[0].plain - (2 / 3) / (2 / 3 + 0.4)) < 1e-12 && g.games[0].power > g.games[0].plain);
  // clusters by hand: means 2; sums -2+0 = -2 and 2; 2/1 x 8 = 16, root 4, over 3
  const c = clustered([0, 2, 4], ["x", "x", "y"]);
  assert.deepEqual([c.mean, c.clusters], [2, 2]);
  assert.ok(Math.abs(c.se! - 4 / 3) < 1e-12);
  assert.equal(judge(g.games).verdict, "too few to tell");
});

test("the margin test's stored result follows its own rule", () => {
  const r = devigTwoWay, halves = [r.logLoss.first, r.logLoss.second];
  assert.equal(r.verdict, !r.codeCheck.ok ? "void" : r.used < 2000 ? "too few to tell" : halves.every((x) => x.mean > 0 && x.t >= 2) ? "passed" : "did not pass");
  assert.equal(r.used + Object.values(r.left).reduce((a, b) => a + b, 0), r.read);
  assert.ok(JSON.stringify(by.get(r.reading)).includes(r.sha256));
  assert.match(r.secondProgram, / 0 differ$/);
});

test("the expected order of inputs beside the measured one", () => {
  assert.equal(agreementOf([1, 2, 3], [10, 20, 30]), 1);
  assert.equal(agreementOf([1, 2, 3], [30, 20, 10]), -1);
  assert.equal(agreementOf([1, 2], [5, 5]), null);
  assert.equal(compareRanking().length, 4);
});
