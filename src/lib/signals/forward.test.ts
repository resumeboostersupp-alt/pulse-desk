// signals1 stage 2: the grader and the judge of 2026-12-14-signals1-indicator-rule-forward, as registered; the job
// against an in-memory database. No network.
//   node --experimental-strip-types --test src/lib/signals/forward.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { aliasImports, migratedDb } from "../test-pglite.ts";
import { FORWARD_ID, MIN_NAMES, cost, describeAssets, fnv1a, gradeSession, judge, neweyWestT, oneSidedP, sessionAfter, type SessionOutcome } from "./forward.ts";

aliasImports();
const { runSignalsGrade, readSignalsVerdict, VERDICT_KEY } = await import("./grade.server.ts");

test("calendar, hash, Newey-West and p: fixed as registered", () => {
  assert.equal(sessionAfter("2026-12-15", 20), "2027-01-14", "the first window closes on 2027-01-14 (Christmas and New Year skipped)");
  assert.equal(fnv1a("AAPL|2026-12-15"), fnv1a("AAPL|2026-12-15"));
  assert.notEqual(fnv1a("AAPL|2026-12-15"), fnv1a("AAPL|2026-12-16"));
  assert.equal(neweyWestT([1, 1]), null);
  const xs = Array.from({ length: 80 }, (_, i) => 0.01 + (i % 2 ? 0.002 : -0.002));
  assert.ok((neweyWestT(xs) ?? 0) > 2);
  assert.ok(Math.abs(oneSidedP(1.96) - 0.025) < 0.001);
  assert.ok(Math.abs(oneSidedP(-1.96) - 0.975) < 0.001);
  assert.equal(cost(4.99), 0.005);
  assert.equal(cost(5), 0.002);
});

test("one session's labels: excess over SPY after costs; missing closes unlabelled; no SPY, not graded", () => {
  const closes = new Map<string, [number | null, number | null]>([
    ["SPY", [100, 102]],
    ["UP", [10, 11]],
    ["LOW", [4, 4]],
    ["GONE", [20, null]],
  ]);
  const o = gradeSession("2026-12-15", [["UP", "buy", 0.1, 10], ["LOW", "sell", 0.1, 4], ["GONE", "buy", 0, 20]], closes)!;
  assert.equal(o.registerId, FORWARD_ID);
  assert.equal(o.horizonDay, "2027-01-14");
  assert.ok(Math.abs(o.arms.buy.mean! - (0.1 - 0.02 - 0.002)) < 1e-12);
  assert.ok(Math.abs(o.arms.sell.mean! - (0 - 0.02 - 0.005)) < 1e-12);
  assert.equal(o.unlabelled, 1);
  assert.equal(o.arms.buy.n, 1);
  assert.equal(o.placebo.n <= 2, true);
  assert.equal(gradeSession("2026-12-15", [["UP", "buy", 0, 10]], new Map([["UP", [10, 11]]])), null);
});

const session = (i: number, buy: number, sell: number, placebo: number, n = 20): SessionOutcome => ({
  registerId: FORWARD_ID, day: `2027-01-${String(1 + (i % 28)).padStart(2, "0")}`, horizonDay: "x", spy: 0, read: 3 * n, unlabelled: 0,
  arms: { buy: { n, mean: buy, meanBeforeCosts: buy }, sell: { n, mean: sell, meanBeforeCosts: sell }, watch: { n, mean: 0, meanBeforeCosts: 0 }, none: { n: 0, mean: null, meanBeforeCosts: null } },
  placebo: { n, mean: placebo, meanBeforeCosts: null }, names: [],
});

test("the judge: too few to tell, a pass, a fail, and a placebo that voids both arms", () => {
  const few = judge(Array.from({ length: 10 }, (_, i) => session(i, 0.01, -0.01, 0)), "2027-06-30");
  assert.equal(few.verdict, "too few to tell");
  const wiggle = (i: number) => (i % 3 === 0 ? 0.004 : i % 3 === 1 ? -0.003 : 0.001);
  const zero = (i: number) => (i % 2 ? 0.003 : -0.003); // a placebo with mean 0
  const pass = judge(Array.from({ length: 60 }, (_, i) => session(i, 0.01 + wiggle(i), -0.01 + wiggle(i), zero(i))), "2027-03-20");
  assert.equal(pass.arms.buy.verdict, "passed");
  assert.equal(pass.arms.sell.verdict, "passed");
  assert.equal(pass.verdict, "passed");
  assert.ok(pass.arms.buy.names >= MIN_NAMES);
  const fail = judge(Array.from({ length: 60 }, (_, i) => session(i, zero(i) - 0.0005, zero(i) + 0.0005, zero(i))), "2027-06-30");
  assert.equal(fail.verdict, "did not pass");
  const voided = judge(Array.from({ length: 60 }, (_, i) => session(i, 0.01 + wiggle(i), -0.01 + wiggle(i), 0.01 + wiggle(i))), "2027-06-30");
  assert.equal(voided.verdict, "void");
  assert.equal(voided.arms.buy.verdict, "void");
});

test("coins and futures: described only, the return 20 archived bars later by reading", () => {
  const archives = Array.from({ length: 25 }, (_, i) => {
    const day = new Date(Date.UTC(2027, 0, 1 + i)).toISOString().slice(0, 10);
    return { day, rows: [{ s: "BTC-USD", r: (i < 2 ? "buy" : "watch") as "buy" | "watch", close: 100 + i, day }] };
  });
  const d = describeAssets(archives);
  assert.equal(d.buy.names, 2);
  assert.ok(Math.abs(d.buy.mean! - (120 / 100 - 1 + 121 / 101 - 1) / 2) < 1e-12);
  assert.equal(d.watch.names, 3);
});

test("the register and the code agree on the bars", () => {
  const reg = JSON.parse(readFileSync(new URL("../../../research/register.json", import.meta.url), "utf8")) as { entries: Array<Record<string, unknown>> };
  const e = JSON.stringify(reg.entries.find((x) => x.id === FORWARD_ID));
  for (const w of ["0.2%", "0.5%", "under $5", "lag 19", "2027-06-30", "60 sessions", "Under 40", "under 500", "0.025", "20261214", "3.0"]) assert.ok(e.includes(w), w);
});

test("the job: grades a session once its 20th session is stored, leaves the rest waiting, judges once when due", async () => {
  const sql = await migratedDb();
  const D = "2026-12-15";
  const H = sessionAfter(D, 20);
  const later = "2026-12-16";
  const closes = [
    ["SPY", D, 100], ["SPY", H, 101],
    ["UPCO", D, 10], ["UPCO", H, 12],
    ["DNCO", D, 3], ["DNCO", H, 2],
    // dataaudit10 F6: NOPE never gets a horizon close, so the session waits until the store is 3 sessions past H.
    ["SPY", sessionAfter(H, 3), 101],
  ].map(([symbol, day, close]) => ({ symbol, day, close }));
  await sql`insert into closes_daily (symbol, day, close, adj_factor) select symbol, day::date, close, 1 from jsonb_to_recordset(${JSON.stringify(closes)}::jsonb) as t(symbol text, day text, close float8)`;
  for (const [day, rows] of [[D, [["UPCO", "buy", 0.2, 10], ["DNCO", "sell", 0.3, 3], ["NOPE", "watch", 1, 7]]], [later, [["UPCO", "buy", 0.2, 10]]]] as const) {
    await sql`insert into estimates (kind, subject, slot, due_at, quoted, detail) values ('signals1-day', 'stocks', ${day}, now(), 3, ${JSON.stringify({ registerId: FORWARD_ID, day, rows })}::jsonb)`;
  }
  await sql`insert into kv (key, value, at) values ('signals1-assets', ${JSON.stringify({ day: D, at: "x", rows: [{ s: "BTC-USD", n: "Bitcoin", r: "buy", score: 0.1, why: "", rule: "", tested: false, close: 100, day: D }] })}::jsonb, now())`;
  const run = await runSignalsGrade(sql, { now: new Date("2027-01-20T22:03:00Z") });
  const [{ k }] = await sql<{ k: number }>`select count(*)::int as k from estimates where kind = 'signals1-assets-day'`;
  assert.equal(k, 1, "the coins' readings are archived once per stored day");
  assert.equal(run.graded, 1);
  assert.equal(run.waiting, 1, "2026-12-16's 20th session is not stored");
  assert.equal(run.judged, null);
  const [g] = await sql<{ outcome: SessionOutcome; graded_at: unknown }>`select outcome, graded_at from estimates where kind = 'signals1-day' and slot = ${D}`;
  assert.ok(g.graded_at);
  assert.ok(Math.abs(g.outcome.arms.buy.mean! - (0.2 - 0.01 - 0.002)) < 1e-9);
  assert.ok(Math.abs(g.outcome.arms.sell.mean! - (2 / 3 - 1 - 0.01 - 0.005)) < 1e-9);
  assert.equal(g.outcome.unlabelled, 1);
  // Graded rows are never rewritten; nothing is judged before it is due.
  assert.equal((await runSignalsGrade(sql, { now: new Date("2027-01-21T22:03:00Z") })).graded, 0);
  assert.equal(await readSignalsVerdict(sql), null);
  // Due on 2027-06-30: judged once (too few sessions), and never written again.
  const due = await runSignalsGrade(sql, { now: new Date("2027-06-30T22:03:00Z") });
  assert.equal(due.judged, "too few to tell");
  const v = (await readSignalsVerdict(sql))! as Awaited<ReturnType<typeof readSignalsVerdict>> & { written: number; assets: Record<string, { names: number }> };
  assert.equal(v.registerId, FORWARD_ID);
  assert.equal(v.written, 2, "sessions written, as mustAlsoReport asks");
  assert.equal(v.sessions, 1);
  assert.ok(v.arms.buy.meanBeforeCosts != null);
  assert.equal(v.assets.buy.names, 0, "coins are described only, from the archive");
  const again = await runSignalsGrade(sql, { now: new Date("2027-07-01T22:03:00Z") });
  assert.equal(again.judged, null);
  assert.match(again.note, /already judged/);
  const [{ n }] = await sql<{ n: number }>`select count(*)::int as n from kv where key = ${VERDICT_KEY}`;
  assert.equal(n, 1);
});

test("the job is its own /api/jobs mode and workflow, inside the write window, Bearer from the CRON_SECRET secret, never a collector step", () => {
  const jobs = readFileSync(new URL("../../routes/api/jobs.ts", import.meta.url), "utf8");
  assert.match(jobs, /modeArg === "signals1-grade"/);
  const wf = readFileSync(new URL("../../../.github/workflows/signals1-grade.yml", import.meta.url), "utf8");
  assert.match(wf, /cron: "3 22 \* \* \*"/);
  assert.match(wf, /CRON_SECRET: \$\{\{ secrets\.CRON_SECRET \}\}/);
  assert.match(wf, /Authorization: Bearer \$CRON_SECRET/);
  assert.match(wf, /mode=signals1-grade/);
  const lanes = readFileSync(new URL("../jobs/lanes.ts", import.meta.url), "utf8");
  assert.doesNotMatch(lanes, /signals1 grade|signals1-grade/);
  const ledger = readFileSync(new URL("../ledger.server.ts", import.meta.url), "utf8");
  assert.doesNotMatch(ledger, /runSignalsGrade/);
});
