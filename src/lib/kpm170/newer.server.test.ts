// kpm170 against an in-memory Postgres with every migration: our own coin chance is kept beside the list for a row whose only
// outside figure is old, reaches the page only while its switch is on, and leaves the stored list and its record alone.
import test from "node:test";
import assert from "node:assert/strict";
import { aliasImports, migratedDb } from "../test-pglite.ts";
import type { Sql } from "../db.ts";
import type { BestBetsPart } from "../best-bets.ts";

aliasImports();
const v2 = await import("../kpm156/view2.server.ts");
const { setSwitch } = await import("../kpm156/reading.server.ts");
const one = await import("../kpm164/one.server.ts");
const newer = await import("./newer.server.ts");
const { VERSION } = await import("../kpm158/chance.ts");

/** The next 15:00 UTC, the hour of the day from which the daily record is due, whenever the test runs. */
const DAY = 86400_000, NOW = (Math.floor((Date.now() - 15 * 3600_000) / DAY) + 1) * DAY + 15 * 3600_000;
const ago = (min: number) => new Date(NOW - min * 60_000).toISOString();
const kv = (sql: Sql, key: string, value: unknown) => sql.query(`insert into kv (key, value, at) values ($1, $2::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`, [key, JSON.stringify(value)]);
async function bet(sql: Sql, id: string, event: string, chance: number, readMinAgo: number) {
  await sql.query(
    `insert into bets (venue, id, event_id, event, outcome, category, price, bid, ask, volume_day, volume, closes_at, url, match_key, fee_rate, settles, bid_size, ask_size, change_day, exclusive, seen_at)
     values ('polymarket', $1, $2, $3, 'Yes', 'Crypto', 0.3, 0.29, 0.31, 5000, 5000, $4, '', '', null, 'AP', 300, 300, null, true, $5)`, [id, `E-${id}`, event, new Date(NOW + 5 * DAY).toISOString(), ago(10)]);
  await sql.query(`insert into bet_outside (venue, event_id, read) values ('polymarket', $1, $2::jsonb)`, [`E-${id}`, JSON.stringify({ v: 1, at: ago(1), family: "asset", familyLabel: "Prices", where: [], state: "same", consensus: null, whyNone: null, checked: { crowdMarkets: 0, crowdSources: [], crowdAt: null }, line: "",
    rows: [{ source: "manifold", sourceName: "Manifold", kind: "crowd", relation: "same", why: "", question: "", url: `u/${id}`, asOf: ago(readMinAgo), pairs: [{ outcomeId: id, label: "", theirs: "Yes", chance }], chance: null, note: "", traders: 200 }] })]);
}
const coins = (over: Record<string, unknown> = {}) => ({ at: ago(20), version: VERSION, coins: {}, rows: { "polymarket|old": [0.33, 0.29, 0.37, NOW + 5 * DAY], "polymarket|new": [0.2, 0.1, 0.3, NOW + 5 * DAY] }, waiting: [], missed: 0, counts: {}, ...over });
async function made(kept: unknown | null) {
  const sql = await migratedDb();
  await bet(sql, "old", "Bitcoin above 50,000?", 0.7, 300);
  await bet(sql, "new", "Bitcoin above 60,000?", 0.7, 15);
  if (kept) await kv(sql, "kpm158-coins", kept);
  await setSwitch(sql, v2.VIEW2_SWITCH_KEY, true, NOW);
  await setSwitch(sql, one.ONE_SWITCH_KEY, true, NOW);
  await v2.makeView2(sql, NOW);
  return { sql, stored: (await v2.shownView2(sql, NOW))!, marks: JSON.stringify(await sql.query(`select venue, outcome_id, chance_one, chance_two, bid, ask, sources from outside_view2_marks order by outcome_id`)) };
}
const page = async (sql: Sql, stored: BestBetsPart) => { const p = await one.oneShown(sql, stored, await one.addedOn(sql), {}, NOW); return Object.fromEntries(p.rows.map((r) => [r.leg.id, r.one])); };
const withOwn = await made(coins()), without = await made(null);

test("the list has one row with an old figure and one with a fresh one", () => {
  assert.deepEqual(withOwn.stored.rows.map((r) => [r.leg.id, !!r.noFresh]).sort(), [["new", false], ["old", true]]);
});

test("off, no page sees our own chance; on, only the row with the old figure uses it", async () => {
  const off = await page(withOwn.sql, withOwn.stored);
  assert.deepEqual([off.old?.limit, off.old?.newer], [{ is: "none", why: "old figure" }, undefined]);
  assert.equal((await one.addedOn(withOwn.sql))?.newer, undefined);
  await setSwitch(withOwn.sql, newer.NEWER_SWITCH_KEY, true, NOW);
  const on = await page(withOwn.sql, withOwn.stored);
  await setSwitch(withOwn.sql, newer.NEWER_SWITCH_KEY, false, NOW);
  assert.equal(on.old?.limit.is, "doubt");
  assert.equal(on.old?.newer?.p, 0.33);
  assert.deepEqual(on.new, off.new);
});

test("the stored list and its record are the same with a coin chance held as without", () => {
  assert.notEqual(withOwn.marks, "[]");
  assert.equal(withOwn.marks, without.marks);
  assert.equal(JSON.stringify(withOwn.stored), JSON.stringify(without.stored));
});

test("the counts name the late source, and say what would change, with the switch off", async () => {
  const s = (await one.newerStatus(withOwn.sql, NOW)) as { on: boolean; chancesKept: number; old: unknown; limitsWithout: unknown; limitsWith: unknown };
  assert.deepEqual([s.on, s.chancesKept, s.old, s.limitsWithout, s.limitsWith], [false, 1, { rows: 1, withOwn: 1, bySource: { Manifold: { rows: 1, apart: ["5 hours"] } } }, { "none: old figure": 1 }, { doubt: 1 }]);
  assert.match(String(((await one.newerStatus(await migratedDb(), NOW)) as { note: string }).note), /next half-hourly run/);
});

test("a coin chance over an hour old, or a failed read, gives nothing and stops nothing", async () => {
  await kv(without.sql, "kpm158-coins", coins({ at: ago(70) }));
  assert.deepEqual(await newer.ownForOld(without.sql, without.stored.rows, NOW), {});
  const broken = Object.assign(() => Promise.reject(new Error("no")), { query: () => Promise.reject(new Error("no")) }) as unknown as Sql;
  assert.deepEqual(await newer.ownForOld(broken, without.stored.rows, NOW), {});
});
