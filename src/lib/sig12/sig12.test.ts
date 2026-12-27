// sig12: the hand checks of Screen everything's history fields and the blank-check BUY count (hand.ts,
// checks.server.ts), against an in-memory migrated database. No network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { aliasImports, DB_STUB, migratedDb } from "../test-pglite.ts";
import { previousSession } from "../nyse-calendar.ts";

aliasImports({ "@/lib/db": DB_STUB });
const { blankCheckName, compareFields, countBlankChecks, historyByHand, inTrustBand, spikesOf, symbolsIn, wilderByHand } = await import("./hand.ts");
const { runSig12, cleanList } = await import("./checks.server.ts");
const { computeHistory, HISTORY_KEY } = await import("../screen-all.server.ts");
const { rsi } = await import("../indicators.ts");

const DAY = "2026-12-18";
const sessions = (n: number, last = DAY) => {
  const out: string[] = [];
  let d = last;
  for (let i = 0; i < n; i++) {
    out.unshift(d);
    d = previousSession(d);
  }
  return out;
};
// A fixed pseudo-random walk, so the figures are not round numbers.
const walk = (n: number, seed: number, start = 50) => {
  let x = seed;
  let c = start;
  return Array.from({ length: n }, () => {
    x = (x * 1103515245 + 12345) % 2147483648;
    c *= 1 + ((x / 2147483648) - 0.5) * 0.06;
    return c;
  });
};

test("Wilder's RSI by hand equals the site's indicator on random walks, flat runs and a run of gains", () => {
  for (const seed of [1, 7, 42, 99, 1234]) {
    const c = walk(100, seed);
    const a = wilderByHand(c);
    const b = rsi(c, 14).at(-1);
    assert.ok(a != null && b != null && Math.abs(a - b) < 1e-9, `seed ${seed}: ${a} vs ${b}`);
  }
  assert.equal(wilderByHand(Array(30).fill(10)), 50);
  assert.equal(wilderByHand(Array.from({ length: 30 }, (_, i) => 10 + i)), 100);
  assert.equal(wilderByHand(walk(14, 3)), null, "14 closes are 13 changes: not read");
});

test("a one-session spike is left out unless confirmed; the newest close is never one", () => {
  const bars = [10, 10.1, 40, 10.2, 10.3, 2, 10.1, 50].map((close, i) => ({ day: `2026-12-${String(i + 1).padStart(2, "0")}`, close }));
  assert.deepEqual(spikesOf(bars), ["2026-12-03", "2026-12-06"]);
  assert.deepEqual(spikesOf(bars, ["2026-12-03"]), ["2026-12-06"]);
});

test("the five fields by hand equal computeHistory's kept copy on a migrated database (long store, scan-only stock, spike, split)", async () => {
  const sql = await migratedDb();
  (globalThis as { __testSql__?: unknown }).__testSql__ = sql;
  const days = sessions(300);
  const a = walk(300, 11, 80);
  a[200] = a[199] * 4; // an unconfirmed one-session spike inside the year: never the 1-year high
  const long: string[] = [];
  const scan: string[] = [];
  for (const [i, day] of days.entries()) {
    // The long store's raw closes halve before a 2-for-1 split on day 250; adj_factor puts them on today's shares.
    const adj = i < 250 ? 0.5 : 1;
    long.push(`('AAA', '${day}', ${a[i] / adj}, 1000, ${adj}, 'yahoo')`);
    if (i >= 270) scan.push(`('AAA', '${day}', ${a[i]}, ${a[i] / a[i - 1] - 1}, 0, 0, 0, false, false, false, false)`);
  }
  // BBB: no long store; the scan's own closes with a recorded 3-for-1 split on day 280.
  const b = walk(300, 5, 30);
  for (const [i, day] of days.entries()) {
    const raw = i < 280 ? b[i] * 3 : b[i];
    if (i >= 20) scan.push(`('BBB', '${day}', ${raw}, ${i === 280 ? b[i] / b[i - 1] - 1 : raw / (i < 280 ? b[i - 1] * 3 : b[i - 1]) - 1}, 0, 0, 0, false, false, false, false)`);
  }
  await sql.query(`insert into closes_daily (symbol, day, close, volume, adj_factor, source) values ${long.join(",")}`);
  await sql.query(`insert into screen_days (symbol, day, close, ret1, ret5, ret20, z, surge, plunge, high63, low63) values ${scan.join(",")}`);
  await sql.query(`insert into price_adjustments (symbol, effective, factor, kind, source) values ('BBB', '${days[280]}', ${1 / 3}, 'split', 'test')`);
  const h = await computeHistory(sql, Date.parse(`${DAY}T23:00:00Z`));
  await sql`insert into kv (key, value, at) values (${HISTORY_KEY}, ${JSON.stringify(h)}::jsonb, now())`;
  const out = (await runSig12(sql, new URLSearchParams({ step: "closes", s: "AAA,BBB,ZZZ" }))) as { newest: string; keptCopy: { current: boolean }; stocks: Record<string, { basis: string; differs: string[]; checks: Array<{ field: string; state: string }>; hand: { spikesLeftOut: string[]; off52: number | null }; note: string | null }> };
  assert.equal(out.newest, DAY);
  assert.equal(out.keptCopy.current, true);
  assert.equal(out.stocks.AAA.basis, "long store (close x adj_factor)");
  assert.deepEqual(out.stocks.AAA.differs, []);
  assert.deepEqual(out.stocks.AAA.checks.map((c) => c.state), ["same", "same", "same", "same", "same"]);
  assert.deepEqual(out.stocks.AAA.hand.spikesLeftOut, [days[200]]);
  assert.ok((out.stocks.AAA.hand.off52 ?? 1) <= 0, "the spike does not set the high");
  assert.equal(out.stocks.BBB.basis, "the scan's closes with recorded splits");
  assert.deepEqual(out.stocks.BBB.differs, []);
  assert.ok(out.stocks.BBB.checks.some((c) => c.state === "same"));
  assert.equal(out.stocks.ZZZ.basis, "none");
  assert.match(String(out.stocks.ZZZ.note), /not in the nightly scan/);
  assert.deepEqual(cleanList("aaa, b.b ,x;y,AAA,c,d,e,f"), ["AAA", "B.B", "C", "D", "E"]);
  assert.deepEqual(await runSig12(sql, new URLSearchParams({ step: "x" })), { ok: false, error: "step is one of closes, spac, trust-band, corpus, corpus-forms" });
});

test("a shown figure off by more than the tolerance is named; blanks on both sides are not", () => {
  const hand = historyByHand({ newest: DAY, bars: sessions(300).map((day, i) => ({ day, close: walk(300, 9)[i] })), scanMoves: [] });
  const shown = { ret63: (hand.ret63 ?? 0) + 1e-6, ytd: hand.ytd ?? undefined, off52: hand.off52 ?? undefined, rsi14: hand.rsi14 ?? undefined };
  const c = compareFields(shown, hand);
  assert.deepEqual(c.map((x) => x.state), ["differs", "same", "same", "same", "blank both"]);
});

test("blank-check names: the directory's spellings, never a fund; the trust band", () => {
  for (const n of ["Armada Acquisition Corp. III", "KRAKacquisition Corp", "Jones Ventures INTL Acquisition1 Corp", "Legato Merger Corp. IV", "Football Manager SPAC Inc.", "Chenghe Acquisition III Co."]) assert.ok(blankCheckName(n), n);
  for (const n of ["SPAC and New Issue ETF", "Horizon Kinetics SPAC Active ETF", "Apple Inc.", "BTC Development Corp."]) assert.ok(!blankCheckName(n), n);
  assert.ok(inTrustBand(10.31) && inTrustBand(12.5) && !inTrustBand(9.4) && !inTrustBand(null));
});

test("the blank-check count: BUYs in the trust band by record status, and the records that hold them", () => {
  const row = (symbol: string, name: string, close: number, verdict: number | null, extra: Partial<{ inScan: boolean; liquidity: string | null; outside: boolean; ret20: number; kind: string }> = {}) => ({
    symbol, name, close, verdict, kind: extra.kind ?? "stock", inScan: extra.inScan ?? false, liquidity: extra.liquidity === undefined ? "liquid" : extra.liquidity, outside: extra.outside ?? false, ret20: extra.ret20 ?? 0.004, z: 0.1,
  });
  const rows = [
    row("AACI", "Armada Acquisition Corp. III", 10.4, 1, { outside: true }),
    row("ALF", "Centurion Acquisition Corp.", 10.2, 2, { liquidity: "thin" }),
    row("BEAG", "Bold Eagle Acquisition Corp.", 10.6, 1),
    row("OLD", "Old Acquisition Corp.", 3.1, 1), // merged, far from trust: not counted
    row("SAFE", "Quiet Trust Bancorp", 10.1, 1, { ret20: 0.01 }), // flat, unnamed
    row("AAPL", "Apple Inc.", 250, 1, { inScan: true }),
    row("NOPE", "Nope Acquisition Corp.", 10.1, -1),
  ];
  const wanted = new Set(["AACI", "ALF", "BEAG"]);
  const records = {
    "best-buys top": { slot: DAY, symbols: symbolsIn([["AAPL", 1], ["BEAG", 2]], wanted) },
    opportunities: { slot: DAY, symbols: symbolsIn({ rows: [["ALF", "x"], ["MSFT", "y"]] }, wanted) },
  };
  const c = countBlankChecks(DAY, rows, records);
  assert.equal(c.rows, 7);
  assert.equal(c.buys, 6);
  assert.equal(c.blankNamed, 5);
  assert.equal(c.blankNamedBuys, 4);
  assert.equal(c.trustBandBuys, 3);
  assert.deepEqual(c.byStatus, { outside: 1, described: 1, forward: 1 });
  assert.equal(c.flat20, 3);
  assert.equal(c.flatUnnamedBuys, 1);
  assert.deepEqual(c.inRecords, { "best-buys top": { slot: DAY, members: ["BEAG"] }, opportunities: { slot: DAY, members: ["ALF"] } });
});

test("the spac step reads the newest session's Screener rows and the newest records on a migrated database", async () => {
  const sql = await migratedDb();
  (globalThis as { __testSql__?: unknown }).__testSql__ = sql;
  const ins = (s: string, name: string, close: number, verdict: number | null, reason = "") =>
    sql`insert into screener_rows (symbol, name, venue, exchange, kind, band, close, day, verdict, liquidity, in_scan, reason, ret20) values (${s}, ${name}, 'listed', 'nasdaq', 'stock', 'nano', ${close}, ${DAY}::date, ${verdict}, 'liquid', false, ${reason}, 0.003)`;
  await ins("AACI", "Armada Acquisition Corp. III", 10.4, 1, "Read on a longer or Marketstack history: not in the registered forward record.");
  await ins("BEAG", "Bold Eagle Acquisition Corp.", 10.6, 2);
  await ins("MSFT", "Microsoft", 480, 1);
  await sql`insert into estimates (kind, subject, slot, due_at, detail) values ('screener4-best-day', 'stocks', ${DAY}, now(), ${JSON.stringify({ top: [["MSFT", "a"]], pool: [["MSFT", 480], ["BEAG", 10.6]] })}::jsonb)`;
  await sql`insert into estimates (kind, subject, slot, due_at, detail) values ('screener2-wide-day', 'stocks', ${DAY}, now(), ${JSON.stringify({ rows: [["BEAG", "BUY", 2, 10.6, 2000000, "liquid"], ["MSFT", "BUY", 1, 480, 1, "liquid"]] })}::jsonb)`;
  const out = (await runSig12(sql, new URLSearchParams({ step: "spac" }))) as Record<string, unknown>;
  assert.equal(out.day, DAY);
  assert.equal(out.trustBandBuys, 2);
  assert.deepEqual(out.byStatus, { outside: 1, described: 0, forward: 1 });
  assert.deepEqual(out.inRecords, {
    "best-buys top": { slot: DAY, members: [] },
    "best-buys pool": { slot: DAY, members: ["BEAG"] },
    opportunities: { slot: null, members: [] },
    "wide-forward": { slot: DAY, members: ["BEAG"] },
  });
});
