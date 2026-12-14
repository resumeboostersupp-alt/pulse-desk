// value1: the Undervalued list built from the store, against an in-memory database with every migration applied. No
// host is asked: the step reads kv rows, dividend_profiles and the context tables only.
//
//   node --experimental-strip-types --test src/lib/value/view.server.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { aliasImports, migratedDb } from "../test-pglite.ts";
import { cleanQuery } from "./view.ts";

aliasImports();
const { buildValueView, collectValueView, loadValueFor, loadValuePage, VIEW_KEY } = await import("./view.server.ts");

type Db = Awaited<ReturnType<typeof migratedDb>>;
const keep = (sql: Db, key: string, value: unknown) => sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = now()`;
const NOW = Date.parse("2026-12-12T03:00:00Z");

/** A kept SEC copy: twelve months to 2026-09-30, net income `ni`, 10M shares, F-score `f`. */
function secCopy(ni: number, f: number | null, opts: { finance?: boolean } = {}) {
  const q = (end: string) => ({ end, operatingIncome: 4e6 });
  void opts;
  return {
    at: NOW - 86_400_000, ok: true, cik: "1",
    data: {
      entity: "X", quarters: [q("2025-12-31"), q("2026-03-31"), q("2026-06-30"), q("2026-09-30")], years: [],
      ttm: { end: "2026-09-30", basis: "four quarters", revenue: 110e6, netIncome: ni, eps: null, operatingCashFlow: 20e6, freeCashFlow: 12e6 },
      shares: { value: 10e6, asOf: "2026-10-30", basis: "cover page" },
      latest: { end: "2026-09-30", cash: 30e6, totalDebt: 50e6, netDebt: 20e6, equity: 80e6, totalAssets: 200e6 },
      filed: "2026-11-05", tags: {},
    },
    value: {
      v: 1, readDay: "2026-12-11", years: [],
      balance: { end: "2026-09-30", currentAssets: 60e6, currentLiabilities: 30e6, totalLiabilities: 100e6, retainedEarnings: 40e6, totalAssets: 200e6 },
      quality: { end: "2026-09-30", fscore: f, accruals: -0.02, interestCover: 6, shareChange12m: 0 },
      dilution3y: null,
    },
  };
}

test("the step builds the list, writes value_rows and the month's record once the closes have settled; the page reads, filters and sorts it", async () => {
  const sql = await migratedDb();
  const listings = async () => new Map(["AAA", "BBB", "CCC", "DDD", "EEE", "NOSEC"].map((s) => [s, { n: `${s} Corp`, sec: "Industrials" }]));
  const rows: Record<string, [number, number | null, number | null]> = { AAA: [20, 19, 1e6], BBB: [20, 19, 1e6], CCC: [8, 8, 1e6], DDD: [20, 19, 1e6], EEE: [20, 19, 1e6], NOSEC: [5, 5, 1e6], FUND: [100, 99, 1e6] };
  // Closes kept 10 minutes ago: not settled yet.
  await keep(sql, "day-quotes", { day: "2026-12-11", at: new Date(NOW - 10 * 60_000).toISOString(), rows });
  await keep(sql, "sec-fundamentals:AAA", secCopy(14e6, 7)); // cheapest on earnings, passes
  await keep(sql, "sec-fundamentals:BBB", secCopy(12e6, 2)); // cheap, but F 2: value trap risk
  await keep(sql, "sec-fundamentals:CCC", secCopy(10e6, 6));
  await keep(sql, "sec-fundamentals:DDD", secCopy(8e6, 6));
  await keep(sql, "sec-fundamentals:EEE", secCopy(6e6, 6));
  await keep(sql, "signals1-today", { day: "2026-12-11", all: { AAA: ["buy", 0.5], DDD: ["sell", -0.3] } });
  await sql`insert into insider_trades (accession, seq, symbol, filed, code, shares, price) values ('a1', 1, 'AAA', '2026-12-01', 'P', 1000, 20)`;

  const note = await collectValueView(sql, { now: NOW, listings });
  assert.match(note, /^value view: 5 ranked of 6 listed for 2026-12-11/);
  assert.match(note, /record waits for settled closes/);
  const page = await loadValuePage(sql, cleanQuery({}));
  assert.equal(page.total, 5);
  // BUY first: AAA is rank 1 of 5 (top fifth = 1 name), quality passes, reads Buy.
  assert.equal(page.rows[0].s, "AAA");
  assert.equal(page.rows[0].verdict.buy, true);
  assert.equal(page.rows[0].tilt, 5);
  assert.deepEqual(page.rows[0].ctx.insider, { buys: 1, sells: 0, bought: 20_000, sold: 0, last: "2026-12-01" });
  // the trap ranks last whatever its yields
  assert.equal(page.rows[4].s, "BBB");
  assert.equal(page.rows[4].verdict.reason, "value trap risk");
  assert.equal(page.meta?.buys, 1);
  assert.equal((await loadValuePage(sql, cleanQuery({ buys: true }))).total, 1);
  assert.deepEqual((await loadValuePage(sql, cleanQuery({ price: "u10" }))).rows.map((r) => r.s), ["CCC"]);
  assert.deepEqual((await loadValuePage(sql, cleanQuery({ sort: "pe", dir: "asc" }))).rows.map((r) => r.s), ["CCC", "AAA", "BBB", "DDD", "EEE"]); // P/E 8, 14.3, 16.7, 25, 33.3
  const none = await sql`select count(*)::int as n from estimates where kind = 'value1-month'`;
  assert.equal(Number(none[0].n), 0, "no record from unsettled closes");

  // Stock page: a ranked stock and one with no SEC copy.
  const a = await loadValueFor(sql, "aaa");
  assert.equal(a.row?.s, "AAA");
  assert.equal(a.verdict.buy, true);
  const n = await loadValueFor(sql, "NOSEC");
  assert.equal(n.row, null);
  assert.equal(n.why, "no SEC figures kept for this company");
  assert.equal(n.verdict.line, "Not a buy: missing data (no SEC figures kept for this company).");

  // An hour on, the same closes have settled: the step builds again and writes the month's record once.
  const later = NOW + 61 * 60_000;
  assert.match(await collectValueView(sql, { now: later, listings }), /record 2026-12 \(5\)/);
  const rec = await sql`select slot, detail from estimates where kind = 'value1-month'`;
  assert.equal(rec.length, 1);
  const d = (typeof rec[0].detail === "string" ? JSON.parse(rec[0].detail) : rec[0].detail) as { registerId: string; top: string[]; names: unknown[][]; horizonDay: string };
  assert.equal(d.registerId, "2026-12-14-value1-value-score-forward");
  assert.deepEqual(d.top, ["AAA"]);
  assert.equal(d.names.length, 5);
  assert.equal(d.horizonDay, "2027-03-16");
  // Kept: nothing new, nothing rewritten.
  assert.match(await collectValueView(sql, { now: later + 60_000, listings }), /^value view: kept/);
  await buildValueView(sql, { now: later + 120_000, listings });
  assert.equal((await sql`select count(*)::int as n from estimates where kind = 'value1-month'`)[0].n, 1);
  assert.equal((await sql`select count(*)::int as n from value_rows`)[0].n, 5, "one list: older builds deleted");
  const meta = (await sql`select value from kv where key = ${VIEW_KEY}`)[0].value as { reasons: Array<[string, number]>; coverage: { fscore: number } };
  assert.deepEqual(meta.reasons, [["no SEC figures kept for this company", 1]]);
  assert.equal(meta.coverage.fscore, 5);
});
