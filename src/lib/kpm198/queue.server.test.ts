// kpm198 (register 2027-01-02-kpm198-ask-old-bets-less-often) against an in-memory Postgres and a made-up Kalshi: the SQL says what the
// plain rule says; with the switch off the grading call asks what it asked before; on, old bets wait longer, bets paid out in part are
// set aside by name and nothing is written as their ending. The hour is set by the test. No real request is made.
//   node --experimental-strip-types --test src/lib/kpm198/queue.server.test.ts
import "../../../scripts/no-real-fetch.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import type { Sql } from "../db.ts";
import { aliasImports, migratedDb } from "../test-pglite.ts";
import { dueSql, isDue, todayHours, waitHours, waitSql, WAITS, WAITS_SWITCH, type Said } from "./waits.ts";

aliasImports();
const guard = await import("../bets-guard.ts"), { gradeBets } = await import("../bets.server.ts"), { setWaits, waitsStatus } = await import("./queue.server.ts"), { waitingSql } = await import("../bets-health.server.ts"), { readBacklog } = await import("../audit13/grading-backlog.server.ts");
const HOUR = 3_600_000, iso = (t: number) => new Date(t).toISOString();
/** Yesterday at this hour, UTC: every now() in the SQL reads it. */
const at = (hour: number) => { const d = new Date(Date.now() - 24 * HOUR); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), hour); };
const still = (sql: Sql, now: number): Sql => new Proxy(sql, { get: (t, k) => (k === "query" ? (text: string, args?: unknown[]) => t.query(text.replaceAll("now()", `timestamptz '${iso(now)}'`), args) : Reflect.get(t, k)) });

test("the SQL and the plain rule agree, at five hours of the day, with the switch off and on", async () => {
  const sql = await migratedDb(), today = guard.recheckSql("c.verdict", "c.closes_at");
  const ages = [3, 20, 30, 71, 73, 167, 169, 400, 28.5 * 24, 30 * 24, 31.5 * 24, 2879, 2885, 2990], agos = [0.4, 0.9, 1.1, 1.9, 2.1, 2.9, 3.1, 5.9, 6.1, 25, 167, 169], saids: Said[] = ["pending", "missing", "part", "open", "failed"];
  for (const on of [false, true]) {
    await setWaits(sql, on);
    for (const hour of [0, 9, 20, 21, 23]) {
      const now = at(hour), grid = saids.flatMap((said) => ages.flatMap((age) => agos.map((ago) => ({ said, age, ago }))));
      const rows = (await still(sql, now).query(
        `select c.i, extract(epoch from ${waitSql("c", "c.marked", today)}) / 3600 as wait, ${dueSql("c", "c.marked", today, "c.month")} as due
           from (select i, verdict, asked_at, case when i % 2 = 0 or verdict = 'part' then marked end as closes_at, marked, marked between now() - interval '31 days' and now() - interval '29 days' as month
                 from jsonb_to_recordset($1::jsonb) as x(i int, verdict text, asked_at timestamptz, marked timestamptz)) c order by c.i`,
        [JSON.stringify(grid.map((g, i) => ({ i, verdict: g.said, asked_at: iso(now - g.ago * HOUR), marked: iso(now - g.age * HOUR) })))])) as unknown as Array<{ i: number; wait: unknown; due: boolean }>;
      rows.forEach((r, i) => {
        const { said, age, ago } = grid[i], what = JSON.stringify({ ...grid[i], on, hour, i });
        // Without the exchange's own close an open market waits six hours, as before.
        const older = said === "open" && i % 2 ? 6 : todayHours(said, age);
        if (said === "part" && !on) return;
        assert.equal(Number(r.wait), on && said !== "open" ? waitHours(said, age) : older, what);
        if (said !== "open") assert.equal(r.due, on ? isDue(said, age, ago, hour) : ago >= older, what);
      });
    }
  }
});

/** Eight closed bets at noon; `said` is what Kalshi answered before. */
async function world(on: boolean, hour = 12) {
  guard.forgetTurns(); guard.forgetRefusals();
  const sql = await migratedDb(), now = at(hour), fixed = still(sql, now);
  const bet = async (id: string, age: number, said: string | null, ago = 2, asks = 3) => {
    await sql.query(`insert into bet_marks (venue, id, day, price, bid, ask, category, closes_at) values ('kalshi', $1, $2::date, 0.5, 0.49, 0.51, 'Sports', $3)`, [id, iso(now - (age + 24) * HOUR), iso(now - age * HOUR)]);
    if (said) await sql.query(`insert into bet_grade_checks (venue, id, asked_at, verdict, closes_at, asks) values ('kalshi', $1, $2, $3, $4, $5)`, [id, iso(now - ago * HOUR), said, said === "missing" ? null : iso(now - age * HOUR), asks]);
  };
  await bet("NEW", 5, null); await bet("YOUNG", 20, "pending"); await bet("OLD", 300, "pending"); await bet("OLD-LONG", 300, "pending", 6.5); await bet("OLD-PART", 300, "pending", 7);
  await bet("NEW-PART", 6, null); await bet("GONE", 300, "missing", 2, 40); await bet("MONTH", 30 * 24, "pending");
  if (on) await setWaits(sql, true);
  const sent: string[] = [], real = globalThis.fetch;
  const ask = async (then = fixed) => {
    sent.length = 0;
    globalThis.fetch = (async (input: unknown) => {
      const names = new URL(String(input)).searchParams.get("tickers")?.split(",") ?? [];
      sent.push(...names);
      return Response.json({ markets: names.filter((n) => n !== "GONE").map((ticker) => ({ ticker, status: ticker.endsWith("PART") ? "finalized" : "closed", result: ticker.endsWith("PART") ? "scalar" : "" })) });
    }) as typeof fetch;
    try { return await gradeBets(then, Date.now() + 60_000); } finally { globalThis.fetch = real; }
  };
  return { sql, now, fixed, sent, ask, said: async () => Object.fromEntries(((await sql.query(`select id, verdict from bet_grade_checks order by id`)) as unknown as Array<{ id: string; verdict: string }>).map((r) => [r.id, r.verdict])) };
}

test("off: every bet is asked after an hour, as before; on: old ones wait, and a bet paid out in part is set aside without an ending", async () => {
  const off = await world(false);
  await off.ask();
  assert.deepEqual([...off.sent].sort(), ["GONE", "MONTH", "NEW", "NEW-PART", "OLD", "OLD-LONG", "OLD-PART", "YOUNG"]);
  assert.deepEqual([(await off.said())["OLD-PART"], (await off.said())["NEW-PART"]], ["pending", "pending"]);
  const on = await world(true);
  await on.ask();
  assert.deepEqual([...on.sent].sort(), ["MONTH", "NEW", "NEW-PART", "OLD-LONG", "OLD-PART", "YOUNG"]);
  const said = await on.said();
  assert.deepEqual([said["OLD-PART"], said["NEW-PART"], said.YOUNG, said.GONE], ["part", "part", "pending", "missing"]);
  assert.deepEqual(await on.sql.query(`select * from bet_results`), [], "nothing is written as an ending");
  // Ten hours on, past midnight: the two set aside are not asked about.
  await on.ask(still(on.sql, on.now + 12.5 * HOUR));
  assert.deepEqual([...on.sent].sort(), ["GONE", "MONTH", "NEW", "OLD", "OLD-LONG", "YOUNG"]);
  // In the evening the older waits hold.
  const evening = await world(true, 22);
  await evening.ask();
  assert.deepEqual([...evening.sent].sort(), [...["GONE", "MONTH", "NEW", "NEW-PART", "OLD", "OLD-LONG", "OLD-PART", "YOUNG"]].sort());
});

test("health and the backlog route hold no wait against us that the rule allows, and name the set-aside apart", async () => {
  const w = await world(true);
  await w.ask();
  const later = still(w.sql, w.now + 4 * HOUR), health = ((await later.query(waitingSql())) as unknown as Array<Record<string, unknown>>).find((r) => r.venue === "kalshi")!;
  // Four hours on, those asked each hour are late and say so; the old ones are within their six hours and the two set aside within their week.
  assert.deepEqual([Number(health.n), Number(health.in_part)], [8, 2]);
  const b = await readBacklog(later);
  assert.equal(b.counts[0]?.health?.agrees, true, JSON.stringify(b.counts));
  assert.ok(!b.rows.some((r) => ["OLD-LONG", "OLD-PART", "NEW-PART"].includes(r.id)), JSON.stringify(b.rows.map((r) => r.id)));
});

test("the status gives counts and the set-aside names, and switching off gives the older word back", async () => {
  const w = await world(true);
  await w.ask();
  const s = await waitsStatus(still(w.sql, w.now + HOUR / 2)), k = s.queue.kalshi;
  assert.deepEqual([s.on, k.waiting, k.setAside], [true, 8, { paidInPart: ["NEW-PART", "OLD-PART"], notReturned: ["GONE"] }]);
  assert.deepEqual(Object.fromEntries(Object.entries(k.bySaid).map(([a, x]) => [a, x.bets])), { "closed, not settled": 5, "paid out in part": 2, "no longer returned": 1 });
  assert.deepEqual(k.byKind, { Sports: { "closed, not settled": 5, "paid out in part": 2, "no longer returned": 1 } });
  assert.deepEqual(s.lastCall!.kalshiStatesOfBetsNotSettled, { closed: 4, "paid out in part": 2 });
  assert.deepEqual(Object.values(s.days)[0].kalshi, { calls: 1, asked: 6, again: 4, requests: 1, roomy: 1 });
  assert.ok(!/"(yes|no|void|result)"/.test(JSON.stringify(s)));
  await setWaits(w.sql, false);
  assert.equal((await w.said())["OLD-PART"], "pending");
  assert.equal(WAITS_SWITCH.startsWith("kpm198"), true);
  assert.equal(WAITS.old, 6);
});

test("a bet paid out in part is written as void when it passes 120 days, as before", async () => {
  const sql = await migratedDb(), now = at(12), real = globalThis.fetch, close = iso(now - 120.1 * 24 * HOUR);
  await sql.query(`insert into bet_marks (venue, id, day, price, bid, ask, closes_at) values ('kalshi', 'P', $1::date, 0.5, 0.49, 0.51, $2)`, [iso(now - 121 * 24 * HOUR), close]);
  await sql.query(`insert into bet_grade_checks (venue, id, asked_at, verdict, closes_at, asks) values ('kalshi', 'P', $1, 'part', $2, 30)`, [iso(now - 48 * HOUR), close]);
  await setWaits(sql, true);
  globalThis.fetch = (async () => Response.json({ markets: [{ ticker: "P", status: "finalized", result: "scalar", close_time: close }] })) as typeof fetch;
  guard.forgetTurns(); guard.forgetRefusals();
  try { await gradeBets(still(sql, now), Date.now() + 60_000); } finally { globalThis.fetch = real; }
  assert.deepEqual((await sql.query(`select id, yes, reason from bet_results`)).map((r) => ({ ...(r as object) })), [{ id: "P", yes: null, reason: "ceiling" }]);
});
