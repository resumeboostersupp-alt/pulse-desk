// FINRA daily short-sale volume files for the rebuilt squeeze history test (register entry
// 2026-12-07-squeeze-rebuilt-history). One host, cdn.finra.org, the same files and parser the site already reads
// (src/lib/outside/finra-short.ts: fileUrl, parseShortFile). One request at a time, a second apart, no key.
//
//   node --experimental-strip-types scripts/fetch-finra-shortvol-history.mjs
//
// Only the sessions the test needs are asked for: the 20 NYSE sessions before each usable date (the 8th session after
// each cached FINRA short-interest settlement date). Each file is cut to the symbols of the cached daily charts and
// written to data/cache/squeeze-shortvol/YYYY-MM-DD.json as { day, rows: { SYM: [short, total] } }. A file already
// cached is never asked for again. Any 403, 418, 429 or 451, a redirect or an HTML answer STOPS the run (no retry, no
// other host or client) and is written to data/cache/squeeze-shortvol/refusal.json. 404 (no file) is recorded as
// { day, rows: null }.
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { fileUrl, parseShortFile } from "../src/lib/outside/finra-short.ts";
import { isSession } from "../src/lib/nyse-calendar.ts";

const at = (p) => fileURLToPath(new URL(p, import.meta.url));
const CACHE = at("../data/cache/");
const FINRA_DIR = `${CACHE}explosive/finra/`;
const OUT = `${CACHE}squeeze-shortvol/`;
const CUTOFF = "2026-12-01";
const LAG = 8;
const BACK = 20;
const CLOSED = ["2025-01-09"];
const norm = (s) => String(s).trim().toUpperCase().replace(/[./ ]/g, "-");
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const addDay = (d, n) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const next = (d) => {
  let x = addDay(d, 1);
  while (!isSession(x)) x = addDay(x, 1);
  return x;
};
const prev = (d) => {
  let x = addDay(d, -1);
  while (!isSession(x)) x = addDay(x, -1);
  return x;
};

/** The sessions the test reads: 20 before each usable date. Exported for the test script, which must agree. */
export function neededDays(settlements, cutoff = CUTOFF) {
  const want = new Set();
  for (const s of settlements) {
    let t = s;
    for (let k = 0; k < LAG; k++) t = next(t);
    if (t > cutoff) continue;
    let d = t;
    for (let k = 0; k < BACK; k++) {
      d = prev(d);
      want.add(d);
    }
  }
  return [...want].sort();
}

async function main() {
  mkdirSync(OUT, { recursive: true });
  if (existsSync(`${OUT}refusal.json`)) {
    log("a refusal is recorded; not asking again:", readFileSync(`${OUT}refusal.json`, "utf8"));
    return;
  }
  const settlements = readdirSync(FINRA_DIR).filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).map((f) => f.slice(0, 10)).sort();
  const syms = new Set(readdirSync(CACHE).filter((f) => f.startsWith("cheap-stocks-yahoo-") && f.endsWith(".json")).map((f) => norm(f.slice("cheap-stocks-yahoo-".length, -5))));
  // 2025-01-09: NYSE closed (national day of mourning), which the calendar does not list; no file exists, never asked.
  for (const d of CLOSED) if (!existsSync(`${OUT}${d}.json`)) writeFileSync(`${OUT}${d}.json`, JSON.stringify({ day: d, rows: null }));
  const days = neededDays(settlements).filter((d) => !existsSync(`${OUT}${d}.json`));
  log(`settlements ${settlements.length}, symbols ${syms.size}, days to ask ${days.length}`);
  let got = 0;
  for (const day of days) {
    const url = fileUrl(day.replace(/-/g, ""));
    let res;
    try {
      res = await fetch(url, { headers: { "User-Agent": "PulseDesk/1.0", Accept: "*/*" }, redirect: "manual", signal: AbortSignal.timeout(30_000) });
    } catch (e) {
      log(`${day}: did not answer (${e?.message ?? e}); stopping`);
      break;
    }
    const type = res.headers.get("content-type") ?? "";
    if ([403, 418, 429, 451].includes(res.status) || (res.status >= 300 && res.status < 400) || /text\/html/i.test(type)) {
      await res.body?.cancel().catch(() => undefined);
      writeFileSync(`${OUT}refusal.json`, JSON.stringify({ host: "cdn.finra.org", day, status: res.status, type, at: new Date().toISOString() }));
      log(`${day}: answered ${res.status} ${type}; recorded and STOPPED`);
      break;
    }
    if (res.status === 404) {
      await res.body?.cancel().catch(() => undefined);
      writeFileSync(`${OUT}${day}.json`, JSON.stringify({ day, rows: null }));
    } else if (res.status === 200) {
      const parsed = parseShortFile(await res.text());
      const rows = {};
      for (const [s, d] of parsed) {
        const k = norm(s);
        if (syms.has(k)) rows[k] = [Math.round(d.short), Math.round(d.total)];
      }
      writeFileSync(`${OUT}${day}.json`, JSON.stringify({ day, rows }));
      got++;
    } else {
      await res.body?.cancel().catch(() => undefined);
      log(`${day}: answered ${res.status}; stopping`);
      break;
    }
    if (got % 50 === 0) log(`${got} files`);
    await new Promise((r) => setTimeout(r, 1000));
  }
  log(`done: ${got} files this run`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await main();
