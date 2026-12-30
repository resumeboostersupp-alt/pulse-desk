// The weekly encrypted export of the tables nothing else can rebuild (infra-b, 2026-12-14; backup.ts, backup.server.ts).
//   node --experimental-strip-types --test src/lib/backup.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { BACKUP_TABLES, cursorOf, pageQuery, tableOf } from "./backup.ts";
import { backupList, backupPage } from "./backup.server.ts";
import { migratedDb } from "./test-pglite.ts";

test("only the listed tables can be read, each by its primary key, in pages", () => {
  assert.deepEqual(BACKUP_TABLES.map((t) => t.table), ["estimates", "bet_ticks", "bet_marks", "bet_results", "bet_trades", "bet_snaps", "bet_mark_events", "screen_days", "listing_events", "stopped_listings", "station_forecasts"]);
  assert.equal(tableOf("users"), null);
  assert.equal(tableOf("estimates; drop table kv"), null);
  const first = pageQuery(tableOf("bet_ticks")!, null, 500);
  assert.equal(first.text, "select row_to_json(t)::text as j, t.venue::text as k0, t.id::text as k1, t.at::text as k2 from bet_ticks t order by t.venue, t.id, t.at limit $1");
  assert.deepEqual(first.params, [500]);
  const next = pageQuery(tableOf("bet_ticks")!, ["kalshi", "KX-1", "2026-12-14 08:00:00+00"], 500);
  assert.equal(next.text, "select row_to_json(t)::text as j, t.venue::text as k0, t.id::text as k1, t.at::text as k2 from bet_ticks t where (t.venue, t.id, t.at) > ($1::text, $2::text, $3::timestamptz) order by t.venue, t.id, t.at limit $4");
  assert.deepEqual(next.params, ["kalshi", "KX-1", "2026-12-14 08:00:00+00", 500]);
  assert.throws(() => pageQuery(tableOf("bet_ticks")!, ["only one"], 10), /cursor/);
  assert.equal(pageQuery(tableOf("estimates")!, null, 99_999).params.at(-1), 5_000, "a page is never larger than 5,000 rows");
  assert.deepEqual(cursorOf({ j: "{}", k0: "a", k1: "b", k2: "c" }, tableOf("bet_ticks")!), ["a", "b", "c"]);
});

test("paging walks every row exactly once and stops", async () => {
  const sql = await migratedDb();
  for (let i = 0; i < 5; i++) await sql`insert into estimates (kind, subject, slot, due_at, detail) values ('k', ${`s${i}`}, 'x', now(), '{}'::jsonb)`;
  for (const [venue, id] of [["kalshi", "A"], ["kalshi", "B"], ["polymarket", "A"]]) {
    await sql`insert into bet_ticks (venue, id, at, bid) values (${venue}, ${id}, '2026-12-14T08:00:00Z', 0.5), (${venue}, ${id}, '2026-12-14T08:30:00Z', 0.6)`;
  }
  const walk = async (table: string) => {
    const seen: string[] = [];
    let cursor: string[] | null = null;
    for (let guard = 0; guard < 20; guard++) {
      const page = await backupPage(sql as never, table, cursor, 2);
      assert.ok(page);
      seen.push(...page!.lines);
      if (page!.done) break;
      cursor = page!.next;
    }
    return seen;
  };
  const est = await walk("estimates");
  assert.equal(est.length, 5);
  assert.equal(new Set(est.map((l) => JSON.parse(l).subject)).size, 5);
  const ticks = await walk("bet_ticks");
  assert.equal(ticks.length, 6);
  assert.equal(new Set(ticks).size, 6, "no row twice across page edges on a three-part key");
  assert.equal(await backupPage(sql as never, "kv", null, 2), null);
  const list = await backupList(sql as never);
  assert.equal(list.find((t) => t.table === "estimates")?.rows, 5);
  assert.equal(list.find((t) => t.table === "bet_ticks")?.rows, 6);
});
