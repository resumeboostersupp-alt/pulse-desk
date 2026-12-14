// media5: the shared Google News reader against an in-memory Postgres with every migration applied and a fake host.
// No network.   node --experimental-strip-types --test src/lib/outside/google-news.server.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { migratedDb } from "../test-pglite.ts";
import { googleNewsFeed, googleNewsStatus } from "./google-news.server.ts";
import { GN_CAPS, GN_STATE_KEY } from "./google-news.ts";
import type { Sql } from "../db.ts";

const AFTER = Date.parse("2026-12-15T10:00:00Z");
const FEED = `<?xml version="1.0"?><rss><channel><item><title>Fed holds rates - Example Wire</title><link>https://news.google.com/rss/articles/abc</link><pubDate>Tue, 15 Dec 2026 09:00:00 GMT</pubDate><source url="https://wire.example">Example Wire</source></item></channel></rss>`;

function host(answer: () => Response = () => new Response(FEED, { status: 200, headers: { "content-type": "application/rss+xml" } })) {
  const asked: string[] = [];
  const f = (async (u: RequestInfo | URL) => {
    asked.push(String(u));
    return answer();
  }) as typeof fetch;
  return { f, asked };
}
const state = async (sql: Sql) => {
  const [r] = await sql<{ value: unknown }>`select value from kv where key = ${GN_STATE_KEY}`;
  return r ? (typeof r.value === "string" ? JSON.parse(r.value) : r.value) : null;
};

test("nothing is asked before the 2026-12-15 floor", async () => {
  const sql = await migratedDb();
  const h = host();
  const r = await googleNewsFeed(sql, "events", "fed rates", 14, { fetch: h.f, now: Date.parse("2026-12-14T23:59:00Z"), pipeline: false });
  assert.equal(r, null);
  assert.equal(h.asked.length, 0);
});

test("one search answers every caller for six hours: the second caller reads the kept copy", async () => {
  const sql = await migratedDb();
  const h = host();
  const a = await googleNewsFeed(sql, "events", "Fed rates", 14, { fetch: h.f, now: AFTER, pipeline: false });
  assert.equal(a?.status, 200);
  assert.equal(a?.headers.get("x-google-news"), "fresh");
  assert.match(await a!.text(), /Fed holds rates - Example Wire/);
  const b = await googleNewsFeed(sql, "supply-shock", "fed  rates", 14, { fetch: h.f, now: AFTER + 3 * 3600_000, pipeline: false });
  assert.equal(b?.headers.get("x-google-news"), "cache");
  assert.equal(h.asked.length, 1, "the second caller did not ask the host");
  // The question box (share 0) never asks; it gets the kept copy or nothing.
  const c = await googleNewsFeed(sql, "bet-media", "something else", 14, { fetch: h.f, now: AFTER + 3 * 3600_000, pipeline: false });
  assert.equal(c, null);
  assert.equal(h.asked.length, 1);
});

test("the budget: one search per five minutes, the hour's cap, each caller's share", async () => {
  const sql = await migratedDb();
  const h = host();
  const t0 = Date.parse("2026-12-15T10:00:00Z");
  assert.ok(await googleNewsFeed(sql, "events", "q1", 14, { fetch: h.f, now: t0, pipeline: false }));
  assert.equal(await googleNewsFeed(sql, "events", "q2", 14, { fetch: h.f, now: t0 + 60_000, pipeline: false }), null, "same five-minute slot");
  for (let i = 1; i < GN_CAPS.perHour; i++) assert.ok(await googleNewsFeed(sql, "events", `q${i + 2}`, 14, { fetch: h.f, now: t0 + i * 5 * 60_000, pipeline: false }));
  assert.equal(await googleNewsFeed(sql, "events", "q-over", 14, { fetch: h.f, now: t0 + 40 * 60_000, pipeline: false }), null, "the hour's cap");
  assert.equal(h.asked.length, GN_CAPS.perHour);
  // A caller's share: NFL has 14 a day.
  let nfl = 0;
  for (let i = 0; i < 24; i++) if (await googleNewsFeed(sql, "nfl", `team ${i}`, 3, { fetch: h.f, now: Date.parse("2026-12-16T00:00:00Z") + i * 3600_000, pipeline: false })) nfl++;
  assert.equal(nfl, 14);
  const st = await googleNewsStatus(sql, Date.parse("2026-12-16T23:30:00Z"));
  assert.equal(st.usedToday, 14);
  assert.equal(st.byCaller.find((c) => c.caller === "nfl")?.used, 14);
  assert.equal(st.paused, false);
});

test("the first 429 pauses the host for every caller for seven days; the caller still sees the refusal", async () => {
  const sql = await migratedDb();
  const h = host(() => new Response("<!DOCTYPE html><html>unusual traffic</html>", { status: 429, headers: { "content-type": "text/html" } }));
  const r = await googleNewsFeed(sql, "supply-shock", "crude supply", 7, { fetch: h.f, now: AFTER, pipeline: false });
  assert.equal(r?.status, 429);
  const st = await state(sql);
  assert.equal(st.pausedUntil, "2026-12-22T10:00:00.000Z");
  assert.equal(st.refusals, 1);
  // Every caller is held, a week later too; nothing is asked.
  assert.equal(await googleNewsFeed(sql, "events", "another", 14, { fetch: h.f, now: AFTER + 6 * 86_400_000, pipeline: false }), null);
  assert.equal(h.asked.length, 1);
  const [hs] = await sql<{ last_status: number }>`select last_status from host_state where host = 'news.google.com'`;
  assert.equal(hs.last_status, 429);
  const line = await googleNewsStatus(sql, AFTER + 86_400_000);
  assert.equal(line.paused, true);
  assert.equal(line.resumesAt, "2026-12-22T10:00:00.000Z");
});

test("a challenge page and a redirect count as refusals; a 503 does not pause", async () => {
  const sql = await migratedDb();
  const page = host(() => new Response("<html><body>Before you continue</body></html>", { status: 200, headers: { "content-type": "text/html" } }));
  await googleNewsFeed(sql, "events", "x", 14, { fetch: page.f, now: AFTER, pipeline: false });
  assert.equal((await state(sql)).refusals, 1);
  const sql2 = await migratedDb();
  const moved = host(() => new Response("", { status: 302, headers: { location: "https://www.google.com/sorry/" } }));
  await googleNewsFeed(sql2, "events", "x", 14, { fetch: moved.f, now: AFTER, pipeline: false });
  assert.equal((await state(sql2)).refusals, 1);
  const sql3 = await migratedDb();
  const busy = host(() => new Response("", { status: 503 }));
  const r = await googleNewsFeed(sql3, "events", "x", 14, { fetch: busy.f, now: AFTER, pipeline: false });
  assert.equal(r?.status, 503);
  assert.equal((await state(sql3)).pausedUntil, undefined);
});

test("a database that does not answer means no request", async () => {
  const broken = (async () => {
    throw new Error("down");
  }) as unknown as Sql;
  broken.query = async () => {
    throw new Error("down");
  };
  const h = host();
  assert.equal(await googleNewsFeed(broken, "events", "x", 14, { fetch: h.f, now: AFTER, pipeline: false }), null);
  assert.equal(h.asked.length, 0);
});

test("two callers asking the same search at the same moment share one request", async () => {
  const sql = await migratedDb();
  const h = host();
  const [a, b] = await Promise.all([googleNewsFeed(sql, "events", "same", 14, { fetch: h.f, now: AFTER, pipeline: false }), googleNewsFeed(sql, "nfl", "same", 14, { fetch: h.f, now: AFTER, pipeline: false })]);
  assert.equal(h.asked.length, 1);
  assert.equal(await a!.text(), await b!.text());
});
