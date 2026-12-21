// signals1 (owner 2026-12-21: "upgrade all our buy signals and indicators", "audit our buy ratings and implement
// upgrades for any fixes we find"). Each fix is pinned on real stored rows (src/lib/__fixtures__/signals1/).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { measurePack, sessionMoves, type Pack } from "./screener-every.ts";

const root = fileURLToPath(new URL("../../", import.meta.url));
type Fx = { rows: Record<string, { closes: Array<[string, number]>; scan: Array<[string, number, number]> }> };
const fx = JSON.parse(readFileSync(`${root}src/lib/__fixtures__/signals1/missing-session.json`, "utf8")) as Fx;
const upTo = (sym: string, day: string, drop: string[] = []) => fx.rows[sym].closes.filter(([d]) => d <= day && !drop.includes(d));
const close = (sym: string, day: string) => fx.rows[sym].closes.find(([d]) => d === day)![1];

test("F1 AADX 2026-12-17: the scan's day move spanned two sessions (Yahoo's answer lacked 12-16); counted in sessions it is not shown", () => {
  const scan = fx.rows.AADX.scan.find(([d]) => d === "2026-12-17")!;
  // The stored scan row is the two-session move 12-15 -> 12-17 (+2.8%), not the day's +1.4%.
  assert.ok(Math.abs(scan[2] - (close("AADX", "2026-12-17") / close("AADX", "2026-12-15") - 1)) < 1e-9);
  const asAnswered = upTo("AADX", "2026-12-17", ["2026-12-16"]);
  const m = sessionMoves(asAnswered.map((r) => r[0]), asAnswered.map((r) => r[1]));
  assert.equal(m.ret1, null);
  assert.equal(m.gap, "2026-12-16");
  // With the session stored (closes_daily holds it now) the day move is the real one.
  const full = upTo("AADX", "2026-12-17");
  const f = sessionMoves(full.map((r) => r[0]), full.map((r) => r[1]));
  assert.ok(Math.abs(f.ret1! - (8.05 / 7.94 - 1)) < 1e-9);
  assert.equal(f.gap, null);
});

test("F1 AHCO 2026-12-08: closes_daily still lacks 12-07, so the Every stock row read -3.0% for the day; now no day move and a reason", () => {
  const rows = upTo("AHCO", "2026-12-08");
  assert.ok(!rows.some(([d]) => d === "2026-12-07"));
  const days = rows.map((r) => r[0]);
  const closes = rows.map((r) => r[1]);
  // What the bar-counted reading gave: the move from 12-04.
  const byBars = closes[closes.length - 1] / closes[closes.length - 2] - 1;
  assert.ok(Math.abs(byBars - -0.03042) < 1e-4);
  const m = sessionMoves(days, closes);
  assert.equal(m.ret1, null);
  assert.equal(m.gap, "2026-12-07");
  // The 5-session move is as of exactly 5 sessions before (2026-12-01), not 5 bars back (2026-11-28 would be 11-27's bar).
  assert.ok(Math.abs(m.ret5! - (7.65 / close("AHCO", "2026-12-01") - 1)) < 1e-9);
  const pack: Pack = { d: days, c: closes, v: days.map(() => null) };
  const got = measurePack(pack, []);
  assert.equal(got.ret1, null);
  assert.equal(got.z, null);
  assert.equal(got.gap, "2026-12-07");
});

test("F1 a stock with every session stored reads exactly as before", () => {
  const rows = upTo("AADX", "2026-12-18");
  const days = rows.map((r) => r[0]);
  const closes = rows.map((r) => r[1]);
  const m = sessionMoves(days, closes);
  const n = closes.length - 1;
  assert.ok(Math.abs(m.ret1! - (closes[n] / closes[n - 1] - 1)) < 1e-12);
  assert.ok(Math.abs(m.ret5! - (closes[n] / closes[n - 5] - 1)) < 1e-12);
  assert.equal(m.ret20, null, "15 stored closes do not reach 20 sessions back");
});

// ------------------------------------------------------------------ F2: empty forward-record sessions

test("F2 the indicator rule's real record of 2026-12-15..18: every session written with 0 stocks; such a session is no longer recorded", async () => {
  const { recordReady } = await import("./signals/today.server.ts");
  const real = JSON.parse(readFileSync(`${root}src/lib/__fixtures__/signals1/signals1-day-empty.json`, "utf8")) as Array<{ slot: string; quoted: number; rows: number }>;
  assert.deepEqual(real.map((r) => [r.slot, r.quoted, r.rows]), [["2026-12-18", 0, 0], ["2026-12-17", 0, 0], ["2026-12-16", 0, 0], ["2026-12-15", 0, 0]]);
  // tabs8's count for 2026-12-18 (18 of 2,478 read, board firings only) and the empty rows: not recorded.
  assert.equal(recordReady(0, 2478), false);
  assert.equal(recordReady(18, 2478), false);
  assert.equal(recordReady(2_300, 2478), true);
});

test("F2 against the store: with no SPY the session waits and is tried again; once SPY is stored it is recorded with every stock", async () => {
  const { aliasImports, migratedDb } = await import("./test-pglite.ts");
  aliasImports();
  const { collectSignalsToday, DAY_KIND } = await import("./signals/today.server.ts");
  const { previousSession } = await import("./nyse-calendar.ts");
  const sql = await migratedDb();
  const D = "2026-12-22";
  const days: string[] = [];
  for (let d = D, k = 0; k < 300; k++, d = previousSession(d)) days.unshift(d);
  const series = (f: (i: number) => number) => {
    let x = 50;
    return days.map((_, i) => Number((x *= 1 + f(i)).toFixed(6)));
  };
  const up = series((i) => (i % 2 ? -0.009 : 0.012));
  const rows = days.map((day, i) => ({ symbol: "UPCO", day, close: up[i] }));
  await sql`insert into closes_daily (symbol, day, close, adj_factor) select symbol, day::date, close, 1 from jsonb_to_recordset(${JSON.stringify(rows.slice(0, -20))}::jsonb) as t(symbol text, day text, close float8)`;
  await sql`insert into screen_days (symbol, day, close, ret1, ret5, ret20, surge, plunge, high63, low63) select symbol, day::date, close, 0, 0, 0, false, false, false, false from jsonb_to_recordset(${JSON.stringify(rows.slice(-20))}::jsonb) as t(symbol text, day text, close float8)`;
  const markets = [{ s: "UPCO", n: "Up Co." }];
  const opts = { markets, now: new Date(`${D}T23:00:00Z`), readBench: async () => null };
  assert.match(await collectSignalsToday(sql, opts), /forward record waits: the rule read 0 of 1/);
  assert.match(await collectSignalsToday(sql, opts), /forward record waits/, "not 'done': the session is tried again");
  assert.equal((await sql<{ n: number }>`select count(*)::int as n from estimates where kind = ${DAY_KIND}`)[0].n, 0);
  const spy = series((i) => (i % 2 ? -0.005 : 0.0055)).map((close, i) => ({ symbol: "SPY", day: days[i], close }));
  await sql`insert into closes_daily (symbol, day, close, adj_factor) select symbol, day::date, close, 1 from jsonb_to_recordset(${JSON.stringify(spy)}::jsonb) as t(symbol text, day text, close float8)`;
  assert.match(await collectSignalsToday(sql, opts), /forward record written \(\d+ stocks\)/);
  assert.match(await collectSignalsToday(sql, opts), /done for 2026-12-22/);
});
