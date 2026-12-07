// The news pipeline's collector, store, loaders and forward record against an in-memory Postgres with every migration
// applied, and a fake fetch serving the saved feeds. No network.
//   node --experimental-strip-types --test src/lib/news-pipeline.server.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { migratedDb } from "./test-pglite.ts";
import { NEWS_SOURCES, buildNameIndex } from "./news-pipeline.ts";
import {
  REFUSALS_KEY,
  RECORD_KEY,
  STATE_KEY,
  collectNewsEventsRecord,
  collectNewsSources,
  dailyNewsCounts,
  eventSession,
  gradeNewsEventsRecord,
  headlinesForTone,
  loadAssetNews,
  loadAssetNewsContext,
  loadNewsStream,
  recentNewsEvents,
  storeRows,
} from "./news-pipeline.server.ts";
import { addDays, nextSession } from "./nyse-calendar.ts";

const FIX = new URL("./__fixtures__/news-pipeline/", import.meta.url);
const fixture = (id: string) => readFileSync(new URL(NEWS_SOURCES.find((s) => s.id === id)!.format === "fedreg" ? `${id}.json` : `${id}.xml`, FIX), "utf8");
const LISTING = {
  index: buildNameIndex([
    { symbol: "AAPL", name: "Apple Inc.", sector: "Technology" },
    { symbol: "TSLA", name: "Tesla, Inc.", sector: "Consumer Discretionary" },
    { symbol: "BA", name: "The Boeing Company", sector: "Industrials" },
    { symbol: "APLD", name: "Applied Digital Corporation", sector: "Technology", last: 8 },
  ]),
  under10: new Set(["APLD"]),
  rotation: ["AAPL", "TSLA"],
};

function fakeFetch(refuse: Set<string> = new Set()) {
  const calls: string[] = [];
  const f = (async (url: string | URL) => {
    const u = new URL(String(url));
    calls.push(u.hostname);
    if (refuse.has(u.hostname)) return new Response("<!DOCTYPE html><html>blocked</html>", { status: 403, headers: { "content-type": "text/html" } });
    const s = NEWS_SOURCES.find((x) => x.host === u.hostname && (x.perTicker || x.url === String(url) || x.url.split("?")[0] === String(url).split("?")[0]))!;
    return new Response(fixture(s.id), { status: 200, headers: { "content-type": s.format === "fedreg" ? "application/json" : "application/rss+xml" } });
  }) as typeof fetch;
  return { f, calls };
}

const NOW = Date.parse("2026-12-07T18:00:00Z");

test("a run reads due feeds once per host, stores each item once, and a re-run adds nothing", async () => {
  const sql = await migratedDb();
  const { f, calls } = fakeFetch();
  const note = await collectNewsSources(sql, { fetch: f, now: NOW, budgetMs: 60_000, listing: LISTING });
  assert.match(note, /^news sources: read 8 of 8 due, \d+ new items/);
  assert.equal(new Set(calls).size, calls.length, "one request per host");
  const [{ n }] = await sql<{ n: number }>`select count(*)::int as n from news_items`;
  assert.ok(n > 10, `stored ${n}`);
  // Everything is due again an hour later only for the fast feeds; the stored items are not added twice.
  const second = await collectNewsSources(sql, { fetch: fakeFetch().f, now: NOW + 3 * 3600_000, budgetMs: 60_000, listing: LISTING });
  assert.match(second, /news sources: read \d+ of \d+ due/);
  const all = await sql<{ id: string }>`select id from news_items`;
  assert.equal(new Set(all.map((r) => r.id)).size, all.length);
  const state = (await sql<{ value: Record<string, { lastOk?: string }> }>`select value from kv where key = ${STATE_KEY}`)[0].value;
  assert.ok(Object.values(state).filter((s) => s.lastOk).length >= 8);
  const feeds = await sql<{ key: string }>`select key from kv where key like 'feed:news-%' order by key`;
  assert.ok(feeds.length >= 2);
});

test("a refusal pauses that host for good: no retry on later runs, other hosts still read", async () => {
  const sql = await migratedDb();
  const first = fakeFetch(new Set(["www.benzinga.com"]));
  // Read everything once (two runs cover all sixteen feeds at eight a run).
  await collectNewsSources(sql, { fetch: first.f, now: NOW, budgetMs: 60_000, listing: LISTING });
  await collectNewsSources(sql, { fetch: first.f, now: NOW + 60_000, budgetMs: 60_000, listing: LISTING });
  assert.ok(first.calls.includes("www.benzinga.com"));
  const [row] = await sql<{ value: Record<string, { status: number; why: string }> }>`select value from kv where key = ${REFUSALS_KEY}`;
  assert.equal(row.value["www.benzinga.com"].status, 403);
  const later = fakeFetch();
  const note = await collectNewsSources(sql, { fetch: later.f, now: NOW + 86400_000, budgetMs: 60_000, listing: LISTING });
  assert.ok(!later.calls.includes("www.benzinga.com"), "never asked again");
  assert.doesNotMatch(note, /failed/);
  const stream = await loadNewsStream(sql, NOW + 86400_000);
  assert.equal(stream.sources.find((s) => s.id === "benzinga")!.status, "paused");
});

test("the stream groups copies with 'also on', the asset loader finds tagged items, and the seams answer", async () => {
  const sql = await migratedDb();
  const base = { lane: "markets" as const, snippet: "", published: "2026-12-07T15:00:00.000Z", fetched: "2026-12-07T15:05:00.000Z", tags: [{ symbol: "AAPL", confidence: "high" as const, how: "ticker link" }], tickers: ["AAPL"], coins: [], sectors: ["Technology"], kinds: ["contract" as const], dilutive: false, titleNorm: "apple wins a large government contract today" };
  await storeRows(sql, [{ ...base, id: "a1", source: "benzinga", url: "https://www.benzinga.com/a", title: "Apple wins a large government contract today" }]);
  await storeRows(sql, [{ ...base, id: "a2", source: "nasdaq-ticker", url: "https://www.nasdaq.com/a", title: "Apple Wins a Large Government Contract Today", published: "2026-12-07T16:00:00.000Z" }]);
  await storeRows(sql, [{ ...base, id: "a3", source: "coindesk", lane: "crypto", url: "https://www.coindesk.com/a", title: "Bitcoin slides again", titleNorm: "bitcoin slides again", tickers: [], tags: [], coins: ["BTC"], kinds: [] }]);
  const stream = await loadNewsStream(sql, NOW);
  assert.equal(stream.items.length, 2, "the two copies show once");
  const apple = stream.items.find((i) => i.tags.some((t) => t.symbol === "AAPL"))!;
  assert.deepEqual(apple.alsoOn, [apple.source === "benzinga" ? "Nasdaq.com news by ticker" : "Benzinga (all news)"]);
  assert.equal((await loadAssetNews("AAPL", "equity", sql, NOW)).length, 1);
  assert.equal((await loadAssetNews("BTC-USD", "crypto", sql, NOW)).length, 1);
  assert.equal((await loadAssetNews("DROP TABLE", "equity", sql, NOW)).length, 0);
  assert.equal((await headlinesForTone(sql, "AAPL", NOW - 86400_000)).length, 2);
  assert.deepEqual(await dailyNewsCounts(sql, "AAPL", 3, NOW), [{ day: "2026-12-07", items: 2, stories: 1 }]);
  assert.equal((await recentNewsEvents(sql, "AAPL", 3, NOW))[0].kind, "contract");
  // The sentiment builder's tone v2 and attention arithmetic over these items: context only, too little history to read.
  const ctx = await loadAssetNewsContext("AAPL", "equity", sql, NOW);
  assert.equal(ctx.items.length, 1);
  assert.equal(ctx.tone!.count, 1);
  assert.equal(ctx.tone!.label, "–");
  assert.equal(ctx.attention!.today, 1);
  assert.equal(ctx.attention!.label, "–");
  assert.equal((await loadAssetNewsContext("BTC-USD", "crypto", sql, NOW)).tone, null);
});

test("the forward record: written once after the close for high-confidence press items, graded from stored closes", async () => {
  const sql = await migratedDb();
  // An offering release at 08:00 ET on Tuesday 2026-12-08 belongs to that session.
  const at = "2026-12-08T13:00:00.000Z";
  assert.equal(eventSession(Date.parse(at)), "2026-12-08");
  assert.equal(eventSession(Date.parse("2026-12-08T21:30:00.000Z")), "2026-12-09", "after the close: the next session");
  const row = { id: "p1", source: "globenewswire", lane: "press" as const, url: "https://www.globenewswire.com/p1", title: "Applied Digital prices offering of common stock", titleNorm: "applied digital prices offering of common stock", snippet: "", published: at, fetched: at, tickers: ["APLD", "XYZ"], tags: [{ symbol: "APLD", confidence: "high" as const, how: "feed category Nasdaq" }, { symbol: "XYZ", confidence: "medium" as const, how: "exact company name" }], coins: [], sectors: [], kinds: ["offering" as const], dilutive: true };
  await storeRows(sql, [row]);
  const afterClose = Date.parse("2026-12-08T21:40:00.000Z");
  assert.match(await collectNewsEventsRecord(sql, afterClose), /wrote 1 rows for 2026-12-08 \(contract 0, fda 0, offering 1\)/);
  assert.match(await collectNewsEventsRecord(sql, afterClose + 60_000), /already written/);
  // Stored closes: 80 sessions before, then the entry and 20 after.
  let d = "2026-08-01";
  const days: string[] = [];
  while (days.length < 120) {
    d = nextSession(d);
    days.push(d);
  }
  const entryIdx = days.indexOf("2026-12-08");
  for (let i = 0; i < days.length; i++) {
    const close = i <= entryIdx ? 10 * (1 + 0.001 * i) : 10 * (1 + 0.001 * entryIdx) * (1 - 0.01 * (i - entryIdx));
    await sql`insert into screen_days (symbol, day, close, ret1, ret5, ret20, surge, plunge, high63, low63) values ('APLD', ${days[i]}::date, ${close}, 0, 0, 0, false, false, false, false)`;
  }
  const exit20 = days[entryIdx + 20];
  const note = await gradeNewsEventsRecord(sql, Date.parse(`${addDays(exit20, 1)}T21:40:00Z`));
  assert.match(note, /3 horizon grades/);
  const [kv] = await sql<{ value: { rows: Array<{ r1: number; r20: number; b20: number; done: boolean }> } }>`select value from kv where key = ${RECORD_KEY}`;
  const r = kv.value.rows[0];
  assert.ok(r.done);
  assert.ok(Math.abs(r.r20 - (1 - 0.2) / 1 + 1) < 0.01, `r20 ${r.r20}`);
  assert.ok(r.b20 > 0 && r.b20 < 0.03, `base ${r.b20}`);
});
