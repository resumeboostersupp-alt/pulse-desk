import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { agree, agreeText, alpacaDays, coinbaseDays, dayIn, ecbByCurrency, judgeQuality, splitCheck, splitRatio, yahooDays, type QualityReport } from "./data-quality.ts";
import { bigMoveHolds, stillHeld, type BarEvents } from "./price-quality.ts";

// Trimmed real answers read once on 2026-12-06.
const fx = (name: string) => JSON.parse(readFileSync(new URL(`./data-quality-fixtures/${name}`, import.meta.url), "utf8"));

test("coins: Coinbase's and Yahoo's daily closes for 2026-12-05 agree within 0.5%", () => {
  const cb = coinbaseDays(fx("coinbase-BTC-USD-2026-12-06.json"));
  const y = yahooDays(fx("yahoo-BTC-USD-2026-12-06.json"));
  assert.equal(cb[cb.length - 1].day, "2026-12-06");
  const r = agree({ id: "coin-BTC", label: "BTC", kind: "coin", a: { source: "Coinbase", days: cb }, b: { source: "Yahoo", days: y }, before: "2026-12-06" })!;
  assert.equal(r.day, "2026-12-05", "the running UTC day is not compared");
  assert.equal(r.a.value, 43023.47);
  assert.ok(Math.abs(r.b.value - 43018.3359375) < 1e-6);
  assert.ok(r.gap < 0.001);
  assert.equal(r.flagged, false);
});

test("currencies: the ECB's fixing sits inside Yahoo's traded range that day, dated in London", () => {
  const ecb = ecbByCurrency(fx("ecb-exr-2026-12-06.json"));
  assert.deepEqual([...ecb.keys()].sort(), ["CHF", "GBP", "JPY", "USD"]);
  assert.deepEqual(ecb.get("USD")!.map((d) => [d.day, d.close]), [["2026-12-02", 1.0856], ["2026-12-03", 1.0827], ["2026-12-04", 1.0801]]);
  const y = yahooDays(fx("yahoo-EURUSD-2026-12-06.json"));
  assert.equal(y[y.length - 1].day, "2026-12-04");
  const r = agree({ id: "fx-USD", label: "EUR/USD", kind: "fx", a: { source: "ECB", days: ecb.get("USD")! }, b: { source: "Yahoo", days: y }, before: "2026-12-06" })!;
  assert.equal(r.day, "2026-12-04");
  assert.equal(r.gap, 0, "inside the day's range");
  // A fixing outside the range by more than 0.5% is flagged, and the words name both values and the range.
  const off = agree({ id: "fx-USD", label: "EUR/USD", kind: "fx", a: { source: "ECB", days: [{ day: "2026-12-04", close: 1.1 }] }, b: { source: "Yahoo", days: y }, before: "2026-12-06" })!;
  assert.equal(off.flagged, true);
  assert.match(agreeText(off), /^EUR\/USD on 2026-12-04: ECB 1\.1000 against Yahoo 1\.08\d\d \(day range 1\.07\d\d–1\.08\d\d\), a gap of 1\.\d\d%\.$/);
});

test("stocks: Yahoo's bars dated in New York, Alpaca's snapshot bars likewise; a 1% gap is flagged", () => {
  const y = yahooDays(fx("yahoo-SPY-2026-12-06.json"));
  assert.deepEqual(y.map((d) => d.day), ["2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04"]);
  const a = alpacaDays({ SPY: { prevDailyBar: { t: "2026-12-03T05:00:00Z", c: 739.2 }, dailyBar: { t: "2026-12-04T05:00:00Z", c: 735.4 } }, BAD: { dailyBar: { t: "x", c: 1 } } });
  assert.deepEqual(a.get("SPY"), [{ day: "2026-12-03", close: 739.2 }, { day: "2026-12-04", close: 735.4 }]);
  assert.equal(a.has("BAD"), false);
  const r = agree({ id: "stock-SPY", label: "SPY", kind: "stock", a: { source: "Alpaca (IEX)", days: a.get("SPY")! }, b: { source: "Yahoo", days: y }, before: "2026-12-05" })!;
  assert.equal(r.day, "2026-12-04");
  assert.equal(r.flagged, true, "735.40 against 728.08 is about 1%");
  assert.equal(agree({ id: "x", label: "x", kind: "stock", a: { source: "a", days: [{ day: "2026-01-01", close: 1 }] }, b: { source: "b", days: y }, before: "2026-12-05" }), null);
});

test("dates: the same instant is a different day in New York and in UTC", () => {
  assert.equal(dayIn(Date.parse("2026-12-05T02:00:00Z"), "America/New_York"), "2026-12-04");
  assert.equal(dayIn(Date.parse("2026-12-05T02:00:00Z"), "UTC"), "2026-12-05");
});

test("splits: ratio words, adjusted history passes, an unadjusted 4-for-1 shows its own jump", () => {
  assert.equal(splitRatio("4 : 1"), 4);
  assert.equal(splitRatio("1-for-10"), 0.1);
  assert.equal(splitRatio("3/2"), 1.5);
  assert.equal(splitRatio("1 : 1"), null);
  assert.equal(splitRatio("–"), null);
  const t = (d: string) => Date.parse(`${d}T14:30:00Z`);
  const adjusted = [{ t: t("2026-12-01"), c: 50 }, { t: t("2026-12-02"), c: 51 }, { t: t("2026-12-03"), c: 52 }];
  const unadjusted = [{ t: t("2026-12-01"), c: 200 }, { t: t("2026-12-02"), c: 204 }, { t: t("2026-12-03"), c: 51.5 }];
  assert.equal(splitCheck("ABC", { date: "2026-12-03", ratio: "4 : 1" }, adjusted, "2026-12-06").state, "adjusted");
  const bad = splitCheck("ABC", { date: "2026-12-03", ratio: "4 : 1" }, unadjusted, "2026-12-06");
  assert.equal(bad.state, "not adjusted");
  assert.match(bad.text, /NOT split-adjusted/);
  assert.equal(splitCheck("ABC", { date: "2026-12-20", ratio: "4 : 1" }, adjusted, "2026-12-06").state, "waiting");
  assert.equal(splitCheck("ABC", { date: "2026-12-03", ratio: "1 : 10" }, [{ t: t("2026-12-02"), c: 1 }, { t: t("2026-12-03"), c: 4 }], "2026-12-06").state, "unclear");
});

test("judge: findings are amber or green, never red; a missing or old report is amber", () => {
  const now = Date.parse("2026-12-06T12:00:00Z");
  assert.deepEqual(judgeQuality(null, now).map((f) => f.level), ["amber"]);
  const r: QualityReport = {
    at: "2026-12-06T06:00:00Z",
    agreement: { rows: [{ id: "a", label: "BTC", kind: "coin", day: "2026-12-05", a: { source: "Coinbase", value: 100 }, b: { source: "Yahoo", value: 101 }, gap: 0.0099, flagged: true }], notes: [] },
    splits: { rows: [{ symbol: "ABC", date: "2026-12-03", ratio: "4 : 1", state: "adjusted", jump: 1.02, text: "ok" }, { symbol: "XYZ", date: "2026-12-20", ratio: "2 : 1", state: "waiting", jump: null, text: "later" }], notes: [] },
    staleFinancials: { stale: 1, checked: 10, symbols: ["BBW"] },
  };
  const f = judgeQuality(r, now);
  assert.ok(f.every((x) => x.level === "green" || x.level === "amber"));
  assert.equal(f.find((x) => x.id === "quality-agree")!.level, "amber");
  assert.match(f.find((x) => x.id === "quality-agree")!.text, /BTC on 2026-12-05: Coinbase 100\.00 against Yahoo 101\.00/);
  assert.equal(f.find((x) => x.id === "quality-splits")!.level, "green");
  assert.match(f.find((x) => x.id === "quality-financials")!.text, /^1 of 10 companies .*BBW/);
  assert.ok(judgeQuality({ ...r, at: "2026-12-04T00:00:00Z" }, now).some((x) => x.id === "quality-old"));
  // jobs1: companies still inside the 10-Q filing lag are waiting for the SEC, not missed: green, and said so.
  const waiting = judgeQuality({ ...r, staleFinancials: { stale: 3, checked: 10, symbols: ["ADBE", "AVGO", "COST"], filingDue: 3 } }, now).find((x) => x.id === "quality-financials")!;
  assert.equal(waiting.level, "green");
  assert.match(waiting.text, /all 3 of them reported in the last 45 days and wait for the quarterly filing/);
  const mixed = judgeQuality({ ...r, staleFinancials: { stale: 3, checked: 10, symbols: ["ADBE", "AVGO", "BBW"], filingDue: 2 } }, now).find((x) => x.id === "quality-financials")!;
  assert.equal(mixed.level, "amber");
  assert.match(mixed.text, /2 of them reported in the last 45 days .*, 1 are past that/);
});

test("big-move hold: a 45% day with no event is held until a second read agrees; a split day is not", () => {
  const day = (i: number) => Date.parse("2026-11-20T14:30:00Z") + i * 86400_000;
  const bars = [10, 10.2, 10.1, 14.7, 14.9].map((c, i) => ({ t: day(i), c }));
  const holds = bigMoveHolds(bars, null);
  assert.equal(holds.length, 1);
  assert.equal(holds[0].t, day(3));
  assert.ok(Math.abs(holds[0].move - (14.7 / 10.1 - 1)) < 1e-12);
  const events: BarEvents = { splits: [{ t: day(3) - 3600_000, ratio: 0.5 }], dividends: [] };
  assert.deepEqual(bigMoveHolds(bars, events), []);
  assert.deepEqual(bigMoveHolds(bars, null, { haltDays: new Set([new Date(day(3)).toISOString().slice(0, 10)]) }), []);
  assert.equal(stillHeld(holds, null).length, 1);
  assert.equal(stillHeld(holds, { [String(day(3))]: 14.71 }).length, 0, "a second read within 0.5% confirms it");
  assert.equal(stillHeld(holds, { [String(day(3))]: 13.9 }).length, 1, "a second read that disagrees keeps it held");
  const old = [10, 16, ...Array(12).fill(16)].map((c, i) => ({ t: day(i), c }));
  assert.deepEqual(bigMoveHolds(old, null), [], "older than the last ten sessions");
});
