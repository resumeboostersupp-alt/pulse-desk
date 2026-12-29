// weak47-b against an in-memory Postgres with every migration: the stored pauses' own reads and writes, the list of
// hosts that refused every ask for a week, and a newsroom that never answers. Made-up hosts; no network.
import "../../../scripts/no-real-fetch.mjs";
import { closeAfter } from "../test-pglite.ts";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { askStoredPause, noteAnswer, resetStoredPauses, storedHold, syncStoredPauses, type Run } from "../ingest/stored-pauses.ts";
import { hostPausesView, listRefusedWeek } from "./refused-week.server.ts";
import { runNewsroomJob } from "../smalldeals/newsrooms.server.ts";

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;
const { PGlite } = await import("@electric-sql/pglite");
const pg = closeAfter(new PGlite());
const root = new URL("../../../migrations/", import.meta.url);
for (const f of readdirSync(root).filter((n) => n.endsWith(".sql")).sort()) {
  try {
    await pg.exec(readFileSync(new URL(f, root), "utf8"));
  } catch {
    // a migration PGlite cannot run (extensions); the tables used here do not depend on it
  }
}
const run: Run = async (text, params) => (await pg.query(text, params as unknown[])).rows;
const sql = (async (strings: TemplateStringsArray, ...values: unknown[]) => run(strings.reduce((t, s, i) => t + (i ? `$${i}` : "") + s, ""), values)) as unknown as Sql;
sql.query = ((text: string, params: unknown[] = []) => run(text, params)) as Sql["query"];
const DAY = 86_400_000;
const now = Date.now();

test("a page's refusal reaches the store, another process reads it, and the one good ask clears it", async () => {
  noteAnswer("api.weather.gov", 403, false, now);
  await syncStoredPauses(run, now);
  resetStoredPauses();
  await syncStoredPauses(run, now);
  assert.match(storedHold("api.weather.gov", now)!, /answer 403/);
  const [kept] = await sql<{ h: number }>`select extract(epoch from paused_until - last_refusal_at)::float8 / 3600 as h from host_state where host = 'api.weather.gov'`;
  assert.ok(Math.abs(kept.h - 1) < 0.1, "an hour is stored, not a day");
  assert.equal((await hostPausesView(sql, { now })).refusingInARow["api.weather.gov"]!.n, 1);
  // An hour and a minute later: the stored run of refusals says the wait is over.
  await sql`update kv set value = jsonb_set(value, '{waits,api.weather.gov,at}', to_jsonb(${now - 3_660_000}::float8)) where key = 'hosts-refused-week'`;
  // The row still says a day, as one stored before this rule does.
  await sql`update host_state set last_refusal_at = now() - interval '61 minutes', paused_until = now() + interval '23 hours' where host = 'api.weather.gov'`;
  resetStoredPauses();
  await syncStoredPauses(run, now);
  assert.equal(await askStoredPause("api.weather.gov"), null, "the claim is won");
  resetStoredPauses();
  await syncStoredPauses(run, now);
  assert.ok(await askStoredPause("api.weather.gov"), "a second process waits");
  resetStoredPauses();
  await sql`delete from kv where key like 'host-trial:%'`;
  await syncStoredPauses(run, now);
  assert.equal(await askStoredPause("api.weather.gov"), null);
  noteAnswer("api.weather.gov", 200, false);
  await syncStoredPauses(run, now + 61_000);
  const [row] = await sql<{ paused_until: string | null }>`select paused_until from host_state where host = 'api.weather.gov'`;
  assert.equal(row.paused_until, null);
  assert.equal((await hostPausesView(sql, { now })).refusingInARow["api.weather.gov"], undefined, "the run of refusals is over");
  resetStoredPauses();
});

test("a week of nothing but refusals goes on the list, is not asked, and comes off only by hand", async () => {
  const at = (d: number) => new Date(now - d * DAY).toISOString();
  for (const d of [7, 4, 0.1]) {
    await sql`insert into api_tally (hour, host, requests, refusals, failures) values (${at(d)}::timestamptz, 'never.example', 1, 1, 0), (${at(d)}::timestamptz, 'mostly.example', 3, 2, 0), (${at(d)}::timestamptz, 'www.clevelandfed.org', 1, 1, 0)`;
  }
  for (const d of [1, 0.6, 0.1]) await sql`insert into api_tally (hour, host, requests, refusals, failures) values (${at(d)}::timestamptz, 'today.example', 2, 2, 0)`;
  assert.deepEqual(await listRefusedWeek(sql, now), ["never.example"], "a short-wait host is never held for good");
  assert.deepEqual(await listRefusedWeek(sql, now), [], "once");
  await syncStoredPauses(run, now);
  assert.match(storedHold("never.example", now)!, /refused all 3 asks/);
  assert.equal((await hostPausesView(sql, { release: "never.example", now })).wrote, false, "dry unless asked");
  assert.ok((await hostPausesView(sql, { now })).heldUntilLifted["never.example"]);
  assert.equal((await hostPausesView(sql, { release: "never.example", write: true, now })).wrote, true);
  assert.deepEqual(await listRefusedWeek(sql, now + 1000), [], "the refusals before the release do not list it again");
  resetStoredPauses();
});

test("a newsroom that never answers waits its 8 hours like any other, and rests after three in a row", async () => {
  const kv = (key: string, value: unknown) => sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value`;
  await kv("under10-wide-view", { day: "2026-12-28", rows: [{ s: "ZEXA", n: "Zeta Example Robotics, Inc. Common Stock", p: 1.5 }] });
  await kv("sec-tickers", { map: { ZEXA: "0000001234" } });
  await sql`insert into company_newsrooms (cik, symbol, site, site_from, feed_url, kind, status, checked_at) values ('1234', 'ZEXA', 'https://ir.zeta.example/', 'sec', 'https://ir.zeta.example/feed', 'feed', 'found', ${new Date(now).toISOString()}::timestamptz)`;
  let asks = 0;
  const fetchImpl = (async () => { asks += 1; throw new DOMException("slow", "TimeoutError"); }) as unknown as typeof fetch;
  const go = (t: number) => runNewsroomJob(sql, t, { fetchImpl, clock: () => t, until: t + 40_000, sleep: async () => undefined });
  const row = async () => (await sql<{ status: string; note: string }>`select status, note from company_newsrooms where cik = '1234'`)[0];
  await go(now);
  assert.equal(asks, 1);
  await go(now + 30 * 60_000);
  assert.equal(asks, 1, "not asked again half an hour later");
  await go(now + 9 * 3600_000);
  await go(now + 18 * 3600_000);
  assert.equal(asks, 3);
  assert.deepEqual(await row(), { status: "none", note: "the newsroom did not answer (3 in a row)" });
  await go(now + 27 * 3600_000);
  assert.equal(asks, 3, "it rests");
});

test("a second bot check or 451 within a week is stored, and only the integrator's release reopens the host", async () => {
  resetStoredPauses();
  noteAnswer("twice.example", 451, false, now - 2 * DAY);
  await syncStoredPauses(run, now - 2 * DAY);
  resetStoredPauses();
  await syncStoredPauses(run, now);
  noteAnswer("twice.example", 200, false, now); // it answered, so it is open again
  noteAnswer("twice.example", 451, false, now + 1);
  await syncStoredPauses(run, now + 61_000);
  resetStoredPauses();
  await syncStoredPauses(run, now);
  assert.match(storedHold("twice.example", now + 5 * DAY)!, /refused again within a week .*until the integrator lifts it/);
  await hostPausesView(sql, { release: "twice.example", write: true, now });
  resetStoredPauses();
  await syncStoredPauses(run, now);
  assert.equal(storedHold("twice.example", now), null);
  resetStoredPauses();
});
