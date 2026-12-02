// Registered test: 2026-12-02-kalshi-longshot-fills (research/register.json).
// Reasoning: item 3 of research/next-tests-2026-12-01.md.
//
//   node scripts/backtest-kalshi-fills.mjs
//
// Two questions about Kalshi's recorded trades, on series whose close time is
// fixed by their rules (daily weather highs, daily crypto closes, scheduled
// economic releases):
//   A. Did "yes" contracts filled at 2 to 15 cents come true less often than
//      the price paid?
//   B. Did the resting "no" order on the other side of a taker's 2-15 cent
//      "yes" (so a "no" bought at 85 to 98 cents) earn more than zero after the
//      maker fee?
//
// Data: a third party's archive (Becker, https://s3.jbecker.dev/data.tar.zst),
// already unpacked under data/cache/becker/data/kalshi/. The files are read as
// data only, one at a time. No network is used.
//
// Order of work, so that the series list is fixed before any outcome is
// scored:
//   0. print the shape of the data (schemas, a few rows, row counts);
//   1. pass over markets: per-series close-time regularity, choose the series
//      by the rule below and print the list; build ticker -> market map;
//   2. pass over trades: keep only fills that meet the entry's price and
//      timing conditions; at most 5 per market (the 5 with the lowest SHA-1 of
//      the trade id, which knows nothing of the outcome);
//   3. score, print and write src/lib/kalshi-fills-results.ts.
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { asyncBufferFromFile, parquetMetadataAsync, parquetReadObjects } from "hyparquet";
import { compressors } from "hyparquet-compressors";

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const REGISTER_ID = "2026-12-02-kalshi-longshot-fills";
const entry = JSON.parse(readFileSync(here("../research/register.json"), "utf8")).entries.find((e) => e.id === REGISTER_ID);
if (!entry) throw new Error("The registered test is missing from research/register.json.");

const ROOT = here("../data/cache/becker/data/kalshi/");
const TRADES_DIR = `${ROOT}trades/`;
const MARKETS_DIR = `${ROOT}markets/`;
const ARCHIVE = here("../data/cache/becker/data.tar.zst");
const SOURCE = "https://s3.jbecker.dev/data.tar.zst";
const REGISTERED_BYTES = 36020641508;
const TARGET = here("../src/lib/kalshi-fills-results.ts");

// Registered constants.
const LO = 2, HI = 15; // yes price in cents
const LEAD_MS = 24 * 3600 * 1000; // a fill at least 24 hours before the fixed close
const CAP = 5; // at most 5 fills per market
const PRE_END = "2025-04-30";
const POST_START = "2025-05-01";
const FEE_RATE = 0.07; // deciding fee for arm B, and the taker fee
const QUARTER_RATE = FEE_RATE / 4;

// ---------- the series rule (fixed before any outcome is scored) ----------
const RULE = [
  "A series is the part of the event ticker before the first '-'. Its category is read from the title of its first market in file order:",
  "weather = the title contains 'high temp' (a daily high-temperature question);",
  "crypto = the title starts with a coin name followed by 'price' (Bitcoin, Ethereum, Ripple, Dogecoin, Shiba Inu, Solana, Litecoin, Cardano, XRP), which excludes 'how high will it get' and 'above X by date' questions;",
  "economic = the title names one scheduled statistical release or one scheduled central-bank rate decision (CPI, inflation, PCE, unemployment rate, jobs added, real GDP / GDP growth, jobless claims, federal funds rate, Federal Reserve hike/cut, 30-year fixed mortgage rate, ISM manufacturing, Bank of Canada, Bank of England, European Central Bank, HICP), excluding any title that asks about a path or a deadline ('how high', 'how low', 'reach', 'before', 'by <month>', 'N times', 'maximum').",
  "Stock indexes, Treasury yields, currencies and everything else are left out because the entry lists only the three categories.",
  "A candidate series is kept when at least 95% of its events have one close instant shared by every market in the event.",
  "Within a kept series an event is dropped if its markets do not share one close instant; for crypto, only events that close at 5:00 pm New York time are kept (the daily close the titles name; the same series also lists intraday hourly events, which are not daily closes). No weekly crypto series exists in the archive.",
].join(" ");
const WEATHER = /high temp/i;
const CRYPTO = /^\s*(Bitcoin|Ethereum|Ripple|Dogecoin|Shiba Inu|Solana|Litecoin|Cardano|XRP)\b[^?]*?\bprice\b/i;
const ECON = /(\bCPI\b|inflation|\bPCE\b|unemployment rate|jobs be added|real GDP|GDP growth|jobless claims|federal funds rate|Federal Reserve (hike|cut)|Fixed Rate Mortgage rate be above|ISM Manufacturing|Bank of Canada|Bank of England|European Central Bank|HICP)/i;
const ECON_NOT = /(how high|how low|\breach\b|\bbefore\b|\bby (jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)|\d+ times|maximum)/i;
const SAME_CLOSE_MIN = 0.95;
function categoryOf(title) {
  if (WEATHER.test(title)) return "weather";
  if (CRYPTO.test(title)) return "crypto";
  if (ECON.test(title) && !ECON_NOT.test(title)) return "economic";
  return null;
}

const nyClock = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const nyDate = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" });
const ms = (v) => (v instanceof Date ? v.getTime() : typeof v === "bigint" ? Number(v / 1000000n) : Number(v));
const iso = (t) => new Date(t).toISOString();
const sha1 = (s) => createHash("sha1").update(s).digest("hex");
const r = (x, d = 4) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 10 ** d) / 10 ** d);

const tradeFiles = readdirSync(TRADES_DIR).filter((f) => f.endsWith(".parquet")).sort();
const marketFiles = readdirSync(MARKETS_DIR).filter((f) => f.endsWith(".parquet")).sort();

// ---------- 0. data shape ----------
console.log(`Register ${REGISTER_ID} (registered ${entry.registered}). Reading ${tradeFiles.length} trade files and ${marketFiles.length} market files; no network.`);
async function shape(path, label) {
  const file = await asyncBufferFromFile(path);
  const md = await parquetMetadataAsync(file);
  const cols = md.schema.slice(1).map((s) => `${s.name}:${s.logical_type?.type ?? s.converted_type ?? s.type}${s.logical_type?.unit ? `(${s.logical_type.unit})` : ""}`);
  console.log(`\n${label} schema (${path.split("/").pop()}): ${cols.join(", ")}`);
  const rows = await parquetReadObjects({ file, compressors, rowStart: 0, rowEnd: 3 });
  for (const row of rows) {
    const o = {};
    for (const [k, v] of Object.entries(row)) o[k] = typeof v === "bigint" ? Number(v) : v instanceof Date ? v.toISOString() : typeof v === "string" && v.length > 80 ? `${v.slice(0, 80)}...` : v;
    console.log("  ", JSON.stringify(o));
  }
  return cols;
}
const tradeSchema = await shape(`${TRADES_DIR}${tradeFiles[0]}`, "Trades");
const marketSchema = await shape(`${MARKETS_DIR}${marketFiles[0]}`, "Markets");
let tradeRows = 0, marketRows = 0, tradeBytes = 0, marketBytes = 0;
for (const f of tradeFiles) { tradeRows += Number((await parquetMetadataAsync(await asyncBufferFromFile(`${TRADES_DIR}${f}`))).num_rows); tradeBytes += statSync(`${TRADES_DIR}${f}`).size; }
for (const f of marketFiles) { marketRows += Number((await parquetMetadataAsync(await asyncBufferFromFile(`${MARKETS_DIR}${f}`))).num_rows); marketBytes += statSync(`${MARKETS_DIR}${f}`).size; }
let archiveBytes = null;
try { archiveBytes = statSync(ARCHIVE).size; } catch { archiveBytes = null; }
console.log(`\nRows: ${tradeRows.toLocaleString("en-US")} trades (${(tradeBytes / 1e9).toFixed(2)} GB in ${tradeFiles.length} files), ${marketRows.toLocaleString("en-US")} markets (${(marketBytes / 1e9).toFixed(2)} GB in ${marketFiles.length} files). Archive file on disk: ${archiveBytes ?? "absent"} bytes (registered: ${REGISTERED_BYTES}).`);

// ---------- 1. markets ----------
const series = new Map(); // series -> stats
let minClose = Infinity, maxClose = -Infinity;
for (const f of marketFiles) {
  const rows = await parquetReadObjects({ file: await asyncBufferFromFile(`${MARKETS_DIR}${f}`), compressors, columns: ["event_ticker", "title", "close_time"] });
  for (const m of rows) {
    const s = m.event_ticker.split("-")[0];
    let st = series.get(s);
    if (!st) { st = { title: m.title ?? "", markets: 0, events: new Map() }; series.set(s, st); }
    st.markets++;
    const c = ms(m.close_time);
    if (c < minClose) minClose = c;
    if (c > maxClose) maxClose = c;
    const e = st.events.get(m.event_ticker);
    if (e === undefined) st.events.set(m.event_ticker, c);
    else if (e !== c) st.events.set(m.event_ticker, -1); // -1 = mixed closes
  }
}
const candidates = [];
for (const [name, st] of series) {
  const category = categoryOf(st.title);
  if (!category) continue;
  let same = 0;
  const clocks = new Map();
  for (const c of st.events.values()) if (c !== -1) { same++; const k = nyClock.format(c); clocks.set(k, (clocks.get(k) ?? 0) + 1); }
  const top = [...clocks].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k, n]) => `${k} ${(n / st.events.size * 100).toFixed(0)}%`).join(", ");
  candidates.push({ series: name, category, markets: st.markets, events: st.events.size, sameCloseShare: r(same / st.events.size, 3), closeClocksNY: top, title: st.title.slice(0, 100), kept: same / st.events.size >= SAME_CLOSE_MIN });
}
candidates.sort((a, b) => a.category.localeCompare(b.category) || b.markets - a.markets);
console.log(`\nSeries in the archive: ${series.size.toLocaleString("en-US")}. Market close times run ${iso(minClose)} to ${iso(maxClose)}.`);
console.log(`\nSERIES RULE: ${RULE}\n`);
console.log("Candidate series (category | markets | events | share of events with one close instant | most common close clock, New York | kept):");
for (const c of candidates) console.log(`  ${c.category.padEnd(8)} ${c.series.padEnd(22)} ${String(c.markets).padStart(7)} ${String(c.events).padStart(6)}  ${c.sameCloseShare.toFixed(3)}  ${c.closeClocksNY.padEnd(32)} ${c.kept ? "KEPT" : "dropped (<95%)"}  "${c.title.slice(0, 60)}"`);
const keptSeries = new Map(candidates.filter((c) => c.kept).map((c) => [c.series, c.category]));
console.log(`\nFIXED LIST (${keptSeries.size} series): ${[...keptSeries.keys()].join(", ")}`);
const keptEventClose = new Map(); // event -> close ms, for events passing the event-level rule
for (const name of keptSeries.keys()) {
  const cat = keptSeries.get(name);
  for (const [ev, c] of series.get(name).events) {
    if (c === -1) continue;
    if (cat === "crypto" && nyClock.format(c) !== "17:00") continue;
    keptEventClose.set(ev, c);
  }
}
const seriesCount = series.size;
series.clear();

// Map of kept markets. Only now is the result column read, and nothing is scored until every fill is collected.
const markets = new Map(); // ticker -> { event, series, category, close, yes }
const resultCounts = {};
for (const f of marketFiles) {
  const rows = await parquetReadObjects({ file: await asyncBufferFromFile(`${MARKETS_DIR}${f}`), compressors, columns: ["ticker", "event_ticker", "result"] });
  for (const m of rows) {
    if (!keptEventClose.has(m.event_ticker)) continue;
    resultCounts[m.result || "(blank)"] = (resultCounts[m.result || "(blank)"] ?? 0) + 1;
    if (m.result !== "yes" && m.result !== "no") continue;
    const s = m.event_ticker.split("-")[0];
    markets.set(m.ticker, { event: m.event_ticker, series: s, category: keptSeries.get(s), close: keptEventClose.get(m.event_ticker), yes: m.result === "yes" ? 1 : 0 });
  }
}
console.log(`Kept events: ${keptEventClose.size.toLocaleString("en-US")}. Markets in them by recorded result: ${JSON.stringify(resultCounts)}. Markets settled yes/no and kept: ${markets.size.toLocaleString("en-US")}.`);

// ---------- 2. trades ----------
// Per market and per arm, keep the CAP qualifying fills with the lowest SHA-1 of the trade id.
//   A: every fill with yes_price 2-15 (either taker side).
//   B: taker_side = 'yes' at 2-15 (the resting 'no' at 85-98 is the other side).
//   N: taker_side = 'no' at no_price 85-98 (the taker version, reported separately).
const picks = new Map(); // ticker -> { A: [], B: [], N: [] }
const vol = { A: newVol(), B: newVol(), N: newVol() };
function newVol() { return { pre: { fills: 0, contracts: 0, dollars: 0 }, post: { fills: 0, contracts: 0, dollars: 0 }, byMonth: {}, byCategory: {} }; }
let minTrade = Infinity, maxTrade = -Infinity, seen = 0, inKept = 0, tooLate = 0;
function keep(list, item) {
  if (list.length < CAP) { list.push(item); return; }
  let worst = 0;
  for (let i = 1; i < list.length; i++) if (list[i].h > list[worst].h) worst = i;
  if (item.h < list[worst].h) list[worst] = item;
}
function addVol(v, m, t, contracts, dollars) {
  const half = nyDate.format(m.close) <= PRE_END ? v.pre : v.post;
  half.fills++; half.contracts += contracts; half.dollars += dollars;
  const month = iso(t).slice(0, 7);
  v.byMonth[month] = (v.byMonth[month] ?? 0) + dollars;
  const c = (v.byCategory[m.category] ??= { fills: 0, contracts: 0, dollars: 0 });
  c.fills++; c.contracts += contracts; c.dollars += dollars;
}
const started = Date.now();
for (let i = 0; i < tradeFiles.length; i++) {
  const rows = await parquetReadObjects({ file: await asyncBufferFromFile(`${TRADES_DIR}${tradeFiles[i]}`), compressors, columns: ["trade_id", "ticker", "count", "yes_price", "taker_side", "created_time"] });
  for (const tr of rows) {
    seen++;
    const t = ms(tr.created_time);
    if (t < minTrade) minTrade = t;
    if (t > maxTrade) maxTrade = t;
    const m = markets.get(tr.ticker);
    if (!m) continue;
    inKept++;
    const p = Number(tr.yes_price);
    if (p < LO || p > HI) continue;
    if (t > m.close - LEAD_MS) { tooLate++; continue; }
    const n = Number(tr.count);
    const h = sha1(tr.trade_id);
    const item = { h, p, n, side: tr.taker_side, coin: parseInt(sha1(`${tr.trade_id}:side`).slice(0, 2), 16) & 1 };
    let pk = picks.get(tr.ticker);
    if (!pk) { pk = { A: [], B: [], N: [] }; picks.set(tr.ticker, pk); }
    keep(pk.A, item); addVol(vol.A, m, t, n, (n * p) / 100);
    if (tr.taker_side === "yes") { keep(pk.B, item); addVol(vol.B, m, t, n, (n * (100 - p)) / 100); }
    else if (tr.taker_side === "no") { keep(pk.N, item); addVol(vol.N, m, t, n, (n * (100 - p)) / 100); }
  }
  if ((i + 1) % 500 === 0) console.log(`  trades: ${i + 1}/${tradeFiles.length} files, ${seen.toLocaleString("en-US")} rows, ${((Date.now() - started) / 1000).toFixed(0)}s`);
}
console.log(`Trades read: ${seen.toLocaleString("en-US")} (${iso(minTrade)} to ${iso(maxTrade)}). In kept markets: ${inKept.toLocaleString("en-US")}. At 2-15c but under 24h before close (dropped): ${tooLate.toLocaleString("en-US")}.`);
if (seen !== tradeRows) throw new Error(`Read ${seen} trades but the files declare ${tradeRows}.`);

// ---------- 3. scoring ----------
const lastDay = iso(maxTrade).slice(0, 10);
const dayMs = (d) => Date.parse(`${d}T00:00:00Z`);
const POST_MID = iso((dayMs(POST_START) + dayMs(lastDay)) / 2).slice(0, 10); // first day of the late post half
const fee = (rate, price, n) => Math.ceil(rate * price * (1 - price) * n * 100 - 1e-9) / 100; // dollars per fill, rounded up to the cent
const HALVES = ["pre", "post", "postEarly", "postLate", "all"];
function halvesOf(closeDay) {
  const out = ["all"];
  if (closeDay <= PRE_END) out.push("pre");
  else { out.push("post"); out.push(closeDay < POST_MID ? "postEarly" : "postLate"); }
  return out;
}

// score(fill, market) -> { v: score, price: cost paid, win: 0|1 } or null
const scorers = {
  A: (f, m) => ({ v: m.yes - f.p / 100, price: f.p / 100, win: m.yes }),
  B: (rate) => (f, m) => { const c = (100 - f.p) / 100, win = 1 - m.yes; return { v: (f.n * win - f.n * c - fee(rate, c, f.n)) / (f.n * c), price: c, win }; },
  N: (f, m) => { const c = (100 - f.p) / 100, win = 1 - m.yes; return { v: (f.n * win - f.n * c - fee(FEE_RATE, c, f.n)) / (f.n * c), price: c, win }; },
  // Placebo: the side is a coin flip from the trade id. A: +/-(outcome - price). B: a resting order on the flipped side, deciding fee.
  placeboA: (f, m) => { const s = scorers.A(f, m); return f.coin ? s : { v: -s.v, price: 1 - s.price, win: 1 - s.win }; },
  placeboB: (f, m) => {
    if (!f.coin) return scorers.B(FEE_RATE)(f, m);
    const c = f.p / 100, win = m.yes;
    return { v: (f.n * win - f.n * c - fee(FEE_RATE, c, f.n)) / (f.n * c), price: c, win };
  },
};

// Event-weighted mean with standard error grouped by series and New York calendar day of the close.
function evaluate(arm, scorer, filter = () => true) {
  const events = new Map(); // event -> { sum, n, price, win, cluster, day }
  for (const [ticker, pk] of picks) {
    const m = markets.get(ticker);
    if (!filter(m)) continue;
    for (const f of pk[arm]) {
      const s = scorer(f, m);
      let e = events.get(m.event);
      if (!e) { const day = nyDate.format(m.close); e = { sum: 0, n: 0, price: 0, win: 0, cluster: `${m.series}|${day}`, day }; events.set(m.event, e); }
      e.sum += s.v; e.n++; e.price += s.price; e.win += s.win;
    }
  }
  const out = {};
  for (const h of HALVES) out[h] = { xs: [], fills: 0 };
  for (const e of events.values()) for (const h of halvesOf(e.day)) { out[h].xs.push(e); out[h].fills += e.n; }
  const res = {};
  for (const h of HALVES) res[h] = stat(out[h].xs, out[h].fills);
  return res;
}
function stat(xs, fills) {
  const N = xs.length;
  const base = { events: N, fills, clusters: 0, mean: null, se: null, t: null, avgPrice: null, hitRate: null };
  if (N === 0) return base;
  let m = 0, ap = 0, hr = 0;
  for (const e of xs) { m += e.sum / e.n; ap += e.price / e.n; hr += e.win / e.n; }
  m /= N; ap /= N; hr /= N;
  const g = new Map();
  for (const e of xs) g.set(e.cluster, (g.get(e.cluster) ?? 0) + (e.sum / e.n - m));
  const G = g.size;
  base.clusters = G; base.mean = r(m, 5); base.avgPrice = r(ap, 4); base.hitRate = r(hr, 4);
  if (G < 2) return base;
  let ss = 0;
  for (const v of g.values()) ss += v * v;
  const se = Math.sqrt((G / (G - 1)) * ss) / N;
  base.se = r(se, 5); base.t = r(m / se, 2);
  return base;
}
// PASS: 2 SE in the right direction in both halves and in each part of the post half split in two.
function passes(h, dir) {
  return ["pre", "post", "postEarly", "postLate"].every((k) => h[k].t != null && h[k].t * dir >= 2);
}
const fmt = (s) => (s.mean == null ? "n/a" : `${s.mean >= 0 ? "+" : ""}${s.mean.toFixed(4)} (se ${s.se?.toFixed(4) ?? "n/a"}, t ${s.t ?? "n/a"}; ${s.events} events, ${s.fills} fills)`);
function show(label, h) {
  console.log(`  ${label}`);
  for (const k of HALVES) console.log(`    ${k.padEnd(10)} ${fmt(h[k])}`);
}

console.log(`\nSplits: pre = close up to ${PRE_END}; post = ${POST_START} to ${lastDay}; post split at ${POST_MID} (early < ${POST_MID} <= late).`);
const aHalves = evaluate("A", scorers.A);
const aPass = passes(aHalves, -1);
const bFull = evaluate("B", scorers.B(FEE_RATE));
const bQuarter = evaluate("B", scorers.B(QUARTER_RATE));
const bNone = evaluate("B", scorers.B(0));
const bPass = passes(bFull, +1);
const nHalves = evaluate("N", scorers.N);
const placeboA = evaluate("A", scorers.placeboA);
const placeboB = evaluate("B", scorers.placeboB);
const CATS = ["weather", "crypto", "economic"];
const aByCat = CATS.map((c) => ({ category: c, halves: evaluate("A", scorers.A, (m) => m.category === c) }));
const bByCat = CATS.map((c) => ({ category: c, halves: evaluate("B", scorers.B(FEE_RATE), (m) => m.category === c) }));

console.log("\nARM A: outcome minus yes price, per contract in dollars (negative = came true less often than the price):");
show("all fixed series", aHalves);
for (const c of aByCat) show(`category ${c.category}`, c.halves);
show("placebo (random side)", placeboA);
console.log(`  PASS A: ${aPass}`);
console.log("\nARM B: return per dollar of a resting 'no' at 85-98c (taker bought yes at 2-15c):");
show("deciding fee 0.07 x P x (1-P), rounded up", bFull);
show("quarter fee 0.0175 x P x (1-P), rounded up", bQuarter);
show("no fee", bNone);
for (const c of bByCat) show(`category ${c.category} (deciding fee)`, c.halves);
show("placebo (random side, deciding fee)", placeboB);
console.log(`  PASS B: ${bPass}`);
console.log("\nTaker-'no' version (taker bought no at 85-98c, paid the taker fee), return per dollar:");
show("taker no", nHalves);

// Volume (all qualifying fills, before the 5-per-market cap).
function volOut(v) {
  const months = Object.entries(v.byMonth).sort();
  const postMonths = months.filter(([k]) => k >= POST_START.slice(0, 7) && k <= lastDay.slice(0, 7));
  const postAvg = postMonths.length ? postMonths.reduce((a, [, d]) => a + d, 0) / postMonths.length : null;
  const rv = (o) => ({ fills: o.fills, contracts: o.contracts, dollars: Math.round(o.dollars) });
  return {
    pre: rv(v.pre), post: rv(v.post),
    postMonthlyAverageDollars: postAvg == null ? null : Math.round(postAvg),
    byCategory: CATS.map((c) => ({ category: c, ...rv(v.byCategory[c] ?? { fills: 0, contracts: 0, dollars: 0 }) })),
    lastSixMonths: months.slice(-6).map(([month, d]) => ({ month, dollars: Math.round(d) })),
  };
}
const volume = { yesFills: volOut(vol.A), restingNo: volOut(vol.B), takerNo: volOut(vol.N) };
console.log(`\nVolume at these prices, at least 24h before close, before the cap: resting-no side $${volume.restingNo.post.dollars.toLocaleString("en-US")} in the post half (${volume.restingNo.post.contracts.toLocaleString("en-US")} contracts), about $${volume.restingNo.postMonthlyAverageDollars?.toLocaleString("en-US")} a month.`);

const avgNo = bFull.post.avgPrice ?? bFull.all.avgPrice;
const winsPerLoss = avgNo == null ? null : r(avgNo / (1 - avgNo), 1);
const say = (h) => `pre ${fmt(h.pre)}; post ${fmt(h.post)}; post early ${fmt(h.postEarly)}; post late ${fmt(h.postLate)}`;
// Kill: B fails in the post-2025 half = the half or either of its two parts below +2 SE at the deciding fee.
const killedB = !["post", "postEarly", "postLate"].every((k) => bFull[k].t != null && bFull[k].t >= 2);
const verdictA = aPass
  ? `PASS. Cheap 'yes' fills came true less often than their price by at least 2 standard errors in the paper's period, the fresh period, and each half of the fresh period. ${say(aHalves)}.`
  : `FAIL: no usable lean. The rule needs t of -2 or lower in all four periods. ${say(aHalves)}.`;
const verdictB = bPass
  ? `PASS. A resting 'no' at 85-98 cents earned more than zero after the full maker fee by at least 2 standard errors in every period. ${say(bFull)}. These are other people's fills; a newcomer's order queues behind them.`
  : `FAIL: no usable lean after the deciding maker fee. The rule needs t of +2 or higher in all four periods. ${say(bFull)}.${killedB ? " B fails on the post-April-2025 data (the pass rule asks that half to clear 2 SE whole and in each of its two parts), so by the registered kill the site stops implying that resting orders on favourites pay." : ""}`;
console.log(`\nVERDICT A: ${verdictA}\nVERDICT B: ${verdictB}`);

const out = {
  generatedAt: new Date().toISOString(),
  registerId: REGISTER_ID,
  registered: entry.registered,
  archive: {
    source: SOURCE,
    bytes: archiveBytes ?? REGISTERED_BYTES,
    registeredBytes: REGISTERED_BYTES,
    tradeFiles: tradeFiles.length,
    marketFiles: marketFiles.length,
    tradeFileBytes: tradeBytes,
    marketFileBytes: marketBytes,
    tradeRows,
    marketRows,
    seriesInArchive: seriesCount,
    firstTrade: iso(minTrade),
    lastTrade: iso(maxTrade),
    firstMarketClose: iso(minClose),
    lastMarketClose: iso(maxClose),
    tradeSchema,
    marketSchema,
    note: "A third party's collection, not checked against the exchange. It has no scheduled-close field, so close_time is read as the close fixed by each series' rules.",
  },
  splits: { preEnd: PRE_END, postStart: POST_START, postLateStart: POST_MID, postEnd: lastDay, by: "New York calendar day of the event's close" },
  seriesRule: RULE,
  series: candidates.filter((c) => c.kept).map(({ kept, ...c }) => c),
  droppedCandidates: candidates.filter((c) => !c.kept).map(({ kept, ...c }) => c),
  sample: {
    keptEvents: keptEventClose.size,
    settledMarkets: markets.size,
    marketsWithFills: picks.size,
    fillRule: `A fill is kept when its yes price is ${LO}-${HI} cents and it happened at least 24 hours before the close. At most ${CAP} per market per arm: the ${CAP} with the lowest SHA-1 of the trade id. Each event weighs the same (the mean of its fills); standard errors are grouped by series and New York calendar day of the close.`,
    tradesRead: seen,
    tradesInKeptMarkets: inKept,
    droppedUnder24h: tooLate,
  },
  armA: { description: "Every fill of a 'yes' at 2-15 cents. Score = outcome (1 or 0) minus the price paid, in dollars per contract. Negative means it came true less often than its price.", halves: aHalves, pass: aPass, verdict: verdictA, byCategory: aByCat, placebo: { description: "The side is a coin flip from the trade id, so the score's sign is random.", halves: placeboA, pass: passes(placeboA, -1) } },
  armB: {
    description: "Fills where the taker bought 'yes' at 2-15 cents, scored as the resting 'no' at 100 minus that price. Return per dollar = (payout - cost - maker fee) / cost.",
    fullFee: bFull, quarterFee: bQuarter, noFee: bNone,
    pass: bPass, passQuarterFee: passes(bQuarter, 1), passNoFee: passes(bNone, 1),
    verdict: verdictB, byCategory: bByCat,
    placebo: { description: "The resting side is a coin flip from the trade id: a resting 'no' at 85-98 or a resting 'yes' at 2-15, deciding fee.", halves: placeboB, pass: passes(placeboB, 1) },
    killed: killedB,
    killRule: "Killed when the post-April-2025 half fails the pass rule's own post-half demands at the deciding fee: t of +2 or more for the whole half and for each of its two parts.",
  },
  takerNo: { description: "Taker bought 'no' at 85-98 cents and paid the taker fee 0.07 x P x (1-P), rounded up. Return per dollar. Reported, not deciding.", halves: nHalves },
  volume: { note: "All fills at these prices at least 24 hours before the close in the fixed series, before the 5-per-market cap. Dollars are the cost on that side. An upper bound on capacity: how often a new resting order would be filled is never observed.", ...volume },
  mustAlsoReport: {
    queue: "A newcomer's resting order sits at the back of the queue at its price, so it is filled after these orders and more often when the price is about to move against it. Its fills are worse than the ones scored here.",
    favouriteLoss: { averageNoPrice: avgNo, winsWipedOutByOneLoss: winsPerLoss, text: `One wrong 95-cent favourite loses 95 cents, which is what 19 wins of 5 cents make. At the average 'no' price in the fresh half (${avgNo == null ? "n/a" : `${Math.round(avgNo * 100)} cents`}), one loss wipes out about ${winsPerLoss ?? "n/a"} wins.` },
    archiveEnd: `The archive ends at ${iso(maxTrade).slice(0, 10)} (last trade recorded); nothing after that is covered.`,
  },
};

const TYPE = `/** Event-weighted mean with a standard error grouped by series and New York close day. Null when there is too little to compute. */
export type KalshiFillStat = { events: number; fills: number; clusters: number; mean: number | null; se: number | null; t: number | null; avgPrice: number | null; hitRate: number | null };
export type KalshiFillHalves = { pre: KalshiFillStat; post: KalshiFillStat; postEarly: KalshiFillStat; postLate: KalshiFillStat; all: KalshiFillStat };
export type KalshiFillSeries = { series: string; category: string; markets: number; events: number; sameCloseShare: number; closeClocksNY: string; title: string };
export type KalshiFillVolumeRow = { fills: number; contracts: number; dollars: number };
export type KalshiFillVolume = { pre: KalshiFillVolumeRow; post: KalshiFillVolumeRow; postMonthlyAverageDollars: number | null; byCategory: ({ category: string } & KalshiFillVolumeRow)[]; lastSixMonths: { month: string; dollars: number }[] };
export type KalshiFills = {
  generatedAt: string; registerId: string; registered: string;
  archive: { source: string; bytes: number; registeredBytes: number; tradeFiles: number; marketFiles: number; tradeFileBytes: number; marketFileBytes: number; tradeRows: number; marketRows: number; seriesInArchive: number; firstTrade: string; lastTrade: string; firstMarketClose: string; lastMarketClose: string; tradeSchema: string[]; marketSchema: string[]; note: string };
  splits: { preEnd: string; postStart: string; postLateStart: string; postEnd: string; by: string };
  seriesRule: string; series: KalshiFillSeries[]; droppedCandidates: KalshiFillSeries[];
  sample: { keptEvents: number; settledMarkets: number; marketsWithFills: number; fillRule: string; tradesRead: number; tradesInKeptMarkets: number; droppedUnder24h: number };
  armA: { description: string; halves: KalshiFillHalves; pass: boolean; verdict: string; byCategory: { category: string; halves: KalshiFillHalves }[]; placebo: { description: string; halves: KalshiFillHalves; pass: boolean } };
  armB: { description: string; fullFee: KalshiFillHalves; quarterFee: KalshiFillHalves; noFee: KalshiFillHalves; pass: boolean; passQuarterFee: boolean; passNoFee: boolean; verdict: string; byCategory: { category: string; halves: KalshiFillHalves }[]; placebo: { description: string; halves: KalshiFillHalves; pass: boolean }; killed: boolean; killRule: string };
  takerNo: { description: string; halves: KalshiFillHalves };
  volume: { note: string; yesFills: KalshiFillVolume; restingNo: KalshiFillVolume; takerNo: KalshiFillVolume };
  mustAlsoReport: { queue: string; favouriteLoss: { averageNoPrice: number | null; winsWipedOutByOneLoss: number | null; text: string }; archiveEnd: string };
};
`;
const header = "// Generated by `node scripts/backtest-kalshi-fills.mjs`. Do not edit by hand.\n";
writeFileSync(TARGET, `${header}${TYPE}\nexport const kalshiFills: KalshiFills = ${JSON.stringify(out, null, 1)};\n`);
console.log(`\nWrote ${TARGET}`);
