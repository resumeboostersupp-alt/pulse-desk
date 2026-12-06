// Downloads the inputs of register entry 2026-12-07-crypto-drivers-history into data/cache/crypto-drivers/ (once;
// a file already there is not asked for again). Computes nothing. One reader per host, requests one after another;
// a 403, 418, 429 or 451 or a web page stops that host for the run (no retry, no other host).
//
//   node --experimental-strip-types scripts/crypto-drivers-fetch.mjs
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { BOARD_COIN_IDS } from "../src/lib/market-lists.ts";
import { LLAMA_CHAIN, LLAMA_PROTOCOL, llamaUrls } from "../src/lib/crypto-drivers.ts";

const DIR = fileURLToPath(new URL("../data/cache/crypto-drivers/", import.meta.url));
mkdirSync(DIR, { recursive: true });
const UA = "pulse-desk research (personal, non-commercial)";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const stopped = new Map();

async function get(url, gapMs) {
  const host = new URL(url).host;
  if (stopped.has(host)) return null;
  await sleep(gapMs);
  let res;
  try {
    res = await fetch(url, { headers: { "User-Agent": UA, Accept: "application/json" }, signal: AbortSignal.timeout(60_000) });
  } catch (e) {
    log("failed", url, String(e).slice(0, 80));
    return null;
  }
  if ([403, 418, 429, 451].includes(res.status)) {
    stopped.set(host, res.status);
    log(`REFUSED ${res.status} by ${host}: stopping that host for this run`);
    return null;
  }
  if (res.status !== 200) {
    log("status", res.status, url);
    return null;
  }
  const text = await res.text();
  if (/^\s*</.test(text)) {
    stopped.set(host, "page");
    log(`a web page from ${host}: stopping that host for this run`);
    return null;
  }
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

const save = (name, json) => writeFileSync(DIR + name, JSON.stringify(json));
const have = (name) => existsSync(DIR + name);
const safe = (s) => s.replace(/[^A-Za-z0-9._-]/g, "_");

// Coinbase daily candles, paged back 300 days a request until an empty page.
const END = Date.parse("2026-12-06T00:00:00Z");
for (const id of BOARD_COIN_IDS) {
  const coin = id.replace(/-USD$/, "");
  const f = `coinbase-${safe(coin)}.json`;
  if (have(f)) continue;
  const rows = [];
  let end = END;
  for (let page = 0; page < 20; page++) {
    const start = end - 300 * 86400_000;
    const j = await get(`https://api.exchange.coinbase.com/products/${encodeURIComponent(coin)}-USD/candles?granularity=86400&start=${new Date(start).toISOString()}&end=${new Date(end - 1000).toISOString()}`, 400);
    if (!Array.isArray(j) || !j.length) break;
    rows.push(...j);
    end = start;
  }
  if (stopped.has("api.exchange.coinbase.com")) break;
  save(f, { source: "api.exchange.coinbase.com candles granularity=86400", columns: ["time_s", "low", "high", "open", "close", "volume"], candles: rows });
  log(coin, rows.length, "days");
}

const one = async (name, url, gap = 1200) => {
  if (have(name)) return;
  const j = await get(url, gap);
  if (j != null) {
    save(name, j);
    log("saved", name);
  }
};

await one("fng.json", "https://api.alternative.me/fng/?limit=0");
await one("stables-all.json", llamaUrls.stables);
for (const [coin, chain] of Object.entries(LLAMA_CHAIN)) {
  await one(`llama-tvl-${safe(coin)}.json`, llamaUrls.chainTvl(chain));
  await one(`llama-fees-${safe(coin)}.json`, llamaUrls.chainFees(chain));
}
for (const [coin, slug] of Object.entries(LLAMA_PROTOCOL)) await one(`llama-fees-${safe(coin)}.json`, llamaUrls.protocolFees(slug));
for (const [name, sym] of [["dxy", "DX-Y.NYB"], ["tnx", "^TNX"], ["ixic", "^IXIC"]]) await one(`yahoo-${name}.json`, `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?interval=1d&range=10y`, 1500);
log("done; refusals:", JSON.stringify([...stopped]));
