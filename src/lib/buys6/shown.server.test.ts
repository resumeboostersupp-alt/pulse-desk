// buys6: on one stored session every surface's server answer says the same word for the same stock, the shown names are
// the shadow record's once a likely-laggard list is in force, and the records write what they wrote before. Made-up
// stores, no outside host, dates injected.
import assert from "node:assert/strict";
import { test } from "node:test";
import { migratedDb } from "../test-pglite.ts";
import { previousSession, sessionCloseMs } from "../nyse-calendar.ts";
import { shownCode } from "./shown.ts";
import type { VerdictCode } from "../signals/asset-signal.ts";

const DAY = "2027-02-02";
type Row = { s: string; v: number; kind?: string; close?: number; dv?: number; basis?: string; scan?: boolean; far?: boolean };
const ROWS: Row[] = [
  { s: "OK", v: 2, scan: true }, { s: "OK2", v: 2 }, { s: "BRK-B", v: 2, scan: true }, { s: "WEAK", v: 1, scan: true }, { s: "CHEAP", v: 2, close: 4 }, { s: "THIN", v: 2, dv: 2e6 },
  { s: "GUESS", v: 2, basis: "session" }, { s: "LAG", v: 2 }, { s: "FAR", v: 2, far: true }, { s: "DOWN", v: -1, scan: true }, { s: "ETF", v: 2, kind: "fund" },
];

async function store(spyUp = true) {
  const sql = await migratedDb();
  const back = [DAY];
  while (back.length < 260) back.unshift(previousSession(back[0]));
  for (const r of ROWS) await sql`insert into screener_rows (symbol, name, venue, exchange, kind, band, close, day, verdict, reading, rank, liquidity, dollar_vol, dv_basis, in_scan, bars, reason) values
    (${r.s}, ${`${r.s} Corp`}, 'listed', 'nyse', ${r.kind ?? "stock"}, 'mid', ${r.close ?? 100}, ${DAY}::date, ${r.v}, ${r.v > 0 ? "buy" : "sell"}, ${r.v > 0 ? 5.5 : -5}, 'liquid', ${r.dv ?? 3e7}, ${r.basis ?? "usual"}, ${r.scan ?? false}, 460, 'above its averages')`;
  await sql`insert into closes_daily (symbol, day, close, source) select 'SPY', x.d::date, ${spyUp ? 400 : 800} + ${spyUp ? 1 : -1} * x.i, 'test' from unnest(${back}::text[]) with ordinality as x(d, i)`;
  for (const r of ROWS.filter((x) => x.scan)) await sql`insert into closes_daily (symbol, day, close, source) select ${r.s}, x.d::date, 100, 'test' from unnest(${back}::text[]) as x(d)`;
  const { writePacks } = await import("../screener-every.server.ts");
  await writePacks(sql, ROWS.map((r) => ({ symbol: r.s, pack: { d: back, c: back.map((_, i) => (r.far && i === 200 ? 200 : r.close ?? 100)), v: back.map(() => 300000) }, longRead: DAY, reseed: false })));
  const all = Object.fromEntries(ROWS.filter((r) => r.scan).map((r) => [r.s, [r.v > 0 ? "buy" : "sell", r.v > 0 ? 5.5 : -5, r.v]]));
  await sql`insert into kv (key, value, at) values ('signals1-today', ${JSON.stringify({ v: 1, day: DAY, at: "", source: "", scanned: 4, read: 4, counts: { buy: 3, watch: 0, none: 0, sell: 1 }, boardAt: null, all, top: [], assets: null })}::jsonb, now())`;
  return sql;
}
const at = (sessionCloseMs(DAY) ?? 0) + 9 * 3600_000;

test("every surface says one word for one stock on one session", async () => {
  const sql = await store();
  await sql`insert into estimates (kind, subject, slot, due_at, quoted, detail) values ('learn2-laggard-list', 'stocks', '2027-01-29', now(), 1, ${JSON.stringify({ rows: [["LAG"]] })}::jsonb)`;
  const { readStrictDays, writeStrictDay } = await import("./shown.server.ts");
  assert.match(await writeStrictDay(sql, DAY, at), /3 of 9 stocks/);
  const days = await readStrictDays(sql);
  assert.deepEqual(days[0].names.map((x) => x[0]), ["BRK-B", "OK", "OK2"]);
  assert.deepEqual(days[0].missed, { WEAK: -12, CHEAP: -13, GUESS: -14, THIN: -15, LAG: -16, FAR: -20 });
  assert.deepEqual(days[0].other, ["ETF"]);

  // The shadow record's own names on the same session.
  const { writeStrict } = await import("../buys1/strict.server.ts");
  await writeStrict(sql, DAY);
  const { STRICT_KIND } = await import("../buys1/strict.ts");
  const [rec] = await sql<{ detail: { names: Array<[string]> } }>`select detail from estimates where kind = ${STRICT_KIND}`;
  assert.deepEqual(rec.detail.names.map((x) => x[0]).sort(), days[0].names.map((x) => x[0]));

  const want = new Map(ROWS.map((r) => [r.s, shownCode({ symbol: r.s, day: DAY, code: r.v as VerdictCode, kind: r.kind ?? "stock" }, days)]));
  const same = (surface: string, got: Iterable<[string, number | null]>) => { for (const [s, v] of got) assert.equal(v, want.get(s.replace(/[./]/g, "-")), `${surface} ${s}`); };
  const { everyStockPage, everyStockCsv } = await import("../screener-every.server.ts");
  const every = await everyStockPage(sql, { kind: "all" }, at);
  assert.equal(every.rows.length, ROWS.length);
  same("Every stock", every.rows.map((r) => [r.symbol, r.verdict]));
  const buys = await everyStockPage(sql, { kind: "all", reading: "buy" }, at);
  assert.deepEqual([buys.total, buys.rows.map((r) => r.symbol).sort()], [4, ["BRK-B", "ETF", "OK", "OK2"]]);
  assert.deepEqual([every.strict.buys, every.strict.older, every.strict.other], [3, 9, 1]);
  assert.ok(JSON.stringify(await everyStockCsv(sql, { kind: "all", reading: "buy" }, at)).includes("OK2"));
  const { wideReadings } = await import("../signals/wide-cells.server.ts");
  same("list cells", Object.entries((await wideReadings(sql, [...ROWS.map((r) => r.s), "BRK.B"], days)).rows).map(([s, x]) => [s, x[2]!]));
  const { readSignalsToday } = await import("../signals/today.server.ts");
  const { shownToday } = await import("./shown-views.ts");
  same("Today", Object.entries(shownToday((await readSignalsToday(sql))!, days).all).map(([s, x]) => [s, x[2]!]));
  const { bestPage } = await import("../screener-best.server.ts");
  const { opportunitiesPage } = await import("../screener-opps.server.ts");
  assert.deepEqual((await bestPage(sql, at)).rows.map((r) => r.symbol).sort(), ["BRK-B", "OK", "OK2"]);
  assert.deepEqual((await opportunitiesPage(sql, at)).rows.map((r) => r.symbol).sort(), ["BRK-B", "OK", "OK2"]);
  const { ratingsFor } = await import("../rating-tool.server.ts");
  for (const r of ROWS.filter((x) => !x.kind)) {
    const [x] = await ratingsFor(sql, r.s);
    assert.equal(/LEANS UP/.test(x.word), want.get(r.s) === 2, r.s);
  }
  // Undervalued: the value check passes for FAR and OK only; the BUY word is the same as everywhere.
  const at0 = new Date(at).toISOString();
  for (const [i, r] of ROWS.filter((x) => !x.kind).entries()) await sql`insert into value_rows (symbol, day, built_at, rank, not_buy, tier, score, valuation, name, sector, close, market_value, row)
    values (${r.s}, ${DAY}::date, ${at0}::timestamptz, ${i + 1}, ${r.s === "FAR" || r.s === "OK" ? 0 : 1}, 'passes', 50, 50, ${r.s}, 'Tech', 100, 1000000000, ${JSON.stringify({ s: r.s, n: r.s, day: DAY, rank: i + 1, verdict: { buy: r.s === "FAR" || r.s === "OK", reason: "buy", line: "Leans up: x" }, signalVerdict: r.scan ? { code: r.v } : null })}::jsonb)`;
  await sql`insert into kv (key, value, at) values ('value1-view', ${JSON.stringify({ day: DAY, ranked: 10, buys: 2 })}::jsonb, now())`;
  const { loadValuePage } = await import("../value/view.server.ts");
  const { DEFAULT_QUERY } = await import("../value/view.ts");
  const v = await loadValuePage(sql, DEFAULT_QUERY);
  for (const r of v.rows) assert.equal(r.shown!.buy, want.get(r.s) === 2, `Undervalued ${r.s}`);
  assert.deepEqual([v.rows.slice(0, 4).map((r) => r.s), v.strict!.buys], [["OK", "OK2", "BRK-B", "FAR"], 3], "BUYs first, then the value check");
  assert.equal((await loadValuePage(sql, { ...DEFAULT_QUERY, buys: true })).total, 3);
  assert.equal((await loadValuePage(sql, { ...DEFAULT_QUERY, buy: true })).total, 2);
  // Scans today: new and dropped BUYs are the shown ones.
  const { STRICT_DAYS_KEY } = await import("./shown.ts");
  const was = { ...days[0], day: previousSession(DAY), names: [["OK", "OK Corp", 99], ["FAR", "FAR Corp", 99]], missed: {} };
  await sql`update kv set value = ${JSON.stringify([days[0], was])}::jsonb where key = ${STRICT_DAYS_KEY}`;
  const { scansPage } = await import("../screener-scan.server.ts");
  const scans = JSON.stringify(await scansPage(sql, at));
  assert.match(scans, /OK2/);
  assert.match(scans, /NOT A BUY now: more than 5% below its 52-week high/);
  const { buys6Check } = await import("./check.server.ts");
  const c = await buys6Check(sql, at, false);
  assert.deepEqual([c.ok, c.stored, c.strict, c.disagree], [true, true, 3, 0]);
  assert.deepEqual(c.surfaces.filter((x) => /^(Every stock|Signal card and Today)$/.test(x.surface)).map((x) => [x.before, x.now]), [[9, 3], [3, 2]]);
});

test("the records write the same rows with and without the stricter answer stored", async () => {
  const written = async (withDay: boolean) => {
    const sql = await store();
    if (withDay) {
      const { writeStrictDay } = await import("./shown.server.ts");
      await writeStrictDay(sql, DAY, at);
    }
    const { writeForward } = await import("../screener-every.server.ts");
    const { writeOpps } = await import("../screener-opps.server.ts");
    const { writeBest } = await import("../screener-best.server.ts");
    const { recordBuyDay } = await import("../screener-scan.server.ts");
    for (const w of [writeForward, writeOpps, writeBest]) await w(sql, DAY, at);
    await recordBuyDay(sql, DAY);
    const rows = await sql<{ kind: string; detail: unknown }>`select kind, slot, quoted, detail from estimates order by kind, slot`;
    const kept = await sql`select value from kv where key = 'screener-buy-days'`;
    return { kinds: rows.map((r) => r.kind), text: JSON.stringify([rows, kept]) };
  };
  const a = await written(false), b = await written(true);
  assert.ok(a.kinds.length >= 3, a.kinds.join());
  assert.equal(b.text, a.text);
  assert.ok(b.text.includes("WEAK"), "the records keep the older rule's names");
});

test("SPY under its 200-day average: no stock is a BUY, said once; funds keep the older rule", async () => {
  const sql = await store(false);
  const { readStrictDays, writeStrictDay } = await import("./shown.server.ts");
  await writeStrictDay(sql, DAY, at);
  const [d] = await readStrictDays(sql);
  assert.deepEqual([d.up, d.names.length, [...new Set(Object.values(d.missed))]], [false, 0, [-11]]);
  const { bestPage } = await import("../screener-best.server.ts");
  const p = await bestPage(sql, at);
  assert.equal(p.rows.length, 0);
  assert.match(p.empty!, /^No stock is a BUY at the 2027-02-02 close, because SPY closed at 540\.00, 15\.56% below its 200-day average of 639\.50\.$/);
  const { everyStockPage } = await import("../screener-every.server.ts");
  assert.deepEqual((await everyStockPage(sql, { kind: "all", reading: "buy" }, at)).rows.map((r) => r.symbol), ["ETF"]);
});
