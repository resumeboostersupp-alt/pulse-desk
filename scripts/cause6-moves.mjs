// cause6 (2026-12-30-cause6-drug-and-device-news): A, what stood beside the big one-day rises and falls of drug and device
// companies; B, what their stocks did on the days of every decision and posting, and after the first price one could get.
//   node --max-old-space-size=2600 --experimental-strip-types scripts/cause6-moves.mjs power <list dir> <extras.json> <events.json> <registers dir> <papers dir> <out.json>    no event is joined to a price
//   node ... scripts/cause6-moves.mjs score <the same> <out.json> [<rows.json>]    once, after the entry
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as X from "../src/lib/cause/around.ts";
import { resultOf } from "../src/lib/cause/trial-result.ts";
import * as B from "../src/lib/buytest/bench.ts";
import * as L from "../src/lib/rise/like.ts";
import * as Z from "../src/lib/rise/causes.ts";
import * as E from "../src/lib/rise/events.ts";
import { touchesHeldBack } from "../src/lib/rise/rises.ts";
import { windowDoubt } from "../src/lib/rise/bars.ts";
import { bhAdjust } from "../src/lib/multiple-testing.ts";
import { boardWorld, NIGHT } from "./buytest2-lib.mjs";
import { LAST, listedNow, ownPapers } from "./cause6-events.mjs";
import { filingsFrom, readEvents } from "./rise2-events.mjs";
import { rows as jsonRows } from "./rise2-match.mjs";
import { mainGoals, studies } from "./cause6-read.mjs";

export const ID = "2026-12-30-cause6-drug-and-device-news", FROM = "2019-01-02", HOLDS = [5, 21, 63], HALF = "2023-01-01", LEAST = { calls: 500, days: 200 }, Q = 0.05, APART = 20;
const mean = (a) => (a.length ? a.reduce((p, q) => p + q, 0) / a.length : null), mid = (a) => { const s = [...a].sort((p, q) => p - q), n = s.length; return n ? (n % 2 ? s[n >> 1] : (s[n / 2 - 1] + s[n / 2]) / 2) : null; }, tally = (l, f) => l.reduce((o, x) => { const k = f(x); o[k] = (o[k] ?? 0) + 1; return o; }, {});
const stat = (rows, f, h) => B.statOf(rows.map((r) => ({ a: r.t, x: f(r) })), h);
const BANDS = ["jumped", "rose", "hardly", "slipped", "fell"];

async function load([dir, extras, events, raw, papersDir]) {
  const { m, world } = boardWorld(dir), listed = await listedNow(m), maker = new Set(listed.filter((x) => x.maker).map((x) => x.s)), ev = JSON.parse(readFileSync(events, "utf8")), all = studies(raw);
  const resultFor = (id) => { const s = all.get(id); return resultOf(mainGoals(s), s.protocolSection.designModule?.studyType); };
  for (const e of ev.events) if (e.kind === "results-posted") e.result = X.together(e.items.map((f) => resultFor(f.id)));
  world.asOf = m.days.findLastIndex((d) => d <= LAST);
  return { m, world, maker, ev, row: new Map(m.syms.map((s, i) => [s, i])), from: filingsFrom(dir), held: readEvents(dir), papers: ownPapers(dir, papersDir, m.days), extras: JSON.parse(readFileSync(extras, "utf8")), start: m.days.findIndex((d) => d >= FROM) };
}
/** Sessions of each stock on which each thing can stand. */
function spots(k) {
  const on = k.m.syms.map(() => new Map()), add = (s, what, ...t) => { const i = k.row.get(s); if (i !== undefined) for (const x of t) (on[i].get(what) ?? on[i].set(what, new Set()).get(what)).add(x); }, told = new Set();
  for (const e of k.ev.events) for (const f of e.items) if (X.DECISIONS.includes(e.kind)) { add(e.s, "decision told", e.t, f.t); told.add(`${f.kind}|${f.id}|${f.day}`); }
  for (const f of k.ev.found) if (f.kind === "results-posted") add(f.s, "trial posted", f.t); else if (f.kind === "device-cleared") add(f.s, "cleared", f.t); else if (!told.has(`${f.kind}|${f.id}|${f.day}`)) add(f.s, "decision", f.t);
  for (const [s, ks] of k.held) for (const [kind, t] of ks) if (kind === "results" || kind === "results-calendar") add(s, "results", ...t); else if (kind !== "other-news" && E.NEWS.includes(kind)) add(s, "other paper", ...t);
  for (const [s, t] of k.papers) add(s, "news paper", ...t);
  return (i, t) => new Set(X.BESIDE.map(([w]) => w).filter((w) => on[i].get(w)?.has(t) || on[i].get(w)?.has(t - 1)));
}
function movesOf(k, sign) {
  const { m } = k, bad = new Set(jsonRows(k.dir, "second-disagrees").filter((r) => r.w === 1).map((r) => `${r.s}|${r.to}`)), out = { list: [], doubt: 0, noFilings: 0 };
  for (const x of X.bigMoves(m, m.spy, sign, (i) => k.maker.has(m.syms[i]), k.start)) {
    const s = m.syms[x.i], a = m.days[x.t - 1], t = m.days[x.t];
    if (t > LAST) continue;
    if (bad.has(`${s}|${t}`) || windowDoubt({ doubts: m.doubts[x.i] }, a, t)) { out.doubt++; continue; }
    if (!((k.from.get(s) ?? Infinity) <= x.t - 2)) { out.noFilings++; continue; }
    out.list.push(x);
  }
  return out;
}
function priced(k, list, h, note = () => {}) {
  const { m, world } = k, out = [];
  for (const x of list) {
    const r = B.priceCall(world, { id: "", name: x.s, seenAt: world.close[x.t] + NIGHT, hold: h });
    if (x.t + h >= m.days.length || m.days[x.t + h] > LAST || touchesHeldBack(m.days[Math.min(x.d ?? x.t, x.t) - 1], m.days[r.last ?? x.t + h])) { note("touches 2023, 2024 or the newest days"); continue; }
    if (r.state !== "bought") { note(r.why ?? r.state); continue; }
    if (r.like == null) { note("fewer than three like stocks"); continue; }
    out.push({ s: x.s, t: x.t, b: r.before, c: r.after, l: r.like, m: r.spy });
  }
  return out;
}
const GROUPS = { "trial posted": (e) => e.kind === "results-posted", "trial met": (e) => e.result === "met", "trial missed": (e) => e.result === "missed", "trial mixed or not told": (e) => e.kind === "results-posted" && e.result !== "met" && e.result !== "missed", approved: (e) => ["new-drug", "new-use", "device-approved"].includes(e.kind), "new drug": (e) => e.kind === "new-drug", "new use": (e) => e.kind === "new-use", "device approved": (e) => e.kind === "device-approved", cleared: (e) => e.kind === "device-cleared", rejection: (e) => e.kind === "rejection" };
export const JUDGED = ["trial posted"];

async function main([mode, ...files]) {
  const out = files[5], k = await load(files); k.dir = files[0];
  const { m } = k, res = { registerId: ID, makers: [...k.maker].filter((s) => k.row.has(s)).length }, open = (t) => t > k.start && m.days[t] <= LAST && !touchesHeldBack(m.days[t - 1], m.days[t]);
  if (mode === "power") {
    res.note = "No event was joined to a price: each event's stock was read 30 sessions before the event, or 30 after when that day is closed or near another event."; res.groups = {};
    const near = new Map(); for (const e of k.ev.events) near.set(e.s, [...(near.get(e.s) ?? []), e.t]);
    for (const [g, f] of Object.entries(GROUPS)) {
      const l = k.ev.events.filter(f), days = l.flatMap((e) => { const t = [e.t - 30, e.t + 30, e.t - 45, e.t + 45].find((x) => x > 0 && x < m.days.length && open(x) && !near.get(e.s).some((y) => Math.abs(y - x) <= 5)); return t === undefined ? [] : [{ s: e.s, t }]; }), r = (res.groups[g] = { events: l.length, halves: [l.filter((e) => m.days[e.t] < HALF), l.filter((e) => m.days[e.t] >= HALF)].map((z) => ({ events: z.length, days: new Set(z.map((e) => e.t)).size })), h: {} });
      const w = days.flatMap(({ s, t }) => { const i = k.row.get(s), x = i === undefined ? null : X.around({ t, d: t }, m.C[i], m.O[i], m.spy, m.spyO); return x ? [x.move] : []; });
      r.ordinary = { days: w.length, jumped: w.filter((x) => x >= X.LINE).length, fell: w.filter((x) => x <= -X.LINE).length, hardly: mean(w.map((x) => (Math.abs(x) < X.HARDLY ? 1 : 0))) };
      for (const h of HOLDS) { const p = priced(k, days, h), s = stat(p, (z) => z.b - z.l, h); r.h[h] = { calls: p.length, days: s?.days, error: s?.error, cost: mean(p.map((z) => z.b - z.c)), smallestLeadStrict: s?.error ? s.error * (L.zOf(1 - Q / 1000) + L.zOf(0.8)) : null }; }
    }
    const up = movesOf(k, 1), down = movesOf(k, -1), n = (z) => ({ main: tally(z.list.filter((x) => x.main), (x) => m.days[x.t].slice(0, 4)), small: tally(z.list.filter((x) => !x.main), (x) => m.days[x.t].slice(0, 4)), doubt: z.doubt, noFilings: z.noFilings }); res.moves = { rises: n(up), falls: n(down) };
    // the rises by this program are the rises of the stored list
    const had = new Set(["main", "small"].flatMap((f) => jsonRows(k.dir, f)).filter((r) => r.w === 1 && (r.holder ?? "today") === "today" && k.maker.has(r.s) && r.to >= FROM && r.to <= LAST).map((r) => `${r.s}|${r.to}`)), mine = new Set(up.list.map((x) => `${m.syms[x.i]}|${m.days[x.t]}`));
    res.moves.sameAsStoredList = { both: [...mine].filter((x) => had.has(x)).length, onlyHere: [...mine].filter((x) => !had.has(x)).length, onlyThere: [...had].filter((x) => !mine.has(x) && (k.from.get(x.split("|")[0]) ?? Infinity) <= m.days.indexOf(x.split("|")[1]) - 2).length };
  } else {
    const entries = JSON.parse(readFileSync(new URL("../research/register.json", import.meta.url), "utf8")).entries;
    if (!entries.some((e) => e.id === ID)) throw new Error("not registered");
    if (existsSync(out)) throw new Error("scored already: a stored score is never made again");
    const look = spots(k), sides = { rises: movesOf(k, 1), falls: movesOf(k, -1) }, big = m.syms.map(() => []); for (const z of Object.values(sides)) for (const x of z.list) big[x.i].push(x.t);
    const keep = { A: [], B: [], after: {} };
    // ---- A
    const memo = new Map(), usual = (i, y, main) => { const id = `${i}|${y}|${main}`; if (memo.has(id)) return memo.get(id); const s = m.syms[i], l = []; for (let t = Math.max(k.start + 1, (k.from.get(s) ?? Infinity) + 2); t < m.days.length; t++) if (m.days[t].startsWith(y) && open(t) && m.C[i][t] > 0 && m.C[i][t - 1] > 0 && L.tradeable(m, i, t - 1) === main && !big[i].some((x) => Math.abs(x - t) <= APART)) l.push(look(i, t)); memo.set(id, l); return l; };
    res.A = {};
    for (const [side, z] of Object.entries(sides)) for (const main of [true, false]) {
      const l = z.list.filter((x) => x.main === main).map((x) => {
        const day = usual(x.i, m.days[x.t].slice(0, 4), main), has = look(x.i, x.t);
        const like = main ? L.likeAt(m, x.i, x.t - 1, (j) => k.maker.has(m.syms[j]) && (k.from.get(m.syms[j]) ?? Infinity) <= x.t - 2 && m.C[j][x.t] > 0 && !big[j].includes(x.t))?.ids.map((j) => look(j, x.t)) ?? [] : [];
        keep.A.push({ s: m.syms[x.i], day: m.days[x.t], side, main, over: x.over, has: [...has], first: X.firstOf(has), ordinary: day.length, like: like.length });
        return { month: m.days[x.t].slice(0, 7), has, day, like };
      });
      const pair = (f, other) => { const u = l.filter((r) => r[other].length); return u.length < 30 ? { n: u.length } : { n: u.length, ...E.monthRange(u.map((r) => ({ month: r.month, x: f(r.has) ? 1 : 0, y: mean(r[other].map((q) => (f(q) ? 1 : 0))) }))) }; };
      const line = (f) => ({ moves: l.filter((r) => f(r.has)).length, ordinaryDays: pair(f, "day"), likeStocks: main ? pair(f, "like") : null });
      res.A[`${side}, ${main ? "main" : "small"}`] = { moves: l.length, doubt: z.doubt, noFilings: z.noFilings, beside: Object.fromEntries(X.BESIDE.map(([w]) => [w, line((q) => q.has(w))])), first: Object.fromEntries([...X.BESIDE.map(([w]) => [w, line((q) => X.firstOf(q) === w)]), ["nothing we hold", line((q) => X.firstOf(q) === null)]]) };
    }
    // ---- B: on the day
    const sales = (i, t) => { const h = k.held.get(m.syms[i]); return ["offering", "share-sale", "financing"].some((w) => Z.hit(h?.get(w), t, t + 2)); };
    for (const e of k.ev.events) {
      const i = k.row.get(e.s); if (i === undefined || !open(Math.min(e.d, e.t)) || !open(e.t)) continue;
      const a = Math.min(e.d, e.t) - 1, x = X.around(e, m.C[i], m.O[i], m.spy, m.spyO); if (!x) continue;
      if (windowDoubt({ doubts: m.doubts[i] }, m.days[a], m.days[e.t])) continue;
      const v = Z.valueThen(k.extras.shares[e.s], m.C[i], m.P[i], a), was = a >= 63 ? Z.over(m.C[i], m.spy, a - 63, a) : NaN, sw = L.swingAt(m.C[i], a);
      keep.B.push({ s: e.s, kind: e.kind, result: e.result ?? null, d: m.days[e.d], t: m.days[e.t], ids: e.items.map((f) => f.id), move: x.move, open: x.open, value: Z.valueBand(v), run: Number.isFinite(was) ? was : null, swing: Number.isFinite(sw) ? sw : null, sale: sales(i, e.t), saleHeld: (k.from.get(e.s) ?? Infinity) <= a });
    }
    const say = (l) => { const n = tally(l, (x) => X.bandOf(x.move)), far = l.filter((x) => Math.abs(x.move) >= X.LINE && x.open != null); return { n: l.length, stocks: new Set(l.map((x) => x.s)).size, ...Object.fromEntries(BANDS.map((b) => [b, n[b] ?? 0])), up: l.filter((x) => x.move > 0).length, middle: mid(l.map((x) => x.move)), middleSize: mid(l.map((x) => Math.abs(x.move))), bigMoves: { n: far.length, middleShareThereAtOpen: mid(far.map((x) => Math.log1p(x.open) / Math.log1p(x.move))) } }; };
    const rowKind = (r) => ({ kind: r.kind, result: r.result ?? undefined }); res.B = { day: {}, state: {}, sales: {} };
    for (const [g, f] of Object.entries(GROUPS)) {
      const l = keep.B.filter((r) => f(rowKind(r))); res.B.day[g] = say(l);
      const by = (key) => Object.fromEntries(Object.entries(Object.groupBy(l, key)).map(([z, q]) => [z, say(q)]));
      res.B.state[g] = { value: by((r) => r.value), run: by((r) => (r.run == null ? "not known" : r.run < -0.2 ? "down over 20% in 63 sessions" : r.run > 0.2 ? "up over 20% in 63 sessions" : "between")), swing: by((r) => (r.swing == null ? "not known" : r.swing < 0.02 ? "daily swing under 2%" : r.swing < 0.04 ? "2 to 4%" : "4% or more")) };
      const h = l.filter((r) => r.saleHeld); res.B.sales[g] = { n: h.length, sale: h.filter((r) => r.sale).length, jumped: h.filter((r) => r.move >= X.LINE).length, jumpedAndSale: h.filter((r) => r.move >= X.LINE && r.sale).length };
    }
    // every matched decision on its own day and the next, paper or not: the guard against choosing by the paper
    const once = new Map(k.ev.found.filter((f) => f.kind !== "results-posted").map((f) => [`${f.s}|${f.kind}|${f.t}`, f])), whole = [];
    for (const f of once.values()) { const i = k.row.get(f.s); if (i === undefined || !open(f.t) || f.t + 1 >= m.days.length || !open(f.t + 1)) continue; const x = X.around({ d: f.t, t: f.t + 1 }, m.C[i], m.O[i], m.spy, m.spyO); if (x && !windowDoubt({ doubts: m.doubts[i] }, m.days[f.t - 1], m.days[f.t + 1])) whole.push({ s: f.s, kind: f.kind, ...x }); }
    res.B.everyMatchedDecision = Object.fromEntries(Object.entries(GROUPS).filter(([g]) => !g.startsWith("trial")).map(([g, f]) => [g, say(whole.filter((r) => f(r)))]));
    // ---- B: after the first price one could get
    res.B.after = {}; const cells = [];
    for (const [g, f] of Object.entries(GROUPS)) for (const h of HOLDS) {
      const left = {}, r = priced(k, k.ev.events.filter(f), h, (w) => { left[w] = (left[w] ?? 0) + 1; }); (keep.after[g] ??= {})[h] = r;
      const buy = stat(r, (x) => x.c - x.l, h), fall = stat(r, (x) => x.b - x.l, h);
      const halves = [r.filter((x) => m.days[x.t] < HALF), r.filter((x) => m.days[x.t] >= HALF)].map((z) => ({ calls: z.length, days: new Set(z.map((x) => x.t)).size, afterCostsOverLike: stat(z, (x) => x.c - x.l, h)?.mean ?? null, afterCostsOverSpy: stat(z, (x) => x.c - x.m, h)?.mean ?? null, overLike: stat(z, (x) => x.b - x.l, h)?.mean ?? null, overSpy: stat(z, (x) => x.b - x.m, h)?.mean ?? null }));
      const c = { group: g, h, calls: r.length, days: buy?.days ?? 0, leftOut: left, overLike: fall?.mean ?? null, error: fall?.error ?? null, afterCostsOverLike: buy?.mean ?? null, cost: mean(r.map((x) => x.b - x.c)), aheadOfLike: mean(r.map((x) => (x.b > x.l ? 1 : 0))), middle: mid(r.map((x) => x.b)), middleLike: mid(r.map((x) => x.l)), pBuy: buy?.p ?? 1, pFall: fall?.p == null ? 1 : 1 - fall.p, halves };
      (res.B.after[g] ??= {})[h] = c; if (JUDGED.includes(g)) cells.push(c); else c.word = "described, too few to tell";
    }
    const { registerPs } = await import("./sig21.mjs"), S = await import("../src/lib/sig21/study.ts"), others = [...(await registerPs(entries.filter((e) => e.id !== ID))), ...new Array(S.MANY[S.BATCH_ID]).fill(1)], adj = bhAdjust([...cells.flatMap((c) => [c.pBuy, c.pFall]), ...others]);
    res.family = { own: 2 * cells.length, others: others.length };
    cells.forEach((c, n) => { c.buy = adj[2 * n]; c.fall = adj[2 * n + 1]; const thin = c.halves.some((x) => x.calls < LEAST.calls || x.days < LEAST.days);
      c.word = thin ? "too few to tell" : c.buy <= Q && c.halves.every((x) => x.afterCostsOverLike > 0 && x.afterCostsOverSpy > 0) ? "holds up as a rise" : c.fall <= Q && c.halves.every((x) => x.overLike < 0 && x.overSpy < 0) ? "holds up as a fall" : "did not hold up"; });
    if (files[6]) writeFileSync(files[6], JSON.stringify(keep));
  }
  const text = JSON.stringify(res, (key, v) => (typeof v === "number" && !Number.isInteger(v) ? Number(v.toPrecision(6)) : v), 1);
  writeFileSync(out, `${text}\n`); console.log(text.length);
}
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await main(process.argv.slice(2));
