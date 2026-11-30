// Has backing the likelier side of a prediction-market bet paid?
//
//   npm run backtest:bets
//
// Registered in research/register.json (2026-11-30-likelier-side) before any
// settled price was read: the bands, the cost, the halves and the pass rule
// are fixed there. For each exchange, recently settled bets with real trading
// are priced as they stood a day before they closed; the likelier side is
// bought at that cost and held to settlement.
//
// Reads only public endpoints, slowly, and stops at once if an exchange
// refuses. The settled prices are kept in data/cache so a re-run asks nothing.
// Writes src/lib/bets-backtest.ts.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const { sureRecord, sureSide, SURE_BANDS } = await import(new URL("../src/lib/bets.ts", import.meta.url).href);
const register = JSON.parse(readFileSync(here("../research/register.json"), "utf8")).entries.find((e) => e.id === "2026-11-30-likelier-side");
if (!register) throw new Error("The registered test is missing from research/register.json.");

const K = "https://api.elections.kalshi.com/trade-api/v2";
const GAMMA = "https://gamma-api.polymarket.com";
const CLOB = "https://clob.polymarket.com";
const WANT = 700;
const LEAD = 24 * 3600;
/** Polymarket publishes no past bid and ask, so this is added to the price as the cost of buying. */
const POLY_HALF_GAP = 0.005;
const MIN_PER_HALF = 40;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let refused = false;
async function get(url) {
  const res = await fetch(url, { headers: { Accept: "application/json", "User-Agent": "PulseDesk/1.0" }, signal: AbortSignal.timeout(25000) });
  if (res.status === 429 || res.status === 403) {
    refused = true;
    return null;
  }
  return res.ok ? res.json() : null;
}

const cacheDir = here("../data/cache/");
const cacheFile = `${cacheDir}bets-history.json`;
if (!existsSync(cacheDir)) mkdirSync(cacheDir, { recursive: true });
const cache = existsSync(cacheFile) ? JSON.parse(readFileSync(cacheFile, "utf8")) : { kalshi: null, polymarket: null };

async function kalshiCases() {
  const out = { cases: [], seen: 0, noQuote: 0 };
  const now = Math.floor(Date.now() / 1000);
  let cursor = "";
  const picked = [];
  // Settled markets, leaving out the exchange's machine-made multi-leg combinations, which nobody trades.
  for (let page = 0; page < 60 && picked.length < WANT && !refused; page++) {
    const data = await get(`${K}/markets?status=settled&limit=1000&mve_filter=exclude&max_close_ts=${now - 2 * 3600}&min_close_ts=${now - 45 * 86400}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`);
    if (!data?.markets) break;
    for (const m of data.markets) {
      if (!(m.result === "yes" || m.result === "no") || Number(m.volume_fp) < 1000 || /^KXMVE/.test(m.ticker)) continue;
      // The market must have been open for more than a day, or there is no price a day ahead.
      if (Date.parse(m.close_time) - Date.parse(m.open_time) < (LEAD + 6 * 3600) * 1000) continue;
      picked.push(m);
      if (picked.length >= WANT) break;
    }
    cursor = data.cursor ?? "";
    if (!cursor) break;
    await sleep(450);
  }
  for (const m of picked) {
    if (refused) break;
    out.seen += 1;
    const close = Math.floor(Date.parse(m.close_time) / 1000);
    const at = close - LEAD;
    const series = m.event_ticker.split("-")[0];
    const data = await get(`${K}/series/${series}/markets/${m.ticker}/candlesticks?start_ts=${at - 6 * 3600}&end_ts=${at}&period_interval=60`);
    await sleep(450);
    const candle = (data?.candlesticks ?? []).filter((c) => c.end_period_ts <= at).at(-1);
    const bid = Number(candle?.yes_bid?.close_dollars);
    const ask = Number(candle?.yes_ask?.close_dollars);
    if (!Number.isFinite(bid) || !Number.isFinite(ask) || !(bid > 0) || !(ask < 1) || ask < bid) {
      out.noQuote += 1;
      continue;
    }
    out.cases.push({ id: m.ticker, close: m.close_time, price: (bid + ask) / 2, bid, ask, yes: m.result === "yes" });
    if (out.seen % 50 === 0) process.stdout.write(".");
  }
  return out;
}

async function polymarketCases() {
  const out = { cases: [], seen: 0, noQuote: 0 };
  const picked = [];
  for (let page = 0; page < 40 && picked.length < WANT && !refused; page++) {
    const data = await get(`${GAMMA}/markets?closed=true&limit=100&offset=${page * 100}&order=closedTime&ascending=false&volume_num_min=10000`);
    if (!Array.isArray(data) || !data.length) break;
    for (const m of data) {
      let outcomes, prices, tokens;
      try {
        outcomes = JSON.parse(m.outcomes ?? "[]");
        prices = JSON.parse(m.outcomePrices ?? "[]");
        tokens = JSON.parse(m.clobTokenIds ?? "[]");
      } catch {
        continue;
      }
      // Yes-or-no markets that resolved to one side in full.
      if (outcomes.length !== 2 || String(outcomes[0]).toLowerCase() !== "yes" || !tokens[0] || !m.closedTime) continue;
      const first = Number(prices[0]);
      if (!(first >= 0.99 || first <= 0.01)) continue;
      const close = Math.floor(Date.parse(String(m.closedTime).replace(" ", "T").replace(/\+00$/, "Z")) / 1000);
      const start = Math.floor(Date.parse(m.startDate ?? m.createdAt ?? "") / 1000);
      if (!Number.isFinite(close) || (Number.isFinite(start) && close - start < LEAD + 6 * 3600)) continue;
      picked.push({ id: String(m.id), token: tokens[0], close, yes: first >= 0.99 });
      if (picked.length >= WANT) break;
    }
    await sleep(450);
  }
  for (const m of picked) {
    if (refused) break;
    out.seen += 1;
    const data = await get(`${CLOB}/prices-history?market=${m.token}&startTs=${m.close - LEAD - 2 * 86400}&endTs=${m.close - LEAD}&fidelity=60`);
    await sleep(400);
    const last = (data?.history ?? []).filter((h) => h.t <= m.close - LEAD).at(-1);
    const p = Number(last?.p);
    if (!(p > 0 && p < 1)) {
      out.noQuote += 1;
      continue;
    }
    // The stand-in for a quote: half a cent either side of the price.
    out.cases.push({ id: m.id, close: new Date(m.close * 1000).toISOString(), price: p, bid: Math.max(0.001, p - POLY_HALF_GAP), ask: Math.min(0.999, p + POLY_HALF_GAP), yes: m.yes });
    if (out.seen % 50 === 0) process.stdout.write(".");
  }
  return out;
}

if (!cache.kalshi) {
  process.stdout.write("Kalshi ");
  cache.kalshi = await kalshiCases();
  if (refused) throw new Error("Kalshi refused a request. Stopped; try again later. Nothing was saved for it.");
  writeFileSync(cacheFile, JSON.stringify(cache));
  console.log("");
}
if (!cache.polymarket) {
  process.stdout.write("Polymarket ");
  cache.polymarket = await polymarketCases();
  if (refused) throw new Error("Polymarket refused a request. Stopped; try again later. Nothing was saved for it.");
  writeFileSync(cacheFile, JSON.stringify(cache));
  console.log("");
}

function score(set) {
  const cases = [...set.cases].sort((a, b) => (a.close < b.close ? -1 : 1));
  const half = Math.floor(cases.length / 2);
  const first = sureRecord(cases.slice(0, half));
  const second = sureRecord(cases.slice(half));
  const all = sureRecord(cases);
  const bands = SURE_BANDS.map(([from, to], k) => {
    const a = first[k];
    const b = second[k];
    const enough = a.n >= MIN_PER_HALF && b.n >= MIN_PER_HALF;
    const verdict = !enough ? "too few" : a.t >= 2 && b.t >= 2 ? "paid" : a.t <= -2 && b.t <= -2 ? "cost" : "fair";
    return { from, to, all: all[k], first: a, second: b, verdict };
  });
  // The plainest summary: every band together, each bet once.
  const results = cases.map((c) => {
    const side = sureSide(c.price, c.bid, c.ask);
    const won = (side.side === "Yes") === c.yes;
    return won ? 1 - side.cost : -side.cost;
  });
  const mean = results.reduce((x, y) => x + y, 0) / Math.max(1, results.length);
  const se = Math.sqrt(results.reduce((x, y) => x + (y - mean) ** 2, 0) / Math.max(1, results.length - 1) / Math.max(1, results.length));
  return { markets: cases.length, seen: set.seen, noQuote: set.noQuote, from: cases[0]?.close.slice(0, 10) ?? null, to: cases.at(-1)?.close.slice(0, 10) ?? null, split: cases[half]?.close.slice(0, 10) ?? null, overall: { result: mean, t: se > 0 ? mean / se : 0 }, bands };
}

const out = {
  generatedAt: new Date().toISOString(),
  registered: register.registered,
  registerId: register.id,
  leadHours: LEAD / 3600,
  polymarketHalfGap: POLY_HALF_GAP,
  minPerHalf: MIN_PER_HALF,
  kalshi: score(cache.kalshi),
  polymarket: score(cache.polymarket),
};
out.paid = ["kalshi", "polymarket"].flatMap((v) => out[v].bands.filter((b) => b.verdict === "paid").map((b) => `${v} ${Math.round(b.from * 100)}-${Math.round(Math.min(1, b.to) * 100)}`));

const header = `// Generated by \`npm run backtest:bets\` (scripts/backtest-bets.mjs). Do not edit by hand.
import type { SureBand } from "./bets.ts";

export type BetsBacktestBand = { from: number; to: number; all: SureBand; first: SureBand; second: SureBand; verdict: "paid" | "cost" | "fair" | "too few" };
export type BetsBacktestVenue = { markets: number; seen: number; noQuote: number; from: string | null; to: string | null; split: string | null; overall: { result: number; t: number }; bands: BetsBacktestBand[] };

export const betsBacktest: { generatedAt: string; registered: string; registerId: string; leadHours: number; polymarketHalfGap: number; minPerHalf: number; kalshi: BetsBacktestVenue; polymarket: BetsBacktestVenue; paid: string[] } = `;
const target = here("../src/lib/bets-backtest.ts");
writeFileSync(target, `${header}${JSON.stringify(out)};\n`);

const c = (x) => `${x >= 0 ? "+" : "-"}${Math.abs(100 * x).toFixed(1)}c`.padStart(7);
for (const venue of ["kalshi", "polymarket"]) {
  const v = out[venue];
  console.log(`\n${venue}: ${v.markets} settled bets priced a day ahead (${v.noQuote} of ${v.seen} had no quote), ${v.from} to ${v.to}, halves split at ${v.split}. Every band together: ${c(v.overall.result)} a share (t ${v.overall.t.toFixed(1)}).`);
  for (const b of v.bands) console.log(`  ${Math.round(b.from * 100)}-${Math.round(Math.min(1, b.to) * 100)} in 100`.padEnd(16) + `n ${String(b.all.n).padStart(4)}  price said ${(100 * b.all.said).toFixed(1)}%  won ${(100 * b.all.right).toFixed(1)}%  result 1st ${c(b.first.result)} (t ${b.first.t.toFixed(1)}, n ${b.first.n})  2nd ${c(b.second.result)} (t ${b.second.t.toFixed(1)}, n ${b.second.n})  ${b.verdict}`);
}
console.log(`\nBands that paid in both halves: ${out.paid.join(", ") || "none"}.`);
console.log(`Wrote ${target}`);
