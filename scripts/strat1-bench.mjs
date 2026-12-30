// strat1: the registered check of the closes bench (2026-12-30-strat1-closes-bench-check). One part at a time; each part is
// run once and refuses to write over a result it already gave.
//   node --experimental-strip-types scripts/strat1-bench.mjs made <file> <worlds>          made-up worlds: the two programs
//   node --experimental-strip-types scripts/strat1-bench.mjs agree <file>                  stored charts: the two programs
//   node --experimental-strip-types scripts/strat1-bench.mjs again <file>                  the set whose repeated days were found after the first scoring
//   node --experimental-strip-types scripts/strat1-bench.mjs luck <file> <market> [try]    picks by lot, and a lead planted in them ("try": an invented market)
//   node --experimental-strip-types scripts/strat1-bench.mjs windows <file>                do the joined charts jump only inside their windows
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { runCloses } from "../src/lib/buytest/closes.ts";
import { priceCloses } from "../src/lib/buytest/bench-other.ts";
import { studentTail } from "../src/lib/buytest/bench.ts";
import { lots } from "../src/lib/buytest/worlds.ts";
import { closesDifferences, drawnCalls, FUND_OF, roughCloses, secondCloses, AS_CHECKED as STORED } from "./strat1-lib.mjs";

export const ID = "2026-12-30-strat1-closes-bench-check";
export const HOLDS = { coins: [1, 5, 10, 30, 90], "coins on Coinbase": [1, 5, 10, 30, 90], currencies: [1, 5, 20, 60, 120], commodities: [1, 2, 5, 10, 20], "commodity funds": [1, 5, 20, 60, 120] };
/** Picks by lot: 20 stretches of 8 decision days, one every five days, 4 names a day. The lead is planted before costs. */
export const LUCK = { runs: 400, planted: 200, stretches: 20, days: 8, every: 5, picks: 4, bar: 0.075, under: 0.08, markets: { coins: { hold: 10, lead: 0.02 }, currencies: { hold: 10, lead: 0.002 }, commodities: { hold: 5, lead: 0.008 } } };

const mean = (x) => x.reduce((a, b) => a + b, 0) / x.length;
/** The one-sided 5% line of Student's t. */
export function line(v) { let lo = 0, hi = 60; for (let i = 0; i < 60; i++) { const m = (lo + hi) / 2; if (studentTail(m, v) > 0.05) lo = m; else hi = m; } return hi; }

export function drawnPicks(w, seed, hold) {
  const r = lots(seed), S = Object.entries(w.names).map(([s, n]) => [s, n.rows[0][0], n.rows.at(-1)[0]]), span = LUCK.days * LUCK.every, calls = [], busy = new Map(), T = w.days.length;
  // a stretch begins where at least eight names trade
  const first = S.map((x) => x[1]).sort((a, b) => a - b)[7] + 10, starts = Array.from({ length: LUCK.stretches }, () => first + r.int(T - first - span - hold - 8)).sort((a, b) => a - b);
  for (const at of starts) for (let k = 0; k < LUCK.days; k++) {
    const t = at + k * LUCK.every, can = S.filter(([s, a, b]) => a < t - 5 && b > t + hold && (busy.get(s) ?? -1) < t);
    for (let i = 0; i < LUCK.picks && can.length; i++) { const [s] = can.splice(r.int(can.length), 1)[0]; busy.set(s, t + hold + 1); calls.push({ id: `${t} ${s}`, name: s, seenAt: w.days[t], hold, t, others: S.filter(([, a, b]) => a < t && b > t).length - 1 }); }
  }
  return calls;
}
/** The part of a planted lead the group shares, because other picks are in it on the same days. */
export const shared = (calls, hold) => mean(calls.map((c) => calls.reduce((n, o) => n + (o !== c && o.name !== c.name ? Math.max(0, 1 - Math.abs(o.t - c.t) / hold) : 0), 0) / Math.max(1, c.others)));
/** The world with a lead added in equal daily parts to every call the bench could price. */
export function planted(w, priced, lead) {
  const names = { ...w.names }, by = new Map();
  for (const p of priced) if (p.state === "bought") { const s = p.id.slice(p.id.indexOf(" ") + 1); if (!by.has(s)) by.set(s, []); by.get(s).push(p); }
  for (const [s, ps] of by) {
    const add = new Map();
    for (const p of ps) for (let t = p.e + 1; t <= p.last; t++) add.set(t, Math.log(1 + lead) / (p.last - p.e));
    let g = 0, prev = -1;
    names[s] = { ...w.names[s], rows: w.names[s].rows.map(([t, c]) => { for (let u = prev + 1; u <= t; u++) g += add.get(u) ?? 0; prev = t; return [t, c * Math.exp(g)]; }) };
  }
  return { ...w, names };
}
export function luck(w, { hold, lead }, runs = LUCK.runs, many = LUCK.planted, seed = 20270000) {
  const out = {}, none = { group: [], own: [] }, sum = { calls: 0, refused: {} };
  for (let i = 0; i < runs; i++) {
    const r = runCloses(w, drawnPicks(w, seed + i, hold)).whole;
    sum.calls += r.counts.bought; for (const [k, v] of Object.entries(r.refused)) sum.refused[k] = (sum.refused[k] ?? 0) + v;
    for (const o of ["group", "own"]) none[o].push(r[o].before);
  }
  const found = { group: [], own: [] }, part = [];
  for (let i = 0; i < many; i++) { const calls = drawnPicks(w, seed + 10_000 + i, hold); part.push(shared(calls, hold)); const one = runCloses(w, calls).calls, r = runCloses(planted(w, one, lead), calls).whole; for (const o of ["group", "own"]) found[o].push(r[o].before); }
  for (const o of ["group", "own"]) {
    const yes = (x) => x.filter((s) => s?.p != null && s.p < 0.05).length / x.length, err = none[o].filter((s) => s?.error), there = o === "group" ? lead * (1 - mean(part)) : lead;
    out[o] = {
      runs, saidYesToNothing: yes(none[o]), meanOfNothing: mean(none[o].map((s) => s.mean)), errorStated: mean(err.map((s) => s.error)), errorSeen: Math.sqrt(mean(none[o].map((s) => s.mean ** 2)) - mean(none[o].map((s) => s.mean)) ** 2),
      planted: lead, leadOverIt: there, plantedRuns: many, meanFound: mean(found[o].map((s) => s.mean)), statedShare: mean(err.map((s) => 1 - studentTail(there / s.error - line(s.degrees), s.degrees))), foundShare: yes(found[o]),
    };
  }
  return { hold, callsARun: sum.calls / runs, refusedARun: Object.fromEntries(Object.entries(sum.refused).map(([k, v]) => [k, v / runs])), ...out };
}

/** Funds that hold the metal itself, or the front contract alone (the oil fund did until the spring of 2020). The other three hold several contracts, so they are shown and not judged. */
export const JUDGED = { GLD: "9999", SLV: "9999", PPLT: "9999", UNG: "9999", USO: "2020-03-31" };
/** Days on which a joined chart and its fund part by far more than usual, and stay apart, against the windows. */
export function windowsCheck(fut, fund) {
  const out = {};
  for (const [f, z] of Object.entries(FUND_OF)) {
    const judged = z in JUDGED, until = JUDGED[z] ?? "9999";
    const a = fut.world.names[f], b = new Map(fund.world.names[z].rows.map(([t, c]) => [fund.dates[t], c])), d = [];
    for (let i = 1; i < a.rows.length; i++) { const [t0, c0] = a.rows[i - 1], [t1, c1] = a.rows[i], f0 = b.get(fut.dates[t0]), f1 = b.get(fut.dates[t1]); if (f0 && f1 && fut.dates[t1] <= until) d.push([t1, Math.log(c1 / c0) - Math.log(f1 / f0)]); }
    const mid = (x) => x.slice().sort((p, q) => p - q)[x.length >> 1], m = mid(d.map((x) => x[1])), sd = 1.4826 * mid(d.map((x) => Math.abs(x[1] - m))), inside = (t) => a.windows.some(([p, q]) => t >= p && t <= q);
    // "stay apart": the parting is still there when the day before and the day after are counted with it
    const far = d.flatMap(([t, x], i) => (i && i + 1 < d.length && Math.abs(x - m) > Math.max(5 * sd, 0.015) && (d[i - 1][1] + x + d[i + 1][1] - 3 * m) / (x - m) >= 0.75 ? [[t, x - m]] : []));
    out[f] = { fund: z, judged, days: d.length, shareOfDaysInWindows: d.filter((x) => inside(x[0])).length / d.length, usualParting: sd, partings: far.length, inWindows: far.filter((x) => inside(x[0])).length, outside: far.filter((x) => !inside(x[0])).map(([t, x]) => [fut.dates[t], Math.round(x * 1e4) / 100]) };
  }
  return out;
}
/** What the first bench said of the same stored calls: rows counted for days, no doubts, joined charts refused. */
function firstBench(w, calls, one) {
  const s = { bothPriced: 0, sameWithinHundredth: 0, pricedThenRefusedNow: {}, longerHold: 0, largestGap: 0 };
  calls.forEach((c, i) => {
    const n = w.names[c.name]; if (!n || c.writtenAt) return;
    const old = priceCloses(w.kind, n.rows.map(([t, x]) => ({ at: w.days[t], c: x, contract: null })), c.seenAt, c.hold, n.cost), now = one.calls[i];
    if (old.state !== "bought") return;
    if (now.state !== "bought") { s.pricedThenRefusedNow[now.why ?? now.state] = (s.pricedThenRefusedNow[now.why ?? now.state] ?? 0) + 1; return; }
    s.bothPriced++; const gap = Math.abs(old.after - now.after); if (gap < 1e-4) s.sameWithinHundredth++; s.largestGap = Math.max(s.largestGap, gap); if (old.last > w.days[now.last]) s.longerHold++;
  });
  return s;
}
const round = (x) => (typeof x === "number" ? Math.round(x * 1e6) / 1e6 : Array.isArray(x) ? x.map(round) : x && typeof x === "object" ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, round(v)])) : x);
function rough(n, from) {
  const s = { worlds: n, calls: 0, states: {}, reasons: {}, exits: {}, changes: 0, different: [] };
  for (let i = 0; i < n; i += 50) {
    const set = Array.from({ length: Math.min(50, n - i) }, (_, k) => roughCloses(from + i + k)), one = set.map((x) => runCloses(x.world, x.calls)), two = secondCloses(set.map((x) => ({ ...x.world, calls: x.calls })));
    one.forEach((r, k) => { s.calls += r.calls.length; s.changes += r.whole.changes; for (const [o, p] of [[s.states, r.whole.counts], [s.reasons, r.whole.refused], [s.reasons, r.whole.open], [s.exits, r.whole.exits]]) for (const [a, b] of Object.entries(p)) o[a] = (o[a] ?? 0) + b; for (const d of closesDifferences(r, two[k])) s.different.push(`world ${from + i + k}: ${d}`); });
  }
  return s;
}
function agree(only = null) {
  const out = {};
  Object.entries(STORED).forEach(([m, load], k) => {
    if (only && m !== only) return;
    const { world, dates } = load(), calls = drawnCalls(world, 4000, 20271000 + k, HOLDS[m]), one = runCloses(world, calls), [two] = secondCloses([{ ...world, calls }]), w = one.whole;
    // counts and reasons only: the stored figures of these drawn calls answer no question about a strategy
    out[m] = { names: Object.keys(world.names).length, from: dates[0], to: dates.at(-1), calls: calls.length, counts: w.counts, refused: w.refused, open: w.open, exits: w.exits, greatFalls: w.greatFalls, different: closesDifferences(one, two), firstBench: world.kind === "commodity" ? "refused every one: no contract names" : firstBench(world, calls, one) };
  });
  return out;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const [, , part, file, x, tryIt] = process.argv;
  if (existsSync(file)) throw new Error(`${file} is there already: a part is run once`);
  if (part !== "made" && !tryIt && !JSON.parse(readFileSync(fileURLToPath(new URL("../research/register.json", import.meta.url)), "utf8")).entries.some((e) => e.id === ID)) throw new Error("register the check before a stored chart is read");
  let got;
  if (part === "made") got = rough(Number(x), 300_001);
  else if (part === "agree") got = agree();
  else if (part === "again") got = agree("coins on Coinbase");
  else if (part === "windows") got = windowsCheck(STORED.commodities(), STORED["commodity funds"]());
  else if (part === "luck" && tryIt) {
    // an invented market of the same shape: 28 names, a shared swing, wild and quiet spells
    const r = lots(77), T = 2500, shared = Array.from({ length: T }, (_, t) => (1 + 0.8 * Math.sin(t / 90)) * 0.03 * r.wild()), names = Object.fromEntries(Array.from({ length: 28 }, (_, i) => { let p = 10; return [`N${i}`, { cost: 0.01, ended: false, doubts: [], windows: [], front: null, contracts: null, rows: shared.map((s, t) => [t, (p *= Math.exp(s + 0.035 * r.wild()))]) }]; }));
    got = luck({ kind: "coin", days: Array.from({ length: T }, (_, t) => 1.6e12 + t * 864e5), asOf: T - 1, cash: null, names }, LUCK.markets[x], Number(tryIt), Math.round(Number(tryIt) / 2));
  } else if (part === "luck") got = luck(STORED[x]().world, LUCK.markets[x]);
  else throw new Error("made, agree, luck or windows");
  writeFileSync(file, JSON.stringify({ registerId: ID, part, market: part === "luck" ? x : undefined, ranAt: new Date().toISOString(), result: round(got) }, null, 1) + "\n");
  console.log(JSON.stringify(round(got), null, 1).slice(0, 6000));
}
