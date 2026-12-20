// The after-hours collector step, its snapshots, the forward grader and the loader against an in-memory Postgres
// (PGLite, every migration applied) with a fake Yahoo spark and chart feed. No network.
//
//   node --experimental-strip-types --test src/lib/after-hours.server.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import type { Sql } from "./db.ts";
import { aliasImports, DB_STUB, migratedDb } from "./test-pglite.ts";
import { easternToUtc } from "./outside/release-calendar.ts";

aliasImports({ "@/lib/db": DB_STUB });
const S = await import("./after-hours.server.ts");
const A = await import("./after-hours.ts");

const put = (sql: Sql, key: string, value: unknown) => sql`insert into kv (key, value) values (${key}, ${JSON.stringify(value)}::jsonb) on conflict (key) do update set value = excluded.value`;
const kv = async <T,>(sql: Sql, key: string): Promise<T | null> => ((await sql<{ value: T }>`select value from kv where key = ${key}`)[0]?.value ?? null);
const et = (day: string, h: number, m = 0) => easternToUtc(day, h, m);
const P = "2026-12-07";
const D = "2026-12-08";
const json = (x: unknown, status = 200) => new Response(JSON.stringify(x), { status, headers: { "content-type": "application/json" } });

/** A spark answer: AAPL up 6% after hours on two bars, MSFT one thin bar, every other stock no extended trade. */
function sparkFetch(calls: string[], pre = false) {
  return async (url: string | URL | Request) => {
    const u = String(url);
    calls.push(u);
    const syms = decodeURIComponent(new URL(u).searchParams.get("symbols") ?? "").split(",");
    return json({
      spark: {
        result: syms.map((s) => {
          const bars: Array<[string, number, number, number]> = pre
            ? s === "AAPL" ? [[D, 4, 0, 103], [D, 9, 0, 104]] : []
            : s === "AAPL" ? [[P, 15, 55, 100], [P, 16, 0, 101], [P, 17, 0, 106]] : s === "MSFT" ? [[P, 16, 5, 200.5]] : s === "ES=F" ? [[P, 15, 55, 6000], [P, 17, 0, 6030]] : [[P, 15, 55, 50]];
          const ref = s === "MSFT" ? 200 : s === "SPY" ? 600 : 100;
          return { symbol: s, response: [{ meta: { regularMarketPrice: ref, regularMarketTime: et(P, 16) / 1000, chartPreviousClose: ref, previousClose: ref }, timestamp: bars.map(([d, h, m]) => et(d, h, m) / 1000), indicators: { quote: [{ close: bars.map((b) => b[3]) }] } }] };
        }),
      },
    });
  };
}

async function seed(sql: Sql): Promise<void> {
  // Usual daily move 2% for AAPL, 1% for MSFT (|ln(1+ret1)/z|).
  await sql`insert into screen_days (symbol, day, close, ret1, ret5, ret20, z, surge, plunge, high63, low63) values ('AAPL', current_date - 1, 100, ${Math.exp(0.04) - 1}, 0, 0, 2, false, false, false, false), ('MSFT', current_date - 1, 200, ${Math.exp(0.01) - 1}, 0, 0, 1, false, false, false, false)`;
  await put(sql, "catalysts-next", { at: "x", day: P, recs: { AAPL: { e: [P, "a", 1] } }, read: [] });
  await put(sql, "explosive-board", { rows: [{ s: "ZZZQ" }] });
  await put(sql, "cheap-context", { symbols: { CHEAP: {} } });
}

test("evening: reads Yahoo's extended bars, writes the view, the 18:00 snapshot once and the mover alerts", async () => {
  const sql = await migratedDb();
  await seed(sql);
  const calls: string[] = [];
  const msg = await S.collectAfterHours(sql, { now: new Date(et(P, 18, 10)), fetchImpl: sparkFetch(calls) as typeof fetch, gapMs: 0, budgetMs: 60_000 });
  assert.match(msg, /after hours after for 2026-12-08/);
  assert.match(msg, /1800 snapshot/);
  assert.ok(calls[0].includes("range=2d"), "the backdrop is read first");
  // pipeline4: then the day-change lines' previous close, one session (the board's base), Asia and Europe indexes only.
  assert.ok(calls[1].includes("range=1d") && calls[1].includes("interval=1d") && calls[1].includes(encodeURIComponent("^HSI")) && !calls[1].includes("SPY"));
  assert.ok(calls.slice(2).every((u) => u.includes("includePrePost=true") && u.includes("interval=5m")));
  const view = await kv<import("./after-hours.server.ts").AfterHoursView>(sql, A.VIEW_KEY);
  assert.ok(view);
  assert.equal(view!.p, P);
  assert.equal(view!.d, D);
  const aapl = view!.rows.find((r) => r.s === "AAPL")!;
  assert.ok(Math.abs(aapl.move - 0.06) < 1e-9);
  assert.ok(Math.abs(aapl.mult! - Math.log(1.06) / 0.02) < 1e-6);
  assert.equal(aapl.reason, "earnings after close");
  assert.equal(aapl.bars, 2);
  assert.equal(aapl.iex, null);
  assert.equal(view!.rows[0].s, "AAPL", "largest multiple first");
  assert.ok(view!.lists.ZZZQ?.includes("explosive"));
  assert.equal(view!.iex.connected, false);
  // Futures-implied open: SPY 600 x 6030/6000.
  assert.ok(Math.abs(view!.implied.SPY.price! - 603) < 1e-9);
  const alerts = await kv<{ events: Array<{ symbol: string; kind: string }> }>(sql, A.ALERTS_KEY);
  assert.deepEqual(alerts!.events.map((e) => e.symbol), ["AAPL"]);
  const rows = await sql<{ slot: string; detail: { rows: Record<string, unknown[]> } }>`select slot, detail from estimates where kind = ${A.SNAP_KIND}`;
  assert.equal(rows.length, 1);
  assert.equal(rows[0].slot, `${D}T1800`);
  assert.deepEqual(rows[0].detail.rows.AAPL.slice(0, 3), [100, 106, null]);
  // A second pass in the same slot does not change what is stored for a stock already in it.
  await S.collectAfterHours(sql, { now: new Date(et(P, 18, 40)), fetchImpl: sparkFetch([]) as typeof fetch, gapMs: 0, budgetMs: 60_000 });
  assert.equal((await sql`select 1 from estimates where kind = ${A.SNAP_KIND}`).length, 1);
});

test("nothing is read during the session; the 20:00 snapshot is written once overnight; a refusal stops the step for a day", async () => {
  const sql = await migratedDb();
  await seed(sql);
  const calls: string[] = [];
  assert.match(await S.collectAfterHours(sql, { now: new Date(et(P, 11)), fetchImpl: sparkFetch(calls) as typeof fetch, gapMs: 0 }), /nothing to read/);
  assert.equal(calls.length, 0);
  await S.collectAfterHours(sql, { now: new Date(et(P, 21)), fetchImpl: sparkFetch(calls) as typeof fetch, gapMs: 0, budgetMs: 60_000 });
  assert.ok(calls.length > 0);
  const n = calls.length;
  assert.match(await S.collectAfterHours(sql, { now: new Date(et(P, 23)), fetchImpl: sparkFetch(calls) as typeof fetch, gapMs: 0 }), /2000 snapshot stored/);
  assert.equal(calls.length, n);
  const sql2 = await migratedDb();
  const msg = await S.collectAfterHours(sql2, { now: new Date(et(P, 17)), fetchImpl: (async () => new Response("", { status: 429 })) as typeof fetch, gapMs: 0 });
  assert.match(msg, /refused \(429\)/);
  assert.ok(await kv(sql2, S.REFUSAL_KEY));
  assert.match(await S.collectAfterHours(sql2, { now: new Date(et(P, 17, 30)), fetchImpl: sparkFetch([]) as typeof fetch, gapMs: 0 }), /refused this step/);
});

test("the 09:25 snapshot is rewritten before the open; the grader reads the open and close and the record tallies", async () => {
  const sql = await migratedDb();
  await seed(sql);
  await S.collectAfterHours(sql, { now: new Date(et(P, 20, 5)), fetchImpl: sparkFetch([]) as typeof fetch, gapMs: 0, budgetMs: 60_000 });
  await S.collectAfterHours(sql, { now: new Date(et(D, 9, 5)), fetchImpl: sparkFetch([], true) as typeof fetch, gapMs: 0, budgetMs: 60_000 });
  const morning = await kv<import("./after-hours.server.ts").AfterHoursView>(sql, A.VIEW_KEY);
  assert.equal(morning!.rows.find((r) => r.s === "AAPL")!.leg, "pre");
  const snaps = await sql<{ slot: string }>`select slot from estimates where kind = ${A.SNAP_KIND} order by slot`;
  assert.deepEqual(snaps.map((r) => r.slot), [`${D}T0925`, `${D}T2000`]);
  // Not due before the close.
  assert.match(await S.gradeAfterHours(sql, { now: new Date(et(D, 12)), fetchImpl: sparkFetch([]) as typeof fetch, gapMs: 0 }), /nothing due/);
  const chartCalls: string[] = [];
  const chart = (async (url: string | URL | Request) => {
    chartCalls.push(String(url));
    const days = ["2026-12-04", P, D];
    return json({ chart: { result: [{ timestamp: days.map((d) => et(d, 9, 30) / 1000), indicators: { quote: [{ open: [99, 99, 105], close: [100, 100, 108], volume: [1e6, 1e6, 1e6] }] } }] } });
  }) as typeof fetch;
  const msg = await S.gradeAfterHours(sql, { now: new Date(et(D, 17)), fetchImpl: chart, gapMs: 0, budgetMs: 60_000 });
  assert.match(msg, /grade after hours 2026-12-08: \d+ stock-days/);
  assert.ok(chartCalls.some((u) => u.includes("/v8/finance/chart/AAPL")));
  const graded = await sql<{ outcome: { rows: Array<{ s: string; ah: number | null; ext: number | null; gap: number; session: number }> } }>`select outcome from estimates where kind = ${A.SNAP_KIND} and slot = ${`${D}T2000`}`;
  const a = graded[0].outcome.rows.find((r) => r.s === "AAPL")!;
  assert.ok(Math.abs(a.ah! - Math.log(1.06)) < 1e-9);
  assert.ok(Math.abs(a.ext! - Math.log(1.04)) < 1e-9);
  assert.ok(Math.abs(a.gap - Math.log(1.05)) < 1e-9);
  assert.ok(Math.abs(a.session - Math.log(108 / 105)) < 1e-9);
  const tally = await kv<import("./after-hours.server.ts").ForwardTally>(sql, A.TALLY_KEY);
  assert.equal(tally!.sessions, 1);
  assert.equal(tally!.status, "filling in");
  const load = await S.loadAfterHours(sql);
  assert.ok(load.view && load.tally);
  assert.match(await S.gradeAfterHours(sql, { now: new Date(et(D, 18)), fetchImpl: chart, gapMs: 0 }), /nothing due/);
});

test("IEX bars sum per symbol from the window's start; the graded set keeps members and a seeded sample", () => {
  const from = Date.parse("2026-12-07T21:00:00Z");
  const m = S.sumIex({ bars: { AAPL: [{ t: "2026-12-07T20:00:00Z", v: 999, n: 9 }, { t: "2026-12-07T21:00:00Z", v: 100, n: 3 }, { t: "2026-12-07T22:00:00Z", v: 50, n: 2 }] } }, from);
  assert.deepEqual(m.get("AAPL"), { v: 150, n: 5 });
  const eve: Record<string, [number, number | null, number | null, number | null, 0 | 1]> = { BIG: [100, 110, null, 0.02, 0] };
  for (let i = 0; i < 100; i++) eve[`Q${i}`] = [100, 100.1, null, 0.02, 0];
  const set = S.gradeSet(D, eve, null);
  assert.ok(set.includes("BIG"));
  assert.equal(set.length, 1 + S.SAMPLE_OTHERS);
  assert.deepEqual(S.gradeSet(D, eve, null), set, "seeded: the same set every time");
  assert.deepEqual(S.dailyOf({ chart: { result: [{ timestamp: [et(D, 9, 30) / 1000], indicators: { quote: [{ open: [10], close: [11], volume: [5] }] } }] } }, D)!.slice(0, 2), [10, 11]);
  assert.equal(S.dailyOf(null, D), null);
});
