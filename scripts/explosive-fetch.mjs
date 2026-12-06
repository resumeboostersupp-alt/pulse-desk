// Reads the history the 2026-12-06 explosive-moves history tests need (register entries
// 2026-12-06-explosive-h1-days-to-cover and 2026-12-06-explosive-h8-crypto-flush-history) into data/cache/explosive/.
// No outcome is computed here.
//
//   node --experimental-strip-types scripts/explosive-fetch.mjs finra    # FINRA short interest, 2021-06 to 2026-11
//   node --experimental-strip-types scripts/explosive-fetch.mjs crypto   # Kraken open interest + Deribit funding
//
// One host at a time, one request every 1.5 s, the house User-Agent. A 403, 418, 429 or 451, or a web page sent where
// data was asked for, writes data/cache/explosive/REFUSED-<host>.json and stops every read of that host for a day; no
// retry, no other host, no other client. A stored answer is never asked for again.
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseAnswer, normSymbol } from "../src/lib/short-interest.ts";
import { sessionOnOrBefore, previousSession } from "../src/lib/nyse-calendar.ts";

const at = (p) => fileURLToPath(new URL(p, import.meta.url));
const CACHE = at("../data/cache/");
const DIR = `${CACHE}explosive/`;
const FINRA_DIR = `${DIR}finra/`;
const UA = "PulseDesk/1.0 (personal research)";
const GAP_MS = 1500;
const REFUSED = new Set([403, 418, 429, 451]);
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
mkdirSync(FINRA_DIR, { recursive: true });

class Refused extends Error {}

function refusedRecently(host) {
  const f = `${DIR}REFUSED-${host}.json`;
  if (!existsSync(f)) return null;
  const r = JSON.parse(readFileSync(f, "utf8"));
  return Date.now() - Date.parse(r.at) < 24 * 3600_000 ? r : null;
}

async function ask(host, url, init = {}) {
  const res = await fetch(url, { ...init, headers: { "User-Agent": UA, ...(init.headers ?? {}) }, signal: AbortSignal.timeout(60_000) });
  const type = res.headers.get("content-type") ?? "";
  if (REFUSED.has(res.status) || /text\/html/i.test(type)) {
    await res.body?.cancel().catch(() => undefined);
    const why = `${host} answered ${res.status}${/text\/html/i.test(type) ? " with a web page" : ""}`;
    writeFileSync(`${DIR}REFUSED-${host}.json`, JSON.stringify({ at: new Date().toISOString(), why, url }));
    throw new Refused(why);
  }
  return res;
}

// ------------------------------------------------------------------ FINRA

const FINRA_HOST = "api.finra.org";
const FINRA_URL = `https://${FINRA_HOST}/data/group/otcMarket/name/consolidatedShortInterest`;
const FIELDS = ["symbolCode", "settlementDate", "currentShortPositionQuantity", "previousShortPositionQuantity", "averageDailyVolumeQuantity", "daysToCoverQuantity"];

function cachedSymbols() {
  return readdirSync(CACHE)
    .filter((f) => f.startsWith("cheap-stocks-yahoo-") && f.endsWith(".json"))
    .map((f) => f.slice("cheap-stocks-yahoo-".length, -5).toUpperCase());
}

/** Candidate settlement dates: the session on or before the 15th and on or before the month's last day. */
function candidates(from, to) {
  const out = [];
  let [y, m] = from.split("-").map(Number);
  for (;;) {
    const mm = String(m).padStart(2, "0");
    const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
    for (const anchor of [`${y}-${mm}-15`, `${y}-${mm}-${last}`]) {
      const d = sessionOnOrBefore(anchor);
      if (d >= from && d <= to) out.push(d);
    }
    if (`${y}-${mm}` >= to.slice(0, 7)) break;
    m++;
    if (m > 12) {
      m = 1;
      y++;
    }
  }
  return out;
}

async function finraPage(date, offset, symbols) {
  const body = { limit: 5000, offset, fields: FIELDS, compareFilters: [{ compareType: "EQUAL", fieldName: "settlementDate", fieldValue: date }] };
  if (symbols) body.domainFilters = [{ fieldName: "symbolCode", values: symbols }];
  const res = await ask(FINRA_HOST, FINRA_URL, { method: "POST", headers: { Accept: "text/plain", "Content-Type": "application/json" }, body: JSON.stringify(body) });
  if (res.status === 204) return { rows: [], total: 0, status: 204 };
  const text = await res.text();
  if (res.status !== 200) return { rows: null, total: null, status: res.status, text: text.slice(0, 200) };
  if (/^\s*<(!doctype|html)/i.test(text)) {
    writeFileSync(`${DIR}REFUSED-${FINRA_HOST}.json`, JSON.stringify({ at: new Date().toISOString(), why: "web page" }));
    throw new Refused(`${FINRA_HOST} sent a web page`);
  }
  const rows = parseAnswer(res.headers.get("content-type") ?? "", text);
  return { rows, total: Number(res.headers.get("record-total") ?? NaN), status: 200, lines: text.split("\n").filter((l) => l.trim()).length - 1 };
}

async function fetchFinra() {
  if (refusedRecently(FINRA_HOST)) return log("FINRA refused within the day; not asked");
  const syms = cachedSymbols();
  // FINRA spells class shares with a dot.
  const filter = [...new Set(syms.flatMap((s) => (s.includes("-") ? [s.replace(/-/g, ".")] : [s])))];
  let useFilter = true;
  const dates = candidates("2021-06-01", "2026-11-14");
  log(`FINRA: ${dates.length} candidate dates, ${filter.length} symbols in the filter`);
  let requests = 0;
  for (const first of dates) {
    const file = `${FINRA_DIR}${first}.json`;
    if (existsSync(file)) continue;
    // A holiday-shifted settlement date: try the date, then up to two sessions before.
    let tryDate = first;
    let stored = false;
    for (let k = 0; k < 3 && !stored; k++, tryDate = previousSession(tryDate)) {
      if (existsSync(`${FINRA_DIR}${tryDate}.json`)) {
        stored = true;
        break;
      }
      const rows = [];
      let offset = 0;
      let total = null;
      for (;;) {
        if (requests) await sleep(GAP_MS);
        requests++;
        const page = await finraPage(tryDate, offset, useFilter ? filter : null);
        if (page.rows == null) {
          if (useFilter && page.status === 400) {
            log(`FINRA ${page.status} with the symbol filter (${page.text}); paging whole from here`);
            useFilter = false;
            continue;
          }
          log(`FINRA ${tryDate}: status ${page.status}, left for a later run`);
          total = -1;
          break;
        }
        rows.push(...page.rows);
        total = page.total;
        offset += page.lines ?? page.rows.length;
        if ((page.lines ?? page.rows.length) < 5000) break;
      }
      if (total === -1) break;
      if (rows.length) {
        const keep = {};
        const want = new Set(syms);
        for (const r of rows) {
          const s = normSymbol(r.symbol);
          if (!want.has(s)) continue;
          keep[s] = [r.short, r.previous, r.adv, r.daysToCover];
        }
        writeFileSync(`${FINRA_DIR}${tryDate}.json`, JSON.stringify({ date: tryDate, total, read: rows.length, kept: Object.keys(keep).length, filter: useFilter, rows: keep }));
        log(`FINRA ${tryDate}: ${rows.length} rows, ${Object.keys(keep).length} kept (${requests} requests so far)`);
        stored = true;
      } else log(`FINRA ${tryDate}: none`);
    }
  }
  log(`FINRA done, ${requests} requests`);
}

// ------------------------------------------------------------------ crypto

const KRAKEN_HOST = "futures.kraken.com";
const DERIBIT_HOST = "www.deribit.com";
const COINS = [["BTC", "PF_XBTUSD", "BTC-PERPETUAL"], ["ETH", "PF_ETHUSD", "ETH-PERPETUAL"]];
const END = Date.parse("2026-12-06T00:00:00Z");

async function fetchCrypto() {
  if (!refusedRecently(KRAKEN_HOST)) {
    for (const [coin, kr] of COINS) {
      const f = `${DIR}kraken-oi-${coin}.json`;
      if (existsSync(f)) continue;
      const res = await ask(KRAKEN_HOST, `https://${KRAKEN_HOST}/api/charts/v1/analytics/${kr}/open-interest?since=1672531200&interval=86400`, { headers: { Accept: "application/json" } });
      if (res.ok) {
        writeFileSync(f, await res.text());
        log(`Kraken ${kr} open interest cached`);
      } else log(`Kraken ${kr}: status ${res.status}`);
      await sleep(GAP_MS);
    }
  } else log("Kraken refused within the day; not asked");
  if (refusedRecently(DERIBIT_HOST)) return log("Deribit refused within the day; not asked");
  const WINDOW = 30 * 86400_000;
  for (const [coin, , inst] of COINS) {
    const f = `${DIR}deribit-funding-${coin}.json`;
    const have = existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : { windows: {} };
    for (let s = Date.parse("2023-03-01T00:00:00Z"); s < END; s += WINDOW) {
      const key = String(s);
      if (have.windows[key]) continue;
      const e = Math.min(s + WINDOW, END);
      const res = await ask(DERIBIT_HOST, `https://${DERIBIT_HOST}/api/v2/public/get_funding_rate_history?instrument_name=${inst}&start_timestamp=${s}&end_timestamp=${e}`, { headers: { Accept: "application/json" } });
      if (!res.ok) {
        log(`Deribit ${inst} ${new Date(s).toISOString().slice(0, 10)}: status ${res.status}`);
        await res.body?.cancel().catch(() => undefined);
      } else {
        const j = await res.json();
        const rows = (j.result ?? []).map((r) => [r.timestamp, r.interest_8h, r.index_price]);
        have.windows[key] = rows;
        writeFileSync(f, JSON.stringify(have));
        log(`Deribit ${inst} ${new Date(s).toISOString().slice(0, 10)}: ${rows.length} hours`);
      }
      await sleep(GAP_MS);
    }
  }
}

const what = process.argv[2];
try {
  if (what === "finra") await fetchFinra();
  else if (what === "crypto") await fetchCrypto();
  else console.log("usage: explosive-fetch.mjs finra|crypto");
} catch (e) {
  if (e instanceof Refused) log(`stopped: ${e.message}; no further reads of that host for a day`);
  else throw e;
}
