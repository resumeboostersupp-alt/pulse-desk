// proof41: the counts of the open tests. In-memory Postgres (PGLite) with every migration applied. No network.
import "../../../scripts/no-real-fetch.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { aliasImports, migratedDb } from "../test-pglite.ts";
import type { Sql } from "../db.ts";
import { COUNTED_LOOKS } from "../algo21/counted.ts";
import { MORE_COUNTED, MORE_KEPT } from "./more.ts";

aliasImports();
const { keptSql, openTestsCounts, perWeek } = await import("./more.server.ts");
const register = (JSON.parse(fs.readFileSync(new URL("../../../research/register.json", import.meta.url), "utf8")) as { entries: Array<{ id: string }> }).entries;

test("every test named is in the register, and every statement runs on the real tables", async () => {
  for (const c of [...MORE_COUNTED, ...MORE_KEPT]) assert.ok(register.some((e) => e.id === c.id), c.id);
  const out = await openTestsCounts(await migratedDb());
  assert.deepEqual(out.failed, []);
  assert.equal(out.entries.filter((e) => e.units !== 0 || e.first !== null || e.perWeek !== null).length, 0, "an empty store counts nothing");
  for (const c of [...MORE_COUNTED, ...COUNTED_LOOKS.filter((x) => x.rows)]) assert.equal(out.entries.filter((e) => e.id === c.id).length, 1, c.id);
  assert.equal(out.entries.length, MORE_COUNTED.length + MORE_KEPT.length + COUNTED_LOOKS.filter((x) => x.rows && !MORE_COUNTED.some((m) => m.id === x.id)).length);
});

test("no statement asks how a case ended, for a side, a price or a profit", async () => {
  const real = await migratedDb(), asked: string[] = [];
  const spy = Object.assign((s: TemplateStringsArray, ...v: unknown[]) => { asked.push(s.join("?")); return (real as unknown as (s: TemplateStringsArray, ...v: unknown[]) => unknown)(s, ...v); }, { query: (q: string, v?: unknown[]) => { asked.push(q); return real.query(q, v as never); } }) as unknown as Sql;
  await openTestsCounts(spy);
  assert.ok(asked.length > MORE_KEPT.length);
  // Three uses are only "is the answer in": hit is not null, whether the daily marks have a result, and whether a row leans at all.
  const clean = asked.map((q) => q.replaceAll("hit is not null", "").replaceAll("r.yes is not null", "").replaceAll("t.lean_three is not null", "").replaceAll("detail->>'side' is not null", "").replaceAll("m.price between 0.02 and 0.2", "").replaceAll("|| t.side)", ")")).join("\n");
  for (const word of ["hit", "outcome", "result", "yes", "won", "net", "profit", "price", "side", "placebo", "settled_yes", "chance", "edge", "voided"]) {
    const at = clean.replaceAll("bet_results", "").replaceAll("'price-saving'", "").search(new RegExp(`\\b${word}\\b`, "i"));
    assert.ok(at < 0, `${word}: ${clean.slice(Math.max(0, at - 60), at + 40)}`);
  }
});

test("rows are counted once, by day, and a case with its answer in is counted without saying which", async () => {
  const sql = await migratedDb();
  const flag = (id: string, at: string) => sql.query(`insert into bet_ref_flags (venue, id, family, at, side, price, fee, cost, p, low, high, edge, edge_near, test_id) values ('kalshi', $1, 'crypto', $2, 'yes', 0.5, 0.01, 0.51, 0.6, 0.5, 0.7, 0.09, 0.01, '2026-12-08-bm-flags-crypto-forward')`, [id, at]);
  await flag("A", "2026-12-10T10:00:00Z"); await flag("B", "2026-12-10T12:00:00Z"); await flag("C", "2026-12-24T12:00:00Z"); await flag("OLD", "2026-12-07T12:00:00Z");
  await sql.query(`insert into bet_results (venue, id, yes) values ('kalshi', 'A', true), ('kalshi', 'B', false)`);
  for (const [s, d] of [["a", "2026-12-28"], ["b", "2026-12-28"], ["a", "2027-01-04"]]) await sql.query(`insert into estimates (kind, subject, slot, made_at, due_at, graded_at, hit, detail) values ('m7-none', $1, $2, $3::timestamptz, $3::timestamptz, null, null, '{}'), ('buys7-accel-list', $1, $2, $3::timestamptz, $3::timestamptz, null, null, '{}')`, [s, d, `${d}T12:00:00Z`]);
  const out = await openTestsCounts(sql, Date.parse("2027-01-07T00:00:00Z")), of = (id: string) => out.entries.find((e) => e.id === id)!;
  assert.deepEqual(of("2026-12-08-bm-flags-crypto-forward"), { id: "2026-12-08-bm-flags-crypto-forward", unit: "flags", units: 3, ready: 2, days: 2, first: "2026-12-10", last: "2026-12-24", perWeek: 0.8 });
  const b = of("2026-12-28-buys7-ten-fastest-forward-60");
  assert.deepEqual([b.units, b.ready, b.days, b.first, b.last, b.perWeek], [2, 0, 2, "2026-12-28", "2027-01-04", 1.4]);
});

test("a table that cannot be read costs its own count only, and time is kept", async () => {
  const real = await migratedDb();
  await real.query(`drop table bet_late`);
  const out = await openTestsCounts(real);
  assert.deepEqual(out.failed.map((f) => f.id), ["2026-12-08-late-favourite-drift-forward"]);
  let t = 0;
  const slow = await openTestsCounts(real, Date.now(), () => (t += 30_000));
  assert.equal(slow.ok, false);
  assert.ok(slow.failed.every((f) => f.why === "no time left"));
  assert.equal(perWeek(7, "2026-12-26", "2027-01-02"), 7);
  assert.equal(perWeek(7, "2027-01-01", "2027-01-02"), null);
  assert.ok(keptSql(MORE_KEPT[0]).startsWith("select count(distinct"));
});
