// media5: the shared Google News reader against an in-memory Postgres with every migration applied and a fake host.
// No network.   node --experimental-strip-types --test src/lib/outside/google-news.server.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { migratedDb } from "../test-pglite.ts";
import { googleHold, googleNewsFeed, googleNewsStatus } from "./google-news.server.ts";
import { GN_HOST, GN_STATE_KEY } from "./google-news.ts";
import { hostPausesView } from "../weak47/refused-week.server.ts";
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
  const a = await googleNewsFeed(sql, "nfl", "Fed rates", 14, { fetch: h.f, now: AFTER, pipeline: false });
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

test("the budget: one search per two hours, never two within an hour, each caller's share", async () => {
  const sql = await migratedDb();
  const h = host();
  const H = 3600_000;
  const t0 = Date.parse("2026-12-16T00:00:00Z");
  const ask = (caller: "nfl" | "supply-shock" | "events", q: string, now: number) => googleNewsFeed(sql, caller, q, 3, { fetch: h.f, now, pipeline: false });
  assert.ok(await ask("nfl", "q1", t0 + 1.9 * H));
  assert.equal(await ask("nfl", "q2", t0 + 1.95 * H), null, "the same slot");
  assert.equal(await ask("nfl", "q2", t0 + 2.1 * H), null, "a new slot, twelve minutes later");
  assert.equal(await ask("events", "q2", t0 + 3 * H), null, "bet questions have no share");
  assert.equal(h.asked.length, 1);
  for (let i = 2; i < 24; i++) await ask("nfl", `team ${i}`, t0 + (i + 0.95) * H);
  assert.equal(h.asked.length, 6, "NFL role news: six a day");
  for (let i = 0; i < 48; i++) await ask("supply-shock", `topic ${i}`, t0 + 24 * H + i * 0.5 * H);
  assert.equal(h.asked.length, 12);
  const st = await googleNewsStatus(sql, t0 + 47.5 * H);
  assert.deepEqual([st.usedToday, st.capDay, st.paused], [6, 12, false]);
});

test("a plain 429 waits an hour for every caller, keeps its words, and half the searches follow", async () => {
  const sql = await migratedDb();
  let status = 429;
  const h = host(() => (status === 429 ? new Response("<html>Too many requests</html>", { status, headers: { "content-type": "text/html" } }) : new Response(FEED, { status })));
  const ask = (caller: "nfl" | "supply-shock", q: string, now: number) => googleNewsFeed(sql, caller, q, 7, { fetch: h.f, now, pipeline: false });
  assert.equal((await ask("supply-shock", "crude supply", AFTER))?.status, 429, "the caller still sees the refusal");
  const st = await state(sql);
  assert.deepEqual([st.pausedUntil, st.kind, st.says, st.type, st.refusals], ["2026-12-15T11:00:00.000Z", "rate", "Too many requests", "text/html", 1]);
  assert.equal((await googleHold(sql, AFTER + 60_000))?.until, "2026-12-15T11:00:00.000Z");
  assert.equal(await ask("nfl", "another", AFTER + 59 * 60_000), null);
  assert.equal(h.asked.length, 1);
  status = 200;
  assert.equal(await ask("nfl", "another", AFTER + 90 * 60_000), null, "two searches stay half a slot apart: two hours in that week");
  assert.equal((await ask("nfl", "another", AFTER + 2 * 3600_000))?.status, 200);
  assert.equal(await googleHold(sql, AFTER + 2 * 3600_000), null);
  assert.equal((await googleNewsStatus(sql, AFTER + 3 * 3600_000)).capDay, 6);
  assert.equal((await state(sql)).rateRun, 0, "a good answer ends the run");
});

test("a bot check with a 429 turns the reader off until the integrator's release, and then half the searches", async () => {
  const sql = await migratedDb();
  let bot = true;
  const h = host(() => (bot ? new Response("<!DOCTYPE html><html>unusual traffic from your computer network</html>", { status: 429, headers: { "content-type": "text/html", "retry-after": "60" } }) : new Response(FEED, { status: 200 })));
  await googleNewsFeed(sql, "nfl", "x", 3, { fetch: h.f, now: AFTER, pipeline: false });
  assert.equal(await googleNewsFeed(sql, "nfl", "y", 3, { fetch: h.f, now: AFTER + 400 * 86_400_000, pipeline: false }), null, "no date brings it back");
  assert.equal(h.asked.length, 1);
  assert.equal((await googleNewsStatus(sql, AFTER + 86_400_000)).off, true);
  const later = AFTER + 5 * 86_400_000;
  assert.match((await hostPausesView(sql, { now: later })).heldUntilLifted[GN_HOST].why, /a bot check/);
  assert.equal((await hostPausesView(sql, { release: GN_HOST, write: true, now: later })).released, GN_HOST);
  bot = false;
  assert.equal((await googleNewsFeed(sql, "nfl", "y", 3, { fetch: h.f, now: later + 3600_000, pipeline: false }))?.status, 200);
  assert.equal((await googleNewsStatus(sql, later + 3600_000)).capDay, 6);
});

test("a challenge page and a redirect count as refusals; a 503 does not pause", async () => {
  const sql = await migratedDb();
  const page = host(() => new Response("<html><body>Before you continue</body></html>", { status: 200, headers: { "content-type": "text/html" } }));
  await googleNewsFeed(sql, "nfl", "x", 14, { fetch: page.f, now: AFTER, pipeline: false });
  assert.equal((await state(sql)).refusals, 1);
  const sql2 = await migratedDb();
  const moved = host(() => new Response("", { status: 302, headers: { location: "https://www.google.com/sorry/" } }));
  await googleNewsFeed(sql2, "nfl", "x", 14, { fetch: moved.f, now: AFTER, pipeline: false });
  assert.deepEqual([(await state(sql2)).refusals, (await state(sql2)).off], [1, true], "sent to Google's own check page");
  const sql3 = await migratedDb();
  const busy = host(() => new Response("", { status: 503 }));
  const r = await googleNewsFeed(sql3, "nfl", "x", 14, { fetch: busy.f, now: AFTER, pipeline: false });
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
  const [a, b] = await Promise.all([googleNewsFeed(sql, "supply-shock", "same", 14, { fetch: h.f, now: AFTER, pipeline: false }), googleNewsFeed(sql, "nfl", "same", 14, { fetch: h.f, now: AFTER, pipeline: false })]);
  assert.equal(h.asked.length, 1);
  assert.equal(await a!.text(), await b!.text());
});
