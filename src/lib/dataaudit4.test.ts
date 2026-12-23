// dataaudit4 (owner 2026-12-14: "I want 0 incorrect data on any tab"): the check's new rules and the figures fixed.
//
//   node --experimental-strip-types --test src/lib/dataaudit4.test.ts
import "../../scripts/no-real-fetch.mjs"; // audit16: no request leaves the machine (scripts/fetch-guard.test.mjs)
import { test } from "node:test";
import assert from "node:assert/strict";
import { checkAnswer } from "./accuracy-check.ts";
import { checkPageText, nyDay } from "./accuracy-dom.ts";

const NOW = Date.parse("2026-12-14T15:00:00Z");

test("M4: a No-side bet row's price is judged against 1 - the Yes middle (the 12-14 run's false alarm)", () => {
  // Polymarket 7681556 on the deployed today/buy answers: side no, price 0.63, Yes bid 0.37 ask 0.38.
  const row = { venue: "polymarket", id: "7681556", side: "no", price: 0.63, bid: 0.37, ask: 0.38 };
  assert.deepEqual(checkAnswer(row, NOW).filter((f) => f.rule === "bet-mid"), []);
  // The same price on the Yes side is 25 cents from the middle: still flagged.
  assert.equal(checkAnswer({ ...row, side: "yes" }, NOW).filter((f) => f.rule === "bet-mid").length, 1);
});

test("page text: a value that is not a number, a chance over 100%, a negative volume, a future 'as of' date", () => {
  const rules = (t: string) => checkPageText(t, NOW).map((f) => f.rule);
  assert.deepEqual(rules("Gain NaN%"), ["dom-number"]);
  assert.deepEqual(rules("Gain Infinity%"), ["dom-number"]);
  assert.deepEqual(rules("price $undefined"), ["dom-number"]);
  assert.deepEqual(rules("142% chance of rain"), ["dom-chance"]);
  assert.deepEqual(rules("Chance: 101.5%"), ["dom-chance"]);
  assert.deepEqual(rules("64% chance"), []);
  assert.deepEqual(rules("Volume -1,200"), ["dom-volume"]);
  assert.deepEqual(rules("Read -3 min ago"), ["dom-ago"]);
  assert.deepEqual(rules("As of Dec 20, 2026"), ["dom-date"]);
  assert.deepEqual(rules("As of Dec 15, 2026"), [], "tomorrow in New York is inside the one-day slack");
  assert.deepEqual(rules("Earnings Jan 28, 2027"), [], "a schedule is not a stamp");
  // The 12-14 run's false alarms: a schedule later in the sentence, a release calendar, a register id.
  assert.deepEqual(rules("none settled yet. Judged once on 2027-06-30; until then"), []);
  assert.deepEqual(rules("Friday 3:30 p.m. ET, positions as of Tuesday 2026-12-15. Schedule"), []);
  assert.deepEqual(rules("2026-12-06-paper-market-making the settled value"), []);
  assert.deepEqual(rules("Read 2026-12-20"), ["dom-date"]);
  assert.deepEqual(rules("Change -0.00%"), ["dom-minus-zero"]);
  assert.deepEqual(rules("Change -0.05%"), []);
  assert.deepEqual(rules("undefined-behaviour is a word"), []);
});

test("nyDay is the New York calendar day", () => {
  assert.equal(nyDay(Date.parse("2026-12-15T03:00:00Z")), Date.UTC(2026, 11, 14));
  assert.equal(nyDay(Date.parse("2026-12-15T06:00:00Z")), Date.UTC(2026, 11, 15));
});

import { backdropOf } from "./after-hours.ts";

test("M1: the overnight backdrop's day change is against the previous session, not the close before a 2-day window", () => {
  // Yahoo's spark at range=2d leaves previousClose out; chartPreviousClose is the close BEFORE the first of the two
  // sessions. Nikkei: session 1 closes 100 -> 102, session 2 closes 102 -> 103.02 (+1%); chartPreviousClose 100.
  const t0 = Date.parse("2026-12-11T00:00:00Z") / 1000; // 09:00 Tokyo, Friday
  const t1 = Date.parse("2026-12-14T00:00:00Z") / 1000; // 09:00 Tokyo, Monday
  const timestamp = [t0, t0 + 3600, t0 + 2 * 3600, t1, t1 + 3600, t1 + 2 * 3600];
  const close = [100.5, 101, 102, 102.5, 103, 103.02];
  const r = { meta: { regularMarketPrice: 103.02, chartPreviousClose: 100, regularMarketTime: t1 + 5 * 3600 }, timestamp, indicators: { quote: [{ close }] } };
  const day = backdropOf("^N225", "Nikkei", "day change", r, "2026-12-11", Date.parse("2026-12-14T06:00:00Z"));
  assert.equal(day.ref, 102);
  assert.ok(Math.abs(day.move! - 0.01) < 1e-9, `move ${day.move}`);
  // A previousClose when Yahoo gives one still wins; a one-session window falls back to chartPreviousClose.
  assert.equal(backdropOf("^N225", "N", "day change", { ...r, meta: { ...r.meta, previousClose: 101.9 } }, "2026-12-11", Date.parse("2026-12-14T06:00:00Z")).ref, 101.9);
  const one = { ...r, timestamp: timestamp.slice(3), indicators: { quote: [{ close: close.slice(3) }] } };
  assert.equal(backdropOf("^N225", "N", "day change", one, "2026-12-11", Date.parse("2026-12-14T06:00:00Z")).ref, 100);
});

import { fromExtra, moveMultiple } from "./explosive-assets.ts";

test("M2: a currency's move multiple de-annualises its volatility by the sqrt(260) it was annualised with", () => {
  // sd of daily log moves 0.5%: the Fx tab now shows vol20 = 0.005 * sqrt(260) (dataaudit3 B4). A 1.0% day is 2.0 sd.
  const vol20 = 0.005 * Math.sqrt(260);
  const row = { id: "EURUSD=X", symbol: "EURUSD=X", name: "Euro / US dollar", changes: { price: 1.1, d1: Math.exp(0.01) - 1 }, vol20 } as never;
  const [r] = fromExtra([row], "currency", null);
  assert.ok(Math.abs((r as { unusual: number }).unusual - 2) < 1e-9, `currency multiple ${(r as { unusual: number }).unusual}`);
  // Commodities keep sqrt(252).
  assert.ok(Math.abs(moveMultiple(Math.exp(0.01) - 1, 0.005 * Math.sqrt(252))! - 2) < 1e-9);
});

import { eodTruth, eodSymbolOf, auditTruth, marketstackTruth } from "./accuracy-truth.ts";

test("second source: a board stock's prior close and close against Marketstack's stored end-of-day closes", () => {
  // Sunday 2026-12-13 15:00Z: AAPL's print is Friday 12-11 at the close; its day change is measured from Thursday 12-10.
  const NOW = Date.parse("2026-12-13T15:00:00Z");
  const asOf = Date.parse("2026-12-11T21:00:00Z");
  const eod = new Map([["AAPL", new Map([["2026-12-10", 200], ["2026-12-11", 202]])], ["BRK.B", new Map([["2026-12-10", 500], ["2026-12-11", 505]])]]);
  const good = [{ id: "AAPL", symbol: "AAPL", kind: "equity", price: 202, change: 0.01, asOf }];
  const tally: Record<string, number> = {};
  assert.deepEqual(eodTruth(good, eod, NOW, tally), []);
  assert.deepEqual(tally, { "eod-prior": 1, "eod-close": 1 });
  // A change measured from Wednesday's close (a two-session base) is wrong: 202 / 1.03 = 196.1 against 200.
  const twoDay = eodTruth([{ ...good[0], change: 0.03 }], eod, NOW);
  assert.equal(twoDay.length, 1);
  assert.equal(twoDay[0].rule, "eod-prior");
  assert.equal(twoDay[0].severity, "fail");
  // A price a cent off is inside tolerance; 1% off is not.
  assert.deepEqual(eodTruth([{ ...good[0], price: 202.01, change: 202.01 / 200 - 1 }], eod, NOW), []);
  assert.equal(eodTruth([{ ...good[0], price: 204.02, change: 204.02 / 200 - 1 }], eod, NOW)[0].rule, "eod-close");
  // Yahoo's BRK-B is Marketstack's BRK.B; indexes, other exchanges and coins are not compared.
  assert.equal(eodSymbolOf({ id: "BRK-B", symbol: "BRK-B", kind: "equity" }), "BRK.B");
  assert.equal(eodSymbolOf({ id: "^GSPC", symbol: "^GSPC", kind: "equity" }), null);
  assert.equal(eodSymbolOf({ id: "SHEL.L", symbol: "SHEL.L", kind: "equity" }), null);
  assert.equal(eodSymbolOf({ id: "BTC-USD", symbol: "BTC-USD", kind: "crypto" }), null);
  // In the session, the live price is not judged against a close that has not happened.
  const live = Date.parse("2026-12-15T16:00:00Z");
  const eod2 = new Map([["AAPL", new Map([["2026-12-14", 202]])]]);
  const t2: Record<string, number> = {};
  assert.deepEqual(eodTruth([{ id: "AAPL", symbol: "AAPL", kind: "equity", price: 210, change: 210 / 202 - 1, asOf: live }], eod2, live + 60_000, t2), []);
  assert.deepEqual(t2, { "eod-prior": 1 });
});

test("second source: the daily price audit's failed rows, and Marketstack's fields that did not pass", () => {
  const audit = { at: "2026-12-14T14:00:00Z", rows: [{ id: "BTC-USD", what: "Coinbase", ok: true, check: "price", text: "" }, { id: "EURUSD=X", what: "ECB fix", ok: false, check: "fix", text: "0.8% from the fix" }] };
  const a = auditTruth(audit, NOW);
  assert.equal(a.findings.length, 1);
  assert.equal(a.findings[0].severity, "fail");
  // dataaudit5 D2: staleness is judged in sessions; on Monday 15:00Z the newest due audit is Friday 12-11, so Thursday's is stale.
  assert.equal(auditTruth({ ...audit, at: "2026-12-10T15:30:00Z" }, NOW).findings[0].severity, "warn", "a stale audit is a warning, not a pass");
  assert.equal(marketstackTruth({ fields: { close: { pass: true }, split: { pass: false, n: 4 } } }).length, 1);
});

test("consensus: a market page's sources judged again; the picked print joins the cross-answer prices", () => {
  const prices = new Map<string, Array<{ price: number; path: string }>>();
  const at = NOW;
  const view = { id: "AAPL", cls: "stock", open: true, at, prints: [{ source: "Yahoo", price: 200, asOf: at - 1000, readAt: at }, { source: "Alpaca (IEX)", price: 210, asOf: at - 1000, readAt: at }] };
  const f = checkAnswer(view, NOW, {}, prices);
  assert.equal(f.filter((x) => x.rule === "consensus").length, 1);
  assert.equal(prices.get("AAPL")?.length, 1);
});

import { judgeQuotas } from "./api-quotas.ts";

test("M13: a keyed source counted past its limit does not say 'past 80% of the limit, watch' (Sources, GNews 185 of 100)", () => {
  const counts = { hour: {}, day: { "gnews.io": 185 }, month: {} } as never;
  const line = judgeQuotas(counts, () => true, new Map(), NOW).find((q) => q.id === "gnews")!;
  assert.equal(line.used, 185);
  assert.doesNotMatch(line.text, /past 80% of the limit, watch/);
  assert.match(line.text, /over the limit/);
});

import { crossCheckChanges, type ChangeSeen } from "./accuracy-check.ts";

test("M1 standing rule: the backdrop's day change against the board's for the same session", () => {
  const changes = new Map<string, ChangeSeen[]>();
  const at = Date.parse("2026-12-11T06:30:00Z");
  checkAnswer([{ id: "^N225", symbol: "^N225", kind: "futures", price: 57564.61, change: -0.0124, asOf: at }, { id: "^N225", move: -0.0376, lastAt: at + 900_000, basis: "day change", label: "Nikkei 225" }], NOW, {}, undefined, "$", { changes });
  const f = crossCheckChanges(changes);
  assert.equal(f.length, 1);
  assert.equal(f[0].rule, "cross-change");
  // Printed on different sessions: not compared.
  const later = new Map<string, ChangeSeen[]>([["^N225", [{ change: 0.021, at: at + 3 * 86_400_000, path: "a", basis: "board" }, { change: -0.0376, at, path: "b", basis: "day change" }]]]);
  assert.deepEqual(crossCheckChanges(later), []);
});

import { barBasis, withBoardBasis } from "./tab-extras.ts";

// Rows and board quotes as the deployed Futures and Currencies tabs were given them on 2026-12-14 04:05Z (Actions run
// 49211584477, artifact answers/futures.json.gz and fx.json.gz), cut to the fields used.
const ZC = { id: "ZC=F", changes: { price: 443.75, lastAt: 1797221415000, d1: 0.03861907548273846, w1: 0.0011280315848842815, m1: -0.003928170594837299, y1: 0.028389339513325673, lo52: 402, hi52: 543, place52: 0.29609929078014185, closes: 502 }, closed: null };
const BZD = { id: "USDBZD", changes: { price: 2.000200033187866, lastAt: 1797217298000, d1: 0.03176914691294974, w1: 0.03039307235445099, m1: 0.026582782349982015, y1: 0.01632151554550476, lo52: 1.9386119842529297, hi52: 2.000200033187866, place52: 1, closes: 516 }, closed: { price: 1.9386119842529297, lastAt: 1796947200000, d1: -0.0009652310411225606, w1: null, m1: null, y1: null, lo52: null, hi52: null, place52: null, closes: 515 } };
const EUR = { id: "EURUSD", changes: { price: 1.0789813995361328, lastAt: 1797222044000, d1: 0.0025895641605560016, w1: -0.0029348539964665354, m1: -0.02356501204476147, y1: -0.08089127779353433, lo52: 1.0761945247650146, hi52: 1.2017642259597778, place52: 0.02219384727845788, closes: 516 }, closed: null };

test("M14: a Futures/Currencies row whose bars jump at the last step (a contract roll, a bad history) shows the board's day change and no bar-based periods", () => {
  // ZC=F: the bar before is the expired December contract (427.25); the board's change is against Friday's settlement
  // of the same contract. Corn did not rise 3.86% overnight.
  const zc = barBasis(ZC.changes as never, { price: 443.75, change: -0.000563063063063 });
  assert.ok(Math.abs(zc.d1! - -0.000563063063063) < 1e-12, `d1 ${zc.d1}`);
  assert.equal(zc.d1From, "board");
  assert.equal(zc.w1, null);
  assert.equal(zc.place52, null);
  // USD/BZD is fixed at 2.00: Yahoo's daily history sits near 1.94, so every bar-based figure is wrong.
  const [bzd] = withBoardBasis([BZD] as never[], [{ id: "USDBZD", kind: "fx", price: 2.0002, change: 0 }] as never[]) as Array<typeof BZD>;
  assert.equal(bzd.changes.d1, 0);
  assert.equal(bzd.changes.y1, null);
  assert.equal(bzd.closed, null, "the last full day rests on the same history");
  // EUR/USD: bars and board agree (0.26% vs 0.26%): untouched.
  const eur = barBasis(EUR.changes as never, { price: 1.079, change: 0.0026 });
  assert.equal(eur.d1, EUR.changes.d1);
  assert.equal(eur.d1From, undefined);
  // A live price alone (the old call) still only marks a bar far from the live price.
  assert.equal(barBasis(EUR.changes as never, 1.2).barOff, true);
});

test("dividend yields and option premiums re-derived from their own rows (as the deployed answers of 12-14 gave them)", () => {
  const frontline = { s: "FRO", p: 44.74, ttm: 8.370000000000001, yT: 0.1870809119356281, fwd: null, yF: null };
  assert.deepEqual(checkAnswer(frontline, NOW).filter((f) => f.rule === "yield"), []);
  assert.equal(checkAnswer({ ...frontline, yT: 0.0187 }, NOW).filter((f) => f.rule === "yield").length, 1);
  const googl = { id: "GOOGL261211C00300000", type: "C", strike: 300, spot: 289.44, otm: 0.036484245439469376, volume: 389, bid: 1.51, ask: 1.6, priceFrom: "mid", premium: 60489.50000000001 };
  assert.deepEqual(checkAnswer(googl, NOW).filter((f) => f.rule === "premium"), []);
  assert.equal(checkAnswer({ ...googl, premium: 6048.95 }, NOW).filter((f) => f.rule === "premium").length, 1);
  assert.equal(checkAnswer({ ...googl, otm: -0.036 }, NOW).filter((f) => f.rule === "premium").length, 1);
});

test("a release series' changes re-derived from its own prints (payrolls as given on 12-14)", () => {
  const prints = [{ month: "2026-11", value: -6, change: -150 }, { month: "2026-10", value: 144, change: 141 }, { month: "2026-09", value: 3, change: -183 }];
  assert.deepEqual(checkAnswer({ topic: "payrolls", prints }, NOW).filter((f) => f.rule === "release"), []);
  assert.equal(checkAnswer({ topic: "payrolls", prints: [{ ...prints[0], change: -6 }, ...prints.slice(1)] }, NOW).filter((f) => f.rule === "release").length, 1);
});

import { boardRow } from "./outside/exchange-board.ts";

test("M15: the Crypto board's gap between exchanges is not given for a market with a stale print or another token under the same ticker", () => {
  // As the deployed Crypto tab was given them on 12-14: HNT on Binance one trade of $28 at 4.67 against Coinbase 0.1865
  // ("+2,404%", top of "Widest gap"); TON 1.60 against 0.7682 with 4,001 trades (108%: not the same coin's price).
  const side = (last: number, trades: number | null, traded: number) => ({ last, open: last, high: last, low: last, traded, trades, volume30d: null });
  const hnt = boardRow("HNT-USD", side(0.1865, null, 51662), side(4.67, 1, 27.69));
  assert.equal(hnt.gap, null);
  assert.equal(hnt.gapNote, "thin");
  const ton = boardRow("TON-USD", side(0.7682, null, 165589), side(1.6, 4001, 434305));
  assert.equal(ton.gap, null);
  assert.equal(ton.gapNote, "apart");
  const btc = boardRow("BTC-USD", side(47253.65, null, 280225947), side(47313.33, 4001, 859325000));
  assert.ok(Math.abs(btc.gap! - (47313.33 / 47253.65 - 1)) < 1e-12);
  assert.equal(btc.gapNote, undefined);
});

import { dayBasis } from "./day-basis.ts";

test("M3: each coin's day change is named as it is measured (BTC from Yahoo: since 00:00 UTC, not 24 hours)", () => {
  // BTC-USD on 12-14: the board's -0.70% is against Yahoo's 00:00 UTC close; Coinbase's own 24-hour change was -1.74%.
  assert.equal(dayBasis({ kind: "crypto", feed: "BTC-USD" }), "utc-day");
  assert.equal(dayBasis({ kind: "crypto", venue: "kraken" }), "utc-day");
  assert.equal(dayBasis({ kind: "crypto" }), "rolling-24h");
  assert.equal(dayBasis({ kind: "crypto", venue: "okx" }), "rolling-24h");
  assert.equal(dayBasis({ kind: "equity", feed: "AAPL" }), "prior-close");
});

import { sideCost } from "./best-price.ts";
import { noPrice } from "./bet-format-num.ts";

test("coordinator 12-14: a No side's price is 1 - the Yes bid kept to the tick, not 0.06000000000000005", () => {
  // Polymarket 7681550 on Today / What to buy: Yes bid 0.94, so the No side costs 0.06. The check's "shows 0.06 vs
  // middle 0.945" was the check ignoring the side (fixed, M4); the answer's price itself is right but carried float noise.
  assert.equal(noPrice(0.94), 0.06);
  assert.equal(noPrice(0.37), 0.63);
  assert.equal(sideCost({ venue: "polymarket", id: "x", url: "", bid: 0.94, ask: 0.95, bidSize: null, askSize: null, feeRate: 0, settles: "", closesAt: null, seenAt: null } as never, "no")!.price, 0.06);
});
