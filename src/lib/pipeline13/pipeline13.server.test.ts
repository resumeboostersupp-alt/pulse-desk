// pipeline13 on an in-memory database: which listings the Marketstack daily lane asks for the second source.
// Fixed dates; no clock read.
//   node --experimental-strip-types --test src/lib/pipeline13/pipeline13.server.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { aliasImports, DB_STUB, migratedDb } from "../test-pglite.ts";

aliasImports({ "@/lib/db": DB_STUB });
const { movesDue } = await import("../marketstack.server.ts");

test("moves lane: a listing with a large move that Marketstack does not yet hold is asked, back to the session before it", async () => {
  const sql = await migratedDb();
  const scan = (s: string, day: string, ret1: number) => sql.query("insert into screen_days (symbol, day, close, ret1, ret5, ret20, surge, plunge, high63, low63) values ($1, $2::date, 1, $3, 0, 0, false, false, false, false)", [s, day, ret1]);
  await scan("ABSI", "2026-12-15", -0.333);
  await scan("NBTX", "2026-12-18", -0.391);
  await scan("FLAT", "2026-12-18", 0.02);
  await scan("OLD", "2026-11-02", -0.5);
  await scan("DONE", "2026-12-18", 0.6);
  await scan("ASKED", "2026-12-18", 0.6);
  await sql.query("insert into marketstack_queue (symbol, ms_symbol, rank, eod_day, eod_asked, free_daily) values ('ABSI', 'ABSI', 900, '2026-12-11', '2026-12-11', true), ('NBTX', 'NBTX', 901, '2026-12-11', null, true), ('FLAT', 'FLAT', 902, null, null, true), ('OLD', 'OLD', 903, null, null, true), ('DONE', 'DONE', 904, '2026-12-21', null, true), ('ASKED', 'ASKED', 905, null, '2026-12-21', true), ('CDT', 'CDT', 906, '2026-12-11', null, true)");
  await sql.query("insert into universe_names (symbol, ms_symbol, name, mic, venue, yahoo, price, prev_close, price_day, price_source) values ('CDT', 'CDT', 'CDT', 'XNAS', 'listed', 'CDT', 1.35, 0.019, '2026-12-21'::date, 'yahoo-scan')");
  const due = await movesDue(sql, "2026-12-21", 50);
  assert.deepEqual(due.map((d) => [d.symbol, String(d.from).slice(0, 10)]), [["ABSI", "2026-12-15"], ["NBTX", "2026-12-18"], ["CDT", "2026-12-21"]]);
  assert.equal((await movesDue(sql, "2026-12-21", 1)).length, 1);
});
