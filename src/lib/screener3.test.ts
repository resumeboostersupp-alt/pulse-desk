// screener3: the completeness fix for $1B+ scan stocks missing from the every-stock store, and the forward grader of
// 2026-12-20-screener2-wide-indicator-forward. Made-up stores; no outside host. Dates are injected (now), never read
// from the clock.
import assert from "node:assert/strict";
import { test } from "node:test";
import { migratedDb } from "./test-pglite.ts";
import { armOf, cost, gradeSession, judge, recordLine, sessionAfter, summarise, type RecordRow, type SessionOutcome } from "./screener-forward.ts";

/** n NYSE sessions of closes ending on `end` (weekdays; holidays do not matter to these tests' arithmetic). */
function sessions(n: number, end: string): string[] {
  const d: string[] = [];
  let ms = Date.parse(`${end}T00:00:00Z`);
  while (d.length < n) {
    const w = new Date(ms).getUTCDay();
    if (w !== 0 && w !== 6) d.unshift(new Date(ms).toISOString().slice(0, 10));
    ms -= 86_400_000;
  }
  return d;
}

test("completeness: a $1B+ scan stock missing from the every-stock store is listed with the scan's row and the Signal card's verdict, not a bare close", async () => {
  const sql = await migratedDb();
  const { buildScreenerRows, readEveryState } = await import("./screener-every.server.ts");
  const NOW = Date.parse("2026-12-19T15:00:00Z");
  // TECH has no universe_names row at all; only the nightly scan holds it.
  await sql`insert into screen_days (symbol, day, close, ret1, ret5, ret20, z, surge, plunge, high63, low63) values ('TECH', '2026-12-18', 61, 0.012, 0.03, -0.04, 1.4, false, false, false, false)`;
  await sql`insert into kv (key, value) values ('signals1-today', ${JSON.stringify({ day: "2026-12-18", all: { TECH: ["buy", 4.3, 1] } })}::jsonb)`;
  const deps = { now: () => NOW, markets: [{ s: "TECH", n: "Bio-Techne Corp", cap: 9_000 }], small: [], directory: [] as Array<readonly [string, string, string, string, 0 | 1]>, gate: { shown: true, every: 56 } };
  await buildScreenerRows(sql, { until: NOW + 100_000, deps });
  const r = (await readEveryState(sql)).recon!;
  assert.equal(r.unexplained, 0);
  const [row] = await sql<Record<string, unknown>>`select symbol, source, day::text as day, ret5, z, verdict, in_scan from screener_rows where symbol = 'TECH'`;
  assert.ok(row, "listed");
  assert.equal(row.source, "store:scan");
  assert.equal(row.day, "2026-12-18");
  assert.equal(Number(row.z), 1.4);
  assert.equal(Number(row.ret5), 0.03);
  assert.equal(Number(row.verdict), 1, "the Signal card's BUY for that session");
  assert.equal(row.in_scan, true);
});

const rowsOf = (list: Array<[string, string, number, number, number | null, string | null]>): RecordRow[] => list;

test("grader: arms by reading and liquidity, costs by formation close, labels against SPY, the unlabelled counted", () => {
  assert.equal(cost(4.99), 0.01);
  assert.equal(cost(5), 0.005);
  const rows = rowsOf([
    ["LIQ", "buy", 1, 20, 5e6, "liquid"],
    ["THN", "buy", 2, 3, 2e5, "thin"],
    ["UNK", "buy", 1, 10, null, null],
    ["NOT", "watch", -3, 50, 3e6, "liquid"],
    ["GONE", "buy", 1, 30, 4e6, "liquid"],
  ]);
  assert.deepEqual(rows.map(armOf), ["buyLiquid", "buyThin", "buyUnknown", "notBuy", "buyLiquid"]);
  const closes = new Map<string, [number | null, number | null]>([["LIQ", [20, 22]], ["THN", [3, 3]], ["UNK", [10, 10]], ["NOT", [50, 50]], ["GONE", [30, null]]]);
  const day = "2027-01-04";
  const o = gradeSession(day, rows, closes, [500, 505])!;
  assert.equal(o.horizonDay, sessionAfter(day, 20));
  assert.equal(o.unlabelled, 1);
  assert.equal(o.arms.buyLiquid.n, 1);
  assert.ok(Math.abs(o.arms.buyLiquid.mean! - (0.1 - 0.01 - 0.005)) < 1e-9);
  assert.ok(Math.abs(o.arms.buyLiquid.meanBeforeCosts! - 0.09) < 1e-9);
  assert.ok(Math.abs(o.arms.buyThin.mean! - (-0.01 - 0.01)) < 1e-9, "under $5: 1.0% round trip");
  assert.equal(o.arms.notBuy.n, 1);
  // The placebo draws as many names as the arm recorded (2) from the liquid names read (LIQ, NOT, GONE).
  assert.ok(o.placebo.n <= 2 && o.placebo.n >= 1);
  assert.equal(gradeSession(day, rows, closes, [500, null]), null, "no SPY close: not graded");
});

function fakeOutcome(day: string, mean: number, n: number, placebo: number): SessionOutcome {
  const t = { n, mean, meanBeforeCosts: mean + 0.005 };
  return { registerId: "x", day, horizon: 20, horizonDay: day, spy: 0, read: n, unlabelled: 0, arms: { buyLiquid: t, buyThin: t, buyUnknown: { n: 0, mean: null, meanBeforeCosts: null }, notBuy: t }, placebo: { n, mean: placebo, meanBeforeCosts: null }, names: [] };
}

test("judgement: one cell (BUY-LIQUID), too few under 40 sessions or 500 names, t of 2.0 to pass, a placebo |t| of 3 voids", () => {
  const days = sessions(60, "2027-03-31");
  const noisy = (i: number) => ((i * 7919) % 13) / 13 - 0.5;
  const strong = days.map((d, i) => fakeOutcome(d, 0.01 + noisy(i) * 0.004, 20, noisy(i * 3) * 0.02));
  assert.equal(judge(strong, "2027-04-01", 60).verdict, "passed");
  assert.equal(judge(strong.slice(0, 39), "2027-06-30", 39).verdict, "too few to tell");
  assert.equal(judge(days.map((d, i) => fakeOutcome(d, 0.01 + noisy(i) * 0.004, 5, noisy(i * 3) * 0.02)), "2027-04-01", 60).verdict, "too few to tell", "300 names");
  assert.equal(judge(days.map((d, i) => fakeOutcome(d, -0.01 + noisy(i) * 0.004, 20, noisy(i * 3) * 0.02)), "2027-04-01", 60).verdict, "did not pass");
  assert.equal(judge(days.map((d, i) => fakeOutcome(d, 0.01 + noisy(i) * 0.004, 20, 0.02 + noisy(i) * 0.004)), "2027-04-01", 60).verdict, "void");
  const s = summarise(strong);
  assert.equal(s.arms.buyLiquid.sessions, 60);
  assert.equal(s.arms.buyLiquid.names, 1200);
});

test("the page's record line: before any session, waiting for the first grade, so far (never a verdict word), judged", () => {
  assert.match(String(recordLine({ registerId: "x", at: "", written: 0, firstDay: null, firstGradeDay: null, graded: 0, waiting: 0, s20: null, s60: null, verdict: null })), /first session is written after the 2026-12-21 close/);
  assert.match(String(recordLine({ registerId: "x", at: "", written: 3, firstDay: "2026-12-21", firstGradeDay: "2027-01-21", graded: 0, waiting: 3, s20: null, s60: null, verdict: null })), /3 sessions written, none graded yet — the first grade is after the 2027-01-21 close/);
  const s20 = summarise([fakeOutcome("2027-01-04", 0.004, 300, 0)]);
  const line = String(recordLine({ registerId: "x", at: "", written: 5, firstDay: "2026-12-21", firstGradeDay: "2027-01-21", graded: 1, waiting: 4, s20, s60: null, verdict: null }));
  assert.match(line, /so far \(not judged until 2027-06-30 or 60 sessions\): 1 of 5 sessions graded; liquid BUYs \+0\.40%/);
  assert.doesNotMatch(line, /passed|did not pass/);
});

test("grading job: grades a session once its 20th session is stored, from each name's own pack, keeps the live record, writes the 60-session figure once its window closes", async () => {
  const sql = await migratedDb();
  const { writePacks } = await import("./screener-every.server.ts");
  const { runScreenerGrade, readScreenerRecord } = await import("./screener-forward.server.ts");
  const { DAY_KIND, KIND_60 } = await import("./screener-forward.ts");
  const { previousSession } = await import("./nyse-calendar.ts");
  // A recorded session about 100 sessions before "now", so both windows have closed (dates follow the injected now).
  const now = new Date("2027-05-14T14:00:00Z");
  let day = previousSession(now.toISOString().slice(0, 10));
  for (let i = 0; i < 100; i++) day = previousSession(day);
  const h20 = sessionAfter(day, 20);
  const h60 = sessionAfter(day, 60);
  const days = [day, h20, h60];
  await sql`insert into closes_daily (symbol, day, close, source) select 'SPY', d::date, c, 'test' from unnest(${days}::text[], ${[500, 510, 520]}::float8[]) as x(d, c)`;
  await writePacks(sql, [
    { symbol: "AAA", pack: { d: days, c: [10, 12, 13], v: [1, 1, 1] }, longRead: day, reseed: false },
    { symbol: "BBB", pack: { d: days, c: [40, 40, 44], v: [1, 1, 1] }, longRead: day, reseed: false },
  ]);
  const rows: RecordRow[] = [["AAA", "buy", 1, 10, 3e6, "liquid"], ["BBB", "none", -6, 40, 3e6, "liquid"]];
  await sql`insert into estimates (kind, subject, slot, due_at, quoted, detail) values (${DAY_KIND}, 'stocks', ${day}, now(), 2, ${JSON.stringify({ registerId: "2026-12-20-screener2-wide-indicator-forward", day, rows })}::jsonb)`;
  const run = await runScreenerGrade(sql, { now });
  assert.equal(run.graded, 1, run.note);
  assert.equal(run.graded60, 1, run.note);
  const [o] = await sql<{ outcome: SessionOutcome }>`select outcome from estimates where kind = ${DAY_KIND}`;
  assert.ok(Math.abs(o.outcome.arms.buyLiquid.mean! - (0.2 - 0.02 - 0.005)) < 1e-9);
  const [o60] = await sql<{ outcome: SessionOutcome }>`select outcome from estimates where kind = ${KIND_60}`;
  assert.ok(Math.abs(o60.outcome.arms.buyLiquid.mean! - (0.3 - 0.04 - 0.005)) < 1e-9);
  const rec = await readScreenerRecord(sql);
  assert.equal(rec?.graded, 1);
  assert.equal(rec?.written, 1);
  assert.equal(rec?.verdict, null, "not due: under 60 sessions and before 2027-06-30");
  // A second run rewrites nothing.
  const again = await runScreenerGrade(sql, { now });
  assert.equal(again.graded + again.graded60, 0);
});

test("grading job: a session whose 20th session is not stored yet waits", async () => {
  const sql = await migratedDb();
  const { runScreenerGrade } = await import("./screener-forward.server.ts");
  const { DAY_KIND } = await import("./screener-forward.ts");
  const now = new Date("2027-01-08T14:00:00Z");
  const day = "2027-01-04";
  await sql`insert into closes_daily (symbol, day, close, source) values ('SPY', ${day}::date, 500, 'test')`;
  await sql`insert into estimates (kind, subject, slot, due_at, quoted, detail) values (${DAY_KIND}, 'stocks', ${day}, now(), 0, ${JSON.stringify({ registerId: "x", day, rows: [] })}::jsonb)`;
  const run = await runScreenerGrade(sql, { now });
  assert.equal(run.graded, 0);
  assert.equal(run.waiting, 1);
});
