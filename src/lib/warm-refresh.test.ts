// The market-hours refresh (assets2-b) does nothing while the NYSE is closed and leaves the database asleep; e2e14: inside
// the collector's window, when it is awake, it merges the futures' settlements it noted.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { warmRefresh } from "./warm-refresh.server.ts";

test("closed market (Sunday, and the Christmas holiday): returns at once, nothing read, nothing written", async () => {
  for (const iso of ["2026-12-13T16:00:00Z", "2026-12-25T16:00:00Z"]) {
    const r = await warmRefresh(Date.parse(iso));
    assert.deepEqual({ ran: r.ran, rows: r.rows, dbWrites: r.dbWrites }, { ran: false, rows: {}, dbWrites: 0 });
  }
});

test("the refresh's code path holds no database call and reads the board without its kv copy or its write", () => {
  const src = readFileSync(new URL("./warm-refresh.server.ts", import.meta.url), "utf8");
  assert.doesNotMatch(src, /getSql|@\/lib\/db|insert into|sql`/);
  assert.match(src, /wideBoard\(null, \{ fast: true, store: false, origin: opts\.origin \}\)/);
  // The one write it may start is behind the window check, and the store checks the window again (sessionPrevSyncDue).
  assert.match(src, /if \(rows\.length && tickWindowOpen\(new Date\(started\)\)\) \{\n\s+await .*syncSessionPrevs\(started, \{ db: true \}\)/);
  const market = readFileSync(new URL("./market.functions.ts", import.meta.url), "utf8");
  // fast: no readBoardKv on the path; store: false: no write.
  assert.match(market, /if \(!opts\.fast\) \{\n\s+const stored = await readBoardKv\(kvKey\);/);
  assert.match(market, /if \(opts\.store !== false && boardKvWriteDue\(/);
});

test("the workflow sends the secret only by its Actions name and stays inside the market's UTC hours", () => {
  const yml = readFileSync(new URL("../../.github/workflows/market-refresh.yml", import.meta.url), "utf8");
  assert.match(yml, /\$\{\{ secrets\.CRON_SECRET \}\}/);
  assert.equal((yml.match(/secrets\./g) ?? []).length, 1);
  assert.match(yml, /cron: "\*\/5 13-20 \* \* 1-5"/);
  assert.doesNotMatch(yml, /kraken|sec\.gov|kalshi/i);
});
