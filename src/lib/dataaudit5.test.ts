// dataaudit5 (owner 2026-12-14: "Run more audits on our data and formulas for any weaknesses and then implement those
// upgrades"). Failing-first tests, one per finding (research/dataaudit5-findings.md).
import { test } from "node:test";
import assert from "node:assert/strict";
import { eodTruth, auditTruth, auditDueDay } from "./accuracy-truth.ts";

// The live second-source run of Monday 2026-12-14 06:00Z (build 1b5e24d8): Friday 12-11's day change measured from a
// prior close that is Marketstack's stored Thursday close MINUS that stock's quarterly dividend (ADP 316.38 - 1.90 =
// 314.48; CME 320.43 - 1.30; DKS 130.07 - 1.25; GRMN 277.92 - 1.05; WMB 71.18 - 0.525: all ex-dividend on 12-11), and
// CYPH's 11.80 = 1.18 x 10 (a 1-for-10 reverse split effective 12-11). That is the exchange's convention: on the ex-day
// the reference close is adjusted. The board was right; the check compared an adjusted prior with a raw one.
const NOW = Date.parse("2026-12-14T06:00:00Z");
const asOf = Date.parse("2026-12-11T21:00:00Z");
const q = (id: string, price: number, prior: number) => ({ id, symbol: id, kind: "equity", price, change: price / prior - 1, asOf });

test("D1: on an ex-dividend day the board's prior close is the stored close less the dividend (no finding)", () => {
  const eod = new Map([["ADP", new Map([["2026-12-10", 316.38], ["2026-12-11", 311.3]])], ["CYPH", new Map([["2026-12-10", 1.18], ["2026-12-11", 10.03]])]]);
  const events = new Map([["ADP", new Map([["2026-12-11", { dividend: 1.9, split: 1 }]])], ["CYPH", new Map([["2026-12-11", { dividend: 0, split: 0.1 }]])]]);
  const tally: Record<string, number> = {};
  assert.deepEqual(eodTruth([q("ADP", 311.3, 314.48), q("CYPH", 10.03, 11.8)], eod, NOW, tally, events), []);
  assert.equal(tally["eod-prior"], 2);
  // Measured from the raw close on an ex-day is the finding now (the exchange's reference is the adjusted close).
  const raw = eodTruth([q("ADP", 311.3, 316.38)], eod, NOW, {}, events);
  assert.equal(raw.length, 1);
  assert.match(raw[0].text, /dividend 1\.9/);
  // No event stored and the same gap: still a finding (a wrong base is not explained away).
  const none = eodTruth([q("ADP", 311.3, 314.48)], eod, NOW, {}, new Map());
  assert.equal(none.length, 1);
});

test("D1b: before the ex-day's own row is stored, a dividend-sized drop with no stored event is a warning, a 10x is not", () => {
  // Thursday 12-17 in the session: Wednesday is stored, Thursday's row is not (it is read six hours after the close).
  const live = Date.parse("2026-12-17T16:00:00Z");
  const eod = new Map([["XYZ", new Map([["2026-12-16", 100]])]]);
  const quote = { id: "XYZ", symbol: "XYZ", kind: "equity", price: 99, change: 99 / 99.5 - 1, asOf: live };
  const f = eodTruth([quote], eod, live + 60_000, {}, new Map());
  assert.equal(f.length, 1);
  assert.equal(f[0].severity, "warn");
  assert.match(f[0].text, /not stored yet/);
  const tenfold = eodTruth([{ ...quote, change: 99 / 1000 - 1 }], eod, live + 60_000, {}, new Map());
  assert.equal(tenfold[0].severity, "fail");
});

test("D2: the daily price audit's age is judged in US sessions (Monday pre-market, Friday's audit is current)", () => {
  // It runs once a session day between 15:00 and 20:00 UTC.
  assert.equal(auditDueDay(NOW), "2026-12-11");
  assert.equal(auditDueDay(Date.parse("2026-12-14T19:00:00Z")), "2026-12-11", "Monday before the window closes: Friday's");
  assert.equal(auditDueDay(Date.parse("2026-12-14T22:30:00Z")), "2026-12-14");
  const fri = { at: "2026-12-11T15:20:00Z", rows: [{ id: "SPY", ok: true }] };
  assert.equal(auditTruth(fri, NOW).findings.length, 0, "63 hours old on a Monday morning is not stale");
  assert.equal(auditTruth(fri, Date.parse("2026-12-14T23:00:00Z")).findings[0].severity, "warn", "Monday's audit missing is");
  // Christmas Friday 12-25 is no session: Thursday 12-24's audit is current on Saturday.
  assert.equal(auditTruth({ at: "2026-12-24T15:10:00Z", rows: [] }, Date.parse("2026-12-26T12:00:00Z")).findings.length, 0);
});

import { withTimeBudget, BudgetExceeded } from "./time-budget.ts";

test("D3: a page's history read has a time budget: asked again once when slow, a plain error past the budget", async () => {
  // A first read that never answers and a second that answers: the second wins.
  let n = 0;
  const v = await withTimeBudget(() => (++n === 1 ? new Promise<string>(() => {}) : Promise.resolve("bars")), { askAgainMs: 20, totalMs: 200 });
  assert.equal(v, "bars");
  assert.equal(n, 2);
  // Neither answers: the wait ends at the budget with an error that says so (the page then offers "Ask again").
  await assert.rejects(withTimeBudget(() => new Promise<string>(() => {}), { askAgainMs: 10, totalMs: 40 }), (e: unknown) => e instanceof BudgetExceeded && /within 0 seconds \(asked 2 times\)/.test((e as Error).message));
  // A fast failure is retried at once, then its own error is the answer.
  let m = 0;
  await assert.rejects(withTimeBudget(() => { m++; return Promise.reject(new Error("Upstream 502")); }, { askAgainMs: 1000, totalMs: 2000 }), /Upstream 502/);
  assert.equal(m, 2);
  // A fast answer starts nothing more.
  let k = 0;
  assert.equal(await withTimeBudget(() => { k++; return Promise.resolve(1); }, { askAgainMs: 5, totalMs: 50 }), 1);
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(k, 1);
});

import { consolidate } from "./price-consensus.ts";
import { sessionCloseMs } from "./nyse-calendar.ts";

test("D4 (dataaudit4 M6b): on a closed market the price check chooses the session's close, not an after-hours IEX trade", () => {
  // The deployed AAPL page, Monday 12-14 06:40Z: big figure 338.65 (Yahoo, the 12-11 close) with "Price check: Alpaca
  // (IEX), agrees with 1 other" whose hover said Alpaca's 339.27 (a 17:38 ET IEX trade) was the print shown.
  assert.equal(sessionCloseMs("2026-12-11"), Date.parse("2026-12-11T21:00:00Z"));
  assert.equal(sessionCloseMs("2026-07-02"), Date.parse("2026-07-02T20:00:00Z"));
  assert.equal(sessionCloseMs("2026-11-27"), Date.parse("2026-11-27T18:00:00Z"), "the day after Thanksgiving closes at 13:00");
  assert.equal(sessionCloseMs("2026-12-12"), null);
  const now = Date.parse("2026-12-14T06:40:00Z");
  const prints = [
    { source: "Alpaca (IEX)", price: 339.27, asOf: 1797023935888, readAt: now },
    { source: "Yahoo", price: 338.65, asOf: 1797022801000, readAt: now },
  ];
  const c = consolidate(prints, "stock", now, false, sessionCloseMs("2026-12-11"));
  assert.equal(c.source, "Yahoo");
  assert.equal(c.price, 338.65);
  assert.equal(c.prints.find((p) => p.source === "Alpaca (IEX)")?.verdict, "after hours");
  assert.match(c.why, /after the close/);
  // Only an after-hours print: it stands (nothing else to show), said so.
  const only = consolidate([prints[0]], "stock", now, false, sessionCloseMs("2026-12-11"));
  assert.equal(only.source, "Alpaca (IEX)");
  // Without the close time (older callers) nothing changes.
  assert.equal(consolidate(prints, "stock", now, false).source, "Alpaca (IEX)");
});

import { vacuousTruth } from "./accuracy-truth.ts";

test("D5: the second-source check cannot pass on nothing: a thin comparison is a finding, not a green", () => {
  // 1,935 board stocks; 818 compared on 12-14. A store that went empty would have compared 0 and reported 0 wrong.
  assert.deepEqual(vacuousTruth({ "eod-prior": 818, "eod-close": 818, "price-audit": 14 }, 1935, true), []);
  const empty = vacuousTruth({}, 1935, true);
  assert.equal(empty.length, 2);
  assert.ok(empty.every((f) => f.severity === "warn"));
  assert.match(empty[0].text, /0 of 1935/);
  // The board itself not read is a finding too.
  assert.match(vacuousTruth({}, 0, true)[0].text, /board/);
  // A stale price audit already says so: no second line for it.
  assert.equal(vacuousTruth({ "eod-prior": 900 }, 1935, false).length, 0);
});

test("D5b: no stored price audit is a warning, not a silent pass", () => {
  const a = auditTruth(null, NOW);
  assert.equal(a.findings.length, 1);
  assert.equal(a.findings[0].severity, "warn");
});

import { splitFactorAfter, onTodaysBasis } from "./split-after.ts";

test("D6 (dataaudit4 M12): a House trade's stored price is put on today's share basis when a split came after it was read", () => {
  // Read 2026-06-10 at $500; a 10-for-1 split on 2026-06-20; today $52: since the trade +4%, not -89.6%.
  const splits = [{ day: "2026-06-20", factor: 10 }, { day: "2026-06-20", factor: 10 }, { day: "2025-01-02", factor: 2 }];
  const f = splitFactorAfter(splits, "2026-06-10", "2026-12-14");
  assert.equal(f, 10, "the same split listed twice (two stores) counts once; a split before the read is already in the close");
  assert.ok(Math.abs(52 / onTodaysBasis(500, f)! - 1 - 0.04) < 1e-12);
  // A reverse split (1-for-10, factor 0.1) and a split dated after today (announced) are handled.
  assert.equal(splitFactorAfter([{ day: "2026-12-11", factor: 0.1 }, { day: "2027-01-05", factor: 2 }], "2026-12-01", "2026-12-14"), 0.1);
  assert.equal(splitFactorAfter([], "2026-12-01", "2026-12-14"), 1);
  assert.equal(splitFactorAfter(splits, null, "2026-12-14"), 1);
  assert.equal(onTodaysBasis(null, 10), null);
});

import { signedFixed } from "./signed-text.ts";
import { pctSigned } from "./strategic.ts";

test("D9: local signed formatters write no sign on a figure that rounds to zero (bugsweep3 signed-zero sweep)", () => {
  assert.equal(signedFixed(-0.04, 1), "0.0");
  assert.equal(signedFixed(0.04, 1), "0.0");
  assert.equal(signedFixed(-0.06, 1), "-0.1");
  assert.equal(signedFixed(1.234, 2), "+1.23");
  assert.equal(signedFixed(0, 0), "0");
  // Strategic materials' "since first action" (one of the 25 formatters moved onto it): -0.0004 read "-0.0%".
  assert.equal(pctSigned(-0.0004), "0.0%");
  assert.equal(pctSigned(0.123), "+12.3%");
});

import { basisWordsFor } from "./day-basis.ts";

test("D10: the Crypto lead line names the day basis its coins are measured on (not 'since 00:00 UTC' for all)", () => {
  assert.equal(basisWordsFor([{ kind: "crypto", feed: "BTC-USD" }, { kind: "crypto", venue: "kraken" }]), "since 00:00 UTC");
  assert.equal(basisWordsFor([{ kind: "crypto", feed: "BTC-USD" }, { kind: "crypto" }]), "each on its own basis (since 00:00 UTC or over the last 24 hours)");
  assert.equal(basisWordsFor([{ kind: "futures" }]), "from the previous session's close");
});

test("D1c: with no event stored, a gap equal to the stock's usual dividend is a warning, any other gap still fails", () => {
  const eod = new Map([["ADP", new Map([["2026-12-10", 316.38], ["2026-12-11", 311.3]])]]);
  const usual = new Map([["ADP", 1.9]]);
  const f = eodTruth([q("ADP", 311.3, 314.48)], eod, NOW, {}, new Map(), usual);
  assert.equal(f.length, 1);
  assert.equal(f[0].severity, "warn");
  assert.match(f[0].text, /usual dividend 1\.9/);
  const off = eodTruth([q("ADP", 311.3, 312.0)], eod, NOW, {}, new Map(), usual);
  assert.equal(off[0].severity, "fail");
});

test("D3b: the first history read's budget counts from navigation, never below the floor", async () => {
  const { budgetLeft } = await import("./time-budget.ts");
  assert.equal(budgetLeft(14_000, null), 14_000);
  assert.equal(budgetLeft(14_000, 3_000), 11_000);
  assert.equal(budgetLeft(14_000, 12_000), 4_000);
  assert.equal(budgetLeft(14_000, -5), 14_000);
});
