// weak46: buys14's gate and the formula version, on made-up rows in an in-memory Postgres. A recorded pass is given by
// hand; the site's own list holds none. No network.
import { aliasImports, migratedDb } from "../test-pglite.ts";
import test from "node:test";
import assert from "node:assert/strict";
import type { Sql } from "../db.ts";
import { store, type Row } from "../algo11/made-up.ts";
import { ownFees } from "../bp13/own-fees.ts";

aliasImports();
const { ownBuys, ownStates } = await import("../buys14/own-buy.server.ts");

const H = 3600_000, DAY = 24 * H, NOW = Date.parse("2027-04-05T01:00:00Z"), ID = ownFees.weatherId, V = "wx-ours-v1";
const LOOK = { checkpoint: 0, date: "2027-03-31", rows: 1600, z: 6, otherBarsOk: true }, LOOKS = { [ID]: [LOOK] };
const RUN = { Weather: V, Props: "props-ours-v1" };
const iso = (t: number) => new Date(t).toISOString();
const row = (subject: string, madeAt: number, dueAt: number, oursV: string | null, hit: boolean | null = null, kind = "crowd"): Row => ({
  kind, subject, slot: iso(madeAt), made_at: iso(madeAt), due_at: iso(dueAt), quoted: 0.39, hit,
  detail: { group: kind === "crowd" ? "Weather" : "Weather more", ours: 0.6, bid: 0.38, ask: 0.4, feesV: ownFees.version, feesSide: "yes", feesCost: 0.4168, ...(oursV ? { oursV } : {}) },
});
const T0 = Date.parse("2027-01-05T15:00:00Z");
/** The test's rows: one from before versions were stored, then named ones of both kinds. */
const TEST = [row("OLD", T0 - 5 * DAY, T0 - 4 * DAY, null, true), row("X1", T0, T0 + DAY, V, true), row("X2", T0 + DAY, T0 + 2 * DAY, V, false, "wx-more")];
const OPEN = [row("LIVE", NOW - 2 * H, NOW + DAY, V)];
async function db(rows: Row[]): Promise<Sql> {
  const sql = await migratedDb();
  const cell = { rows: 1600, dueDays: 80, meanD: 0.03, t: 6, z: 6, halves: [0.02, 0.04], barsOk: true };
  await sql`insert into kv (key, value, at) values (${`algo7-look:${ID}:0`}, ${JSON.stringify({ registerId: ID, checkpoint: 0, date: LOOK.date, readAt: "x", cell })}::jsonb, now())`;
  await store(sql, rows);
  return sql;
}
const state = async (sql: Sql, running = RUN) => (await ownStates(sql, NOW, LOOKS, running)).find((s) => s.group === "Weather")!;

test("a pass opens the group for the version its rows name, and shuts it for any other", async () => {
  const sql = await db([...TEST, ...OPEN]);
  const on = await state(sql);
  assert.deepEqual([on.open, on.version], [true, V]);
  assert.deepEqual([...(await ownBuys(sql, NOW, LOOKS, RUN))!.rows.keys()], ["LIVE"]);
  const off = await state(sql, { ...RUN, Weather: "wx-ours-v2" });
  assert.deepEqual([off.open, off.why, off.version], [false, "its test passed with wx-ours-v1 and the site now runs wx-ours-v2", V]);
  assert.equal(await ownBuys(sql, NOW, LOOKS, { ...RUN, Weather: "wx-ours-v2" }), null);
});

test("rows of two versions, of none, or bare ones after a named one: shut, with the reason", async () => {
  for (const [rows, why] of [
    [[...TEST, row("X3", T0 + 3 * DAY, T0 + 4 * DAY, "wx-ours-v2", true)], /more than one version/],
    [[TEST[0]], /no row of its test names/],
    [[...TEST, row("X3", T0 + 3 * DAY, T0 + 4 * DAY, null, true)], /names no version although/],
  ] as Array<[Row[], RegExp]>) {
    const s = await state(await db([...rows, ...OPEN]));
    assert.equal(s.open, false);
    assert.match(s.why, why);
  }
  // A row due after the look was not the test's: it does not count against the version.
  assert.equal((await state(await db([...TEST, ...OPEN, row("LATER", NOW - 3 * DAY, NOW - 2 * DAY, "wx-ours-v2", true)]))).open, true);
});

test("one contract: first flagged by another version, by none, or lately by another: no call", async () => {
  const sql = await db([...TEST, ...OPEN,
    row("A", NOW - 20 * H, NOW + DAY, "wx-ours-v0"), row("A", NOW - 2 * H, NOW + DAY, V),
    row("B", NOW - 20 * H, NOW + DAY, null), row("B", NOW - 2 * H, NOW + DAY, V),
    row("C", NOW - 20 * H, NOW + DAY, V), row("C", NOW - 2 * H, NOW + DAY, "wx-ours-v0")]);
  const { rows } = (await ownBuys(sql, NOW, LOOKS, RUN))!;
  assert.deepEqual([...rows.keys()].sort(), ["C", "LIVE"]);
  assert.equal(rows.get("C")!.lastSide, null, "own-buy.ts ownEdge needs the newest row to flag the same side");
});
