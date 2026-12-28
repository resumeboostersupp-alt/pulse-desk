// buys14: from the store to the board, on made-up rows in an in-memory Postgres. No network. The looks are given to the
// functions by hand here; the site itself reads only the committed list (own-buy.test.ts checks its callers).
import { aliasImports, migratedDb } from "../test-pglite.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import type { Sql } from "../db.ts";
import { spied, store, type Row } from "../algo11/made-up.ts";
import type { Look } from "../bp7/sequential.ts";
import { ownFees } from "../bp13/own-fees.ts";
import { oursVersion } from "../weak46/ours-version.ts";

aliasImports();
const { closeKey, keepOwnClose, ownBuys, ownStates } = await import("./own-buy.server.ts");
const { boardVerdicts, marketBoard, recordVerdicts, displayBoard } = await import("../bets-board.server.ts");
const { verdictContext } = await import("../bet-verdict.server.ts");

const H = 3600_000, DAY = 24 * H, ID = ownFees.propsId;
// The board's own clock runs on the machine's time, so its rows are placed around now; the pass is a fixed made-up day.
const NOW = Math.max(Date.now(), Date.parse("2027-02-20T12:00:00Z"));
const iso = (t: number) => new Date(t).toISOString();
const PASS: Look = { checkpoint: 0, date: "2027-02-17", rows: 600, z: 6, otherBarsOk: true };
const LOOKS = { [ID]: [PASS] };
const CELL = { rows: 600, dueDays: 25, meanD: 0.03, t: 6, z: 6, halves: [0.02, 0.04], barsOk: true };
const keep = (sql: Sql, key: string, v: unknown) => sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(v)}::jsonb, now()) on conflict (key) do update set value = excluded.value`;
/** The kept first reading, and one of the test's own rows: it names the formula the test passed with (weak46). */
const keepLook = async (sql: Sql, cell: object = CELL) => {
  const due = Date.parse("2027-02-10T03:00:00Z");
  if (!(await sql`select 1 from estimates where subject = 'TESTED'`).length) await store(sql, [row("TESTED", due - 20 * H, due, {}, true)]);
  return keepReading(sql, cell);
};
const keepReading = (sql: Sql, cell: object) => keep(sql, `algo7-look:${ID}:0`, { registerId: ID, checkpoint: 0, date: PASS.date, readAt: "x", cell });

const T = "KXNFLREC-NOW-KCKELCE87-5";
const row = (subject: string, madeAt: number, dueAt: number, more: Record<string, unknown> = {}, hit: boolean | null = null): Row => ({
  kind: "crowd", subject, slot: iso(madeAt), made_at: iso(madeAt), due_at: iso(dueAt), quoted: 0.39, hit,
  detail: { group: "Props", ours: 0.6, bid: 0.38, ask: 0.4, feesV: "own-fees-v1", oursV: oursVersion("Props"), feesSide: "yes", feesCost: 0.4168, kickoffAt: iso(dueAt - 4 * H), ...more },
});
/** Settled bets due on `days` days after the pass, `each` a day, `wins` of ten won. */
const settled = (days: number, each: number, wins: number) => Array.from({ length: days * each }, (_, i) => {
  const due = Date.parse("2027-02-18T03:00:00Z") + Math.floor(i / each) * DAY;
  return row(`KXNFLREC-OLD-${i}`, due - 20 * H, due, {}, (i * 7) % 10 < wins);
});
const bet = (sql: Sql, id: string, seenMinutes: number, at: number, bid: number | null = 0.38) => sql.query(
  `insert into bets (venue, id, event_id, event, outcome, category, price, bid, ask, bid_size, ask_size, volume_day, closes_at, url, exclusive, seen_at, match_key, fee_rate)
   values ('kalshi', $1, $1, 'Player receptions?', '5+', 'Sports', 0.39, $4, 0.4, 500, 500, 900, $2::timestamptz, '', false, $3::timestamptz, '', 0.07)`, [id, iso(at + 8 * H), iso(at - seenMinutes * 60_000), bid]);
const state = async (sql: Sql, now: number, looks: Parameters<typeof ownStates>[2] = LOOKS) => (await ownStates(sql, now, looks)).find((s) => s.group === "Props")!;

test("today: with no recorded pass not one statement is sent, whatever the store holds", async () => {
  const sql = await migratedDb(), { spy, asked } = spied(sql);
  await keepLook(sql);
  await keep(sql, "own-buy", { open: true });
  await store(sql, [row(T, NOW - H, NOW + 8 * H)]);
  const at = Date.parse("2027-02-20T12:00:00Z");
  assert.equal(await ownBuys(spy, Date.parse("2027-02-16T23:00:00Z")), null, "the committed list, on any day before the first look");
  assert.equal(await ownBuys(spy, at, {}), null, "a kept first reading alone opens nothing");
  assert.equal(await ownBuys(spy, at, { [ID]: [{ ...PASS, z: 0.4 }] }), null, "a failed look");
  assert.equal(await ownBuys(spy, at, { [ID]: [{ ...PASS, rows: 200 }] }), null, "too few");
  assert.deepEqual(await keepOwnClose(spy, at, {}), []);
  assert.deepEqual((await ownStates(spy, at, {})).map((s) => [s.group, s.open, s.why]), [["Props", false, "no look recorded"], ["Weather", false, "no look recorded"]]);
  assert.equal(asked.length, 0);
});

test("a recorded pass alone opens nothing: the store's first reading must be there and agree", async () => {
  const sql = await migratedDb(), at = Date.parse("2027-02-20T12:00:00Z");
  await store(sql, [row(T, at - H, at + 8 * H)]);
  assert.match((await state(sql, at)).why, /missing or does not agree/);
  await keepLook(sql, { ...CELL, z: 5 });
  assert.equal(await ownBuys(sql, at, LOOKS), null);
  await keepLook(sql);
  const got = (await ownBuys(sql, at, LOOKS))!;
  assert.deepEqual([Object.keys(got.groups), [...got.rows.keys()]], [["Props"], [T]]);
  assert.match(got.groups.Props!.record, /^tested: passed on 2027-02-17: \+3¢ a share after fees, give or take 0\.5¢ \(600 bets, 25 days\); none graded since$/);
  const broken = Object.assign(() => { throw new Error("down"); }, { query: () => { throw new Error("down"); } }) as unknown as Sql;
  assert.match((await state(broken, at)).why, /could not be read: down/);
});

test("the stored rows: the first flagged row and the newest row, open contracts of the group only", async () => {
  const sql = await migratedDb(), at = Date.parse("2027-02-20T12:00:00Z"), due = at + 8 * H;
  await keepLook(sql);
  await store(sql, [
    row("A", at - 30 * H, due, { feesSide: undefined, ours: 0.41 }), row("A", at - 20 * H, due, { ours: 0.55, ask: 0.41 }), row("A", at - 2 * H, due, { ours: 0.58, ask: 0.44 }),
    row("B", at - 20 * H, due), row("B", at - 2 * H, due, { feesSide: undefined, ours: 0.42 }),
    row("C", at - 20 * H, due, { feesSide: undefined }), row("D", at - 20 * H, at - H), row("E", at - 20 * H, due, { feesV: "own-fees-v2" }), row("F", at - 20 * H, due, { group: "Weather" }), row("G", at + H, due),
  ]);
  const { rows } = (await ownBuys(sql, at, LOOKS))!;
  assert.deepEqual([...rows.keys()].sort(), ["A", "B"]);
  assert.deepEqual([rows.get("A")!.firstAt, rows.get("A")!.paid, rows.get("A")!.ours, rows.get("A")!.lastSide], [at - 20 * H, 0.41, 0.58, "yes"]);
  assert.equal(rows.get("B")!.lastSide, null);
});

test("passed, then lost: it closes, a job keeps the close, and later wins do not open it", async () => {
  const sql = await migratedDb();
  await keepLook(sql);
  const good = await migratedDb();
  await keepLook(good);
  await store(good, settled(12, 20, 6));
  const at = Date.parse("2027-03-05T12:00:00Z");
  const fine = await state(good, at);
  assert.deepEqual([fine.open, fine.since!.graded], [true, 240]);
  assert.deepEqual(await keepOwnClose(good, at, LOOKS), []);

  await store(sql, settled(12, 20, 1));
  const shut = await state(sql, at);
  assert.deepEqual([shut.open, shut.closed!.by, shut.closed!.on], [false, "running loss", "2027-02-27"]);
  assert.equal(await ownBuys(sql, at, LOOKS), null);
  assert.equal((await keepOwnClose(sql, at, LOOKS)).length, 1);
  assert.equal((await keepOwnClose(sql, at, LOOKS)).length, 0, "kept once");
  await sql`update estimates set hit = true`;
  const after = await state(sql, at);
  assert.deepEqual([after.open, after.closed!.on], [false, "2027-02-27"], "the kept close stands");
  assert.equal((await sql<{ n: number }>`select count(*)::int as n from kv where key = ${closeKey("Props")}`)[0].n, 1);
});

test("the board: unchanged while shut; once open, one BUY where every condition holds and none on a stale or one-sided quote", async () => {
  const sql = await migratedDb(), now = NOW;
  await keepLook(sql);
  for (const [id, seen, bid] of [[T, 5, 0.38], ["STALE", 40, 0.38], ["ONESIDE", 5, null], ["NOROW", 5, 0.38]] as const) await bet(sql, id, seen, now, bid);
  await store(sql, [T, "STALE", "ONESIDE"].map((id) => row(id, now - 2 * H, now + 8 * H)));
  const s = await displayBoard(sql, now), ctx = await verdictContext(sql, now);
  assert.equal(ctx.own, null, "the committed list holds no look");
  assert.equal(boardVerdicts(s, ctx, now), recordVerdicts(s, ctx, now), "the very same answer as before");
  const shut = await marketBoard(sql, { venue: "kalshi" }, now);
  assert.deepEqual([shut.bets!.total, "own" in shut], [0, false]);

  const open = { ...ctx, own: await ownBuys(sql, now, LOOKS) }, v = boardVerdicts(s, open, now);
  assert.ok(open.own);
  assert.deepEqual(s.rows.map((r) => [r.id, v.get(`kalshi|${r.id}`)?.call]).sort(), [[T, "BUY YES"], ["NOROW", "NO BET"], ["ONESIDE", "NO BET"], ["STALE", "NO BET"]].sort());
  const b = v.get(`kalshi|${T}`)!;
  assert.deepEqual([b.kind, b.proven, b.fill?.fills], ["own", true, true]);
  assert.match(b.record, /give or take/);
  assert.equal(recordVerdicts(s, open, now).get(`kalshi|${T}`)!.call, "NO BET", "the registered records never read it");
});
