//   node --experimental-strip-types --test src/lib/retention.test.ts
import { closeAfter } from "./test-pglite.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { prunePlan, REPORT_AFTER_DAYS, STORE_RULES, windowStart } from "./retention.ts";

const NOW = Date.parse("2026-12-05T13:40:00Z");
const daysAgo = (d: number) => new Date(NOW - d * 86400_000).toISOString();

test("every store is kept: no rule deletes, and the prune plan never deletes", () => {
  assert.ok(STORE_RULES.every((r) => r.keep === "keep"));
  const plan = prunePlan([{ key: "sec-facts:AAPL", at: daysAgo(200) }, { key: "sec-facts:MSFT", at: daysAgo(3) }, { key: "exam-settle:12", at: null }, { key: "plays", at: daysAgo(400) }], NOW);
  assert.equal(plan.deletes, 0);
  const sec = plan.prefixes.find((p) => p.prefix === "sec-facts:")!;
  assert.deepEqual(sec, { prefix: "sec-facts:", keys: 2, older: 1, oldest: daysAgo(200) });
  const exam = plan.prefixes.find((p) => p.prefix === "exam-settle:")!;
  assert.deepEqual(exam, { prefix: "exam-settle:", keys: 1, older: 0, oldest: null });
  assert.equal(REPORT_AFTER_DAYS, 90);
});

test("windows bound the page queries that list rows", () => {
  assert.equal(windowStart("collector_runs", NOW), daysAgo(7));
  assert.equal(windowStart("price_points", NOW), null, "read through a rollup, not a window");
  assert.equal(windowStart("nope", NOW), null);
});

test("the audit's index migration applies on top of the base schema, and twice without error", async () => {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = closeAfter(new PGlite());
  const root = new URL("../../migrations/", import.meta.url);
  for (const f of ["0001_ledger.sql", "0002_screen.sql", "0003_kv.sql"]) await pg.exec(readFileSync(new URL(f, root), "utf8"));
  const audit = readFileSync(new URL("0019_audit_indexes.sql", root), "utf8");
  assert.doesNotMatch(audit, /\b(delete|drop|truncate)\b/i, "the migration removes nothing");
  await pg.exec(audit);
  await pg.exec(audit);
  const names = (await pg.query<{ indexname: string }>("select indexname from pg_indexes")).rows.map((r) => r.indexname);
  for (const n of ["collector_runs_at", "estimates_kind_made", "kv_key_pattern"]) assert.ok(names.includes(n), n);
});
