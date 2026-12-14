// backlog stage C (2026-12-14): the congress lean record's two collector steps against PGlite with every migration.
import assert from "node:assert/strict";
import { test } from "node:test";
import { migratedDb } from "./test-pglite.ts";
import { collectLeanRecord, gradeLeanRecord, readLeanTally } from "./congress-lean-forward.server.ts";
import { KIND } from "./congress-lean-forward.ts";
import type { LeanTrade } from "./congress-lean.ts";

const trade = (member: string, ticker: string, tx: string, disclosed: string): LeanTrade => ({ member, name: member, party: "D", ticker, tx, disclosed, lagDays: 5, amountLo: 15001, amountHi: 50000, who: "own", overlap: false });

test("congress lean record: one week written once, entered and graded from stored closes only", async () => {
  const sql = await migratedDb();
  const rows = [trade("m1", "AAA", "buy", "2026-12-10"), trade("m2", "AAA", "buy", "2026-12-11"), trade("m3", "AAA", "buy", "2026-12-11"), trade("m1", "ZZZ", "sell", "2026-12-09")];
  const now = new Date("2026-12-14T15:00:00Z"); // Monday, New York
  assert.match(await collectLeanRecord(sql, { now, rows: async () => rows }), /week of 2026-12-14 written on 2026-12-14/);
  assert.match(await collectLeanRecord(sql, { now: new Date("2026-12-16T15:00:00Z"), rows: async () => [] }), /already written/);
  const [rec] = await sql<{ n: number }>`select count(*)::int as n from estimates where kind = ${KIND}`;
  assert.equal(rec.n, 1);
  // Closes: the scan's rows for AAA, ZZZ and SPY from 2026-12-15 on, flat but AAA +10% at the 21-session exit.
  const days: string[] = [];
  for (let d = new Date("2026-12-15T00:00:00Z"); days.length < 140; d = new Date(d.getTime() + 86400_000)) {
    const s = d.toISOString().slice(0, 10);
    const { isSession } = await import("./nyse-calendar.ts");
    if (isSession(s)) days.push(s);
  }
  for (const [i, day] of days.entries())
    for (const [sym, c] of [["AAA", i >= 21 ? 11 : 10], ["ZZZ", 50], ["SPY", 600]] as const)
      await sql`insert into screen_days (symbol, day, close, ret1, ret5, ret20, z, surge, plunge, high63, low63) values (${sym}, ${day}::date, ${c}, 0, 0, 0, null, false, false, false, false)`;
  const late = new Date(`${days[139]}T23:00:00Z`);
  assert.match(await gradeLeanRecord(sql, { now: late }), /1 weeks entered, 3 horizon exits written, 1 weeks closed/);
  const t = (await readLeanTally(sql))!;
  assert.equal(t.written, 1);
  assert.equal(t.entered, 2);
  assert.ok(Math.abs(t.bought[0].meanWeekly! - (0.1 - 0.003)) < 1e-6, "AAA beat flat SPY by 10% less costs");
  assert.ok(Math.abs(t.sold[0].meanWeekly! + 0.003) < 1e-6);
  assert.match(await gradeLeanRecord(sql, { now: late }), /nothing open/);
});
