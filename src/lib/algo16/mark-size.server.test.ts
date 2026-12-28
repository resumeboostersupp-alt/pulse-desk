// algo16: the number on offer is stored beside each daily mark. An in-memory Postgres with every migration applied; no network.
//   node --experimental-strip-types --test src/lib/algo16/mark-size.server.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { aliasImports, migratedDb } from "../test-pglite.ts";
import { verdictFor } from "../test-ledger.ts";
import { readFileSync } from "node:fs";

aliasImports();
const { markBets } = await import("../bets.server.ts");
const { backupPage } = await import("../backup.server.ts");

const inDays = (d: number) => new Date(Date.now() + d * 86_400_000).toISOString();
type Row = { id: string; bid: number; ask: number; bid_size: number | null; ask_size: number | null };

test("two columns, typed as the bets table's, nullable, with no default", async () => {
  const sql = await migratedDb();
  const cols = (await sql.query(`select table_name, column_name, data_type, is_nullable, column_default from information_schema.columns where table_name in ('bets', 'bet_marks') and column_name in ('bid_size', 'ask_size') order by table_name, column_name`)) as unknown as Array<Record<string, unknown>>;
  assert.equal(cols.length, 4);
  for (const c of cols) assert.deepEqual([c.data_type, c.is_nullable, c.column_default], ["double precision", "YES", null], `${c.table_name}.${c.column_name}`);
});

test("a mark takes both sizes from its own stored row; a missing or zero size stays empty; an old mark is not filled in", async () => {
  const sql = await migratedDb();
  const add = (venue: string, id: string, bidSize: number | null, askSize: number | null) =>
    sql.query(`insert into bets (venue, id, event_id, event, outcome, price, bid, ask, bid_size, ask_size, volume_day, closes_at) values ($1, $2, 'E', 'E?', $2, 0.41, 0.4, 0.42, $3, $4, 10, $5)`, [venue, id, bidSize, askSize, inDays(3)]);
  await add("kalshi", "BOTH", 250.5, 90);
  await add("kalshi", "ONE", null, 12);
  await add("kalshi", "ZERO", 0, 7);
  await add("kalshi", "OLD", 500, 600);
  await add("polymarket", "P", null, null);
  // Written earlier: OLD once today before the sizes were stored, BOTH once yesterday.
  await sql.query(`insert into bet_marks (venue, id, day, price, bid, ask, closes_at) values ('kalshi', 'OLD', current_date, 0.5, 0.49, 0.51, $1), ('kalshi', 'BOTH', current_date - 1, 0.5, 0.49, 0.51, $1)`, [inDays(3)]);

  assert.equal(await markBets(sql), "4 prices written down");
  const today = async () => (await sql.query(`select id, bid, ask, bid_size, ask_size from bet_marks where day = current_date order by id`)) as unknown as Row[];
  const want = [
    { id: "BOTH", bid: 0.4, ask: 0.42, bid_size: 250.5, ask_size: 90 },
    { id: "OLD", bid: 0.49, ask: 0.51, bid_size: null, ask_size: null },
    { id: "ONE", bid: 0.4, ask: 0.42, bid_size: null, ask_size: 12 },
    { id: "P", bid: 0.4, ask: 0.42, bid_size: null, ask_size: null },
    { id: "ZERO", bid: 0.4, ask: 0.42, bid_size: null, ask_size: 7 },
  ];
  assert.deepEqual(await today(), want);
  const [y] = (await sql.query(`select bid_size, ask_size from bet_marks where day = current_date - 1`)) as unknown as Row[];
  assert.deepEqual([y.bid_size, y.ask_size], [null, null], "yesterday's mark is never edited");

  // A later run the same day, with other sizes on the list, changes nothing.
  await sql.query(`update bets set bid_size = 9999, ask_size = 9999`);
  assert.equal(await markBets(sql), "today's prices already written down");
  assert.deepEqual(await today(), want);

  // The read-only export the algo15 study pages through gives both columns, an empty one as null.
  const page = await backupPage(sql as never, "bet_marks", null, 50);
  const rows = page!.lines.map((l) => JSON.parse(l) as Row & { day: string });
  assert.equal(rows.length, 6);
  for (const r of rows) assert.ok("bid_size" in r && "ask_size" in r, r.id);
  assert.deepEqual(rows.filter((r) => r.id === "BOTH").map((r) => [r.bid_size, r.ask_size]), [[null, null], [250.5, 90]]);
});

test("the two bets7 lines say what was judged on 2026-12-21", async () => {
  const register = (JSON.parse(readFileSync(new URL("../../../research/register.json", import.meta.url), "utf8")) as { entries: Parameters<typeof verdictFor>[1] }).entries;
  const v2 = await verdictFor("2026-12-20-bets7-history-v2-backtest", register);
  const decay = await verdictFor("2026-12-20-bets7-time-decay-backtest", register);
  assert.equal(v2.verdict, "too few to tell");
  assert.equal(decay.verdict, "did not pass");
  for (const v of [v2, decay]) assert.match(v.said ?? "", /Judged once on 2026-12-21/);
});
