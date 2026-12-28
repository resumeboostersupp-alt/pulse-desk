// buys10: the one dry read of an SEC fails-to-deliver file: off by default, one request, a refusal ends it for good.
import { migratedDb } from "../test-pglite.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { runFailsTrial, TRIAL_KEY } from "./fails-trial.server.ts";
import { setSwitch } from "../history/switches.ts";
const { makeZip } = await import("../revgrowth-zip.server.ts");
const sql = await migratedDb();
const NOW = Date.parse("2027-01-21T14:02:00Z"); // the file asked for is December 2026's second half
const never = async () => assert.fail("asked the SEC");
const run = (o: object) => runFailsTrial(sql, { now: NOW, force: true, pace: async () => undefined, download: never, ...o });

test("off by default; on, it waits for a company that left in the half month; then one request, counts only, never again", async () => {
  assert.match((await run({})).why, /built, off: owner decision/);
  await setSwitch(sql, "fails-trial", true);
  assert.match((await run({})).why, /waits: no company kept/);
  await sql`insert into stopped_listings (symbol, left_on, page_symbol, name, kind, last_day, last_close) values ('GONE', '2026-12-22', 'GONE', 'Gone Corp', 's', '2026-12-21', 2)`;
  const urls: string[] = [];
  const text = "SETTLEMENT DATE|CUSIP|SYMBOL|QUANTITY (FAILS)|DESCRIPTION|PRICE\n20261222|1|GONE|100|GONE CORP|2\n";
  const got = await run({ download: async (u: string) => (urls.push(u), { status: 200, bytes: new Uint8Array(await makeZip([{ name: "x.txt", text }])) }) });
  assert.deepEqual(urls, ["https://www.sec.gov/files/data/fails-deliver-data/cnsfails202612b.zip"]);
  assert.equal(got.counts!.left.withinFiveSessions, 1);
  const again = await run({ now: NOW + 40 * 86_400_000 });
  assert.equal(again.asked, false);
  assert.deepEqual(again.counts, got.counts);
  const [t] = await sql<{ n: number }>`select count(*)::int as n from fails_to_deliver`;
  assert.equal(t.n, 0, "no row of the file is stored");
});

test("a file that is not there is asked for twice at most; the shared pause holds it; a refusal stops it for good and pauses every reader", async () => {
  await sql`delete from kv where key = ${TRIAL_KEY}`;
  let asked = 0;
  const missing = { download: async () => (asked++, { status: 404, bytes: null }) };
  assert.match((await run(missing)).why, /not read \(404\)/);
  assert.match((await run(missing)).why, /three days/);
  await run({ ...missing, now: NOW + 4 * 86_400_000 });
  assert.match((await run({ ...missing, now: NOW + 9 * 86_400_000 })).why, /2 tries/);
  assert.equal(asked, 2);
  await sql`delete from kv where key = ${TRIAL_KEY}`;
  const { SecRefused } = await import("../outside/sec-facts.ts");
  assert.match((await run({ download: async () => { throw new SecRefused(403); } })).why, /stopped for good/);
  const { secPausedAt } = await import("../company-fundamentals.server.ts");
  assert.equal(await secPausedAt(sql, NOW), NOW);
  assert.match((await run({ now: NOW + 100 * 86_400_000 })).why, /stopped for good/);
  await sql`delete from kv where key = ${TRIAL_KEY}`;
  assert.match((await run({ now: NOW + 1000 })).why, /paused until/);
});
