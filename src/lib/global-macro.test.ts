import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeFetch, fixture, fixtureText, memory, status } from "./__fixtures__/free-feeds/kit.ts";
import { cliRows, cliWords, latestRows, monthLabel, oecdCliUrl, oecdCpiUrl, oecdUnemploymentUrl, parseSdmxCsv } from "./outside/oecd.ts";
import { CHOKEPOINTS, parsePortwatch, portwatchUrl } from "./outside/portwatch.ts";
import { jodiCollector, jodiTablesFromText, jodiUrl, jodiView, mergeTables, settledMonth, tablesFromJson, tablesToJson } from "./outside/jodi.ts";
import { JODI_KEY, collectGlobalMacro, loadGlobalCommodities, loadJodiOil, loadOecdMacro, loadPortWatch, loadWorldEconomy, monthsBack, peekJodiOil } from "./global-macro.server.ts";
import { noteState } from "./collector-budget.ts";

const NOW = Date.parse("2026-12-07T15:00:00Z");
const HOUR = 3600_000;
const CLI = fixtureText("oecd-cli.csv");
const UNE = fixtureText("oecd-une.csv");
const CPI = fixtureText("oecd-cpi.csv");
const PW = fixture("portwatch-chokepoints.json");
const PRIMARY = fixtureText("jodi-primary-2026.csv");
const SECONDARY = fixtureText("jodi-secondary-2026.csv");

type Rows = Array<{ value: unknown }>;
const kvValue = async (sql: unknown, key: string) => {
  const rows = await (sql as (s: TemplateStringsArray, ...v: unknown[]) => Promise<Rows>)`select value from kv where key = ${key}`;
  const v = rows[0]?.value;
  return (typeof v === "string" ? JSON.parse(v) : v) as Record<string, unknown> | undefined;
};

// ------------------------------------------------------------------ OECD

test("OECD leading indicators: the live table's latest month, one- and three-month changes, twelve months for the line", () => {
  const rows = cliRows(parseSdmxCsv(CLI));
  assert.deepEqual(rows.map((r) => r.area), ["USA", "CAN", "GBR", "DEU", "FRA", "ITA", "JPN", "CHN", "IND", "G7"], "table order, G7 members first");
  const us = rows[0];
  assert.equal(us.period, "2026-11");
  assert.equal(us.level, 100.94);
  assert.equal(us.ch1, 0.01);
  assert.equal(us.ch3, 0.07);
  assert.equal(us.series.length, 12);
  assert.equal(us.series[11].period, "2026-11");
  assert.equal(cliWords(us), "above its long-run trend and rising");
  const china = rows.find((r) => r.area === "CHN")!;
  assert.equal(cliWords(china), "below its long-run trend and falling");
  assert.equal(cliWords({ level: 100, ch1: null }), "above its long-run trend");
  assert.equal(monthLabel("2026-11"), "Nov 2026");
  assert.equal(monthLabel("junk"), "–");
});

test("OECD unemployment and prices: latest month per economy, the month before; columns found by name; junk is null", () => {
  const une = latestRows(parseSdmxCsv(UNE));
  assert.deepEqual(une.find((r) => r.area === "USA"), { area: "USA", name: "United States", period: "2026-11", value: 4, prev: 4.1, yearAgo: null });
  assert.equal(une.find((r) => r.area === "OECD")!.name, "OECD total");
  const cpi = latestRows(parseSdmxCsv(CPI));
  assert.deepEqual(cpi.find((r) => r.area === "IND"), { area: "IND", name: "India", period: "2026-10", value: 6.1, prev: 5.6, yearAgo: null });
  assert.equal(cpi.find((r) => r.area === "JPN"), undefined, "an economy the OECD did not answer for has no row");
  assert.equal(parseSdmxCsv("a,b\n1,2"), null);
  assert.equal(parseSdmxCsv(null), null);
  assert.equal(parseSdmxCsv("REF_AREA,TIME_PERIOD,OBS_VALUE\nUSA,2026-01,NaN\nUSA,2026,1"), null, "no usable row");
  // A year-ago figure when the table reaches back far enough.
  const long = parseSdmxCsv("REF_AREA,TIME_PERIOD,OBS_VALUE\nUSA,2025-10,4.2\nUSA,2026-09,4.3\nUSA,2026-10,4.4");
  assert.deepEqual(latestRows(long)[0], { area: "USA", name: "United States", period: "2026-10", value: 4.4, prev: 4.3, yearAgo: 4.2 });
});

test("OECD addresses: the three dataflows, keyless, csv, starting where asked", () => {
  assert.equal(monthsBack(NOW, 14), "2025-10");
  assert.equal(monthsBack(Date.parse("2027-01-15T00:00:00Z"), 1), "2026-12");
  assert.match(oecdCliUrl("2025-10"), /^https:\/\/sdmx\.oecd\.org\/public\/rest\/data\/OECD\.SDD\.STES,DSD_STES@DF_CLI,\/USA\+.*\+G20\.M\.LI\.\.\.AA\.\.\.H\?startPeriod=2025-10&format=csvfile$/);
  assert.match(oecdUnemploymentUrl("2025-08"), /DF_IALFS_UNE_M,1\.0\/.*\.UNE_LF_M\.PT_LF_SUB\._Z\.Y\._T\.Y_GE15\._Z\.M\?startPeriod=2025-08/);
  assert.match(oecdCpiUrl("2025-08"), /DF_PRICES_ALL,1\.0\/.*\.M\.N\.CPI\.PA\._T\.N\.GY\?startPeriod=2025-08/);
});

test("OECD loader: three requests one after the other, kept a day, a refusal pauses a day with the last figures kept", async () => {
  const sql = await memory();
  let refuse = false;
  const ff = fakeFetch([
    [/DF_CLI/, () => (refuse ? status(429)() : new Response(CLI, { status: 200 }))],
    [/DF_IALFS_UNE_M/, UNE],
    [/DF_PRICES_ALL/, CPI],
  ]);
  const a = await loadOecdMacro({ sql, fetch: ff.fetch, now: NOW });
  assert.equal(ff.calls.length, 3);
  assert.ok(ff.calls.every((c) => c.headers["User-Agent"] === "PulseDesk/1.0 (personal research)"));
  assert.equal(a.data!.cli.length, 10);
  assert.equal(a.data!.unemployment.length, 9);
  assert.equal(a.note, null);
  const b = await loadOecdMacro({ sql, fetch: ff.fetch, now: NOW + 20 * HOUR });
  assert.equal(ff.calls.length, 3, "kept for a day");
  assert.equal(b.data!.cli[0].level, 100.94);
  refuse = true;
  const c = await loadOecdMacro({ sql, fetch: ff.fetch, now: NOW + 25 * HOUR });
  assert.equal(ff.calls.length, 4, "the refusal stops the read at the first request");
  assert.match(c.note!, /turned a request down just now \(answer 429\)/);
  assert.equal(c.data!.cli[0].level, 100.94, "last figures kept");
  await loadOecdMacro({ sql, fetch: ff.fetch, now: NOW + 30 * HOUR });
  assert.equal(ff.calls.length, 4, "paused: no request for a day");
});

// ------------------------------------------------------------------ IMF PortWatch

test("PortWatch: seven-day averages per chokepoint against the same weekdays a year earlier, in display order", () => {
  const v = parsePortwatch(PW)!;
  assert.equal(v.latest, "2026-11-29");
  assert.deepEqual(v.points.map((p) => p.id), CHOKEPOINTS.map((c) => c.id));
  const suez = v.points[0];
  assert.equal(suez.name, "Suez Canal");
  assert.equal(suez.from, "2026-11-23");
  assert.equal(suez.to, "2026-11-29");
  assert.equal(suez.ships, 42.1);
  assert.equal(suez.tankers, 14);
  assert.equal(suez.yearAgoShips, 43.3);
  assert.equal(suez.vsYear, -0.026);
  assert.equal(suez.daily.length, 14, "the recent window only, not the year-ago days");
  assert.ok(suez.daily.every((d) => d.date >= "2026-11-16"));
  const hormuz = v.points.find((p) => p.id === "chokepoint6")!;
  assert.equal(hormuz.ships, 1.7);
  assert.equal(hormuz.vsYear, -0.968);
  assert.equal(parsePortwatch({ features: [] }), null);
  assert.equal(parsePortwatch({ error: { code: 400 } }), null);
  assert.equal(parsePortwatch(null), null);
});

test("PortWatch: a chokepoint with fewer than five of the seven days is left out; no year-ago days gives no comparison", () => {
  const f = (date: string, id: string, n: number) => ({ attributes: { date, portid: id, n_total: n, n_tanker: null, capacity: null } });
  const raw = { features: [f("2026-11-29", "chokepoint1", 40), f("2026-11-28", "chokepoint1", 44), ...["29", "28", "27", "26", "25"].map((d) => f(`2026-11-${d}`, "chokepoint2", 30))] };
  const v = parsePortwatch(raw)!;
  assert.deepEqual(v.points.map((p) => p.id), ["chokepoint2"]);
  assert.equal(v.points[0].ships, 30);
  assert.equal(v.points[0].yearAgoShips, null);
  assert.equal(v.points[0].vsYear, null);
  assert.equal(v.points[0].tankers, null);
});

test("PortWatch address: one query for the chosen chokepoints, the recent weeks and the same weeks a year earlier", () => {
  const u = new URL(portwatchUrl(NOW));
  assert.equal(u.host, "services9.arcgis.com");
  const where = u.searchParams.get("where")!;
  assert.match(where, /portid IN \('chokepoint1','chokepoint4',/);
  assert.match(where, /date >= DATE '2026-11-13'/);
  assert.match(where, /date >= DATE '2025-11-07' AND date <= DATE '2025-12-15'/);
  assert.equal(u.searchParams.get("f"), "json");
  assert.equal(u.searchParams.get("returnGeometry"), "false");
});

test("PortWatch loader: one request, kept twelve hours, a 403 pauses it a day", async () => {
  const sql = await memory();
  let code = 200;
  const ff = fakeFetch([[/Daily_Chokepoints_Data/, () => (code === 200 ? new Response(JSON.stringify(PW), { status: 200 }) : new Response("", { status: code }))]]);
  const a = await loadPortWatch({ sql, fetch: ff.fetch, now: NOW });
  assert.equal(ff.calls.length, 1);
  assert.equal(a.data!.points.length, 9);
  await loadPortWatch({ sql, fetch: ff.fetch, now: NOW + 11 * HOUR });
  assert.equal(ff.calls.length, 1);
  code = 403;
  const c = await loadPortWatch({ sql, fetch: ff.fetch, now: NOW + 13 * HOUR });
  assert.equal(ff.calls.length, 2);
  assert.match(c.note!, /answer 403/);
  assert.equal(c.data!.points.length, 9);
  await loadPortWatch({ sql, fetch: ff.fetch, now: NOW + 20 * HOUR });
  assert.equal(ff.calls.length, 2);
});

// ------------------------------------------------------------------ JODI

const allTables = () => mergeTables(jodiTablesFromText("primary", PRIMARY), jodiTablesFromText("secondary", SECONDARY));

test("JODI: crude production, stocks and demand for the named economies, each at its own latest month", () => {
  const v = jodiView(allTables())!;
  assert.equal(v.latestMonth, "2026-09");
  const prod = v.series.find((s) => s.id === "production")!;
  const us = prod.economies.find((e) => e.code === "US")!;
  assert.deepEqual(us.latest, { month: "2026-09", value: 13953 });
  assert.deepEqual(us.prev, { month: "2026-08", value: 13965 });
  assert.deepEqual(prod.economies.find((e) => e.code === "CN")!.latest, { month: "2026-08", value: 4353 });
  assert.equal(prod.economies.find((e) => e.code === "RU")!.latest, null, "'-' in the file is missing, never zero");
  assert.deepEqual(prod.economies.find((e) => e.code === "KR")!.latest, { month: "2026-09", value: 0 }, "a reported zero stays zero");
  const stocks = v.series.find((s) => s.id === "stocks")!;
  assert.equal(stocks.units, "thousand barrels");
  assert.deepEqual(stocks.economies.find((e) => e.code === "JP")!.latest, { month: "2026-09", value: 249909 });
  const demand = v.series.find((s) => s.id === "demand")!;
  assert.deepEqual(demand.economies.find((e) => e.code === "US")!.latest, { month: "2026-09", value: 21602 });
});

test("JODI reporters: the latest month most economies have reported, summed over those that reported both months", () => {
  const v = jodiView(allTables())!;
  const prod = v.series.find((s) => s.id === "production")!.reporters!;
  assert.deepEqual(prod, { month: "2026-07", prevMonth: "2026-06", economies: 60, total: 51979, prevTotal: 50764, change: 1215 });
  assert.equal(v.series.find((s) => s.id === "demand")!.reporters!.month, "2026-08");
  const t = new Map([["A", new Map([["2026-01", 1], ["2026-02", 2]])], ["B", new Map([["2026-01", 1]])]]);
  assert.equal(settledMonth(t), "2026-01", "February has one reporter of two: under 90%");
});

test("JODI collector: only the kept rows; another file's header is refused; tables survive a trip through JSON", () => {
  const c = jodiCollector("primary");
  c.line("REF_AREA,TIME_PERIOD,ENERGY_PRODUCT,FLOW_BREAKDOWN,UNIT_MEASURE,OBS_VALUE,ASSESSMENT_CODE");
  c.line("US,2026-09,CRUDEOIL,INDPROD,KBD,13952.7000,1");
  c.line("US,2026-09,CRUDEOIL,INDPROD,KTONS,59000,1");
  c.line("US,2026-09,NGL,INDPROD,KBD,7000,1");
  c.line("SA,2026-09,CRUDEOIL,INDPROD,KBD,x,3");
  c.line("US,2026-09,TOTPRODS,TOTDEMO,KBD,21602,1");
  assert.equal(c.rows(), 1);
  assert.deepEqual([...c.tables()!.production!], [["US", new Map([["2026-09", 13952.7]])]]);
  assert.equal(c.tables()!.demand, undefined, "demand lives in the secondary file");
  assert.throws(() => jodiCollector("primary").line("a,b,c"));
  assert.equal(jodiTablesFromText("primary", "a,b,c\n1,2,3"), null);
  const t = allTables();
  const back = tablesFromJson(JSON.parse(JSON.stringify(tablesToJson(t))))!;
  assert.deepEqual(jodiView(back), jodiView(t));
  assert.equal(jodiView({}), null);
  assert.equal(jodiUrl("primary", 2026, true), "https://www.jodidata.org/_resources/files/downloads/oil-data/annual-csv/primary/primaryyear2026.csv");
  assert.equal(jodiUrl("secondary", 2025, false), "https://www.jodidata.org/_resources/files/downloads/oil-data/annual-csv/secondary/2025.csv");
});

/** A 200 answer whose body arrives in small chunks that split lines, with a Last-Modified header. */
const chunked = (text: string, lastModified = "Sun, 22 Nov 2026 06:09:47 GMT") => {
  const bytes = new TextEncoder().encode(text);
  const body = new ReadableStream<Uint8Array>({
    start(ctrl) {
      for (let i = 0; i < bytes.length; i += 997) ctrl.enqueue(bytes.slice(i, i + 997));
      ctrl.close();
    },
  });
  return new Response(body, { status: 200, headers: { "last-modified": lastModified } });
};

test("JODI loader: streams both files once, keeps them a day, asks If-Modified-Since next time and keeps the figures on a 304", async () => {
  const sql = await memory();
  const ff = fakeFetch([
    [/primary\/primaryyear2026\.csv/, (_u: string, init?: RequestInit) => ((init?.headers as Record<string, string>)?.["If-Modified-Since"] ? new Response(null, { status: 304 }) : chunked(PRIMARY))],
    [/secondary\/secondaryyear2026\.csv/, (_u: string, init?: RequestInit) => ((init?.headers as Record<string, string>)?.["If-Modified-Since"] ? new Response(null, { status: 304 }) : chunked(SECONDARY))],
  ]);
  const a = await loadJodiOil({ sql, fetch: ff.fetch, now: NOW });
  assert.deepEqual(ff.calls.map((c) => c.url.split("/").pop()), ["primaryyear2026.csv", "secondaryyear2026.csv"], "December: no earlier year's file needed");
  assert.equal(a.note, null);
  assert.equal(a.data!.view.latestMonth, "2026-09");
  assert.deepEqual(jodiView(allTables()), a.data!.view, "chunked stream reads the same as the whole text");
  await loadJodiOil({ sql, fetch: ff.fetch, now: NOW + 23 * HOUR });
  assert.equal(ff.calls.length, 2, "kept a day");
  const c = await loadJodiOil({ sql, fetch: ff.fetch, now: NOW + 25 * HOUR });
  assert.equal(ff.calls.length, 4);
  assert.equal(ff.calls[2].headers["If-Modified-Since"], "Sun, 22 Nov 2026 06:09:47 GMT");
  assert.deepEqual(c.data!.view, a.data!.view, "unchanged files: the kept figures stand");
  assert.equal(c.readAt, new Date(NOW + 25 * HOUR).toISOString(), "and count as a fresh read");
  const kept = await kvValue(sql, JODI_KEY);
  assert.ok(JSON.stringify(kept).length < 200_000, "the store keeps a few series, not the files");
});

test("JODI loader early in a year: the running year's file is missing, so the closed year's file is read", async () => {
  const sql = await memory();
  const ff = fakeFetch([
    [/primary\/2026\.csv/, () => chunked(PRIMARY)],
    [/secondary\/2026\.csv/, () => chunked(SECONDARY)],
  ]);
  const v = await loadJodiOil({ sql, fetch: ff.fetch, now: Date.parse("2027-01-20T12:00:00Z") });
  assert.deepEqual(ff.calls.map((c) => c.url.split("/").slice(-2).join("/")), ["primary/primaryyear2027.csv", "primary/2026.csv", "secondary/secondaryyear2027.csv", "secondary/2026.csv"]);
  assert.equal(v.data!.view.latestMonth, "2026-09");
});

test("JODI loader: a refusal pauses the host for a day; a page view never downloads, it reads the store", async () => {
  const sql = await memory();
  const none = fakeFetch([]);
  const empty = await peekJodiOil({ sql, now: NOW });
  assert.equal(empty.data, null);
  assert.match(empty.note!, /Not read yet/);
  const ff = fakeFetch([[/jodidata/, status(403)]]);
  const r = await loadJodiOil({ sql, fetch: ff.fetch, now: NOW });
  assert.equal(ff.calls.length, 1, "stops at the first refusal");
  assert.match(r.note!, /answer 403/);
  const p = await peekJodiOil({ sql, now: NOW + HOUR });
  assert.match(p.note!, /turned a request down \(answer 403\)/);
  await loadJodiOil({ sql, fetch: ff.fetch, now: NOW + 2 * HOUR });
  assert.equal(ff.calls.length, 1, "paused");
  assert.equal(none.calls.length, 0);
});

// ------------------------------------------------------------------ the collector step and the page shapes

const allRoutes = () =>
  fakeFetch([
    [/DF_CLI/, CLI],
    [/DF_IALFS_UNE_M/, UNE],
    [/DF_PRICES_ALL/, CPI],
    [/Daily_Chokepoints_Data/, PW],
    [/primaryyear2026/, () => chunked(PRIMARY)],
    [/secondaryyear2026/, () => chunked(SECONDARY)],
  ]);

test("collector step: writes the three feeds once, then asks no host until they are due; its note reads as a clean run", async () => {
  const sql = await memory();
  const ff = allRoutes();
  const a = await collectGlobalMacro({ sql, fetch: ff.fetch, now: NOW, budgetMs: 30_000 });
  assert.equal(ff.calls.length, 6);
  assert.equal(a, "global macro: OECD 10 leading indicators to 2026-11; PortWatch 9 chokepoints to 2026-11-29; JODI to 2026-09");
  assert.equal(noteState(a), "ok");
  const b = await collectGlobalMacro({ sql, fetch: ff.fetch, now: NOW + HOUR, budgetMs: 30_000 });
  assert.equal(ff.calls.length, 6, "nothing due an hour later");
  assert.equal(b, a);
  for (const key of ["feed:oecd-macro", "feed:imf-portwatch", "feed:jodi-oil"]) assert.ok((await kvValue(sql, key))?.data, key);
  assert.equal(await collectGlobalMacro({ sql, fetch: ff.fetch, now: NOW, budgetMs: 1_000 }), "global macro skipped: out of time");
});

test("collector step: a refused host makes the run partial, not failed, and keeps the other feeds", async () => {
  const sql = await memory();
  const ff = fakeFetch([[/sdmx\.oecd\.org/, status(429)], [/Daily_Chokepoints_Data/, PW], [/primaryyear2026/, () => chunked(PRIMARY)], [/secondaryyear2026/, () => chunked(SECONDARY)]]);
  const note = await collectGlobalMacro({ sql, fetch: ff.fetch, now: NOW, budgetMs: 30_000 });
  assert.match(note, /OECD nothing held; PortWatch 9 chokepoints/);
  assert.match(note, /partial: OECD \(SDMX API\) not refreshed$/);
  assert.equal(noteState(note), "degraded");
});

test("page shapes: the Economy section gets the OECD view; the Commodities tab gets PortWatch and JODI's view without the kept files", async () => {
  const sql = await memory();
  const ff = allRoutes();
  await collectGlobalMacro({ sql, fetch: ff.fetch, now: NOW, budgetMs: 30_000 });
  const n = ff.calls.length;
  const w = await loadWorldEconomy({ sql, fetch: ff.fetch, now: NOW + HOUR });
  assert.deepEqual(Object.keys(w), ["oecd"]);
  assert.deepEqual(Object.keys(w.oecd.data!).sort(), ["cli", "cpi", "unemployment"]);
  const g = await loadGlobalCommodities({ sql, fetch: ff.fetch, now: NOW + HOUR });
  assert.deepEqual(Object.keys(g).sort(), ["jodi", "portwatch"]);
  assert.deepEqual(Object.keys(g.jodi.data!).sort(), ["latestMonth", "series"]);
  assert.ok(!("files" in (g.jodi.data as object)));
  assert.equal(g.jodi.source, "JODI-Oil World Database");
  assert.equal(g.portwatch.data!.points[0].name, "Suez Canal");
  assert.equal(ff.calls.length, n, "page views within the refresh windows ask no host");
  for (const v of [w.oecd, g.portwatch, g.jodi]) assert.ok(v.readAt, v.source);
});
