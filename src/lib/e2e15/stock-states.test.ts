// e2e15 item 1: a page with no stock BUY says why, and the three causes never share a sentence: SPY under its 200-day
// average, the close not checked yet, checked and no stock met the rule. Each state is stored for real and every
// surface's own server answer is read; the lists that read the shared view in the browser are held to the same sentence
// by their source. Made-up stores, no outside host, dates injected.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { aliasImports, migratedDb } from "../test-pglite.ts";
import { previousSession, sessionCloseMs } from "../nyse-calendar.ts";
import { emptyLine, noBuysHere, spyGap, stockState, strictNote, type StrictDay } from "../buys6/shown.ts";

aliasImports();
const DAY = "2027-02-02", at = (sessionCloseMs(DAY) ?? 0) + 9 * 3600_000;
const back = [DAY];
while (back.length < 260) back.unshift(previousSession(back[0]));

type State = "spy-below" | "unchecked" | "none" | "some";
/** Two strong stocks; in "none" both sit well under their 52-week high, so the rule names neither. */
async function store(state: State) {
  const sql = await migratedDb();
  const far = state === "none";
  for (const s of ["AAA", "BBB"]) {
    const scan = s === "AAA", closes = back.map((_, i) => (far && i === 200 ? 200 : 100));
    await sql`insert into screener_rows (symbol, name, venue, exchange, kind, band, close, day, verdict, reading, rank, liquidity, dollar_vol, dv_basis, in_scan, bars, reason) values
      (${s}, ${`${s} Corp`}, 'listed', 'nyse', 'stock', 'mid', 100, ${DAY}::date, 2, 'buy', 5.5, 'liquid', 30000000, 'usual', ${scan}, 460, 'above its averages')`;
    if (scan) await sql`insert into closes_daily (symbol, day, close, source) select ${s}, x.d::date, x.c, 'test' from unnest(${back}::text[], ${closes}::float8[]) as x(d, c)`;
    const { writePacks } = await import("../screener-every.server.ts");
    await writePacks(sql, [{ symbol: s, pack: { d: back, c: closes, v: back.map(() => 300000) }, longRead: DAY, reseed: false }]);
    await sql`insert into value_rows (symbol, day, built_at, rank, not_buy, tier, score, valuation, name, sector, close, market_value, row)
      values (${s}, ${DAY}::date, now(), ${scan ? 1 : 2}, 0, 'passes', 50, 50, ${s}, 'Tech', 100, 1000000000, ${JSON.stringify({ s, n: s, day: DAY, rank: scan ? 1 : 2, verdict: { buy: true, reason: "buy", line: "x" }, signalVerdict: { code: 2 } })}::jsonb)`;
  }
  await sql`insert into closes_daily (symbol, day, close, source) select 'SPY', x.d::date, ${state === "spy-below" ? 800 : 400} + ${state === "spy-below" ? -1 : 1} * x.i, 'test' from unnest(${back}::text[]) with ordinality as x(d, i)`;
  await sql`insert into kv (key, value, at) values ('value1-view', ${JSON.stringify({ day: DAY, ranked: 2, buys: 2, listed: 2, tiers: { passes: 2, unclear: 0, trap: 0 } })}::jsonb, now())`;
  await sql`insert into kv (key, value, at) values ('signals1-today', ${JSON.stringify({ v: 1, day: DAY, at: "", source: "", scanned: 1, read: 1, counts: { buy: 1, watch: 0, none: 0, sell: 0 }, boardAt: null, all: { AAA: ["buy", 5.5, 2] }, top: [], assets: null })}::jsonb, now())`;
  if (state !== "unchecked") await (await import("../buys6/shown.server.ts")).writeStrictDay(sql, DAY, at);
  return sql;
}

const WANT: Record<State, RegExp> = {
  "spy-below": /No stock is a BUY at the 2027-02-02 close, because SPY closed at 540\.00, 15\.56% below its 200-day average of 639\.50\./,
  unchecked: /The 2027-02-02 close has not been checked against the stricter rule yet, so no stock is called a BUY on it\./,
  none: /No stock met the stricter rule at the 2027-02-02 close\./,
  some: /SPY closed at 660\.00 on 2027-02-02, 17\.75% above its 200-day average of 560\.50\. When SPY closes at or below that average, no stock is a BUY\./,
};

for (const state of ["spy-below", "unchecked", "none", "some"] as const)
  test(`${state}: every surface says so in its own answer`, async () => {
    const sql = await store(state);
    const { readStrictDays } = await import("../buys6/shown.server.ts");
    const days = await readStrictDays(sql), said = new Map<string, string>(), buys = new Map<string, number>();
    const { everyStockPage } = await import("../screener-every.server.ts");
    const every = await everyStockPage(sql, { kind: "all", reading: "buy" }, at);
    said.set("Every stock", state === "some" ? every.strict.note : every.strict.empty), buys.set("Every stock", every.total);
    const best = await (await import("../screener-best.server.ts")).bestPage(sql, at);
    said.set("Best buys", state === "some" ? best.strictNote! : best.empty!), buys.set("Best buys", best.rows.length);
    const opps = await (await import("../screener-opps.server.ts")).opportunitiesPage(sql, at);
    said.set("Opportunities", state === "some" ? opps.strictNote! : opps.empty!), buys.set("Opportunities", opps.rows.length);
    const { loadValuePage } = await import("../value/view.server.ts");
    const { DEFAULT_QUERY } = await import("../value/view.ts");
    const value = await loadValuePage(sql, { ...DEFAULT_QUERY, buys: true });
    said.set("Undervalued", state === "some" ? value.strict!.note : value.strict!.empty), buys.set("Undervalued", value.rows.length);
    // Today, and the one view Swing, Under $10, Picks, the board and the Stocks list read in the browser.
    const { shownToday, shownVerdict, strictForSymbol } = await import("../buys6/shown-views.ts");
    const today = shownToday((await (await import("../signals/today.server.ts")).readSignalsToday(sql))!, days);
    assert.equal(today.stock!.state, state);
    said.set("Today and the shared view", today.stock!.line), buys.set("Today and the shared view", Object.values(today.all).filter((x) => x[2] === 2).length);
    const filter = noBuysHere({ stock: today.stock, note: null });
    if (state === "some") assert.equal(filter, "No stock on this list is a BUY at this close.");
    else said.set("a Buys only filter", filter);
    for (const [surface, words] of said) for (const [k, re] of Object.entries(WANT)) assert.equal(re.test(words), k === state, `${surface} in "${state}" against "${k}": ${words}`);
    for (const [surface, n] of buys) assert.equal(n > 0, state === "some", `${surface} lists ${n}`);

    // The stock page's Signal card: its own cut of the answer; "none met the rule" is not claimed there, the stock's own reason is.
    const card = strictNote(strictForSymbol(days, "AAA"), DAY);
    const v = shownVerdict({ buy: true, word: "BUY", strength: "strong", code: 2, reason: "", reading: "buy", honesty: "" } as never, { symbol: "AAA", day: DAY, kind: "stock" }, strictForSymbol(days, "AAA"));
    assert.equal(v.buy, state === "some");
    if (state === "none") assert.match(v.reason, /5% below its 52-week high/), assert.match(card, /17\.75% above its 200-day average/);
    else assert.match(card, WANT[state]);
  });

test("the lists that read the shared view draw its sentence, and no list keeps a claim of its own", () => {
  const src = (f: string) => readFileSync(new URL(`../../components/${f}.tsx`, import.meta.url), "utf8");
  for (const f of ["swing-tab", "swing2-panel", "under10-wide", "picks", "desk"]) assert.match(src(f), /<StockBuyState read=\{/, f);
  for (const f of ["under10-wide", "explosive-board", "desk"]) assert.match(src(f), /noBuysHere\(signalCells\)/, f);
  assert.match(src("signals-today"), /noStock \? <p [^>]*data-stock-state=\{noStock\.state\}>\{noStock\.line\}/);
  for (const f of ["screener-best", "screener-opps"]) assert.match(src(f), /\{view\.empty \?\?/, f);
  assert.match(src("screener-every"), /ok\.strict\.empty/);
  assert.match(src("undervalued-tab"), /page\.strict\?\.empty/);
});

const d = (x: Partial<StrictDay>): StrictDay => ({ day: DAY, at: "", up: true, laggard: null, names: [], missed: {}, other: [], ...x });
test("the words at the line itself, on an answer stored without figures, and on a page one close behind", () => {
  assert.equal(spyGap({ close: 687.1, avg: 684.16 }), "0.43% above its 200-day average of 684.16");
  assert.equal(spyGap({ close: 500, avg: 500 }), "level with its 200-day average of 500.00");
  assert.equal(spyGap({ close: 500.01, avg: 500 }), "less than 0.01% above its 200-day average of 500.00");
  assert.equal(stockState([d({ up: false })], DAY)!.line, `No stock is a BUY at the ${DAY} close: SPY is not above its 200-day average.`);
  assert.doesNotMatch(strictNote([d({ names: [["A", "A", 1]] })], DAY), /undefined|NaN/);
  // A page still on the close before takes the newest answer's cause, not "no stock met the rule".
  const was = previousSession(DAY), two = [d({ up: false, spy: { close: 1, avg: 2 } }), d({ day: was, names: [["A", "A", 1]] })];
  assert.equal(stockState(two, was)!.state, "spy-below");
  assert.match(emptyLine(two, was), /because SPY closed at 1\.00, 50\.00% below/);
  assert.equal(noBuysHere({ stock: null, note: null }), "The stock readings are still loading.");
  assert.equal(noBuysHere({ stock: null, note: "No stored readings yet." }), "No stored readings yet.");
});
