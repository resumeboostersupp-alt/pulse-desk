// The reader stamp: one kv row per reader, written at most once every ten minutes from one server. No network.
//
//   node --experimental-strip-types --test src/lib/reader-stamp.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { migratedDb } from "./test-pglite.ts";
import { readerKey, stampDue, stampReader, STAMP_EVERY_MS } from "./reader-stamp.ts";

test("a stamp is due once per reader per ten minutes", () => {
  const t = Date.parse("2026-12-05T12:00:00Z");
  assert.equal(stampDue("nyt", t), true);
  assert.equal(stampDue("nyt", t + 1000), false);
  assert.equal(stampDue("gnews", t + 1000), true, "each reader has its own clock");
  assert.equal(stampDue("nyt", t + STAMP_EVERY_MS), true);
});

test("stampReader writes one row per reader and overwrites it", async () => {
  const sql = await migratedDb();
  await stampReader(sql, "guardian", new Date("2026-12-04T10:00:00Z"));
  await stampReader(sql, "guardian", new Date("2026-12-05T10:00:00Z"));
  const rows = await sql<{ key: string; at: string }>`select key, at::text as at from kv where key like 'reader-ok:%'`;
  assert.equal(rows.length, 1);
  assert.equal(rows[0].key, readerKey("guardian"));
  assert.match(rows[0].at, /^2026-12-05/);
});
