// ratings2 (2026-12-21): the second audit of the buy ratings and the Screener. Each test pins one fault found in the code
// or on live rows, failing first. The live regression and the wide record's guard are in ratings2-hot.test.ts.
import { test } from "node:test";
import assert from "node:assert/strict";
import { aliasImports, migratedDb } from "./test-pglite.ts";
import type { Sql } from "./db.ts";

aliasImports();

type Put = { s: string; verdict: number | null; inScan?: boolean; bars?: number; liquidity?: string; dv?: number; kind?: string; day: string };
const put = (sql: Sql, o: Put) => sql`insert into screener_rows (symbol, name, venue, exchange, kind, band, close, day, bars, verdict, reading, liquidity, dollar_vol, in_scan) values
  (${o.s}, ${o.s}, 'listed', 'nyse', ${o.kind ?? "stock"}, 'mid', 10, ${o.day}::date, ${o.bars ?? (o.inScan ? 1 : 250)}, ${o.verdict}, ${o.verdict == null ? null : o.verdict > 0 ? "buy" : "none"}, ${o.liquidity ?? "liquid"}, ${o.dv ?? 5_000_000}, ${o.inScan ?? false})
  on conflict (symbol) do update set verdict = excluded.verdict, reading = excluded.reading, day = excluded.day`;

test("R2 the Opportunities and Best buys records are not written from a session only half read", async () => {
  const sql = await migratedDb();
  const { writeOpps } = await import("./screener-opps.server.ts");
  const { writeBest } = await import("./screener-best.server.ts");
  const { sessionCloseMs } = await import("./nyse-calendar.ts");
  const day = "2026-12-22";
  const at = sessionCloseMs(day)! + 9 * 3600_000;
  const n = async () => Number((await sql<{ n: number }>`select count(*)::int as n from estimates`)[0].n);
  // Nothing read (SPY missing): the opportunities row used to be written with 0 BUYs, for good.
  for (let i = 0; i < 6; i++) await put(sql, { s: `W${i}`, verdict: null, day });
  for (let i = 0; i < 6; i++) await put(sql, { s: `S${i}`, verdict: null, inScan: true, day: "2026-12-21" });
  assert.match(await writeOpps(sql, day, at), /opportunities record waits/);
  // The smaller listings are read, the $1B+ stocks still show the session before: half a universe is not a session.
  for (let i = 0; i < 6; i++) await put(sql, { s: `W${i}`, verdict: 1, day });
  assert.match(await writeOpps(sql, day, at), /waits: .*0 of 6 of the \$1B\+ stocks/);
  assert.match(await writeBest(sql, day, at), /best buys report card waits/);
  assert.equal(await n(), 0);
  for (let i = 0; i < 6; i++) await put(sql, { s: `S${i}`, verdict: i ? -6 : 2, inScan: true, day });
  assert.match(await writeOpps(sql, day, at), /opportunities record written \(7 BUYs\)/);
  assert.match(await writeBest(sql, day, at), /best buys report card written \(7 names, pool 7\)/);
  assert.equal(await n(), 2);
});

test("R3 the every-other-listing BUY's base rate is the liquid names it is chosen from, not the thin ones beside them", async () => {
  const sql = await migratedDb();
  const { writeRuleLines } = await import("./screener-best.server.ts");
  // Two liquid BUYs (one beat SPY), two liquid not-BUYs (one beat), four very thin names that all lost to their costs.
  const rows = [["A", "buy", 1, 10, 5e6, "liquid"], ["B", "buy", 2, 10, 5e6, "liquid"], ["C", "none", -6, 10, 5e6, "liquid"], ["D", "none", -6, 10, 5e6, "liquid"], ...["E", "F", "G", "H"].map((s) => [s, "none", -6, 1, 2e4, "very-thin"])];
  const names = [["A", "buyLiquid", 0.02], ["B", "buyLiquid", -0.01], ["C", "notBuy", 0.01], ["D", "notBuy", -0.03], ...["E", "F", "G", "H"].map((s) => [s, "notBuy", -0.02])];
  const outcome = { arms: { buyLiquid: { n: 2, mean: 0.005 }, notBuy: { n: 6, mean: -0.017 } }, names };
  await sql`insert into estimates (kind, subject, slot, due_at, graded_at, quoted, detail, outcome) values ('screener2-wide-day', 'stocks', '2026-12-22', now(), now(), 8, ${JSON.stringify({ rows })}::jsonb, ${JSON.stringify(outcome)}::jsonb)`;
  const line = (await writeRuleLines(sql, new Date("2027-01-25T00:00:00Z"))).find((l) => l.registerId === "2026-12-20-screener2-wide-indicator-forward")!;
  assert.equal(line.hitRate, 0.5);
  assert.equal(line.baseRate, 0.5, "2 of the 4 liquid names beat SPY (2 of 8 with the thin ones)");
  assert.match(line.line, /graded/);
  const { ruleLineText } = await import("./screener-best.ts");
  assert.match(ruleLineText({ ...line, graded: 12 }), /base rate 50%: every name of \$1M\+ a day it read/);
});

test("R4 a $1B+ stock that splits inside the window is graded on split-adjusted closes (its pack never takes the split in)", async () => {
  const sql = await migratedDb();
  const { labelCloses, packCloses } = await import("./screener-forward.server.ts");
  const { writePacks } = await import("./screener-every.server.ts");
  const [a, h] = ["2026-12-21", "2027-01-20"];
  // AAPL: 400 before a 2-for-1, 202 after it. One close a night goes into its pack as traded; closes_daily carries the factor.
  await writePacks(sql, [{ symbol: "AAPL", pack: { d: [a, h], c: [400, 202], v: [1, 1] }, longRead: null, reseed: false }, { symbol: "ZZTINY", pack: { d: [a, h], c: [10, 11], v: [1, 1] }, longRead: a, reseed: false }]);
  await sql`insert into closes_daily (symbol, day, close, adj_factor, source) values ('AAPL', ${a}::date, 400, 0.5, 'test'), ('AAPL', ${h}::date, 202, 1, 'test'), ('ZZTINY', ${a}::date, 99, 1, 'test')`;
  const ret = (m: Map<string, [number | null, number | null]>, s: string) => m.get(s)![1]! / m.get(s)![0]! - 1;
  assert.ok(ret(await packCloses(sql, ["AAPL"], a, h), "AAPL") < -0.49, "the pack alone reads -49.5%");
  const got = await labelCloses(sql, ["AAPL", "ZZTINY"], a, h);
  assert.ok(Math.abs(ret(got, "AAPL") - 0.01) < 1e-9, "split-adjusted: +1%");
  assert.ok(Math.abs(ret(got, "ZZTINY") - 0.1) < 1e-9, "any other listing keeps its own pack");
});
