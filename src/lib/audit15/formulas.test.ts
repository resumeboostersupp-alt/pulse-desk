// audit15 (formulas): the bet cards' record and break-even recomputed two ways (value-recompute.ts). In-memory
// Postgres (PGLite) with every migration applied; no network: fetch is replaced by one that throws before anything
// runs. Times are relative to the clock (runs the same 120 days on).
//   node --experimental-strip-types --test src/lib/audit15/formulas.test.ts
import test from "node:test";
import assert from "node:assert/strict";

globalThis.fetch = (async (input: string | URL) => {
  throw new Error(`no real network in this test: ${String(input).slice(0, 80)}`);
}) as typeof fetch;

const day = (d: number) => new Date(Date.now() + d * 86400_000).toISOString().slice(0, 10);

test("compareValue names a cell or a quote the two ways work out differently, with both values", async () => {
  const { compareValue, pageCells } = await import("./value-recompute.ts");
  const marks = [
    { venue: "kalshi", id: "KXA-1-B1", question: "KXA-1", subject: "Economy" as never, day: day(-5), closesAt: day(-2), price: 0.3, bid: 0.29, ask: 0.31, feeRate: null, yes: true },
  ];
  const mine = [...pageCells(marks).values()];
  // Yes at 30c (band 2: 25 to 50c) and No at 70c (band 3).
  assert.deepEqual(mine.map((c) => [c.venue, c.band, c.n, c.won, c.q]).sort(), [["kalshi", 2, 1, 1, 1], ["kalshi", 3, 1, 0, 1]]);
  assert.deepEqual(compareValue(marks, mine, [], null).mismatches, []);
  const wrong = mine.map((c) => (c.band === 2 ? { ...c, paid: c.paid + 0.01 } : c));
  const m = compareValue(marks, wrong, [], null).mismatches;
  assert.equal(m.length, 1);
  assert.equal(m[0].key, "kalshi|All|2");
  assert.ok(Math.abs((m[0].recomputed?.paid ?? 0) - (m[0].page?.paid ?? 0) - 0.01) < 1e-12);
  const q = compareValue(marks, mine, [{ venue: "kalshi", id: "X", side: "yes", cost: 0.5, page: 0.5175, recomputed: 0.518 }], null).quotes;
  assert.equal(q.checked, 1);
  assert.equal(q.mismatches.length, 1, "a break-even half a cent off is named");
});

test("the route on stored rows: the site's record and break-even agree with plain SQL (Kalshi's rounding up, a series rate, Polymarket's listed rate and its ceiling, band edges, a one-sided quote)", async () => {
  const { aliasImports, migratedDb } = await import("../test-pglite.ts");
  aliasImports();
  const sql = await migratedDb();
  const close = new Date(Date.now() - 2 * 86400_000).toISOString();
  // venue, id, price, bid, ask, mark fee rate, yes
  const rows: Array<[string, string, number, number, number, number | null, boolean]> = [
    ["kalshi", "KXCPI-26DEC-T3", 0.33, 0.32, 0.34, null, true], // default 0.07: ceil(0.07 x 100 x 0.34 x 0.66 x 100) cents
    ["kalshi", "KXINX-26DEC-B60", 0.5, 0.49, 0.51, 0.035, false], // a series at half the rate
    ["kalshi", "KXHIGH-26DEC-B1", 0.1, 0.095, 0.1, null, false], // Yes at exactly 10c (band 1); No costs 0.905
    ["kalshi", "KXHIGH-26DEC-B2", 0.02, 0.015, 0.02, null, false], // Yes at 2c (band 0), No at 98c (band 5, closed)
    ["polymarket", "0xabc", 0.6, 0.59, 0.61, 0.02, true], // listed rate
    ["polymarket", "0xdef", 0.75, 0.74, 0.76, null, true], // rate unknown: the 5% ceiling; Yes at 75c is band 4
    ["polymarket", "0x000", 0.4, 0.0, 0.41, 0, false], // a rate of 0 listed; No costs 1 - 0 = 1: left out
  ];
  for (const [venue, id, price, bid, ask, rate, yes] of rows) {
    await sql.query(`insert into bet_marks (venue, id, day, price, bid, ask, category, closes_at, fee_rate) values ($1, $2, $3::date, $4, $5, $6, 'Economics', $7, $8)`, [venue, id, day(-6), price, bid, ask, close, rate]);
    await sql.query(`insert into bet_results (venue, id, yes) values ($1, $2, $3)`, [venue, id, yes]);
    await sql.query(`insert into bets (venue, id, event_id, event, outcome, price, bid, ask, volume_day, fee_rate) values ($1, $2, $2, 'e', 'o', $3, $4, $5, 10, $6)`, [venue, id, price, bid, ask, rate]);
  }
  const { readValueCheck } = await import("./value-recompute.server.ts");
  const r = await readValueCheck(sql);
  assert.equal(r.check.rows, 7);
  assert.deepEqual(r.check.mismatches, [], JSON.stringify(r.check.mismatches));
  assert.ok(r.check.cells >= 8, `cells compared: ${r.check.cells}`);
  assert.equal(r.check.quotes.checked, 13, "both sides of seven quotes, less the No that costs a dollar");
  assert.deepEqual(r.check.quotes.mismatches, [], JSON.stringify(r.check.quotes.mismatches));
  assert.equal(r.check.drift, null, "no kept record yet");
  // The kept record one cell off: drift names it, as age, not a fault.
  const { computeValueRecord } = await import("../bet-value.server.ts");
  const rec = await computeValueRecord(sql);
  const cell = rec.cells.find((c) => c.venue === "kalshi" && c.subject === "All" && c.band === 2)!;
  cell.result += 0.1;
  await sql.query(`insert into kv (key, value, at) values ('bet-value-record', $1::jsonb, now())`, [JSON.stringify(rec)]);
  const d = (await readValueCheck(sql)).check.drift!;
  assert.equal(d.cellsMoved, 1);
  assert.equal(d.largest?.key, "kalshi|All|2");
});

test("the edge page's inputs: a fresh build of the edge ledger from today's results files and register gives the page's verdicts, lines and false-discovery family (rows that need the local price caches aside)", async () => {
  // scripts/edge-ledger.mjs reads only checked-in results files, the register and (when present) two local caches; no network.
  const { build } = (await import("../../../scripts/edge-ledger.mjs")) as { build: () => Promise<{ rows: Array<Record<string, unknown>>; family: unknown; notes: string[] }> };
  const { edgeLedger } = await import("../edge-ledger-results.ts");
  const fresh = await build();
  const noCache = fresh.notes.some((n) => /not found/.test(n));
  // The two rows recomputed from caches that only the generating machine holds; with the caches absent they read "not recomputed".
  const CACHED = new Set(noCache ? ["rule-sweep-buy", "history-pre-holiday"] : []);
  assert.deepEqual(fresh.family, edgeLedger.family, "the page's false-discovery family (cells, survivors, Holm) is what the results files give today");
  const kept = new Map(edgeLedger.rows.map((r) => [r.id, r as unknown as Record<string, unknown>]));
  assert.deepEqual(fresh.rows.map((r) => r.id).sort(), [...kept.keys()].sort(), "the same rows");
  const moved: string[] = [];
  for (const r of fresh.rows) {
    if (CACHED.has(String(r.id))) continue;
    const k = kept.get(String(r.id))!;
    for (const f of ["verdict", "verdictRegistered", "survivesCosts", "survivesMultiple", "line", "costs", "multiple", "events"]) if (JSON.stringify(k[f]) !== JSON.stringify(r[f])) moved.push(`${r.id}.${f}: page ${JSON.stringify(k[f]).slice(0, 80)} / fresh ${JSON.stringify(r[f]).slice(0, 80)}`);
  }
  assert.deepEqual(moved, [], "run scripts/edge-ledger.mjs when a results file or a verdict moves");
});
