// History for the point-in-time store (research/models4-design.md §2; backend plan phase 4 "backfills on the GitHub
// Actions runner"). Two commands:
//
//   node --experimental-strip-types scripts/jobs-backfill-store.mjs fetch   downloads the free histories into
//        data/cache/models4/ (once per file; a refusal stops that host for the run and is never worked around)
//   node --experimental-strip-types scripts/jobs-backfill-store.mjs load    writes those files into `observations`
//        (DATABASE_URL required) with known_at by the series' publication-lag rule ('lag-rule'), never earlier
//
// The workflow .github/workflows/backfill-store.yml runs both on the runner (workflow_dispatch only). Run locally, the
// fetch step fills the cache the research scripts read (scripts/backtest-models4-signals.mjs).
//
// Sources (each host has one reader here, one request at a time, a gap between requests):
//   www.financialresearch.gov   the OFR Financial Stress Index CSV (one file, 2000 on)
//   stats.bis.org               WS_CBPOL monthly policy rates from 1998-01 (one file)
//   publicreporting.cftc.gov    disaggregated futures-only positions of the Commodities tab's markets from 2006 (pages of 5,000)
//   www.deribit.com             BTC and ETH perpetual funding, 30-day windows from 2019-04 to 2023-03 (later windows are
//                               the H8 test's cache, data/cache/explosive/deribit-funding-*.json)
//   api.exchange.coinbase.com   daily candles of the board's coins (BOARD_COIN_IDS), 300 days a request
//   query1.finance.yahoo.com    monthly adjusted closes of 20 single-country funds and daily closes of 24 futures (range max)
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { FSI_URL, bisMonthlyUrl } from "../src/lib/outside/market-wide.ts";
import { COMMODITIES, commodityCotUrl } from "../src/lib/outside/commodities.ts";
import { BOARD_COIN_IDS } from "../src/lib/market-lists.ts";
import { COUNTRY_FUNDS, FX_CURRENCIES, STORE_SERIES, cftcSeries } from "../src/lib/store/features.ts";
import { lagRuleKnownAt } from "../src/lib/store/pit.ts";

const DIR = fileURLToPath(new URL("../data/cache/models4/", import.meta.url));
const UA = "PulseDesk/1.0 (personal research)";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const stopped = new Map();
const safe = (s) => s.replace(/[^A-Za-z0-9._-]/g, "_");
const have = (f) => existsSync(DIR + f);
const save = (f, body) => writeFileSync(DIR + f, typeof body === "string" ? body : JSON.stringify(body));
export const END = "2026-12-01";

async function get(url, { gapMs = 1200, text = false } = {}) {
  const host = new URL(url).host;
  if (stopped.has(host)) return null;
  await sleep(gapMs);
  let res;
  try {
    res = await fetch(url, { headers: { "User-Agent": UA, Accept: text ? "text/csv, text/plain, */*" : "application/json" }, signal: AbortSignal.timeout(90_000) });
  } catch (e) {
    log("failed", url.slice(0, 120), String(e).slice(0, 80));
    return null;
  }
  if ([403, 418, 429, 451].includes(res.status) || res.headers.get("cf-mitigated") === "challenge") {
    stopped.set(host, res.status);
    log(`REFUSED ${res.status} by ${host}: stopping that host for this run`);
    await res.body?.cancel().catch(() => undefined);
    return null;
  }
  if (res.status !== 200) {
    log("status", res.status, url.slice(0, 120));
    await res.body?.cancel().catch(() => undefined);
    return null;
  }
  const body = await res.text();
  if (/^\s*<(!doctype|html)/i.test(body)) {
    stopped.set(host, "page");
    log(`a web page from ${host}: stopping that host for this run`);
    return null;
  }
  if (text) return body;
  try {
    return JSON.parse(body);
  } catch {
    return null;
  }
}

async function fetchAll() {
  mkdirSync(DIR, { recursive: true });
  if (!have("ofr-fsi.csv")) {
    const t = await get(FSI_URL, { text: true });
    if (t) save("ofr-fsi.csv", t);
    log("OFR FSI", t ? `${t.length} bytes` : "not read");
  }
  if (!have("bis-cbpol-M.csv")) {
    const t = await get(bisMonthlyUrl("1998-01"), { text: true });
    if (t) save("bis-cbpol-M.csv", t);
    log("BIS CBPOL monthly", t ? `${t.length} bytes` : "not read");
  }
  if (!have("cftc-disagg.json")) {
    const rows = [];
    for (let offset = 0; offset < 200_000; offset += 5000) {
      const page = await get(`${commodityCotUrl("2006-01-01")}&$offset=${offset}`, { gapMs: 2000 });
      if (!Array.isArray(page)) {
        rows.length = 0;
        break;
      }
      rows.push(...page);
      log("CFTC page", offset, page.length);
      if (page.length < 5000) break;
    }
    if (rows.length) save("cftc-disagg.json", rows);
  }
  for (const coin of ["BTC", "ETH"]) {
    const f = `deribit-funding-${coin}.json`;
    const kept = have(f) ? JSON.parse(readFileSync(DIR + f, "utf8")) : { windows: {} };
    const DAY = 86_400_000;
    // To END: on the runner there is no explosive cache, so the whole span comes from here; on this machine the windows
    // the explosive cache already holds (2023-03 on) are skipped.
    const explosive = fileURLToPath(new URL(`../data/cache/explosive/deribit-funding-${coin}.json`, import.meta.url));
    const stopAt = existsSync(explosive) ? Date.parse("2023-03-01T00:00:00Z") : Date.parse(`${END}T00:00:00Z`);
    for (let t = Date.parse("2019-04-01T00:00:00Z"); t < stopAt; t += 30 * DAY) {
      if (kept.windows[t]) continue;
      const j = await get(`https://www.deribit.com/api/v2/public/get_funding_rate_history?instrument_name=${coin}-PERPETUAL&start_timestamp=${t}&end_timestamp=${t + 30 * DAY}`, { gapMs: 1500 });
      if (!j) break;
      kept.windows[t] = (j.result ?? []).map((r) => [r.timestamp, r.interest_8h, r.index_price]);
      save(f, kept);
    }
    log("Deribit funding", coin, Object.keys(kept.windows).length, "windows");
  }
  for (const id of BOARD_COIN_IDS) {
    const coin = id.replace(/-USD$/, "");
    const f = `coinbase-${safe(coin)}.json`;
    if (have(f)) continue;
    const candles = [];
    let end = Date.parse(`${END}T00:00:00Z`);
    for (let k = 0; k < 15; k++) {
      const start = end - 300 * 86_400_000;
      const j = await get(`https://api.exchange.coinbase.com/products/${encodeURIComponent(coin)}-USD/candles?granularity=86400&start=${new Date(start).toISOString()}&end=${new Date(end).toISOString()}`, { gapMs: 400 });
      if (!Array.isArray(j) || !j.length) break;
      candles.push(...j);
      end = start;
    }
    if (stopped.has("api.exchange.coinbase.com")) break;
    save(f, { coin, candles });
    log("Coinbase", coin, candles.length, "days");
  }
  for (const s of COUNTRY_FUNDS) {
    const f = `yahoo-1mo-${s}.json`;
    if (have(f)) continue;
    const j = await get(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(s)}?interval=1mo&range=max&includeAdjustedClose=true`, { gapMs: 1500 });
    if (!j) {
      if (stopped.has("query1.finance.yahoo.com")) break;
      continue;
    }
    save(f, j);
    log("Yahoo monthly", s);
  }
  // sig-19's prices: daily continuous front-month futures of the 24 CFTC markets the Commodities tab read before
  // 2026-12-07 (the entry's "24 markets the site reads").
  for (const c of COMMODITIES.filter((x) => x.cftc && !x.added)) {
    const f = `yahoo-1d-${safe(c.yahoo)}.json`;
    if (have(f)) continue;
    // range=max silently answers in monthly bars; explicit period1/period2 keeps daily bars.
    const j = await get(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(c.yahoo)}?interval=1d&period1=946684800&period2=${Math.floor(Date.parse(END) / 1000)}`, { gapMs: 1500 });
    if (j && j.chart?.result?.[0]?.meta?.dataGranularity !== "1d") {
      log("Yahoo daily", c.yahoo, "answered", j.chart?.result?.[0]?.meta?.dataGranularity, "- not saved");
      continue;
    }
    if (!j) {
      if (stopped.has("query1.finance.yahoo.com")) break;
      continue;
    }
    save(f, j);
    log("Yahoo daily", c.yahoo);
  }
  log("refused hosts this run:", stopped.size ? [...stopped.entries()].map(([h, s]) => `${h} ${s}`).join(", ") : "none");
}

// ------------------------------------------------------------------ load into the store (runner)

/** OFR FSI CSV rows: [day, value] (the "OFR FSI" column). */
export function parseFsiCsv(text) {
  const lines = text.trim().split(/\r?\n/);
  const head = lines[0].split(",").map((x) => x.trim().replace(/"/g, ""));
  const di = head.findIndex((h) => /date/i.test(h));
  const vi = head.findIndex((h) => /^ofr fsi$/i.test(h));
  const out = [];
  for (const l of lines.slice(1)) {
    const c = l.split(",");
    const v = Number(c[vi]);
    if (c[di] && Number.isFinite(v)) out.push([c[di].trim().slice(0, 10), v]);
  }
  return out.sort((a, b) => (a[0] < b[0] ? -1 : 1));
}

/** BIS WS_CBPOL monthly CSV (dataonly): { area: [[YYYY-MM, rate]] }. */
export function parseBisMonthly(text) {
  const lines = text.trim().split(/\r?\n/);
  const head = lines[0].split(",").map((x) => x.trim().replace(/"/g, ""));
  const ia = head.indexOf("REF_AREA"), it = head.indexOf("TIME_PERIOD"), iv = head.indexOf("OBS_VALUE");
  const out = {};
  for (const l of lines.slice(1)) {
    const c = l.split(",").map((x) => x.trim().replace(/"/g, ""));
    const v = Number(c[iv]);
    if (!c[ia] || !c[it] || !Number.isFinite(v)) continue;
    (out[c[ia]] ??= []).push([c[it].slice(0, 7), v]);
  }
  for (const k of Object.keys(out)) out[k].sort((a, b) => (a[0] < b[0] ? -1 : 1));
  return out;
}

async function loadAll() {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not set: the load step writes to the database");
  const { getSql } = await import("../src/lib/db.ts");
  const { ensureSeries, recordReadings } = await import("../src/lib/store/pit.server.ts");
  const sql = await getSql();
  await ensureSeries(sql, STORE_SERIES);
  const fetchedAt = new Date().toISOString();
  const lag = (days) => ({ basis: "lag-rule", knownAt: (r) => lagRuleKnownAt(r.periodEnd ?? r.periodStart, days) });
  let n = 0;
  if (have("ofr-fsi.csv")) n += await recordReadings(sql, { seriesId: "ofr:fsi:level-1d", readerId: "backfill/ofr" }, parseFsiCsv(readFileSync(DIR + "ofr-fsi.csv", "utf8")).map(([d, v]) => ({ periodStart: d, value: v })), fetchedAt, lag(1));
  if (have("bis-cbpol-M.csv")) {
    const by = parseBisMonthly(readFileSync(DIR + "bis-cbpol-M.csv", "utf8"));
    for (const area of [...FX_CURRENCIES.map((c) => c.bis), "US"]) {
      // A month's value is dated its last day; known a week after (the file's weekly update).
      const rows = (by[area] ?? []).map(([m, v]) => {
        const end = new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0)).toISOString().slice(0, 10);
        return { periodStart: end, periodEnd: end, value: v };
      });
      n += await recordReadings(sql, { seriesId: `bis:${area}:policy-rate-1d`, readerId: "backfill/bis" }, rows, fetchedAt, lag(7));
    }
  }
  if (have("cftc-disagg.json")) {
    const rows = JSON.parse(readFileSync(DIR + "cftc-disagg.json", "utf8"));
    const by = new Map();
    for (const r of rows) {
      const code = String(r.cftc_contract_market_code ?? "").trim();
      const d = String(r.report_date_as_yyyy_mm_dd ?? "").slice(0, 10);
      if (!code || !d) continue;
      const net = Number(r.prod_merc_positions_long) - Number(r.prod_merc_positions_short);
      const oi = Number(r.open_interest_all);
      (by.get(code) ?? by.set(code, []).get(code)).push({ d, net, oi });
    }
    for (const [code, list] of by) {
      // Released Friday 15:30 ET after the Tuesday report date: 3 days and 20:30 UTC after it (lag 4 days by the rule).
      n += await recordReadings(sql, { seriesId: cftcSeries(code, "prod-net"), readerId: "backfill/cftc" }, list.filter((x) => Number.isFinite(x.net)).map((x) => ({ periodStart: x.d, value: x.net })), fetchedAt, lag(4));
      n += await recordReadings(sql, { seriesId: cftcSeries(code, "open-interest"), readerId: "backfill/cftc" }, list.filter((x) => Number.isFinite(x.oi)).map((x) => ({ periodStart: x.d, value: x.oi })), fetchedAt, lag(4));
    }
  }
  for (const coin of ["BTC", "ETH"]) {
    const rows = [];
    for (const f of [`${DIR}deribit-funding-${coin}.json`, fileURLToPath(new URL(`../data/cache/explosive/deribit-funding-${coin}.json`, import.meta.url))]) {
      if (!existsSync(f)) continue;
      for (const w of Object.values(JSON.parse(readFileSync(f, "utf8")).windows ?? {})) for (const r of w) if (Number.isFinite(r[0]) && Number.isFinite(r[1])) rows.push([r[0], r[1]]);
    }
    const { dailyFunding } = await import("../src/lib/store/features.ts");
    const days = dailyFunding(rows).filter(([d]) => d < END);
    n += await recordReadings(sql, { seriesId: `deribit:${coin}-PERPETUAL:funding-8h-1d`, readerId: "backfill/deribit" }, days.map(([d, v]) => ({ periodStart: d, value: v })), fetchedAt, lag(1));
  }
  for (const s of COUNTRY_FUNDS) {
    if (!have(`yahoo-1mo-${s}.json`)) continue;
    const r = JSON.parse(readFileSync(DIR + `yahoo-1mo-${s}.json`, "utf8")).chart?.result?.[0];
    const adj = r?.indicators?.adjclose?.[0]?.adjclose ?? [];
    // A monthly bar is dated the month's first day; its close is the month-end close: dated the month's last day.
    const rows = (r?.timestamp ?? []).map((t, i) => {
      const d = new Date(t * 1000);
      const end = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).toISOString().slice(0, 10);
      return { periodStart: end, value: adj[i] };
    }).filter((x) => Number.isFinite(x.value) && x.value > 0 && x.periodStart < END);
    n += await recordReadings(sql, { seriesId: `yahoo:${s}:close-1d`, readerId: "backfill/yahoo" }, rows, fetchedAt, lag(0));
  }
  for (const id of BOARD_COIN_IDS) {
    const coin = id.replace(/-USD$/, "");
    if (!have(`coinbase-${safe(coin)}.json`)) continue;
    const { candles } = JSON.parse(readFileSync(DIR + `coinbase-${safe(coin)}.json`, "utf8"));
    const rows = candles.map((c) => ({ periodStart: new Date(c[0] * 1000).toISOString().slice(0, 10), value: Number(c[4]) })).filter((x) => x.value > 0 && x.periodStart < END);
    n += await recordReadings(sql, { seriesId: `yahoo:${coin}-USD:close-1d`, readerId: "backfill/coinbase" }, rows.slice(-400), fetchedAt, lag(1));
  }
  log(`loaded ${n} observation rows`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const cmd = process.argv[2];
  if (cmd === "fetch") await fetchAll();
  else if (cmd === "load") await loadAll();
  else console.log("usage: jobs-backfill-store.mjs fetch|load");
}
