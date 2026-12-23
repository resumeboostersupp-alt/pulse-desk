// The "too many Can't tell" round on the Explosive tab's assets list (2026-12-07): data gaps read from the history the
// site already holds, the figures checked against their sources, the tested model kept inside its registered list.
import "../../scripts/no-real-fetch.mjs"; // audit16: no request leaves the machine (scripts/fetch-guard.test.mjs)
import { test } from "node:test";
import assert from "node:assert/strict";
import { assetSentence, directionOf, fromCoins, fromExtra, futuresClass, inDirectionUniverse, isUnusual, leadOrder, moveMultiple, notReadWhy, reasonCounts, withHistories, type AssetRow } from "./explosive-assets.ts";
import { histReadings, tooNewWords } from "./explosive-history.ts";
import { calendarSeries, coinHistOf } from "./explosive-coin-history.server.ts";
import { DIR_RULE, TREND_ID, TREND_HORIZONS, DIR_CLASSES, failedTestsLine, rowLead, trendAgreeCall, type DirModelResults } from "./explosive-direction.ts";
import { explosiveDirectionTrend as TREND } from "./explosive-direction-trend-results.ts";
import { readFileSync } from "node:fs";
import { explosiveDirectionResults as DIR } from "./explosive-direction-results.ts";
import { forgetTabExtras, loadFxExtra, type ExtraRow } from "./tab-extras.server.ts";
import type { BoardRow } from "./outside/exchange-board.ts";

const changes = (o: Partial<ExtraRow["changes"]>): ExtraRow["changes"] => ({ price: 100, lastAt: 0, d1: 0, w1: 0, m1: 0, y1: 0, lo52: 80, hi52: 120, place52: 0.5, closes: 500, ...o });
const extra = (o: Partial<ExtraRow>): ExtraRow => ({ id: "KE=F", symbol: "KE=F", name: "Kansas City wheat", feed: "KE=F", group: "Grains and oilseeds", cot: null, changes: changes({}), vol20: 0.2, ...o });
/** A rising series with a little wiggle, oldest first. */
const walk = (n: number, start = 100) => Array.from({ length: n }, (_, i) => start * Math.pow(1.001, i) * (1 + 0.01 * Math.sin(i)));

test("micro currency futures are currencies, not commodities (M6A=F and M6B=F read 'commodity' on 12-07)", () => {
  assert.equal(futuresClass("Other", "M6A=F"), "currency");
  assert.equal(futuresClass("Other", "M6B=F"), "currency");
  assert.equal(futuresClass("Other", "MES=F"), "index");
  assert.equal(futuresClass("Other", "10Y=F"), "rates");
  assert.equal(futuresClass("Other", "HRC=F"), "commodity");
  assert.equal(futuresClass("Metals", "GC=F"), "commodity");
  // The group still decides when the root is not known.
  assert.equal(futuresClass("Stock indexes"), "index");
});

test("the unusual-move line is the registered one, on the log move: KE=F's +3.68% on a 28.87% year is 1.99, not an event", () => {
  const ke = moveMultiple(0.036809815950920255, 0.2887) as number;
  assert.ok(ke > 1.98 && ke < 2, `KE=F ${ke}`);
  const he = moveMultiple(0.0933, 0.4) as number;
  assert.ok(he > 3.5);
  const rows = fromExtra([extra({ changes: changes({ d1: 0.036809815950920255, place52: 0.41 }), vol20: 0.2887 })], (r) => futuresClass(r.group, r.feed), null);
  assert.equal(isUnusual(rows[0]), false);
  const lead = rowLead("commodity", directionOf(rows[0], 0.5).tally, directionOf(rows[0], 0.5).isEvent, DIR.vote, DIR.logit, directionOf(rows[0], 0.5).x, directionOf(rows[0], 0.5).scope);
  assert.equal(lead.word, "Can't tell");
  assert.equal(lead.reason, "no-event");
  assert.equal(moveMultiple(-1, 0.2), null);
});

test("a currency fixed to another is never unusual; an unfinished day is judged on the last full day", () => {
  const peg = fromExtra([extra({ id: "USDBSD", symbol: "BSD", name: "Bahamian dollar (fixed to the dollar)", feed: "USDBSD=X", group: "Currencies", changes: changes({ d1: 0.0361, place52: 0.94 }), vol20: 0.14 })], "currency", null)[0];
  assert.equal(peg.peg, true);
  assert.equal(peg.unusual, null);
  assert.equal(peg.place52, null);
  assert.equal(isUnusual(peg), false);
  assert.match(assetSentence(peg), /fixed exchange rate/);
  // USDBDT=X on 2026-12-08 03:51 UTC: early quote 125.23 against 120.27 at the last close (+4.1%), the last full day -0.3%.
  const bdt = fromExtra(
    [extra({ id: "USDBDT", symbol: "BDT", name: "Bangladeshi taka", feed: "USDBDT=X", group: "Currencies", changes: changes({ d1: 0.04126, place52: 1 }), closed: changes({ price: 120.27, d1: -0.00283, place52: 0.62 }), vol20: 0.165, closedVol20: 0.05 })],
    "currency",
    null,
  )[0];
  assert.ok(Math.abs((bdt.d1 as number) + 0.00283) < 1e-9);
  assert.equal(bdt.place52, 0.62);
  assert.equal(bdt.early, 0.04126);
  assert.equal(isUnusual(bdt), false);
  assert.match(assetSentence(bdt), /on the last full day.*early quote is \+4\.1% from that close; not a full day, not tested/);
});

test("the currency loader keeps the last full day apart when today's UTC bar is unfinished", async () => {
  forgetTabExtras();
  const NOW = Date.parse("2026-12-08T03:51:00Z");
  const DAY = 86400_000;
  const base = Date.parse("2026-12-07T00:00:00Z");
  const closes = walk(400, 0.968).map((c, i) => ({ t: base - (399 - i) * DAY, c }));
  closes.push({ t: Date.parse("2026-12-08T00:00:00Z"), c: closes[closes.length - 1].c * 1.036 });
  const out = await loadFxExtra({ items: [{ id: "USDBSD", symbol: "BSD", name: "Bahamian dollar (fixed to the dollar)", feed: "USDBSD=X" }] }, { now: () => NOW, closes: async () => closes, cot: async () => [], bank: async () => null, fed: async () => null, moreRates: async () => ({}) });
  const r = out.rows[0];
  assert.ok(Math.abs((r.changes.d1 as number) - 0.036) < 1e-9);
  assert.ok(r.closed && Math.abs((r.closed.d1 as number) - (closes[399].c / closes[398].c - 1)) < 1e-9);
  assert.equal(r.hist?.bars, 400);
  assert.equal(r.hist?.lastDay, "2026-12-07");
  assert.ok(r.hist?.r63 != null && r.hist?.mom12 != null && r.hist?.sd250 != null);
});

test("readings from a plain close series, and the words for too short a history", () => {
  const full = histReadings(walk(300), null, "yahoo", "2026-12-07");
  const c = walk(300);
  assert.ok(Math.abs((full.r63 as number) - (c[299] / c[236] - 1)) < 1e-12);
  assert.ok(Math.abs((full.mom12 as number) - (c[278] / c[47] - 1)) < 1e-12);
  assert.ok((full.sd250 as number) > 0);
  assert.equal(full.rvol, null);
  const young = histReadings(walk(100), null, "coinbase", "2026-12-07");
  assert.equal(young.mom12, null);
  assert.equal(young.sd250, null);
  assert.ok(young.r63 != null);
  assert.equal(tooNewWords(41, true), "too new: 41 days of history, needs 272");
});

test("coin candles: gaps keep the last close with no volume; the usual volume needs 30 full days", () => {
  const s = calendarSeries([{ day: 10, close: 1, volume: 5 }, { day: 12, close: 2, volume: 7 }]);
  assert.deepEqual(s.closes, [1, 1, 2]);
  assert.deepEqual(s.volume, [5, 0, 7]);
  const young = coinHistOf("ZETA", Array.from({ length: 6 }, (_, i) => ({ day: 20000 + i, close: 1 + i / 10, volume: 1000 })), null, null);
  assert.equal(young.bars, 6);
  assert.equal(young.usualVol30, null);
  const old = coinHistOf("ALGO", Array.from({ length: 300 }, (_, i) => ({ day: 20000 + i, close: walk(300)[i], volume: i < 270 ? 100 : 200 })), null, null);
  assert.equal(old.usualVol30, 200);
  assert.equal(old.firstDay, "2024-10-04");
});

const coin = (o: Partial<BoardRow>): BoardRow => ({ id: "LINEA-USD", coin: "LINEA", coinbase: { last: 0.001691, open: 0.002371, high: null, low: null, traded: 170_942, trades: null, volume30d: 822_306_556 }, binance: { last: 0.0024, open: 0.00228, high: null, low: null, traded: 1_873_909, trades: null, volume30d: null }, changeCoinbase: -0.2868, changeBinance: 0.0524, gap: null, inRange: null, traded: 2_044_851, ...o });

test("coins: the busier venue's 24 hours, and the venues named when they disagree by 5 points", () => {
  const r = fromCoins([coin({})], null)[0];
  assert.equal(r.d1, 0.0524);
  assert.equal(r.price, 0.0024);
  assert.deepEqual(r.venues, { coinbase: -0.2868, binance: 0.0524, shown: "Binance" });
  assert.match(assetSentence(r), /Coinbase −28\.7%, Binance \+5\.2%: the venues disagree; Binance's is shown/);
  const same = fromCoins([coin({ changeBinance: -0.28, binance: { last: 0.0017, open: 0.00236, high: null, low: null, traded: 100, trades: null, volume30d: null } })], null)[0];
  assert.equal(same.d1, -0.2868);
  assert.equal(same.venues, null);
});

test("coins: a coin with fewer than 30 days of trading has no usual volume and is not unusual; an old one is measured on its candles", () => {
  const zeta: BoardRow = { id: "ZETA-USD", coin: "ZETA", coinbase: { last: 0.0573, open: 0.036, high: null, low: null, traded: 6_777_310, trades: null, volume30d: 170_838_529 }, binance: null, changeCoinbase: 0.5943, changeBinance: null, gap: null, inRange: null, traded: 6_777_310 };
  const before = fromCoins([zeta], null)[0];
  assert.ok((before.unusual as number) > 20, "Coinbase's 30-day total over 30 read 20.8 times usual");
  const young = coinHistOf("ZETA", Array.from({ length: 6 }, (_, i) => ({ day: 20500 + i, close: 0.03 + i / 1000, volume: 25_000_000 })), null, null);
  const after = withHistories([before], [young])[0];
  assert.equal(after.unusual, null);
  assert.equal(after.volumeDays, 6);
  assert.equal(isUnusual(after), false);
  assert.match(assetSentence(after), /Only 6 days of trading history, too few for a usual volume \(needs 30\)/);
  const old = coinHistOf("ZETA", Array.from({ length: 300 }, (_, i) => ({ day: 20200 + i, close: walk(300)[i], volume: 5_000_000 })), null, null);
  const measured = withHistories([before], [old])[0];
  assert.ok(Math.abs((measured.unusual as number) - 6_777_310 / 0.0573 / 5_000_000) < 1e-9);
  // The readings come from the candles when the collector has none.
  const d = directionOf(measured, 0.5);
  assert.equal(d.tally.notRead, 0);
  assert.equal(notReadWhy(withHistories([before], [young])[0], "year12"), "too new: 6 days of history, needs 253");
});

test("the passed commodity model speaks only on the list it was scored on, and needs a long enough history", () => {
  assert.equal(inDirectionUniverse({ open: { kind: "board", id: "KE=F" }, feed: "KE=F" }), true);
  assert.equal(inDirectionUniverse({ open: { kind: "board", id: "HRC=F" }, feed: "HRC=F" }), false);
  const h = histReadings(walk(500), null, "yahoo", "2026-12-07");
  const mk = (id: string, place52: number) => fromExtra([extra({ id, symbol: id, feed: id, name: id, changes: changes({ d1: 0.09, place52 }), vol20: 0.3, hist: h })], (r) => futuresClass(r.group, r.feed), null)[0];
  const on = mk("HE=F", 0.2);
  const off = mk("HRC=F", 1);
  const lead = (r: AssetRow) => {
    const d = directionOf(r, 0.5);
    return rowLead(r.cls, d.tally, d.isEvent, DIR.vote, DIR.logit, d.x, d.scope);
  };
  assert.equal(lead(on).trust, "passed", "an event on a listed commodity with its readings read from its own closes");
  assert.equal(lead(off).word, "Can't tell");
  assert.equal(lead(off).reason, "off-list");
  // A coin with 41 days says so.
  const young: AssetRow = { ...on, cls: "coin", key: "c:NEW", open: { kind: "crypto", id: "NEW-USD" }, feed: null, hist: histReadings(walk(41), walk(41), "coinbase", "2026-12-07"), unusual: 3, unusualKind: "volume" };
  const l = lead(young);
  assert.equal(l.reason, "too-new");
  assert.equal(l.short, "too new: 41 days of history, needs 272");
  // Without a scored test the reason is 'not tested yet'.
  assert.equal(rowLead("coin", directionOf(young, 0.5).tally, true, null as unknown as DirModelResults).reason, "untested");
});

test("tested leans first, then unusual rows, then the rest; the fold counts the reasons", () => {
  const base: AssetRow = { key: "a", cls: "commodity", symbol: "A", name: "A", open: { kind: "board", id: "A" }, price: 1, d1: 0.01, w1: null, m1: null, place52: 0.5, unusual: 1, unusualKind: "move", lean: null, leanWhy: null, tested: null };
  const rows = [base, { ...base, key: "b", unusual: 5 }, { ...base, key: "c", unusual: 3 }];
  const leads = new Map([
    ["a", { word: "Can't tell", tone: "muted" as const, trust: "untested" as const, line: "", reason: "no-event" as const, short: "" }],
    ["b", { word: "Can't tell", tone: "muted" as const, trust: "no edge" as const, line: "", reason: "failed" as const, short: "" }],
    ["c", { word: "Up", tone: "up" as const, trust: "passed" as const, line: "", reason: "passed" as const, short: "" }],
  ]);
  assert.deepEqual(leadOrder(rows, (r) => leads.get(r.key)).map((r) => r.key), ["c", "b", "a"]);
  assert.deepEqual(reasonCounts([...leads.values()]).map((x) => x.words).sort(), ["1 no unusual move today", "1 readings failed their test"]);
  assert.equal(reasonCounts([...leads.values()]).reduce((s, x) => s + x.n, 0), 2);
});

test("the currency loader finds an unfinished bar by elapsed time, also when Yahoo stamps it 23:00 UTC (British summer time)", async () => {
  forgetTabExtras();
  const DAY = 86400_000;
  const NOW = Date.parse("2026-07-08T03:51:00Z");
  const lastFull = Date.parse("2026-07-06T23:00:00Z");
  const closes = walk(400, 1.2).map((c, i) => ({ t: lastFull - (399 - i) * DAY, c }));
  closes.push({ t: Date.parse("2026-07-07T23:00:00Z"), c: closes[closes.length - 1].c * 1.03 });
  const out = await loadFxExtra({ items: [{ id: "USDBDT", symbol: "BDT", name: "Bangladeshi taka", feed: "USDBDT=X" }] }, { now: () => NOW, closes: async () => closes, cot: async () => [], bank: async () => null, fed: async () => null, moreRates: async () => ({}) });
  const r = out.rows[0];
  assert.ok(r.closed, "the 23:00 UTC bar opened under five hours ago: unfinished");
  assert.equal(r.hist?.bars, 400);
  // A day later the same bar is finished: no separate full day.
  forgetTabExtras();
  const later = await loadFxExtra({ items: [{ id: "USDBDT", symbol: "BDT", name: "Bangladeshi taka", feed: "USDBDT=X" }] }, { now: () => NOW + DAY, closes: async () => closes, cot: async () => [], bank: async () => null, fed: async () => null, moreRates: async () => ({}) });
  assert.equal(later.rows[0].closed, null);
});

test("a too-new market says 'too new' even without an unusual move, and sorts with the quiet rows", () => {
  const young: AssetRow = { key: "c:NEW", cls: "coin", symbol: "NEW", name: "NEW", open: { kind: "crypto", id: "NEW-USD" }, price: 1, d1: 0.01, w1: null, m1: null, place52: null, unusual: null, unusualKind: null, lean: null, leanWhy: null, tested: null, hist: histReadings(walk(12), walk(12), "coinbase", "2026-12-07"), volumeDays: 12 };
  const d = directionOf(young, 0.5);
  assert.equal(d.isEvent, false);
  const l = rowLead(young.cls, d.tally, d.isEvent, DIR.vote, DIR.logit, d.x, d.scope);
  assert.equal(l.reason, "too-new");
  assert.equal(l.short, `too new: 12 days of history, needs ${DIR_RULE.minBars}`);
  const loud: AssetRow = { ...young, key: "c:OLD", hist: null, volumeDays: null, unusual: 4, unusualKind: "volume" };
  assert.deepEqual(leadOrder([young, loud], (r) => (r.key === "c:NEW" ? l : { ...l, reason: "failed" })).map((r) => r.key), ["c:OLD", "c:NEW"]);
});

test("the trend-agreement call: the 3-month trend's sign only when the year's momentum agrees", () => {
  assert.equal(trendAgreeCall({ r63: 0.1, mom12: 0.3 }), 1);
  assert.equal(trendAgreeCall({ r63: -0.1, mom12: -0.01 }), -1);
  assert.equal(trendAgreeCall({ r63: 0.1, mom12: -0.3 }), 0);
  assert.equal(trendAgreeCall({ r63: 0, mom12: 0 }), 0);
  assert.equal(trendAgreeCall({ r63: null, mom12: 0.2 }), 0);
});

test("the trend-agreement results file matches its register entry, and its verdicts follow its cells", () => {
  const reg = (JSON.parse(readFileSync(new URL("../../research/register.json", import.meta.url), "utf8")) as { entries: Array<{ id: string; procedure?: string; labels?: string }> }).entries;
  const e = reg.find((x) => x.id === TREND_ID);
  assert.ok(e, "registered");
  assert.match(e?.procedure ?? "", /trendAgreeCall/);
  assert.match(e?.labels ?? "", /h in \{10, 20\}/);
  assert.equal(TREND.registerId, TREND_ID);
  assert.equal(TREND.judge.length, DIR_CLASSES.length * TREND_HORIZONS.length);
  for (const c of TREND.judge) {
    assert.ok(["PASSED", "DID NOT PASS", "TOO FEW"].includes(c.verdict));
    if (c.verdict === "PASSED") assert.ok((c.model.hit ?? 0) > Math.max(0.5, c.alwaysUp.hit ?? 1) && (c.placeboP ?? 1) <= DIR_RULE.placeboP && (c.bhP ?? 1) <= DIR_RULE.bhQ && (c.nwT ?? 0) >= DIR_RULE.tMin);
    if (c.verdict === "TOO FEW") assert.ok(c.called < DIR_RULE.minCalled || c.months < DIR_RULE.minMonths);
  }
  assert.equal(TREND.verdict, TREND.judge.some((c) => c.verdict === "PASSED") ? "passed in part" : "did not pass");
});

test("the list's header names the failed tests from the results files, never a typed-in figure", () => {
  const line = failedTestsLine(DIR.vote, DIR.logit, TREND);
  assert.match(line, /^for coins, currencies, stock indexes and rates no direction test has passed; the vote was right \d+ to \d+ in 100 over 5 days/);
  const five = DIR.vote.judge.filter((c) => c.h === 5 && c.cls !== "commodity").map((c) => Math.round((c.model.hit ?? 0) * 100));
  assert.ok(line.includes(`${Math.min(...five)} to ${Math.max(...five)} in 100`));
  assert.match(line, TREND.verdict === "did not pass" ? /trend-agreement test \(10 and 20 days\) did not pass either/ : /./);
  assert.equal(failedTestsLine(null, null, null), "for coins, commodities, currencies, stock indexes and rates no direction test has passed");
});
