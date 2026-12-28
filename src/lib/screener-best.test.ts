// screener4 stage BEST: the Best buys order, the daily report card and its grading at 5, 20 and 60 sessions, and each
// record's line. Made-up stores; no outside host; dates injected.
//
//   node --experimental-strip-types --test src/lib/screener-best.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { migratedDb, storeShownBuys } from "./test-pglite.ts";
import { BEST_TOP, bestRecordOf, cellOf, gradeBest, judgeBest, rankBest, ruleLineText, type BestInput, type BestOutcome } from "./screener-best.ts";
import { OUTSIDE_RECORD_NOTE } from "./screener-scan.ts";
import { neweyWestT } from "./signals/forward.ts";

const base = (symbol: string, o: Partial<BestInput> = {}): BestInput => ({
  symbol, name: symbol, close: 10, day: "2027-01-05", verdict: 1, liquidity: "liquid", dollarVol: 5e6, value: false, insiders: null, laggard: false, inScan: false, sector: null, reason: null, passing: [], ...o,
});

test("best buys: a passing rule first, then BUYs under a forward test by agreeing readings, then BUYs outside any record; tradable first in each", () => {
  const r = rankBest([
    base("OUT", { reason: `x ${OUTSIDE_RECORD_NOTE}`, value: true, insiders: 5 }),
    base("ONE"),
    base("TWO", { value: true }),
    base("THIN", { liquidity: "thin", value: true, insiders: 3 }),
    base("PASS", { inScan: true, passing: ["2026-01-01-some-rule"] }),
    base("BIG", { dollarVol: 9e9 }),
  ]);
  assert.deepEqual(r.map((b) => `${b.symbol}:${b.tier}`), ["PASS:a", "TWO:b", "BIG:b", "ONE:b", "THIN:b", "OUT:c"]);
  assert.equal(r[0].recordId, "2026-01-01-some-rule");
  assert.equal(r[1].recordId, "2026-12-20-screener2-wide-indicator-forward");
  assert.match(r[1].why, /under a registered forward test; 1 other independent reading agrees\./);
  assert.match(r[4].why, /hard to trade/);
  assert.match(r[5].why, /outside any registered record/);
  const d = bestRecordOf("2027-01-05", r);
  assert.deepEqual(d.top.map((x) => x[0]), ["PASS", "TWO", "BIG", "ONE", "OUT"], "tradable names only, at most ten");
  assert.equal(d.pool.length, 5);
  assert.ok(d.top.length <= BEST_TOP);
});

test("best buys grading: each name against SPY after costs; placebo from the pool; judged once on the 20-session cell", () => {
  const d = { registerId: "x", day: "2027-01-05", top: [["A", "b", 1, 10], ["B", "b", 1, 4], ["C", "b", 1, 10]] as Array<[string, "b", number, number]>, pool: [["A", 10], ["B", 4], ["C", 10], ["D", 10]] as Array<[string, number]> };
  const closes = new Map<string, [number | null, number | null]>([["A", [10, 11]], ["B", [4, 4]], ["D", [10, 10]]]);
  const o = gradeBest(d, 20, "2027-02-03", closes, [500, 505])!;
  assert.equal(o.top.n, 2);
  assert.equal(o.unlabelled, 1);
  assert.ok(Math.abs(o.top.mean! - ((0.1 - 0.01 - 0.005) + (0 - 0.01 - 0.01)) / 2) < 1e-9);
  assert.equal(o.top.hits, 1);
  assert.equal(o.placebo.n <= 3, true);
  assert.equal(gradeBest(d, 20, "2027-02-03", closes, [null, 505]), null, "no SPY close: not graded");
  const mk = (m: number, i: number): BestOutcome => ({ ...o, day: `d${i}`, top: { n: 10, mean: m, meanBeforeCosts: m + 0.01, hits: 6 }, placebo: { n: 10, mean: i % 2 ? 0.001 : -0.001 } });
  const noisy = (i: number) => ((i * 7919) % 13) / 13 - 0.5;
  const good = cellOf(Array.from({ length: 60 }, (_, i) => mk(0.01 + noisy(i) * 0.004, i)), neweyWestT);
  assert.equal(judgeBest(good, "2027-04-01").verdict, "passed");
  assert.equal(good.hitRate, 0.6);
  assert.equal(judgeBest(cellOf(Array.from({ length: 60 }, (_, i) => mk(-0.01 + noisy(i) * 0.004, i)), neweyWestT), "2027-04-01").verdict, "did not pass");
  assert.equal(judgeBest(cellOf(Array.from({ length: 20 }, (_, i) => mk(0.01, i)), neweyWestT), "2027-06-30").verdict, "too few to tell");
  assert.match(ruleLineText({ registerId: "r", label: "Rule", status: "running", graded: 3, names: 40, hitRate: 0.5, mean: 0.01, horizon: "20 sessions" }), /Rule: forward record running, not judged; 3 sessions graded, too few graded yet/);
  assert.equal(ruleLineText({ registerId: "r", label: "Rule", status: "did not pass", graded: 50, names: 4000, hitRate: 0.48, mean: -0.0031, horizon: "20 sessions" }), "Rule: judged: did not pass; 50 sessions graded, 4,000 names, 48% beat SPY, −0.31% a name vs SPY after costs (20 sessions).");
});

test("best buys page and report card: written once a session after it settles, graded 5, 20 and 60 sessions on by the Screener's job", async () => {
  const sql = await migratedDb();
  const { bestPage, writeBest, readBestCard } = await import("./screener-best.server.ts");
  const { writePacks } = await import("./screener-every.server.ts");
  const { runScreenerGrade } = await import("./screener-forward.server.ts");
  const { previousSession, sessionCloseMs } = await import("./nyse-calendar.ts");
  const { sessionAfter } = await import("./signals/forward.ts");
  const now = new Date("2027-06-01T15:00:00Z");
  let day = previousSession(now.toISOString().slice(0, 10));
  for (let i = 0; i < 70; i++) day = previousSession(day);
  await sql`insert into screener_rows (symbol, name, venue, exchange, kind, band, close, day, verdict, liquidity, dollar_vol, insider_buys, in_scan, reason) values
    ('AGR', 'Agree Co', 'listed', 'nyse', 'stock', 'mid', 10, ${day}::date, 1, 'liquid', 5000000, 2, false, null),
    ('ALN', 'Alone Co', 'listed', 'nasdaq', 'stock', 'mid', 10, ${day}::date, 2, 'liquid', 9000000, null, true, null),
    ('ZLNG', 'Long Co', 'listed', 'nasdaq', 'stock', 'mid', 10, ${day}::date, 1, 'liquid', 9000000, 3, false, ${`x ${OUTSIDE_RECORD_NOTE}`}),
    ('TIN', 'Tiny Co', 'otc', 'otc', 'stock', 'nano', 1, ${day}::date, 1, 'very-thin', 20000, 4, false, null)`;
  const at = (sessionCloseMs(day) ?? 0) + 9 * 3600_000;
  assert.deepEqual((await bestPage(sql, at)).rows, [], "buys6: no BUY before the session is checked against the stricter rule");
  await storeShownBuys(sql, day, ["AGR", "ALN", "ZLNG", "TIN"]);
  const p = await bestPage(sql, at);
  assert.deepEqual(p.rows.map((b) => b.symbol), ["AGR", "ALN", "ZLNG"]);
  assert.deepEqual(p.byTier, { a: 0, b: 3, c: 1 });
  assert.equal(p.card, null);
  assert.equal(await writeBest(sql, day, at - 2 * 3600_000), "", "waits 8 hours after the close");
  assert.match(await writeBest(sql, day, at), /best buys report card written \(3 names, pool 3\)/);
  assert.equal(await writeBest(sql, day, at + 1000), "", "once a session");
  const hs = [5, 20, 60].map((h) => sessionAfter(day, h));
  const days = [day, ...hs];
  await sql`insert into closes_daily (symbol, day, close, source) select 'SPY', x.d::date, 500, 'test' from unnest(${days}::text[]) as x(d)`;
  await writePacks(sql, [
    { symbol: "AGR", pack: { d: days, c: [10, 10.5, 12, 13], v: [1, 1, 1, 1] }, longRead: day, reseed: false },
    { symbol: "ALN", pack: { d: days, c: [10, 10, 10.5, 11], v: [1, 1, 1, 1] }, longRead: day, reseed: false },
    { symbol: "ZLNG", pack: { d: days, c: [10, 9, 9, 9], v: [1, 1, 1, 1] }, longRead: day, reseed: false },
  ]);
  const run = await runScreenerGrade(sql, { now });
  assert.match(run.note, /best buys: 3 graded, 0 waiting/);
  const card = (await readBestCard(sql))!;
  assert.equal(card.written, 1);
  assert.equal(card.cells[20].sessions, 1);
  assert.ok(Math.abs(card.cells[20].mean! - ((0.2 - 0.005) + (0.05 - 0.005) + (-0.1 - 0.005)) / 3) < 1e-9);
  assert.equal(card.verdict, null);
  const [{ graded }] = await sql<{ graded: boolean }>`select graded_at is not null as graded from estimates where kind = 'screener4-best-day'`;
  assert.equal(graded, true, "closed once its 60-session outcome is written");
  assert.match((await runScreenerGrade(sql, { now })).note, /best buys: 0 graded, 0 waiting/, "each outcome written once");
  const p2 = await bestPage(sql, at);
  assert.equal(p2.rules.length, 3);
  assert.match(p2.rules[0].line, /Indicator rule, \$1B\+ scan stocks: forward record running, not judged; too few graded yet/);
});
