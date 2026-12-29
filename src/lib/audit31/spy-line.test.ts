// audit31 item 4: SPY closes one cent under, exactly on, and one cent over its own 200-session average. On that day, and
// on the day it comes back, every surface that names a stock BUY gives the same answer, the empty list says why, and the
// lists of changes say what ended the BUYs. Made-up stores, no outside host, dates injected.
import assert from "node:assert/strict";
import { test } from "node:test";
import { aliasImports, migratedDb } from "../test-pglite.ts";
import { nextSession, previousSession, sessionCloseMs } from "../nyse-calendar.ts";
import { marketUp } from "../buys1/strict.ts";
import type { Sql } from "../db.ts";

aliasImports();
const T = "2027-02-02", Y = previousSession(T), N = nextSession(T);
const back = [N];
while (back.length < 264) back.unshift(previousSession(back[0]));
const NAMES = ["AAA", "BBB"];
const at = (day: string) => (sessionCloseMs(day) ?? 0) + 6 * 3600_000;
/** SPY's closes through T: 500 on every day but one a cent under and Y a cent over, so a close of 500 is the average itself. */
const spyThrough = (last: number) => back.filter((d) => d <= T).map((d) => (d === T ? last : d === Y ? 500.01 : d === back[150] ? 499.99 : 500));

const viewOf = (day: string) => ({ v: 3, day, at: "", source: "", scanned: 1, read: 1, counts: { buy: 1, watch: 0, none: 0, sell: 0 }, boardAt: null, all: { AAA: ["buy", 5.5, 2] }, top: [{ s: "AAA", n: "AAA", r: "buy", score: 0.5, why: "x", rule: "", tested: false, note: "", close: 100, day, v: 2, reason: "strong" }], assets: null });
/** The close of `day` arrives for both stocks, the view and Undervalued's list. */
async function session(sql: Sql, day: string) {
  const { writeStrictDay } = await import("../buys6/shown.server.ts");
  for (const [i, s] of NAMES.entries()) {
    await sql`delete from screener_rows where symbol = ${s}`;
    await sql`insert into screener_rows (symbol, name, venue, exchange, kind, band, close, day, verdict, reading, rank, liquidity, dollar_vol, dv_basis, in_scan, bars, reason) values
      (${s}, ${`${s} Corp`}, 'listed', 'nyse', 'stock', 'mid', 100, ${day}::date, 2, 'buy', 5.5, 'liquid', 30000000, 'usual', ${i === 0}, 460, 'above its averages')`;
    await sql`delete from value_rows where symbol = ${s}`;
    await sql`insert into value_rows (symbol, day, built_at, rank, not_buy, tier, score, valuation, name, sector, close, market_value, row)
      values (${s}, ${day}::date, now(), ${i + 1}, 0, 'passes', 50, 50, ${s}, 'Tech', 100, 1000000000, ${JSON.stringify({ s, n: s, day, rank: i + 1, verdict: { buy: true, reason: "buy", line: "x" }, signalVerdict: { code: 2 } })}::jsonb)`;
  }
  const put = (k: string, v: unknown) => sql`insert into kv (key, value, at) values (${k}, ${JSON.stringify(v)}::jsonb, now()) on conflict (key) do update set value = excluded.value`;
  await put("value1-view", { day, ranked: 2, buys: 2, listed: 2, tiers: { passes: 2, unclear: 0, trap: 0 } });
  await put("signals1-today", viewOf(day));
  await sql`insert into estimates (kind, subject, slot, detail, made_at, due_at) values ('signals1-day', 'stocks', ${day}, ${JSON.stringify({ rows: NAMES.map((s) => [s, "buy"]) })}::jsonb, ${new Date(at(day)).toISOString()}::timestamptz, ${new Date(at(day)).toISOString()}::timestamptz)`;
  return writeStrictDay(sql, day, at(day));
}
async function store(last: number) {
  const sql = await migratedDb();
  const { writePacks } = await import("../screener-every.server.ts");
  await sql`insert into closes_daily (symbol, day, close, source) select 'AAA', x.d::date, 100, 'test' from unnest(${back}::text[]) as x(d)`;
  await writePacks(sql, [{ symbol: "BBB", pack: { d: back, c: back.map(() => 100), v: back.map(() => 300000) }, longRead: N, reseed: false }]);
  const days = back.filter((d) => d <= T);
  await sql`insert into closes_daily (symbol, day, close, source) select 'SPY', x.d::date, x.c, 'test' from unnest(${days}::text[], ${spyThrough(last)}::float8[]) as x(d, c)`;
  return sql;
}

/** Every surface's own answer at `now`: how many BUYs it names, and the sentence it gives. */
async function surfaces(sql: Sql, day: string) {
  const now = at(day), n = new Map<string, number>(), said = new Map<string, string>();
  const { readStrictDays } = await import("../buys6/shown.server.ts"), { noBuysHere, strictNote } = await import("../buys6/shown.ts");
  const days = await readStrictDays(sql);
  const every = await (await import("../screener-every.server.ts")).everyStockPage(sql, { kind: "all", reading: "buy" }, now);
  n.set("Every stock", every.total), n.set("Every stock's count", every.strict.buys), said.set("Every stock", every.total ? every.strict.note : every.strict.empty);
  const best = await (await import("../screener-best.server.ts")).bestPage(sql, now);
  n.set("Best buys", best.rows.length), said.set("Best buys", best.rows.length ? best.strictNote! : best.empty!);
  const opps = await (await import("../screener-opps.server.ts")).opportunitiesPage(sql, now);
  n.set("Opportunities", opps.rows.length), said.set("Opportunities", opps.rows.length ? opps.strictNote! : opps.empty!);
  const value = await (await import("../value/view.server.ts")).loadValuePage(sql, { ...(await import("../value/view.ts")).DEFAULT_QUERY, buys: true });
  n.set("Undervalued", value.rows.length), said.set("Undervalued", value.rows.length ? value.strict!.note : value.strict!.empty);
  const { shownToday, shownVerdict, strictForSymbol } = await import("../buys6/shown-views.ts");
  const today = shownToday((await (await import("../signals/today.server.ts")).readSignalsToday(sql))!, days);
  n.set("Today", today.counts.buy), n.set("Today's list", today.top.filter((x) => x.v === 2).length), said.set("Today", today.stock!.line), said.set("a Buys only filter", noBuysHere({ stock: today.stock, note: null }));
  const spy = (await sql<{ c: number }>`select close * adj_factor as c from closes_daily where symbol = 'SPY' and day <= ${day}::date order by day`).map((r) => Number(r.c));
  const card = shownVerdict({ buy: true, word: "BUY", strength: "strong", code: 2, reason: "", reading: "buy", honesty: "" } as never, { symbol: "AAA", day, kind: "stock", closes: back.map(() => 100), spy }, strictForSymbol(days, "AAA"));
  n.set("Signal card", card.buy ? 1 : 0), said.set("Signal card", strictNote(strictForSymbol(days, "AAA"), day));
  const { ratingsFor } = await import("../rating-tool.server.ts");
  const tool = (await ratingsFor(sql, "AAA")).find((x) => /LEANS UP|WATCH|NOT A BUY/i.test(x.word))!;
  n.set("tools", /LEANS UP/.test(tool.word) ? 1 : 0);
  const scans = await (await import("../screener-scan.server.ts")).scansPage(sql, now);
  const { changedSince } = await import("../what-changed.server.ts");
  const starred = JSON.stringify((await changedSince(sql, at(previousSession(day)) + 3600_000, NAMES, now + 3600_000)).groups[0]);
  return { n, said, scans, starred, why: card.reason, tool };
}

for (const [name, last, words] of [
  ["a cent under", 499.99, /No stock is a BUY at the 2027-02-02 close, because SPY closed at 499\.99, less than 0\.01% below its 200-day average of 500\.00\./],
  ["exactly on", 500, /No stock is a BUY at the 2027-02-02 close, because SPY closed at 500\.00, level with its 200-day average of 500\.00\./],
] as const)
  test(`SPY ${name} the line: no stock BUY anywhere, one reason everywhere, and the way back`, async () => {
    const sql = await store(last);
    assert.match(await session(sql, Y), /: 2 of 2 stocks/);
    const was = await surfaces(sql, Y);
    for (const [s, k] of was.n) assert.ok(k > 0, `${s} names a BUY on the day before`);
    for (const [s, w] of was.said) if (s !== "a Buys only filter") assert.match(w, /SPY closed at 500\.01 on 2027-02-01, less than 0\.01% above its 200-day average of 500\.00\. When SPY closes at or below that average, no stock is a BUY\./, s);

    assert.match(await session(sql, T), /: 0 of 2 stocks .*\(SPY not above its 200-day average\)/);
    const flip = await surfaces(sql, T);
    for (const [s, k] of flip.n) assert.equal(k, 0, `${s} still names a BUY`);
    for (const [s, w] of flip.said) assert.match(w, words, s);
    assert.match(flip.why, /SPY is not above its 200-day average/);
    assert.deepEqual([flip.scans.before, flip.scans.buyDay, flip.scans.added.length, flip.scans.dropped.map((x) => x.symbol).sort()], [Y, T, 0, NAMES]);
    for (const x of flip.scans.dropped) assert.match(x.now, /^NOT A BUY now: SPY is not above its 200-day average/);
    assert.match(flip.scans.strictNote, words);
    assert.match(flip.starred, /Reading now \\"watch\\", was \\"leans up\\"/);

    // The next close is over the line again.
    await sql`insert into closes_daily (symbol, day, close, source) values ('SPY', ${N}::date, 501, 'test')`;
    assert.match(await session(sql, N), /: 2 of 2 stocks/);
    const again = await surfaces(sql, N);
    for (const [s, k] of again.n) assert.ok(k > 0, `${s} names a BUY again`);
    assert.deepEqual([again.scans.added.map((x) => x.symbol).sort(), again.scans.dropped.length], [NAMES, 0]);
    assert.match(again.starred, /Reading now \\"leans up\\", was \\"watch\\"/);
  });

test("SPY a cent over the line: the BUYs stand, and the gap is said", async () => {
  const sql = await store(500.01);
  await session(sql, Y);
  assert.match(await session(sql, T), /: 2 of 2 stocks/);
  const s = await surfaces(sql, T);
  for (const [k, v] of s.n) assert.ok(v > 0, k);
  assert.match(s.said.get("Today")!, /SPY closed at 500\.01 on 2027-02-02, less than 0\.01% above its 200-day average of 500\.00/);
  assert.deepEqual([s.scans.added.length, s.scans.dropped.length], [0, 0]);
});

test("on the line is on the line whatever the prices: a sum of 200 closes does not tip it by a rounding", () => {
  for (const c of [738.58, 0.1, 333.33, 612.07, 499.999]) assert.equal(marketUp(Array(200).fill(c)), false, `${c} level with itself`);
  assert.equal(marketUp([...Array(199).fill(738.58), 738.59]), true);
  assert.equal(marketUp([...Array(199).fill(738.58), 738.57]), false);
});
