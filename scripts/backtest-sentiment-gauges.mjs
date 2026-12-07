// The history test registered as research/register.json entry 2026-12-07-sentiment-gauges-history: does an extreme
// reading of each market-wide sentiment gauge (top or bottom decile against its own trailing history) precede a
// different SPY (BTC for the crypto gauge) return over 20 and 60 sessions than the gauge's base rate? Written to
// src/lib/sentiment-gauges-results.ts.
//
//   node --experimental-strip-types scripts/backtest-sentiment-gauges.mjs          read what is missing, then score
//   node --experimental-strip-types scripts/backtest-sentiment-gauges.mjs score    score what is kept
//
// Reads (one at a time, 2 seconds apart, each host once per file; a 403, 418, 429 or 451, or a web page where data was
// asked for, stops that host for the run and its gauges are reported as not read; no other host or client is tried):
//   query1.finance.yahoo.com  ^VIX ^VIX3M ^VIX9D ^SKEW ^VVIX SPY (chart API, range=max)
//   api.alternative.me        fng/?limit=0
//   www.sca.isr.umich.edu     files/tbmics.csv
//   www.newyorkfed.org        the SCE workbook (sheet "Stock Prices")
// Kept copies: data/cache/sentiment-gauges/ (gitignored). OCC put/call: the files under <OCC_CACHE or
// data/cache/occ-lean>/ kept by scripts/backtest-options-lean.mjs. BTC: Coinbase daily candles kept by the crypto history
// study (data/cache/history-world-coinbase-BTC-USD-daily.json, <BTC_CACHE>), the same endpoint the entry names.
//
// INTEGRITY: the register entry's SHA-256 is written into the results; a later run refuses to score if it changed.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const CACHE = process.env.SG_CACHE ?? `${ROOT}data/cache/sentiment-gauges/`;
const OCC_CACHE = process.env.OCC_CACHE ?? `${ROOT}data/cache/occ-lean/`;
const BTC_CACHE = process.env.BTC_CACHE ?? `${ROOT}data/cache/history-world-coinbase-BTC-USD-daily.json`;
const OUT = process.env.SG_OUT ?? `${ROOT}src/lib/sentiment-gauges-results.ts`;
const REGISTER_ID = "2026-12-07-sentiment-gauges-history";
const UA_YAHOO = "Mozilla/5.0 (compatible; PulseDesk/1.0)";
const UA = "PulseDesk/1.0 (personal research)";
const REFUSE = new Set([403, 418, 429, 451]);

const G = await import(new URL("../src/lib/sentiment-gauges.ts", import.meta.url).href);
const { xlsxSheet } = await import(new URL("../src/lib/outside/activity-feeds.ts", import.meta.url).href);
const R = G.GAUGE_RULE;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function registerEntry() {
  const reg = JSON.parse(readFileSync(`${ROOT}research/register.json`, "utf8"));
  const e = reg.entries.find((x) => x.id === REGISTER_ID);
  if (!e) throw new Error(`register entry ${REGISTER_ID} not found`);
  return createHash("sha256").update(JSON.stringify(e)).digest("hex");
}

// ------------------------------------------------------------------ reading

const refusedHosts = new Set();
const requests = [];
async function fetchOnce(url, file, { ua = UA, as = "text" } = {}) {
  const path = `${CACHE}${file}`;
  if (existsSync(path)) return as === "bytes" ? new Uint8Array(readFileSync(path)) : readFileSync(path, "utf8");
  const host = new URL(url).host;
  if (refusedHosts.has(host)) return null;
  await sleep(2000);
  let res;
  try {
    res = await fetch(url, { headers: { "User-Agent": ua, Accept: "*/*" }, signal: AbortSignal.timeout(60_000) });
  } catch (e) {
    requests.push({ url, status: "error", at: new Date().toISOString() });
    return null;
  }
  requests.push({ url, status: res.status, at: new Date().toISOString() });
  const type = res.headers.get("content-type") ?? "";
  if (REFUSE.has(res.status) || (/text\/html/i.test(type) && !url.endsWith(".html"))) {
    refusedHosts.add(host);
    await res.body?.cancel().catch(() => undefined);
    return null;
  }
  if (res.status !== 200) return null;
  const buf = new Uint8Array(await res.arrayBuffer());
  mkdirSync(CACHE, { recursive: true });
  writeFileSync(path, buf);
  return as === "bytes" ? buf : new TextDecoder().decode(buf);
}

// DEVIATION (recorded in the results): the entry names range=max, but Yahoo answers range=max with MONTHLY bars
// (meta.dataGranularity "1mo"); the first run scored those by mistake. The same daily history is asked for with
// period1=0 and period2 = the day after the cut, and any answer not in daily bars is refused here.
const PERIOD2 = Math.floor(Date.parse(`${R.cut}T00:00:00Z`) / 1000) + 2 * 86400;
const yahoo = (sym) => `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?interval=1d&period1=0&period2=${PERIOD2}`;
async function readYahoo(sym, adjusted = false) {
  const t = await fetchOnce(yahoo(sym), `yahoo-${sym.replace(/\^/g, "_")}.json`, { ua: UA_YAHOO });
  if (!t) return null;
  try {
    const j = JSON.parse(t);
    if (j?.chart?.result?.[0]?.meta?.dataGranularity !== "1d") throw new Error(`${sym}: not daily bars`);
    return G.parseYahooCloses(j, adjusted).filter(([d]) => d <= R.cut);
  } catch {
    return null;
  }
}

function occPutCall() {
  if (!existsSync(OCC_CACHE)) return null;
  const out = [];
  for (const f of readdirSync(OCC_CACHE).filter((x) => /^\d{4}-\d\d-\d\d\.json\.gz$/.test(x)).sort()) {
    const d = JSON.parse(gunzipSync(readFileSync(`${OCC_CACHE}${f}`)).toString("utf8"));
    const t = G.putCallTotal(d.v);
    if (t.ratio != null && d.day <= R.cut) out.push([d.day, t.ratio]);
  }
  return out;
}

function btcCloses() {
  if (!existsSync(BTC_CACHE)) return null;
  const j = JSON.parse(readFileSync(BTC_CACHE, "utf8"));
  const m = new Map();
  for (const c of j.candles ?? []) m.set(new Date(c[0] * 1000).toISOString().slice(0, 10), c[4]);
  return [...m].filter(([d]) => d <= R.cut).sort((a, b) => (a[0] < b[0] ? -1 : 1));
}

// ------------------------------------------------------------------ observations

/** Daily gauge on SPY sessions: PCT vs previous 756 gauge values (min 252); entry t+1, exit entry+h. */
function dailyObs(gauge, fear, spy, h) {
  const idx = new Map(spy.map(([d], i) => [d, i]));
  const rows = gauge.filter(([d]) => idx.has(d));
  const pct = G.trailingPct(rows.map((x) => x[1]), R.dailyWindow, R.dailyMin);
  const out = [];
  rows.forEach(([d], k) => {
    const i = idx.get(d);
    if (pct[k] == null || i + 1 + h >= spy.length) return;
    out.push({ day: d, r: spy[i + 1 + h][1] / spy[i + 1][1] - 1, side: G.extremeOf(pct[k], fear) });
  });
  return out;
}

/** Crypto gauge on calendar days: PCT vs previous 365 days (min 180); entry close of d, exit d + h days. */
function cryptoObs(gauge, fear, btc, h) {
  const px = new Map(btc);
  const pct = G.trailingPct(gauge.map((x) => x[1]), R.cryptoWindow, R.cryptoMin);
  const out = [];
  gauge.forEach(([d], k) => {
    const exitDay = new Date(Date.parse(`${d}T00:00:00Z`) + h * 86400_000).toISOString().slice(0, 10);
    const a = px.get(d), b = px.get(exitDay);
    if (pct[k] == null || a == null || b == null || exitDay > R.cut) return;
    out.push({ day: d, r: b / a - 1, side: G.extremeOf(pct[k], fear) });
  });
  return out;
}

/** Monthly gauge: month M usable from the first session on/after day `from` of M+1; PCT vs previous 120 months (min 60). */
function monthlyObs(gauge, fear, spy, h, from) {
  const pct = G.trailingPct(gauge.map((x) => x[1]), R.monthlyWindow, R.monthlyMin);
  const out = [];
  gauge.forEach(([ym], k) => {
    if (pct[k] == null) return;
    const [y, m] = ym.split("-").map(Number);
    const next = new Date(Date.UTC(y, m, from)).toISOString().slice(0, 10);
    const i = spy.findIndex(([d]) => d >= next);
    if (i < 0 || i + h >= spy.length) return;
    out.push({ day: spy[i][0], r: spy[i + h][1] / spy[i][1] - 1, side: G.extremeOf(pct[k], fear) });
  });
  return out;
}

// ------------------------------------------------------------------ main

const scoreOnly = process.argv[2] === "score";
const sha = registerEntry();
if (existsSync(OUT)) {
  const prev = readFileSync(OUT, "utf8").match(/"registerSha": "([0-9a-f]+)"/)?.[1];
  if (prev && prev !== sha) throw new Error("register entry changed since the first run; a change is a new entry");
}

const series = {};
const notRead = {};
if (!scoreOnly) mkdirSync(CACHE, { recursive: true });
const spy = await readYahoo("SPY", true);
const y = {};
for (const s of ["^VIX", "^VIX3M", "^VIX9D", "^SKEW", "^VVIX"]) y[s] = await readYahoo(s);
if (y["^VIX"]) series.vix = y["^VIX"];
if (y["^VIX"] && y["^VIX3M"]) series["vix-term"] = G.ratioSeries(y["^VIX"], y["^VIX3M"]);
if (y["^VIX9D"] && y["^VIX"]) series["vix9d-ratio"] = G.ratioSeries(y["^VIX9D"], y["^VIX"]);
if (y["^SKEW"]) series.skew = y["^SKEW"];
if (y["^VVIX"]) series.vvix = y["^VVIX"];
const pc = occPutCall();
if (pc?.length) series.putcall = pc;
const fngText = await fetchOnce("https://api.alternative.me/fng/?limit=0", "fng.json");
if (fngText) {
  const rows = JSON.parse(fngText).data ?? [];
  series["crypto-fng"] = rows.map((r) => [new Date(Number(r.timestamp) * 1000).toISOString().slice(0, 10), Number(r.value)]).filter(([d, v]) => d <= R.cut && Number.isFinite(v)).sort((a, b) => (a[0] < b[0] ? -1 : 1));
}
const um = await fetchOnce("https://www.sca.isr.umich.edu/files/tbmics.csv", "tbmics.csv");
if (um) series.umich = G.parseUmichCsv(um).filter(([m]) => `${m}-01` <= R.cut);
const sceBytes = await fetchOnce("https://www.newyorkfed.org/medialibrary/interactives/sce/sce/downloads/data/frbny-sce-data.xlsx", "frbny-sce-data.xlsx", { as: "bytes" });
if (sceBytes) series["sce-stocks"] = G.parseSceStockRows(await xlsxSheet(sceBytes, "Stock Prices")).filter(([m]) => `${m}-01` <= R.cut);
const btc = btcCloses();

const rng = G.mulberry(R.seed);
const gauges = [];
for (const def of G.GAUGES) {
  const s = series[def.id];
  const outcome = def.cadence === "crypto" ? btc : spy;
  if (!s?.length || !outcome?.length) {
    notRead[def.id] = !s?.length ? "gauge history not read" : "outcome prices not read";
    gauges.push({ id: def.id, name: def.name, status: `not run: ${notRead[def.id]}`, first: null, last: null, cells: [] });
    continue;
  }
  const cells = [];
  let first = null, last = null, nObs = {};
  for (const h of R.horizons) {
    const obs = def.cadence === "daily" ? dailyObs(s, def.fear, spy, h) : def.cadence === "crypto" ? cryptoObs(s, def.fear, btc, h) : monthlyObs(s, def.fear, spy, h, def.id === "umich" ? 1 : 20);
    nObs[h] = obs.length;
    if (obs.length) {
      first = first && first < obs[0].day ? first : obs[0].day;
      last = last && last > obs[obs.length - 1].day ? last : obs[obs.length - 1].day;
    }
    for (const side of ["fear", "greed"]) cells.push(G.judgeCell(obs, side, h, def.cadence === "monthly", rng));
  }
  gauges.push({ id: def.id, name: def.name, status: "ok", first, last, seriesFirst: s[0][0], seriesLast: s[s.length - 1][0], observations: nObs, cells });
}

const allCells = gauges.flatMap((g) => g.cells);
const passes = allCells.filter((c) => c.verdict === "PASS").length;
const headline = `${allCells.length} cells judged; ${passes} passed (about ${(allCells.length * R.passP).toFixed(1)} expected by chance). ${gauges.filter((g) => g.cells.some((c) => c.verdict === "PASS")).map((g) => `${g.name}: ${g.cells.filter((c) => c.verdict === "PASS").map((c) => `${c.direction} after extreme ${c.side}, ${c.h}`).join("; ")}`).join(". ") || "No gauge showed a tested edge at its extremes."}`;
const deviations = ["Yahoo's range=max answered in monthly bars; daily bars were read with period1/period2 instead (same host, same series). A first run on 2026-12-07 scored the monthly bars by mistake; its figures were discarded and are not used.", "BTC daily closes come from the kept copy of Coinbase Exchange candles (the same endpoint the entry names) through 2026-12-01."];
const result = { registerId: REGISTER_ID, registerSha: sha, deviations, status: "scored", generatedAt: new Date().toISOString(), cut: R.cut, requests, refusedHosts: [...refusedHosts], notRead, passes, cellsJudged: allCells.length, expectedFalse: allCells.length * R.passP, headline, gauges, umichHistory: series.umich ?? [], sceHistory: series["sce-stocks"] ?? [] };
const round = (k, v) => (typeof v === "number" && !Number.isInteger(v) ? Number(v.toPrecision(6)) : v);
writeFileSync(OUT, `// Generated by scripts/backtest-sentiment-gauges.mjs (register entry ${REGISTER_ID}). Do not edit by hand.\nimport type { CellResult } from "./sentiment-gauges.ts";\nexport type GaugeHistoryResult = { id: string; name: string; status: string; first: string | null; last: string | null; seriesFirst?: string; seriesLast?: string; observations?: Record<string, number>; cells: CellResult[] };\nexport type SentimentGaugesResults = { registerId: string; registerSha: string; status: "scored" | "not yet run"; generatedAt: string; cut: string; requests: Array<{ url: string; status: number | string; at: string }>; refusedHosts: string[]; notRead: Record<string, string>; passes: number; cellsJudged: number; expectedFalse: number; headline: string; deviations: string[]; gauges: GaugeHistoryResult[]; umichHistory: Array<[string, number]>; sceHistory: Array<[string, number]> };\nexport const sentimentGaugesResults: SentimentGaugesResults = ${JSON.stringify(result, round, 2)};\n`);
console.log(headline);
for (const g of gauges) {
  console.log(`\n${g.name} [${g.status}] ${g.first ?? ""}..${g.last ?? ""} obs ${JSON.stringify(g.observations ?? {})}`);
  for (const c of g.cells) console.log(`  ${c.side.padEnd(5)} h${c.h}: ext ${c.extremes} ep ${c.episodes} D ${c.gap?.toFixed(4)} p ${c.p?.toFixed(3)} halves ${c.half1?.toFixed(4)}/${c.half2?.toFixed(4)} hit ${c.hit?.toFixed(2)} vs ${c.baseHit?.toFixed(2)} -> ${c.verdict}${c.direction ? ` (${c.direction})` : ""}`);
}
