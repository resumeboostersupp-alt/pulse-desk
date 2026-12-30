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
import { readMarket } from "./rise3-after.mjs";

export const ID = "2026-12-30-rise4-after-company-news";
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

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const [mode, dir, ...rest] = process.argv.slice(2);
  if (mode === "counts") counts(dir, ...rest);
  else { console.error("usage: rise4-kinds.mjs counts|part|join <list dir> ..."); process.exit(2); }
}
