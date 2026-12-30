// rise4 (2026-12-30-rise4-after-company-news): what stocks did after each kind of company news since 2019.
//   node --max-old-space-size=2500 --experimental-strip-types scripts/rise4-kinds.mjs counts <list dir> <out.json> <yahoo monthly dir>   how many of each kind; reads no price after an event
//   node ... scripts/rise4-kinds.mjs part <list dir> <kind> <part.json>                             one kind's outcomes (run a few beside each other)
//   node ... scripts/rise4-kinds.mjs join <list dir> <out.json> <table.json> <gone.json> <part.json ...>   the registered lines over all parts
// The events with their figures go to the list dir, outside the repository. No request.
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as A from "../src/lib/rise/after.ts";
import * as K from "../src/lib/rise/kinds.ts";
import * as L from "../src/lib/rise/like.ts";
import { touchesHeldBack } from "../src/lib/rise/rises.ts";
import { filingsFrom, readEvents } from "./rise2-events.mjs";
import { AGAIN, doubter, goneBy, readMarket, show } from "./rise3-after.mjs";

export const ID = AGAIN ?? "2026-12-30-rise4-after-company-news";
const resultsOf = (e) => [...(e?.get("results") ?? []), ...(e?.get("results-calendar") ?? [])];

/** One kind's events at one horizon on the main list outside the held-back years, with like stocks unless `bare`. */
export function eventsOf(m, ev, lists, kind, h, count, memo = new Map(), bare = false) {
  const all = m.syms.map((s) => ev.get(s)?.get(kind)), from = m.syms.map((s) => lists.get(s)), first = m.days.findIndex((d) => d >= K.NEWS.from), out = [];
  m.syms.forEach((s, i) => { for (const n of K.newsOf((all[i] ?? []).filter((e) => e >= first), resultsOf(ev.get(s)), h)) {
    if (n.x.entry + h - 1 >= m.days.length || m.days[n.x.entry + h - 1] > A.AFTER.lastDay) { count("window not over"); continue; }
    if (touchesHeldBack(m.days[n.x.base], m.days[n.x.entry + h - 1])) { count("held-back years"); continue; }
    if (!L.tradeable(m, i, n.x.base)) { count("not on the main list that day"); continue; }
    out.push({ i, ...n });
  } });
  out.sort((p, q) => p.e - q.e || p.i - q.i);
  if (!bare) for (const x of out) { const k = x.i * 8192 + x.e; if (!memo.has(k)) memo.set(k, L.likeEvent(m, x.i, x.e, (j) => K.seenBy(all[j], from[j], x.e))); x.like = memo.get(k); }
  return out;
}
const tally = () => { const n = {}; return [n, (k) => { n[k] = (n[k] ?? 0) + 1; }]; };

/** Dividends of the kept Yahoo files: starts, raises and cuts by ex-day. The day they were declared is not held. */
function dividends(dir, m) {
  const row = new Map(m.syms.map((s, i) => [s, i])), n = { start: 0, raise: 0, cut: 0 }, day = 86_400;
  let files = 0;
  for (const f of readdirSync(dir).filter((x) => x.endsWith(".json"))) {
    const i = row.get(f.slice(0, -5).replace(/-/g, ".")), r = i === undefined ? null : JSON.parse(readFileSync(`${dir}/${f}`, "utf8")).chart?.result?.[0];
    if (!r) continue;
    files++;
    const d = Object.values(r.events?.dividends ?? {}).map((x) => [x.date, x.amount]).sort((p, q) => p[0] - q[0]), gap = (k) => (d[k] && d[k - 1] ? (d[k][0] - d[k - 1][0]) / day : Infinity), usual = (g) => g >= 20 && g <= 200;
    d.forEach(([t, a], k) => {
      const on = new Date(t * 1000).toISOString().slice(0, 10), e = m.days.findIndex((z) => z >= on);
      if (on < K.NEWS.from || e < 1 || touchesHeldBack(m.days[e - 1], m.days[e]) || !L.tradeable(m, i, e - 1)) return;
      if (gap(k) >= 730 && (t - (r.timestamp?.[0] ?? t)) / day >= 730) n.start++;
      else if (usual(gap(k)) && usual(gap(k - 1))) { const q = a / d[k - 1][1]; if (q >= 1.1 && q <= 2) n.raise++; else if (q <= 0.9 && usual(gap(k + 1))) n.cut++; }
    });
  }
  return { files, note: "companies worth about $1 billion or more today; by ex-dividend day, the day of the news is not held", ...n };
}

function counts(dir, out, monthly) {
  const m = readMarket(dir), ev = readEvents(dir), lists = filingsFrom(dir), power = JSON.parse(readFileSync(new URL("../research/rise/round2-like.json", import.meta.url), "utf8")).power.spread, kinds = {}, at = {};
  for (const [set, names] of [["fresh", Object.keys(K.FRESH)], ["judged before", Object.keys(K.JUDGED).filter((k) => k !== "results")], ["not on this round's list", ["agreement-ended", "charter", "bankruptcy", "small-deal", "financing", "insider-buy", "halt"]]]) for (const kind of names) {
    const memo = new Map(), z = (kinds[kind] = { set, held: m.syms.reduce((p, s) => p + (ev.get(s)?.get(kind)?.length ?? 0), 0) });
    for (const h of K.NEWS.horizons) {
      const [left, no] = tally(), x = eventsOf(m, ev, lists, kind, h, no, memo, set !== "fresh");
      const cut = (a) => { const l = a.filter((q) => q.like), half = [l.filter((q) => m.days[q.x.entry] < K.NEWS.half), l.filter((q) => m.days[q.x.entry] >= K.NEWS.half)]; return { events: a.length, stocks: new Set(a.map((q) => q.i)).size, ...(set === "fresh" ? { withLike: l.length, halves: half.map((q) => q.length), months: half.map((q) => new Set(q.map((y) => m.days[y.x.entry].slice(0, 7))).size) } : {}) }; };
      z[h] = { alone: cut(x.filter((q) => !q.withResults)), results: cut(x.filter((q) => q.withResults)), small: cut(x.filter((q) => !q.withResults && m.D[q.i][q.x.base] < 1e7)), leftOut: left };
      if (set === "fresh") { const n = z[h].alone.withLike, s = power[h === 21 ? 20 : h]; z[h].smallestLead = Object.fromEntries(["all", "widestThird"].map((w) => [w, K.smallestLead(s[w].sd, n, 0.05 / 1000, s[w].share, n / 60)])); if (h === 21) at[kind] = new Set(x.filter((q) => !q.withResults).map((q) => q.i * 8192 + q.e)); }
    }
    console.log(kind, z.held, JSON.stringify(z[21].alone), JSON.stringify(z[63].alone), "with results", z[21].results.withLike ?? z[21].results.events, z[21].smallestLead ? Object.values(z[21].smallestLead).map((v) => (100 * v).toFixed(2)).join(" ") : "");
  }
  // a split's direction, from the price then beside the price on today's basis
  const split = { forward: 0, reverse: 0 };
  m.syms.forEach((s, i) => { for (const e of ev.get(s)?.get("split") ?? []) { if (e < 1 || m.days[e] < K.NEWS.from || touchesHeldBack(m.days[e - 1], m.days[e]) || !L.tradeable(m, i, e - 1)) continue; const f = (m.P[i][e - 1] / m.C[i][e - 1]) / (m.P[i][e] / m.C[i][e]); if (f > 1.005) split.forward++; else if (f < 0.995) split.reverse++; } });
  const together = Object.fromEntries(Object.entries(at).map(([a, x]) => [a, Object.fromEntries(Object.entries(at).filter(([b]) => b !== a).map(([b, y]) => [b, [...x].filter((q) => y.has(q)).length / x.size]))]));
  writeFileSync(out, `${JSON.stringify({ registerId: ID, note: "Counts only: no price after an event was read. Halves: entered before 2022, and 2022 with 2025 and 2026. Lead: the smallest mean lead 8 tries in 10 would show at a one-sided p of 0.05 in 1,000.", kinds, split, dividends: dividends(monthly, m), onTheSameDay: together }, null, 1)}\n`);
  console.log(JSON.stringify({ split, together }));
}

const mean = (a) => (a.length ? a.reduce((p, q) => p + q, 0) / a.length : null);
/** One kind: every event with what was known and what came after, at both horizons, to a file outside the repository. */
function part(dir, kind, out) {
  if (!K.FRESH[kind]) throw new Error(`${kind} is not a kind of this entry`);
  if (!JSON.parse(readFileSync(new URL("../research/register.json", import.meta.url), "utf8")).entries.some((e) => e.id === ID)) throw new Error("not registered");
  const m = readMarket(dir), ev = readEvents(dir), lists = filingsFrom(dir), bad = doubter(m), memo = new Map(), res = { kind, h: {} };
  for (const h of K.NEWS.horizons) {
    const [left, no] = tally(), rows = [], events = eventsOf(m, ev, lists, kind, h, no, memo);
    for (const q of events) {
      const f = A.factsAt(m, q.i, q.x), o = f ? A.outAt(m, q.i, q.x, h, q.like?.ids ?? null, bad, no) : null;
      if (!f) no("no open that day");
      const d = m.days[q.x.entry], g = o?.like == null ? null : { e: q.e, t: q.x.entry + h - 1 };
      // the soonest open, a best case: that same morning's
      const from = (O, C) => C[g.t] / O[g.e] - 1, r = g && from(m.O[q.i], m.C[q.i]), l = g ? q.like.ids.map((j) => from(m.O[j], m.C[j])).filter(Number.isFinite) : [];
      rows.push({ s: m.syms[q.i], e: q.e, day: d, month: Number(d.slice(0, 4)) * 12 + Number(d.slice(5, 7)), withResults: q.withResults, ids: q.like?.ids.map((j) => m.syms[j]) ?? null, ...(f ?? {}), o: o != null, ...(o ?? {}), soon: Number.isFinite(r) && l.length >= L.LIKE.least ? r - mean(l) : null });
    }
    const at = new Map(m.syms.map((s, i) => [s, i])), gone = goneBy(m, rows.filter((q) => q.o && q.like != null && !q.withResults).map((q) => ({ i: at.get(q.s), x: { base: q.e - 1, entry: q.e + 1 }, move: q.move })), h);
    res.h[h] = { left, gone, rows };
  }
  writeFileSync(out, JSON.stringify(res));
  console.log(kind, "done", JSON.stringify(Object.fromEntries(Object.entries(res.h).map(([h, z]) => [h, [z.rows.length, z.left]]))), `${Math.round(process.memoryUsage().rss / 1e6)} MB`);
}

/** Every part's rows through the registered lines, with the table of past events. */
export function linesOf(parts, others, ratio) {
  const cells = [], shown = {}, table = {}, missing = {}, left = {}, gone = {}, soonest = {};
  for (const p of parts) for (const h of K.NEWS.horizons) {
    const z = p.h[h], plain = z.rows.filter((q) => q.o), rows = plain.filter((q) => q.like != null), cutLike = A.clipOf(rows.map((q) => q.r - q.like)), cutSpy = A.clipOf(rows.map((q) => q.r - q.spy));
    for (const g of K.PARTS) {
      const k = rows.filter(g.in);
      ((shown[p.kind] ??= {})[g.id] ??= {})[h] = k.length ? show(k, plain.filter(g.in)) : null;
      if (k.length) cells.push({ kind: p.kind, ...A.cellOf(g.id, h, k, cutLike, cutSpy, K.NEWS.half) });
      else cells.push({ kind: p.kind, group: g.id, h, n: 0, months: 0, pBuy: 1, pAvoid: 1, halves: [{ n: 0, months: 0 }, { n: 0, months: 0 }] });
    }
    for (const w of ["alone", "results"]) ((table[p.kind] ??= {})[w] ??= {})[h] = K.likeThis(plain.filter(K.PARTS.find((g) => g.id === w).in));
    (left[p.kind] ??= {})[h] = z.left; (gone[p.kind] ??= {})[h] = z.gone;
    const s = rows.filter((q) => !q.withResults && q.soon != null); (soonest[p.kind] ??= {})[h] = { n: s.length, overLikeFromThatMorning: mean(s.map((q) => q.soon)), overLikeFromTheSureOpen: mean(s.map((q) => q.r - q.like)) };
  }
  const judged = A.judge(cells, others);
  for (const c of judged) if (c.n && (c.group === "alone" || c.word.startsWith("holds up"))) {
    const rows = parts.find((p) => p.kind === c.kind).h[c.h].rows.filter((q) => q.o && q.like != null).filter(K.PARTS.find((g) => g.id === c.group).in), days = rows.reduce((p, q) => p + ratio[q.day.slice(0, 4)], 0), each = K.goneEach(rows.length, new Set(rows.map((q) => q.s)).size), companies = days / each, x = (s) => A.withGone(c.overLike, rows.length, days, companies, s);
    missing[`${c.kind} ${c.group} ${c.h}`] = { held: rows.length, gone: Math.round(days), goneCompanies: Math.round(companies), asMeasured: c.overLike, tenth: x(0.1), quarter: x(0.25), half: x(0.5) };
  }
  return { cells: judged, shown, table, leftOut: left, goneAtTheOpen: gone, soonest, missing };
}
/** Each line with the share that ended ahead of like stocks, of the events that have them. */
const withAhead = (t, s) => Object.fromEntries(Object.entries(t).map(([h, z]) => [h, z && { ...z, aheadOfLike: s[h]?.aheadOfLike ?? null }]));
/** Company results: round 3's own shares, copied, not worked out again; it kept no range. */
function resultsLine(round) {
  const r = JSON.parse(readFileSync(new URL("../research/rise/round3-results.json", import.meta.url), "utf8"));
  return { what: "Company results", registerId: r.registerId, about: "Since 2012, without 2023 and 2024; only results days with like stocks; the first open surely after the results.", ...Object.fromEntries(K.NEWS.horizons.map((h) => [h, round((({ n, rose, fell, mid, aheadOfLike }) => ({ n, rose, fell, mid, aheadOfLike }))(r.shown.all[h]))])) };
}
async function join(dir, out, tableFile, goneFile, ...files) {
  const parts = files.map((f) => JSON.parse(readFileSync(f, "utf8"))).sort((p, q) => Object.keys(K.FRESH).indexOf(p.kind) - Object.keys(K.FRESH).indexOf(q.kind));
  if (parts.map((p) => p.kind).join() !== Object.keys(K.FRESH).join()) throw new Error("every kind once");
  const entries = JSON.parse(readFileSync(new URL("../research/register.json", import.meta.url), "utf8")).entries, { registerPs } = await import("./sig21.mjs"), S = await import("../src/lib/sig21/study.ts");
  const others = [...(await registerPs(entries.filter((e) => e.id !== ID))), ...new Array(S.MANY[S.BATCH_ID]).fill(1)];
  const ratio = Object.fromEntries(JSON.parse(readFileSync(goneFile, "utf8")).years.filter((y) => y.venue === "listed" && y.year >= 2012).map((y) => [y.year, y.stoppedSince / y.heldLiving])), { table, ...res } = linesOf(parts, others, ratio);
  writeFileSync(out, `${JSON.stringify({ registerId: ID, family: { own: 2 * res.cells.length, others: others.length }, ...res }, null, 1)}\n`);
  const round = (x) => (x === null ? null : Array.isArray(x) ? x.map(round) : typeof x === "object" ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, round(v)])) : Number.isInteger(x) ? x : Number(x.toPrecision(4)));
  writeFileSync(tableFile, `${JSON.stringify({ registerId: ID, about: "What US stocks of $5 or more trading $1 million or more a day did after each kind of company news, 2019 to 2022 and 2025 to 2026, from the open of the session after the news could first move the price, over 21 and 63 sessions. The plain gain, no market taken off, no cost, dividends left out. 'mid' is the middle one, 'half' where the middle half ended, 'eightInTen' the middle eight in ten, 'aheadOfLike' the share that ended ahead of stocks like them (their mean is a little easier to trail than to beat, so just under half is usual). Companies that are gone are missing, which flatters every line. It describes the past and is no forecast.", judged: "research/rise/round4.md", kinds: Object.fromEntries(Object.entries(table).map(([k, t]) => [k, { what: K.FRESH[k], alone: round(withAhead(t.alone, res.shown[k].alone)), withResults: round(withAhead(t.results, res.shown[k].results)) }])), results: resultsLine(round), notScoredHere: K.JUDGED }, null, 1)}\n`);
  for (const c of res.cells) if (c.n) console.log(c.kind.padEnd(14), c.group.padEnd(8), c.h, String(c.n).padStart(6), (100 * c.overLike).toFixed(2), (100 * c.cost).toFixed(2), "t", c.tAvoid.toFixed(2), "p", c.buy.toFixed(3), c.avoid.toFixed(3), c.halves.map((z) => `${z.n}:${(100 * z.overLike).toFixed(2)}/${(100 * z.overSpy).toFixed(2)}`).join(" "), c.word);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const [mode, dir, ...rest] = process.argv.slice(2);
  if (mode === "counts") counts(dir, ...rest);
  else if (mode === "part") part(dir, ...rest);
  else if (mode === "join") await join(dir, ...rest);
  else { console.error("usage: rise4-kinds.mjs counts|part|join <list dir> ..."); process.exit(2); }
}
