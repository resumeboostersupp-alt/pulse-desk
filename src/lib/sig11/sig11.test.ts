// sig11 (buy signals and indicators, round 11 of 40): the Screener's "no x usual" words, the screener audit's dollar
// volume check, and the first Best buys grade read (record -> grader -> the read the integrator prints on 12-31).
// No network: pure functions and an in-memory Postgres (PGlite) with every migration.
//   node --experimental-strip-types --test src/lib/sig11/sig11.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { aliasImports, migratedDb } from "../test-pglite.ts";

aliasImports();
const every = await import("../screener-every.ts");
const { previousSession } = await import("../nyse-calendar.ts");
const { Z_MIN_MOVES } = await import("../screens.ts");

/** `n` NYSE sessions ending on `end`, oldest first. */
function sessions(end: string, n: number): string[] {
  const out = [end];
  while (out.length < n) out.unshift(previousSession(out[0]));
  return out;
}

// ------------------------------------------------------------------ 1. "No x usual": flat price or too few stored moves

test("a listing whose stored closes moved but lack most of the 20 sessions before is not called flat", () => {
  // 120 sessions; inside the 20 before the newest, only every other session is stored (so few stored moves), and the
  // price moves on each of them. Live: FMFG, KAIKY and TKPHF read "the price did not move" on 2026-12-24.
  const all = sessions("2026-12-24", 120);
  const recent = new Set(all.slice(-22, -1));
  const days = all.filter((d, i) => !recent.has(d) || i % 2 === 0 || d === all[all.length - 2]);
  if (days[days.length - 1] !== all[all.length - 1]) days.push(all[all.length - 1]);
  const closes = days.map((_, i) => 10 + (i % 3) * 0.2);
  const m = every.measurePack({ d: days, c: closes, v: days.map(() => null) }, []);
  assert.ok(m.ret1 != null, "the day move is read (the session before is stored)");
  assert.equal(m.z, null, "x usual is not read");
  assert.ok(m.zMoves != null && m.zMoves < Z_MIN_MOVES, `few stored moves: ${m.zMoves}`);
  assert.equal(m.zMoves, every.usualMoveCount(days, closes));
  const words = every.noZText(m.zMoves);
  assert.notEqual(words, every.FLAT_TEXT);
  assert.match(words, new RegExp(`only ${m.zMoves} of the 20 sessions before have a stored move`));
});

test("a flat price over 20 complete sessions keeps the flat words", () => {
  const days = sessions("2026-12-24", 120);
  const closes = days.map((_, i) => (i < 98 ? 10 + (i % 4) * 0.3 : 12));
  const m = every.measurePack({ d: days, c: closes, v: days.map(() => null) }, []);
  assert.equal(m.ret1, 0);
  assert.equal(m.z, null);
  assert.equal(m.zMoves, 20);
  assert.equal(every.noZText(m.zMoves), every.FLAT_TEXT);
  const moving = every.measurePack({ d: days, c: days.map((_, i) => 10 + (i % 5) * 0.1), v: days.map(() => null) }, []);
  assert.ok(moving.z != null);
  assert.equal(moving.zMoves, undefined, "no count when x usual is read");
});

// ------------------------------------------------------------------ 2. Dollar volume, worked out a second time

test("the audit's dollar volume equals the stored figure's convention, and names the readings that cross a line", async () => {
  const { dvCheckRow, dvTally, median, upperMedian, windowDollars } = await import("./dollar-check.ts");
  const days = sessions("2026-12-24", 25);
  // A $10 stock: five older sessions at 100,000 shares, then the newest 20 sessions' volumes as given (oldest first).
  const packOf = (newest20: number[]) => ({ d: days, c: days.map(() => 10), v: [...days.slice(0, 5).map(() => 100_000), ...newest20] });
  const rowOf = (symbol: string, p: ReturnType<typeof packOf>) => {
    const dv = every.dollarVolume(p);
    return { symbol, dollarVol: dv.value == null ? null : Math.round(dv.value), dvBasis: dv.basis, liquidity: every.liquidityOf(dv.value) };
  };
  const rep = (n: number, x: number) => Array.from({ length: n }, () => x);
  // 1. Ten sessions at $400k and ten at $1.5M: stored (upper middle) $1.5M, liquid; the textbook median $950k, thin.
  const p1 = packOf([...rep(10, 40_000), ...rep(10, 150_000)]);
  assert.equal(windowDollars(p1).length, 20);
  assert.equal(upperMedian(windowDollars(p1)), every.dollarVolume(p1).value, "the stored convention: the upper of the two middle values");
  assert.equal(median(windowDollars(p1)), 950_000);
  const c1 = dvCheckRow(rowOf("T1", p1), p1);
  assert.equal(c1.cell, "same");
  assert.deepEqual(c1.crosses, ["textbook"]);
  // 2. Four zero prints, seven sessions at $500k, nine at $1.5M: stored $500k (thin); without the zeros $1.5M (liquid).
  const p2 = packOf([0, 0, 0, 0, ...rep(7, 50_000), ...rep(9, 150_000)]);
  const c2 = dvCheckRow(rowOf("T2", p2), p2);
  assert.equal(c2.stored, 500_000);
  assert.equal(c2.cell, "same");
  assert.equal(c2.zeros, 4);
  assert.deepEqual(c2.crosses, ["noZeros"]);
  // 3. Twenty sessions at $2M: every reading agrees.
  const p3 = packOf(rep(20, 200_000));
  const c3 = dvCheckRow(rowOf("T3", p3), p3);
  assert.deepEqual([c3.cell, c3.crosses, c3.zeros], ["same", [], 0]);
  // A stored figure that is not the pack's: differs. Marketstack's figure: unchecked. No figure where the pack gives one: unread.
  const r3 = rowOf("T3", p3);
  assert.equal(dvCheckRow({ ...r3, dollarVol: r3.dollarVol! + 5_000 }, p3).cell, "differs");
  assert.equal(dvCheckRow({ ...r3, dvBasis: "marketstack-scan" }, p3).cell, "unchecked");
  assert.equal(dvCheckRow({ ...r3, dollarVol: null, dvBasis: null }, p3).cell, "unread");
  const t = dvTally([c1, c2, c3, dvCheckRow({ ...r3, dollarVol: r3.dollarVol! + 5_000 }, p3)]);
  assert.equal(t.of, 4);
  assert.deepEqual(t.cells, { same: 3, differs: 1, blank: 0, unread: 0, unchecked: 0 });
  assert.equal(t.withZeroVolume, 1);
  assert.deepEqual(t.crossTextbook, ["T1"]);
  assert.deepEqual(t.crossNoZeros, ["T2"]);
});

test("a window with fewer than 5 volumes reads its newest session, as the stored figure does", async () => {
  const { dvCheckRow } = await import("./dollar-check.ts");
  const days = sessions("2026-12-24", 10);
  const v = days.map((_, i) => (i >= 7 ? 200_000 + i : null));
  const pack = { d: days, c: days.map(() => 5), v };
  const prod = every.dollarVolume(pack);
  assert.equal(prod.basis, "session");
  assert.equal(dvCheckRow({ symbol: "S", dollarVol: prod.value, dvBasis: "session", liquidity: null }, pack).cell, "same");
});

// ------------------------------------------------------------------ 3. The first Best buys grade read

test("the first Best buys grade read: the grade, the placebo, the pool's base rate and the card's words, before and after the grade", async () => {
  const sql = await migratedDb();
  const { gradeBestRecords } = await import("../screener-best.server.ts");
  const { labelCloses, spyOn } = await import("../screener-forward.server.ts");
  const { bestFirstGrade } = await import("../sig4/best-first-grade.server.ts");
  const day = "2026-12-22";
  const h5 = "2026-12-30";
  const now = Date.parse("2026-12-31T13:05:00Z");
  const detail = {
    registerId: "2026-12-21-screener4-best-buys-forward", day,
    top: [["AAPL", "b", 0.9, 200, 1e9, "usual"], ["MSFT", "b", 0.8, 400, 1e9, "usual"]],
    pool: [["AAPL", 200], ["MSFT", 400], ["NVDA", 100], ["AMZN", 150]],
  };
  await sql.query(`insert into estimates (kind, subject, slot, due_at, quoted, detail) values ('screener4-best-day', 'stocks', $1, now(), 2, $2::jsonb)`, [day, JSON.stringify(detail)]);
  const close = (s: string, d: string, c: number) => sql.query(`insert into closes_daily (symbol, day, close) values ($1, $2::date, $3)`, [s, d, c]);
  for (const [s, c] of [["SPY", 600], ["AAPL", 200], ["MSFT", 400], ["NVDA", 100], ["AMZN", 150]] as const) await close(s, day, c);
  const early = await bestFirstGrade(sql, now);
  assert.ok(!("error" in early.firstRead), JSON.stringify(early.firstRead));
  if ("error" in early.firstRead) return;
  assert.deepEqual(early.firstRead.sessions, [], "no read before the 5-session close is stored");
  // SPY +1%; AAPL +5%, MSFT +1%, NVDA -1%, AMZN +2%.
  for (const [s, c] of [["SPY", 606], ["AAPL", 210], ["MSFT", 404], ["NVDA", 99], ["AMZN", 153]] as const) await close(s, h5, c);
  const before = await bestFirstGrade(sql, now);
  if ("error" in before.firstRead) throw new Error(before.firstRead.error);
  const [b] = before.firstRead.sessions;
  assert.equal(b.state, "would grade");
  assert.equal(b.horizonDay, h5);
  assert.equal(b.top?.n, 2);
  assert.equal(b.top?.hits, 1, "AAPL beats SPY after costs; MSFT's 0% before costs is -0.5% after");
  assert.ok(Math.abs((b.top?.mean ?? 0) - 0.015) < 1e-6, `top mean ${b.top?.mean}`);
  // Base rate over the pool: AAPL +3.5%, MSFT -0.5%, NVDA -2.5%, AMZN +0.5% after costs: 2 of 4 beat SPY.
  assert.deepEqual(b.baseRate && { pool: b.baseRate.pool, labelled: b.baseRate.labelled, beat: b.baseRate.beat }, { pool: 4, labelled: 4, beat: 0.5 });
  assert.ok(Math.abs((b.baseRate?.mean ?? 0) - 0.0025) < 1e-6);
  const r = await gradeBestRecords(sql, { stored: h5, until: Date.now() + 30_000, today: "2026-12-31", closesFor: (syms, a, z) => labelCloses(sql, syms, a, z), spyFor: (days) => spyOn(sql, days) });
  assert.equal(r.graded, 1);
  const after = await bestFirstGrade(sql, now);
  if ("error" in after.firstRead) throw new Error(after.firstRead.error);
  const [a] = after.firstRead.sessions;
  assert.equal(a.state, "graded");
  assert.deepEqual(a.top, b.top, "the read before the grade is the grade the grader wrote");
  assert.deepEqual(a.placebo, b.placebo);
  assert.equal(after.card?.sessions["5"], 1);
  assert.deepEqual(after.firstRead.card.rows, [
    "5 sessions: 1 graded, too few graded yet (figures from 10 graded sessions)",
    "20 sessions: 0 graded, too few graded yet (figures from 10 graded sessions)",
    "60 sessions: 0 graded, too few graded yet (figures from 10 graded sessions)",
  ]);
  assert.equal(after.firstRead.card.bestBuysLine, "0 graded at 20 sessions, too few graded yet.");
  assert.match(after.firstRead.card.judged, /^not judged yet: .*under 40 graded sessions it reads "too few to tell"/);
  const [kv] = (await sql.query(`select value from kv where key = 'screener4-best-card'`)) as unknown as Array<{ value: { verdict: unknown } }>;
  assert.equal(kv.value.verdict, null, "no verdict is written before the judge date");
});

test("the judged cell's words on and after the judge date", async () => {
  const { judgedWords, cellWords } = await import("./first-read.ts");
  assert.match(judgedWords("2027-06-30", 12), /^due: "too few to tell" \(12 of 40/);
  assert.equal(judgedWords("2027-03-01", 60), "due: judged on its figures");
  assert.equal(cellWords(20, 10), "20 sessions: 10 graded, figures shown");
});
