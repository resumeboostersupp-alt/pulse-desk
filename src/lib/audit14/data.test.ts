// audit14: the daily check's kept-copy ages and health's grading wait. Pure where it can be; in-memory Postgres
// (PGLite) with every migration for the SQL. Times are relative to the clock (runs the same 120 days on).
//   node --experimental-strip-types --test src/lib/audit14/data.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { feedStoreAt } from "../health-daily.ts";

const now = Date.now();
// No test here asks any host: anything that tries fails loudly instead of going out.
globalThis.fetch = (async (input: string | URL) => {
  throw new Error(`no real network in this test: ${String(input).slice(0, 80)}`);
}) as typeof fetch;
const hoursAgo = (h: number) => new Date(now - h * 3600_000).toISOString();

test("feedStoreAt: a number, an ISO string 'at' (model sources, news groups, NFL injury heartbeats) and an ISO builtAt all read", () => {
  assert.equal(feedStoreAt({ at: 1234 }), 1234);
  assert.equal(feedStoreAt({ at: hoursAgo(24) }), Date.parse(hoursAgo(24)), "before audit14 this read as never read");
  assert.equal(feedStoreAt({ builtAt: hoursAgo(5) }), Date.parse(hoursAgo(5)));
  assert.equal(feedStoreAt({ at: "not a date" }), null);
  assert.equal(feedStoreAt(null), null);
  assert.equal(feedStoreAt({ at: Number.NaN, builtAt: hoursAgo(1) }), Date.parse(hoursAgo(1)));
});

test("the daily check's feed facts read the model sources' weekly heartbeat as fresh, from the real kv rows", async () => {
  const { aliasImports, migratedDb } = await import("../test-pglite.ts");
  aliasImports();
  const sql = await migratedDb();
  const { WB_FEED, OWID_FEED } = await import("../sec-history.server.ts");
  // As collectModelSources writes them: { at: ISO, ... }.
  for (const key of [WB_FEED, OWID_FEED]) await sql.query(`insert into kv (key, value, at) values ($1, $2::jsonb, now())`, [key, JSON.stringify({ at: hoursAgo(72), growth: null, inflation: null })]);
  const rows = (await sql.query(`select key, value from kv where key like 'feed:%'`, [])) as Array<{ key: string; value: { at?: unknown } }>;
  const ats = rows.map((r) => feedStoreAt(r.value));
  // Before: the check took only a number "at", so both read as never read and were named stale.
  assert.ok(rows.every((r) => typeof r.value.at === "string"));
  assert.deepEqual(ats, [Date.parse(hoursAgo(72)), Date.parse(hoursAgo(72))]);
  const { judgeDaily } = await import("../health-daily.ts");
  const base = { now, collector: { lastFinishedAgeMin: 12, runs: [], started: 0, tickMs: 300_000 }, stores: {}, forward: [], sources: { watch: null, watchAgeHours: null, pauses: [], keysSet: [], keysSetBefore: [] }, results: { files: [], registerIds: [], ledgerIds: [], macroTakenAt: null }, tabs: [] };
  const item = judgeDaily({ ...base, feeds: { board: null, optionsAt: now, stores: rows.map((r) => ({ key: r.key, at: feedStoreAt(r.value), paused: false, limitHours: 960 })) } } as unknown as Parameters<typeof judgeDaily>[0]).items.find((i) => i.id === "feed-stores");
  assert.ok(item, "the feed-stores item is judged");
  assert.equal(item.level, "green", item.text);
  assert.doesNotMatch(item.text, /model-worldbank|model-owid/);
});

test("health's wait on our grading: by the latest close any record wrote, as gradeBets takes a bet", async () => {
  const { aliasImports, migratedDb } = await import("../test-pglite.ts");
  aliasImports();
  const sql = await migratedDb();
  const mark = (id: string, closes: string, day = "current_date") => sql.query(`insert into bet_marks (venue, id, day, price, bid, ask, closes_at) values ('kalshi', $1, ${day}, 0.5, 0.49, 0.51, $2)`, [id, closes]);
  await mark("K-PAST", hoursAgo(30)); // closed 30 h ago, never asked: on us
  await mark("K-LATER", hoursAgo(30), "current_date - 2"); // an earlier mark's close passed ...
  await mark("K-LATER", new Date(now + 3 * 86400_000).toISOString()); // ... but its latest close is ahead: not due
  await sql.query(`insert into bets (venue, id, event_id, event, outcome, category, price, closes_at, seen_at) values ('kalshi', 'K-LISTED', 'E', 'E', 'O', '', 0.5, $1, now())`, [hoursAgo(30)]).catch(async () => {
    // the bets table's required columns differ by migration: fall back to the columns every version has
    await sql.query(`insert into bets (venue, id, event_id, closes_at) values ('kalshi', 'K-LISTED', 'E', $1)`, [hoursAgo(30)]);
  });
  await mark("K-LISTED", new Date(now + 3 * 86400_000).toISOString()); // its mark says ahead, the live list says it closed: due
  const { betsPicture } = await import("../bets-health.server.ts");
  const k = (await betsPicture(sql)).venues.kalshi;
  assert.equal(k.waiting, 2, "K-PAST and K-LISTED");
  assert.equal(k.waitingOnUs, 2);
});

test("the props board walks Kalshi's open props at a thousand contracts a page: a 3,000-contract slate is 3 requests, not 15", async () => {
  const { PROPS_PAGE, PROPS_PAGES, propsMarketsPath } = await import("../props.ts");
  assert.equal(PROPS_PAGE, 1000);
  assert.equal(propsMarketsPath("KXNFLRSHYDS", null), "/markets?series_ticker=KXNFLRSHYDS&status=open&limit=1000");
  assert.equal(propsMarketsPath("KXNFLRSHYDS", "a+b/c="), "/markets?series_ticker=KXNFLRSHYDS&status=open&limit=1000&cursor=a%2Bb%2Fc%3D");
  // The walk as readProps does it, on a fake list of 3,000 contracts with cursors.
  const walk = (total: number, page: number) => {
    let asked = 0;
    let at = 0;
    for (let p = 0; p < PROPS_PAGES; p++) {
      asked++;
      at += page;
      if (at >= total) break;
    }
    return { asked, read: Math.min(total, at) };
  };
  assert.deepEqual(walk(3000, PROPS_PAGE), { asked: 3, read: 3000 });
  assert.deepEqual(walk(3000, 200), { asked: 15, read: 3000 }, "before: 200 a page");
  assert.deepEqual(walk(5000, 200), { asked: 20, read: 4000 }, "before: a slate past 4,000 was cut (a partial read, asked again a minute later)");
  assert.deepEqual(walk(5000, PROPS_PAGE), { asked: 5, read: 5000 });
});
