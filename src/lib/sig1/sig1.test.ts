// sig1 (2026-12-23, signals audit round 1 of 20): tests of this round's fixes. No network: every fetch throws.
import { test } from "node:test";
import assert from "node:assert/strict";
import { aliasImports, migratedDb } from "../test-pglite.ts";
import { nextSession, previousSession } from "../nyse-calendar.ts";

globalThis.fetch = (async (u: unknown) => {
  throw new Error(`sig1 test: no real request (${String(u).slice(0, 80)})`);
}) as typeof fetch;
aliasImports();

const DV = await import("./dollar-volume.ts");
// audit26: the grader's 30 s budget is read on the wall clock, which runs on while the Mac sleeps (one preship run took
// 3,681 s across a sleep). These tests do not test the budget, so they give one no sleep can spend.
const NO_WALL_BUDGET = 7 * 86_400_000;

function sessionsTo(day: string, n: number): string[] {
  const out: string[] = [];
  let d = day;
  for (let i = 0; i < n; i++) { out.unshift(d); d = previousSession(d); }
  return out;
}

test("dollar volume: a session with no stored volume is missing, never 0; under 10 stored of 20 is no figure", () => {
  const days = sessionsTo("2026-12-22", 20);
  const rows = days.map((d, i) => ({ day: d, close: 10, volume: i < 12 ? 200_000 : null }));
  assert.equal(DV.medianDollarVolume(rows, days), 2_000_000);
  assert.equal(DV.medianDollarVolume(rows.slice(0, 9), days), null);
  // The live closes_daily shape (every volume null): the old reading, close x coalesce(volume, 0), gave $0 a day
  // (so every stock failed the $1M floor); now it is no figure, said as "volume not stored".
  const live = days.map((d) => ({ day: d, close: 10, volume: null }));
  assert.equal(DV.median(live.map((r) => r.close * (r.volume ?? 0))), 0);
  assert.equal(DV.medianDollarVolume(live, days), null);
  // Rows outside the window and duplicate days are not counted.
  assert.equal(DV.dollarVolumesOn([...rows, { day: "2026-01-02", close: 10, volume: 1 }, { day: days[0], close: 99, volume: 9 }], days).length, 12);
});

test("dollar volume: Marketstack's rows first; the Screener's pack only when Marketstack holds too few and the pack more", () => {
  const days = sessionsTo("2026-12-22", 20);
  const ms = days.slice(-12).map((d) => ({ day: d, close: 5, volume: 1e6 }));
  const pack = days.map((d) => ({ day: d, close: 5, volume: 1e5 }));
  assert.deepEqual(DV.pickDollarVolume(ms, pack, days), { dv: 5e6, source: "marketstack", stored: 12 });
  assert.deepEqual(DV.pickDollarVolume(ms.slice(-3), pack, days), { dv: 5e5, source: "pack", stored: 20 });
  assert.deepEqual(DV.pickDollarVolume([], pack.slice(-4), days), { dv: null, source: null, stored: 4 });
});

test("insider clusters: a cluster among $1M-a-day names is eligible from stored volumes; one written ineligible by the zero volume is decided again once", async () => {
  const sql = await migratedDb();
  const R = await import("../ratings6/insider-grade.server.ts");
  const G = await import("../ratings6/insider-grade.ts");
  const fire = "2027-01-05";
  const days = [...sessionsTo(fire, 60), nextSession(fire)];
  // closes_daily as the live store writes it: closes, volume null.
  for (const s of ["SPY", "AAA", "BBB"]) {
    await sql`insert into closes_daily (symbol, day, close, volume, adj_factor, source) select ${s}, d::date, 20, null, 1, 'test' from unnest(${days}::text[]) as d`;
  }
  // Marketstack's daily rows hold AAA's volume (20 x 100,000 = $2M a day); BBB has none.
  await sql`insert into marketstack_eod (symbol, day, close, volume) select 'AAA', d::date, 20, 100000 from unnest(${days.slice(-25)}::text[]) as d`;
  // Three owners buy AAA (and BBB) on the session before; filed and accepted that evening, stored then.
  const tradeDay = previousSession(fire);
  let seq = 0;
  for (const s of ["AAA", "BBB"]) for (const owner of ["Ann", "Bob", "Cy"]) {
    const acc = `${s}-${owner}`;
    // earn3: stored right (noon in New York), read by these two records as they were registered: 17:00, after the close.
    await sql`insert into sec_filings (cik, accession, form, filed, accepted_at, accepted_raw) values ('1', ${acc}, '4', ${tradeDay}::date, ${`${tradeDay}T17:00:00Z`}::timestamptz, ${`${tradeDay}T17:00:00.000Z`})`;
    await sql`insert into insider_trades (accession, seq, symbol, filed, owner, trade_day, code, acquired, shares, price, plan, first_seen)
      values (${acc}, ${seq++}, ${s}, ${tradeDay}::date, ${owner}, ${tradeDay}::date, 'P', true, 5000, 20, false, ${`${tradeDay}T23:00:00Z`}::timestamptz)`;
  }
  // BBB's row was already written by the old code: ineligible with a zero volume, no label.
  await sql`insert into estimates (kind, subject, slot, due_at, quoted, detail) values (${G.IC.kind}, 'BBB', ${fire}, now(), 20,
    ${JSON.stringify({ registerId: G.IC.registerId, symbol: "BBB", day: fire, close: 20, dv: 0, cost: 0.01, why: R.INELIGIBLE })}::jsonb)`;
  await sql`insert into marketstack_eod (symbol, day, close, volume) select 'BBB', d::date, 20, 500000 from unnest(${days.slice(-25)}::text[]) as d`;
  const run = await R.runInsiderGrade(sql, { budgetMs: NO_WALL_BUDGET, now: new Date(`${nextSession(fire)}T23:00:00Z`) });
  assert.equal(run.clusters, 2, run.note);
  assert.match(run.note, /1 decided again with stored dollar volume/);
  const got = new Map((await sql<{ subject: string; detail: { dv: number | null; why: string | null; redecided?: boolean } }>`select subject, detail from estimates where kind = ${G.IC.kind}`).map((r) => [r.subject, r.detail]));
  assert.equal(got.get("AAA")?.why, null);
  assert.equal(got.get("AAA")?.dv, 2_000_000);
  assert.equal(got.get("BBB")?.why, null);
  assert.equal(got.get("BBB")?.dv, 10_000_000);
  assert.equal(got.get("BBB")?.redecided, true);
  // Decided once only.
  const again = await R.runInsiderGrade(sql, { budgetMs: NO_WALL_BUDGET, now: new Date(`${nextSession(fire)}T23:30:00Z`) });
  assert.doesNotMatch(again.note, /decided again/);
});

test("insider evidence: a purchase counts for a session only when known by its close; an empty owner is not an insider", async () => {
  const { insidersKnownBy } = await import("./insider-known.ts");
  const { knownSession } = await import("../ratings6/insider-grade.server.ts");
  const last = "2026-12-18";
  const rows = [
    { symbol: "X", owner: "Jane Roe", tradeDay: "2026-12-01", knownSession: knownSession("2026-12-02T21:00:00Z", "2026-12-02", "2026-12-03T00:00:00Z") },
    { symbol: "X", owner: "John Doe", tradeDay: "2026-11-20", knownSession: knownSession(null, "2026-11-21", "2026-11-25T00:00:00Z") },
    // Accepted at 18:30 ET on the 18th, after the close: known on the 21st (the next session), so not for the 18th's record.
    { symbol: "X", owner: "Late Filer", tradeDay: "2026-12-17", knownSession: knownSession("2026-12-18T23:30:00Z", "2026-12-18", "2026-12-18T23:31:00Z") },
    { symbol: "X", owner: " ", tradeDay: "2026-12-10", knownSession: "2026-12-11" },
    { symbol: "Y", owner: "Old", tradeDay: "2026-09-01", knownSession: "2026-09-02" },
  ];
  const got = insidersKnownBy(rows, last, "2026-09-19");
  // Before (trade day only, count(distinct owner)): X read 4 insiders, one known only after the close and one empty.
  assert.deepEqual(got.get("X"), { n: 2, day: "2026-12-01" });
  assert.equal(got.has("Y"), false);
  assert.equal(insidersKnownBy(rows, "2026-12-21", "2026-09-22").get("X")?.n, 3);
});

test("insider column: 'none filed' only from a Form 4 list read in the 30 days to the close", async () => {
  const { insiderZeroOk } = await import("../screener-every.server.ts");
  assert.equal(insiderZeroOk("2026-12-16", "2026-12-22"), true);
  assert.equal(insiderZeroOk("2026-11-22", "2026-12-22"), true);
  assert.equal(insiderZeroOk("2026-08-14", "2026-12-22"), false);
});

test("the shown words agree with the register: the picks engine's history tests did not pass; the passes now worded 'not after correction' do not survive it", async () => {
  const { readFileSync } = await import("node:fs");
  const { verdictFor } = await import("../test-ledger.ts");
  const { PICKS_ENGINE_HISTORY, wording } = await import("../top-picks.ts");
  const { correctionOf, passWord } = await import("./correction.ts");
  const reg = JSON.parse(readFileSync(new URL("../../../research/register.json", import.meta.url), "utf8")).entries;
  for (const id of PICKS_ENGINE_HISTORY) assert.equal((await verdictFor(id, reg)).verdict, "did not pass", id);
  assert.match(wording("stocks", "collecting").text, /did not pass its history tests/);
  for (const id of ["2026-12-05-breakout-rules-history", "2026-12-02-rule-sweep", "2026-12-07-explosive-direction-logit-history", "2026-12-05-options-lean-history"]) {
    assert.equal(correctionOf(id).state, "does not survive", id);
    assert.match(passWord(id), /not after correction/);
  }
  assert.equal(correctionOf("2026-12-02-cheap-stock-jump").state, "survives");
  assert.equal(passWord("2026-12-02-cheap-stock-jump"), "passed");
});

test("reasons: the trend, MACD and RSI parts carry their own no-edge result; other reasons are unchanged", async () => {
  const { tagReason, partVerdict } = await import("./reason-parts.ts");
  assert.equal(partVerdict("MACD above its signal"), "no edge");
  assert.equal(tagReason("Uptrend (price above its 50- and 200-day averages)"), "Uptrend (price above its 50- and 200-day averages; no edge alone)");
  assert.equal(tagReason("RSI 61"), "RSI 61 (no edge alone)");
  assert.equal(tagReason("3 insiders bought in 90 days"), "3 insiders bought in 90 days");
});

test("Best buys: a t is shown only from twice the horizon in graded sessions", async () => {
  const { showT } = await import("../screener-best.ts");
  assert.equal(showT(10, 20), false);
  assert.equal(showT(40, 20), true);
  assert.equal(showT(59, 60), false);
  assert.equal(showT(10, 5), true);
});
