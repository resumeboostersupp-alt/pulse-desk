// buys9: from one session's finished check to the next one's, step by step (before the new close is in, a slice of a lap
// written, the nightly view stored, the lap done): at every step each surface's server answer gives a stock the same
// word for the same close, a word for another close than the price beside it carries its date, and a stock that already
// fails at the new close is a BUY nowhere. Made-up stores, no outside host, dates injected.
import assert from "node:assert/strict";
import { test } from "node:test";
import { aliasImports, migratedDb } from "../test-pglite.ts";
import { previousSession, sessionCloseMs } from "../nyse-calendar.ts";
import type { VerdictCode } from "../signals/asset-signal.ts";
import type { Sql } from "../db.ts";

aliasImports();
const T = "2027-02-02", Y = previousSession(T);
const back = [T];
while (back.length < 262) back.unshift(previousSession(back[0]));
const at = (sessionCloseMs(T) ?? 0) + 3600_000;

/** y / t: the older rule's code at each close; c: the close at T (100 before); scan: read by the nightly view. */
type Case = { s: string; y: number; t: number; c?: number; scan?: boolean; late?: boolean };
const CASES: Case[] = [
  { s: "KEEP", y: 2, t: 2 }, { s: "TURN", y: 2, t: -1 }, { s: "WEAK", y: 2, t: 1 }, { s: "FELL", y: 2, t: 2, c: 90 }, { s: "NEW", y: -3, t: 2 }, { s: "DOWN", y: -1, t: -1 },
  { s: "SKEEP", y: 2, t: 2, scan: true }, { s: "STURN", y: 2, t: -3, scan: true }, { s: "SFELL", y: 2, t: 2, c: 80, scan: true }, { s: "SNEW", y: -6, t: 2, scan: true },
  { s: "LATE", y: 2, t: 2, late: true },
];
const READING: Record<number, string> = { 2: "buy", 1: "buy", [-1]: "sell", [-3]: "watch", [-6]: "none" };

const row = (r: Case, day: string, code: number | null) => ({
  symbol: r.s, name: `${r.s} Corp`, venue: "listed", exchange: "nyse", kind: "stock", band: "mid", close: day === T ? r.c ?? 100 : 100, day, verdict: code, reading: code == null ? null : READING[code],
  rank: code == null ? null : code === 2 ? 5.5 : code === 1 ? 4.5 : code === -3 ? 2 : code === -6 ? 1 : 0.1, liquidity: "liquid", dollar_vol: 3e7, dv_basis: "usual", in_scan: !!r.scan, bars: 460, reason: null,
});
async function putRow(sql: Sql, r: Case, day: string, code: number | null) {
  const x = row(r, day, code);
  await sql`delete from screener_rows where symbol = ${x.symbol}`;
  await sql`insert into screener_rows (symbol, name, venue, exchange, kind, band, close, day, verdict, reading, rank, liquidity, dollar_vol, dv_basis, in_scan, bars, reason) values
    (${x.symbol}, ${x.name}, ${x.venue}, ${x.exchange}, ${x.kind}, ${x.band}, ${x.close}, ${x.day}::date, ${x.verdict}, ${x.reading}, ${x.rank}, ${x.liquidity}, ${x.dollar_vol}, ${x.dv_basis}, ${x.in_scan}, ${x.bars}, ${x.reason})`;
}
const viewOf = (day: string, k: "y" | "t") => ({ v: 3, day, at: "", source: "", scanned: 4, read: 4, counts: { buy: CASES.filter((r) => r.scan && r[k] > 0).length, watch: 0, none: 0, sell: 0 }, boardAt: null, all: Object.fromEntries(CASES.filter((r) => r.scan).map((r) => [r.s, [READING[r[k]], 2, r[k]]])), top: [], assets: null });
const putView = (sql: Sql, day: string, k: "y" | "t") => sql`insert into kv (key, value, at) values ('signals1-today', ${JSON.stringify(viewOf(day, k))}::jsonb, now()) on conflict (key) do update set value = excluded.value`;

async function store() {
  const sql = await migratedDb();
  for (const r of CASES) await putRow(sql, r, Y, r.y);
  await sql`insert into closes_daily (symbol, day, close, source) select 'SPY', x.d::date, 400 + x.i, 'test' from unnest(${back}::text[]) with ordinality as x(d, i)`;
  for (const r of CASES.filter((x) => x.scan)) await sql`insert into closes_daily (symbol, day, close, source) select ${r.s}, x.d::date, case when x.d = ${T} then ${r.c ?? 100}::float8 else 100 end, 'test' from unnest(${back}::text[]) as x(d)`;
  const { writePacks } = await import("../screener-every.server.ts");
  await writePacks(sql, CASES.filter((r) => !r.scan).map((r) => ({ symbol: r.s, pack: { d: back, c: back.map((d) => (d === T ? r.c ?? 100 : 100)), v: back.map(() => 300000) }, longRead: T, reseed: false })));
  await putView(sql, Y, "y");
  for (const [i, r] of CASES.entries()) await sql`insert into value_rows (symbol, day, built_at, rank, not_buy, tier, score, valuation, name, sector, close, market_value, row)
    values (${r.s}, ${Y}::date, now(), ${i + 1}, 1, 'passes', 50, 50, ${r.s}, 'Tech', 100, 1000000000, ${JSON.stringify({ s: r.s, n: r.s, day: Y, rank: i + 1, verdict: { buy: false, reason: "x", line: "x" }, signalVerdict: r.scan ? { code: r.y } : null })}::jsonb)`;
  await sql`insert into kv (key, value, at) values ('value1-view', ${JSON.stringify({ day: Y, ranked: 11, buys: 0 })}::jsonb, now())`;
  const { writeStrictDay } = await import("../buys6/shown.server.ts");
  assert.match(await writeStrictDay(sql, Y, at - 86_400_000), /: 8 of 8 stocks/);
  return sql;
}

type Said = { surface: string; s: string; buy: boolean; /** the close the word is for */ day: string | null; /** the close of the price beside it */ price: string | null; dated: boolean };
/** Every surface's word for every stock it shows, as its page draws it. */
async function said(sql: Sql, now = at): Promise<Said[]> {
  const out: Said[] = [];
  const add = (surface: string, s: string, buy: boolean, price: string | null, wordDay?: string | null) => out.push({ surface, s, buy, day: wordDay ?? price, price, dated: !!wordDay });
  const isBuy = (v: number | null | undefined) => v === 1 || v === 2;
  const { readStrictDays } = await import("../buys6/shown.server.ts");
  const days = await readStrictDays(sql);
  const { everyStockPage, everyStockCsv } = await import("../screener-every.server.ts");
  const every = await everyStockPage(sql, { fresh: "any" }, now);
  assert.equal(every.rows.length, CASES.length);
  for (const r of every.rows) add("Every stock", r.symbol, isBuy(r.verdict), r.day, r.wordDay);
  const only = await everyStockPage(sql, { fresh: "any", reading: "buy" }, now);
  assert.deepEqual(only.rows.map((r) => r.symbol).sort(), every.rows.filter((r) => isBuy(r.verdict)).map((r) => r.symbol).sort(), "the BUY filter holds the BUYs drawn");
  assert.equal(every.strict.buys, only.rows.filter((r) => (r.wordDay ?? r.day)! >= every.last).length, "the count beside the list is the list's, for its own close");
  const csv = (await everyStockCsv(sql, { fresh: "any" }, now)).csv.trim().split("\n").map((l) => l.split(","));
  const col = (name: string) => csv[0].indexOf(name);
  for (const l of csv.slice(1)) {
    const price = l[col("close_day")], word = l.at(-1) || null;
    add("Download", l[0], /LEANS UP/.test(l.join(",")), price, word === price ? null : word);
  }
  const { wideReadings } = await import("../signals/wide-cells.server.ts");
  for (const [s, w] of Object.entries((await wideReadings(sql, CASES.map((r) => r.s), days)).rows)) add("list cells", s, isBuy(w[2]), w[3], w[5]);
  const { readSignalsToday } = await import("../signals/today.server.ts");
  const { shownToday, shownVerdict } = await import("../buys6/shown-views.ts");
  const view = shownToday((await readSignalsToday(sql))!, days);
  for (const [s, w] of Object.entries(view.all)) add("Today", s, isBuy(w[2]), view.day, w[3]);
  for (const x of view.top) add("Today's list", x.s, isBuy(x.v), x.day, x.wordDay);
  assert.equal(view.counts.buy, Object.values(view.all).filter((x) => isBuy(x[2])).length);
  const { bestPage } = await import("../screener-best.server.ts");
  const { opportunitiesPage } = await import("../screener-opps.server.ts");
  for (const r of (await bestPage(sql, now)).rows) add("Best buys", r.symbol, true, r.day, r.wordDay);
  for (const r of (await opportunitiesPage(sql, now)).rows) add("Opportunities", r.symbol, true, r.day, r.wordDay);
  const { loadValuePage } = await import("../value/view.server.ts");
  const { DEFAULT_QUERY } = await import("../value/view.ts");
  const value = await loadValuePage(sql, DEFAULT_QUERY);
  for (const r of value.rows) add("Undervalued", r.s, r.shown!.buy, r.day, (r.shown as { wordDay?: string }).wordDay);
  assert.equal(value.strict!.buys, value.rows.filter((r) => r.shown!.buy).length);
  const { ratingsFor } = await import("../rating-tool.server.ts");
  for (const r of CASES) {
    const [x] = await ratingsFor(sql, r.s);
    if (x.word !== "no reading") add("tools", r.s, /LEANS UP/.test(x.word), x.session);
  }
  const { scansPage } = await import("../screener-scan.server.ts");
  const scans = await scansPage(sql, now);
  for (const r of scans.added) add("Scans, new", r.symbol, isBuy(r.verdict), r.day, r.wordDay);
  // The Signal card reads the stock's own closes, which are in before anything has checked them.
  if (days[0].day === T) {
    const spy = back.map((_, i) => 401 + i);
    for (const r of CASES.filter((x) => !x.late)) {
      const v = { buy: r.t > 0, word: r.t > 0 ? "BUY" : "NOT A BUY", strength: r.t === 2 ? "strong" : null, code: r.t as VerdictCode, reason: "", reading: READING[r.t], honesty: "" } as never;
      const x = shownVerdict(v, { symbol: r.s, day: T, kind: "stock", closes: back.map((d) => (d === T ? r.c ?? 100 : 100)), spy }, days);
      add("Signal card", r.s, x.buy, T, x.wordDay);
    }
  }
  return out;
}

/** The promise at every step. `fails`: stocks whose new close is in the pages' reach and fails the rule. */
function check(step: string, all: readonly Said[], want: { buys: string[]; /** Best buys and Opportunities, when a finished session leaves out a stock with no close on it. */ lists?: string[]; fails?: string[] }) {
  for (const x of all) assert.ok(x.day === x.price || x.dated, `${step}: ${x.surface} ${x.s} has a word for ${x.day} beside a ${x.price} price without its date`);
  for (const r of CASES) {
    const buys = all.filter((x) => x.s === r.s && x.buy), nots = all.filter((x) => x.s === r.s && !x.buy);
    for (const b of buys) for (const n of nots) assert.notEqual(b.day, n.day, `${step}: ${r.s} is a BUY on ${b.surface} and not on ${n.surface}, both for ${b.day}`);
    assert.ok(new Set(buys.map((b) => b.day)).size <= 1, `${step}: ${r.s} is a BUY for two closes`);
    if (want.fails?.includes(r.s)) assert.deepEqual(buys.map((b) => b.surface), [], `${step}: ${r.s} fails at the new close and is still a BUY`);
  }
  for (const surface of ["Every stock", "Best buys", "Opportunities", "Undervalued"]) assert.deepEqual(all.filter((x) => x.surface === surface && x.buy).map((x) => x.s).sort(), (/^(Best|Opp)/.test(surface) && want.lists) || want.buys, `${step}: ${surface}`);
}

const OLD = ["FELL", "KEEP", "LATE", "SFELL", "SKEEP", "STURN", "TURN", "WEAK"];

test("every surface agrees at every step of the changeover, half-way through a lap too", async () => {
  const sql = await store();
  const { readStrictDays, settleBefore, writeStrictDay } = await import("../buys6/shown.server.ts");
  const word = async (s: string) => (await said(sql)).filter((x) => x.s === s && x.buy).map((x) => x.day);

  // The market has closed and nothing of the new close is stored: the lists stand on the last finished session.
  check("before the new close", await said(sql), { buys: OLD });
  const { bestPage } = await import("../screener-best.server.ts");
  assert.equal((await bestPage(sql, at)).last, Y);

  // A lap, one row at a time, the names that fail settled just before their row is written (screener-every.server.ts).
  const lap = CASES.filter((r) => !r.late), failed: string[] = [];
  for (const r of lap) {
    const code = r.scan ? null : r.t; // the nightly view has not read the new close yet
    await settleBefore(sql, T, [row(r, T, code)]);
    if (OLD.includes(r.s) && (r.c || (!r.scan && r.t !== 2))) failed.push(r.s);
    check(`row ${r.s} settled`, await said(sql), { buys: OLD.filter((s) => !failed.includes(s)), fails: failed });
    await putRow(sql, r, T, code);
    check(`row ${r.s} written`, await said(sql), { buys: OLD.filter((s) => !failed.includes(s)), fails: failed });
  }
  assert.deepEqual(failed, ["TURN", "WEAK", "FELL", "SFELL"]);
  assert.deepEqual([...new Set(await word("KEEP"))], [Y], "the old word stays, with the old date");

  // The call's own answer: the rows with a reading are settled, the session is still open.
  assert.match(await writeStrictDay(sql, T, at), /still being checked/);
  assert.equal((await readStrictDays(sql))[0].open, true);
  check("after the first call", await said(sql), { buys: ["KEEP", "LATE", "NEW", "SKEEP", "STURN"], fails: failed });
  assert.deepEqual([[...new Set(await word("KEEP"))], [...new Set(await word("NEW"))], [...new Set(await word("SKEEP"))]], [[T], [T], [Y]]);
  const { stateLine } = await import("../buys6/shown.ts");
  assert.match(stateLine(await readStrictDays(sql), Y)!, new RegExp(`^The ${T} close is still being checked\\..*answer from the ${Y} close`));

  // The nightly view: its answer is stored first, then the view (signals/today.server.ts beforeView).
  await writeStrictDay(sql, T, at, viewOf(T, "t") as never);
  const done = ["KEEP", "LATE", "NEW", "SKEEP", "SNEW"], lists = done.filter((s) => s !== "LATE"), out = [...failed, "STURN"];
  check("the view's answer is in", await said(sql), { buys: done, lists, fails: out });
  await putView(sql, T, "t");
  check("the view is in", await said(sql), { buys: done, lists, fails: out });
  assert.equal((await readStrictDays(sql))[0].open, undefined, "both halves are read");

  // The next lap writes the readings, then the late listing's close.
  for (const r of lap) {
    await settleBefore(sql, T, [row(r, T, r.t)]);
    await putRow(sql, r, T, r.t);
  }
  await writeStrictDay(sql, T, at);
  check("the next lap", await said(sql), { buys: done, lists, fails: out });
  await putRow(sql, CASES.find((r) => r.late)!, T, 2);
  await writeStrictDay(sql, T, at);
  check("the lap is done", await said(sql), { buys: done, fails: out });
  assert.deepEqual([...new Set((await said(sql)).filter((x) => x.buy).map((x) => x.day))], [T]);
});

test("SPY falling under its average at the new close ends every BUY at once, before any row is written", async () => {
  const sql = await store();
  await sql`update closes_daily set close = 1 where symbol = 'SPY' and day = ${T}::date`;
  const { writeStrictDay } = await import("../buys6/shown.server.ts");
  await putRow(sql, CASES.find((r) => r.s === "DOWN")!, T, -1);
  await writeStrictDay(sql, T, at);
  assert.deepEqual((await said(sql)).filter((x) => x.buy && x.surface !== "Signal card").map((x) => `${x.surface} ${x.s}`), []);
});

test("an old word lasts one session only, and never on a finished one", async () => {
  const { wordOf, listDay, shownNames, NOT_CHECKED } = await import("../buys6/shown.ts");
  const day = (d: string, o = {}) => ({ day: d, at: "", up: true, laggard: null, names: [["A", "A Corp", 10]] as Array<[string, string, number]>, missed: {}, other: [], ...o });
  const code = (d: string, days: never[] | ReturnType<typeof day>[]) => wordOf({ symbol: "A", day: d, code: 2 }, days);
  assert.deepEqual(code(T, [day(Y)]), { code: 2, day: Y });
  assert.deepEqual(code("2027-02-03", [day(Y)]), { code: NOT_CHECKED, day: "2027-02-03" }, "two sessions on it is not known");
  assert.deepEqual(code(T, [day(T, { names: [] }), day(Y)]), { code: NOT_CHECKED, day: T }, "a finished check that lacks the stock is not overruled");
  assert.deepEqual(code(T, [day(T, { names: [], open: true }), day(Y)]), { code: 2, day: Y });
  assert.deepEqual(wordOf({ symbol: "A", day: T, code: 1 }, [day(Y)]), { code: -12, day: T }, "a weak uptrend already fails");
  assert.deepEqual(wordOf({ symbol: "A", day: Y, code: 2 }, [day(T, { names: [], missed: { A: -20 }, open: true }), day(Y)] as never), { code: -20, day: T }, "a page still on the old close takes the newer no");
  assert.deepEqual([listDay([day(Y)], T), listDay([day(T), day(Y)], T), listDay([day(Y)], "2027-02-03"), listDay([], T)], [Y, T, "2027-02-03", T]);
  assert.deepEqual(shownNames([day(T, { names: [["B", "B", 1]], missed: { A: -20 }, open: true }), day(Y)] as never, T).map((x) => x.symbol), ["B"]);
});

test("stocks that miss exactly one condition are counted by condition, every condition worked out", async () => {
  const sql = await store();
  for (const r of CASES) await putRow(sql, r, T, r.t);
  await sql`update screener_rows set dollar_vol = 1000000 where symbol in ('NEW', 'FELL')`;
  await sql`update screener_rows set close = 4 where symbol = 'KEEP'`;
  const { oneMisses } = await import("../buys6/shown.server.ts");
  // KEEP under $5; NEW on trading; WEAK on strength; SFELL on the 52-week high; FELL misses two; LATE, SKEEP, SNEW none.
  assert.deepEqual(await oneMisses(sql, T), { buys: 8, none: 3, one: { "under $5 a share": 1, "trades under $20M a day": 1, "the uptrend is weak, not strong": 1, "more than 5% below its 52-week high": 1 }, more: 1 });
});

test("the real lap settles a falling stock before its row is written, and the nightly step its answer before the view", async () => {
  const sql = await migratedDb();
  const { buildScreenerRows, everyStockPage, writePacks } = await import("../screener-every.server.ts");
  const { storeShownBuys } = await import("../test-pglite.ts");
  for (const s of ["HOLD", "SINK"]) {
    // A steady climb with a weekly ripple: the older rule reads HOLD a strong uptrend at both closes.
    const c = back.map((d, i) => (d === T && s === "SINK" ? 60 : 50 + (i + 4) * 0.08 + ((i + 4) % 7) * 0.6));
    await sql`insert into universe_names (symbol, ms_symbol, name, mic, venue, yahoo, price, prev_close, price_day, price_source) values (${s}, ${s}, ${s}, 'XNAS', 'listed', ${s}, ${c.at(-1)!}, ${c.at(-2)!}, ${T}, 'yahoo-wide')`;
    await writePacks(sql, [{ symbol: s, pack: { d: back, c, v: back.map(() => 1_000_000) }, longRead: T, reseed: false }]);
    await putRow(sql, { s, y: 2, t: 2 }, Y, 2);
  }
  await sql`insert into closes_daily (symbol, day, close, source) select 'SPY', x.d::date, 400 + x.i * 0.05, 'test' from unnest(${back}::text[]) with ordinality as x(d, i)`;
  await storeShownBuys(sql, Y, ["HOLD", "SINK"]);
  const mid: string[][] = [];
  const query = sql.query;
  sql.query = (async (text: string, params?: unknown[]) => {
    const got = await query(text, params);
    if (/insert into screener_rows/.test(text)) mid.push((await everyStockPage(sql, { fresh: "any", reading: "buy" }, at)).rows.map((r) => `${r.symbol} ${r.wordDay ?? r.day}`));
    return got;
  }) as typeof sql.query;
  const note = await buildScreenerRows(sql, { until: at + 100_000, deps: { now: () => at, markets: [], small: [], directory: [["HOLD", "Hold", "Q", "s", 0], ["SINK", "Sink", "Q", "s", 0]], gate: { shown: true, every: 56 } } });
  assert.match(note, /stricter BUYs shown for 2027-02-02/);
  assert.ok(mid.length > 0, "the lap was looked at in the middle");
  for (const m of mid) assert.deepEqual(m, [`HOLD ${Y}`], "in the middle of the lap");
  const after = (await everyStockPage(sql, { fresh: "any" }, at)).rows.filter((r) => r.symbol !== "SPY").map((r) => [r.symbol, r.verdict === 2, r.wordDay ?? r.day]);
  assert.deepEqual(after.sort(), [["HOLD", true, T], ["SINK", false, T]].sort(), "at its end");
  const { readFileSync } = await import("node:fs");
  const today = readFileSync(new URL("../signals/today.server.ts", import.meta.url), "utf8");
  assert.ok(today.indexOf("await opts.beforeView(view)") > 0 && today.indexOf("await opts.beforeView(view)") < today.indexOf("values (${TODAY_KEY}, ${JSON.stringify(view)}"));
});

test("two writers: an open answer keeps what the other has settled, a finished one stands alone", async () => {
  const { mergeOpen } = await import("../buys6/shown.server.ts");
  const stored = { day: T, at: "", up: true, laggard: null, names: [["B", "B", 1]] as Array<[string, string, number]>, missed: { A: -20 as const }, other: [], open: true as const, gone: { C: -1 as VerdictCode } };
  const fresh = { ...stored, names: [["A", "A", 1]] as Array<[string, string, number]>, missed: {}, gone: undefined };
  const m = mergeOpen(fresh, stored);
  assert.deepEqual([m.names.map((x) => x[0]), m.missed, m.gone], [["A", "B"], {}, { C: -1 }], "the newer reading of A wins; B and C stay settled");
  const { open: _, ...finished } = fresh;
  assert.equal(mergeOpen(finished, stored), finished);
});
