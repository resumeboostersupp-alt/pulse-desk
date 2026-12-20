// backlog stage A (2026-12-14): findings from earlier studies that no queued round owns. Server half (PGlite).
import { closeAfter } from "./test-pglite.ts";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { Sql } from "../lib/db.ts";
import { collectPriceAdjustments } from "./price-adjustments.server.ts";

async function memoryDb(): Promise<Sql> {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = closeAfter(new PGlite());
  for (const f of ["0002_screen.sql", "0003_kv.sql", "0068_pit_store.sql", "0074_feeds4.sql"]) await pg.exec(readFileSync(new URL(`../../migrations/${f}`, import.meta.url), "utf8"));
  const run = async <T,>(text: string, params: unknown[]) => (await pg.query<T>(text, params)).rows;
  const sql = (async <T,>(strings: TemplateStringsArray, ...values: unknown[]) => {
    let text = strings[0];
    values.forEach((_, i) => (text += `$${i + 1}${strings[i + 1]}`));
    return run<T>(text, values);
  }) as Sql;
  sql.query = <T,>(text: string, params: unknown[] = []) => run<T>(text, params);
  return sql;
}

// bugsweep3:62: a symbol whose chart read always fails was asked about on every run for 60 days.
test("price adjustments give up on a jump after three failed reads, and say so", async () => {
  const sql = await memoryDb();
  const now = Date.parse("2026-12-08T22:00:00Z");
  for (const [s, d, c] of [["GONE", "2026-12-04", 10], ["GONE", "2026-12-07", 4]] as const)
    await sql`insert into screen_days (symbol, day, close, ret1, ret5, ret20, z, surge, plunge, high63, low63) values (${s}, ${d}::date, ${c}, 0, 0, 0, null, false, false, false, false)`;
  let asked = 0;
  const broken = async () => {
    asked++;
    return new Response("not found", { status: 404 });
  };
  for (let k = 0; k < 3; k++) assert.match(await collectPriceAdjustments(sql, { fetch: broken, now: now + k * 1800_000 }), /1 not answered/);
  assert.equal(asked, 3);
  const fourth = await collectPriceAdjustments(sql, { fetch: broken, now: now + 3 * 1800_000 });
  assert.equal(asked, 3, "a fourth run does not ask again");
  assert.doesNotMatch(fourth, /still to check/);
  const [kept] = await sql<{ v: Record<string, string> }>`select value->'checked' as v from kv where key = 'price-adjust:state'`;
  assert.match(kept.v["GONE|2026-12-07"], /3 failed reads/);
});
