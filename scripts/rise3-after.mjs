// rise3 item b (2026-12-30-rise3-after-results): what stocks did after their results, all results days held.
//   node --max-old-space-size=2500 --experimental-strip-types scripts/rise3-after.mjs counts <list dir> <out.json>   events, days and like stocks; reads no price after an event
//   node ... scripts/rise3-after.mjs score <list dir> <out.json> <gone.json>                                        the registered run
//   node ... scripts/rise3-after.mjs beats <list dir> <out.json> <surprises.json>                                   beat or miss, added to <out.json>
// The events with their figures go to the list dir, outside the repository; counts and results to <out.json>. No request.
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as A from "../src/lib/rise/after.ts";
import * as L from "../src/lib/rise/like.ts";
import { touchesHeldBack } from "../src/lib/rise/rises.ts";
import { windowDoubt } from "../src/lib/rise/bars.ts";
import { readBoard } from "./rise2-list.mjs";
import { readEvents } from "./rise2-events.mjs";

/** RISE_RUN=earn3: the same programs for the batch that reads the filing times right (2026-12-30-earn3-company-news-right-clock). */
export const AGAIN = process.env.RISE_RUN === "earn3" ? "2026-12-30-earn3-company-news-right-clock" : null;
export const ID = AGAIN ?? "2026-12-30-rise3-after-results";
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
/** Windows with a stored doubt in them, each asked once. */
export const doubter = (m) => { const seen = new Map(); return (j, a, t) => { if (!m.doubts[j].length) return false; const k = (j * 4096 + a) * 4096 + t; let x = seen.get(k); if (x === undefined) { x = windowDoubt({ doubts: m.doubts[j] }, m.days[a], m.days[t]) != null; seen.set(k, x); } return x; }; };
const mean = (a) => (a.length ? a.reduce((p, q) => p + q, 0) / a.length : null), mid = (a) => { const s = [...a].sort((p, q) => p - q), n = s.length; return n ? (n % 2 ? s[n >> 1] : (s[n / 2 - 1] + s[n / 2]) / 2) : null; }, part = (a, f) => (a.length ? a.filter(f).length / a.length : null);
const over = (r, spy) => (1 + r) / (1 + spy) - 1;
export function show(rows, plain) {
  const o = rows.map((q) => over(q.r, q.spy)), z = plain.map((q) => over(q.r, q.spy));
  return {
    vsSpyOnly: { n: plain.length, rose: part(plain, (q) => q.r > 0), aheadOfSpy: part(z, (x) => x > 0), meanOverSpy: mean(plain.map((q) => q.r - q.spy)), midOverSpy: mid(plain.map((q) => q.r - q.spy)) },
    n: rows.length, rose: part(rows, (q) => q.r > 0), fell: part(rows, (q) => q.r < 0), aheadOfSpy: part(o, (x) => x > 0), aheadOfLike: part(rows, (q) => q.r > q.like),
    mean: mean(rows.map((q) => q.r)), mid: mid(rows.map((q) => q.r)), meanOverSpy: mean(rows.map((q) => q.r - q.spy)), midOverSpy: mid(rows.map((q) => q.r - q.spy)), meanOverLike: mean(rows.map((q) => q.r - q.like)), midOverLike: mid(rows.map((q) => q.r - q.like)),
    bigRise: part(o, (x) => x >= A.AFTER.big), bigFall: part(o, (x) => x <= -A.AFTER.big), bigRiseLike: mean(rows.map((q) => q.likeUp)), bigFallLike: mean(rows.map((q) => q.likeDown)),
  };
}

/** Part of the summed log gain over SPY, last close before to the close `h` sessions on, already there at the entry's open. */
export function goneBy(m, list, h) {
  const out = { ahead: { n: 0, before: 0, all: 0 }, behind: { n: 0, before: 0, all: 0 } };
  for (const { i, x, move } of list) {
    const t = x.entry + h - 1, all = Math.log(m.C[i][t] / m.C[i][x.base] / (m.spy[t] / m.spy[x.base]));
    const z = all >= Math.log(1 + A.AFTER.big) ? out.ahead : all <= Math.log(1 - A.AFTER.big) ? out.behind : null;
    if (z) { z.n++; z.before += Math.log(1 + move); z.all += all; }
  }
  return Object.fromEntries(Object.entries(out).map(([k, z]) => [k, { n: z.n, share: z.before / z.all }]));
}

async function score(dir, out, goneFile) {
  const m = readMarket(dir), bad = doubter(m), entries = JSON.parse(readFileSync(new URL("../research/register.json", import.meta.url), "utf8")).entries;
  if (!entries.some((e) => e.id === ID)) throw new Error("not registered");
  const [, no] = tally(), events = eventsOf(m, readEvents(dir), no), cells = [], shown = {}, left = {}, rowsAt = {};
  let noFacts = 0;
  for (const e of events) { e.f = A.factsAt(m, e.i, e.x); if (!e.f) noFacts++; }
  const list = events.filter((e) => e.f), monthNo = (t) => { const d = m.days[t]; return Number(d.slice(0, 4)) * 12 + Number(d.slice(5, 7)); };
  for (const h of A.AFTER.horizons) {
    const [why, note] = tally(), rows = [], plain = [];
    for (const e of list) {
      const o = A.outAt(m, e.i, e.x, h, e.like?.ids ?? null, bad, note);
      if (!o) continue;
      const q = { ...e.f, ...o, e, month: monthNo(e.x.entry), day: m.days[e.x.entry] };
      plain.push(q);
      if (o.like != null) rows.push(q);
    }
    left[h] = why; rowsAt[h] = rows;
    const cutLike = A.clipOf(rows.map((q) => q.r - q.like)), cutSpy = A.clipOf(rows.map((q) => q.r - q.spy));
    for (const g of A.GROUPS) {
      const k = rows.filter(g.in);
      (shown[g.id] ??= { what: g.what })[h] = show(k, plain.filter(g.in));
      const c = A.cellOf(g.id, h, k, cutLike, cutSpy);
      if (A.AFTER.judged.includes(h)) cells.push(c); else shown[g.id][h].t = c.tAvoid;
    }
  }
  // the register's other cells: the edge ledger's own, and one of p = 1 for each cell of every other entry tried
  const { registerPs } = await import("./sig21.mjs"), S = await import("../src/lib/sig21/study.ts"), others = [...(await registerPs(entries.filter((e) => e.id !== ID))), ...new Array(S.MANY[S.BATCH_ID]).fill(1)];
  const judged = A.judge(cells, others);
  // how much was gone at the open
  const h = 21, whole = rowsAt[h].map((q) => ({ i: q.e.i, x: q.e.x, move: q.move })), gone = { all: goneBy(m, whole, h) };
  for (const w of ["after the close", "before or during the day", "not known"]) gone[w] = goneBy(m, whole.filter((z) => z.x.when === w), h);
  const moved = { news: mean(rowsAt[h].map((q) => Math.abs(q.move))), after: mean(rowsAt[h].map((q) => Math.abs(over(q.r, q.spy)))) };
  // the soonest open: that same morning's, where the filing came on the calendar day
  const soon = {};
  for (const k of A.AFTER.horizons) { const x = rowsAt[k].filter((q) => q.e.x.when === "before or during the day").flatMap((q) => { const e = q.e.x.base + 1, t = q.e.x.entry + k - 1, f = (O, C) => C[t] / O[e] - 1, g = q.e.like.ids.map((j) => f(m.O[j], m.C[j])).filter(Number.isFinite), r = f(m.O[q.e.i], m.C[q.e.i]); return g.length >= L.LIKE.least && Number.isFinite(r) ? [{ soon: r - mean(g), sure: q.r - q.like }] : []; }); soon[k] = { n: x.length, overLikeFromThatMorning: mean(x.map((z) => z.soon)), overLikeFromTheSureOpen: mean(x.map((z) => z.sure)) }; }
  // the companies that are gone
  const g = JSON.parse(readFileSync(goneFile, "utf8")).years.filter((y) => y.venue === "listed" && y.year >= 2012), ratio = Object.fromEntries(g.map((y) => [y.year, y.stoppedSince / y.heldLiving]));
  const missing = {};
  for (const c of judged.filter((z) => z.group === "all" || z.word.startsWith("holds up"))) {
    const rows = rowsAt[c.h].filter(A.GROUPS.find((z) => z.id === c.group).in), days = rows.reduce((p, q) => p + ratio[q.day.slice(0, 4)], 0), companies = days / 12, x = (s) => A.withGone(c.overLike, rows.length, days, companies, s);
    missing[`${c.group} ${c.h}`] = { heldResultsDays: rows.length, goneResultsDays: Math.round(days), goneCompanies: Math.round(companies), asMeasured: c.overLike, tenth: x(0.1), quarter: x(0.25), half: x(0.5) };
  }
  writeFileSync(`${dir}/after-results.jsonl`, `${events.map((e) => JSON.stringify({ s: m.syms[e.i], base: m.days[e.x.base], entry: m.days[e.x.entry], from: e.x.from, when: e.x.when, like: e.like?.ids.map((j) => m.syms[j]) ?? null, ...(e.f ?? {}) })).join("\n")}\n`);
  writeFileSync(out, `${JSON.stringify({ registerId: ID, events: events.length, noFacts, leftOut: left, family: { own: 2 * cells.length, others: others.length }, cells: judged, shown, goneAtTheOpen: { horizon: h, ...gone, meanMove: moved }, soonest: soon, goneShareByYear: ratio, missing }, null, 1)}\n`);
  for (const c of judged) console.log(c.group.padEnd(8), c.h, String(c.n).padStart(6), (100 * c.overLike).toFixed(2), (100 * c.cost).toFixed(2), "t", c.tAvoid.toFixed(2), "p", c.buy.toFixed(3), c.avoid.toFixed(3), c.halves.map((z) => `${(100 * z.overLike).toFixed(2)}/${(100 * z.overSpy).toFixed(2)}`).join(" "), c.word);
  console.log(JSON.stringify({ left, gone, moved, soon, missing }), `${Math.round(process.memoryUsage().rss / 1e6)} MB`);
}
/** Beat or miss, where a surprise is held (about 600 large companies, four reports each): counts and means, no test. */
function beats(dir, file) {
  const m = readMarket(dir), bad = doubter(m), held = JSON.parse(readFileSync(file, "utf8")).rows, row = new Map(m.syms.map((s, i) => [s, i])), by = {}, months = new Set();
  const at = new Map(m.days.map((d, t) => [d, t])), out = {};
  for (const e of eventsOf(m, readEvents(dir), () => {})) (by[e.i] ??= []).push(e);
  for (const [s, x] of Object.entries(held)) for (const r of x.rows ?? []) {
    const [mo, d, y] = String(r.dateReported).split("/"), t = at.get(`${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`), eps = Number(r.eps), f = Number(r.consensusForecast), i = row.get(s.replace(/-/g, "."));
    const e = t === undefined ? null : (by[i] ?? []).find((z) => Math.abs(z.x.base + 1 - t) <= 2);
    if (!e || !Number.isFinite(eps) || !Number.isFinite(f) || r.consensusForecast === "") continue;
    const kind = eps > f ? "beat" : eps < f ? "miss" : "in line", move = A.factsAt(m, i, e.x)?.move;
    if (move == null) continue;
    for (const h of A.AFTER.horizons) { const o = A.outAt(m, i, e.x, h, e.like?.ids ?? null, bad, () => {}); if (o?.like != null) { ((out[kind] ??= {})[h] ??= []).push({ ...o, move }); months.add(m.days[e.x.entry].slice(0, 7)); } }
  }
  return { months: [...months].sort(), ...Object.fromEntries(Object.entries(out).map(([k, z]) => [k, Object.fromEntries(Object.entries(z).map(([h, a]) => [h, { n: a.length, moveByTheOpen: mean(a.map((q) => q.move)), rose: part(a, (q) => q.r > 0), meanOverSpy: mean(a.map((q) => q.r - q.spy)), meanOverLike: mean(a.map((q) => q.r - q.like)) }]))])) };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const [mode, dir, out, gone] = process.argv.slice(2);
  if (mode === "counts") counts(dir, out);
  else if (mode === "score") await score(dir, out, gone);
  else if (mode === "beats") { const r = JSON.parse(readFileSync(out, "utf8")); r.beatOrMiss = beats(dir, gone); writeFileSync(out, `${JSON.stringify(r, null, 1)}\n`); console.log(JSON.stringify(r.beatOrMiss)); }
  else { console.error("usage: rise3-after.mjs counts|score|beats <list dir> <out.json> [gone.json | surprises.json]"); process.exit(2); }
}
