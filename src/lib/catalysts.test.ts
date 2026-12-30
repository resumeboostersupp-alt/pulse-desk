// Upcoming catalysts, pure parts: the calendar rules, the hand tables, the Nasdaq parsers, the chip and the window.
import test from "node:test";
import assert from "node:assert/strict";
import {
  BLS_TABLE,
  catalystsFor,
  chipText,
  companyCatalysts,
  earningsInsideWindow,
  emptyRecord,
  lastFriday,
  liteOf,
  macroCatalysts,
  marketCatalysts,
  nextCatalyst,
  parseNasdaqDividends,
  parseNasdaqIpos,
  parseNasdaqSplits,
  recordOfLite,
  sectorCatalysts,
  sectorTag,
  thirdFriday,
  type CompanyRecord,
} from "./catalysts.ts";
import { addDays } from "./nyse-calendar.ts";

test("third and last Fridays", () => {
  assert.equal(thirdFriday(2026, 11), "2026-12-18");
  assert.equal(thirdFriday(2027, 0), "2027-01-15");
  assert.equal(lastFriday(2027, 5), "2027-06-25");
});

test("market calendar: December 2026 has quad witching and the S&P rebalance on the 18th, Christmas closed, a half day on the 24th", () => {
  const list = marketCatalysts("2026-12-07", 30);
  const on = (d: string) => list.filter((c) => c.date === d).map((c) => c.kind).sort();
  assert.deepEqual(on("2026-12-18"), ["index-rebalance", "quad-witching"]);
  assert.deepEqual(on("2026-12-25"), ["market-holiday"]);
  assert.deepEqual(on("2026-12-24"), ["half-day"]);
  assert.deepEqual(on("2027-01-01"), ["market-holiday"]);
});

test("BLS dates past the hand table come from FRED's stored copy; the table wins where both hold a month (pipeline12)", async () => {
  const { blsFromFred, blsKnownThrough } = await import("./catalysts.ts");
  const last = BLS_TABLE.filter((r) => r.kind === "cpi").map((r) => r.date).sort().at(-1)!;
  // FRED's answer shape (sources3 loadBlsDates keeps { dates: { cpi: [...] } }): one month the table holds, two after it.
  const later = [addDays(last, 33), addDays(last, 61)];
  const stored = blsFromFred({ cpi: [last, ...later] });
  assert.equal(stored.length, 3);
  assert.match(stored[1].at, /T1[23]:30:00\.000Z$/, "8:30 AM in New York");
  // Always from the day before the table's last row: from today, that row was already past (the walk of coming dates, run 52634756580, failed from June 2027).
  const list = macroCatalysts(addDays(last, -1), 120, stored).filter((c) => c.kind === "cpi");
  assert.equal(list.filter((c) => c.date === last).length, 1, "the table's row only, not a second from FRED");
  for (const d of later) assert.ok(list.some((c) => c.date === d && /FRED/.test(c.source)), d);
  assert.equal(blsKnownThrough(stored).cpi, later[1]);
  assert.equal(blsKnownThrough([]).cpi, last);
  // No gap of more than 40 days between releases of a kind in the hand table.
  for (const kind of ["cpi", "jobs", "ppi"] as const) {
    const d = BLS_TABLE.filter((r) => r.kind === kind).map((r) => Date.parse(r.date)).sort((a, b) => a - b);
    for (let i = 1; i < d.length; i++) assert.ok(d[i] - d[i - 1] <= 40 * 86400000, `${kind} gap before ${new Date(d[i]).toISOString().slice(0, 10)}`);
  }
});

test("macro: the FOMC decision of 2026-12-09 at 2 PM, CPI on the 10th, claims on Thursdays", () => {
  const list = macroCatalysts("2026-12-07", 7);
  const f = list.find((c) => c.kind === "fomc");
  assert.equal(f?.date, "2026-12-09");
  assert.equal(f?.time, "2:00 PM ET");
  assert.equal(list.find((c) => c.kind === "cpi")?.date, "2026-12-10");
  assert.deepEqual(list.filter((c) => c.kind === "claims").map((c) => c.date), ["2026-12-10"]);
  // Thanksgiving week: claims move to Wednesday.
  assert.deepEqual(macroCatalysts("2026-11-23", 6).filter((c) => c.kind === "claims").map((c) => c.date), ["2026-11-25"]);
});

test("sector: energy gets EIA Wednesday and Thursday; farm names get WASDE; others nothing", () => {
  assert.equal(sectorTag("Energy", "Oil & Gas E&P"), "energy");
  assert.equal(sectorTag("Basic Materials", "Agricultural Inputs"), "farm");
  assert.equal(sectorTag("Technology", "Software"), null);
  const e = sectorCatalysts("energy", "2026-12-07", 6).map((c) => `${c.kind} ${c.date}`);
  assert.deepEqual(e, ["eia-petroleum 2026-12-09", "eia-gas 2026-12-10"]);
  assert.deepEqual(sectorCatalysts("farm", "2026-12-07", 6).map((c) => c.date), ["2026-12-10"]);
  assert.deepEqual(sectorCatalysts(null, "2026-12-07", 6), []);
});

test("Nasdaq dividends, splits and IPO answers", () => {
  const d = parseNasdaqDividends({ data: { exDividendDate: "12/12/2026", dividendPaymentDate: "01/02/2027", dividends: { rows: [{ exOrEffDate: "09/12/2026", amount: "$0.25", paymentDate: "10/01/2026", declarationDate: "08/20/2026" }, { exOrEffDate: "12/12/2026", amount: "$0.26", paymentDate: "01/02/2027", declarationDate: "11/20/2026" }] } } });
  assert.deepEqual(d, { exDate: "2026-12-12", payDate: "2027-01-02", amount: 0.26, declared: "2026-11-20" });
  assert.deepEqual(parseNasdaqDividends({ data: { exDividendDate: "N/A", dividends: { rows: [] } } }), { exDate: null, payDate: null, amount: null, declared: null });
  assert.equal(parseNasdaqDividends("<html>"), null);
  assert.deepEqual([...parseNasdaqSplits({ data: { rows: [{ symbol: "ABC", ratio: "4 : 1", executionDate: "12/15/2026" }, { symbol: "", executionDate: "x" }] } })], [["ABC", { date: "2026-12-15", ratio: "4 : 1" }]]);
  assert.deepEqual([...parseNasdaqIpos({ data: { priced: { rows: [{ proposedTickerSymbol: "NEWC", pricedDate: "06/20/2026" }] } } })], [["NEWC", "2026-06-20"]]);
});

const rec = (over: Partial<CompanyRecord> = {}): CompanyRecord => ({ ...emptyRecord("ABC"), earningsAt: "2026-12-06T00:00:00Z", ...over });

test("company: earnings estimated unless two sources agree; ex-dividend; lock-up 180 days after the IPO", () => {
  const list = companyCatalysts(rec({ earnings: { date: "2026-12-10", timing: "after the close", fiscalQuarter: "Oct 2026", consensus: -0.32, confirmed: false, sources: ["Nasdaq (Zacks)"] }, dividends: { exDate: "2026-12-12", payDate: "2027-01-02", amount: 0.26, declared: null }, ipoDate: "2026-06-20" }), "2026-12-07");
  assert.deepEqual(list.map((c) => c.kind), ["earnings", "ex-dividend", "dividend-pay", "lockup"]);
  assert.equal(list[0].confidence, "estimated");
  assert.equal(list[0].detail, "Consensus EPS −$0.32");
  assert.equal(list[3].date, "2026-12-17");
});

test("the chip: the stock's own event first, else a big market-wide day; words", () => {
  const own = catalystsFor({ from: "2026-12-07", rec: rec({ earnings: { date: "2026-12-10", timing: "after the close", fiscalQuarter: null, consensus: null, confirmed: true, sources: [] } }) });
  const n = nextCatalyst(own)!;
  assert.equal(n.kind, "earnings");
  assert.equal(chipText(n, "2026-12-07"), "Earnings Thu after close · 3 days");
  const none = catalystsFor({ from: "2026-12-07", rec: null });
  const m = nextCatalyst(none)!;
  assert.equal(m.kind, "fomc");
  assert.equal(chipText(m, "2026-12-07"), "Fed decision Wed 2 PM ET · 2 days");
});

test("lite rows round-trip, and only events within 45 days are kept", () => {
  const r = rec({ earnings: { date: "2026-12-10", timing: "before the open", fiscalQuarter: null, consensus: null, confirmed: false, sources: [] }, dividends: { exDate: "2027-03-01", payDate: null, amount: 1, declared: null } });
  const l = liteOf(r, "2026-12-07")!;
  assert.deepEqual(l, { e: ["2026-12-10", "b", 0] });
  assert.equal(recordOfLite("ABC", l).earnings?.timing, "before the open");
  assert.equal(liteOf(emptyRecord("X"), "2026-12-07"), null);
});

test("earnings inside a holding window counts sessions from the next one", () => {
  assert.equal(earningsInsideWindow("2026-12-10", "2026-12-07", 20), "inside");
  assert.equal(earningsInsideWindow("2026-12-07", "2026-12-07", 20), "outside");
  assert.equal(earningsInsideWindow("2027-02-20", "2026-12-07", 20), "outside");
  assert.equal(earningsInsideWindow(null, "2026-12-07", 20), "unknown");
});
