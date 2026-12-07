// Local cache for the politicians' trades history test (register 2026-12-07-congress-trades-history): the House
// Clerk's yearly financial-disclosure index files and every Periodic Transaction Report PDF they list, read ONCE and
// kept forever under <cache>/congress/. Run by hand, never by the site.
//
//   PULSE_CACHE=/path/to/data/cache/ node scripts/congress-history-fetch.mjs 2022 2023 2024 2025 2026
//
// Politeness: one request at a time, GAP_MS between requests, a file already on disk is never asked for again, and a
// 403, a 429 or an HTML page where a zip or PDF was expected stops the run at once (no retry, no other host). The
// index of the current year is re-read at most once a day. No terms page is accepted: the House pages have none to
// accept; the statutory notice (5 U.S.C. 13107) is quoted in src/lib/congress-trades.ts.
//
// Also reads, once each, the congress-legislators project's public-domain files (raw.githubusercontent.com, gh-pages
// branch, JSON): legislators-current, legislators-historical, committees-current, committee-membership-current.
// Committee membership at a past date: the same file as the gh-pages branch held at the commit nearest the middle
// of each past Congress; the commit ids come from api.github.com (keyless, one request per Congress, cached).
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const at = (p) => fileURLToPath(new URL(p, import.meta.url));
const CACHE = process.env.PULSE_CACHE ?? at("../data/cache/");
const DIR = `${CACHE}congress/`;
const UA = "Mozilla/5.0 (compatible; PulseDesk/1.0)";
const GAP_MS = 1200;
const HOUSE = "https://disclosures-clerk.house.gov";
const RAW = "https://raw.githubusercontent.com/unitedstates/congress-legislators/gh-pages/";
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class Refused extends Error {}

async function get(url, expect) {
  await sleep(GAP_MS);
  const res = await fetch(url, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(60_000) });
  const type = res.headers.get("content-type") ?? "";
  if (res.status === 403 || res.status === 429 || res.status === 451 || res.status === 418) throw new Refused(`${url} refused ${res.status}`);
  if (res.status === 404) return null;
  if (res.status !== 200) throw new Error(`${url} answered ${res.status}`);
  const buf = new Uint8Array(await res.arrayBuffer());
  if (expect !== "html" && /text\/html/i.test(type)) throw new Refused(`${url} answered a web page`);
  return buf;
}

async function cached(path, url, { maxAgeMs = Infinity, expect = "bin" } = {}) {
  if (existsSync(path) && Date.now() - statSync(path).mtimeMs < maxAgeMs) return readFileSync(path);
  const buf = await get(url, expect);
  if (!buf) return null;
  writeFileSync(path, buf);
  return Buffer.from(buf);
}

const years = process.argv.slice(2).map(Number).filter((y) => y >= 2008 && y <= 2100);
if (!years.length) throw new Error("name the years, e.g. 2022 2023 2024 2025 2026");
mkdirSync(`${DIR}index`, { recursive: true });
mkdirSync(`${DIR}legislators`, { recursive: true });

const { unzipEntry } = await import("../src/lib/zip-entry.ts");
const { parseHouseIndex } = await import("../src/lib/congress-trades.ts");

try {
  for (const f of ["legislators-current.json", "legislators-historical.json", "committees-current.json", "committee-membership-current.json"]) {
    await cached(`${DIR}legislators/${f}`, `${RAW}${f}`, { maxAgeMs: 7 * 86400_000 });
  }
  // Mid-congress membership snapshots: 117th (2021-2022), 118th (2023-2024).
  for (const [congress, mid] of [[117, "2022-06-30"], [118, "2024-06-30"]]) {
    const out = `${DIR}legislators/committee-membership-${congress}.json`;
    if (existsSync(out)) continue;
    const list = await get(`https://api.github.com/repos/unitedstates/congress-legislators/commits?sha=gh-pages&path=committee-membership-current.json&until=${mid}T23:59:59Z&per_page=1`, "json");
    const sha = list ? JSON.parse(Buffer.from(list).toString("utf8"))[0]?.sha : null;
    if (!sha) {
      log(`no gh-pages commit found for congress ${congress}`);
      continue;
    }
    const body = await get(`https://raw.githubusercontent.com/unitedstates/congress-legislators/${sha}/committee-membership-current.json`, "json");
    if (body) writeFileSync(out, JSON.stringify({ congress, asOf: mid, sha, membership: JSON.parse(Buffer.from(body).toString("utf8")) }));
    log(`membership ${congress} from ${sha.slice(0, 10)}`);
  }

  const thisYear = new Date().getUTCFullYear();
  for (const year of years) {
    const zip = await cached(`${DIR}index/${year}FD.zip`, `${HOUSE}/public_disc/financial-pdfs/${year}FD.zip`, { maxAgeMs: year >= thisYear ? 86400_000 : Infinity });
    if (!zip) {
      log(`${year}: no index`);
      continue;
    }
    const txt = unzipEntry(new Uint8Array(zip), `${year}FD.txt`);
    if (!txt) throw new Error(`${year}FD.zip has no ${year}FD.txt`);
    const filings = parseHouseIndex(new TextDecoder("utf-8").decode(txt)).filter((f) => f.filingType === "P");
    mkdirSync(`${DIR}ptr/${year}`, { recursive: true });
    let got = 0;
    let had = 0;
    let missing = 0;
    for (const f of filings) {
      const path = `${DIR}ptr/${year}/${f.docId}.pdf`;
      if (existsSync(path) || existsSync(`${path}.missing`)) {
        had++;
        continue;
      }
      const buf = await get(`${HOUSE}/public_disc/ptr-pdfs/${year}/${f.docId}.pdf`, "pdf");
      if (!buf) {
        writeFileSync(`${path}.missing`, "404");
        missing++;
        continue;
      }
      writeFileSync(path, buf);
      got++;
      if (got % 50 === 0) log(`${year}: ${got} read, ${had} already kept, ${missing} missing, of ${filings.length}`);
    }
    log(`${year}: done; ${got} read, ${had} already kept, ${missing} missing, of ${filings.length} PTRs`);
  }
} catch (e) {
  if (e instanceof Refused) log(`STOPPED: ${e.message}. Not asking again today.`);
  else throw e;
}
