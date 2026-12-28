// models11 (prediction models round 11 of 50, 2026-12-28): an idle turn of the props gate freezer is given back, and the
// round's entries say what they said before their figures. In-memory Postgres, no network. The freezer itself imports
// through "@/" paths, so its wiring is read as text and the two SQL statements are run for real.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { Sql } from "../db.ts";
import { closeAfter } from "../test-pglite.ts";
import { noteState } from "../collector-budget.ts";
import { kalshiWaitReason, partialNote } from "../kalshi-grade-pace.ts";
import { causeOf } from "../weak5/grader-causes.ts";
import { gateWaitNote, giveTurnBack } from "./gate-turn.ts";

const src = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
const code = (p: string) => src(p).replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

async function memoryKv(): Promise<Sql> {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = closeAfter(new PGlite());
  await pg.exec("create table kv (key text primary key, value jsonb, at timestamptz default now());");
  const sql = (async () => []) as unknown as Sql;
  sql.query = async <T,>(text: string, params: unknown[] = []) => (await pg.query<T>(text, params)).rows;
  return sql;
}
/** The claim as the collector writes it (ledger.server.ts), run for real: true when the step gets its turn. */
const CLAIM = /insert into kv \(key, value, at\) values \('props-gate-turn'[^`]*returning key/.exec(src("../ledger.server.ts"))?.[0] ?? "";
const claim = async (sql: Sql) => (await sql.query(CLAIM)).length > 0;
const pass = (sql: Sql, minutes: number) => sql.query(`update kv set at = at - interval '${minutes} minutes' where key = 'props-gate-turn'`);

test("a turn given back is due again after 30 minutes and not before; a spent turn still waits six hours", async () => {
  assert.ok(CLAIM, "the collector's claim statement was found");
  const sql = await memoryKv();
  assert.equal(await giveTurnBack(sql), false, "no marker yet: nothing to give back");
  assert.equal(await claim(sql), true);
  assert.equal(await claim(sql), false);
  await pass(sql, 359);
  assert.equal(await claim(sql), false, "a spent turn waits its six hours");
  await pass(sql, 2);
  assert.equal(await claim(sql), true);
  assert.equal(await giveTurnBack(sql), true);
  assert.equal(await claim(sql), false, "never asked again inside the 15-minute cool-off");
  await pass(sql, 28);
  assert.equal(await claim(sql), false);
  await pass(sql, 3);
  assert.equal(await claim(sql), true, "due again half an hour later");
  await pass(sql, 60);
  assert.equal(await claim(sql), false, "and that turn is a full one");
});

test("a store that fails keeps the old behaviour", async () => {
  const sql = (async () => []) as unknown as Sql;
  sql.query = async () => { throw new Error("store down"); };
  assert.equal(await giveTurnBack(sql), false);
});

test("the note stays a wait (never a fault), and a part-read run says what it froze", () => {
  const p = partialNote("props-gate", 0, kalshiWaitReason(new Error("Kalshi is cooling off after a refusal"))!);
  const idle = gateWaitNote(p, 0, 0, true);
  assert.equal(idle, "props-gate partial: Kalshi is cooling off, the rest wait for the next run (nothing read; its turn comes again in 30 minutes)");
  assert.equal(gateWaitNote(p, 0, 0, false), "props-gate partial: Kalshi is cooling off, the rest wait for the next run");
  const part = gateWaitNote(p, 7, 31, false);
  assert.match(part, /^props-gate 7 units frozen, 31 candles read; partial: Kalshi is cooling off/);
  for (const n of [idle, part, `${idle} (0.1 s)`]) {
    assert.equal(noteState(n), "degraded");
    assert.equal(causeOf(n), "wait");
  }
});

test("wiring: only a run that read no candle gives its turn back, and only on Kalshi's own wait", () => {
  const s = code("../props-gate.server.ts");
  assert.match(s, /if \(wait\) \{[\s\S]*?gateWaitNote\(partialNote\("props-gate", 0, wait\), units, candles, candles === 0 && \(await giveTurnBack\(sql\)\)\)/);
  assert.equal(s.match(/giveTurnBack\(/g)?.length, 1);
  assert.match(s, /let candles = 0;\s*let units = 0;\s*try \{/, "the counts are the run's own");
});

test("the round's tests are entered with an expected answer, and the two scored ones did not pass", async () => {
  const entries = JSON.parse(src("../../../research/register.json")).entries as Array<{ id: string; expected?: string }>;
  const { verdictFor } = await import("../test-ledger.ts");
  const want = { "role-coverage-read": "descriptive record", "thin-history-bias-read": "descriptive record", "previous-season-2024-read": "did not pass", "props-role-change-history": "did not pass" };
  for (const [k, v] of Object.entries(want)) {
    const e = entries.find((x) => x.id === `2026-12-28-models11-${k}`);
    assert.match(e?.expected ?? "", /^EXPECTED ANSWER, written first/);
    assert.equal((await verdictFor(e!.id, entries as never)).verdict, v);
  }
});
