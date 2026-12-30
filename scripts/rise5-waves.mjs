// rise5 item 24 (2026-12-30-rise5-sector-waves): one stock of an industry jumps or drops on its results or company news;
// what the others did that day, and after the next open one could buy at. Bought, paid for and set beside SPY by the
// shared bench (buytest/bench.ts); the like stocks are the study's own, priced by the same bench.
//   node --max-old-space-size=3000 --experimental-strip-types scripts/rise5-waves.mjs counts <list dir> <out.json>          waves and followers; no price after the day of the news
//   node ... scripts/rise5-waves.mjs power <list dir> <out.json>                       the same industries on days drawn by lot: the spread, before the entry
//   node ... scripts/rise5-waves.mjs part <list dir> <up|down> <early|late> <part.json>          the registered run, a quarter at a time
//   node ... scripts/rise5-waves.mjs join <list dir> <out.json> <part.json ...>               the registered lines
// Events and prices stay in the list dir, outside the repository. No request.
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as A from "../src/lib/rise/after.ts";
import * as L from "../src/lib/rise/like.ts";
import * as W from "../src/lib/rise/waves.ts";
import * as B from "../src/lib/buytest/bench.ts";
import { lots } from "../src/lib/buytest/worlds.ts";
import { bhAdjust } from "../src/lib/multiple-testing.ts";
import { touchesHeldBack } from "../src/lib/rise/rises.ts";
import { universe } from "../src/lib/universe-data.ts";
import { cheapUniverse } from "../src/lib/cheap-universe-data.ts";
import { boardWorld, NIGHT } from "./buytest2-lib.mjs";
import { readEvents } from "./rise2-events.mjs";
import { AGAIN } from "./rise3-after.mjs";

/** RISE_RUN=earn3: the same program for the run that reads the filing times right (2026-12-30-earn3-sector-waves-right-clock). */
export const ID = AGAIN ? "2026-12-30-earn3-sector-waves-right-clock" : "2026-12-30-rise5-sector-waves";
export const NEWS = ["other-news", "agreement", "deal-closed"];
const tally = () => { const n = {}; return [n, (k, by = 1) => { n[k] = (n[k] ?? 0) + by; }]; };
const mean = (a) => (a.length ? a.reduce((p, q) => p + q, 0) / a.length : null), part = (a, f) => (a.length ? a.filter(f).length / a.length : null);

/** Today's industry of each ticker of the site's lists. */
export function industries() {
  const out = new Map();
  for (const m of [...universe.markets, ...cheapUniverse.markets]) { const s = m.s.toUpperCase().replace(/[-/]/g, "."); if (!out.has(s)) out.set(s, m.ind?.trim() || null); }
  return out;
}
/** The market, its bench world (no sectors in it: the bench then picks no like stocks of its own), and every stock's own news. */
export function setting(dir) {
  const { m, world } = boardWorld(dir), ev = readEvents(dir), ind = industries(), industry = m.syms.map((s) => ind.get(s) ?? null);
  for (const n of world.names.values()) n.sector = null;
  world.asOf = m.days.findLastIndex((d) => d <= A.AFTER.lastDay);
  const results = m.syms.map((s) => A.mergeResults(ev.get(s)?.get("results-calendar") ?? [], ev.get(s)?.get("results") ?? [])), news = m.syms.map((s) => NEWS.flatMap((k) => ev.get(s)?.get(k) ?? []));
  const own = m.syms.map((s, i) => Int32Array.from([...(ev.get(s)?.get("results-calendar") ?? []), ...(ev.get(s)?.get("results") ?? []), ...news[i]]).sort());
  const quiet = (j, from, to) => !own[j].some((e) => e >= from && e <= to);
  return { m, world, industry, results, news, quiet };
}
export function allWaves(x, note = () => {}) {
  const leaders = x.m.syms.flatMap((_, i) => W.leadersOf(x.m, x.m.spy, i, x.results[i], x.news[i]));
  return W.wavesOf(x.m, x.industry, leaders, note).filter((w) => { const shut = touchesHeldBack(x.m.days[w.base], x.m.days[Math.min(w.z + 1, x.m.days.length - 1)]) || x.m.days[w.z] >= A.AFTER.lastDay; if (shut) note("held-back years, or too new"); return !shut; });
}
/** Followers with their like stocks: the same sector, another industry with no wave that day, no news of their own. */
function withLike(x, w, waving) {
  const f = W.followersOf(x.m, x.m.spy, x.industry, w, x.quiet);
  if (f.length < W.WAVE.least) return [];
  for (const y of f) y.like = L.likeAt(x.m, y.j, w.z, (k) => x.industry[k] !== w.industry && !waving.has(`${w.z}|${x.industry[k]}`) && x.quiet(k, w.base, w.z))?.ids ?? null;
  return f;
}
const waveKeys = (waves) => new Set(waves.map((w) => `${w.z}|${w.industry}`));

/** Prices calls by the bench, each once. */
export function pricer(x) {
  const kept = new Map();
  return (j, z, h) => { const k = (j * 4096 + z) * 32 + h; let r = kept.get(k); if (!r) { r = B.priceCall(x.world, { id: "", name: x.m.syms[j], seenAt: x.world.close[z] + NIGHT, hold: h }); if (r.last != null && touchesHeldBack(x.m.days[z], x.m.days[r.last])) r = { ...r, state: "refused", why: "held-back years" }; r = { state: r.state, why: r.why, before: r.before, after: r.after, spy: r.spy }; kept.set(k, r); } return r; };
}
/** One follower's row at one horizon: its result before and after costs, SPY's, and the mean of its like stocks. */
function rowOf(price, y, z, h, note) {
  const r = price(y.j, z, h);
  if (r.state !== "bought") { note(r.why ?? r.state); return null; }
  const g = (y.like ?? []).map((k) => price(k, z, h)).filter((q) => q.state === "bought").map((q) => q.before);
  if (g.length < L.LIKE.least) { note("fewer than three like stocks"); return null; }
  return { b: r.before, c: r.after, s: r.spy, l: mean(g) };
}
const stat = (rows, f, h) => B.statOf(rows.map((r) => ({ a: r.z, x: f(r) })), h);

function counts(dir, out) {
  const x = setting(dir), [left, note] = tally(), waves = allWaves(x, note), keys = waveKeys(waves), res = {};
  for (const [name, way] of [["up", 1], ["down", -1]]) {
    const g = Object.fromEntries(W.GROUPS.map((q) => [q.id, { calls: [0, 0], days: [new Set(), new Set()] }])), cause = {}, ind = {};
    let n = 0, thin = 0;
    for (const w of waves.filter((q) => q.way === way)) {
      const f = withLike(x, w, keys), late = x.m.days[w.z] >= W.WAVE.half ? 1 : 0, jump = Math.max(...w.leaders.map((y) => Math.abs(y.move)));
      if (!f.length) { thin++; continue; }
      n++; cause[w.leaders[0].cause] = (cause[w.leaders[0].cause] ?? 0) + 1; ind[w.industry] = (ind[w.industry] ?? 0) + 1;
      for (const y of f) if (y.like) { for (const q of W.GROUPS) if (q.in({ way, jump, own: y.own, heavier: y.heavier, size: w.size, again: w.again })) { g[q.id].calls[late]++; g[q.id].days[late].add(w.z); } }
    }
    res[name] = { waves: n, fewerThanThreeOthers: thin, cause, groups: Object.fromEntries(Object.entries(g).map(([k, v]) => [k, { calls: v.calls, days: v.days.map((s) => s.size) }])), mostOften: Object.entries(ind).sort((p, q) => q[1] - p[1]).slice(0, 8) };
  }
  writeFileSync(out, `${JSON.stringify({ registerId: ID, note: "Counts only: no price after the day of the news was read. Pairs are 2012 to 2018, and 2019 on.", leftOut: left, ...res }, null, 1)}\n`);
  console.log(JSON.stringify({ left, ...res }, null, 1));
}

/** The same waves moved to a session drawn by lot in the same year on which that industry had no wave within five: what the bench's error is when nothing happened. */
function power(dir, out) {
  const x = setting(dir), waves = allWaves(x), keys = waveKeys(waves), price = pricer(x), r = lots(20261230), res = {}, T = x.m.days.length;
  for (const h of W.WAVE.horizons) res[h] = [];
  const pick = waves.filter(() => r.u() < 0.3);
  for (const w of pick) {
    const y = x.m.days[w.z].slice(0, 4), days = []; for (let t = 1; t < T - 21; t++) if (x.m.days[t].startsWith(y)) days.push(t);
    let z = -1; for (let k = 0; k < 50 && z < 0; k++) { const t = days[r.int(days.length)]; if (t === undefined) break; let near = false; for (let d = -5; d <= 5; d++) if (keys.has(`${t + d}|${w.industry}`)) near = true; if (!near) z = t; }
    if (z < 0) continue;
    const f = withLike(x, { ...w, z, base: z - 1, leaders: w.leaders.map((q) => ({ ...q, base: z - 1, z })) }, keys);
    for (const q of f) for (const h of W.WAVE.horizons) { const o = q.like && !touchesHeldBack(x.m.days[z], x.m.days[z + h]) ? rowOf(price, q, z, h, () => {}) : null; if (o) res[h].push({ z, ...o }); }
  }
  const j = { note: `Days drawn by lot, seed 20261230, ${pick.length} of ${waves.length} waves moved; no price after a wave was read. The error is taken as it stands, with no credit for the waves not moved.`, h: {} };
  for (const h of W.WAVE.horizons) { const s = stat(res[h], (q) => q.b - q.l, h), c = mean(res[h].map((q) => q.b - q.c)); j.h[h] = { calls: s.calls, days: s.days, meanOverLike: s.mean, error: s.error, t: s.t, cost: c, smallestLeadStrict: s.error * (L.zOf(1 - 0.05 / 1000) + L.zOf(0.8)), smallestLeadAlone: s.error * (L.zOf(0.95) + L.zOf(0.8)) }; }
  writeFileSync(out, `${JSON.stringify(j, null, 1)}\n`); console.log(JSON.stringify(j, null, 1));
}

function registered() { if (!JSON.parse(readFileSync(new URL("../research/register.json", import.meta.url), "utf8")).entries.some((e) => e.id === ID)) throw new Error("not registered"); }
function onePart(dir, way, half, out) {
  registered();
  const x = setting(dir), waves = allWaves(x), keys = waveKeys(waves), price = pricer(x), sign = way === "up" ? 1 : -1, [left, note] = tally(), rows = [], C = x.m.C;
  for (const w of waves) {
    if (w.way !== sign || (x.m.days[w.z] >= W.WAVE.half) !== (half === "late")) continue;
    const f = withLike(x, w, keys), jump = Math.max(...w.leaders.map((y) => Math.abs(y.move)));
    for (const y of f) {
      if (!y.like) { note("fewer than three like stocks"); continue; }
      const gap = (j) => x.m.O[j][w.z + 1] / C[j][w.z] - 1, day = (j) => C[j][w.z] / C[j][w.base] - 1, g = y.like.map(gap).filter(Number.isFinite), d = y.like.map(day).filter(Number.isFinite);
      const row = { z: w.z, w: `${w.z}|${w.industry}`, s: x.m.syms[y.j], jump, own: y.own, heavier: y.heavier, size: w.size, again: w.again, cause: w.leaders[0].cause, sameDay: d.length ? day(y.j) - mean(d) : null, night: g.length && Number.isFinite(gap(y.j)) ? gap(y.j) - mean(g) : null, h: {} };
      for (const h of W.WAVE.horizons) {
        if (w.z + h >= x.m.days.length || touchesHeldBack(x.m.days[w.base], x.m.days[w.z + h])) { note(`${h}: held-back years`); continue; }
        const o = rowOf(price, y, w.z, h, (k) => note(`${h}: ${k}`)); if (o) row.h[h] = [o.b, o.c, o.s, o.l];
      }
      rows.push(row);
    }
  }
  writeFileSync(out, JSON.stringify({ way, half, left, rows })); console.log(way, half, rows.length, JSON.stringify(left), `${Math.round(process.memoryUsage().rss / 1e6)} MB`);
}

async function join(dir, out, files) {
  registered();
  const parts = files.map((f) => JSON.parse(readFileSync(f, "utf8"))), cells = [], left = {}, days = JSON.parse(readFileSync(`${dir}/board.json`, "utf8")).days, before = {};
  for (const p of parts) for (const [k, n] of Object.entries(p.left)) left[k] = (left[k] ?? 0) + n;
  for (const way of ["up", "down"]) {
    const all = parts.filter((p) => p.way === way).flatMap((p) => p.rows), sign = way === "up" ? 1 : -1, one = (f) => { const s = B.statOf(all.filter((r) => f(r) != null).map((r) => ({ a: r.z, x: f(r) })), 1); return { mean: s.mean, error: s.error, calls: s.calls, days: s.days, sameWay: part(all.filter((r) => f(r) != null), (r) => f(r) * sign > 0) }; };
    before[way] = { waves: new Set(all.map((r) => r.w)).size, followers: all.length, onTheDay: one((r) => r.sameDay), overnight: one((r) => r.night) };
    for (const h of W.WAVE.horizons) for (const g of W.GROUPS) {
      const rows = all.filter((r) => r.h[h] && g.in({ ...r, way: sign })).map((r) => ({ z: r.z, b: r.h[h][0], c: r.h[h][1], s: r.h[h][2], l: r.h[h][3] }));
      const buy = stat(rows, (r) => r.c - r.l, h), stay = stat(rows, (r) => r.b - r.l, h);
      const halves = (f) => [rows.filter((r) => days[r.z] < W.WAVE.half), rows.filter((r) => days[r.z] >= W.WAVE.half)].map((k) => { const u = stat(k, (r) => f(r) - r.l, h), v = stat(k, (r) => f(r) - r.s, h); return { calls: k.length, days: u?.days ?? 0, overLike: u?.mean ?? null, overSpy: v?.mean ?? null }; });
      cells.push({ way, group: g.id, what: g.what, h, calls: rows.length, days: buy.days, rose: part(rows, (r) => r.b > 0), fell: part(rows, (r) => r.b < 0), aheadOfLike: part(rows, (r) => r.b > r.l), aheadOfSpy: part(rows, (r) => r.b > r.s), overLike: stay.mean, error: stay.error, overLikeAfterCosts: buy.mean, overSpyAfterCosts: stat(rows, (r) => r.c - r.s, h).mean, cost: mean(rows.map((r) => r.b - r.c)), tBuy: buy.t, pBuy: buy.p ?? 1, tStay: stay.t, pStay: stay.t == null ? 1 : 1 - stay.p, halvesBuy: halves((r) => r.c), halvesStay: halves((r) => r.b) });
    }
  }
  const entries = JSON.parse(readFileSync(new URL("../research/register.json", import.meta.url), "utf8")).entries, { registerPs } = await import("./sig21.mjs"), S = await import("../src/lib/sig21/study.ts");
  const others = [...(await registerPs(entries.filter((e) => e.id !== ID))), ...new Array(S.MANY[S.BATCH_ID]).fill(1)], adj = bhAdjust([...cells.flatMap((c) => [c.pBuy, c.pStay]), ...others]);
  cells.forEach((c, k) => { c.buy = adj[2 * k]; c.stay = adj[2 * k + 1]; c.word = W.wordOf({ p: c.buy, halves: c.halvesBuy }, { p: c.stay, halves: c.halvesStay }); });
  writeFileSync(out, `${JSON.stringify({ registerId: ID, family: { own: 2 * cells.length, others: others.length }, leftOut: left, before, cells }, null, 1)}\n`);
  console.log(JSON.stringify(before));
  for (const c of cells) console.log(c.way.padEnd(5), c.group.padEnd(8), String(c.h).padStart(2), String(c.calls).padStart(7), String(c.days).padStart(5), (100 * c.rose).toFixed(1), (100 * c.aheadOfLike).toFixed(1), "like", (100 * c.overLike).toFixed(2), "±", (100 * c.error).toFixed(2), "after", (100 * c.overLikeAfterCosts).toFixed(2), "spy", (100 * c.overSpyAfterCosts).toFixed(2), "t", c.tStay?.toFixed(2), "p", c.buy.toFixed(3), c.stay.toFixed(3), c.halvesStay.map((q) => (100 * q.overLike).toFixed(2)).join("/"), c.word);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const [mode, dir, a, b, ...rest] = process.argv.slice(2);
  if (mode === "counts") counts(dir, a);
  else if (mode === "power") power(dir, a);
  else if (mode === "part") onePart(dir, a, b, rest[0]);
  else if (mode === "join") await join(dir, a, [b, ...rest]);
  else { console.error("usage: rise5-waves.mjs counts|power|part|join <list dir> ..."); process.exit(2); }
}
