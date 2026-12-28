// The catalysts collector and loaders against an in-memory database and a fake fetch: what is read, what is stored,
// the shared Nasdaq refusal record, and the forward record of 2026-12-07-catalyst-window-forward. No network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { migratedDb } from "./test-pglite.ts";
import { collectCatalysts, loadCatalystIndex, loadStockCatalysts, MACRO_KEY, NEXT_KEY, REFUSAL_KEY, SHARED_REFUSAL_KEY } from "./catalysts.server.ts";
import { collectCatalystWindow, FORWARD_KEY, gradeCatalystWindow } from "./catalyst-window.server.ts";
import { rowsFor, windowTally, type WindowRow } from "./catalyst-window.ts";

const NOW = Date.parse("2026-12-07T23:00:00Z");
const EARN = (date: string) => ({ data: { reportText: `ABC Inc. is expected* to report earnings on ${date} after market close. The report will be for the fiscal Quarter ending Oct 2026. According to Zacks Investment Research, based on 5 analysts' forecasts, the consensus EPS forecast for the quarter is $0.40.` } });
const DIVS = { data: { dividends: { rows: [{ exOrEffDate: "12/14/2026", amount: "$0.10", paymentDate: "12/30/2026", declarationDate: "11/30/2026" }] } } };

type Call = string;
function fakeFetch(calls: Call[], refuseAt: RegExp | null = null) {
  return async (url: string) => {
    calls.push(url);
    if (refuseAt && refuseAt.test(url)) return new Response("<html>denied</html>", { status: 403, headers: { "content-type": "text/html" } });
    const body = /earnings-date/.test(url) ? EARN("12/10/2026") : /dividends/.test(url) ? DIVS : /calendar\/splits/.test(url) ? { data: { rows: [{ symbol: "XYZ", ratio: "2 : 1", executionDate: "12/20/2026" }] } } : /ipo\/calendar/.test(url) ? { data: { priced: { rows: [] } } } : /release_dates/.test(url) ? { "Gross Domestic Product": { release_dates: ["2026-12-22T13:30:00Z"] }, "Gross Domestic Product by Industry": { release_dates: ["2026-12-22T13:30:00Z"] } } : /fiscaldata/.test(url) ? { data: [] } : null;
    if (/census\.gov/.test(url)) return new Response("<table></table>", { status: 200, headers: { "content-type": "text/html" } });
    return new Response(JSON.stringify(body), { status: body ? 200 : 404, headers: { "content-type": "application/json" } });
  };
}

test("collector: reads due stocks two requests each, stores the record and the list pages' row; a second pass reads nothing", async () => {
  const sql = await migratedDb();
  const calls: Call[] = [];
  // BEA's dates come from FRED's kept copy (src21), never from bea.gov.
  await sql`insert into kv (key, value, at) values ('feed:bea-fred', ${JSON.stringify({ at: NOW, data: { days: { "Gross Domestic Product": ["2026-12-23"] }, figures: {}, left: [] } })}::jsonb, now())`;
  const note = await collectCatalysts(sql, { fetch: fakeFetch(calls), now: NOW, gapMs: 0, listed: ["ABC", "DEF"], finnhubKey: null });
  assert.ok(!calls.some((u) => /bea\.gov/.test(u)));
  assert.match(note, /read 2 stocks \(4 requests\)/);
  assert.equal(calls.filter((u) => /analyst\/ABC\/earnings-date/.test(u)).length, 1);
  assert.equal(calls.filter((u) => /quote\/ABC\/dividends/.test(u)).length, 1);
  const [next] = await sql<{ value: { recs: Record<string, unknown>; read: string[] } }>`select value from kv where key = ${NEXT_KEY}`;
  assert.deepEqual(next.value.read.sort(), ["ABC", "DEF"]);
  assert.deepEqual(next.value.recs.ABC, { e: ["2026-12-10", "a", 0], x: "2026-12-14", p: "2026-12-30" });
  assert.deepEqual(next.value.recs.XYZ, { s: ["2026-12-20", "2 : 1"] }, "announced splits reach stocks never read");
  const before = calls.length;
  await collectCatalysts(sql, { fetch: fakeFetch(calls), now: NOW + 3600_000, gapMs: 0, listed: ["ABC", "DEF"], finnhubKey: null });
  assert.equal(calls.length, before, "nothing due an hour later, and the agency calendars wait a day");
  const idx = await loadCatalystIndex(sql, NOW);
  assert.equal(idx.releases[0].kind, "gdp");
  assert.equal(idx.releases[0].at, "2026-12-23T13:30:00.000Z");
  assert.equal(idx.releases.filter((r) => r.kind === "gdp").length, 1, "one GDP line, at BEA's standing 8:30 a.m. Eastern");
  assert.equal(idx.readCount, 2);
});

test("collector: a refusal stops the pass, writes both records, and no later pass asks Nasdaq", async () => {
  const sql = await migratedDb();
  const calls: Call[] = [];
  const note = await collectCatalysts(sql, { fetch: fakeFetch(calls, /analyst\/DEF/), now: NOW, gapMs: 0, listed: ["ABC", "DEF", "GHI"], finnhubKey: null });
  assert.match(note, /refused \(403\)/);
  assert.equal(calls.some((u) => /GHI/.test(u)), false);
  const [own] = await sql<{ value: { host: string; status: number } }>`select value from kv where key = ${REFUSAL_KEY}`;
  assert.equal(own.value.status, 403);
  const [shared] = await sql<{ value: Record<string, { status: number }> }>`select value from kv where key = ${SHARED_REFUSAL_KEY}`;
  assert.equal(shared.value["api.nasdaq.com"].status, 403);
  const later: Call[] = [];
  await sql`delete from kv where key = ${MACRO_KEY}`;
  const note2 = await collectCatalysts(sql, { fetch: fakeFetch(later), now: NOW + 86400_000, gapMs: 0, listed: ["ABC", "DEF", "GHI"], finnhubKey: null });
  assert.equal(later.filter((u) => /nasdaq/.test(u)).length, 0);
  assert.match(note2, /on hold/);
  const page = await loadStockCatalysts(sql, "AAPL", NOW + 86400_000, fakeFetch(later));
  assert.equal(page.refused, true);
  assert.equal(later.filter((u) => /nasdaq/.test(u)).length, 0);
});

test("collector: a refusal recorded by another Nasdaq reader stops this one too", async () => {
  const sql = await migratedDb();
  await sql`insert into kv (key, value, at) values (${SHARED_REFUSAL_KEY}, ${JSON.stringify({ "api.nasdaq.com": { status: 429, at: "2026-12-01T00:00:00Z" } })}::jsonb, now())`;
  const calls: Call[] = [];
  await collectCatalysts(sql, { fetch: fakeFetch(calls), now: NOW, gapMs: 0, listed: ["ABC"], finnhubKey: null });
  assert.equal(calls.filter((u) => /nasdaq/.test(u)).length, 0);
  assert.ok(calls.some((u) => /census\.gov/.test(u)), "other hosts are still read");
});

test("forward record: written once per session before outcomes, earnings inside/outside/unknown, graded from stored closes", async () => {
  const sql = await migratedDb();
  const day = "2026-12-07";
  await sql`insert into kv (key, value, at) values ('board-today', ${JSON.stringify({ day, signals: [{ id: "cheap-arm-a", firings: [{ symbol: "ABC" }, { symbol: "NOP" }] }, { id: "breakout-htf-stocks", firings: [{ symbol: "DEF" }] }] })}::jsonb, now())`;
  await sql`insert into kv (key, value, at) values ('catalysts:ABC', ${JSON.stringify({ symbol: "ABC", earningsAt: "2026-12-07T12:00:00Z", dividendsAt: null, earnings: { date: "2026-12-10", timing: null, fiscalQuarter: null, consensus: null, confirmed: false, sources: [] }, dividends: null, split: null, ipoDate: null })}::jsonb, now())`;
  await sql`insert into kv (key, value, at) values ('catalysts:DEF', ${JSON.stringify({ symbol: "DEF", earningsAt: "2026-12-07T12:00:00Z", dividendsAt: null, earnings: { date: "2027-04-30", timing: null, fiscalQuarter: null, consensus: null, confirmed: false, sources: [] }, dividends: null, split: null, ipoDate: null })}::jsonb, now())`;
  const note = await collectCatalystWindow(sql, NOW);
  assert.match(note, /wrote 3 rows for 2026-12-07 \(1 with earnings inside the window, 1 unknown\)/);
  assert.match(await collectCatalystWindow(sql, NOW + 60_000), /already written/);
  const [st] = await sql<{ value: { rows: WindowRow[] } }>`select value from kv where key = ${FORWARD_KEY}`;
  const by = Object.fromEntries(st.value.rows.map((r) => [r.symbol, r]));
  assert.equal(by.ABC.earnings, "inside");
  assert.equal(by.DEF.horizon, 60);
  assert.equal(by.DEF.earnings, "outside");
  assert.equal(by.NOP.earnings, "unknown");
  // ABC: entry 2026-12-08, exit 20 sessions later = 2027-01-07.
  await sql`insert into screen_days (symbol, day, close, ret1, ret5, ret20, surge, plunge, high63, low63) values ('ABC', '2026-12-08', 10, 0, 0, 0, false, false, false, false), ('ABC', '2027-01-07', 12, 0, 0, 0, false, false, false, false)`;
  const g = await gradeCatalystWindow(sql, Date.parse("2027-01-08T23:00:00Z"));
  assert.match(g, /graded 1 of 2 due/);
  const [st2] = await sql<{ value: { rows: WindowRow[] } }>`select value from kv where key = ${FORWARD_KEY}`;
  assert.ok(Math.abs((st2.value.rows.find((r) => r.symbol === "ABC")!.r as number) - 0.2) < 1e-12);
});

test("forward rule: a pair is not written again within 20 sessions; the tally waits for 300 inside rows", () => {
  const earlier: WindowRow[] = [{ day: "2026-12-07", symbol: "A", signal: "s", horizon: 20, earnings: "outside", earningsDate: null, confirmed: false }];
  assert.equal(rowsFor("2026-12-14", [{ symbol: "A", signal: "s" }], () => ({ date: null, confirmed: false, fresh: true }), earlier).length, 0);
  assert.equal(rowsFor("2027-01-07", [{ symbol: "A", signal: "s" }], () => ({ date: null, confirmed: false, fresh: true }), earlier).length, 1);
  const rows: WindowRow[] = Array.from({ length: 40 }, (_, i) => ({ day: `2026-12-${String(8 + (i % 10)).padStart(2, "0")}`, symbol: `S${i}`, signal: "s", horizon: 20, earnings: i % 2 ? "inside" : "outside", earningsDate: null, confirmed: false, r: (i % 2 ? 0.1 : 0.02) * (i % 4 < 2 ? 1 : -1) }));
  const t = windowTally(rows, "2027-02-01");
  assert.equal(t.status, "collecting");
  assert.ok(t.spreadRatio! > 1);
  assert.equal(windowTally(rows, "2027-12-31").status, "too few to tell");
});
