// rise5 item 27 (2026-12-30-rise5-crash-rebounds): what led the way back after the market's falls of 10% or more, what
// could be seen about it on the day of the turn, and whether that held in the next falls. Trades go through the shared
// bench (buytest/bench.ts).
//   node --max-old-space-size=3000 --experimental-strip-types scripts/rise5-crashes.mjs falls <list dir> <out.json>    dates from SPY alone, stocks counted, and the spread on ordinary days
//   node ... scripts/rise5-crashes.mjs learn <list dir> <learned.json>                          the falls before 2020: which traits carried
//   node ... scripts/rise5-crashes.mjs judge <list dir> <learned.json> <judged.json>            the later falls, once, with the traits chosen
//   node ... scripts/rise5-crashes.mjs look <list dir> <look.json>                             looking back from each lowest close, after the judging
// Prices stay in the list dir, outside the repository. No request.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as A from "../src/lib/rise/after.ts";
import * as C from "../src/lib/rise/crashes.ts";
import * as L from "../src/lib/rise/like.ts";
import * as B from "../src/lib/buytest/bench.ts";
import { lots } from "../src/lib/buytest/worlds.ts";
import { bhAdjust } from "../src/lib/multiple-testing.ts";
import { touchesHeldBack } from "../src/lib/rise/rises.ts";
import { boardWorld, NIGHT } from "./buytest2-lib.mjs";
import { doubter } from "./rise3-after.mjs";

export const ID = "2026-12-30-rise5-crash-rebounds";
/** Falls whose high came before this day teach; the others judge. */
export const JUDGED_FROM = "2020-01-01";
const mean = (a) => (a.length ? a.reduce((p, q) => p + q, 0) / a.length : null), part = (a, f) => (a.length ? a.filter(f).length / a.length : null), mid = (a) => { const s = [...a].sort((p, q) => p - q), n = s.length; return n ? (n % 2 ? s[n >> 1] : (s[n / 2 - 1] + s[n / 2]) / 2) : null; };
const save = (f, x) => writeFileSync(f, `${JSON.stringify(x, null, 1)}\n`);

export function setting(dir) {
  const { m, world } = boardWorld(dir);
  world.asOf = m.days.findLastIndex((d) => d <= A.AFTER.lastDay);
  return { m, world, falls: C.fallsOf(m.spy) };
}
export const nameOf = (m, f) => `${m.days[f.high].slice(0, 7)} to ${m.days[f.low].slice(0, 7)}`;
const board = (m, a) => m.syms.flatMap((_, i) => (L.tradeable(m, i, a) ? [i] : []));
function priced(x, i, a, h) {
  const r = B.priceCall(x.world, { id: `${x.m.syms[i]} ${a}`, name: x.m.syms[i], seenAt: x.world.close[a] + NIGHT, hold: h });
  return r.last != null && touchesHeldBack(x.m.days[a], x.m.days[r.last]) ? { ...r, state: "refused", why: "held-back years" } : r;
}
/** Could a window of h sessions after turn a be read: over by the last day, and not in the closed years? */
const readable = (m, a, h) => a + h < m.days.length && m.days[a + h] <= A.AFTER.lastDay && !touchesHeldBack(m.days[a], m.days[a + h]);
const before = (m, falls, k) => (k > 0 && !touchesHeldBack(m.days[falls[k - 1].low], m.days[Math.min(m.days.length - 1, falls[k - 1].low + 63)]) ? falls[k - 1].low : null);

function fallsMode(dir, out) {
  const x = setting(dir), { m, falls } = x, list = falls.map((f) => ({ fall: nameOf(m, f), high: m.days[f.high], crossed: m.days[f.crossed], low: m.days[f.low], depth: f.depth, back: f.back == null ? null : touchesHeldBack(m.days[f.high], m.days[f.back]) ? "after 2022" : m.days[f.back], role: m.days[f.high] < JUDGED_FROM ? "learn" : "judge", turns: f.turns.map((a) => ({ day: m.days[a], stocks: board(m, a).length, read21: readable(m, a, 21), read63: readable(m, a, 63) })) }));
  // ordinary days: the fifth that swings most against the average stock, on days in no fall and more than 63 sessions before one
  const calm = [], r = lots(20261230); for (let t = 260; t < m.days.length - 64; t++) if (m.spy[t] > 0 && readable(m, t, 63) && !falls.some((f) => t + 63 >= f.high && t <= (f.back ?? Infinity))) calm.push(t);
  const spread = {};
  for (const h of C.CRASH.horizons) {
    const v = [];
    for (let n = 0; n < 60; n++) { const a = calm[r.int(calm.length)], ids = board(m, a), sw = new Map(ids.map((i) => [i, L.swingAt(m.C[i], a)])), g = (z) => mean(z.map((i) => m.C[i][a + h] / m.O[i][a + 1] - 1).filter(Number.isFinite)), sp = m.spy[a + h] / m.spyO[a + 1] - 1; const top = g(C.fifth(ids, (i) => sw.get(i), (i) => m.syms[i], "high")), all = g(ids); if ([top, all, sp].every(Number.isFinite)) v.push([top - sp, top - all, all - sp]); }
    const sd = (k) => { const z = v.map((q) => q[k]), u = mean(z); return Math.sqrt(z.reduce((p, q) => p + (q - u) ** 2, 0) / (z.length - 1)); };
    spread[h] = { days: v.length, wildFifthOverSpy: sd(0), wildFifthOverAverageStock: sd(1), averageStockOverSpy: sd(2) };
  }
  save(out, { registerId: ID, note: "Falls and turns from SPY's closes alone. No stock's price after a turn was read. The spread is of ordinary days, in no fall.", falls: list, spreadOnOrdinaryDays: spread });
  console.log(JSON.stringify(list, null, 1), JSON.stringify(spread, null, 1));
}
function registered() { if (!JSON.parse(readFileSync(new URL("../research/register.json", import.meta.url), "utf8")).entries.some((e) => e.id === ID)) throw new Error("not registered"); }
/** Every turn of the falls of one role with its stocks, what was known, and what the bench made of each. */
function turnsOf(x, role, h) {
  const { m, falls } = x, out = [];
  falls.forEach((f, k) => { if ((m.days[f.high] < JUDGED_FROM ? "learn" : "judge") !== role) return; for (const a of f.turns) {
    if (!readable(m, a, h)) continue;
    const ids = board(m, a), known = new Map(ids.map((i) => [i, C.traitsAt(m, m.spy, i, f, a, before(m, falls, k))])), r = new Map(ids.map((i) => [i, priced(x, i, a, h)]));
    out.push({ fall: nameOf(m, f), a, ids, known, r });
  } });
  return out;
}
const ok = (r) => r.state === "bought";
const byFall = (t) => { const o = new Map(); for (const z of t) o.set(z.fall, [...(o.get(z.fall) ?? []), z]); return o; };

function learn(dir, out) {
  registered();
  if (existsSync(out)) throw new Error("the learning was run before");
  const x = setting(dir), res = {};
  let chosen = null;
  for (const h of [63, 21]) {
    const perTurn = turnsOf(x, "learn", h).map((z) => { const ids = z.ids.filter((i) => ok(z.r.get(i))); return { fall: z.fall, day: x.m.days[z.a], stocks: ids.length, averageStock: mean(ids.map((i) => z.r.get(i).before)), spy: mean(ids.map((i) => z.r.get(i).spy)), r: Object.fromEntries(C.TRAIT_IDS.map((t) => [t, C.together(ids.map((i) => z.known.get(i)[t]), ids.map((i) => z.r.get(i).before))?.r ?? null])) }; });
    const perFall = [...byFall(perTurn)].map(([fall, z]) => ({ fall, r: Object.fromEntries(C.TRAIT_IDS.map((t) => { const v = z.map((q) => q.r[t]).filter((q) => q != null); return [t, v.length ? mean(v) : null]; })) }));
    res[h] = { perTurn, perFall };
    if (h === 63) chosen = C.choose(perFall.map((q) => q.r));
  }
  save(out, { registerId: ID, note: "Falls before 2020 only. r: does the trait's place go with the place of the gain from the open after the turn (1 always, -1 the opposite, 0 not at all).", chosen, ...res });
  console.log(JSON.stringify(chosen)); for (const h of [63, 21]) { console.table(res[h].perFall.map((q) => ({ fall: q.fall, ...Object.fromEntries(Object.entries(q.r).map(([k, v]) => [k, v?.toFixed(3)])) }))); console.log(JSON.stringify(res[h].perTurn.map((q) => [q.day, q.stocks, q.averageStock, q.spy]))); }
}

async function judge(dir, learned, out) {
  registered();
  if (existsSync(out)) throw new Error("the judging was run before");
  const x = setting(dir), { chosen } = JSON.parse(readFileSync(learned, "utf8")), cells = [], later = {};
  for (const h of C.CRASH.horizons) {
    const turns = turnsOf(x, "judge", h);
    for (const c of [{ trait: "every stock", side: null }, ...chosen]) {
      const calls = [], got = [], rows = [], perTurn = [];
      for (const z of turns) {
        const ids = c.side ? C.fifth(z.ids, (i) => z.known.get(i)[c.trait], (i) => x.m.syms[i], c.side) : z.ids, all = mean(z.ids.map((i) => z.r.get(i)).filter(ok).map((r) => r.after)), mine = ids.map((i) => z.r.get(i));
        for (const r of mine) { calls.push({ hold: h }); got.push(r); if (ok(r)) rows.push({ a: r.a, x: r.after - all }); }
        const b = mine.filter(ok); if (!b.length) { perTurn.push({ fall: z.fall, day: x.m.days[z.a], stocks: 0 }); continue; }
        perTurn.push({ fall: z.fall, day: x.m.days[z.a], stocks: b.length, rose: part(b, (r) => r.before > 0), aheadOfSpy: part(b, (r) => r.before > r.spy), before: mean(b.map((r) => r.before)), after: mean(b.map((r) => r.after)), spy: mean(b.map((r) => r.spy)), averageStock: all });
      }
      const whole = B.wholeOf(calls, got), overAll = c.side ? B.statOf(rows, h) : null;
      const falls = [...byFall(perTurn.filter((q) => q.stocks))].map(([fall, q]) => ({ fall, overSpy: mean(q.map((y) => y.after - y.spy)), overAverageStock: mean(q.map((y) => y.after - y.averageStock)) }));
      cells.push({ ...c, h, turns: perTurn, falls, counts: whole.counts, refused: whole.refused, overSpy: whole.spy.after, overLikeBeforeCosts: whole.like.before, overAverageStock: overAll });
    }
    later[h] = [...byFall(turns)].map(([fall, z]) => ({ fall, r: Object.fromEntries(C.TRAIT_IDS.map((t) => { const v = z.map((q) => { const ids = q.ids.filter((i) => ok(q.r.get(i))); return C.together(ids.map((i) => q.known.get(i)[t]), ids.map((i) => q.r.get(i).before))?.r; }).filter((q) => q != null); return [t, v.length ? mean(v) : null]; })) }));
  }
  const entries = JSON.parse(readFileSync(new URL("../research/register.json", import.meta.url), "utf8")).entries, { registerPs } = await import("./sig21.mjs"), S = await import("../src/lib/sig21/study.ts");
  const others = [...(await registerPs(entries.filter((e) => e.id !== ID))), ...new Array(S.MANY[S.BATCH_ID]).fill(1)], adj = bhAdjust([...cells.map((c) => c.overSpy?.p ?? 1), ...others]);
  cells.forEach((c, k) => {
    c.corrected = adj[k]; c.carried = c.side ? c.falls.length >= 3 && c.falls.every((f) => f.overAverageStock > 0) : null;
    c.word = c.corrected <= 0.05 && c.falls.every((f) => f.overSpy > 0) && (c.overLikeBeforeCosts?.mean ?? -1) > 0 && (!c.side || c.carried) ? "holds up" : (c.overSpy?.degrees ?? 0) < 10 ? "too few to tell" : "did not hold up";
  });
  save(out, { registerId: ID, family: { own: cells.length, others: others.length }, cells, laterFalls: later });
  for (const c of cells) console.log(c.trait, c.side, c.h, "turns", c.turns.length, "over SPY", c.overSpy?.mean.toFixed(4), "t", c.overSpy?.t?.toFixed(2), "df", c.overSpy?.degrees.toFixed(1), "like", c.overLikeBeforeCosts?.mean.toFixed(4), "avg stock", c.overAverageStock?.mean.toFixed(4), JSON.stringify(c.falls.map((f) => [f.fall, +f.overSpy.toFixed(3), +f.overAverageStock.toFixed(3)])), c.word);
  for (const h of C.CRASH.horizons) console.table(later[h].map((q) => ({ fall: q.fall, ...Object.fromEntries(Object.entries(q.r).map(([k, v]) => [k, v?.toFixed(3)])) })));
}

/** Looking back: who gained most in the 63 sessions from the lowest close, a day known only afterwards. */
function look(dir, out) {
  registered();
  const x = setting(dir), { m, falls } = x, bad = doubter(m), res = [], gains = [];
  falls.forEach((f, k) => {
    const shutAt = m.days.findIndex((d) => d >= "2023-01-01"), end = f.low < shutAt && f.low + 63 >= shutAt ? shutAt - 1 : f.low + 63;
    if (end >= m.days.length || m.days[end] > A.AFTER.lastDay || touchesHeldBack(m.days[f.high], m.days[end])) { res.push({ fall: nameOf(m, f), why: "not over" }); return; }
    const a = f.low, ids = board(m, a).filter((i) => m.C[i][end] > 0 && !bad(i, a, end)), g = new Map(ids.map((i) => [i, m.C[i][end] / m.C[i][a] - 1])), spy = m.spy[end] / m.spy[a] - 1;
    const top = C.fifth(ids, (i) => g.get(i), (i) => m.syms[i], "high").slice(0, Math.floor(ids.length / 10)), turn = f.turns.find((t) => t > a), was = (z) => { const v = z.filter((i) => m.C[i][f.high] > 0); return { n: v.length, backAtTheOldLevel: part(v, (i) => m.C[i][end] >= m.C[i][f.high]), aheadOfSpySinceTheHigh: part(v, (i) => m.C[i][end] / m.C[i][f.high] > m.spy[end] / m.spy[f.high]), fell: mid(v.map((i) => m.C[i][a] / m.C[i][f.high] - 1)) }; };
    const known = new Map(ids.map((i) => [i, C.traitsAt(m, m.spy, i, f, a, before(m, falls, k))])), gone = (z) => { const v = z.filter((i) => m.O[i][turn + 1] > 0); return { n: v.length, share: v.reduce((p, i) => p + Math.log(m.O[i][turn + 1] / m.C[i][a]), 0) / v.reduce((p, i) => p + Math.log(m.C[i][end] / m.C[i][a]), 0) }; };
    const sectors = {}; for (const i of ids) (sectors[m.sector[i]] ??= []).push(g.get(i));
    // did the leaders of one way back lead the next?
    const prev = gains.at(-1); let again = null;
    if (prev) { const both = ids.filter((i) => prev.g.has(i)); const t = C.together(both.map((i) => prev.g.get(i)), both.map((i) => g.get(i))), led = new Set(prev.top), now = new Set(top); again = { since: prev.fall, stocksInBoth: both.length, r: t?.r ?? null, leadersHeldInBoth: prev.top.filter((i) => g.has(i)).length, ledAgain: prev.top.filter((i) => now.has(i)).length }; void led; }
    gains.push({ fall: nameOf(m, f), g, top });
    res.push({ fall: nameOf(m, f), low: m.days[a], to: m.days[end], sessions: end - a, stocks: ids.length, spy, middleStock: mid([...g.values()]), aheadOfSpy: part([...g.values()], (q) => q > spy), leaders: { n: top.length, middleGain: mid(top.map((i) => g.get(i))), ...was(top) }, others: was(ids), turn: m.days[turn], goneByTheOpenAfterTheTurn: { leaders: gone(top), all: gone(ids), spy: Math.log(m.spyO[turn + 1] / m.spy[a]) / Math.log(1 + spy) }, traits: Object.fromEntries(C.TRAIT_IDS.map((t) => [t, C.together(ids.map((i) => known.get(i)[t]), ids.map((i) => g.get(i)))?.r ?? null])), leadersMiddle: Object.fromEntries(["fell", "wild", "traded", "price", "ranBefore"].map((t) => [t, { leaders: mid(top.map((i) => known.get(i)[t]).filter(Number.isFinite)), all: mid(ids.map((i) => known.get(i)[t]).filter(Number.isFinite)) }])), sectors: Object.fromEntries(Object.entries(sectors).filter(([, v]) => v.length >= 20).map(([s, v]) => [s, { n: v.length, middle: mid(v) }]).sort((p, q) => q[1].middle - p[1].middle)), again });
  });
  save(out, { registerId: ID, note: "Looking back from each lowest close, which nobody knew on the day. Only stocks still listed in December 2026.", falls: res });
  for (const r of res) console.log(JSON.stringify(r));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const [mode, dir, a, b] = process.argv.slice(2);
  if (mode === "falls") fallsMode(dir, a);
  else if (mode === "learn") learn(dir, a);
  else if (mode === "judge") await judge(dir, a, b);
  else if (mode === "look") look(dir, a);
  else { console.error("usage: rise5-crashes.mjs falls|learn|judge|look <list dir> ..."); process.exit(2); }
}
