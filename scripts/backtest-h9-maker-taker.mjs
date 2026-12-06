// Registered test: 2026-12-06-h9-maker-taker-split (research/register.json).
//
//   node scripts/backtest-h9-maker-taker.mjs
//
// The owner's research doc, H9: on Kalshi, do contracts bought at the extremes (1-9 cents, 91-99 cents) pay after
// fees for the maker or for the taker? Every fill at yes_price 1-9 or 91-99 cents gives a taker position (the side
// the taker bought) and a maker position (the other side, at 100 minus that price). Four cells: role x cheap/dear.
//
// Data: the Becker archive already unpacked under data/cache/becker/data/kalshi/ (the same files and the same series
// rule as 2026-12-02-kalshi-longshot-fills, whose rule text and regular expressions are copied here unchanged).
// No network. Order of work: (1) markets and the series list, fixed before any outcome is read; (2) trades, keeping
// at most 5 fills per market per cell by SHA-1; (3) score, print, write src/lib/h9-maker-taker-results.ts.
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { asyncBufferFromFile, parquetMetadataAsync, parquetReadObjects } from "hyparquet";
import { compressors } from "hyparquet-compressors";

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const REGISTER_ID = "2026-12-06-h9-maker-taker-split";
const entry = JSON.parse(readFileSync(here("../research/register.json"), "utf8")).entries.find((e) => e.id === REGISTER_ID);
if (!entry) throw new Error("The registered test is missing from research/register.json.");

const ROOT = here("../data/cache/becker/data/kalshi/");
const TRADES_DIR = `${ROOT}trades/`;
const MARKETS_DIR = `${ROOT}markets/`;
const TARGET = here("../src/lib/h9-maker-taker-results.ts");

// Registered constants.
const CHEAP_LO = 1, CHEAP_HI = 9, DEAR_LO = 91, DEAR_HI = 99; // price of the contract a role bought, cents
const LEAD_MS = 24 * 3600 * 1000;
const CAP = 5;
const PRE_END = "2025-04-30";
const POST_START = "2025-05-01";
const TAKER_RATE = 0.07;
const MAKER_RATE = 0.0175; // the deciding maker fee (designated series), charged on every maker fill

// ---------- the series rule, copied unchanged from scripts/backtest-kalshi-fills.mjs ----------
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
console.log(`Register ${REGISTER_ID} (registered ${entry.registered}). ${tradeFiles.length} trade files, ${marketFiles.length} market files; no network.`);
let tradeRows = 0;
let tradeBytes = 0;
for (const f of tradeFiles) { tradeRows += Number((await parquetMetadataAsync(await asyncBufferFromFile(`${TRADES_DIR}${f}`))).num_rows); tradeBytes += statSync(`${TRADES_DIR}${f}`).size; }

// ---------- 1. markets and series (no outcome read) ----------
const series = new Map();
for (const f of marketFiles) {
  const rows = await parquetReadObjects({ file: await asyncBufferFromFile(`${MARKETS_DIR}${f}`), compressors, columns: ["event_ticker", "title", "close_time"] });
  for (const m of rows) {
    const s = m.event_ticker.split("-")[0];
    let st = series.get(s);
    if (!st) { st = { title: m.title ?? "", markets: 0, events: new Map() }; series.set(s, st); }
    st.markets++;
    const c = ms(m.close_time);
    const e = st.events.get(m.event_ticker);
    if (e === undefined) st.events.set(m.event_ticker, c);
    else if (e !== c) st.events.set(m.event_ticker, -1);
  }
}
const kept = new Map();
for (const [name, st] of series) {
  const category = categoryOf(st.title);
  if (!category) continue;
  let same = 0;
  for (const c of st.events.values()) if (c !== -1) same++;
  if (same / st.events.size >= SAME_CLOSE_MIN) kept.set(name, category);
}
console.log(`FIXED LIST (${kept.size} series): ${[...kept.keys()].join(", ")}`);
const eventClose = new Map();
for (const [name, cat] of kept) {
  for (const [ev, c] of series.get(name).events) {
    if (c === -1) continue;
    if (cat === "crypto" && nyClock.format(c) !== "17:00") continue;
    eventClose.set(ev, c);
  }
}
series.clear();
const markets = new Map();
for (const f of marketFiles) {
  const rows = await parquetReadObjects({ file: await asyncBufferFromFile(`${MARKETS_DIR}${f}`), compressors, columns: ["ticker", "event_ticker", "result"] });
  for (const m of rows) {
    if (!eventClose.has(m.event_ticker)) continue;
    if (m.result !== "yes" && m.result !== "no") continue;
    const s = m.event_ticker.split("-")[0];
    markets.set(m.ticker, { event: m.event_ticker, series: s, category: kept.get(s), close: eventClose.get(m.event_ticker), yes: m.result === "yes" ? 1 : 0 });
  }
}
console.log(`Kept events ${eventClose.size}; settled markets kept ${markets.size}.`);

// ---------- 2. trades ----------
const CELLS = ["cheapTaker", "cheapMaker", "dearTaker", "dearMaker"];
const picks = new Map(); // ticker -> { cell: [] }
const vol = Object.fromEntries(CELLS.map((c) => [c, { pre: 0, post: 0 }]));
function keep(list, item) {
  if (list.length < CAP) { list.push(item); return; }
  let worst = 0;
  for (let i = 1; i < list.length; i++) if (list[i].h > list[worst].h) worst = i;
  if (item.h < list[worst].h) list[worst] = item;
}
let seen = 0, inKept = 0, tooLate = 0, maxTrade = -Infinity, minTrade = Infinity;
const started = Date.now();
for (let i = 0; i < tradeFiles.length; i++) {
  const rows = await parquetReadObjects({ file: await asyncBufferFromFile(`${TRADES_DIR}${tradeFiles[i]}`), compressors, columns: ["trade_id", "ticker", "count", "yes_price", "taker_side", "created_time"] });
  for (const tr of rows) {
    seen++;
    const t = ms(tr.created_time);
    if (t > maxTrade) maxTrade = t;
    if (t < minTrade) minTrade = t;
    const m = markets.get(tr.ticker);
    if (!m) continue;
    inKept++;
    const y = Number(tr.yes_price);
    if (!((y >= CHEAP_LO && y <= CHEAP_HI) || (y >= DEAR_LO && y <= DEAR_HI))) continue;
    if (tr.taker_side !== "yes" && tr.taker_side !== "no") continue;
    if (t > m.close - LEAD_MS) { tooLate++; continue; }
    const n = Number(tr.count);
    // The taker bought taker_side; the maker bought the other side.
    const takerPrice = tr.taker_side === "yes" ? y : 100 - y;
    const takerWinsOnYes = tr.taker_side === "yes";
    const roles = [
      { role: "Taker", price: takerPrice, onYes: takerWinsOnYes },
      { role: "Maker", price: 100 - takerPrice, onYes: !takerWinsOnYes },
    ];
    const coin = parseInt(sha1(`${tr.trade_id}:role`).slice(0, 2), 16) & 1;
    let pk = picks.get(tr.ticker);
    if (!pk) { pk = Object.fromEntries(CELLS.map((c) => [c, []])); picks.set(tr.ticker, pk); }
    const post = nyDate.format(m.close) >= POST_START;
    for (const x of roles) {
      const band = x.price <= CHEAP_HI ? "cheap" : "dear";
      const cell = `${band}${x.role}`;
      // Placebo: the role swapped by a coin from the trade id (fee and side follow the swapped role).
      keep(pk[cell], { h: sha1(`${tr.trade_id}:${cell}`), p: x.price, n, onYes: x.onYes, coin });
      vol[cell][post ? "post" : "pre"] += (n * x.price) / 100;
    }
  }
  if ((i + 1) % 1000 === 0) console.log(`  trades: ${i + 1}/${tradeFiles.length} files, ${seen.toLocaleString("en-US")} rows, ${((Date.now() - started) / 1000).toFixed(0)}s`);
}
if (seen !== tradeRows) throw new Error(`Read ${seen} trades but the files declare ${tradeRows}.`);
console.log(`Trades read ${seen} (${iso(minTrade)} to ${iso(maxTrade)}); in kept markets ${inKept}; at the extremes but under 24h before close ${tooLate}.`);

// ---------- 3. scoring ----------
const lastDay = iso(maxTrade).slice(0, 10);
const dayMs = (d) => Date.parse(`${d}T00:00:00Z`);
const POST_MID = iso((dayMs(POST_START) + dayMs(lastDay)) / 2).slice(0, 10);
const fee = (rate, price, n) => (rate > 0 ? Math.ceil(rate * price * (1 - price) * n * 100 - 1e-9) / 100 : 0);
const HALVES = ["pre", "post", "postEarly", "postLate", "all"];
function halvesOf(day) {
  const out = ["all"];
  if (day <= PRE_END) out.push("pre");
  else { out.push("post"); out.push(day < POST_MID ? "postEarly" : "postLate"); }
  return out;
}
const rateFor = (cell, makerRate) => (cell.endsWith("Taker") ? TAKER_RATE : makerRate);
function scoreOf(f, m, rate) {
  const c = f.p / 100;
  const win = f.onYes ? m.yes : 1 - m.yes;
  return { v: (f.n * win - f.n * c - fee(rate, c, f.n)) / (f.n * c), price: c, win };
}
function stat(xs, fills) {
  const N = xs.length;
  const base = { events: N, fills, clusters: 0, mean: null, se: null, t: null, avgPrice: null, hitRate: null };
  if (!N) return base;
  let mean = 0, ap = 0, hr = 0;
  for (const e of xs) { mean += e.sum / e.n; ap += e.price / e.n; hr += e.win / e.n; }
  mean /= N; ap /= N; hr /= N;
  const g = new Map();
  for (const e of xs) g.set(e.cluster, (g.get(e.cluster) ?? 0) + (e.sum / e.n - mean));
  base.clusters = g.size; base.mean = r(mean, 5); base.avgPrice = r(ap, 4); base.hitRate = r(hr, 4);
  if (g.size < 2) return base;
  let ss = 0;
  for (const v of g.values()) ss += v * v;
  const se = Math.sqrt((g.size / (g.size - 1)) * ss) / N;
  base.se = r(se, 5); base.t = r(mean / se, 2);
  return base;
}
function evaluate(cell, makerRate, placebo = false) {
  const events = new Map();
  for (const [ticker, pk] of picks) {
    const m = markets.get(ticker);
    for (const f0 of pk[cell]) {
      // Placebo: on heads, the fill is scored as the other role at the complementary price (and that role's fee).
      const other = cell.endsWith("Taker") ? cell.replace("Taker", "Maker") : cell.replace("Maker", "Taker");
      const flip = placebo && f0.coin;
      const f = flip ? { ...f0, p: 100 - f0.p, onYes: !f0.onYes } : f0;
      const s = scoreOf(f, m, rateFor(flip ? other : cell, makerRate));
      let e = events.get(m.event);
      if (!e) { const day = nyDate.format(m.close); e = { sum: 0, n: 0, price: 0, win: 0, cluster: `${m.series}|${day}`, day }; events.set(m.event, e); }
      e.sum += s.v; e.n++; e.price += s.price; e.win += s.win;
    }
  }
  const out = Object.fromEntries(HALVES.map((h) => [h, { xs: [], fills: 0 }]));
  for (const e of events.values()) for (const h of halvesOf(e.day)) { out[h].xs.push(e); out[h].fills += e.n; }
  return Object.fromEntries(HALVES.map((h) => [h, stat(out[h].xs, out[h].fills)]));
}
// One-sided p from t (normal approximation) and Holm across the four cells, on the post half.
const phi = (x) => 0.5 * (1 + Math.sign(x) * Math.sqrt(1 - Math.exp((-2 * x * x) / Math.PI)));
const pUpper = (t) => (t == null ? 1 : 1 - phi(t));
const deciding = Object.fromEntries(CELLS.map((c) => [c, evaluate(c, MAKER_RATE)]));
const noMakerFee = Object.fromEntries(CELLS.filter((c) => c.endsWith("Maker")).map((c) => [c, evaluate(c, 0)]));
const placebo = Object.fromEntries(CELLS.map((c) => [c, evaluate(c, MAKER_RATE, true)]));
const ps = CELLS.map((c) => ({ c, p: pUpper(deciding[c].post.t) })).sort((a, b) => a.p - b.p);
const holm = {};
ps.forEach((x, i) => { holm[x.c] = x.p <= 0.05 / (CELLS.length - i) && (i === 0 || holm[ps[i - 1].c]); });
const up = (h, k) => h[k].t != null && h[k].t >= 2;
const down = (h, k) => h[k].t != null && h[k].t <= -2;
const fmt = (s) => (s.mean == null ? "n/a" : `${s.mean >= 0 ? "+" : ""}${s.mean.toFixed(4)} per $ (se ${s.se?.toFixed(4) ?? "n/a"}, t ${s.t ?? "n/a"}; ${s.events} events, ${s.fills} fills, avg price ${s.avgPrice}, won ${s.hitRate})`);
const NAMES = { cheapTaker: "Taker buying at 1-9¢", cheapMaker: "Maker buying at 1-9¢", dearTaker: "Taker buying at 91-99¢", dearMaker: "Maker buying at 91-99¢" };
const placeboPass = CELLS.some((c) => ["post", "postEarly", "postLate"].every((k) => up(placebo[c], k)));
const cells = CELLS.map((c) => {
  const h = deciding[c];
  const passes = ["post", "postEarly", "postLate"].every((k) => up(h, k)) && holm[c];
  const loses = ["post", "postEarly", "postLate"].every((k) => down(h, k));
  const verdict = placeboPass ? "VOID" : passes ? "PASSES" : loses ? "LOSES" : "NO USABLE LEAN";
  return { id: c, label: NAMES[c], fee: c.endsWith("Taker") ? "taker 0.07 x P x (1-P), rounded up per fill" : "maker 0.0175 x P x (1-P), rounded up per fill (designated-series rate, charged on every fill)", halves: h, noFee: noMakerFee[c] ?? null, placebo: placebo[c], postP: r(pUpper(h.post.t), 5), holm: !!holm[c], verdict, dollars: { pre: Math.round(vol[c].pre), post: Math.round(vol[c].post) } };
});
for (const c of cells) {
  console.log(`\n${c.label} [${c.verdict}]`);
  for (const k of HALVES) console.log(`  ${k.padEnd(10)} ${fmt(c.halves[k])}`);
  if (c.noFee) console.log(`  post, no maker fee: ${fmt(c.noFee.post)}`);
  console.log(`  placebo post: ${fmt(c.placebo.post)}`);
}
const passed = cells.filter((c) => c.verdict === "PASSES");
const makerPassed = passed.some((c) => c.id.endsWith("Maker"));
const headline = placeboPass
  ? "Void: the placebo (roles swapped by a coin) passed, so the measure cannot be trusted."
  : passed.length
    ? `${passed.map((c) => c.label).join(" and ")} earned more than zero after the fee in Kalshi's fills since May 2025 (2 standard errors in the half and in each of its parts, surviving Holm across the four cells).`
    : `No cell earned more than zero after its fee by the registered bar in Kalshi's fills since May 2025. ${cells.map((c) => `${c.label}: ${c.halves.post.mean == null ? "n/a" : `${c.halves.post.mean >= 0 ? "+" : "−"}${Math.abs(c.halves.post.mean * 100).toFixed(1)}¢ per $ (t ${c.halves.post.t})`}`).join("; ")}.`;
console.log(`\nHEADLINE: ${headline}`);
const out = {
  generatedAt: new Date().toISOString(),
  registerId: REGISTER_ID,
  registered: entry.registered,
  archive: { tradeFiles: tradeFiles.length, tradeRows, tradeFileBytes: tradeBytes, firstTrade: iso(minTrade), lastTrade: iso(maxTrade), note: "The Becker archive, a third party's collection, not checked against the exchange; the same files as 2026-12-02-kalshi-longshot-fills, so this is not independent of that test." },
  splits: { preEnd: PRE_END, postStart: POST_START, postLateStart: POST_MID, postEnd: lastDay, by: "New York calendar day of the event's close" },
  seriesRule: RULE,
  seriesKept: kept.size,
  sample: { keptEvents: eventClose.size, settledMarkets: markets.size, marketsWithFills: picks.size, tradesRead: seen, tradesInKeptMarkets: inKept, droppedUnder24h: tooLate, fillRule: `Fills at yes price ${CHEAP_LO}-${CHEAP_HI} or ${DEAR_LO}-${DEAR_HI} cents, at least 24 hours before the close; each gives a taker and a maker position. At most ${CAP} per market per cell (lowest SHA-1 of trade id + cell); each event weighs the same; standard errors grouped by series and New York close day.` },
  cells,
  placeboPass,
  makerPassed,
  headline,
  mustAlsoReport: {
    queue: "A newcomer's resting order sits behind these at its price, so it is filled later and more often just before the price moves against it; its fills are worse than the ones scored here.",
    favouriteLoss: "One wrong 95-cent favourite loses 95 cents, what 19 five-cent wins make.",
    archiveEnd: `The archive's last trade is ${iso(maxTrade).slice(0, 10)}; nothing later is covered.`,
    overlap: "Same archive and series as 2026-12-02-kalshi-longshot-fills (FAIL after April 2025); that verdict stands whatever this shows.",
  },
};
const TYPE = `export type H9Stat = { events: number; fills: number; clusters: number; mean: number | null; se: number | null; t: number | null; avgPrice: number | null; hitRate: number | null };
export type H9Halves = { pre: H9Stat; post: H9Stat; postEarly: H9Stat; postLate: H9Stat; all: H9Stat };
export type H9Cell = { id: string; label: string; fee: string; halves: H9Halves; noFee: H9Halves | null; placebo: H9Halves; postP: number | null; holm: boolean; verdict: "PASSES" | "LOSES" | "NO USABLE LEAN" | "VOID"; dollars: { pre: number; post: number } };
export type H9Results = {
  generatedAt: string; registerId: string; registered: string;
  archive: { tradeFiles: number; tradeRows: number; tradeFileBytes: number; firstTrade: string; lastTrade: string; note: string };
  splits: { preEnd: string; postStart: string; postLateStart: string; postEnd: string; by: string };
  seriesRule: string; seriesKept: number;
  sample: { keptEvents: number; settledMarkets: number; marketsWithFills: number; tradesRead: number; tradesInKeptMarkets: number; droppedUnder24h: number; fillRule: string };
  cells: H9Cell[]; placeboPass: boolean; makerPassed: boolean; headline: string;
  mustAlsoReport: { queue: string; favouriteLoss: string; archiveEnd: string; overlap: string };
};
`;
writeFileSync(TARGET, `// Generated by \`node scripts/backtest-h9-maker-taker.mjs\`. Do not edit by hand.\n${TYPE}\nexport const h9MakerTaker: H9Results = ${JSON.stringify(out, null, 1)};\n`);
console.log(`Wrote ${TARGET}`);
