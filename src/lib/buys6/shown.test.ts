// buys6: the one function every page reads for a stock's BUY word (register 2026-12-28-buys6-strict-buy-shown). Pure.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import * as W from "./shown.ts";
import { shownToday, shownVerdict, shownWordOf } from "./shown-views.ts";
import { S1 } from "../buys1/strict.ts";
import { buys1Strict } from "../buys1/words.ts";
import { REASON_WORDS } from "../signals/asset-signal.ts";
import type { TodayView } from "../signals/today.server.ts";
import { betCalls } from "./check.server.ts";

const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
const D = "2027-02-02", BEFORE = "2027-02-01";
const day = (o: Partial<W.StrictDay> = {}): W.StrictDay => ({ day: D, at: "", up: true, laggard: null, names: [["OK", "Ok Corp", 50]], missed: { FAR: -20, WEAK: -12 }, other: ["FUND"], ...o });
const checks = (o: Partial<W.Checks> = {}): W.Checks => ({ up: true, strong: true, close: 5, dvBasis: "usual", dollarVol: 2e7, laggard: false, trust: false, otherClass: false, high: true, min: { close: S1.close, dv: S1.dv }, ...o });

test("a stock is a BUY only when its session's answer names it; the others say what they miss", () => {
  const code = (symbol: string, c: number, o: { day?: string; kind?: string | null } = {}) => W.shownCode({ symbol, day: o.day ?? D, code: c as never, kind: o.kind }, [day()]);
  assert.equal(code("OK", 1), 2);
  assert.equal(code("FAR", 2), -20);
  assert.equal(code("NEW", 2), W.NOT_CHECKED, "a BUY the answer does not hold is not one");
  // buys9: one word per stock at a time, the newest checked close's, drawn with that close's date (buys9/changeover.test.ts).
  assert.deepEqual(W.wordOf({ symbol: "OK", day: BEFORE, code: 2 }, [day()]), { code: 2, day: D });
  assert.equal(W.codeOn("OK", BEFORE, [day()]), W.NOT_CHECKED, "a comparison of two sessions reads each one's own answer");
  assert.equal(code("DOWN", -1), -1);
  assert.equal(code("FUND", 1), 1);
  assert.equal(code("ANY", 2, { kind: "fund" }), 2, "a fund keeps the older rule");
  assert.equal(code("ANY", 2, { kind: "stock" }), W.NOT_CHECKED);
  assert.equal(W.shownCode({ symbol: "OK", day: D, code: 2 }, null), W.NOT_CHECKED, "an answer that could not be read calls nothing a BUY");
  assert.equal(W.missLine(-20), "Not a BUY: more than 5% below its 52-week high.");
});

test("the first condition missed, in the registered order; unknown is a miss", () => {
  assert.equal(W.firstMiss(checks()), null);
  const cases: Array<[Partial<W.Checks>, number]> = [[{ up: false, strong: false }, -11], [{ strong: false, close: 1 }, -12], [{ close: 4.99 }, -13], [{ dvBasis: "session" }, -14], [{ dollarVol: null }, -14], [{ dollarVol: 1.99e7 }, -15], [{ laggard: true }, -16], [{ trust: true }, -17], [{ otherClass: true }, -18], [{ high: null }, -19], [{ high: false }, -20]];
  for (const [o, c] of cases) assert.equal(W.firstMiss(checks(o)), c, JSON.stringify(o));
  for (let c = -21; c <= -11; c++) assert.ok(REASON_WORDS[c], String(c));
});

test("the words: down market, laggard check not running, not checked, empty, and the past figure from the stored run", () => {
  assert.match(W.strictNote([day()], D), /^The laggard check starts in January 2027\. Stock calls use a stricter rule/);
  assert.doesNotMatch(W.strictNote([day({ laggard: "2027-01-29" })], D), /laggard/);
  assert.equal(W.emptyLine([day({ up: false, names: [] })], D), `No stock is a BUY at the ${D} close: SPY is not above its 200-day average.`);
  assert.equal(W.emptyLine([day({ names: [] })], D), `No stock met the stricter rule at the ${D} close.`);
  assert.match(W.emptyLine([], D), /has not been checked/);
  const mean = Number((buys1Strict as any).confirmation.spy.mean);
  assert.ok(mean < 0);
  assert.ok(W.PAST_LINE.includes(`${Math.abs(mean * 100).toFixed(2)}%`), String(mean));
  for (const s of [W.RULE_LINE, W.PAST_LINE, W.OTHERS_LINE, W.LAGGARD_PENDING]) assert.doesNotMatch(s, /better|more accurate|proven/i);
});

test("Today's view: counts, list and codes follow the shown word; the stored view is not changed", () => {
  const lite = (s: string, v: number) => ({ s, n: s, r: "buy", score: 5, why: "Uptrend.", rule: "", tested: false, note: "", close: 10, day: D, v, reason: "strong" });
  const view = { day: D, at: "", source: "", scanned: 5, read: 5, counts: { buy: 3, watch: 0, none: 0, sell: 1 }, boardAt: null, all: { OK: ["buy", 5.4, 2], FAR: ["buy", 5.9, 2], LOW: ["buy", 4.1, 1], DOWN: ["sell", -5, -1] }, top: [lite("FAR", 2)], assets: null } as unknown as TodayView;
  const kept = JSON.stringify(view);
  const x = shownToday(view, [day({ missed: { FAR: -20, LOW: -12 } })]);
  assert.equal(JSON.stringify(view), kept);
  assert.deepEqual(x.counts, { buy: 1, watch: 2, none: 0, sell: 1 });
  assert.equal(x.all.FAR[2], -20);
  assert.ok(x.all.FAR[1] < x.all.OK[1] && x.all.LOW[1] < x.all.OK[1]);
  assert.deepEqual(x.top.map((r) => [r.s, r.r]), [["FAR", "watch"], ["OK", "buy"]], "a named stock below the stored strongest list is added");
  assert.match(x.top[0].why, /^Not a BUY: more than 5% below its 52-week high\./);
});

test("Undervalued and the Signal card read the same code", () => {
  const v = { buy: true, word: "BUY", strength: "strong", code: 2, reason: "", reading: "buy", honesty: "" } as const;
  assert.deepEqual([shownVerdict(v, { symbol: "FAR", day: D }, [day()]).word, shownVerdict(v, { symbol: "OK", day: D }, [day()]).word], ["NOT A BUY", "BUY"]);
  assert.equal(shownVerdict(v, { symbol: "ETF", day: D, kind: "fund" }, []).word, "BUY");
  assert.deepEqual([shownWordOf({ symbol: "OK", day: D, card: null }, [day()]).buy, shownWordOf({ symbol: "FAR", day: D, card: null }, [day()]).reason, shownWordOf({ symbol: "ZZ", day: D, card: null }, [day()]).buy], [true, REASON_WORDS[-20], false]);
});

test("no record's writer reads the shown word", () => {
  const files = ["signals/today.server.ts", "signals/forward.ts", "signals/grade.server.ts", "screener-forward.ts", "screener-forward.server.ts", "swing.server.ts", "swing2.server.ts", "learn/ratings.server.ts", "learn/laggard.server.ts", "learn/learn5-formula.server.ts", "buys1/strict.ts", "buys1/strict.server.ts", "sig4/value-in-force.server.ts", "bet-verdict-job.server.ts"];
  for (const f of files) assert.doesNotMatch(read(`../${f}`), /buys6\/|readStrictDays|shownCode/, f);
});

test("bets: every surface reads the gated verdicts; the ungated ones feed the records only", () => {
  const lib = new URL("../", import.meta.url);
  const files = readdirSync(lib, { recursive: true }).map(String).filter((f) => /\.tsx?$/.test(f) && !/\.test\./.test(f));
  const users = files.filter((f) => /\b(rawVerdicts|ladderVerdicts)\(/.test(read(`../${f}`))).sort();
  // kpm151/count.server.ts counts both sides of the gate for /api/jobs?mode=kpm151-buys and draws nothing.
  assert.deepEqual(users, ["bet-verdict-job.server.ts", "bets-board.server.ts", "kpm151/count.server.ts"]);
  // buys14: the verdicts without our own forecasts are the record writer's, and no page's.
  assert.deepEqual(files.filter((f) => /\brecordVerdicts\(/.test(read(`../${f}`))).sort(), ["bet-verdict-job.server.ts", "bets-board.server.ts"]);
  const got = betCalls(new Map([["kalshi|A", { call: "NO BET", kind: null, edges: [] }], ["kalshi|B", { call: "BUY YES", kind: "cross", edges: [] }], ["polymarket|C", { call: "BUY NO", kind: "history", edges: [] }]]));
  assert.deepEqual(got, { markets: 3, calls: { "kalshi NO BET": 1, "kalshi cross": 1, "polymarket history": 1 }, historyOnly: 1 });
});
