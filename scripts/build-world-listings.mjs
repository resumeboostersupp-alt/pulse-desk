// Builds src/lib/world-listings-data.ts: the largest listings of the world exchanges the board carries, each from the
// exchange's (or its index provider's) own free list, each priced live once on Yahoo before it is kept.
//
// Run: node scripts/build-world-listings.mjs <cache-dir> [--day YYYY-MM-DD] [--holidays-only]
// --holidays-only reads only the three holiday calendars (no exchange list, no Yahoo) and writes only
// src/lib/world-holidays-data.ts (lists1, 2026-12-20: the Mumbai list ran out on 2026-12-31).
// Every source file is read once into <cache-dir> (one request per host, one host at a time, in the order below) and
// reused from there on a re-run, so a re-run asks only Yahoo again. Downloaded files are data: nothing in them runs.
//
// RULES (owner 2026-12-07: "add more stocks and assets"):
//   - one reader per host and one request at a time; Yahoo is asked 20 symbols a request with a pause between;
//   - a 403, 418, 429 or 451, or a page in place of data, stops that source for good (it is recorded, nothing else is
//     tried for it); a refused Yahoo stops the whole build and nothing is written;
//   - a listing is kept only when Yahoo priced it in the expected currency on the expected exchange clock, with a trade
//     within the last ten days; anything else is left out and counted.
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { readSheet } from "./lib-xlsx.mjs";
import { mergeHolidayLists, parseHolidayFile, twseYearDays } from "./holiday-lists.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = join(HERE, "..", "src", "lib", "world-listings-data.ts");
const HOLIDAYS_OUT = join(HERE, "..", "src", "lib", "world-holidays-data.ts");
const UA = "Mozilla/5.0 (compatible; PulseDesk/1.0)";
const REFUSED = new Set([403, 418, 429, 451]);
const cache = process.argv[2];
if (!cache) {
  console.error("usage: node scripts/build-world-listings.mjs <cache-dir> [--day YYYY-MM-DD]");
  process.exit(2);
}
mkdirSync(cache, { recursive: true });
const dayArg = process.argv.indexOf("--day");
const DAY = dayArg > 0 ? process.argv[dayArg + 1] : new Date().toISOString().slice(0, 10);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** The sources, in reading order. `file` is the name in the cache dir. */
const SOURCES = {
  lse: { file: "lse-instruments.xlsx", url: "https://docs.londonstockexchange.com/reports/instruments/Instrument%20list.xlsx" },
  xetra: { file: "xetra-instruments.csv", url: "https://www.cashmarket.deutsche-boerse.com/resource/blob/1528/7b2bfdb260469cf3157e8564ac4ee07d/data/t7-xetr-allTradableInstruments.csv" },
  six: { file: "six-issuers.csv", url: "https://www.six-group.com/sheldon/equity_issuers/v1/equity_issuers.csv" },
  jpx: { file: "jpx-listed.xlsx", url: "https://www.jpx.co.jp/english/markets/statistics-equities/misc/tvdivq0000001vg2-att/data_e.xlsx" },
  hkex: { file: "hkex-securities.xlsx", url: "https://www.hkex.com.hk/eng/services/trading/securities/securitieslists/ListOfSecurities.xlsx" },
  hkHolidays: { file: "hk-holidays.json", url: "https://www.1823.gov.hk/common/ical/en.json" },
  twseDay: { file: "twse-day.json", url: "https://openapi.twse.com.tw/v1/exchangeReport/STOCK_DAY_ALL" },
  twseCompanies: { file: "twse-companies.json", url: "https://openapi.twse.com.tw/v1/opendata/t187ap03_L" },
  twseHolidays: { file: "twse-holidays.json", url: "https://openapi.twse.com.tw/v1/holidaySchedule/holidaySchedule" },
  // fresh1 (2026-12-21): TWSE's own page for one year's schedule. The open API lists only the newest year (from
  // 2026-12-07 it held 2027 alone, so Taipei's December 2026 holidays were not known); this page names the year.
  twseHolidaysYear: { file: "twse-holidays-year.json", url: `https://www.twse.com.tw/rwd/zh/holidaySchedule/holidaySchedule?date=${DAY.slice(0, 4)}0101&response=json` },
  asx: { file: "asx-companies.csv", url: "https://www.asx.com.au/asx/research/ASXListedCompanies.csv" },
  tmx: { file: "tmx-issuers.xlsx", url: "https://www.tsx.com/resource/en/571" },
  nifty: { file: "nse-nifty100.csv", url: "https://www.niftyindices.com/IndexConstituent/ind_nifty100list.csv" },
  nseHolidays: { file: "nse-holidays.json", url: "https://www.nseindia.com/api/holiday-master?type=trading" },
  b3: { file: "b3-ibov.json", url: `https://sistemaswebb3-listados.b3.com.br/indexProxy/indexCall/GetPortfolioDay/${Buffer.from(JSON.stringify({ language: "en-us", pageNumber: 1, pageSize: 120, index: "IBOV", segment: "1" })).toString("base64")}` },
};
/** Sources that could not be read: a refusal or a page in place of data. */
const SOURCE_REFUSED = {};
/** Exchanges whose official list was refused when this was built (recorded, never retried from here). */
const EXCHANGES_REFUSED = {
  KS: "Seoul: the Korea Exchange's data service (data.krx.co.kr) answered 403 on 2026-12-07; no other host was tried.",
  PA: "Paris: Euronext's index-composition service (live.euronext.com) answered with an encrypted body in place of data on 2026-12-07 (an anti-robot measure); no other host was tried.",
  AS: "Amsterdam: the same Euronext service as Paris; not read.",
};

async function source(key) {
  const s = SOURCES[key];
  const path = join(cache, s.file);
  if (existsSync(path)) return readFileSync(path);
  const host = new URL(s.url).host;
  const res = await fetch(s.url, { headers: { "User-Agent": UA }, redirect: "follow", signal: AbortSignal.timeout(90_000) });
  const type = res.headers.get("content-type") ?? "";
  if (REFUSED.has(res.status) || res.status !== 200 || (/text\/html/i.test(type) && !s.url.endsWith(".html"))) {
    await res.body?.cancel().catch(() => undefined);
    SOURCE_REFUSED[key] = `${host} answered ${res.status} ${type.split(";")[0]} on ${DAY}`;
    return null;
  }
  const buf = Buffer.from(await res.arrayBuffer());
  writeFileSync(path, buf);
  await sleep(1500);
  return buf;
}

const csvRows = (text, sep = ",") => {
  const out = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const cells = [];
    let cur = "";
    let quoted = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (quoted) {
        if (ch === '"' && line[i + 1] === '"') {
          cur += '"';
          i++;
        } else if (ch === '"') quoted = false;
        else cur += ch;
      } else if (ch === '"') quoted = true;
      else if (ch === sep) {
        cells.push(cur);
        cur = "";
      } else cur += ch;
    }
    cells.push(cur);
    out.push(cells);
  }
  return out;
};

/** "ASTRAZENECA PLC" -> "AstraZeneca PLC"-ish: words of four letters or more in capitals become Capitalised. */
export function tidyName(raw) {
  const s = String(raw ?? "").replace(/\s+/g, " ").trim();
  if (!s) return s;
  if (s !== s.toUpperCase()) return s;
  return s.split(" ").map((w) => (w.length <= 3 && !/^(THE|AND|FOR|OF)$/.test(w) ? (/^(THE|AND|FOR|OF)$/.test(w) ? w.toLowerCase() : w) : w.charAt(0) + w.slice(1).toLowerCase())).join(" ");
}

// ------------------------------------------------------------------ candidates per exchange

/** London: the FTSE 100, which the exchange's instrument list marks as market segment SET1. */
async function london() {
  const buf = await source("lse");
  if (!buf) return null;
  const rows = readSheet(buf, "1.1 Shares");
  const head = rows.findIndex((r) => r[0] === "TIDM");
  const out = [];
  for (const r of rows.slice(head + 1)) {
    if (!r[0] || r[12] !== "SET1") continue;
    const tidm = String(r[0]).trim();
    const yahoo = `${tidm.replace(/\.$/, "").replace(/\./g, "-")}.L`;
    out.push({ yahoo, name: tidyName(r[1]), sector: String(r[5] ?? "").trim() });
  }
  return { rule: "the FTSE 100 (market segment SET1 in the London Stock Exchange's instrument list)", candidates: out, take: out.length, rankBy: "list" };
}

/** Frankfurt: the DAX and MDAX, which Xetra's list of tradable instruments marks by product group. */
async function frankfurt() {
  const buf = await source("xetra");
  if (!buf) return null;
  const rows = csvRows(buf.toString("utf8"), ";");
  const head = rows.findIndex((r) => r[0] === "Product Status");
  const col = (name) => rows[head].indexOf(name);
  const [gi, ti, ni, mi] = [col("Product Assignment Group Description"), col("Instrument Type"), col("Instrument"), col("Mnemonic")];
  const out = [];
  for (const r of rows.slice(head + 1)) {
    if (r[0] !== "Active" || r[ti] !== "CS" || !["DAX", "MDAX"].includes(r[gi])) continue;
    out.push({ yahoo: `${r[mi]}.DE`, name: tidyName(r[ni]), sector: r[gi] === "DAX" ? "DAX" : "MDAX" });
  }
  return { rule: "the DAX and MDAX (product groups in Deutsche Börse's list of instruments tradable on Xetra)", candidates: out, take: out.length, rankBy: "list" };
}

/** Zurich: Swiss companies (Swiss or Liechtenstein ISIN) on SIX's list of equity issuers, largest by a day's trading. */
async function zurich() {
  const buf = await source("six");
  if (!buf) return null;
  // SIX writes the file in Latin-1 ("Kühne + Nagel").
  const rows = csvRows(new TextDecoder("latin1").decode(buf), ";");
  const head = rows[0];
  const [ci, ii, si, pi] = ["Company", "ISIN", "Symbol", "Trading platform"].map((h) => head.indexOf(h));
  const out = [];
  for (const r of rows.slice(1)) if (/^(CH|LI)/.test(r[ii] ?? "") && r[pi] === "XSWX" && r[si]) out.push({ yahoo: `${r[si]}.SW`, name: tidyName(r[ci]), sector: "" });
  return { rule: "Swiss companies on SIX's list of equity issuers, the 40 with the most trading (in francs) on Yahoo's day read", candidates: out, take: 40, rankBy: "value" };
}

/** Tokyo: TOPIX Core30 and Large70, the size codes in JPX's list of listed issues. */
async function tokyo() {
  const buf = await source("jpx");
  if (!buf) return null;
  const rows = readSheet(buf, 0);
  const out = [];
  for (const r of rows.slice(1)) {
    if (!["TOPIX Core30", "TOPIX Large70"].includes(String(r[9] ?? "").trim())) continue;
    out.push({ yahoo: `${r[1]}.T`, name: String(r[2]).trim(), sector: String(r[5] ?? "").trim() });
  }
  return { rule: "the TOPIX Core30 and Large70 (size codes in JPX's list of TSE-listed issues)", candidates: out, take: out.length, rankBy: "list" };
}

/** Hong Kong: Main Board shares in HKD that HKEX lets be sold short (its designated larger names), largest by a day's trading. */
async function hongKong() {
  const buf = await source("hkex");
  if (!buf) return null;
  const rows = readSheet(buf, 0);
  const head = rows.findIndex((r) => r[0] === "Stock Code");
  const out = [];
  for (const r of rows.slice(head + 1)) {
    const code = Number(r[0]);
    if (r[2] !== "Equity" || r[3] !== "Equity Securities (Main Board)" || r[8] !== "Y" || r[16] !== "HKD" || !(code > 0 && code < 10000)) continue;
    out.push({ yahoo: `${String(code).padStart(4, "0")}.HK`, name: tidyName(r[1]), sector: "" });
  }
  return { rule: "Main Board shares in Hong Kong dollars that HKEX allows to be sold short, the 80 with the most trading on Yahoo's day read", candidates: out, take: 80, rankBy: "value" };
}

/** Taipei: TWSE-listed companies by market value (TWSE's shares in issue times its own closing price). */
async function taipei() {
  const [day, cos] = [await source("twseDay"), await source("twseCompanies")];
  if (!day || !cos) return null;
  const close = new Map(JSON.parse(day.toString("utf8")).map((r) => [r.Code, Number(r.ClosingPrice)]));
  const out = [];
  for (const c of JSON.parse(cos.toString("utf8"))) {
    const code = c["公司代號"];
    const shares = Number(c["已發行普通股數或TDR原股發行股數"]);
    const px = close.get(code);
    if (!/^\d{4}$/.test(code) || !(shares > 0) || !(px > 0)) continue;
    out.push({ yahoo: `${code}.TW`, name: String(c["英文簡稱"] || c["公司簡稱"]).trim(), sector: "", size: shares * px });
  }
  out.sort((a, b) => b.size - a.size);
  return { rule: "TWSE-listed companies, the 50 largest by market value (TWSE's shares in issue times its own closing price)", candidates: out.slice(0, 60), take: 50, rankBy: "list" };
}

/** Sydney: ASX-listed companies, largest by a day's trading. */
async function sydney() {
  const buf = await source("asx");
  if (!buf) return null;
  const rows = csvRows(buf.toString("utf8"));
  const head = rows.findIndex((r) => r[1] === "ASX code");
  const out = rows.slice(head + 1).filter((r) => /^[A-Z0-9]{3,4}$/.test(r[1] ?? "")).map((r) => ({ yahoo: `${r[1]}.AX`, name: tidyName(r[0]), sector: String(r[2] ?? "").trim() }));
  return { rule: "companies on the ASX's list of listed companies, the 80 with the most trading (in Australian dollars) on Yahoo's day read", candidates: out, take: 80, rankBy: "value" };
}

/** Toronto: TSX companies by market value (TMX's list of issuers), funds and trusts left out. */
async function toronto() {
  const buf = await source("tmx");
  if (!buf) return null;
  const rows = readSheet(buf, 0);
  const head = rows.findIndex((r) => r[0] === "Co_ID");
  const out = [];
  for (const r of rows.slice(head + 1)) {
    if (r[1] !== "TSX" || !r[3] || !(Number(r[4]) > 0) || /^(ETP|Closed-End Funds)$/.test(String(r[6] ?? ""))) continue;
    const root = String(r[3]).trim().replace(/\./g, "-");
    out.push({ yahoo: `${root}.TO`, alt: [`${root}-B.TO`, `${root}-A.TO`, `${root}-UN.TO`], name: tidyName(r[2]), sector: String(r[6] ?? "").trim(), size: Number(r[4]) });
  }
  out.sort((a, b) => b.size - a.size);
  return { rule: "TSX companies, the 100 largest by market value in TMX's list of issuers (funds and closed-end trusts left out)", candidates: out.slice(0, 110), take: 100, rankBy: "list" };
}

/** Mumbai: the Nifty 100 (NSE Indices' constituent file). */
async function mumbai() {
  const buf = await source("nifty");
  if (!buf) return null;
  const rows = csvRows(buf.toString("utf8"));
  const out = rows.slice(1).filter((r) => r[2]).map((r) => ({ yahoo: `${r[2].trim()}.NS`, name: r[0].trim(), sector: r[1].trim() }));
  return { rule: "the Nifty 100 (NSE Indices' constituent list), traded on the National Stock Exchange in Mumbai", candidates: out, take: out.length, rankBy: "list" };
}

/** São Paulo: the Ibovespa (B3's own portfolio of the day). */
async function saoPaulo() {
  const buf = await source("b3");
  if (!buf) return null;
  const json = JSON.parse(buf.toString("utf8"));
  const out = (json.results ?? []).map((r) => ({ yahoo: `${String(r.cod).trim()}.SA`, name: tidyName(String(r.asset).trim()), sector: "" }));
  return { rule: "the Ibovespa (B3's portfolio of the day)", candidates: out, take: out.length, rankBy: "list" };
}

// ------------------------------------------------------------------ the exchanges

/** Suffix, the reader, the currency Yahoo must answer in and the clock it must keep. */
const EXCHANGES = [
  { code: "L", read: london, currency: "GBp", tz: "Europe/London" },
  { code: "DE", read: frankfurt, currency: "EUR", tz: "Europe/Berlin" },
  { code: "SW", read: zurich, currency: "CHF", tz: "Europe/Zurich" },
  { code: "T", read: tokyo, currency: "JPY", tz: "Asia/Tokyo" },
  // HKEX's and B3's own names are short codes ("HKEX", "TELEF BRASIL"): those rows take Yahoo's company name.
  { code: "HK", read: hongKong, currency: "HKD", tz: "Asia/Hong_Kong", yahooName: true },
  { code: "TW", read: taipei, currency: "TWD", tz: "Asia/Taipei" },
  { code: "AX", read: sydney, currency: "AUD", tz: "Australia/Sydney" },
  { code: "TO", read: toronto, currency: "CAD", tz: "America/Toronto" },
  { code: "NS", read: mumbai, currency: "INR", tz: "Asia/Kolkata" },
  { code: "SA", read: saoPaulo, currency: "BRL", tz: "America/Sao_Paulo", yahooName: true },
];

// ------------------------------------------------------------------ Yahoo, one request at a time

let yahooRequests = 0;
class YahooRefused extends Error {}
async function spark(symbols) {
  const url = `https://query1.finance.yahoo.com/v7/finance/spark?symbols=${symbols.map(encodeURIComponent).join(",")}&range=1d&interval=1d`;
  yahooRequests++;
  const res = await fetch(url, { headers: { "User-Agent": UA, Accept: "application/json" }, signal: AbortSignal.timeout(20_000) });
  const type = res.headers.get("content-type") ?? "";
  if (REFUSED.has(res.status) || /text\/html/i.test(type)) throw new YahooRefused(`query1.finance.yahoo.com answered ${res.status} ${type}`);
  const out = new Map();
  if (res.status !== 200) {
    await res.body?.cancel().catch(() => undefined);
    return out;
  }
  const json = await res.json();
  for (const row of json?.spark?.result ?? []) {
    const m = row?.response?.[0]?.meta;
    if (row?.symbol && m) out.set(row.symbol, m);
  }
  await sleep(1200);
  return out;
}
async function priceAll(symbols) {
  const got = new Map();
  for (let i = 0; i < symbols.length; i += 20) for (const [k, v] of await spark(symbols.slice(i, i + 20))) got.set(k, v);
  return got;
}

const NOW = Date.now();
/** Why a Yahoo answer is not good enough to list, or null when it is. */
function whyNot(meta, ex) {
  if (!meta) return "no answer";
  const price = meta.regularMarketPrice;
  if (!(price > 0)) return "no price";
  if (meta.currency !== ex.currency) return `currency ${meta.currency ?? "none"}`;
  if (meta.exchangeTimezoneName !== ex.tz) return `clock ${meta.exchangeTimezoneName ?? "none"}`;
  const t = (meta.regularMarketTime ?? 0) * 1000;
  if (!(t > 0) || NOW - t > 10 * 86_400_000) return "no trade in ten days";
  return null;
}

/** The three calendars, merged into the kept lists (scripts/holiday-lists.mjs), written to world-holidays-data.ts. */
async function writeHolidays() {
  // ---------------------------------------------------------------- holiday lists from the official calendars
  const holidays = {};
  const hk = await source("hkHolidays");
  if (hk) {
    const ev = JSON.parse(hk.toString("utf8").replace(/^\uFEFF/, "")).vcalendar?.[0]?.vevent ?? [];
    const days = ev.map((e) => String(e.dtstart?.[0] ?? "")).filter((d) => /^\d{8}$/.test(d)).map((d) => `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6)}`).sort();
    holidays.HK = { source: "Hong Kong government general holidays (1823.gov.hk)", days, through: `${days.at(-1)?.slice(0, 4)}-12-31`, checked: DAY };
  }
  const tw = await source("twseHolidays");
  if (tw) {
    const rows = JSON.parse(tw.toString("utf8"));
    const iso = (roc) => `${Number(roc.slice(0, 3)) + 1911}-${roc.slice(3, 5)}-${roc.slice(5, 7)}`;
    // Rows naming a first or last trading day are sessions; every other row is a day without trading.
    let days = rows.filter((r) => !/(開始|最後)交易日/.test(r.Name)).map((r) => iso(String(r.Date))).sort();
    let year = days[0]?.slice(0, 4);
    // The open API moved on to next year: this year's rest comes from TWSE's own page for this year (same rule).
    if (year && year > DAY.slice(0, 4)) {
      const page = await source("twseHolidaysYear");
      const now = page ? twseYearDays(JSON.parse(page.toString("utf8")), DAY.slice(0, 4)) : null;
      if (now) {
        days = [...new Set([...now, ...days])].sort();
        year = DAY.slice(0, 4);
      }
    }
    const last = days.at(-1)?.slice(0, 4);
    holidays.TW = { source: "TWSE's holiday schedule (openapi.twse.com.tw, www.twse.com.tw)", days, from: `${year}-01-01`, through: `${last}-12-31`, checked: DAY };
  }
  const nse = await source("nseHolidays");
  if (nse) {
    const mon = { Jan: "01", Feb: "02", Mar: "03", Apr: "04", May: "05", Jun: "06", Jul: "07", Aug: "08", Sep: "09", Oct: "10", Nov: "11", Dec: "12" };
    const days = (JSON.parse(nse.toString("utf8")).CM ?? []).map((r) => {
      const [d, m, y] = String(r.tradingDate).split("-");
      return `${y}-${mon[m]}-${d.padStart(2, "0")}`;
    }).sort();
    const year = days[0]?.slice(0, 4);
    holidays.NS = { source: "NSE's trading holidays for the capital market (nseindia.com)", days, from: `${year}-01-01`, through: `${year}-12-31`, checked: DAY };
  }

  const kept = existsSync(HOLIDAYS_OUT) ? parseHolidayFile(readFileSync(HOLIDAYS_OUT, "utf8")) : {};
  const merged = mergeHolidayLists(kept, holidays);
  for (const [code, l] of Object.entries(merged)) console.log(`holidays ${code}: ${l.days.length} days, ${l.from ?? "(open)"} to ${l.through}${holidays[code] ? "" : " (kept: the calendar did not answer)"}`);
  writeFileSync(HOLIDAYS_OUT, `// Generated by \`node scripts/build-world-listings.mjs <cache-dir>\`. Do not edit by hand.
// Exchange holidays read from the official calendars, for the exchanges whose rules src/lib/world-exchanges.ts does not
// compute (Hong Kong, Taipei, Mumbai). Read ${DAY}; each read is merged into the kept list (scripts/holiday-lists.mjs),
// so a calendar that publishes one year at a time keeps the year before. Outside a list's years the holidays are not known.
// "checked" is the day the list's calendar last answered: a list ending soon with a recent check waits on its exchange.
export const WORLD_HOLIDAY_LISTS: Readonly<Record<string, { source: string; days: string[]; from?: string; through: string; checked?: string }>> = ${JSON.stringify(merged, null, 2)};
`);
  return merged;
}

async function main() {
  if (process.argv.includes("--holidays-only")) {
    await writeHolidays();
    if (Object.keys(SOURCE_REFUSED).length) console.log("not read:", JSON.stringify(SOURCE_REFUSED));
    return;
  }
  const listings = [];
  const notes = {};
  for (const ex of EXCHANGES) {
    let read;
    try {
      read = await ex.read();
    } catch (e) {
      notes[ex.code] = { rule: "", source: "", read: 0, priced: 0, kept: 0, left: { [`could not read: ${e.message}`]: 1 } };
      continue;
    }
    if (!read) {
      notes[ex.code] = { rule: "", source: "", read: 0, priced: 0, kept: 0, left: { refused: 1 } };
      continue;
    }
    const seen = new Set();
    const cands = read.candidates.filter((c) => (seen.has(c.yahoo) ? false : (seen.add(c.yahoo), true)));
    const metas = await priceAll(cands.map((c) => c.yahoo));
    // Toronto: a root ticker Yahoo does not carry is tried as its B, A or unit class.
    const missing = cands.filter((c) => c.alt && whyNot(metas.get(c.yahoo), ex));
    if (missing.length) {
      const alts = await priceAll(missing.flatMap((c) => c.alt));
      for (const c of missing) {
        const best = c.alt.map((s) => [s, alts.get(s)]).filter(([, m]) => !whyNot(m, ex)).sort((a, b) => b[1].regularMarketPrice * (b[1].regularMarketVolume ?? 0) - a[1].regularMarketPrice * (a[1].regularMarketVolume ?? 0))[0];
        if (best) {
          c.yahoo = best[0];
          metas.set(best[0], best[1]);
        }
      }
    }
    const left = {};
    const good = [];
    for (const c of cands) {
      const m = metas.get(c.yahoo);
      const why = whyNot(m, ex);
      if (why) {
        left[why] = (left[why] ?? 0) + 1;
        continue;
      }
      const yName = String(m.longName ?? m.shortName ?? "").replace(/\s+/g, " ").trim();
      good.push({ ...c, ...(ex.yahooName && yName ? { name: yName } : {}), value: m.regularMarketPrice * (m.regularMarketVolume ?? 0), price: m.regularMarketPrice, at: m.regularMarketTime * 1000 });
    }
    if (read.rankBy === "value") good.sort((a, b) => b.value - a.value);
    const kept = good.slice(0, read.take);
    for (const k of kept) listings.push([k.yahoo, k.name, ex.code, k.sector || ""]);
    notes[ex.code] = { rule: read.rule, read: cands.length, priced: good.length, kept: kept.length, left };
    console.log(ex.code, JSON.stringify(notes[ex.code]));
  }

  listings.sort((a, b) => a[2].localeCompare(b[2]) || a[0].localeCompare(b[0]));
  const byEx = Object.fromEntries(EXCHANGES.map((e) => [e.code, listings.filter((l) => l[2] === e.code).length]));
  const text = `// Generated by \`node scripts/build-world-listings.mjs <cache-dir>\`. Do not edit by hand.
// The largest listings of the world exchanges the board carries (owner 2026-12-07: "add more stocks and assets"), each
// list from the exchange's or its index provider's own free file, and each listing priced live on Yahoo once (in the
// exchange's currency, on its clock, with a trade in the last ten days) before it was kept. Display, search and single
// pages only: nothing scored, ranked or graded reads this file. Live prices are never stored here. Names are the
// list's own, except Hong Kong and São Paulo, whose lists give short codes: those take Yahoo's company name.
// Rows: [Yahoo symbol, name, exchange code (src/lib/world-exchanges.ts), sector or index group when the list gives one].
export const WORLD_LISTINGS_READ_AT = ${JSON.stringify(DAY)};
/** ${listings.length} listings: ${Object.entries(byEx).map(([k, v]) => `${v} ${k}`).join(", ")}. */
export const WORLD_LISTINGS: ReadonlyArray<readonly [yahoo: string, name: string, exchange: string, sector: string]> = [
${listings.map((l) => `  ${JSON.stringify(l)},`).join("\n")}
];
/** How each exchange's list was chosen and what the live check left out. */
export const WORLD_BUILD_NOTES: Readonly<Record<string, { rule: string; read: number; priced: number; kept: number; left: Record<string, number> }>> = ${JSON.stringify(notes, null, 2)};
/** Exchanges whose official list could not be read, and why. */
export const WORLD_REFUSED: Readonly<Record<string, string>> = ${JSON.stringify({ ...EXCHANGES_REFUSED, ...Object.fromEntries(Object.entries(SOURCE_REFUSED).map(([k, v]) => [`source:${k}`, v])) }, null, 2)};
/** Yahoo requests the build made. */
export const WORLD_BUILD_REQUESTS = ${yahooRequests};
`;
  writeFileSync(OUT, text);
  await writeHolidays();
  console.log(`wrote ${listings.length} listings (${yahooRequests} Yahoo requests) to ${OUT}`);
}

main().catch((e) => {
  console.error(e instanceof YahooRefused ? `STOPPED: ${e.message}; nothing written` : e);
  process.exit(1);
});
