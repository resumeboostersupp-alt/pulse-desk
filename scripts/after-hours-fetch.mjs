// Download step of the after-hours history test (research/register.json 2026-12-07-after-hours-to-open-history).
// Reads Yahoo's chart feed one stock at a time (hourly bars with the extended sessions, range 730d; daily bars, range
// 2y), at most one request every 1.2 seconds, and keeps a compact copy under data/cache/after-hours/. A 401, 403,
// 418, 429, 451 or a web page stops the download for the day; no other client or host is tried. Rerunning skips stocks
// already stored. Computes nothing.
//
//   node --experimental-strip-types scripts/after-hours-fetch.mjs
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { historyStocks } from "./after-hours-universe.mjs";

const at = (p) => fileURLToPath(new URL(p, import.meta.url));
const DIR = at("../data/cache/after-hours/");
const HOST = "query1.finance.yahoo.com";
const UA = "Mozilla/5.0 (compatible; PulseDesk/1.0)";
const GAP_MS = 1200;
const REFUSED = new Set([401, 403, 418, 429, 451]);
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Only what the test reads: times (s) and open/close/volume, nulls kept. */
function compact(json) {
  const r = json?.chart?.result?.[0];
  if (!r || !Array.isArray(r.timestamp)) return null;
  const q = r.indicators?.quote?.[0] ?? {};
  return { t: r.timestamp, o: q.open ?? [], c: q.close ?? [], v: q.volume ?? [], tz: r.meta?.exchangeTimezoneName ?? null, type: r.meta?.instrumentType ?? null };
}

let last = 0;
async function get(url) {
  const wait = last + GAP_MS - Date.now();
  if (wait > 0) await sleep(wait);
  last = Date.now();
  const res = await fetch(url, { headers: { Accept: "application/json", "User-Agent": UA }, signal: AbortSignal.timeout(30000) });
  const type = res.headers.get("content-type") ?? "";
  if (REFUSED.has(res.status) || /text\/html/i.test(type)) {
    await res.body?.cancel().catch(() => undefined);
    return { refused: `${HOST} answered ${res.status}${/text\/html/i.test(type) ? " with a web page" : ""}` };
  }
  if (res.status !== 200) {
    await res.body?.cancel().catch(() => undefined);
    return { failed: res.status };
  }
  return { json: await res.json() };
}

async function main() {
  mkdirSync(DIR, { recursive: true });
  const stocks = historyStocks();
  log(`stocks: ${stocks.length}`);
  const status = existsSync(`${DIR}status.json`) ? JSON.parse(readFileSync(`${DIR}status.json`, "utf8")) : { failed: {}, refusedAt: null };
  if (status.refusedAt && Date.now() - Date.parse(status.refusedAt) < 86400_000) {
    log(`refused at ${status.refusedAt} (${status.refusal}); not reading for a day`);
    return;
  }
  let done = 0;
  for (const s of stocks) {
    const file = `${DIR}${s.replace(/[^A-Z0-9.-]/g, "_")}.json`;
    if (existsSync(file)) {
      done++;
      continue;
    }
    const enc = encodeURIComponent(s.replace(/\./g, "-"));
    const out = {};
    for (const [k, q] of [["h", "range=730d&interval=1h&includePrePost=true"], ["d", "range=2y&interval=1d"]]) {
      const r = await get(`https://${HOST}/v8/finance/chart/${enc}?${q}`);
      if (r.refused) {
        status.refusedAt = new Date().toISOString();
        status.refusal = `${r.refused} for ${s}`;
        writeFileSync(`${DIR}status.json`, JSON.stringify(status));
        log(`STOP: ${status.refusal}`);
        return;
      }
      out[k] = r.json ? compact(r.json) : null;
      if (!r.json) status.failed[s] = r.failed;
    }
    writeFileSync(file, JSON.stringify({ symbol: s, at: new Date().toISOString(), ...out }));
    done++;
    if (done % 25 === 0) {
      log(`${done} / ${stocks.length}`);
      writeFileSync(`${DIR}status.json`, JSON.stringify(status));
    }
  }
  writeFileSync(`${DIR}status.json`, JSON.stringify({ ...status, finishedAt: new Date().toISOString() }));
  log(`done: ${done} / ${stocks.length}, failed ${Object.keys(status.failed).length}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
