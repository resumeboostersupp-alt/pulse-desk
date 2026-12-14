// Under $10 "Today's 10" read against an in-memory database: the latest session's flags, the names' wide-list and
// setup rows picked inside the database, the kept arm B tally. No network.
//   node --experimental-strip-types --test src/lib/under10-today.server.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { aliasImports, migratedDb } from "./test-pglite.ts";
import { WIDE_VIEW_KEY, type WideRow } from "./under10-wide.ts";
import { SETUP_VIEW_KEY } from "./under10-setup.ts";

aliasImports();
const { readUnder10Today } = await import("./under10-today.server.ts");

type Db = Awaited<ReturnType<typeof migratedDb>>;
const kv = (sql: Db, key: string, value: unknown) => sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value`;
const est = (sql: Db, kind: string, subject: string, slot: string, detail: unknown) =>
  sql`insert into estimates (kind, subject, slot, due_at, detail) values (${kind}, ${subject}, ${slot}, now(), ${JSON.stringify(detail)}::jsonb)`;

const wide = (s: string, over: Partial<WideRow> = {}): WideRow => ({
  s, n: `${s} Inc.`, sec: "Health Care", p: 2, chg: 0, dv: 3e6, since: null, isNew: false, above: null, st: "ok", why: null, hasRev: true,
  yoy: 0.3, end: "2026-09-30", verdict: null, tone: null, firm: false, badge: null, pGrow: null, lo: null, hi: null, rangeBadge: null,
  runway: 8, noBurn: false, shares: 0.01, complete: true, ...over,
});

test("reads the newest session's flags only, ranks arm B, and joins risk facts picked in the database", async () => {
  const sql = await migratedDb();
  await est(sql, "cheap-b", "OLD", "2026-12-10", { name: "Old", close: 3, ret20: 0.9, volumeMultiple: 1, rank: 1 });
  for (let i = 0; i < 12; i++) await est(sql, "cheap-b", `B${i}`, "2026-12-11", { name: `B ${i}`, close: 1 + i, ret20: 0.5 - i / 100, volumeMultiple: 1, rank: i + 1 });
  await est(sql, "cheap-a", "B3", "2026-12-11", { name: "B 3", close: 4, ret20: 0.47, volumeMultiple: 4, rank: 1 });
  await est(sql, "cheap-a", "A1", "2026-12-11", { name: "A one", close: 6, ret20: 0.1, volumeMultiple: 5, rank: 2 });
  await kv(sql, WIDE_VIEW_KEY, { day: "2026-12-11", started: "x", at: "x", counts: {}, rows: [wide("B0", { shares: 0.9 }), wide("B1", { dv: 400_000 }), wide("ZZZ"), wide("B2", { st: "unread", shares: null })] });
  await kv(sql, SETUP_VIEW_KEY, { v: 1, day: "2026-12-11", wideAt: "x", builtAt: "x", read: {}, tally: null, rows: { B0: { k: ["2026-11-01", null, 2, null] }, B1: {} } });
  await kv(sql, "cheap-tally", { key: "k", arms: { B: { written: 116, graded: 0, jumps: 0, drops: 0, statusNote: "0 of 300" } }, base: {} });

  const v = await readUnder10Today(sql);
  assert.equal(v.day, "2026-12-11");
  assert.equal(v.armBCount, 12);
  assert.deepEqual(v.rows.map((r) => r.s), ["B0", "B1", "B2", "B3", "B4", "B5", "B6", "B7", "B8", "B9"]);
  assert.ok(!v.rows.some((r) => r.s === "OLD"));
  const b0 = v.rows[0];
  assert.ok(b0.flags.some((f) => /serial diluter/.test(f.text) && f.avoid), JSON.stringify(b0.flags));
  assert.ok(b0.flags.some((f) => /going concern/.test(f.text)));
  assert.ok(b0.flags.some((f) => /2 share-offering papers/.test(f.text)));
  assert.ok(v.rows[1].flags.some((f) => /thin trading: about \$400K a day/.test(f.text)));
  assert.equal(v.rows[2].unread, true, "no filings, no share count, card unread: says not read");
  assert.equal(v.rows[4].unread, true, "not on the wide list at all");
  assert.equal(v.rows[3].alsoA, true);
  assert.deepEqual(v.armA.map((x) => x.s), ["B3", "A1"]);
  assert.match(v.rows[0].cost ?? "", /about 2\.0%/);
  assert.match(v.rows[6].cost ?? "", /about 1\.0%/);
  assert.equal(v.record?.written, 116);
  assert.deepEqual(v.read, { onWide: 3, setupRead: 2 });
});

test("an empty store answers with no rows, not an error", async () => {
  const sql = await migratedDb();
  const v = await readUnder10Today(sql);
  assert.equal(v.day, null);
  assert.deepEqual(v.rows, []);
  assert.equal(v.record, null);
});
