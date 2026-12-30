// rise3 item b (2026-12-30-rise3-after-results): what stocks did after their results, all results days held.
//   node --max-old-space-size=2500 --experimental-strip-types scripts/rise3-after.mjs counts <list dir> <out.json>   events, days and like stocks; reads no price after an event
//   node ... scripts/rise3-after.mjs score <list dir> <out.json> <gone.json>                                        the registered run
// The events with their figures go to the list dir, outside the repository; counts and results to <out.json>. No request.
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as A from "../src/lib/rise/after.ts";
import * as L from "../src/lib/rise/like.ts";
import { touchesHeldBack } from "../src/lib/rise/rises.ts";
import { sessionNumber, windowDoubt } from "../src/lib/rise/bars.ts";
import { readBoard } from "./rise2-list.mjs";
import { readEvents } from "./rise2-events.mjs";

export const ID = "2026-12-30-rise3-after-results";
export function readMarket(dir) {
  const b = readBoard(dir), T = b.days.length, raw = readFileSync(`${dir}/opens.bin`), j = JSON.parse(readFileSync(`${dir}/opens.json`, "utf8")), all = new Float64Array(raw.buffer, raw.byteOffset, b.syms.length * T);
  return { ...b, O: b.syms.map((_, i) => all.subarray(i * T, (i + 1) * T)), spyO: Float64Array.from(j.spy, (x) => x ?? Number.NaN), doubts: b.syms.map((s) => j.doubts[s] ?? []) };
}
/** Every results event of a main-list stock outside the held-back years, with its like stocks; `count` tells why others are out. */
export function eventsOf(m, ev, count) {
  const lists = m.syms.map((s) => { const e = ev.get(s); return e ? A.mergeResults(e.get("results-calendar") ?? [], e.get("results") ?? []) : []; }), days = lists.map((x) => x.map((r) => r.base + 1)), out = [];
  lists.forEach((x, i) => { for (const r of x) {
    if (r.entry >= m.days.length) { count("after the last day"); continue; }
    if (touchesHeldBack(m.days[r.base], m.days[r.entry])) { count("held-back years"); continue; }
    if (!(m.C[i][r.base] > 0)) { count("no close before"); continue; }
    if (!L.tradeable(m, i, r.base)) { count("not on the main list that day"); continue; }
    out.push({ i, x: r });
  } });
  out.sort((p, q) => p.x.base - q.x.base || p.i - q.i);
  for (const e of out) e.like = L.likeEvent(m, e.i, e.x.base + 1, (j) => days[j]);
  return out;
}
const tally = () => { const n = {}; return [n, (k) => { n[k] = (n[k] ?? 0) + 1; }]; };
const yearOf = (m, e) => m.days[e.x.entry].slice(0, 4);

function counts(dir, out) {
  const m = readMarket(dir), [left, no] = tally(), ev = eventsOf(m, readEvents(dir), no), years = {}, by = {};
  for (const e of ev) { const y = (years[yearOf(m, e)] ??= { events: 0, withLike: 0, wide: 0, calendar: 0, filing: 0, both: 0 }); y.events++; y[e.x.from]++; if (e.like) { y.withLike++; if (e.like.wide) y.wide++; } by[e.x.when] = (by[e.x.when] ?? 0) + 1; }
  const months = {}; for (const e of ev) { const k = m.days[e.x.entry].slice(5, 7), z = (months[k] ??= [0, 0]); z[0]++; if (e.like) z[1]++; }
  writeFileSync(out, `${JSON.stringify({ registerId: ID, events: ev.length, withLikeStocks: ev.filter((e) => e.like).length, stocks: new Set(ev.map((e) => e.i)).size, leftOut: left, when: by, years, byMonthOfYear: months }, null, 1)}\n`);
  console.log(JSON.stringify({ events: ev.length, like: ev.filter((e) => e.like).length, left, by, months })); console.table(years);
}
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const [mode, dir, out, gone] = process.argv.slice(2);
  if (mode === "counts") counts(dir, out);
  else { console.error("usage: rise3-after.mjs counts|score <list dir> <out.json> [gone.json]"); process.exit(2); }
}
