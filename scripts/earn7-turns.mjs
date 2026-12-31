// earn7 (2026-12-31-earn7-do-turns-pay): do stocks go on rising after a good turn in their reported figures, and falling after a
// bad one? Reads the site's own exports and the stored prices, both OUTSIDE the repository. No request.
//   node --max-old-space-size=2600 --experimental-strip-types scripts/earn7-turns.mjs counts <exports dir> <list dir> <out.json>   events and like stocks; no price after an event is read
//   node ... scripts/earn7-turns.mjs events <exports dir> <list dir> <out.json>     the events and like stocks alone, to lay beside the second program's; no price after an event
//   node ... scripts/earn7-turns.mjs check <first.json> <second.json>               every difference between the two programs, named
//   node ... scripts/earn7-turns.mjs score <exports dir> <list dir> <out.json>      the registered run: ONLY on the integrator's word (EARN7_GO=yes)
//   node ... scripts/earn7-turns.mjs made <none|good|bad|late> <seed> <dir>         a made-up market with the answer known, as files for both programs
//   node ... scripts/earn7-turns.mjs try <dir> <out.json>                           the same program on it
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { bhAdjust } from "../src/lib/multiple-testing.ts";
import * as A from "../src/lib/rise/after.ts";
import * as L from "../src/lib/rise/like.ts";
import * as T from "../src/lib/trends/after-turn.ts";
import { companies } from "./earn6-count.mjs";
import { doubter, readMarket } from "./rise3-after.mjs";

const tally = () => { const n = {}; return [n, (k) => { n[k] = (n[k] ?? 0) + 1; }]; };
const plain = (s) => String(s ?? "").toUpperCase().replace(/[-/ ]/g, ".");
/** The first session after a day; past the last day held: -1. */
export const after = (days) => (day) => { let lo = 0, hi = days.length; while (lo < hi) { const m = (lo + hi) >> 1; if (days[m] <= day) lo = m + 1; else hi = m; } return lo < days.length ? lo : -1; };
/** Every event of every stock held, with its like stocks: chosen at the close before the entry, none with a turn of its own within 20 sessions. */
export function allEvents(m, cos, count) {
  const at = new Map(m.syms.map((s, i) => [plain(s), i])), next = after(m.days), out = []; let noPrice = 0;
  for (const c of cos.values()) { const i = at.get(plain(c.symbol)); if (i === undefined) { noPrice++; continue; } out.push(...T.eventsOf(i, T.turnsOf(c.quarters, count), next)); }
  const own = m.syms.map(() => []); for (const e of out) own[e.i].push(e.entry);
  out.sort((p, q) => p.entry - q.entry || p.i - q.i);
  for (const e of out) e.like = T.shut(m, e, T.PAY.horizons[0]) ? null : L.likeAt(m, e.i, e.entry - 1, (j) => L.eventFree(own[j], e.entry));
  return { events: out, noPrice };
}
/** An event as both programs write it. */
export const told = (m, e) => ({ s: m.syms[e.i], entry: m.days[e.entry], turns: e.turns.map((t) => `${t.key} ${t.way} ${t.end}`).sort(), side: e.side, first: e.first, like: e.like?.ids.map((j) => m.syms[j]) ?? null });
/** Every difference between the two programs' answers, named. `a` is this program's, `b` the second's. */
export function differences(a, b) {
  const out = [], key = (e) => `${e.s} ${e.entry}`, near = (x, y) => x === y || (typeof x === "number" && typeof y === "number" && Math.abs(x - y) <= 1e-6 * Math.max(1e-3, Math.abs(x))), B = new Map(b.events.map((e) => [key(e), e]));
  for (const e of a.events) { const o = B.get(key(e)); B.delete(key(e)); if (!o) out.push(`${key(e)}: only in the first`); else for (const k of ["turns", "side", "first", "like"]) if (JSON.stringify(e[k]) !== JSON.stringify(o[k])) out.push(`${key(e)} ${k}: ${JSON.stringify(e[k])} against ${JSON.stringify(o[k])}`); }
  for (const k of B.keys()) out.push(`${k}: only in the second`);
  if (a.main) for (const k of ["n", "months", "mean", "t", "word"]) if (!near(a.main[k], b.main[k])) out.push(`main ${k}: ${a.main[k]} against ${b.main[k]}`);
  if (a.cells) { const C = new Map(b.cells.map((c) => [`${c.group} ${c.h}`, c])); for (const c of a.cells) { const o = C.get(`${c.group} ${c.h}`) ?? {}; for (const k of ["n", "months", "overLike", "overSpy", "cost", "tBuy", "tAvoid", "buy", "avoid", "word"]) if (!near(c[k], o[k])) out.push(`${c.group} ${c.h} ${k}: ${c[k]} against ${o[k]}`); } }
  return { events: a.events.length, cells: a.cells?.length ?? 0, differences: out };
}
const yearMonth = (d) => Number(d.slice(0, 4)) * 12 + Number(d.slice(5, 7));
export function countAll(m, cos) {
  const [left, no] = tally(), { events, noPrice } = allEvents(m, cos, no), at = {};
  for (const h of T.PAY.horizons) {
    const [why, note] = tally(), open = events.filter((e) => { const w = T.shut(m, e, h); if (w) note(w); return !w; }), like = open.filter((e) => e.like), of = (g) => { const k = like.filter(g.in), H = T.PAY.half, n = (f) => { const z = k.filter((e) => f(m.days[e.entry])); return [z.length, new Set(z.map((e) => yearMonth(m.days[e.entry]))).size]; }; return { n: k.length, stocks: new Set(k.map((e) => e.i)).size, months: n(() => true)[1], before: n((d) => d < H), from: n((d) => d >= H) }; };
    at[h] = { open: open.length, withLike: like.length, leftOut: why, groups: Object.fromEntries(T.GROUPS.map((g) => [g.id, of(g)])), main: of({ key: null, in: (e) => e.first && e.side !== 0 }), mixed: like.filter((e) => e.first && e.side === 0).length };
  }
  const years = {}; for (const e of events) if (e.like) years[m.days[e.entry].slice(0, 4)] = (years[m.days[e.entry].slice(0, 4)] ?? 0) + 1;
  return { registerId: T.PAY.id, companiesWithoutPrices: noPrice, companies: cos.size, events: events.length, turnsLeftOut: left, years, at };
}
export function scoreAll(m, cos, others) {
  const bad = doubter(m), { events } = allEvents(m, cos, () => {}), rowsAt = {}, left = {};
  for (const h of T.PAY.horizons) {
    const [why, note] = tally(), rows = []; left[h] = why;
    for (const e of events) {
      const w = T.shut(m, e, h); if (w) { note(w); continue; }
      if (!e.like) { note("fewer than three like stocks"); continue; }
      const x = { base: e.entry - 1, entry: e.entry }, o = A.outAt(m, e.i, x, h, e.like.ids, bad, note); if (!o) continue;
      if (o.like == null) { note("fewer than three like stocks with a price"); continue; }
      rows.push({ move: 0, prior: null, price: m.P[e.i][e.entry - 1], dollars: m.D[e.i][e.entry - 1], ...o, e, side: e.side, month: yearMonth(m.days[e.entry]), day: m.days[e.entry] });
    }
    rowsAt[h] = rows;
  }
  if (process.env.EARN7_EACH) writeFileSync(process.env.EARN7_EACH, JSON.stringify(rowsAt[T.PAY.main].map((q) => [m.syms[q.e.i], q.day, q.r, q.spy, q.like])));
  const cut = A.clipOf(rowsAt[T.PAY.main].map((q) => q.r - q.like)), main = T.mainOf(rowsAt[T.PAY.main].filter((q) => q.e.first && q.side !== 0), cut);
  return { registerId: T.PAY.id, main, cells: T.cellsOf(rowsAt, bhAdjust, others), events: events.map((e) => told(m, e)), family: { own: 2 * T.GROUPS.length * T.PAY.horizons.length, others: others.length }, leftOut: left };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const [mode, a, b, c] = process.argv.slice(2), save = (f, x) => writeFileSync(f, `${JSON.stringify(x, null, 1)}\n`);
  if (mode === "counts") { const r = countAll(readMarket(b), companies(a)); save(c, r); console.log(JSON.stringify(r), `${Math.round(process.memoryUsage().rss / 1e6)} MB`); }
  else if (mode === "events") { const m = readMarket(b), { events } = allEvents(m, companies(a), () => {}); writeFileSync(c, JSON.stringify({ events: events.map((e) => told(m, e)) })); console.log(events.length, "events"); }
  else if (mode === "check") { const d = differences(JSON.parse(readFileSync(a, "utf8")), JSON.parse(readFileSync(b, "utf8"))); console.log(JSON.stringify({ ...d, differences: d.differences.length })); for (const x of d.differences.slice(0, 20)) console.log(x.slice(0, 300)); if (d.differences.length) process.exitCode = 1; }
  else if (mode === "score") {
    if (process.env.EARN7_GO !== "yes") throw new Error("the registered run waits for the integrator's word");
    if (existsSync(c)) throw new Error("scored already: once is all the entry allows");
    const entries = JSON.parse(readFileSync(new URL("../research/register.json", import.meta.url), "utf8")).entries; if (!entries.some((e) => e.id === T.PAY.id)) throw new Error("not registered");
    const { registerPs } = await import("./sig21.mjs"), others = await registerPs(entries.filter((e) => e.id !== T.PAY.id)), { events, ...r } = scoreAll(readMarket(b), companies(a), others); save(c, { ...r, events: events.length }); writeFileSync(`${c}.events.json`, JSON.stringify({ ...r, events })); console.log(JSON.stringify(r.main), r.cells.map((x) => `${x.group} ${x.h}: ${x.word}`).join("; "));
  } else if (mode === "made") { const M = await import("./earn7-made.mjs"); M.write(c, a, Number(b)); console.log("written"); }
  else if (mode === "try") { const r = scoreAll(readMarket(a), companies(a), []); save(b, r); console.log(JSON.stringify(r.main)); }
  else { console.error("counts | events | check | score | made | try"); process.exit(2); }
}
