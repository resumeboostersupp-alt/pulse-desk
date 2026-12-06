// The data-quality step and the stale-financials store against an in-memory database and a fake fetch. No network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { migratedDb } from "./test-pglite.ts";
import { collectDataQuality, REFUSAL_KEY, REPORT_KEY } from "./data-quality.server.ts";
import { chaseSet, loadReported, pileFor, staleFinancials } from "./financials-fresh.server.ts";
import { collectCatalysts } from "./catalysts.server.ts";

const fx = (name: string) => readFileSync(new URL(`./data-quality-fixtures/${name}`, import.meta.url), "utf8");
const NOW = Date.parse("2026-12-06T15:00:00Z");
const json = (body: string, status = 200) => new Response(body, { status, headers: { "content-type": "application/json" } });

function fakeFetch(calls: string[], refuse: RegExp | null = null) {
  return async (url: string) => {
    calls.push(url);
    if (refuse && refuse.test(url)) return new Response("<html>no</html>", { status: 429, headers: { "content-type": "text/html" } });
    if (/coinbase/.test(url)) return json(/BTC/.test(url) ? fx("coinbase-BTC-USD-2026-12-06.json") : "[]");
    if (/ecb/.test(url)) return json(fx("ecb-exr-2026-12-06.json"));
    if (/chart\/BTC-USD/.test(url)) return json(fx("yahoo-BTC-USD-2026-12-06.json"));
    if (/chart\/EURUSD/.test(url)) return json(fx("yahoo-EURUSD-2026-12-06.json"));
    return json("{}", 404);
  };
}

const kv = async (sql: Awaited<ReturnType<typeof migratedDb>>, key: string, value: unknown) => sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value`;

test("one pass: coin and currency cross-checks stored, splits listed, stale financials counted; a second pass waits a day", async () => {
  const sql = await migratedDb();
  await kv(sql, "catalysts-macro", { splits: { XYZ: { date: "2026-12-20", ratio: "2 : 1" } } });
  await kv(sql, "earnings-reported", { BBW: ["2026-12-03", ""] });
  await kv(sql, "growth-any-figs:BBW", { readAt: "2026-12-01T00:00:00Z", status: "ok", figures: { quarters: [{ end: "2026-08-01", revenue: { lo: 1, hi: 1 }, exact: true }], balance: { end: "2026-08-01", cash: 50, shortTerm: null, ocf: 1 }, unitsChecked: null, problem: null, flows: [{ end: "2026-05-02", cash: 40, shortTerm: null, ocf: 1, debt: 0 }, { end: "2026-08-01", cash: 50, shortTerm: null, ocf: 1, debt: 0 }] } });
  const calls: string[] = [];
  const note = await collectDataQuality(sql, { now: NOW, deps: { fetch: fakeFetch(calls), gapMs: 0, alpaca: null } });
  assert.match(note, /^data quality: 2 cross-checks \(0 over 0\.5%\), 0 splits checked, 1 stale financials of 1; Alpaca keys are not set/);
  const [row] = await sql<{ value: { agreement: { rows: Array<{ id: string; day: string }> }; splits: { rows: Array<{ state: string }> }; staleFinancials: { symbols: string[] } } }>`select value from kv where key = ${REPORT_KEY}`;
  assert.deepEqual(row.value.agreement.rows.map((r) => [r.id, r.day]), [["coin-BTC", "2026-12-05"], ["fx-USD", "2026-12-04"]]);
  assert.deepEqual(row.value.splits.rows.map((r) => r.state), ["waiting"]);
  assert.deepEqual(row.value.staleFinancials.symbols, ["BBW"]);
  const before = calls.length;
  assert.match(await collectDataQuality(sql, { now: NOW + 3600_000, deps: { fetch: fakeFetch(calls), gapMs: 0, alpaca: null } }), /waits its turn/);
  assert.equal(calls.length, before);
  // The stale company is chased by the any-price reader, and the stock page's cash line says so.
  assert.deepEqual([...(await chaseSet(sql, "growth-any-figs:", NOW))], ["BBW"]);
  const p = await pileFor(sql, "BBW", "2026-12-06");
  assert.equal(p?.newerReported, "2026-12-03");
  assert.equal(p?.pile?.prior?.pct, 0.25);
  assert.equal((await staleFinancials(sql, "2026-12-06")).stale, 1);
});

test("a refusal is written per host and that host is left alone for the day; the others are still read", async () => {
  const sql = await migratedDb();
  const calls: string[] = [];
  const note = await collectDataQuality(sql, { now: NOW, deps: { fetch: fakeFetch(calls, /query1\.finance\.yahoo/), gapMs: 0, alpaca: null, force: true } });
  assert.match(note, /query1\.finance\.yahoo\.com refused \(429\)/);
  const [r] = await sql<{ value: Record<string, { status: number }> }>`select value from kv where key = ${REFUSAL_KEY}`;
  assert.deepEqual(Object.keys(r.value), ["query1.finance.yahoo.com"]);
  assert.equal(calls.filter((u) => /yahoo/.test(u)).length, 1, "one refusal, then no more Yahoo requests");
  assert.ok(calls.some((u) => /ecb/.test(u)));
  calls.length = 0;
  await collectDataQuality(sql, { now: NOW + 7200_000, deps: { fetch: fakeFetch(calls), gapMs: 0, alpaca: null, force: true } });
  assert.equal(calls.filter((u) => /yahoo/.test(u)).length, 0, "Yahoo stays alone within the day");
});

test("catalysts keep the last report when the source moves on to the next date, in kv earnings-reported", async () => {
  const sql = await migratedDb();
  // A stored record whose earnings date has passed and is due a re-read.
  await kv(sql, "catalysts:ABC", { symbol: "ABC", earningsAt: "2026-11-01T00:00:00Z", dividendsAt: "2026-12-05T00:00:00Z", earnings: { date: "2026-12-03", timing: "after the close", fiscalQuarter: "Oct 2026", consensus: null, confirmed: false, sources: [] }, dividends: null, split: null, ipoDate: null });
  const fetchNext = async (url: string) => {
    const body = /earnings-date/.test(url) ? { data: { reportText: "ABC is expected* to report earnings on 03/05/2027 after market close. The report will be for the fiscal Quarter ending Jan 2027." } } : /dividends/.test(url) ? { data: { dividends: { rows: [] } } } : /calendar\/splits/.test(url) ? { data: { rows: [] } } : /ipo/.test(url) ? { data: { priced: { rows: [] } } } : null;
    return new Response(JSON.stringify(body), { status: body ? 200 : 404, headers: { "content-type": "application/json" } });
  };
  await collectCatalysts(sql, { fetch: fetchNext, now: NOW, gapMs: 0, listed: ["ABC"], finnhubKey: null });
  const [rec] = await sql<{ value: { earnings: { date: string }; lastReported: { date: string; fq: string } } }>`select value from kv where key = 'catalysts:ABC'`;
  assert.equal(rec.value.earnings.date, "2027-03-05");
  assert.deepEqual(rec.value.lastReported, { date: "2026-12-03", fq: "Oct 2026" });
  assert.deepEqual(await loadReported(sql), { ABC: ["2026-12-03", "Oct 2026"] });
});
