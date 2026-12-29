// The supply-shock collector, forward record, grading and page view against an in-memory Postgres with every migration
// applied, and a fake Google News search. No network.
//   node --experimental-strip-types --test src/lib/supply-shock.server.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { migratedDb } from "./test-pglite.ts";
import { CLOSES_KEY, HEARTBEAT_KEY, RECORD_KEY, STORE_KEY, collectSupplyShock, gradeSupplyShock, loadSupplyShockView, type Search } from "./supply-shock.server.ts";
import { SHOCK_TARGETS, TOPICS_PER_RUN } from "./supply-shock.ts";
import type { Sql } from "./db.ts";

const rss = (items: Array<[string, string]>) =>
  `<?xml version="1.0"?><rss><channel>${items.map(([t, d]) => `<item><title>${t} - Wire</title><link>https://example.com/${encodeURIComponent(t)}</link><pubDate>${new Date(d).toUTCString()}</pubDate><source url="https://example.com">Wire</source></item>`).join("")}</channel></rss>`;

function fakeSearch(answer: (q: string, n: number) => Response) {
  const asked: string[] = [];
  const search: Search = async (q) => {
    asked.push(q);
    return answer(q, asked.length);
  };
  return { search, asked };
}

const kv = async <T,>(sql: Sql, key: string): Promise<T | null> => {
  const [r] = await sql<{ value: unknown }>`select value from kv where key = ${key}`;
  return r ? ((typeof r.value === "string" ? JSON.parse(r.value) : r.value) as T) : null;
};

test("reads the stored news and up to three searches, stores each story once, logs kept closes", async () => {
  const sql = await migratedDb();
  const now = Date.parse("2026-12-10T15:00:00Z");
  await sql`insert into news_items (id, source, lane, url, title, title_norm, published, fetched, cluster) values ('a', 'benzinga', 'markets', 'https://www.benzinga.com/a', 'Crude oil jumps after Houthi attack on Saudi refinery', 'x', ${new Date(now - 3600_000).toISOString()}::timestamptz, ${new Date(now - 3000_000).toISOString()}::timestamptz, 'a')`;
  await sql`insert into kv (key, value, at) values ('feed:commod-prices', ${JSON.stringify({ at: now, data: { rows: [{ id: "CL", changes: { price: 71.5, lastAt: Date.parse("2026-12-09T19:00:00Z") } }, { id: "NG", changes: { price: null, lastAt: null } }] } })}::jsonb, now())`;
  const { search, asked } = fakeSearch(() => new Response(rss([["Saudi pipeline outage threatens crude supply", "2026-12-10T12:00:00Z"], ["Crude oil jumps after Houthi attack on Saudi refinery", "2026-12-10T14:10:00Z"], ["Gold edges higher", "2026-12-10T12:00:00Z"]]), { status: 200, headers: { "content-type": "application/xml" } }));
  const note = await collectSupplyShock(sql, { now, budgetMs: 60_000, search });
  assert.equal(asked.length, TOPICS_PER_RUN);
  assert.match(note, /^supply shock: 3 searches \(3 answered\), 1 pipeline matches, 2 new headlines \(2 shock\), 1 closes logged/);
  const store = await kv<{ items: Array<{ title: string; via: string }>; counts: Record<string, Record<string, { s: number }>> }>(sql, STORE_KEY);
  assert.equal(store!.items.length, 2, "the story read by both readers is stored once");
  assert.equal(store!.counts["2026-12-10"].CL.s, 2);
  assert.deepEqual((await kv<Record<string, unknown>>(sql, CLOSES_KEY))!.CL, [{ d: "2026-12-09", c: 71.5 }]);
  assert.ok(await kv(sql, HEARTBEAT_KEY));
  // The next run a minute later: the same topics are not due again; three others are.
  const again = await collectSupplyShock(sql, { now: now + 60_000, budgetMs: 60_000, search });
  assert.equal(asked.length, 6);
  assert.match(again, /0 new headlines/);
  // A short budget asks at most one search.
  const third = await collectSupplyShock(sql, { now: now + 120_000, budgetMs: 11_000, search });
  assert.match(third, /^supply shock: 1 search /);
});

test("a refusal stops the run's searches; the shared reader's pause is the only one", async () => {
  const sql = await migratedDb();
  const now = Date.parse("2026-12-10T15:00:00Z");
  const { search, asked } = fakeSearch(() => new Response("<!DOCTYPE html><html>unusual traffic</html>", { status: 429, headers: { "content-type": "text/html" } }));
  const note = await collectSupplyShock(sql, { now, budgetMs: 60_000, search });
  assert.equal(asked.length, 1, "stops at the first refusal");
  assert.match(note, /news\.google\.com refused \(answered 429\)/);
  assert.equal(await kv(sql, "supply-shock-refusals"), null, "no memory of its own");
  // The shared reader's pause, as it writes it: nothing is searched, and the page says until when.
  const sql2 = await migratedDb();
  const until = new Date(now + 3600_000).toISOString();
  await sql2`insert into kv (key, value, at) values ('google-news-state', ${JSON.stringify({ pausedAt: new Date(now).toISOString(), pausedUntil: until, why: "answered 429" })}::jsonb, now())`;
  const ok = fakeSearch(() => new Response(rss([]), { status: 200, headers: { "content-type": "application/xml" } }));
  assert.match(await collectSupplyShock(sql2, { now, budgetMs: 60_000, search: ok.search }), /paused until 2026-12-10 16:00 UTC \(answered 429\)/);
  assert.equal(ok.asked.length, 0);
  assert.equal((await loadSupplyShockView(sql2, now)).paused?.until, until);
  await collectSupplyShock(sql2, { now: now + 3600_000, budgetMs: 60_000, search: ok.search });
  assert.equal(ok.asked.length, 3, "asked again when the shared pause ends, not a week later");
});

test("a search the shared budget holds back does not use up the topic's turn", async () => {
  const sql = await migratedDb();
  const now = Date.parse("2026-12-10T15:00:00Z");
  const asked: string[] = [];
  const none = async (q: string) => (asked.push(q), null);
  const note = await collectSupplyShock(sql, { now, budgetMs: 60_000, search: none });
  assert.match(note, /0 searches/);
  await collectSupplyShock(sql, { now: now + 600_000, budgetMs: 60_000, search: none });
  assert.equal(asked.length, 2, "one try a run");
  assert.equal(asked[0], asked[1], "the same topic is still first in line");
});

test("the forward record: written once, 6 to 36 hours after the New York day ends; graded from the logged closes", async () => {
  const sql = await migratedDb();
  const none = fakeSearch(() => new Response(rss([]), { status: 200, headers: { "content-type": "application/xml" } }));
  // 2026-12-08 ends at 05:00 UTC on the 9th. At 09:00 UTC (4 hours after) nothing is written yet.
  await collectSupplyShock(sql, { now: Date.parse("2026-12-09T09:00:00Z"), budgetMs: 60_000, search: none.search });
  assert.equal(await kv(sql, RECORD_KEY), null);
  await collectSupplyShock(sql, { now: Date.parse("2026-12-09T12:00:00Z"), budgetMs: 60_000, search: none.search });
  const rec = await kv<{ rows: Array<{ day: string; id: string }>; days: string[] }>(sql, RECORD_KEY);
  assert.deepEqual(rec!.days, ["2026-12-08"]);
  assert.equal(rec!.rows.length, SHOCK_TARGETS.filter((t) => t.yahoo).length);
  await collectSupplyShock(sql, { now: Date.parse("2026-12-09T13:00:00Z"), budgetMs: 60_000, search: none.search });
  assert.equal((await kv<{ rows: unknown[] }>(sql, RECORD_KEY))!.rows.length, rec!.rows.length, "once per day");
  // A day first reachable more than 36 hours after it ended is skipped and listed as missed.
  // At 20:00 UTC on the 12th the 10th ended 39 hours ago (missed); the 11th 15 hours ago (written).
  await collectSupplyShock(sql, { now: Date.parse("2026-12-12T20:00:00Z"), budgetMs: 60_000, search: none.search });
  const later = await kv<{ days: string[]; missed: string[] }>(sql, RECORD_KEY);
  assert.deepEqual(later!.days, ["2026-12-08", "2026-12-11"]);
  assert.deepEqual(later!.missed, ["2026-12-10"]);
  // Closes for CL on 25 weekdays after the 8th; grading fills r5 and r20.
  const closes: Array<{ d: string; c: number }> = [];
  for (let t = Date.parse("2026-12-09T12:00:00Z"); closes.length < 25; t += 86400_000) {
    const w = new Date(t).getUTCDay();
    if (w && w !== 6) closes.push({ d: new Date(t).toISOString().slice(0, 10), c: 70 + closes.length });
  }
  await sql`insert into kv (key, value, at) values (${CLOSES_KEY}, ${JSON.stringify({ CL: closes })}::jsonb, now()) on conflict (key) do update set value = excluded.value`;
  const g = await gradeSupplyShock(sql, Date.parse("2027-02-01T12:00:00Z"));
  assert.match(g, /^grade supply shock: \d+ horizon grades/);
  const graded = await kv<{ rows: Array<{ day: string; id: string; r5?: number; r20?: number; entryDay?: string }> }>(sql, RECORD_KEY);
  const cl = graded!.rows.find((r) => r.day === "2026-12-08" && r.id === "CL")!;
  assert.equal(cl.entryDay, "2026-12-09");
  assert.equal(cl.r5, 75 / 70 - 1);
  assert.equal(cl.r20, 90 / 70 - 1);
});

test("the page view reads the store and the kept physical feeds, and says the test is running", async () => {
  const sql = await migratedDb();
  const now = Date.parse("2026-12-10T15:00:00Z");
  await sql`insert into kv (key, value, at) values ('feed:imf-portwatch', ${JSON.stringify({ at: now, data: { latest: "2026-12-01", points: [{ id: "chokepoint6", name: "Strait of Hormuz", to: "2026-12-01", ships: 42.3, vsYear: -0.31 }] } })}::jsonb, now())`;
  await sql`insert into kv (key, value, at) values ('feed:commod-eia-gas', ${JSON.stringify({ at: now, data: { week: "2026-11-28", total: { value: 3800, vsAvg5: 0.02 } } })}::jsonb, now())`;
  const { search } = fakeSearch(() => new Response(rss([["LNG tanker hit by projectile in Strait of Hormuz", "2026-12-10T12:00:00Z"]]), { status: 200, headers: { "content-type": "application/xml" } }));
  await collectSupplyShock(sql, { now, budgetMs: 60_000, search });
  const v = await loadSupplyShockView(sql, now);
  assert.equal(v.record.verdict, "running");
  assert.equal(v.record.judged, false);
  const ng = v.rows.find((r) => r.id === "NG")!;
  assert.equal(ng.week, 1);
  assert.equal(v.rows[0].id, "NG", "the busiest row first");
  assert.equal(v.collecting.since, "2026-12-08");
  assert.equal(v.physical["Crude and products"]![0].label, "Strait of Hormuz transits");
  assert.match(v.physical["Crude and products"]![0].compare, /−31\.0% on the year/);
  assert.equal(v.physical["Natural gas and LNG"]![0].label, "US gas in storage");
  assert.equal(v.headlines.fromGoogle, 1);
  assert.equal(v.paused, null);
});
