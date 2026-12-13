// The richer Under $10 growth row: bars, margins, cash, runway, dilution, headlines, freshness, sorting and filters.
// Real Nasdaq fixtures, no network.
//
//   node --experimental-strip-types --test src/lib/growth-row.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { computeFacts, mergeFigures, parseRevenuePage, parseStatements, type NewsItem } from "./cheap-growth.ts";
import { dilutionOf, marginSeries, marginsWhy, matchesSearch, nextQuarterEnd, nextReport, passesGrowthFilters, rowTrend, scoredHeadlines, sortGrowthRows, type GrowthFilter, type SortableRow } from "./growth-row.ts";

const fixture = (name: string): unknown => JSON.parse(readFileSync(new URL(`./cheap-growth-fixtures/${name}`, import.meta.url), "utf8"));
const statements = (s: string) => parseStatements(fixture(`nasdaq-statements-${s}.json`))!;
const figs = (s: string) => mergeFigures(statements(s), parseRevenuePage(fixture(`nasdaq-revenue-${s}.json`)))!;
const flows = (s: string) => statements(s).map((q) => ({ end: q.end, cash: q.cash, shortTerm: q.shortTerm, ocf: q.ocf, grossProfit: q.grossProfit ?? null }));

test("statements now carry gross profit, in dollars, for the margin line", () => {
  const s = statements("SOUN");
  assert.equal(s[3].grossProfit, 21_282_000, "SOUN 2026-09-30 gross profit $21,282K");
});

test("a row from real figures: up to eight bars with year-on-year ranges, margins, cash, runway", () => {
  const f = figs("SOUN");
  const facts = computeFacts(f, "2026-12-07");
  const t = rowTrend({ quarters: f.quarters, flows: flows("SOUN"), facts, shares: null, news: null });
  assert.ok(t.bars.length >= 5 && t.bars.length <= 8);
  assert.equal(t.bars[t.bars.length - 1].end, "2026-09-30");
  const last = t.bars[t.bars.length - 1];
  // Latest quarter exact ($62.4m) against a year-ago figure cut to $42m: growth is a range, 45% to 49%.
  assert.ok(last.yoyLo! < last.yoyHi!, "a cut year-ago figure gives a range");
  assert.equal(Math.round(last.yoyLo! * 100), 45);
  assert.equal(Math.round(last.yoyHi! * 100), 49);
  assert.equal(t.margins.length, 4);
  assert.equal(Math.round(t.margins[3].margin * 100), 34, "21,282 / 62,425");
  assert.equal(t.ocf[3].ocf, -36_017_000);
  assert.equal(t.runway?.noBurn, false);
  assert.ok(t.runway!.quarters! > 5 && t.runway!.quarters! < 6, "207.6m of cash over 36.0m a quarter");
  assert.equal(t.dilution, null, "no SEC share count read: '–' on the page");
  // SOUN's last three growth ranges overlap (47%..52%, 44%..47%, 45%..49%): never 'speeding up'.
  assert.notEqual(t.accel.state, "speeding up");
});

test("a margin needs an exact revenue figure for the same quarter", () => {
  const f = figs("SOUN");
  const old = f.quarters.find((q) => q.revenue && q.revenue.lo !== q.revenue.hi)!;
  const t = rowTrend({ quarters: f.quarters, flows: [{ end: old.end, cash: null, shortTerm: null, ocf: null, grossProfit: 1e6 }], facts: null });
  assert.deepEqual(t.margins, [], "a cut ('$42(m)') revenue figure gives no margin");
});

test("dilution words, a reverse split and an unknown count", () => {
  assert.equal(dilutionOf({ growth: 0.38, now: 138, nowAsOf: "2026-11-01", yearAgoAsOf: "2025-11-01" })!.note, "shares +38% in a year");
  assert.equal(dilutionOf({ growth: -0.04, now: 96, nowAsOf: "2026-11-01", yearAgoAsOf: "2025-11-01" })!.note, "shares −4% in a year");
  assert.equal(dilutionOf({ growth: null, now: 10, nowAsOf: "2026-11-01", yearAgoAsOf: "2025-11-01", shrankByHalf: true })!.growth, null);
  assert.match(dilutionOf({ growth: null, now: 10, nowAsOf: "2026-11-01", yearAgoAsOf: null })!.note, /no share count a year earlier/);
  assert.equal(dilutionOf(null), null);
});

test("headlines newest first, each scored with the frozen word list, with its source", () => {
  const items: NewsItem[] = [
    { title: "Acme wins Army contract", url: "https://www.globenewswire.com/a", date: "2026-12-01T12:00:00.000Z" },
    { title: "Acme sued in class action", url: "https://finance.yahoo.com/b", date: "2026-12-05T12:00:00.000Z" },
    { title: "Acme to present at conference", url: "https://www.businesswire.com/c", date: "2026-12-03T12:00:00.000Z" },
  ];
  const h = scoredHeadlines(items);
  assert.deepEqual(h.map((x) => x.lean), ["negative", "even", "positive"]);
  assert.equal(h[0].source, "finance.yahoo.com");
  assert.equal(h[2].source, "globenewswire.com");
  assert.equal(h[2].score, 2, "'wins' and 'contract'");
});

test("freshness: the next report from the earnings date, else the usual filing time; amber once past", () => {
  const usual = nextReport("2026-09-30", "2026-12-04");
  assert.equal(usual.basis, "usual filing time");
  assert.equal(usual.date, "2027-02-14", "next quarter ends 2026-12-31, plus 45 days");
  assert.equal(usual.late, false);
  assert.equal(nextQuarterEnd("2026-03-31"), "2026-06-30");
  assert.equal(nextQuarterEnd("2026-11-30"), "2027-02-28");
  assert.equal(nextQuarterEnd("2026-09-27"), "2026-12-27", "a 52-53 week quarter");
  assert.equal(usual.text, "next report expected ~2027-02-14");
  assert.equal(nextReport("2026-03-31", "2026-12-04").late, true, "a March quarter with nothing newer by December is late");
  const between = nextReport("2026-06-30", "2026-12-07");
  assert.equal(between.late, false, "past 45 days but inside the 90 a year-end report may take");
  assert.equal(between.text, "next report expected by ~2026-12-29 (a year-end report can take 90 days)");
  const dated = nextReport("2026-09-30", "2026-12-04", { date: "2026-12-10", confirmed: true });
  assert.equal(dated.text, "next report expected 2026-12-10");
  assert.equal(nextReport("2026-09-30", "2026-12-20", { date: "2026-12-10", confirmed: false }).late, true);
  assert.equal(nextReport("2026-09-30", "2026-12-04", { date: "2026-10-05", confirmed: true }).basis, "usual filing time", "an earnings date for the quarter on file is not the next one");
});

const row = (o: Partial<SortableRow> & { symbol: string }): SortableRow => ({ name: o.symbol, price: null, facts: null, trend: null, leanNet: null, leanCount: null, reportInDays: null, order: 0, ...o });

test("filters: speeding up, no burn, short runway, diluting, report soon; search reads symbol, name and headlines", () => {
  const f = figs("SOUN");
  const facts = computeFacts(f, "2026-12-07")!;
  const trend = rowTrend({ quarters: f.quarters, flows: flows("SOUN"), facts, shares: { growth: 0.25, now: 1, nowAsOf: "2026-11-01", yearAgoAsOf: "2025-11-01" }, news: { readAt: "2026-12-07T00:00:00Z", items: [{ title: "SoundHound beats estimates", url: "https://x.com/a", date: "2026-12-06T00:00:00Z" }] } });
  const r = row({ symbol: "SOUN", name: "SoundHound AI", facts, trend, reportInDays: 9 });
  const on = (...fs: GrowthFilter[]) => passesGrowthFilters(r, new Set(fs));
  assert.equal(on(), true);
  assert.equal(on("speeding"), false);
  assert.equal(on("noBurn"), false);
  assert.equal(on("shortRunway"), false, "about 5.8 quarters");
  assert.equal(on("diluting"), true);
  assert.equal(on("reportSoon"), true);
  assert.equal(matchesSearch(r, "sound"), true);
  assert.equal(matchesSearch(r, "beats"), true);
  assert.equal(matchesSearch(r, "zzz"), false);
});

test("sorting: highest first, price lowest first, missing last, ties keep the list order", () => {
  const mk = (symbol: string, yoy: number | null, price: number | null, order: number) => row({ symbol, price, order, facts: yoy == null ? null : ({ yoy } as never) });
  const rows = [mk("A", 0.1, 5, 0), mk("B", 0.5, 2, 1), mk("C", null, 1, 2), mk("D", 0.5, null, 3)];
  assert.deepEqual(sortGrowthRows(rows, "growth").map((r) => r.symbol), ["B", "D", "A", "C"]);
  assert.deepEqual(sortGrowthRows(rows, "price").map((r) => r.symbol), ["C", "B", "A", "D"]);
  assert.deepEqual(sortGrowthRows(rows, "list").map((r) => r.symbol), ["A", "B", "C", "D"]);
});

// dataaudit M24 (2026-12-12): ECVT's card read "Gross margin –" while the SEC table on the same page gave 19.0%.
test("gross margin from a finely rounded revenue, marked approximate, and a reason when there is none", () => {
  const q = (end: string, lo: number, hi: number) => ({ end, revenue: { lo, hi } }) as unknown as Parameters<typeof marginSeries>[0][number];
  const flows = [{ end: "2026-09-30", cash: null, shortTerm: null, ocf: null, grossProfit: 20.9e6 }];
  const m = marginSeries([q("2026-09-30", 109.5e6, 110.5e6)], flows);
  assert.equal(m.length, 1);
  assert.equal(m[0].approx, true);
  assert.ok(Math.abs(m[0].margin - 0.19) < 1e-9);
  assert.deepEqual(marginSeries([q("2026-09-30", 110e6, 110e6)], flows), [{ end: "2026-09-30", margin: 20.9e6 / 110e6 }]);
  assert.deepEqual(marginSeries([q("2026-09-30", 2.5e6, 3.5e6)], flows), [], "a $3M quarter rounded to the million is too coarse");
  assert.equal(marginsWhy([q("2026-09-30", 2.5e6, 3.5e6)], flows), "the stored revenue is rounded too coarsely to work the margin out");
  assert.equal(marginsWhy([q("2026-09-30", 110e6, 110e6)], [{ end: "2026-09-30", cash: null, shortTerm: null, ocf: null }]), "no gross profit figure in the stored statements");
  assert.equal(marginsWhy([q("2026-09-30", 110e6, 110e6)], flows), null);
});
