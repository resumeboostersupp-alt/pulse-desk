// sig7 (signals audit round 7 of 20, 2026-12-24). Registers 2026-12-24-sig7-one-class-per-company and
// 2026-12-24-sig7-scan-marketstack-liquidity. No network: every test runs under scripts/no-real-fetch.mjs and nothing
// here calls fetch. The store fixture's session is the clock's (or a fixed one after the records began), and its
// writes take the time handed in, so the clock-ahead runner changes nothing.
import assert from "node:assert/strict";
import { test } from "node:test";
import { storeShownBuys, migratedDb } from "../test-pglite.ts";
import { moreLiquid, oneClassLine, oneClassPerCompany, secKey } from "./one-class.ts";

const row = (symbol: string, liquidity: string | null, dollarVol: number | null) => ({ symbol, liquidity, dollarVol });

test("one class per company: the most liquid class stays, in the list's own order; a symbol the SEC list lacks stands alone", () => {
  const ciks = new Map([["BH-A", "1726173"], ["BH", "1726173"], ["GOOG", "1652044"], ["GOOGL", "1652044"], ["AAPL", "320193"]]);
  const list = [row("BH-A", "liquid", 2e6), row("AAPL", "liquid", 9e9), row("BH", "liquid", 8e6), row("GOOGL", "liquid", 5e9), row("GOOG", "liquid", 4e9), row("ZZZ", "thin", 1e5)];
  const r = oneClassPerCompany(list, ciks);
  assert.deepEqual(r.kept.map((x) => x.symbol), ["AAPL", "BH", "GOOGL", "ZZZ"]);
  assert.deepEqual(r.dropped, [["BH-A", "BH"], ["GOOG", "GOOGL"]]);
  assert.equal(r.kept[0], list[1], "kept rows are the same objects");
  // No CIK read (the list could not be read): the list as it was.
  assert.deepEqual(oneClassPerCompany(list, new Map()).kept.map((x) => x.symbol), list.map((x) => x.symbol));
  // A dotted spelling is the SEC list's dashed one.
  assert.equal(secKey("brk.b"), "BRK-B");
});

test("the more liquid class: tradable first, then the larger dollar volume, then the symbol", () => {
  assert.equal(moreLiquid(row("A", "liquid", 1e6), row("B", null, 9e9)), true, "a liquid reading beats an unknown one with a larger figure");
  assert.equal(moreLiquid(row("A", "thin", 5e5), row("B", "thin", 6e5)), false);
  assert.equal(moreLiquid(row("A", "liquid", 2e6), row("B", "liquid", 2e6)), true, "tie: the symbol");
  assert.equal(moreLiquid(row("B", "liquid", null), row("A", "liquid", 1)), false, "no figure is the smallest");
});

test("the page's one-class sentence names the classes left out", () => {
  assert.equal(oneClassLine([]), null);
  assert.equal(oneClassLine([["BH-A", "BH"]]), "One share class per company: 1 other class is left out, the more liquid one kept: BH-A (kept BH).");
  const many = Array.from({ length: 7 }, (_, i) => [`X${i}`, `Y${i}`] as [string, string]);
  assert.match(oneClassLine(many)!, /7 other classes are left out.*X4 \(kept Y4\) and 2 more\.$/);
});

test("a $1B+ scan stock with no usable pack reading takes Marketstack's stored dollar volume; every other read is unchanged", async () => {
  const { SCAN_MARKETSTACK_BASIS, liquidityFor, liquidityRead } = await import("../screener-every.ts");
  const session = { value: 3e6, basis: "session" };
  const usual = { value: 3e6, basis: "usual" };
  const none = { value: null, basis: null };
  // Before (sig2's rule): a one-session figure that would read liquid is unknown, in the scan or not.
  assert.equal(liquidityFor(3e6, "session"), null);
  // After: in the scan, the Marketstack figure decides, with its own basis.
  assert.deepEqual(liquidityRead(session, 4e6, true), { dollars: 4e6, basis: SCAN_MARKETSTACK_BASIS, liquidity: "liquid" });
  assert.deepEqual(liquidityRead(session, 4e5, true), { dollars: 4e5, basis: SCAN_MARKETSTACK_BASIS, liquidity: "thin" });
  assert.deepEqual(liquidityRead(none, 4e6, true), { dollars: 4e6, basis: SCAN_MARKETSTACK_BASIS, liquidity: "liquid" });
  // Unchanged: outside the scan; a usual figure; a thin one-session figure; no Marketstack figure.
  assert.deepEqual(liquidityRead(session, 4e6, false), { dollars: 3e6, basis: "session", liquidity: null });
  assert.deepEqual(liquidityRead(none, 4e6, false), { dollars: 4e6, basis: "marketstack", liquidity: null });
  assert.deepEqual(liquidityRead(usual, 1e5, true), { dollars: 3e6, basis: "usual", liquidity: "liquid" });
  assert.deepEqual(liquidityRead({ value: 5e5, basis: "session" }, 4e6, true), { dollars: 5e5, basis: "session", liquidity: "thin" });
  assert.deepEqual(liquidityRead(session, null, true), { dollars: 3e6, basis: "session", liquidity: null });
  assert.deepEqual(liquidityRead(none, Number.NaN, true), { dollars: null, basis: null, liquidity: null });
});

test("Best buys and Opportunities: the page and the session's record hold one class per company (store fixture)", async () => {
  const sql = await migratedDb();
  const { bestPage, writeBest } = await import("../screener-best.server.ts");
  const { opportunitiesPage, writeOpps } = await import("../screener-opps.server.ts");
  const { previousSession, sessionCloseMs } = await import("../nyse-calendar.ts");
  // A session on or after both records' first (BEST_FROM 2026-12-22): the clock's, or a fixed later one before it.
  const today = new Date().toISOString().slice(0, 10);
  const day = previousSession(today > "2027-02-01" ? today : "2027-02-01");
  await sql`insert into screener_rows (symbol, name, venue, exchange, kind, band, close, day, verdict, liquidity, dollar_vol, dv_basis, insider_buys, in_scan, reason) values
    ('BH-A', 'Biglari A', 'listed', 'nyse', 'stock', 'small', 900, ${day}::date, 1, 'liquid', 2000000, 'usual', null, false, null),
    ('BH', 'Biglari B', 'listed', 'nyse', 'stock', 'small', 180, ${day}::date, 1, 'liquid', 6000000, 'usual', null, false, null),
    ('ALN', 'Alone Co', 'listed', 'nasdaq', 'stock', 'mid', 10, ${day}::date, 2, 'liquid', 9000000, 'usual', null, true, null)`;
  // buys6: the page draws the stricter rule's names, which the stored answer holds after the one-class cut.
  await storeShownBuys(sql, day, ["ALN", "BH"]);
  await sql`insert into kv (key, value, at) values ('sec-tickers', ${JSON.stringify({ at: Date.now(), map: { BH: "1726173", "BH-A": "1726173", ALN: "1" } })}::jsonb, now())`;
  const at = (sessionCloseMs(day) ?? 0) + 9 * 3600_000;
  const p = await bestPage(sql, at);
  assert.deepEqual(p.rows.map((b) => b.symbol), ["ALN", "BH"]);
  assert.deepEqual(p.oneClass, [], "the stored answer already holds one class per company");
  assert.match(await writeBest(sql, day, at), /best buys report card written \(2 names, pool 2\)/);
  const [best] = await sql<{ detail: { top: unknown[][]; pool: unknown[][]; oneClass: unknown } }>`select detail from estimates where kind = 'screener4-best-day'`;
  assert.deepEqual(best.detail.pool.map((r) => r[0]).sort(), ["ALN", "BH"]);
  assert.deepEqual(best.detail.oneClass, [["BH-A", "BH"]]);
  const o = await opportunitiesPage(sql, at);
  assert.equal(o.total, 2);
  assert.deepEqual(o.oneClass, []);
  assert.match(await writeOpps(sql, day, at), /opportunities record written \(2 BUYs\)/);
  const [opps] = await sql<{ detail: { rows: unknown[][]; oneClass: unknown } }>`select detail from estimates where kind = 'screener3-opps-day'`;
  assert.deepEqual(opps.detail.rows.map((r) => r[0]).sort(), ["ALN", "BH"]);
  // Without the SEC list both classes stay, as before.
  await sql`delete from kv where key = 'sec-tickers'`;
  // buys6: the page keeps the stored names; the record's own cut is what loses the list.
  assert.deepEqual((await bestPage(sql, at)).rows.map((b) => b.symbol).sort(), ["ALN", "BH"]);
});

test("the closed-window list says which windows opened before the buying-windows record began", async () => {
  const { FORWARD_FROM } = await import("../buying-windows.ts");
  const { WINDOWS_RECORD_FROM, beforeRecord, beforeRecordLine } = await import("./windows.ts");
  assert.equal(WINDOWS_RECORD_FROM, FORWARD_FROM);
  assert.equal(beforeRecord("2026-12-04"), true);
  assert.equal(beforeRecord("2026-12-07"), false);
  assert.equal(beforeRecordLine([{ opened: "2026-12-08" }]), null);
  assert.equal(beforeRecordLine([{ opened: "2026-12-04" }, { opened: "2026-12-04" }, { opened: "2026-12-09" }]), '2 of these windows opened before the record began on 7 December 2026 (marked "before the record"): they count in no signal\'s own line, only in the first-version line.');
  assert.match(beforeRecordLine([{ opened: "2026-12-04" }])!, /^This window opened before .*: it counts in no signal's own line/);
  // The tab's list carries the mark and the sentence.
  const { readFileSync } = await import("node:fs");
  const tab = readFileSync(new URL("../../components/buying-windows.tsx", import.meta.url), "utf8");
  assert.match(tab, /beforeRecordLine\(rows\)/);
  assert.match(tab, /\(before the record\)/);
});

test("sig7-check reads the session's one-class drops and the scan stocks' liquidity bases, writing nothing", async () => {
  const { scanSummary, sig7Check } = await import("./check.server.ts");
  const s = scanSummary([
    { symbol: "A", in_scan: true, liquidity: null, dollar_vol: 3e6, dv_basis: "session" },
    { symbol: "B", in_scan: true, liquidity: null, dollar_vol: null, dv_basis: null },
    { symbol: "C", in_scan: true, liquidity: "liquid", dollar_vol: 3e6, dv_basis: "usual" },
    { symbol: "D", in_scan: true, liquidity: null, dollar_vol: 2e6, dv_basis: "session" },
    { symbol: "E", in_scan: false, liquidity: null, dollar_vol: 3e6, dv_basis: "session" },
  ], new Map([["A", 5e6], ["B", 2e5]]));
  assert.deepEqual(s, { scanBuys: 4, liquid: 1, unknown: 3, byBasis: { session: 2, none: 1, usual: 1 }, marketstackScan: 0, wouldRead: { liquid: 1, thin: 1, stillUnknown: 1 } });
  const sql = await migratedDb();
  const { lastClosedSession } = await import("../nyse-calendar.ts");
  const now = Date.now();
  const day = lastClosedSession(now, 15);
  await sql`insert into screener_rows (symbol, name, venue, exchange, kind, band, close, day, verdict, liquidity, dollar_vol, dv_basis, in_scan) values
    ('BH-A', 'Biglari A', 'listed', 'nyse', 'stock', 'small', 900, ${day}::date, 1, 'liquid', 2000000, 'usual', false),
    ('BH', 'Biglari B', 'listed', 'nyse', 'stock', 'small', 180, ${day}::date, 1, 'liquid', 6000000, 'usual', false),
    ('BIG', 'Big Co', 'listed', 'nyse', 'stock', 'large', 50, ${day}::date, 1, null, 3000000, 'session', true)`;
  await sql`insert into kv (key, value, at) values ('sec-tickers', ${JSON.stringify({ at: now, map: { BH: "1726173", "BH-A": "1726173" } })}::jsonb, now())`;
  await sql`insert into marketstack_queue (symbol, ms_symbol, rank, dollar_volume, eod_day) values ('BIG', 'BIG', 1, 4000000, ${day}::date)`;
  const before = await sql<{ n: number }>`select count(*)::int as n from estimates`;
  const r = await sig7Check(sql, now);
  assert.equal(r.buys, 3);
  assert.deepEqual(r.oneClass.dropped, [["BH-A", "BH"]]);
  assert.equal(r.oneClass.secList?.tickers, 2);
  assert.equal(r.scanLiquidity.unknown, 1);
  assert.deepEqual(r.scanLiquidity.marketstackAge, { session: 1, within5: 0, older: 0, noDay: 0 });
  assert.deepEqual(r.scanLiquidity.wouldRead, { liquid: 1, thin: 0, stillUnknown: 0 }, "the stored $4M figure would read BIG liquid");
  assert.match(r.note, /1 other class left out/);
  assert.deepEqual(await sql<{ n: number }>`select count(*)::int as n from estimates`, before);
});

test("a BUY whose trading is not measured is not called hard to trade (Best buys why, the rows' mark)", async () => {
  const { rankBest, untradableMark, NOT_MEASURED_TEXT } = await import("../screener-best.ts");
  const mk = (symbol: string, liquidity: string | null) => ({ symbol, name: symbol, close: 10, day: "2027-01-05", verdict: 1, liquidity, dollarVol: 3e6, value: false, insiders: null, laggard: false, inScan: true, sector: null, reason: null, passing: [] });
  const [thin, unknown] = ["THIN", "NEW"].map((s) => rankBest([mk(s, s === "THIN" ? "thin" : null)])[0]);
  assert.match(thin.why, /hard to trade \(under \$1M a day\), so it is listed after every tradable name\.$/);
  assert.ok(unknown.why.includes(NOT_MEASURED_TEXT));
  assert.doesNotMatch(unknown.why, /hard to trade/);
  assert.equal(untradableMark(null), "volume not measured");
  assert.equal(untradableMark("very-thin"), "hard to trade");
});
