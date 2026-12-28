// algo14: the read-only check on made-up stored values. In-memory Postgres, no network.
import { aliasImports, migratedDb } from "../test-pglite.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Sql } from "../db.ts";

aliasImports();
const { algo14Check, BULLETINS, KEPT_ANSWERS } = await import("./check.server.ts");
globalThis.fetch = (async (input: unknown) => {
  throw new Error(`no network in this test (asked ${String(input)})`);
}) as typeof fetch;

const put = (sql: Sql, key: string, value: unknown) => sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now())`;
const t = (kind: "high" | "low", date: string, validAt: string, p50: number) => ({ kind, date, p10: p50 - 2, p50, p90: p50 + 2, mean: p50, sd: 1, validAt });
const copy = (id: string, cycle: string, temps: unknown[]) => ({ at: Date.parse(cycle), data: { rows: [{ id, cycle, temps, offset: 1, file: "f" }], fetchedAt: Date.parse(cycle) + 5_400_000 } });

test("each copy says which days it begins with, and an empty store answers without a guess", async () => {
  const sql = await migratedDb();
  const none = await algo14Check(sql);
  assert.deepEqual([none.bulletins.board.stations, none.bulletins.board.readAt, none.kept.map((k) => k.exists)], [[], null, [false, false, false, false]]);
  const low = t("low", "2026-12-29", "2026-12-29T12:00:00.000Z", 30), next = t("high", "2026-12-29", "2026-12-30T00:00:00.000Z", 41);
  await put(sql, BULLETINS.board, copy("KBOS", "2026-12-28T13:00:00.000Z", [low, next, low, next]));
  await put(sql, BULLETINS.research, copy("KAUS", "2026-12-28T07:00:00.000Z", [t("high", "2026-12-28", "2026-12-29T00:00:00.000Z", 70), low]));
  const c = await algo14Check(sql);
  assert.deepEqual(c.bulletins.board.stations, [{ id: "KBOS", cycle: "2026-12-28T13:00:00.000Z", readAt: "2026-12-28T14:30:00.000Z", first: [low, next, low].map(({ kind, date, validAt, p50 }) => ({ kind, date, validAt, p50 })) }]);
  assert.deepEqual(c.bulletins.research.stations[0].first[0], { kind: "high", date: "2026-12-28", validAt: "2026-12-29T00:00:00.000Z", p50: 70 });
});

test("a kept answer shows that it exists, its date and its units, and never anything of its result", async () => {
  const sql = await migratedDb();
  const secret = { verdict: "SECRET-WORD", mean: 987.654, meanCents: 987.654, hitRate: 0.987654, t: 98.7654, p: 0.00987654 };
  await put(sql, "sec-history-results", { registerId: "x", judgedAt: "2027-01-05T00:00:00Z", coverage: { companies: 1000, from: "2022-01-31", to: "2026-11-30", ...secret }, rules: [secret], ...secret });
  await put(sql, "bets13-maker-verdict", { at: "2027-02-01T00:00:00Z", state: "SECRET-WORD", why: "SECRET-WORD", orders: { written: 1200 }, through: secret, filledThrough: 987654 });
  await put(sql, "weak1-fast-entry-history", { scoredAt: "2026-12-23T13:01:07.976Z", scored: { units: 4013, cells: [secret], ...secret } });
  const c = await algo14Check(sql);
  assert.deepEqual(c.kept, [
    { key: "sec-history-results", exists: true, at: "2027-01-05T00:00:00Z", units: null, coverage: { companies: 1000, from: "2022-01-31", to: "2026-11-30" } },
    { key: "bets13-maker-verdict", exists: true, at: "2027-02-01T00:00:00Z", units: 1200, coverage: null },
    { key: "weak1-fast-entry-history", exists: true, at: "2026-12-23T13:01:07.976Z", units: 4013, coverage: null },
    { key: "weak2-maker-entry-history", exists: false, at: null, units: null, coverage: null },
  ]);
  assert.doesNotMatch(JSON.stringify(c), /SECRET|987|98\.7/);
  assert.deepEqual(c.kept.map((k) => k.key), [...KEPT_ANSWERS]);
});

test("the check writes nothing and its route runs only inside the database window", async () => {
  const sql = await migratedDb();
  const said: string[] = [];
  const spy = Object.assign((s: TemplateStringsArray, ...v: unknown[]) => (said.push(s.join("?")), (sql as unknown as (s: TemplateStringsArray, ...v: unknown[]) => unknown)(s, ...v)), { query: (q: string, v?: unknown[]) => (said.push(q), sql.query(q, v)) }) as unknown as Sql;
  await algo14Check(spy);
  assert.equal(said.length, 2);
  for (const q of said) {
    assert.match(q.trim(), /^select /);
    assert.doesNotMatch(q, /\b(insert|update|delete)\b/i);
  }
  const src = readFileSync(new URL("../../routes/api/jobs.ts", import.meta.url), "utf8"), i = src.indexOf('modeArg === "algo14-check"');
  assert.ok(i > 0 && src.slice(i, i + 400).includes("tickWindowOpen(new Date())"));
});
