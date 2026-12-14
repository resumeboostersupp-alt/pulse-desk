// Registered test: 2026-12-07-pm-price-ladder-history (research/register.json).
//
//   node --experimental-strip-types scripts/backtest-pm-price-ladder.mjs
//
// Does a chance worked out only from this site's own market data (the underlying's last figure and its own recent
// swing, nothing fitted to Kalshi) predict Kalshi price-ladder questions better than Kalshi's traded price a day
// before the close, and does taking its side pay after Kalshi's fee?
//
// Order of work, so no outcome is read before every fair value is fixed:
//   1. the frozen snapshot's '1d' rows for the registered series (prices only; the snapshot holds no outcome);
//   2. titles and outcome texts of those markets from the Becker markets files (readColumns refuses result columns);
//   3. our data, one host at a time, cached under data/cache/pm-fair/ and never fetched twice: Coinbase hourly candles,
//      Yahoo ^GSPC daily closes, FRED DGS10 and ICSA. On a 403, 418, 429, 451 or a challenge from a host its arm is
//      VOID; no other host is tried for it;
//   4. every fair value, written to data/cache/pm-fair/fair-values.tsv, and its sha256 printed;
//   5. only then the result column, for exactly those tickers; score, print and write src/lib/pm-fair-value-results.ts.
import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { asyncBufferFromFile, parquetReadObjects } from "hyparquet";
import { compressors } from "hyparquet-compressors";
import { readColumns, KALSHI, nyDate } from "./atlas/archive-io.mjs";
import { parseBand, lognormalChance, normalChance, sd, logReturns, clamp, paperTrade, tradeResult, groupedMean, logLoss, brierOf } from "../src/lib/pm-fair-value.ts";

const REGISTER_ID = "2026-12-07-pm-price-ladder-history";
const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const CACHE = here("../data/cache/pm-fair/");
mkdirSync(CACHE, { recursive: true });
const register = JSON.parse(readFileSync(here("../research/register.json"), "utf8")).entries.find((e) => e.id === REGISTER_ID);
if (!register) throw new Error("The registered test is missing from research/register.json.");

const ARMS = [
  { id: "btc", label: "Bitcoin (daily and hourly ladders)", series: ["KXBTCD", "KXBTC", "BTCD"], kind: "price", model: "lognormal", data: "coinbase:BTC-USD" },
  { id: "eth", label: "Ether (daily and hourly ladders)", series: ["KXETHD", "KXETH"], kind: "price", model: "lognormal", data: "coinbase:ETH-USD" },
  { id: "spx", label: "S&P 500 close ladders", series: ["INX", "INXD", "INXU", "INXDU", "INXW", "INXM", "INXY", "INXZ", "KXINX", "KXINXU"], kind: "price", model: "lognormal", data: "yahoo:^GSPC" },
  { id: "tnote", label: "10-year Treasury yield ladders", series: ["TNOTE", "TNOTED", "TNOTEW", "KXTNOTED", "KXTNOTEW"], kind: "yield", model: "normal", data: "fred:DGS10" },
  { id: "claims", label: "Weekly initial jobless claims", series: ["JOBLESS", "KXJOBLESSCLAIMS"], kind: "count", model: "lognormal", data: "fred:ICSA" },
];
const armOf = new Map(ARMS.flatMap((a) => a.series.map((s) => [s, a])));
const HOUR = 3600e3;
const DAY = 86400e3;

// ---------------------------------------------------------------- 1. snapshot rows (prices only)
const snapText = readFileSync(here("../data/cache/atlas/kalshi-snapshot.tsv"), "utf8").split("\n");
const head = snapText[0].split("\t");
const col = Object.fromEntries(head.map((h, i) => [h, i]));
const rows = [];
const drops = Object.fromEntries(ARMS.map((a) => [a.id, { decided: 0, noPrice: 0, noLevel: 0, noSpot: 0, noSigma: 0, noMarket: 0 }]));
for (let i = 1; i < snapText.length; i++) {
  const f = snapText[i].split("\t");
  if (f.length < head.length || f[col.exchange] !== "kalshi" || f[col.horizon] !== "1d") continue;
  const arm = armOf.get(f[col.series]);
  if (!arm) continue;
  if (f[col.decided_before_t] === "1") { drops[arm.id].decided++; continue; }
  const price = Number(f[col.price_cents]) / 100;
  if (!(price > 0 && price < 1)) { drops[arm.id].noPrice++; continue; }
  rows.push({ arm: arm.id, market: f[col.market], event: f[col.event], series: f[col.series], cluster: f[col.cluster], anchor: Number(f[col.anchor_ms]), t: Number(f[col.t_ms]), price });
}
console.log(`snapshot rows kept: ${rows.length}`, Object.fromEntries(ARMS.map((a) => [a.id, rows.filter((r) => r.arm === a.id).length])));

// ---------------------------------------------------------------- 2. titles (no result column)
const want = new Set(rows.map((r) => r.market));
const meta = new Map();
for (const f of readdirSync(KALSHI + "markets").filter((x) => x.endsWith(".parquet"))) {
  const ms_ = await readColumns(KALSHI + "markets/" + f, ["ticker", "title", "yes_sub_title"]);
  for (const m of ms_) if (want.has(m.ticker)) meta.set(m.ticker, { title: String(m.title ?? ""), sub: String(m.yes_sub_title ?? ""), file: f });
}
console.log(`titles found for ${meta.size} of ${want.size} markets`);

// ---------------------------------------------------------------- 3. our data
const refused = new Set();
const sleep = (t) => new Promise((r) => setTimeout(r, t));
async function getCached(host, name, url, accept = "application/json") {
  const path = CACHE + name;
  if (existsSync(path)) return readFileSync(path, "utf8");
  if (refused.has(host)) return null;
  await sleep(400);
  const res = await fetch(url, { headers: { Accept: accept, "User-Agent": "PulseDesk/1.0 (research)" }, signal: AbortSignal.timeout(30000) }).catch((e) => ({ error: e }));
  if (res.error) { console.log(`  ${host}: ${res.error.message}`); return null; }
  const text = await res.text();
  if ([403, 418, 429, 451].includes(res.status) || /captcha|challenge-platform|cf-chl/i.test(text.slice(0, 2000))) {
    refused.add(host);
    console.log(`  ${host} refused (${res.status}); its arm is VOID and no other host is tried.`);
    return null;
  }
  if (!res.ok) { console.log(`  ${host} ${res.status} for ${name}`); return null; }
  writeFileSync(path, text);
  return text;
}

/** Coinbase hourly closes: Map hourStartMs -> close. Fetches 300-hour pages covering every needed window. */
async function coinbaseHours(product, ts) {
  const pages = new Set();
  for (const t of ts) for (let h = Math.floor((t - 722 * HOUR) / (300 * HOUR)); h <= Math.floor(t / (300 * HOUR)); h++) pages.add(h);
  const out = new Map();
  let n = 0;
  for (const p of [...pages].sort((a, b) => a - b)) {
    const start = new Date(p * 300 * HOUR).toISOString();
    const end = new Date((p + 1) * 300 * HOUR - HOUR).toISOString();
    const text = await getCached("api.exchange.coinbase.com", `cb-${product}-${p}.json`, `https://api.exchange.coinbase.com/products/${product}/candles?granularity=3600&start=${start}&end=${end}`);
    if (text == null) { if (refused.has("api.exchange.coinbase.com")) return null; continue; }
    n++;
    for (const c of JSON.parse(text)) if (Array.isArray(c)) out.set(c[0] * 1000, Number(c[4]));
  }
  console.log(`  coinbase ${product}: ${pages.size} pages (${n} read or cached), ${out.size} hours`);
  return out;
}

async function yahooDaily(symbol) {
  const text = await getCached("query1.finance.yahoo.com", `yahoo-${symbol.replace(/\W/g, "")}.json`, `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1d&period1=1577836800&period2=1765000000`);
  if (text == null) return null;
  const r = JSON.parse(text)?.chart?.result?.[0];
  const ts = r?.timestamp ?? [];
  const close = r?.indicators?.adjclose?.[0]?.adjclose ?? r?.indicators?.quote?.[0]?.close ?? [];
  const out = [];
  for (let i = 0; i < ts.length; i++) if (Number.isFinite(close[i])) out.push({ date: nyDate(ts[i] * 1000), v: close[i] });
  return out;
}

// dataaudit9 F1: a cached CSV from an earlier run is still read; a new read goes through the deployed server's FRED API
// (scripts/fred-via-site.mjs), never the refused CSV host.
async function fredSeries(id) {
  const path = CACHE + `fred-${id}.csv`;
  if (existsSync(path)) {
    return readFileSync(path, "utf8").split(/\r?\n/).slice(1).map((l) => l.split(",")).filter((x) => x.length >= 2 && Number.isFinite(Number(x[1])) && x[1] !== "").map((x) => ({ date: x[0], v: Number(x[1]) }));
  }
  const { fredViaSite } = await import("./fred-via-site.mjs");
  const read = await fredViaSite([id], { full: true }).catch((e) => { console.log(`  FRED ${id}: ${e.message}`); return null; });
  return read?.series[id]?.map((p) => ({ date: p.d, v: p.v })) ?? null;
}

const weekdaysBetween = (a, b) => {
  // weekdays d with a < d <= b (dates 'YYYY-MM-DD')
  let n = 0;
  for (let t = Date.parse(a + "T12:00:00Z") + DAY; t <= Date.parse(b + "T12:00:00Z"); t += DAY) { const w = new Date(t).getUTCDay(); if (w !== 0 && w !== 6) n++; }
  return n;
};
const minusWeekdays = (date, k) => {
  let t = Date.parse(date + "T12:00:00Z");
  while (k > 0) { t -= DAY; const w = new Date(t).getUTCDay(); if (w !== 0 && w !== 6) k--; }
  return new Date(t).toISOString().slice(0, 10);
};
/** Index of the last element with date <= d in a date-sorted array, or -1. */
const lastAtOrBefore = (arr, d) => { let lo = 0, hi = arr.length - 1, ans = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (arr[m].date <= d) { ans = m; lo = m + 1; } else hi = m - 1; } return ans; };

const armState = {};
const fair = [];
for (const arm of ARMS) {
  const mine = rows.filter((r) => r.arm === arm.id);
  const st = { void: false, source: arm.data };
  armState[arm.id] = st;
  let spotAt;
  if (arm.data.startsWith("coinbase:")) {
    const hours = await coinbaseHours(arm.data.slice(9), [...new Set(mine.map((r) => r.t))]);
    if (!hours) { st.void = true; continue; }
    spotAt = (r) => {
      const h0 = Math.floor(r.t / HOUR) * HOUR - HOUR; // the hour ending at (or just before) T
      const spot = hours.get(h0);
      if (!(spot > 0)) return null;
      const closes = [];
      for (let k = 720; k >= 0; k--) { const v = hours.get(h0 - k * HOUR); if (v > 0) closes.push(v); }
      if (closes.length < 600) return { spot, sigma: null };
      return { spot, sigma: sd(logReturns(closes)), tau: (r.anchor - (h0 + HOUR)) / HOUR, spotAt: new Date(h0 + HOUR).toISOString() };
    };
  } else if (arm.data.startsWith("yahoo:")) {
    const daily = await yahooDaily(arm.data.slice(6));
    if (!daily) { st.void = true; continue; }
    spotAt = (r) => {
      // The last close at or before T: T's own date counts only when T is at or after 16:00 New York.
      const tDate = nyDate(r.t);
      const cut = nyHourMin(r.t) >= 16 * 60 ? tDate : prevDate(tDate);
      const i = lastAtOrBefore(daily, cut);
      if (i < 61) return null;
      const closes = daily.slice(i - 60, i + 1).map((x) => x.v);
      return { spot: daily[i].v, sigma: sd(logReturns(closes)), tau: weekdaysBetween(daily[i].date, nyDate(r.anchor)), spotAt: daily[i].date };
    };
  } else if (arm.data === "fred:DGS10") {
    const s = await fredSeries("DGS10");
    if (!s) { st.void = true; continue; }
    spotAt = (r) => {
      const i = lastAtOrBefore(s, minusWeekdays(nyDate(r.t), 2));
      if (i < 61) return null;
      const ch = s.slice(i - 60, i + 1).map((x) => x.v).slice(1).map((v, k, a) => v - s[i - 60 + k].v);
      return { spot: s[i].v, sigma: sd(ch), tau: weekdaysBetween(s[i].date, nyDate(r.anchor)), spotAt: s[i].date };
    };
  } else if (arm.data === "fred:ICSA") {
    const s = await fredSeries("ICSA"); // dates are week-ending Saturdays; released the Thursday after (week end + 5 days)
    if (!s) { st.void = true; continue; }
    spotAt = (r) => {
      // Released before T: week end + 5 days at 08:30 New York, taken as 12:30 UTC (13:30 in winter is later, so this is never early by more than an hour; the release is always 08:30 New York, so use the New York date only).
      let i = s.length - 1;
      while (i >= 0 && !(Date.parse(s[i].date + "T00:00:00Z") + 5 * DAY + 13.5 * HOUR < r.t)) i--;
      if (i < 53) return null;
      const closes = s.slice(i - 52, i + 1).map((x) => x.v);
      // the week the question asks about: the week end in the title, else the anchor's week
      const weeks = Math.max(1, Math.round((Date.parse(r.weekEnd ?? s[i].date) - Date.parse(s[i].date)) / (7 * DAY)));
      return { spot: s[i].v, sigma: sd(logReturns(closes)), tau: weeks, spotAt: s[i].date };
    };
  }
  for (const r of mine) {
    const m = meta.get(r.market);
    if (!m) { drops[arm.id].noMarket++; continue; }
    const band = parseBand(m.sub, m.title, arm.kind);
    if (!band || (band.lo == null && band.hi == null)) { drops[arm.id].noLevel++; continue; }
    if (arm.id === "claims") {
      const w = m.title.match(/week ending (\w+ \d+, \d{4})/i);
      if (w) r.weekEnd = new Date(Date.parse(w[1] + " 00:00 UTC")).toISOString().slice(0, 10);
    }
    const sp = spotAt(r);
    if (!sp || !(sp.spot > 0 || arm.model === "normal")) { drops[arm.id].noSpot++; continue; }
    if (!(sp.sigma > 0) || !(sp.tau > 0)) { drops[arm.id].noSigma++; continue; }
    const p = arm.model === "normal" ? normalChance(sp.spot, band, sp.sigma, sp.tau) : lognormalChance(sp.spot, band, sp.sigma, sp.tau);
    if (p == null) { drops[arm.id].noSigma++; continue; }
    fair.push({ ...r, lo: band.lo, hi: band.hi, spot: sp.spot, sigma: sp.sigma, tau: sp.tau, spotAt: sp.spotAt, ours: clamp(p) });
  }
}
function nyHourMin(t) { const d = new Date(t); const s = d.toLocaleString("en-US", { timeZone: "America/New_York", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }); const [h, m] = s.split(":").map(Number); return h * 60 + m; }
function prevDate(d) { return new Date(Date.parse(d + "T12:00:00Z") - DAY).toISOString().slice(0, 10); }

// ---------------------------------------------------------------- 4. freeze the fair values
const tsvHead = "arm\tmarket\tevent\tseries\tcluster\tanchor\tt\tprice\tlo\thi\tspot\tsigma\ttau\tspotAt\tours";
const tsv = [tsvHead, ...fair.map((f) => [f.arm, f.market, f.event, f.series, f.cluster, f.anchor, f.t, f.price, f.lo, f.hi, f.spot, f.sigma, f.tau, f.spotAt, f.ours].join("\t"))].join("\n") + "\n";
writeFileSync(CACHE + "fair-values.tsv", tsv);
const fairHash = createHash("sha256").update(tsv).digest("hex");
console.log(`fair values frozen: ${fair.length} rows, sha256 ${fairHash}`);
console.log("drops", JSON.stringify(drops));
if (process.argv.includes("--freeze-only")) process.exit(0);

// ---------------------------------------------------------------- 5. outcomes, read only now
const needFiles = new Set(fair.map((f) => meta.get(f.market).file));
const result = new Map();
const wantNow = new Set(fair.map((f) => f.market));
for (const f of needFiles) {
  const ms_ = await parquetReadObjects({ file: await asyncBufferFromFile(KALSHI + "markets/" + f), compressors, columns: ["ticker", "result"] });
  for (const m of ms_) if (wantNow.has(m.ticker)) result.set(m.ticker, String(m.result ?? ""));
}
const scored = fair.filter((f) => result.get(f.market) === "yes" || result.get(f.market) === "no").map((f) => ({ ...f, yes: result.get(f.market) === "yes" }));
const voided = fair.length - scored.length;

const round = (x, d = 4) => (x == null || !Number.isFinite(x) ? null : Number(x.toFixed(d)));
const stat = (g) => ({ n: g.n, clusters: g.clusters, mean: round(g.mean, 5), se: round(g.se, 5), t: round(g.t, 2) });
const arms = ARMS.map((arm) => {
  const rs = scored.filter((r) => r.arm === arm.id);
  const st = armState[arm.id];
  const clusters = new Set(rs.map((r) => r.cluster)).size;
  const mean = (f) => (rs.length ? rs.reduce((a, r) => a + f(r), 0) / rs.length : null);
  const gap = groupedMean(rs.map((r) => ({ cluster: r.cluster, x: logLoss(r.price, r.yes) - logLoss(r.ours, r.yes) })));
  const brierGap = groupedMean(rs.map((r) => ({ cluster: r.cluster, x: brierOf(r.price, r.yes) - brierOf(r.ours, r.yes) })));
  const tradesAt = (bar, feeRate = 0.07) => {
    const ts = [];
    for (const r of rs) { const t = paperTrade(r.ours, r.price, bar, 0.01, feeRate); if (t) ts.push({ cluster: r.cluster, x: tradeResult(t, r.yes), won: (t.side === "yes") === r.yes, paid: t.paid, fee: t.fee }); }
    const g = groupedMean(ts);
    return { ...stat(g), won: ts.length ? round(ts.filter((x) => x.won).length / ts.length, 3) : null, avgPaid: ts.length ? round(ts.reduce((a, x) => a + x.paid, 0) / ts.length, 3) : null, avgFee: ts.length ? round(ts.reduce((a, x) => a + x.fee, 0) / ts.length, 4) : null };
  };
  const trades = tradesAt(0.05);
  // Calibration by tenths of our chance (report only).
  const tenths = [];
  for (let k = 0; k < 10; k++) {
    const b = rs.filter((r) => Math.min(9, Math.floor(r.ours * 10)) === k);
    if (b.length) tenths.push({ from: k / 10, n: b.length, ours: round(b.reduce((a, r) => a + r.ours, 0) / b.length, 3), price: round(b.reduce((a, r) => a + r.price, 0) / b.length, 3), came: round(b.filter((r) => r.yes).length / b.length, 3) });
  }
  let verdict;
  if (st.void) verdict = "VOID";
  else if (clusters < 30 || rs.length < 200 || (trades.n ?? 0) < 50) verdict = "NOT ENOUGH DATA";
  else if ((gap.t ?? 0) >= 2.58 && (trades.t ?? 0) >= 2.58) verdict = "EDGE FOUND";
  else verdict = "NO EDGE";
  const lossWord = gap.t == null ? "" : gap.t >= 2.58 ? "our chance had the lower log loss" : gap.t <= -2.58 ? "the price had the lower log loss, clearly" : "no clear difference in log loss";
  return {
    id: arm.id, label: arm.label, series: arm.series, source: arm.data, model: arm.model,
    rows: rs.length, clusters, markets: new Set(rs.map((r) => r.market)).size, events: new Set(rs.map((r) => r.event)).size,
    first: rs.length ? nyDate(Math.min(...rs.map((r) => r.anchor))) : null, last: rs.length ? nyDate(Math.max(...rs.map((r) => r.anchor))) : null,
    drops: drops[arm.id],
    priceLoss: round(mean((r) => logLoss(r.price, r.yes))), oursLoss: round(mean((r) => logLoss(r.ours, r.yes))),
    priceBrier: round(mean((r) => brierOf(r.price, r.yes))), oursBrier: round(mean((r) => brierOf(r.ours, r.yes))),
    lossGap: stat(gap), brierGap: stat(brierGap), trades,
    trades3: tradesAt(0.03), trades10: tradesAt(0.1), tradesIndexFee: arm.id === "spx" ? tradesAt(0.05, 0.035) : null,
    tenths, verdict,
    said: verdict === "VOID" ? `Its data host refused; nothing was decided.` : `${rs.length} questions in ${clusters} clusters (${verdict === "NOT ENOUGH DATA" ? "below the registered minimum" : "enough"}); ${lossWord} (gap ${round(gap.mean, 4)}, t ${round(gap.t, 2)}); ${trades.n} paper trades returned ${trades.mean == null ? "–" : (trades.mean * 100).toFixed(1) + "%"} a dollar after fee (t ${trades.t ?? "–"}).`,
  };
});
const found = arms.filter((a) => a.verdict === "EDGE FOUND");
const headline = found.length
  ? `Edge found on ${found.map((a) => a.label).join(", ")}; every other arm found none.`
  : `No edge: on none of the five arms did a chance from the site's own price and swing beat Kalshi's price by the registered bar after fees.`;
const out = {
  generatedAt: new Date().toISOString(),
  registerId: REGISTER_ID,
  registered: register.registered,
  fairValuesSha256: fairHash,
  frozenRows: fair.length,
  scoredRows: scored.length,
  noResult: voided,
  refusedHosts: [...refused],
  priceNote: "Kalshi's price is the volume-weighted price of the market's fills in the archive snapshot's window before T (the archive holds fills, not quotes), T = 24 hours before the series' close clock.",
  costNote: "Paper trades pay the price plus 1 cent, and Kalshi's taker fee 0.07 x P x (1-P) rounded up to the cent on 20 contracts; the S&P arm is also shown with Kalshi's 0.035 index rate, report only.",
  arms,
  headline,
};
const ts = `// Generated by \`node --experimental-strip-types scripts/backtest-pm-price-ladder.mjs\`. Do not edit by hand.
export type PmLadderStat = { n: number; clusters: number; mean: number | null; se: number | null; t: number | null };
export type PmLadderTrades = PmLadderStat & { won: number | null; avgPaid: number | null; avgFee: number | null };
export type PmLadderArm = {
  id: string; label: string; series: string[]; source: string; model: string;
  rows: number; clusters: number; markets: number; events: number; first: string | null; last: string | null;
  drops: Record<string, number>;
  priceLoss: number | null; oursLoss: number | null; priceBrier: number | null; oursBrier: number | null;
  lossGap: PmLadderStat; brierGap: PmLadderStat; trades: PmLadderTrades; trades3: PmLadderTrades; trades10: PmLadderTrades; tradesIndexFee: PmLadderTrades | null;
  tenths: Array<{ from: number; n: number; ours: number | null; price: number | null; came: number | null }>;
  verdict: "EDGE FOUND" | "NO EDGE" | "NOT ENOUGH DATA" | "VOID";
  said: string;
};
export type PmLadderResults = { generatedAt: string; registerId: string; registered: string; fairValuesSha256: string; frozenRows: number; scoredRows: number; noResult: number; refusedHosts: string[]; priceNote: string; costNote: string; arms: PmLadderArm[]; headline: string };

export const pmPriceLadder: PmLadderResults = ${JSON.stringify(out, null, 1)};
`;
writeFileSync(here("../src/lib/pm-fair-value-results.ts"), ts);
for (const a of arms) console.log(`${a.verdict.padEnd(16)} ${a.label}: ${a.said}`);
console.log(headline);
