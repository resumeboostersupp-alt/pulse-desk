// rise2 items b and c: every stored event of today's companies as session numbers, one small file, from the parts
// scripts/rise1-fetch.mjs kept (filings, insider forms, deals, halts, splits) and the Nasdaq results calendar kept from
// earlier rounds. No request is made. The file stays outside the repository; counts by kind and year are printed there.
//   node --max-old-space-size=1500 --experimental-strip-types scripts/rise2-events.mjs <closes dir> <nasdaq calendar dir> <list dir> <counts.json> [<days dir>]
// earn3: with a days dir (scripts/rise1-fetch.mjs days) the filings and forms are read from there, the rest as before.
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { FROM_EXPORT, insiderRuns } from "../src/lib/rise/events.ts";
import { gunzipSync } from "node:zlib";
import { siteStocks } from "./rise1-list.mjs";
import { symbols } from "./rise2-list.mjs";

/** {symbol: {kind: sessions}} for the board's stocks. */
export function readEvents(listDir) {
  const j = JSON.parse(readFileSync(`${listDir}/events.json`, "utf8"));
  return new Map(Object.entries(j.events).map(([s, k]) => [s, new Map(Object.entries(k))]));
}
/** The session from which a company's filing list is held: its first stored filing. Busy filers' lists do not reach 2019. */
export const filingsFrom = (listDir) => new Map(Object.entries(JSON.parse(readFileSync(`${listDir}/events.json`, "utf8")).filings));

/** The events by day of scripts/rise1-fetch.mjs days, all of one clock. */
export function daysOf(dir) {
  const by = new Map(), files = readdirSync(dir).filter((f) => /^days-\d+\.json\.gz$/.test(f)).sort(), clocks = new Set();
  let parts = 0;
  for (const f of files) { const j = JSON.parse(gunzipSync(readFileSync(`${dir}/${f}`)).toString("utf8")); clocks.add(j.clock); parts = j.parts; for (const x of j.symbols) by.set(x.s, x); }
  if (clocks.size !== 1 || files.length !== parts) throw new Error(`${files.length} of ${parts} parts, clocks ${[...clocks].join()}`);
  return by;
}

function main([dir, calendar, listDir, countsFile, daysDir]) {
  const other = daysDir ? daysOf(daysDir) : null;
  const b = JSON.parse(readFileSync(`${listDir}/board.json`, "utf8")), days = b.days, last = days.length - 1, from = new Map(b.syms.map((s, i) => [s, b.from[i]]));
  const epoch = (d) => Date.parse(`${d}T00:00:00Z`) / 86_400_000, no = Int32Array.from(days, epoch);
  // an event counts on the first trading day on or after the day it is stored under
  const at = (n) => { if (n < no[0] || n > no[last]) return -1; let lo = 0, hi = last; while (lo < hi) { const m = (lo + hi) >> 1; if (no[m] < n) lo = m + 1; else hi = m; } return lo; };
  const events = {}, filings = {}, rows = {};
  const put = (s, kind, n) => { const k = at(n); if (k < 0 || days[k] < from.get(s)) return; ((events[s] ??= {})[kind] ??= new Set()).add(k); };
  for (const x of symbols(dir, siteStocks())) {
    if (!from.has(x.s)) continue;
    if (other) { const y = other.get(x.s); if (!y) throw new Error(`${x.s} is not in the days`); x.ev = y.ev; x.f4 = y.f4; }
    const first = [...x.ev.map((e) => e[0]), ...x.f4].reduce((p, q) => Math.min(p, q), Infinity);
    if (first < Infinity) filings[x.s] = first <= no[0] ? 0 : Math.max(0, at(first));
    for (const [n, k] of x.ev) if (FROM_EXPORT[k]) put(x.s, FROM_EXPORT[k], n);
    for (const k of insiderRuns(x.f4.map(at).filter((n) => n >= 0))) put(x.s, "insider-forms", no[k]);
    x.sf?.forEach((f, i) => { if (f > 0 && f !== 1) put(x.s, "split", x.d[i]); });
  }
  for (const f of readdirSync(calendar).filter((z) => /^\d{4}-\d{2}-\d{2}\.json$/.test(z)).sort()) {
    const d = f.slice(0, 10);
    if (d < days[0] || d > days[last]) continue;
    for (const r of JSON.parse(readFileSync(`${calendar}/${f}`, "utf8")).rows ?? []) { const s = String(r.symbol ?? "").trim().toUpperCase().replace(/[-/]/g, "."); if (from.has(s)) put(s, "results-calendar", epoch(d)); }
  }
  for (const s of Object.keys(events)) for (const k of Object.keys(events[s])) { events[s][k] = [...events[s][k]].sort((p, q) => p - q); for (const t of events[s][k]) { const y = days[t].slice(0, 4), z = (rows[k] ??= {}); z[y] = (z[y] ?? 0) + 1; } }
  writeFileSync(`${listDir}/events.json`, JSON.stringify({ events, filings }));
  writeFileSync(countsFile, `${JSON.stringify({ stocks: b.syms.length, withFilingList: Object.keys(filings).length, sessionsWithAnEvent: rows }, null, 1)}\n`);
}
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main(process.argv.slice(2));
