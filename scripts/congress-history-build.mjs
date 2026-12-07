// Builds src/lib/congress-history-data.ts: the whole 2022-2026 House record (every text report's rows, buys AND
// sales, every asset; the scanned reports listed with their links) for the Politicians' trades tab. Reads only caches
// (no host is contacted): the House reports kept by scripts/congress-history-fetch.mjs under <cache>/congress/ and
// their parsed copies (written by scripts/backtest-congress-trades.mjs with the site's own parser), the
// congress-legislators files kept there, the cheap-stock study's daily closes and the exploder study's SPY series.
// The parser, matcher, seats and who-chose classifier are the site's own, imported. Run by hand, never by the site:
//
//   PULSE_CACHE=/path/to/data/cache/ node --max-old-space-size=4096 --experimental-strip-types scripts/congress-history-build.mjs
//
// Prices stored per row are closes that were already history when the row was built (the trade date, and the first
// session after the disclosure, for the stock and SPY); the page's "now" price is always the live feed.
import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseBars, parseCloses } from "../src/lib/exploder-forward.ts";
import { nextSession } from "../src/lib/nyse-calendar.ts";
import { parseHouseIndex, daysBetween } from "../src/lib/congress-trades.ts";
import { unzipEntry } from "../src/lib/zip-entry.ts";
import { legislatorsFrom, matchFiler, partyLetter, partyOn, seatsFrom } from "../src/lib/congress-committees.ts";
import { whoChose } from "../src/lib/congress-who.ts";
import { OWNER_CHAR, TYPE_CHAR, TX_CHAR, WHO_CHAR } from "../src/lib/congress-history.ts";

const YEARS = [2022, 2023, 2024, 2025, 2026];
const PARSER_VERSION = 1;
const at = (p) => fileURLToPath(new URL(p, import.meta.url));
const CACHE = process.env.PULSE_CACHE ?? at("../data/cache/");
const DIR = `${CACHE}congress/`;
const OUT = at("../src/lib/congress-history-data.ts");
const norm = (s) => String(s).trim().toUpperCase().replace(/[./ ]/g, "-");
const px = (x) => (x == null || !Number.isFinite(x) ? null : x >= 1 ? Math.round(x * 100) / 100 : Math.round(x * 1e4) / 1e4);

const legs = [
  ...legislatorsFrom(JSON.parse(readFileSync(`${DIR}legislators/legislators-current.json`, "utf8"))),
  ...legislatorsFrom(JSON.parse(readFileSync(`${DIR}legislators/legislators-historical.json`, "utf8"))),
];
const committees = JSON.parse(readFileSync(`${DIR}legislators/committees-current.json`, "utf8"));
const currentFile = `${DIR}legislators/committee-membership-current.json`;
const seatsBy = {
  117: seatsFrom(committees, JSON.parse(readFileSync(`${DIR}legislators/committee-membership-117.json`, "utf8")).membership),
  118: seatsFrom(committees, JSON.parse(readFileSync(`${DIR}legislators/committee-membership-118.json`, "utf8")).membership),
  119: seatsFrom(committees, JSON.parse(readFileSync(currentFile, "utf8"))),
};
const seatDays = { 117: "2022-06-30", 118: "2024-06-30", 119: statSync(currentFile).mtime.toISOString().slice(0, 10) };

const stockCache = new Map();
function series(ticker) {
  const sym = norm(ticker);
  if (stockCache.has(sym)) return stockCache.get(sym);
  const f = `${CACHE}cheap-stocks-yahoo-${sym}.json`;
  let s = null;
  if (existsSync(f)) {
    try {
      s = parseBars(JSON.parse(readFileSync(f, "utf8")));
      if (!s.days.length) s = null;
    } catch {
      s = null;
    }
  }
  stockCache.set(sym, s);
  return s;
}
const spy = parseCloses(JSON.parse(readFileSync(`${CACHE}exploder/yahoo-SPY.json`, "utf8")));
/** The collector's own rule (congress-trades.server.ts priceTrades): the last close on or before the day, within 7 days; or the first on or after. */
function closeOn(s, day, after = false) {
  if (!s || !day) return null;
  if (after) {
    const i = s.days.findIndex((d) => d >= day);
    return i >= 0 ? { day: s.days[i], close: s.closes[i] } : null;
  }
  let hit = null;
  for (let i = 0; i < s.days.length && s.days[i] <= day; i++) hit = { day: s.days[i], close: s.closes[i] };
  return hit && daysBetween(hit.day, day) <= 7 ? hit : null;
}

const filings = [];
const rows = [];
const members = {};
const dict = () => {
  const list = [];
  const idx = new Map();
  return { list, id: (s) => (idx.has(s) ? idx.get(s) : (idx.set(s, list.length), list.push(s), list.length - 1)) };
};
const assets = dict();
const amounts = dict();
const texts = dict();
const counts = { reports: 0, text: 0, scanned: 0, unreadable: 0, rows: 0 };
let from = "9999";
let to = "0000";
for (const year of YEARS) {
  const zipPath = `${DIR}index/${year}FD.zip`;
  if (!existsSync(zipPath)) throw new Error(`missing ${zipPath}: run scripts/congress-history-fetch.mjs first`);
  const txt = unzipEntry(new Uint8Array(readFileSync(zipPath)), `${year}FD.txt`);
  for (const f of parseHouseIndex(new TextDecoder("utf-8").decode(txt)).filter((x) => x.filingType === "P")) {
    const cached = `${DIR}parsed/${f.docId}.v${PARSER_VERSION}.json`;
    if (!existsSync(cached)) continue;
    const p = JSON.parse(readFileSync(cached, "utf8"));
    const leg = matchFiler({ last: f.last, first: f.first, stateDst: f.stateDst }, legs, f.filingDate);
    if (leg) members[leg.bioguide] = [leg.full, partyLetter(partyOn(leg, f.filingDate))];
    const status = p.status === "text" ? "t" : p.status === "scanned" ? "s" : "u";
    counts.reports++;
    counts[status === "t" ? "text" : status === "s" ? "scanned" : "unreadable"]++;
    const fi = filings.length;
    filings.push([f.docId, f.year, (p.name ?? `${f.first} ${f.last}`).replace(/^Hon\.\s*/, "").trim(), f.stateDst, f.filingDate, leg?.bioguide ?? null, status]);
    if (f.filingDate < from) from = f.filingDate;
    if (f.filingDate > to) to = f.filingDate;
    for (const r of p.rows ?? []) {
      const w = whoChose(r);
      let pt = null;
      let st = null;
      let pd = null;
      let sp = null;
      if (r.ticker && (r.assetType === "stock" || r.assetType === "option" || r.assetType === "fund")) {
        const s = series(r.ticker);
        pt = closeOn(s, r.txDate);
        st = pt ? closeOn(spy, pt.day) : null;
        pd = closeOn(s, nextSession(f.filingDate), true);
        sp = pd ? closeOn(spy, pd.day, true) : null;
      }
      rows.push([
        fi,
        r.n,
        OWNER_CHAR[r.owner] ?? "s",
        assets.id(r.asset),
        r.ticker ?? null,
        r.code ?? null,
        TYPE_CHAR[r.assetType] ?? "x",
        TX_CHAR[r.tx] ?? "e",
        r.txDate ?? null,
        amounts.id(r.amount ?? ""),
        r.description ? texts.id(r.description.slice(0, 220)) : -1,
        WHO_CHAR[w.who],
        w.why ? texts.id(w.why) : -1,
        px(pt?.close),
        st && pt && st.day === pt.day ? px(st.close) : null,
        px(pd?.close),
        pd?.day ?? null,
        sp && pd && sp.day === pd.day ? px(sp.close) : null,
      ]);
      counts.rows++;
    }
  }
}

const seats = {};
for (const [c, map] of Object.entries(seatsBy)) {
  seats[c] = {};
  for (const bio of Object.keys(members)) {
    const list = map.get(bio);
    if (list?.length) seats[c][bio] = list.map((s) => [s.code, s.title]);
  }
}
const committeeNames = {};
for (const c of committees) {
  if (!c.thomas_id || !/^(H|J)/.test(c.thomas_id)) continue;
  const full = c.name.replace(/^(House|Joint)\s+(Permanent\s+)?(Select\s+)?(Committee|Subcommittee)\s+on\s+(the\s+)?/i, "").trim();
  committeeNames[c.thomas_id] = full;
  for (const s of c.subcommittees ?? []) committeeNames[`${c.thomas_id}${s.thomas_id}`] = `${full}: ${s.name}`;
}

const data = { builtAt: new Date().toISOString(), from, to, pricesTo: spy.days[spy.days.length - 1], counts, filings, members, assets: assets.list, amounts: amounts.list, texts: texts.list, rows, seats, seatDays, committeeNames };
const json = JSON.stringify(data);
writeFileSync(
  OUT,
  `// Generated by scripts/congress-history-build.mjs from the House reports kept under data/cache/congress/. Do not edit by hand.\n// ${counts.reports} reports (${counts.text} text, ${counts.scanned} scanned), ${counts.rows} rows, disclosed ${from} to ${to}. Server only.\nimport type { HistoryData } from "./congress-history.ts";\n\nexport const congressHistory: HistoryData = JSON.parse(${JSON.stringify(json)});\n`,
);
const priced = rows.filter((r) => r[15] != null).length;
const spyT = rows.filter((r) => r[13] != null && r[14] != null).length;
console.log(`wrote ${OUT}: ${(json.length / 1e6).toFixed(2)} MB; ${JSON.stringify(counts)}; members ${Object.keys(members).length}; rows priced at disclosure ${priced}; with trade-date stock and SPY ${spyT}; ${from} to ${to}`);
