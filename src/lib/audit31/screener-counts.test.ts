// audit31 item 1: the Screener's top line stands on the same close as the list under it: before the close, from the close
// until the first prices, half-way through a lap, and after; on a half day and over a holiday. No outside host.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { aliasImports, migratedDb } from "../test-pglite.ts";
import { lastClosedSession, nextSession, sessionCloseMs } from "../nyse-calendar.ts";
import { newerWords } from "../screener-every.ts";
import type { Sql } from "../db.ts";

aliasImports();
const { countsShown, everyCounts, everyStockPage } = await import("../screener-every.server.ts");

const row = (sql: Sql, s: string, day: string) => sql`insert into screener_rows (symbol, name, venue, exchange, kind, band, close, day, verdict, reading, rank, liquidity, dollar_vol, dv_basis, in_scan, bars, z) values
  (${s}, ${s}, 'listed', 'nyse', 'stock', 'mid', 100, ${day}::date, -3, 'watch', 2, 'liquid', 30000000, 'usual', true, 460, 1)
  on conflict (symbol) do update set day = excluded.day`;
const put = (sql: Sql, k: string, v: unknown) => sql`insert into kv (key, value, at) values (${k}, ${JSON.stringify(v)}::jsonb, now()) on conflict (key) do update set value = excluded.value`;
const answer = (day: string, open = false) => ({ day, at: "", up: true, laggard: null, names: [], missed: {}, other: [], ...(open ? { open: true } : {}) });

for (const [name, Y, T] of [["an ordinary day", "2026-12-28", "2026-12-29"], ["a half day", "2026-11-25", "2026-11-27"], ["the session after a holiday", "2026-12-24", "2026-12-28"]] as const)
  test(`${name}: the header and the list are on one close at every step, and never "0 priced"`, async () => {
    assert.equal(nextSession(Y), T);
    const sql = await migratedDb(), close = sessionCloseMs(T)!;
    for (const s of ["A", "B", "C"]) await row(sql, s, Y);
    /** A lap at `now` stores its counts; the page is read a minute later. */
    const at = async (now: number, lap = true) => {
      if (lap) await put(sql, "screener-every-state", { counts: await everyCounts(sql, lastClosedSession(now, 15), { now }), lapDoneAt: new Date(now).toISOString() });
      const p = await everyStockPage(sql, {}, now + 60_000), c = p.counts!;
      assert.equal(c.day, p.last, "the header's close is the list's");
      return [c.day, c.today, c.measuredToday, c.readToday, newerWords(c)];
    };
    await put(sql, "buys6-strict-days", [answer(Y)]);
    assert.deepEqual(await at(close - 3600_000), [Y, 3, 3, 3, ""], "before the close");
    assert.deepEqual(await at(close + 20 * 60_000), [Y, 3, 3, 3, ""], "closed, no price of it yet");
    await row(sql, "A", T);
    await put(sql, "buys6-strict-days", [answer(T, true), answer(Y)]);
    assert.deepEqual(await at(close + 2 * 3600_000), [Y, 3, 3, 3, ` (1 of them already at the ${T} close)`], "half-way");
    for (const s of ["B", "C"]) await row(sql, s, T);
    await put(sql, "buys6-strict-days", [answer(T), answer(Y)]);
    assert.deepEqual(await at(close + 5 * 3600_000), [T, 3, 3, 3, ""], "done");
  });

test("the pick, on made-up counts: an unread new close, a list ahead of the lap, and counts stored before this", () => {
  const c = (day: string, today: number, before?: unknown) => ({ day, today, measuredToday: today, readToday: today, week: 9, ...(before ? { before } : {}) }) as never as Parameters<typeof countsShown>[0] & object;
  const b = { day: "2026-12-28", today: 8, measuredToday: 7, readToday: 6 };
  const got = (x: ReturnType<typeof c>, listed: string) => { const r = countsShown(x, listed)!; return [r.day, r.today, r.readToday, r.newer?.n ?? 0]; };
  assert.deepEqual(got(c("2026-12-29", 0, b), "2026-12-29"), ["2026-12-28", 8, 6, 0], "nothing is priced at the new close, whatever the list says");
  assert.deepEqual(got(c("2026-12-29", 5, b), "2026-12-29"), ["2026-12-29", 5, 5, 0]);
  assert.deepEqual(got(c("2026-12-29", 5, b), "2026-12-28"), ["2026-12-28", 8, 6, 5]);
  assert.deepEqual(got(c("2026-12-28", 5, { ...b, day: "2026-12-24" }), "2026-12-29"), ["2026-12-28", 5, 5, 0], "the lap has not run since the list moved on");
  assert.deepEqual(got(c("2026-12-29", 0), "2026-12-28"), ["2026-12-29", 0, 0, 0]);
  assert.equal(countsShown(null, "2026-12-29"), null);
});

test("both lines that say the counts read them through the pick", () => {
  const src = (f: string) => readFileSync(new URL(`../../${f}`, import.meta.url), "utf8");
  assert.match(src("lib/screener-every.functions.ts"), /counts: e\.countsShown\(s\.counts, listDay\(/);
  for (const f of ["components/desk.tsx", "components/screener-every.tsx"]) assert.match(src(f), /newerWords\((every|c)\)/);
});
