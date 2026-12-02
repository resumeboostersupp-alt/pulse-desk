// A replay check for the live picks engine (register 2026-12-02-picks-engine). It is NOT part of
// "npm test": it needs the local history file data/cache/monthly-full.json, takes a minute or two,
// and makes no network request of any kind.
//
//   node --experimental-strip-types scripts/check-picks-live-replay.mjs
//
// What it proves: the live month-end step (src/lib/picks.server.ts stepPicks, the code that will run
// in production) fed the history's own prices for its last month gives the same lists, the same fit
// and the same scores as the history run stored in src/lib/picks-engine-results.ts.
//   1. The history walk (scripts/backtest-picks-engine.mjs, unchanged) is run to the month BEFORE the
//      history's last (2026-10): its lists, weights and fit sums are the live step's starting point.
//   2. stepPicks runs at 03:00 UTC on 2026-12-01 against an in-memory database and a fake feed that
//      answers the spark requests from the same history prices (60 month-ends ending 2026-11) and
//      every daily request with "not found". It adds month 2026-10 to the fit, scores 2026-11 and
//      steps both lists, exactly as it will each live month.
//   3. The lists it writes are compared with lastLists, its fit sums with `stats`, and each listed
//      stock's score and place with the stored ones.
// One known difference is reported, not hidden: the history's under-$5 rule uses printed prices
// (adjusted prices with later splits undone), the live step uses the feed's close. The fake feed here
// serves the history's dividend-adjusted closes, so a stock near $5 could in principle be treated
// differently; the check lists any listed stock whose two prices sit on opposite sides of $5.
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { alignSeries, keepComplete } from "./backtest-model-portfolio.mjs";
import { historyCalendar, prepare, printedCloses, walk } from "./backtest-picks-engine.mjs";
import { PICKS_RULE as R, solveRidge } from "../src/lib/picks-engine.ts";
import { picksEngineResults as H } from "../src/lib/picks-engine-results.ts";
import { monthsEnding, stepPicks } from "../src/lib/picks.server.ts";

const t0 = Date.now();
const secs = () => `${((Date.now() - t0) / 1000).toFixed(0)}s`;
const { universe } = await import(new URL("../src/lib/universe-data.ts", import.meta.url).href);
const sectorOf = new Map(universe.markets.map((m) => [m.s, m.sec]));
const cacheDir = fileURLToPath(new URL("../data/cache/", import.meta.url));
const raw = new Map();
const months = new Set();
for (const [symbol, entries] of Object.entries(JSON.parse(readFileSync(`${cacheDir}monthly-full.json`, "utf8")))) {
  raw.set(symbol, new Map(entries));
  for (const [m] of entries) months.add(m);
}
const calendar = historyCalendar(months);
const { kept } = keepComplete(raw, calendar);
const series = alignSeries(kept, calendar);
const symbols = [...series.keys()].sort();
const closes = symbols.map((s) => series.get(s));
const sectors = symbols.map((s) => {
  const v = sectorOf.get(s);
  return v && v.trim() ? v : R.otherSector;
});
const floor = symbols.map((s, k) => {
  const f = `${cacheDir}monthly-full-raw/${encodeURIComponent(s)}.json`;
  let printed = null;
  if (existsSync(f)) {
    try {
      printed = printedCloses(JSON.parse(readFileSync(f, "utf8")));
    } catch {
      printed = null;
    }
  }
  return calendar.map((m, i) => printed?.get(m) ?? closes[k][i]);
});
const panel = { calendar, symbols, sectors, closes, floor, symIndex: new Map(symbols.map((s, k) => [s, k])) };
const last = calendar.at(-1);
assert.equal(last, H.lastLists.asOf, "the history file's last month is the results file's");
assert.equal(symbols.length, H.stocks, "the same stocks as the results file");
const prevMonth = calendar.at(-2);
console.log(`${symbols.length} stocks, ${calendar[0]} to ${last}; preparing (${secs()})`);
const prep = prepare(panel);
const start = calendar.indexOf(R.startMonth);

// 0. The history walk itself still gives the stored lists (so the starting point below is the real one).
const full = walk(panel, prep, { start, cost: R.cost });
const sym = (xs) => xs.map((x) => `${x.symbol}@${x.bought}`).sort();
assert.deepEqual(sym(full.last.b.holdings), sym(H.lastLists.buy), "history walk reproduces lastLists.buy");
assert.deepEqual(sym(full.last.a.holdings), sym(H.lastLists.avoid), "history walk reproduces lastLists.avoid");
console.log(`history walk reproduces the stored lists (${secs()})`);

// 1. The walk to the month before the last.
const upto = walk(panel, prep, { start, cost: R.cost, end: calendar.indexOf(prevMonth) });
assert.equal(calendar[upto.last.t], prevMonth);
assert.equal(upto.stats.through, calendar.at(-3), "the sums at the second-to-last act run through the month before it");
const hold = (hs) => hs.map((h) => ({ symbol: h.symbol, sector: h.sector, bought: h.bought, weight: h.weight }));
const history = { stats: upto.stats, statsUsedAt: prevMonth, lastLists: { asOf: prevMonth, buy: hold(upto.last.b.holdings), avoid: hold(upto.last.a.holdings) } };

// 2. The live step on an in-memory database, fed the same prices.
const { PGlite } = await import("@electric-sql/pglite");
const pg = new PGlite();
await pg.exec(`
  create table estimates (
    id bigserial primary key, kind text not null, subject text not null, slot text not null,
    made_at timestamptz not null default now(), due_at timestamptz not null, quoted double precision,
    detail jsonb not null, graded_at timestamptz, hit boolean, outcome jsonb, unique (kind, subject, slot));
  create table kv (key text primary key, value jsonb not null, at timestamptz not null default now());`);
const sql = async (strings, ...values) => {
  let text = strings[0];
  values.forEach((_, i) => (text += `$${i + 1}${strings[i + 1]}`));
  return (await pg.query(text, values)).rows;
};
sql.query = async (text, params = []) => (await pg.query(text, params)).rows;

const window60 = monthsEnding(last, 60);
const at = new Map(calendar.map((m, i) => [m, i]));
const urls = [];
const fetcher = async (url) => {
  urls.push(url);
  const u = new URL(url);
  assert.equal(u.host, "query1.finance.yahoo.com");
  const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  if (u.pathname !== "/v7/finance/spark") return json({ chart: { result: null } }, 404);
  const result = (u.searchParams.get("symbols") ?? "").split(",").map((s) => {
    const c = series.get(s);
    const have = window60.filter((m) => at.has(m) && c?.[at.get(m)] != null);
    return { symbol: s, response: [{ timestamp: have.map((m) => Date.parse(`${m}-15T00:00:00Z`) / 1000), indicators: { quote: [{ close: have.map((m) => c[at.get(m)]) }] } }] };
  });
  return json({ spark: { result } });
};
const now = new Date(`${monthsEnding(last, 1)[0]}-01T00:00:00Z`);
now.setUTCMonth(now.getUTCMonth() + 1);
now.setUTCHours(3);
const list = symbols.map((s) => ({ s, n: s, sec: sectorOf.get(s) ?? "" }));
let note = "";
for (let k = 0; k < 50 && !/written/.test(note); k++) note = await stepPicks(sql, now, { budgetMs: 1e9, pauseMs: 0, fetch: fetcher, universe: list, history });
console.log(`live step: ${note} (${urls.length} requests, ${secs()})`);
assert.match(note, /written/);
const [{ value: state }] = await sql`select value from kv where key = 'picks-state'`;

// 3. The comparisons.
assert.equal(state.asOf, last);
assert.deepEqual(sym(state.buy), sym(H.lastLists.buy), "live BUY list = history's last BUY list");
assert.deepEqual(sym(state.avoid), sym(H.lastLists.avoid), "live AVOID list = history's last AVOID list");
assert.equal(state.stats.through, H.stats.through);
assert.equal(state.stats.n, H.stats.n, "the same number of stock-months in the fit");
const rel = (a, b) => Math.abs(a - b) / Math.max(1, Math.abs(b));
let worst = 0;
for (const key of ["sz", "zz", "zy"]) state.stats[key].forEach((v, j) => (worst = Math.max(worst, rel(v, H.stats[key][j]))));
worst = Math.max(worst, rel(state.stats.syy, H.stats.syy));
assert.ok(worst < 1e-9, `fit sums agree (largest relative difference ${worst})`);
const fit = solveRidge(H.stats);
state.fit.weights.forEach((w, j) => assert.ok(Math.abs(w - fit.weights[j]) < 1e-12, `weight ${j}`));
const storedOf = new Map([...H.lastLists.buy, ...H.lastLists.avoid].map((e) => [e.symbol, e]));
let scoreDiff = 0;
const placeDiffs = [];
for (const p of [...state.buy, ...state.avoid]) {
  const e = storedOf.get(p.symbol);
  scoreDiff = Math.max(scoreDiff, Math.abs(Math.round(p.score * 1e5) / 1e5 - e.score));
  if (p.place !== e.place) placeDiffs.push(`${p.symbol} ${p.place} vs ${e.place}`);
}
assert.ok(scoreDiff < 1.5e-5, `scores agree to the stored 5 decimals (largest difference ${scoreDiff})`);
assert.deepEqual(placeDiffs, [], "places agree");
const li = calendar.length - 1;
const sides = [];
for (let k = 0; k < symbols.length; k++) {
  const a = closes[k][li];
  const b = floor[k][li];
  if (a != null && b != null && (a >= R.minPrice) !== (b >= R.minPrice)) sides.push(`${symbols[k]} adjusted ${a.toFixed(2)} printed ${b.toFixed(2)}`);
}
console.log(`stocks whose adjusted and printed ${last} closes sit on opposite sides of $${R.minPrice}: ${sides.length ? sides.join("; ") : "none"}`);
console.log(`PASS: the live step reproduces the history's ${last} lists (${state.buy.length} + ${state.avoid.length}), fit sums (largest relative difference ${worst.toExponential(1)}), weights and scores from ${state.ranked} scored stocks (${secs()}).`);
