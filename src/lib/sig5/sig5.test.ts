// sig5 (2026-12-24, signals audit round 5 of 20): tests of this round's fixes. No network: every fetch throws.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { aliasImports, migratedDb } from "../test-pglite.ts";
import { addDays, nextSession } from "../nyse-calendar.ts";

globalThis.fetch = (async (u: unknown) => {
  throw new Error(`sig5 test: no real request (${String(u).slice(0, 80)})`);
}) as typeof fetch;
aliasImports();

const read = (p: string) => readFileSync(new URL(`../../../${p}`, import.meta.url), "utf8");

test("picks deadline: the next month's first NYSE session at 13:30 UTC (2026-12: 2027-01-04, not the 01-01 holiday)", async () => {
  const { writeDeadline } = await import("../picks.server.ts");
  const { monthWindow } = await import("./picks-readiness.server.ts");
  assert.equal(writeDeadline("2026-12"), "2027-01-04T13:30:00.000Z", "before: 2027-01-01T13:30:00.000Z, the first weekday");
  assert.equal(writeDeadline("2027-01"), "2027-02-01T13:30:00.000Z", "a month starting on a session is unchanged");
  assert.equal(writeDeadline("2027-04"), "2027-05-03T13:30:00.000Z", "a weekend start moves to Monday, as before");
  assert.equal(writeDeadline("2027-12"), "2028-01-03T13:30:00.000Z", "2028-01-01 is a Saturday: Monday");
  const w = monthWindow("2026-12");
  assert.deepEqual([w.opens, w.deadline, w.hours], ["2027-01-01T00:00:00.000Z", "2027-01-04T13:30:00.000Z", 85.5], "before: 13.5 hours");
});

test("picks: no live month-end is due until 2027-01-01; the history holds 2026-11 (why no rule flags are stored yet)", async () => {
  const sql = await migratedDb();
  const { stepPicks } = await import("../picks.server.ts");
  const note = await stepPicks(sql, new Date("2026-12-24T09:30:00Z"), { fetch: () => Promise.reject(new Error("no fetch")), pauseMs: 0 });
  assert.equal(note, "picks: history already holds 2026-11; the first live month-end is 2026-12");
  assert.equal((await sql`select 1 from estimates where kind in ('rule-flag', 'picks-list')`).length, 0);
  const { picksReadiness } = await import("./picks-readiness.server.ts");
  const r = await picksReadiness(sql, new Date("2026-12-24T09:30:00Z"));
  assert.deepEqual([r.lastAct, r.nextMonth, r.firstLiveDue, r.window.deadline], ["2026-11", "2026-12", true, "2027-01-04T13:30:00.000Z"]);
  assert.ok(r.requests.monthly > 100, "the month-end reads every site stock's five years of month-end closes, 20 a request");
  assert.equal(r.refusalCoversWindowOpen, false);
  await sql`insert into kv (key, value, at) values ('model-portfolio-refusal', ${JSON.stringify({ host: "query1.finance.yahoo.com", status: 429, at: "2026-12-31T23:00:00.000Z" })}::jsonb, now())`;
  assert.equal((await picksReadiness(sql, new Date("2026-12-31T23:30:00Z"))).refusalCoversWindowOpen, true, "a refusal an hour before the month flips pauses its first reads");
});

test("picks budget: the month-end reads keep to the collector's deadline, at most 20 s", async () => {
  const { picksBudget } = await import("./picks-budget.ts");
  const t = 1_000_000;
  assert.equal(picksBudget(t + 7_000, t), 4_000, "before: 20 s whatever was left (a start with 7 s left ran 13 s past it)");
  assert.equal(picksBudget(t + 60_000, t), 20_000);
  assert.equal(picksBudget(t - 1, t), 0, "past the deadline: one pass only (stepPicks always makes one)");
  assert.equal(picksBudget(Number.NaN, t), 0);
  assert.match(read("src/lib/ledger.server.ts"), /picks: async \(until\) => \(await import\("@\/lib\/picks\.server"\)\)\.stepPicks\(sql, new Date\(\), \{ budgetMs: \(await import\("@\/lib\/sig5\/picks-budget"\)\)\.picksBudget\(until, Date\.now\(\)\) \}\)/);
});

test("picks readiness: the stock Picks notes are told from the bets run's", async () => {
  const { picksNotes } = await import("./picks-readiness.server.ts");
  const n = "via schedule · prices 12 · picks: history already holds 2026-11; the first live month-end is 2026-12 (0.1 s) · bet models: ran recently · picks: 1 bet candidates of 4 ranked · picks: ran recently";
  assert.deepEqual(picksNotes(n), ["picks: history already holds 2026-11; the first live month-end is 2026-12 (0.1 s)"]);
  assert.deepEqual(picksNotes("picks 2026-12: month-end prices for 400 stocks read, 104 requests to go (19 s) · board 3"), ["picks 2026-12: month-end prices for 400 stocks read, 104 requests to go (19 s)"]);
  assert.deepEqual(picksNotes("picks skipped: out of time (4.1 s left)"), ["picks skipped: out of time (4.1 s left)"]);
});

// A short-interest record 20 sessions old, with closes for every name: two risers, two fallers, controls.
async function siFixture() {
  const sql = await migratedDb();
  const entry = "2026-10-01";
  const days: string[] = [];
  let d = addDays(entry, -100);
  while (d <= entry) {
    days.push(d);
    d = nextSession(d);
  }
  const { sessionAfter } = await import("../signals/forward.ts");
  const h = sessionAfter(entry, 20);
  while (days[days.length - 1] < h) days.push(nextSession(days[days.length - 1]));
  const names = Array.from({ length: 20 }, (_, i) => `N${String(i).padStart(2, "0")}`);
  const rows: Array<[string, string, number, number]> = [];
  for (const [k, s] of [...names, "SPY"].entries()) {
    const swing = 0.002 + (k % 10) * 0.002;
    days.forEach((day, i) => {
      const drift = s === "N00" || s === "N01" ? (day > entry ? 0.97 : 1) : 1;
      const base = s === "N00" ? 3 : 20;
      rows.push([s, day, base * (1 + swing * Math.sin(i * (1 + k / 7))) * (day > entry && day === h ? drift : 1), s === "N00" ? 10 : 1]);
    });
  }
  await sql`insert into closes_daily (symbol, day, close, adj_factor) select x.s, x.d::date, x.c, x.a from jsonb_to_recordset(${JSON.stringify(rows.map(([s, day, c, a]) => ({ s, d: day, c, a })))}::jsonb) as x(s text, d text, c float8, a float8)`;
  const detail = { registerId: "2026-12-24-sig4-si-change-forward", date: "2026-09-15", prior: "2026-08-29", writtenAt: "2026-09-30T23:00:00.000Z", entry, names: names.map((s, i) => [s, 1 - i / 10, 1]), rise: ["N00", "N01", "N02", "N03"], fall: ["N16", "N17", "N18", "N19"] };
  await sql`insert into estimates (kind, subject, slot, due_at, quoted, detail) values ('sig4-si-change', 'stocks', '2026-09-15', now(), 20, ${JSON.stringify(detail)}::jsonb)`;
  return { sql, h };
}

test("short-interest grade job: a record is graded once at its 20th session, the cost from the entry close as stored, the placebo kept", async () => {
  const { sql, h } = await siFixture();
  const { gradeSiChangeJob } = await import("./si-grade.server.ts");
  const dry = await gradeSiChangeJob(sql, { now: new Date("2026-12-24T10:00:00Z"), dry: true });
  assert.equal(dry.wrote.length, 1);
  assert.equal((await sql`select 1 from estimates where kind = 'sig4-si-change' and graded_at is not null`).length, 0, "the dry run writes nothing");
  const run = await gradeSiChangeJob(sql, { now: new Date("2026-12-24T10:00:00Z") });
  assert.equal(run.graded, 1);
  const [row] = await sql<{ hit: boolean | null; outcome: { horizon: string; graded: boolean; riseN: number; riseCost: number; placebo: unknown[]; rise: number } }>`select hit, outcome from estimates where kind = 'sig4-si-change'`;
  assert.equal(row.outcome.horizon, h);
  assert.equal(row.outcome.graded, true);
  assert.equal(row.outcome.placebo.length, 200);
  // N00 trades at $3 (adjusted $30 after a later 1-for-10): 2% at the site's line, not 0.5%. Mean over 4 risers: (2 + 0.5 x 3) / 4.
  assert.equal(row.outcome.riseCost, 0.00875, "before (split basis): 0.005");
  assert.equal(row.hit, row.outcome.rise < 0);
  assert.equal((await gradeSiChangeJob(sql, { now: new Date("2026-12-24T10:00:00Z") })).wrote.length, 0, "once");
  const judged = await gradeSiChangeJob(sql, { now: new Date("2027-12-31T12:00:00Z") });
  assert.equal(judged.verdict?.verdict, "too few reports, decided nothing");
  const again = await gradeSiChangeJob(sql, { now: new Date("2028-01-05T12:00:00Z") });
  assert.equal(again.judgedNow, false, "judged once");
  // sig4's read-only dry run reads the same cost basis.
  const { siChangeDryRun } = await import("../sig4/si-change.server.ts");
  assert.equal((await siChangeDryRun(sql)).grades[0].riseCost, 0.00875);
});

test("own costs beside the Opportunities and every-listing records: shown only from 10 graded sessions", async () => {
  const L = await import("./own-cost-lines.ts");
  const { RECORD_SHOW_MIN } = await import("../screener-best.ts");
  assert.equal(L.RECORD_SHOW_MIN, RECORD_SHOW_MIN);
  const one = L.oppsOwnCost([["A", 2, "v", 3, "liquid"], ["B", 0, "", 40, "liquid"], ["C", 2, "v", 3, "thin"]], () => true, { agree: { n: 1, mean: 0.02 }, alone: { n: 1, mean: 0.01 } });
  assert.deepEqual([one.agree.ownCost, one.alone.ownCost], [0.01, 0.01], "A at $3: +2% less the 1% extra; B at $40: unchanged; C is thin");
  const s9 = L.oppsOwnCostSummary(Array.from({ length: 9 }, () => ({ ownCost: one })));
  assert.equal(L.oppsOwnCostLine(s9), null, "9 sessions: no line");
  const s10 = L.oppsOwnCostSummary(Array.from({ length: 10 }, () => ({ ownCost: one })));
  assert.match(String(L.oppsOwnCostLine(s10)), /agreeing BUYs \+1\.00% a name vs SPY over 20 sessions, BUYs alone \+1\.00%, difference \+0\.00%, over 10 sessions/);
  const w = L.wideOwnCost([["A", "buyLiquid", 0.02], ["B", "buyThin", 0.5]], new Map([["A", 3], ["B", 3]]));
  assert.deepEqual([w.n, w.ownCost], [1, 0.01]);
  const { recordLine, summarise } = await import("../screener-forward.ts");
  const base = { registerId: "x", at: "", written: 12, firstDay: "2026-12-21", firstGradeDay: "2027-01-21", waiting: 2, s20: summarise([]), s60: null, verdict: null };
  assert.match(String(recordLine({ ...base, graded: 10, ownCost20: L.wideOwnCostSummary(Array.from({ length: 10 }, () => ({ ownCost: w }))) })), /At the site's own trading costs .*liquid BUYs \+1\.00% a name vs SPY over 20 sessions, over 10 sessions/);
  assert.doesNotMatch(String(recordLine({ ...base, graded: 9, ownCost20: L.wideOwnCostSummary(Array.from({ length: 9 }, () => ({ ownCost: w }))) })), /own trading costs|\+1\.00%/);
  // Wiring: each grade keeps its re-read; the record keeps the means; the page shows the line.
  assert.match(read("src/lib/screener-opps.server.ts"), /\.ownCost = oppsOwnCost\(rows,/);
  assert.match(read("src/lib/screener-opps.server.ts"), /ownCost: oppsOwnCostSummary\(outcomes/);
  assert.match(read("src/components/screener-opps.tsx"), /data-opps-own-cost/);
  assert.match(read("src/lib/screener-forward.server.ts"), /\.ownCost = wideOwnCost\(out\.names,/);
});

test("family BH file: sig-12 stays at p = 1 and the note says why (no p changed)", async () => {
  const m = await import("../models4-signals-results.ts");
  const f = m.MODELS4_SIGNALS_RESULTS.familyBh as unknown as { ids: readonly string[]; primaries: ReadonlyArray<number | null>; note: string };
  assert.equal(f.primaries[f.ids.indexOf("sig-12")], null);
  assert.match(f.note, /sig-12 also counts as p = 1: sig2 scored it VOID/);
  assert.match(read("scripts/backtest-models4-signals.mjs"), /sig-12 also counts as p = 1: sig2 scored it VOID/);
});
