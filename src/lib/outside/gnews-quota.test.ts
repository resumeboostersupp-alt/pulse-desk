// sentiment4 a0: every GNews caller takes from ONE database count (dataaudit4: 185 asks in a day on a 100-a-day plan).
import { test } from "node:test";
import assert from "node:assert/strict";
import { migratedDb } from "../test-pglite.ts";
import { QUOTA_RULES } from "../ingest/quota.ts";
import { GNEWS_PLAN, GNEWS_QUOTA_ID, takeGnews } from "./gnews-quota.ts";
import { gnewsHeadlines } from "./gnews-news.ts";
import { searchEvents, type SearchEvent } from "../bet-media/search.server.ts";

const NOW = Date.parse("2026-12-14T13:00:00Z");
const KEY = "test-key-0123456789";
const BODY = { totalArticles: 1, articles: [{ title: "Newsom weighs a 2028 run", url: "https://www.example-paper.com/newsom", publishedAt: "2026-12-14T09:00:00Z", source: { name: "Example Paper" } }] };
const counting = () => {
  const asked: string[] = [];
  const f = (async (u: RequestInfo | URL) => {
    asked.push(String(u));
    return new Response(JSON.stringify(BODY), { status: 200, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  return { f, asked };
};
const ev = (eventId: string, title: string): SearchEvent => ({ venue: "kalshi", eventId, title, subject: "Politics", closesAt: null, outcomes: [{ id: `${eventId}-0`, label: "Gavin Newsom" }] });

test("the shared GNews cap is the plan's 100 a day minus a margin of 10", () => {
  assert.equal(QUOTA_RULES[GNEWS_QUOTA_ID].perDay, GNEWS_PLAN.perDay - GNEWS_PLAN.margin);
  assert.equal(QUOTA_RULES[GNEWS_QUOTA_ID].perDay, 90);
});

test("the headline helper asks nothing when the shared count says no", async () => {
  const a = counting();
  const got = await gnewsHeadlines("Newsom 2028 presidential run", NOW, { env: { GNEWS_API_KEY: KEY }, fetch: a.f, quota: async () => false });
  assert.deepEqual(got, []);
  assert.equal(a.asked.length, 0);
});

test("the bets event search asks nothing when the shared count says no, and says why", async () => {
  const sql = await migratedDb();
  const a = counting();
  const note = await searchEvents(sql, [ev("KXDEM", "2028 Democratic presidential nominee (In 2028)")], { fetch: a.f, now: NOW, env: { GNEWS_API_KEY: KEY }, noncommercial: true, quota: async () => false });
  assert.equal(a.asked.length, 0);
  assert.match(note, /site-wide GNews count/);
});

test("both callers spend the same database count: once it is used up, neither asks", async () => {
  const sql = await migratedDb();
  const day = new Date(NOW).toISOString().slice(0, 10);
  await sql`insert into api_quota (id, win, period, used, cap) values (${GNEWS_QUOTA_ID}, 'day', ${day}, 89, 90)`;
  assert.equal(await takeGnews(NOW, sql), true, "the 90th request of the day may go");
  assert.equal(await takeGnews(NOW, sql), false, "the 91st may not");
  const a = counting();
  await searchEvents(sql, [ev("KXDEM2", "2028 Democratic presidential nominee (In 2028)")], { fetch: a.f, now: NOW, env: { GNEWS_API_KEY: KEY }, noncommercial: true });
  assert.equal(a.asked.length, 0, "the event search reads the same count by default");
  const [{ used }] = await sql<{ used: number }>`select used from api_quota where id = ${GNEWS_QUOTA_ID} and win = 'day' and period = ${day}`;
  assert.equal(used, 90);
});
