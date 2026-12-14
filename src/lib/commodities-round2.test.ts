// Commodities tab, round 2 (2026-12-07): the new markets, the roll yield, the overview maths, spot against future,
// the release strip, and the monthly world-price readers against fixtures trimmed from live replies read that day.
// No live requests: every loader runs against a fake fetch and an in-memory kv table (PGLite).
//
//   node --experimental-strip-types --test src/lib/commodities-round2.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fakeFetch, memory, status } from "./__fixtures__/free-feeds/kit.ts";
import { COMMODITIES, COMMODITY_GROUPS, buildCurve, commodityById, curveFarSymbols, curveSymbols, rollYield, yearToDate } from "./outside/commodities.ts";
import { FAO_CSV_URL, PINK_PAGE, monthChanges, monthWords, monthlyRefreshMs, parseFaoCsv, parsePinkRows, parsePinkXlsx, pinkLinkFrom } from "./outside/world-prices.ts";
import { basis, columnMax, frontContract, gasDemandWords, heatLevel, outlookTally, overviewRows, sortRows } from "./commodity-overview.ts";
import { federalHolidays, nextReleases } from "./commodity-calendar.ts";
import { noSupplyNote, supplyFacts, type ReadInputs } from "./commodity-reads.ts";
import { loadFaoFood, loadWorldPrices } from "./commodities.server.ts";
import type { Close } from "./tab-extras.ts";

const F = new URL("./__fixtures__/commodities/", import.meta.url);
const text = (n: string) => readFileSync(new URL(n, F), "utf8");
const bytes = (n: string) => new Uint8Array(readFileSync(new URL(n, F)));
const NOW = Date.parse("2026-12-07T15:00:00Z");
const DAY = 86400_000;
const near = (a: number | null | undefined, b: number, eps = 1e-4) => assert.ok(a != null && Math.abs(a - b) < eps, `${a} ≈ ${b}`);

// ---------------------------------------------------------------- new markets

test("round 2 adds six markets, each with a unit, a group and a CFTC code where the report has one", () => {
  const added = COMMODITIES.filter((c) => c.added === "2026-12-07");
  assert.deepEqual(added.map((c) => c.yahoo).sort(), ["ALI=F", "DC=F", "HRC=F", "LBR=F", "ZO=F", "ZR=F"]);
  assert.equal(COMMODITIES.length, 30);
  assert.equal(new Set(COMMODITIES.map((c) => c.id)).size, 30, "ids unique");
  for (const c of added) {
    assert.ok(c.unit && COMMODITY_GROUPS.includes(c.group), c.id);
    assert.ok(c.curve, `${c.id} lists contract months`);
  }
  assert.equal(commodityById("ZO")!.cftc, "004603");
  assert.equal(commodityById("ZR")!.cftc, "039601");
  assert.equal(commodityById("HRC")!.cftc, "192651");
  assert.equal(commodityById("DC")!.cftc, "052641");
  assert.equal(commodityById("LBR")!.cftc, "058644");
  assert.equal(commodityById("ALI")!.cftc, null, "no Disaggregated row for COMEX aluminium");
  assert.ok(!COMMODITIES.some((c) => /^(EH|UX)=F$/.test(c.yahoo)), "ethanol and uranium answered with no price");
  // Every group shown has at least one market.
  for (const g of COMMODITY_GROUPS) assert.ok(COMMODITIES.some((c) => c.group === g), g);
});

test("markets with no supply figures say why, and no supply fact is invented for them", () => {
  const blank: ReadInputs = { changes: null, curve: null, cot: null, seasons: null, petroleum: null, gas: null, sheets: null, meats: null, wasdeReport: null, realYields: null, spreads: null, drought: { date: "2026-12-01", d1: 40.2, monthAgoD1: 38 }, nino: null, now: NOW };
  for (const id of ["ZO", "ZR", "DC", "LBR"]) {
    assert.equal(supplyFacts(commodityById(id)!, blank).length, 0, id);
    assert.match(noSupplyNote(commodityById(id)!), /No free supply figures/);
  }
  const cattle = supplyFacts(commodityById("LE")!, blank);
  assert.ok(cattle.some((f) => /drought/.test(f.label) && /whole country/.test(f.compare)), "cattle card carries the national drought share, labelled");
});

// ---------------------------------------------------------------- curve: the month a year out

test("far months: the listed month nearest twelve months after each of the first two", () => {
  const gc = commodityById("GC")!;
  // December is in delivery on 2026-12-07 (dataaudit3 item 2), so the first two live months are February and April.
  assert.deepEqual(curveSymbols(gc, NOW, 2).map((s) => s.symbol), ["GCG27.CMX", "GCJ27.CMX"]);
  assert.deepEqual(curveFarSymbols(gc, NOW).map((s) => s.symbol), ["GCG28.CMX", "GCJ28.CMX"]);
  assert.deepEqual(curveFarSymbols(commodityById("ZO")!, NOW).map((s) => s.symbol), ["ZOH28.CBT", "ZOK28.CBT"]);
  assert.deepEqual(curveFarSymbols({ ...gc, curve: null }, NOW), []);
});

test("roll yield: front over the month a year later, scaled to a year; positive in backwardation", () => {
  near(rollYield({ price: 110, month: "2027-01" }, { price: 100, month: "2028-01" }), 0.1);
  near(rollYield({ price: 100, month: "2027-02" }, { price: 105, month: "2027-12" }), (100 / 105 - 1) * 1.2);
  assert.equal(rollYield({ price: 100, month: "2027-02" }, { price: 105, month: "2027-06" }), null, "too close to call a year");
  assert.equal(rollYield({ price: 100, month: "2027-02" }, null), null);
  assert.equal(rollYield({ price: 0, month: "2027-02" }, { price: 5, month: "2028-02" }), null);
});

test("buildCurve carries the far month and its roll yield, priced within six days of the front", () => {
  const cl = commodityById("CL")!;
  const t = Date.parse("2026-12-04T20:00:00Z");
  const bar = (c: number, at = t): Close[] => [{ t: at, c }];
  const closes = new Map<string, Close[]>([
    ["CLF27.NYM", bar(60)],
    ["CLG27.NYM", bar(59.5)],
    ["CLH27.NYM", bar(59)],
    ["CLJ27.NYM", bar(58.6)],
    ["CLF28.NYM", bar(56)],
  ]);
  const c = buildCurve(cl, closes, NOW)!;
  assert.equal(c.shape, "backwardation");
  assert.equal(c.far12!.symbol, "CLF28.NYM");
  // Jan 2027 front (December is past first notice) to Jan 2028: 12 months.
  near(c.roll12!, (60 / 56 - 1) * (12 / 12));
  closes.set("CLF28.NYM", bar(56, t - 10 * DAY));
  closes.delete("CLF28.NYM");
  assert.equal(buildCurve(cl, closes, NOW)!.roll12, null, "a stale far month is not used");
});

test("year to date: from the last close of last year, null when the closes do not reach it", () => {
  const b = (iso: string, c: number) => ({ t: Date.parse(`${iso}T21:00:00Z`), c });
  near(yearToDate([b("2025-12-30", 90), b("2025-12-31", 100), b("2026-06-01", 105), b("2026-12-04", 110)]), 0.1);
  assert.equal(yearToDate([b("2025-11-01", 100), b("2026-12-04", 110)]), null, "nearest close is more than a week before the year");
  assert.equal(yearToDate([b("2026-01-05", 100), b("2026-12-04", 110)]), null);
  assert.equal(yearToDate([]), null);
});

// ---------------------------------------------------------------- overview maths

const changes = (o: Partial<Record<"price" | "d1" | "w1" | "m1" | "y1" | "place52", number>>) => ({ price: o.price ?? 1, lastAt: NOW, d1: o.d1 ?? null, w1: o.w1 ?? null, m1: o.m1 ?? null, y1: o.y1 ?? null, lo52: 1, hi52: 2, place52: o.place52 ?? null, closes: 300 });

test("overview rows: every market in the tab's order, with dashes (null) where a figure was not read", () => {
  const rows = overviewRows({
    rows: [{ id: "CL", changes: changes({ price: 60, d1: 0.01, place52: 0.2 }), ytd: -0.05 }],
    curves: { CL: { points: [{ symbol: "CLF27.NYM", label: "Jan 2027", price: 60, date: "2026-12-04" }], frontToNext: -0.01, frontToFar: -0.03, shape: "backwardation", far12: { symbol: "CLZ27.NYM", label: "Dec 2027", price: 56, date: "2026-12-04" }, roll12: 0.078 } },
    cot: [{ code: "067651", date: "2026-12-01", openInterest: 1, mmNet: 5, mmNetShare: 0, mmChange: 0, mmPercentile: 0.25, prodNet: 0, prodChange: 0, swapNet: 0, weeks: 157, firstDate: "2023-12-05" }],
    seasons: { CL: Array.from({ length: 12 }, (_, m) => ({ month: m, years: 10, avg: 0.01, median: m === 11 ? -0.02 : 0.01, upShare: 0.5 })) },
    now: NOW,
  });
  assert.equal(rows.length, COMMODITIES.length);
  const cl = rows[0];
  assert.equal(cl.id, "CL");
  assert.equal(cl.price, 60);
  assert.equal(cl.ytd, -0.05);
  assert.equal(cl.roll12, 0.078);
  assert.equal(cl.rollMonths, "Jan 2027 to Dec 2027");
  assert.equal(cl.cotPct, 0.25);
  assert.equal(cl.seasonMedian, -0.02, "December's median");
  const ali = rows.find((r) => r.id === "ALI")!;
  assert.deepEqual([ali.price, ali.d1, ali.ytd, ali.roll12, ali.cotPct, ali.seasonMedian], [null, null, null, null, null, null]);
});

test("sorting keeps rows without a figure last either way; heat scales by the column's largest move", () => {
  const base = overviewRows({ rows: null, curves: null, cot: null, seasons: null, now: NOW }).slice(0, 4);
  const rows = base.map((r, i) => ({ ...r, d1: [0.02, null, -0.05, 0.01][i] }));
  assert.deepEqual(sortRows(rows, "d1", "desc").map((r) => r.d1), [0.02, 0.01, -0.05, null]);
  assert.deepEqual(sortRows(rows, "d1", "asc").map((r) => r.d1), [-0.05, 0.01, 0.02, null]);
  assert.equal(sortRows(rows, "name", "asc")[0].name, [...rows].map((r) => r.name).sort()[0]);
  const max = columnMax(rows, "d1");
  assert.equal(max, 0.05);
  assert.equal(heatLevel(-0.05, max), -3);
  assert.equal(heatLevel(0.02, max), 2);
  assert.equal(heatLevel(0.01, max), 1);
  assert.equal(heatLevel(null, max), 0);
  assert.equal(heatLevel(0.5, 0.5, 0.5), 0, "a centred column's middle is neutral");
  assert.equal(heatLevel(1, 0.5, 0.5), 3);
  assert.equal(heatLevel(0.01, 0), 0, "an empty column has no heat");
});

// ---------------------------------------------------------------- spot and future

test("front contract: the first listed month whose first notice day is still ahead; last trade the third-last business day", () => {
  // 2026-12-07: December's first notice (Nov 30) has passed, so Yahoo follows February.
  assert.deepEqual(frontContract("GJMQVZ", NOW), { month: "2027-02", label: "Feb 2027", lastTrade: "2027-02-24" });
  assert.deepEqual(frontContract("HKNUZ", NOW), { month: "2027-03", label: "Mar 2027", lastTrade: "2027-03-29" });
  assert.equal(frontContract("GJMQVZ", Date.parse("2026-11-20T15:00:00Z"))!.month, "2026-12");
});

test("basis: future minus spot in dollars, as a share of spot, and annualised over the days left", () => {
  const b = basis(4220, 4200, "2027-02-24", NOW)!;
  assert.equal(b.dollars, 20);
  near(b.pct, 20 / 4200, 1e-6);
  assert.equal(b.days, 79);
  near(b.annualised!, (20 / 4200) * (365 / ((Date.parse("2027-02-24T18:30:00Z") - NOW) / DAY)), 1e-5);
  assert.equal(basis(4220, 4200, "2026-12-09", NOW)!.annualised, null, "too few days to annualise");
  assert.equal(basis(null, 4200, "2027-02-24", NOW), null);
  assert.equal(basis(4220, 0, "2027-02-24", NOW), null);
  assert.equal(basis(4180, 4200, null, NOW)!.annualised, null);
});

// ---------------------------------------------------------------- weather for gas demand

test("outlook tally and words: counts each tilt and says context, not a prediction", () => {
  const t = outlookTally([{ category: "below", prob: 0.5 }, { category: "below", prob: 0.4 }, { category: "above", prob: 0.4 }, { category: null, prob: null }, undefined]);
  assert.deepEqual(t, { above: 1, near: 0, below: 2, equal: 1, stations: 4 });
  const w = gasDemandWords(t, 11);
  assert.match(w, /colder than normal \(in winter, cold raises heating demand for gas\)/);
  assert.match(w, /Context, not a prediction/);
  assert.match(gasDemandWords({ above: 3, near: 0, below: 0, equal: 0, stations: 3 }, 6), /heat raises power demand/);
  assert.equal(gasDemandWords(outlookTally([]), 0), "–");
});

// ---------------------------------------------------------------- release strip

test("federal holidays: observed dates, including New Year's Day observed on the 31st", () => {
  const h26 = federalHolidays(2026);
  for (const d of ["2026-01-01", "2026-01-19", "2026-02-16", "2026-05-25", "2026-06-19", "2026-07-03", "2026-09-07", "2026-10-12", "2026-11-11", "2026-11-26", "2026-12-25"]) assert.ok(h26.has(d), d);
  assert.equal(h26.size, 11);
  assert.ok(federalHolidays(2027).has("2027-12-31"), "Jan 1 2028 is a Saturday");
  assert.ok(federalHolidays(2027).has("2027-12-24"), "Dec 25 2027 is a Saturday");
});

const at = (now: string) => Object.fromEntries(nextReleases(Date.parse(now)).map((r) => [r.id, r.at]));

test("next releases in an ordinary week (US Eastern)", () => {
  const r = at("2026-12-07T15:00:00Z");
  assert.equal(r.wpsr, "2026-12-09T15:30:00.000Z", "Wednesday 10:30 ET");
  assert.equal(r.wngsr, "2026-12-10T15:30:00.000Z", "Thursday 10:30 ET");
  assert.equal(r.cot, "2026-12-11T20:30:00.000Z", "Friday 3:30 PM ET");
  assert.equal(r.wasde, "2026-12-10T17:00:00.000Z", "noon ET on USDA's published date");
  const after = at("2026-12-09T15:31:00Z");
  assert.equal(after.wpsr, "2026-12-16T15:30:00.000Z", "after this week's release, next week's");
});

test("next releases around holidays", () => {
  // Thanksgiving (Thursday Nov 26): gas storage moves to Wednesday noon; petroleum keeps Wednesday.
  const tg = at("2026-11-23T14:00:00Z");
  assert.equal(tg.wngsr, "2026-11-25T17:00:00.000Z");
  assert.equal(tg.wpsr, "2026-11-25T15:30:00.000Z");
  // Martin Luther King Jr. Day (Monday Jan 18 2027): petroleum Thursday 11:00, gas Thursday noon.
  const mlk = at("2027-01-18T14:00:00Z");
  assert.equal(mlk.wpsr, "2027-01-21T16:00:00.000Z");
  assert.equal(mlk.wngsr, "2027-01-21T17:00:00.000Z");
  // Christmas on Friday Dec 25 2026: the CFTC report moves to Monday.
  assert.equal(at("2026-12-21T14:00:00Z").cot, "2026-12-28T20:30:00.000Z");
  // Daylight time: July uses UTC-4.
  assert.equal(at("2026-07-06T12:00:00Z").wpsr, "2026-07-08T14:30:00.000Z");
});

test("WASDE: no date after the last one copied, said as a dash with the reason", () => {
  const w = nextReleases(Date.parse("2026-12-11T00:00:00Z")).find((r) => r.id === "wasde")!;
  assert.equal(w.at, null);
  assert.match(w.note, /^– \(/);
});

// ---------------------------------------------------------------- world prices: parsers

test("Pink Sheet: the link on the World Bank's page, then the monthly sheet's series", async () => {
  const url = pinkLinkFrom(text("wb-commodity-page.html"));
  assert.equal(url, "https://thedocs.worldbank.org/en/doc/74e8be41ceb20fa0da750cda2f6b9e4e-0050012026/related/CMO-Historical-Data-Monthly.xlsx");
  assert.equal(pinkLinkFrom("<html>no link</html>"), null);
  const p = (await parsePinkXlsx(bytes("wb-pink-monthly.xlsx"), url))!;
  assert.equal(p.updated, "2026-12-02");
  assert.equal(p.latest, "2026-11");
  assert.equal(p.url, url);
  const by = (id: string) => p.series.find((s) => s.id === id)!;
  assert.equal(by("ironore").points.at(-1)!.value, 90.6);
  assert.equal(by("ironore").unit, "$/dmtu");
  near(by("ironore").m1!, 90.6 / 90.8 - 1);
  assert.equal(by("coal").points.at(-1)!.value, 146.4);
  assert.equal(by("lng").points.at(-1)!.value, 16.66);
  assert.equal(by("gaseu").points.at(-1)!.value, 28.37);
  assert.equal(by("urea").points.at(-1)!.value, 414.4);
  assert.equal(by("dap").points.at(-1)!.value, 779.8);
  assert.equal(by("potash").points.at(-1)!.value, 354.3);
  assert.equal(by("palm").points.at(-1)!.value, 1086);
  assert.equal(by("rice").points.at(-1)!.value, 512);
  assert.equal(by("nickel").points.at(-1)!.value, 15646);
  assert.equal(by("tin").points.at(-1)!.value, 44151);
  assert.equal(by("zinc").points.at(-1)!.value, 3735);
  assert.equal(by("lead").points.at(-1)!.value, 1837);
  assert.ok(by("ironore").points.length <= 13);
  assert.ok(by("ironore").y1 != null, "a year back is in the trimmed file");
  assert.deepEqual(p.missing, ["Cobalt"], "not in the file: said, not invented");
});

test("Pink Sheet: anything other than a workbook is not read", async () => {
  assert.equal(await parsePinkXlsx(new TextEncoder().encode("<!DOCTYPE html><html></html>")), null);
  assert.equal(await parsePinkXlsx("text"), null);
  assert.equal(await parsePinkXlsx(new Uint8Array([0x50, 0x4b, 3, 4, 0, 0])), null, "a broken zip");
  assert.equal(parsePinkRows([]), null);
  assert.equal(parsePinkRows([{ A: "1960M01", B: "1.6" }]), null, "no header row");
  const rows: Array<Record<string, string>> = [{ B: "Crude oil, Brent", C: "Iron ore, cfr spot" }, { B: "($/bbl)", C: "($/dmtu)" }, { A: "2026M10", B: "125", C: "…" }, { A: "2026M11", B: "95.3", C: "90.6" }];
  const p = parsePinkRows(rows)!;
  assert.equal(p.series.length, 1);
  assert.deepEqual(p.series[0].points, [{ month: "2026-11", value: 90.6 }], "a '…' month is skipped, not zero");
  assert.equal(p.series[0].m1, null);
});

test("FAO Food Price Index: the index and its five sub-indexes", () => {
  const f = parseFaoCsv(text("fao-ffpi.csv"))!;
  assert.equal(f.latest, "2026-11");
  assert.deepEqual(f.series.map((s) => s.id), ["ffpi", "cereals", "oils", "dairy", "meat", "sugar"]);
  const ffpi = f.series[0];
  assert.equal(ffpi.points.at(-1)!.value, 132.0);
  near(ffpi.m1!, 132.0 / 133.7 - 1);
  assert.ok(ffpi.y1 != null);
  assert.equal(f.series.find((s) => s.id === "sugar")!.points.at(-1)!.value, 109.5);
  assert.equal(parseFaoCsv("Date,Food Price Index\n2026-11,1"), null, "missing sub-index columns");
  assert.equal(parseFaoCsv(null), null);
});

test("month helpers", () => {
  assert.deepEqual(monthChanges([{ month: "2025-11", value: 100 }, { month: "2026-10", value: 120 }, { month: "2026-11", value: 110 }]), { m1: Math.round((110 / 120 - 1) * 1e4) / 1e4, y1: 0.1 });
  assert.deepEqual(monthChanges([]), { m1: null, y1: null });
  assert.equal(monthWords("2026-11"), "November 2026");
  assert.equal(monthWords(null), "–");
  // Fresh until the next 9th after the read: on Dec 7 a copy read since Nov 9 is fresh; on Dec 10, only one read since Dec 9.
  assert.equal(monthlyRefreshMs(NOW), NOW - Date.UTC(2026, 10, 9));
  const dec10 = Date.parse("2026-12-10T12:00:00Z");
  assert.equal(monthlyRefreshMs(dec10), dec10 - Date.UTC(2026, 11, 9));
  assert.equal(monthlyRefreshMs(Date.UTC(2026, 11, 9, 0, 10)), 60 * 60_000, "never under an hour");
});

// ---------------------------------------------------------------- world prices: loaders

const pinkRoutes = (over: Array<[RegExp, unknown]> = []) =>
  fakeFetch([
    ...(over as never[]),
    [/www\.worldbank\.org\/en\/research\/commodity-markets/, text("wb-commodity-page.html")],
    [/thedocs\.worldbank\.org.*\.xlsx/, () => new Response(bytes("wb-pink-monthly.xlsx"), { status: 200 })],
    [/www\.fao\.org/, text("fao-ffpi.csv")],
  ] as never);

test("loader: the page, then the file; kept in kv and not asked again within the month", async () => {
  const sql = await memory();
  const f = pinkRoutes();
  const v = await loadWorldPrices({ sql, fetch: f.fetch, now: NOW });
  assert.equal(v.data!.latest, "2026-11");
  assert.deepEqual(f.calls.map((c) => new URL(c.url).host), ["www.worldbank.org", "thedocs.worldbank.org"], "one request to each host, one after the other");
  assert.equal(f.calls[0].url, PINK_PAGE);
  await loadWorldPrices({ sql, fetch: f.fetch, now: NOW + 1 * DAY });
  assert.equal(f.calls.length, 2, "no request the next day");
  await loadWorldPrices({ sql, fetch: f.fetch, now: Date.parse("2026-12-10T12:00:00Z") });
  assert.equal(f.calls.length, 4, "read again after the 9th");
  const fao = await loadFaoFood({ sql, fetch: f.fetch, now: NOW });
  assert.equal(fao.data!.series[0].points.at(-1)!.value, 132.0);
  assert.equal(f.calls.at(-1)!.url, FAO_CSV_URL);
});

test("loader: a refusal pauses the feed for a day and asks no other host; a moved link shows nothing new", async () => {
  const sql = await memory();
  const f = pinkRoutes([[/www\.worldbank\.org/, status(403)]]);
  const v = await loadWorldPrices({ sql, fetch: f.fetch, now: NOW });
  assert.match(v.note!, /turned a request down just now \(answer 403\)/);
  assert.equal(f.calls.length, 1, "the file host is not asked instead");
  await loadWorldPrices({ sql, fetch: f.fetch, now: NOW + 2 * 3600_000 });
  assert.equal(f.calls.length, 1, "paused for the day");

  const sql2 = await memory();
  const moved = pinkRoutes([[/www\.worldbank\.org/, "<html><body>No file link here</body></html>"]]);
  const m = await loadWorldPrices({ sql: sql2, fetch: moved.fetch, now: NOW });
  assert.equal(m.data, null);
  assert.match(m.note!, /could not be read just now/);
  assert.equal(moved.calls.length, 1, "no guess at the file's address");
});

test("loader: a bot-check page in place of the workbook counts as a refusal", async () => {
  const sql = await memory();
  const f = pinkRoutes([[/thedocs\.worldbank\.org/, "<!DOCTYPE html><html><head><title>Just a moment...</title></head><body></body></html>"]]);
  const v = await loadWorldPrices({ sql, fetch: f.fetch, now: NOW });
  assert.match(v.note!, /turned a request down/);
});

test("loader: a failed FAO read keeps the last figures and says so", async () => {
  const sql = await memory();
  await loadFaoFood({ sql, fetch: pinkRoutes().fetch, now: NOW });
  const v = await loadFaoFood({ sql, fetch: fakeFetch([]).fetch, now: Date.parse("2027-01-10T12:00:00Z") });
  assert.equal(v.data!.latest, "2026-11");
  assert.match(v.note!, /last ones read/);
});

test("dataaudit2 M6: the spot-future gap is shown only when both prices are from about the same time", async () => {
  const { basisInSync, BASIS_SYNC_MS } = await import("./commodity-overview.ts");
  const t = Date.parse("2026-12-14T15:00:00Z");
  assert.equal(basisInSync(t, t - 12 * 60_000), true, "Yahoo's ~10-minute delay is fine");
  assert.equal(basisInSync(t - 18 * 3600_000, t), false, "a day-old future close against live spot is not a gap");
  assert.equal(basisInSync(null, t), false);
  assert.equal(BASIS_SYNC_MS, 30 * 60_000);
});
