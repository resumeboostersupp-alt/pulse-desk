// audit14 item 2: the bet cards' base-rate rung recomputed two ways (rates-recompute.ts). In-memory Postgres (PGLite)
// with every migration applied; no network. Times are relative to the clock (runs the same 120 days on).
//   node --experimental-strip-types --test src/lib/audit14/formulas.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { compareRates, COMPARED } from "./rates-recompute.ts";

globalThis.fetch = (async (input: string | URL) => {
  throw new Error(`no real network in this test: ${String(input).slice(0, 80)}`);
}) as typeof fetch;

const day = (d: number) => new Date(Date.now() + d * 86400_000).toISOString().slice(0, 10);

test("compareRates names a cell the two ways count differently, with both values, and leaves family cells to the TS half", () => {
  const marks = [
    { venue: "kalshi", id: "KXA-1-B1", question: "KXA-1", category: "Economics", day: day(-5), closesAt: day(-2), price: 0.35, yes: true },
    { venue: "kalshi", id: "KXA-1-B2", question: "KXA-1", category: "Economics", day: day(-5), closesAt: day(-2), price: 0.65, yes: false },
  ];
  // B1 Yes at 35c won, its No at 65c lost; B2 Yes at 65c lost, its No at 35c won: the 30c band won both, the 60c none.
  const right = [
    { key: "kalshi|a|3", n: 2, won: 2, q: 1 }, { key: "kalshi|a|6", n: 2, won: 0, q: 1 },
    { key: "kalshi|s|KXA|3", n: 2, won: 2, q: 1 }, { key: "kalshi|s|KXA|6", n: 2, won: 0, q: 1 },
  ];
  assert.deepEqual(compareRates(marks, right, null).mismatches, []);
  const wrong = right.map((c) => (c.key === "kalshi|s|KXA|3" ? { ...c, won: 1 } : c));
  const m = compareRates(marks, wrong, null).mismatches;
  assert.equal(m.length, 1);
  assert.deepEqual([m[0].key, m[0].page?.won, m[0].recomputed?.won], ["kalshi|s|KXA|3", 2, 1]);
  assert.equal(COMPARED("kalshi|f|economy|3"), false);
  assert.equal(COMPARED("*|f|economy|3"), false);
  assert.equal(COMPARED("polymarket|a|9"), true);
});

test("the route on stored rows: the site's table and plain SQL agree cell for cell (edges at 2 and 98 cents, both sides, a lower-case series, the last mark a day before the close)", async () => {
  const { aliasImports, migratedDb } = await import("../test-pglite.ts");
  aliasImports();
  const sql = await migratedDb();
  const close = new Date(Date.now() - 2 * 86400_000).toISOString();
  const rows: Array<[string, string, string, number, boolean, string]> = [
    ["kalshi", "KXHIGHNY-26DEC20-B45", day(-6), 0.02, false, "Climate and Weather"], // yes at 2c (band 0), no at 98c (band 9)
    ["kalshi", "KXHIGHNY-26DEC20-B47", day(-6), 0.015, false, "Climate and Weather"], // both sides outside 2-98: only extreme keys
    ["kalshi", "kxlower-1-A", day(-6), 0.1, true, "Sports"], // 0.1 is band 1; 0.9 is band 9
    ["kalshi", "NODASH", day(-6), 0.55, true, "Politics"], // no series
    ["polymarket", "0xabc", day(-6), 0.5, true, "Politics"], // band 5 both sides
    ["polymarket", "0xdef", day(-6), 0.98, true, "Crypto"],
  ];
  for (const [venue, id, d, price, yes, cat] of rows) {
    await sql.query(`insert into bet_marks (venue, id, day, price, bid, ask, category, closes_at) values ($1, $2, $3::date, $4, $4, $4, $5, $6)`, [venue, id, d, price, cat, close]);
    // An earlier mark: RECORD_SQL takes the latest a day before the close, so this one must not count.
    await sql.query(`insert into bet_marks (venue, id, day, price, bid, ask, category, closes_at) values ($1, $2, $3::date - 1, 0.77, 0.77, 0.77, $4, $5)`, [venue, id, d, cat, close]);
    await sql.query(`insert into bet_results (venue, id, yes) values ($1, $2, $3)`, [venue, id, yes]);
  }
  // A mark on the close's own day is left out by RECORD_SQL.
  await sql.query(`insert into bet_marks (venue, id, day, price, bid, ask, category, closes_at) values ('kalshi', 'KXSAME-1-A', $1::date, 0.4, 0.4, 0.4, '', $2)`, [close.slice(0, 10), close]);
  await sql.query(`insert into bet_results (venue, id, yes) values ('kalshi', 'KXSAME-1-A', true)`);
  const { readRatesCheck } = await import("./rates-recompute.server.ts");
  const r = await readRatesCheck(sql);
  assert.equal(r.check.rows, 6);
  assert.deepEqual(r.check.mismatches, [], JSON.stringify(r.check.mismatches));
  assert.ok(r.check.cells >= 8, `cells compared: ${r.check.cells}`);
  assert.equal(r.check.drift, null, "no kept table yet");
  // With a kept table one cell off, the drift names it.
  const { buildBaseRates } = await import("../outside1/ladder.ts");
  const { marksFromRecord, RATES_KEY } = await import("../outside1/ladder.server.ts");
  const { RECORD_SQL } = await import("../bet-value.server.ts");
  const t = buildBaseRates(marksFromRecord((await sql.query(RECORD_SQL)) as Array<Record<string, unknown>>), new Date().toISOString());
  t.cells["polymarket|a|5"] = { n: 2, won: 2, q: 1 };
  await sql.query(`insert into kv (key, value, at) values ($1, $2::jsonb, now())`, [RATES_KEY, JSON.stringify(t)]);
  const d = (await readRatesCheck(sql)).check.drift!;
  assert.equal(d.cellsMoved, 1);
  assert.equal(d.largest?.key, "polymarket|a|5");
});
