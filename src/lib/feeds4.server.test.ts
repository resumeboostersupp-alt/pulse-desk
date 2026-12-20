// Feeds round 4, against an in-memory Postgres (PGlite) built from the real migrations: the statements the new steps
// run (listing changes, splits on stored closes and the adjusted view, the price check's kept rows, tick-to-screen
// delay rows, ALFRED vintages into the point-in-time store) and the SEC figures lookup. No network.
import { closeAfter } from "./test-pglite.ts";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { Sql } from "../lib/db.ts";
import { collectListings } from "./symbol-master.server.ts";
import { collectPriceAdjustments, adjustmentsFor } from "./price-adjustments.server.ts";
import { priceCheckDay, readPriceCheck } from "./price-consensus.server.ts";
import { readDelays, storeDelays } from "./stream-delay.server.ts";
import { collectVintages, revisionsOf } from "./store/alfred.server.ts";
import { figuresFor } from "./growth-any.server.ts";
import { collectCatalysts, CALENDAR_SOURCE_AV } from "./catalysts.server.ts";
import type { Fundamentals } from "./outside/sec-facts.ts";

async function memoryDb(): Promise<Sql> {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = closeAfter(new PGlite());
  for (const f of ["0002_screen.sql", "0003_kv.sql", "0068_pit_store.sql", "0074_feeds4.sql"]) await pg.exec(readFileSync(new URL(`../../migrations/${f}`, import.meta.url), "utf8"));
  const run = async <T,>(text: string, params: unknown[]) => (await pg.query<T>(text, params)).rows;
  const sql = (async <T,>(strings: TemplateStringsArray, ...values: unknown[]) => {
    let text = strings[0];
    values.forEach((_, i) => (text += `$${i + 1}${strings[i + 1]}`));
    return run<T>(text, values);
  }) as Sql;
  sql.query = <T,>(text: string, params: unknown[] = []) => run<T>(text, params);
  return sql;
}

const symbolFile = (rows: string[]) => ["Symbol|Security Name|Market Category|Test Issue|Financial Status|Round Lot Size|ETF|NextShares", ...rows, "File Creation Time: 1208202618:01|||||||"].join("\n");
const OTHER = ["ACT Symbol|Security Name|Exchange|CQS Symbol|ETF|Round Lot Size|Test Issue|NASDAQ Symbol", "A|Agilent Technologies, Inc. Common Stock|N|A|N|100|N|A", "File Creation Time: 1208202618:01||||||"].join("\n");

test("the listings step stores flags and writes the day's changes to listing_events", async () => {
  const sql = await memoryDb();
  const base = Array.from({ length: 5200 }, (_, i) => `S${String(i).padStart(4, "0")}|Company ${i} - Common Stock|Q|N|${i === 7 ? "D" : "N"}|100|N|N`);
  const serve = (nasdaq: string) => (async (u: string) => new Response(String(u).includes("nasdaqlisted") ? nasdaq : OTHER, { status: 200, headers: { "content-type": "text/plain" } })) as unknown as typeof fetch;
  const first = await collectListings(sql, new Date("2026-12-08T13:00:00Z"), serve(symbolFile(base)));
  assert.match(first, /listings stored 5201 .*1 with a Nasdaq status flag/);
  assert.equal((await sql`select count(*)::int as n from listing_events`)[0].n, 0, "a first read records no changes");
  const next = [...base.filter((r) => !r.startsWith("S0001|") && !r.startsWith("S0002|")), "NEWT|Company 1 - Common Stock|Q|N|N|100|N|N", "IPOX|Fresh Listing Inc. - Common Stock|Q|N|N|100|N|N"];
  // The stored list is stamped with the database's own clock, so "a day later" is counted from now.
  const later = new Date(Date.now() + 26 * 3600_000);
  const day = later.toISOString().slice(0, 10);
  const second = await collectListings(sql, later, serve(symbolFile(next)));
  assert.match(second, /1 listed, 1 delisted, 1 ticker changes/);
  const events = await sql<{ day: string; symbol: string; event: string; detail: { from?: string; to?: string } }>`select day::text as day, symbol, event, detail from listing_events order by symbol`;
  assert.deepEqual(events.map((e) => [e.day, e.symbol, e.event]), [[day, "IPOX", "listed"], [day, "NEWT", "ticker-change"], [day, "S0001", "ticker-change"], [day, "S0002", "delisted"]]);
  assert.equal(events[1].detail.from, "S0001");
  const [kept] = await sql<{ flags: Record<string, string>; tests: number }>`select value->'flags' as flags, (value->>'testIssues')::int as tests from kv where key = 'feed:listed-directory'`;
  assert.deepEqual(kept.flags, { S0007: "D" });
  assert.equal(kept.tests, 0);
});

const yahooChart = (splits: Record<string, { date: number; numerator: number; denominator: number }>) => ({ chart: { result: [{ meta: { regularMarketPrice: 95 }, timestamp: [1_796_600_000, 1_796_686_400], events: { splits }, indicators: { quote: [{ close: [92, 95], high: [93, 96], low: [91, 94], open: [92, 94], volume: [1, 1] }] } }] } });

test("a split in the stored closes is recorded once and the view puts earlier closes on today's basis", async () => {
  const sql = await memoryDb();
  const now = Date.parse("2026-12-08T22:00:00Z");
  const row = (s: string, d: string, c: number) => sql`insert into screen_days (symbol, day, close, ret1, ret5, ret20, z, surge, plunge, high63, low63) values (${s}, ${d}::date, ${c}, 0, 0, 0, null, false, false, false, false)`;
  for (const [s, d, c] of [["SITM", "2026-12-03", 297], ["SITM", "2026-12-04", 300], ["SITM", "2026-12-07", 92], ["SITM", "2026-12-08", 95], ["CRSH", "2026-12-04", 10], ["CRSH", "2026-12-07", 5], ["CALM", "2026-12-04", 50], ["CALM", "2026-12-07", 51]] as const) await row(s, d, c);
  const asked: string[] = [];
  const f = async (u: string) => {
    asked.push(new URL(u).pathname.split("/").pop()!);
    return new Response(JSON.stringify(yahooChart(u.includes("SITM") ? { "1": { date: Date.parse("2026-12-07T14:30:00Z") / 1000, numerator: 3, denominator: 1 } } : {})), { status: 200 });
  };
  const note = await collectPriceAdjustments(sql, { fetch: f, now });
  assert.match(note, /1 split recorded, 1 large move with no split/);
  assert.deepEqual(asked.sort(), ["CRSH", "SITM"], "only the two split-sized jumps are asked about");
  const adj = await adjustmentsFor(sql, ["SITM"]);
  assert.equal(adj.length, 1);
  assert.equal(adj[0].effective, "2026-12-07");
  assert.equal(adj[0].ratio, "3:1");
  const view = await sql<{ day: string; close: number; close_adj: number }>`select day::text as day, close, close_adj from screen_days_adj where symbol = 'SITM' order by day`;
  assert.deepEqual(view.map((r) => [r.day, r.close, Math.round(r.close_adj * 100) / 100]), [["2026-12-03", 297, 99], ["2026-12-04", 300, 100], ["2026-12-07", 92, 92], ["2026-12-08", 95, 95]]);
  const [calm] = await sql<{ close_adj: number }>`select close_adj from screen_days_adj where symbol = 'CALM' and day = '2026-12-04'`;
  assert.equal(calm.close_adj, 50);
  asked.length = 0;
  assert.match(await collectPriceAdjustments(sql, { fetch: f, now: now + 1800_000 }), /0 splits recorded, 0 large moves/);
  assert.deepEqual(asked, [], "a jump already judged is not asked about again");
  const refuse = async () => new Response("", { status: 429 });
  await row("NEWJ", "2026-12-04", 10);
  await row("NEWJ", "2026-12-07", 1);
  assert.match(await collectPriceAdjustments(sql, { fetch: refuse, now: now + 3600_000 }), /paused: query1\.finance\.yahoo\.com answered 429/);
  assert.match(await collectPriceAdjustments(sql, { fetch: f, now: now + 7200_000 }), /paused/);
});

test("a disagreement on an open page is kept in price_checks, once per market and source in ten minutes", async () => {
  const sql = await memoryDb();
  let t = 1_796_742_000_000;
  const f = async () => new Response(JSON.stringify({ chart: { result: [{ meta: { regularMarketPrice: 10.5, regularMarketTime: t / 1000 - 2 } }] } }), { status: 200 });
  const deps = { fetch: f, now: () => t, alpaca: async () => ({ source: "Alpaca (IEX)", price: 10.0, asOf: t - 1000, readAt: t }), open: true, sql };
  await readPriceCheck("ZZDIS", "equity", deps);
  t += 30_000;
  await readPriceCheck("ZZDIS", "equity", deps);
  const day = await priceCheckDay(sql);
  assert.deepEqual(day, { rows: 2, markets: 1, rejected: 0, bySource: { "Alpaca (IEX)": 1, Yahoo: 1 } });
  const [r] = await sql<{ verdict: string; gap: number; band: number }>`select verdict, gap, band from price_checks where source = 'Yahoo'`;
  assert.equal(r.band, 0.005);
  assert.ok(Math.abs(r.gap - 0.05) < 1e-9);
});

test("tick-to-screen rows add up per source and hour", async () => {
  const sql = await memoryDb();
  const now = Date.parse("2026-12-08T22:10:00Z");
  await storeDelays(sql, [{ source: "pyth", samples: 100, p50: 100, p95: 500, maxMs: 900, gaps: 0 }], now);
  await storeDelays(sql, [{ source: "pyth", samples: 300, p50: 500, p95: 2000, maxMs: 2500, gaps: 1 }, { source: "yahoo", samples: 40, p50: 1000, p95: 5000, maxMs: 6000, gaps: 0 }], now + 60_000);
  const [row] = await sql<{ samples: number; p50_ms: number; p95_ms: number; gaps: number }>`select samples, p50_ms, p95_ms, gaps from feed_latency where source = 'pyth'`;
  assert.deepEqual(row, { samples: 400, p50_ms: 400, p95_ms: 2000, gaps: 1 });
  assert.equal((await sql`select count(*)::int as n from feed_latency`)[0].n, 2);
  assert.deepEqual(await readDelays({ query: async () => { throw new Error("no table"); } }), []);
});

test("ALFRED vintages land in the point-in-time store as first prints and revisions, and a re-read writes nothing", async () => {
  const sql = await memoryDb();
  const now = Date.parse("2026-12-08T22:00:00Z");
  const urls: string[] = [];
  const answer = { observations: [
    { realtime_start: "2026-11-06", realtime_end: "2026-12-03", date: "2026-10-01", value: "159800" },
    { realtime_start: "2026-12-04", realtime_end: "9999-12-31", date: "2026-10-01", value: "159836" },
    { realtime_start: "2026-12-04", realtime_end: "9999-12-31", date: "2026-11-01", value: "159990" },
  ] };
  const f = async (u: string) => { urls.push(u); return new Response(JSON.stringify(answer), { status: 200 }); };
  assert.match(await collectVintages(sql, { now, key: null }), /no FRED key/);
  const note = await collectVintages(sql, { now, key: "test-key", fetch: f });
  assert.match(note, /3 series read, 9 new vintage rows; 11 still due/);
  assert.ok(!note.includes("test-key"), "the key is never in the note");
  assert.equal(urls.length, 3);
  assert.ok(urls.every((u) => new URL(u).host === "api.stlouisfed.org"));
  const first = new URL(urls[0]).searchParams.get("series_id")!;
  const rev = await revisionsOf(sql, first);
  assert.deepEqual(rev.map((r) => [r.period, r.first, r.latest, r.revisions]), [["2026-11-01", 159990, 159990, 0], ["2026-10-01", 159800, 159836, 1]]);
  const [basis] = await sql<{ b: string }>`select distinct known_basis as b from observations`;
  assert.equal(basis.b, "alfred");
  assert.match(await collectVintages(sql, { now: now + 60_000, key: "test-key", fetch: f }), /3 series read, 9 new vintage rows; 8 still due/, "the next three series, not the same ones");
  const before = (await sql<{ n: number }>`select count(*)::int as n from observations`)[0].n;
  await collectVintages(sql, { now: now + 30 * 3600_000, key: "test-key", fetch: f });
  const again = await sql<{ n: number }>`select count(*)::int as n from observations where series_id = ${`fred:${first}:vintages`}`;
  assert.equal(again[0].n, 3, "a re-read of the same vintages adds no row");
  assert.ok((await sql<{ n: number }>`select count(*)::int as n from observations`)[0].n >= before);
  const refused = await collectVintages(await memoryDb(), { now, key: "test-key", fetch: async () => new Response("", { status: 429 }) });
  assert.match(refused, /paused: api\.stlouisfed\.org answered 429/);
});

const quarter = (end: string, revenue: number) => ({ end, form: "10-Q", revenue, grossProfit: null, operatingIncome: null, netIncome: null, epsDiluted: null, operatingCashFlow: -1e6, capex: null, freeCashFlow: null, cash: 5e6, totalDebt: null, netDebt: null, totalAssets: null, equity: null, sharesOutstanding: null, dilutedShares: null, grossMargin: null, operatingMargin: null, netMargin: null, derived: [] });
const fundamentals = (ends: string[]): Fundamentals => ({ entity: "T", quarters: ends.map((e, i) => quarter(e, 10 + i)), years: [], ttm: { end: null, basis: null, revenue: null, netIncome: null, eps: null, operatingCashFlow: null, freeCashFlow: null }, shares: null, latest: null, filed: null, tags: {} });

test("the figures lookup hands back SEC filings where they are newer or the only read, and says so", async () => {
  const sql = await memoryDb();
  const put = (key: string, value: unknown) => sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now())`;
  const nasdaqFigs = { quarters: [{ end: "2026-06-30", revenue: { lo: 9, hi: 9 }, exact: true }], balance: null, unitsChecked: true, problem: null };
  await put("cheap-growth-figs:AAA", { readAt: "2026-11-30T00:00:00Z", status: "ok", figures: nasdaqFigs });
  await put("growth-any-figs:BBB", { readAt: "2026-11-30T00:00:00Z", status: "ok", figures: nasdaqFigs });
  await put("sec-fundamentals:AAA", { at: Date.parse("2026-12-08T00:00:00Z"), ok: true, cik: "0000000001", data: fundamentals(["2026-06-30", "2026-09-30"]) });
  await put("sec-fundamentals:BBB", { at: Date.parse("2026-12-08T00:00:00Z"), ok: true, cik: "0000000002", data: fundamentals(["2026-06-30"]) });
  await put("sec-fundamentals:BRK-B", { at: Date.parse("2026-12-08T00:00:00Z"), ok: true, cik: "0000000003", data: fundamentals(["2026-09-30"]) });
  await put("sec-fundamentals:FRGN", { at: Date.parse("2026-12-08T00:00:00Z"), ok: true, cik: null, data: null });
  const got = await figuresFor(sql, ["AAA", "BBB", "BRK.B", "FRGN", "NONE"]);
  assert.equal(got.get("AAA")!.from, "sec-filings", "the SEC copy holds a newer quarter");
  assert.equal(got.get("AAA")!.stored.figures!.quarters.length, 2);
  assert.equal(got.get("BBB")!.from, "any-price", "the same newest quarter: the stored read stays");
  assert.equal(got.get("BRK.B")!.from, "sec-filings", "looked up under the SEC's spelling");
  assert.equal(got.get("FRGN")!.stored.status, "none");
  assert.equal(got.get("NONE"), undefined);
  // green1 (2026-12-19): the stale-quarter health count reads the same pick: AAA's SEC copy holds the reported
  // quarter, so only BBB (Nasdaq-era 2026-06-30 on both) is stale against a 2026-11-05 report.
  await put("earnings-reported", { AAA: ["2026-11-05", ""], BBB: ["2026-11-05", ""] });
  const { staleFinancials } = await import("./financials-fresh.server.ts");
  assert.deepEqual(await staleFinancials(sql, "2026-12-10"), { stale: 1, checked: 2, symbols: ["BBB"], filingDue: 1 });
});

test("with Nasdaq on hold the catalysts step dates stocks from Alpha Vantage's calendar, once in 20 hours", async () => {
  const sql = await memoryDb();
  const now = Date.parse("2026-12-08T22:00:00Z");
  await sql`insert into kv (key, value, at) values ('catalysts-refusal', ${JSON.stringify({ host: "api.nasdaq.com", status: 403, at: "2026-12-08T19:00:00Z" })}::jsonb, now())`;
  const hosts: string[] = [];
  const f = async (u: string) => { hosts.push(new URL(u).host); return new Response("{}", { status: 200, headers: { "content-type": "application/json" } }); };
  let avReads = 0;
  const avCalendar = async () => { avReads++; return [{ symbol: "AAPL", reportDate: "2026-12-10", fiscalDateEnding: "2026-09-30", estimate: 1.62, currency: "USD", timing: "a" as const }]; };
  const note = await collectCatalysts(sql, { now, fetch: f as never, gapMs: 0, listed: ["AAPL", "MSFT"], finnhubKey: null, avCalendar, budgetMs: 15_000 });
  assert.match(note, /earnings calendar from Alpha Vantage \(1 companies\)/);
  assert.ok(!hosts.includes("api.nasdaq.com"), "no request to the refused host");
  const [rec] = await sql<{ e: { date: string; sources: string[] } }>`select value->'earnings' as e from kv where key = 'catalysts:AAPL'`;
  assert.equal(rec.e.date, "2026-12-10");
  assert.deepEqual(rec.e.sources, [CALENDAR_SOURCE_AV]);
  const [next] = await sql<{ through: string; hits: number }>`select value->>'calendarThrough' as through, (value->>'calendarHits')::int as hits from kv where key = 'catalysts-next'`;
  assert.ok(next.through >= "2027-01-07");
  assert.equal(next.hits, 1);
  await collectCatalysts(sql, { now: now + 3600_000, fetch: f as never, gapMs: 0, listed: ["AAPL", "MSFT"], finnhubKey: null, avCalendar, budgetMs: 15_000 });
  assert.equal(avReads, 1, "not read again inside 20 hours");
});

// Unlock round (2026-12-09): a failed Alpha Vantage calendar read is remembered with its reason and not asked again
// for six hours. Before, every collector run asked again (up to three an hour against 25 a day).
test("a failed Alpha Vantage calendar read is asked again only after six hours, and the note says why and when", async () => {
  const sql = await memoryDb();
  const now = Date.parse("2026-12-08T22:00:00Z");
  await sql`insert into kv (key, value, at) values ('catalysts-refusal', ${JSON.stringify({ host: "api.nasdaq.com", status: 403, at: "2026-12-08T19:00:00Z" })}::jsonb, now())`;
  const f = async () => new Response("{}", { status: 200, headers: { "content-type": "application/json" } });
  let avReads = 0;
  let answer: Array<{ symbol: string; reportDate: string; fiscalDateEnding: string | null; estimate: number | null; currency: string; timing: "a" }> | null = null;
  const avCalendar = async () => { avReads++; return answer; };
  const run = (at: number) => collectCatalysts(sql, { now: at, fetch: f as never, gapMs: 0, listed: ["AAPL"], finnhubKey: null, avCalendar, budgetMs: 15_000 });
  assert.match(await run(now), /Alpha Vantage's earnings calendar was not read: no answer; asked again in 6 h/);
  assert.match(await run(now + 30 * 60_000), /was not read 30 min ago \(no answer\); asked again 6 h from now/);
  assert.match(await run(now + 5 * 3600_000), /was not read 300 min ago/);
  assert.equal(avReads, 1, "three collector runs inside six hours made one request, not three");
  answer = [{ symbol: "AAPL", reportDate: "2026-12-10", fiscalDateEnding: "2026-09-30", estimate: 1.62, currency: "USD", timing: "a" }];
  assert.match(await run(now + 6 * 3600_000 + 1000), /earnings calendar from Alpha Vantage \(1 companies\)/);
  assert.equal(avReads, 2);
});
