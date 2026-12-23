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
    await sql`insert into sec_filings (cik, accession, form, filed, accepted_at) values ('1', ${acc}, '4', ${tradeDay}::date, ${`${tradeDay}T22:00:00Z`}::timestamptz)`;
    await sql`insert into insider_trades (accession, seq, symbol, filed, owner, trade_day, code, acquired, shares, price, plan, first_seen)
      values (${acc}, ${seq++}, ${s}, ${tradeDay}::date, ${owner}, ${tradeDay}::date, 'P', true, 5000, 20, false, ${`${tradeDay}T23:00:00Z`}::timestamptz)`;
  }
  // BBB's row was already written by the old code: ineligible with a zero volume, no label.
  await sql`insert into estimates (kind, subject, slot, due_at, quoted, detail) values (${G.IC.kind}, 'BBB', ${fire}, now(), 20,
    ${JSON.stringify({ registerId: G.IC.registerId, symbol: "BBB", day: fire, close: 20, dv: 0, cost: 0.01, why: R.INELIGIBLE })}::jsonb)`;
  await sql`insert into marketstack_eod (symbol, day, close, volume) select 'BBB', d::date, 20, 500000 from unnest(${days.slice(-25)}::text[]) as d`;
  const run = await R.runInsiderGrade(sql, { now: new Date(`${nextSession(fire)}T23:00:00Z`) });
  assert.equal(run.clusters, 2, run.note);
  assert.match(run.note, /1 decided again with stored dollar volume/);
  const got = new Map((await sql<{ subject: string; detail: { dv: number | null; why: string | null; redecided?: boolean } }>`select subject, detail from estimates where kind = ${G.IC.kind}`).map((r) => [r.subject, r.detail]));
  assert.equal(got.get("AAA")?.why, null);
  assert.equal(got.get("AAA")?.dv, 2_000_000);
  assert.equal(got.get("BBB")?.why, null);
  assert.equal(got.get("BBB")?.dv, 10_000_000);
  assert.equal(got.get("BBB")?.redecided, true);
  // Decided once only.
  const again = await R.runInsiderGrade(sql, { now: new Date(`${nextSession(fire)}T23:30:00Z`) });
  assert.doesNotMatch(again.note, /decided again/);
});
