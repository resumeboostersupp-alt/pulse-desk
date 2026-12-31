// card7 (register 2026-12-31-card7-nba-before-start-history), first program: the fit and the one reading of the seasons kept aside.
//   node --experimental-strip-types research/card7/history.mjs <file.csv|made> <out folder> fit|judge
// `fit` reads the fit seasons only. `judge` needs the fit's file and reads the seasons kept aside.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { cameTrue, chance, emptyWalk, KINDS, logLoss, look, plainShare, RULE, takeDay, teamKey, below } from "../../src/lib/card7/nba.ts";
import { load } from "./read.mjs";

const [file, out, what] = process.argv.slice(2), days = load(file);
const FIT = [2009, 2017], GRID = { K: [0.03, 0.04, 0.05, 0.06, 0.07, 0.08], S: [0.5, 0.6, 0.7, 0.8], C: [15, 20, 30, 100], B: [0, 0.75, 1.5, 2.25], J: [0.02, 0.03, 0.04, 0.05, 0.06], T: [0.3, 0.5, 0.7], A: [0.003, 0.006, 0.01, 0.02] };
const counted = (g, s) => !g.neutral && s.games >= RULE.games;
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;

function miss(f, which) {
  const w = emptyWalk(); let sum = 0, n = 0;
  for (const d of days) {
    if (d.season > FIT[1]) break;
    if (d.season >= FIT[0]) for (const g of d.games) { const s = look(w, g, f); if (counted(g, s)) { const e = which === "margin" ? g.homePts - g.awayPts - s.margin : g.homePts + g.awayPts - s.total; sum += e * e; n++; } }
    takeDay(w, d.games, f);
    w.past.length = 0; // not needed for the fit
  }
  return { mse: sum / n, n };
}
if (what === "fit") {
  let best = null, tot = null; const rest = { J: 0.04, T: 0.5, A: 0.01 };
  for (const K of GRID.K) for (const S of GRID.S) for (const C of GRID.C) for (const B of GRID.B) { const m = miss({ K, S, C, B, ...rest }, "margin"); if (!best || m.mse < best.mse) best = { K, S, C, B, ...m }; }
  for (const J of GRID.J) for (const T of GRID.T) for (const A of GRID.A) { const m = miss({ K: 0.05, S: 0.7, C: 100, B: 0, J, T, A }, "total"); if (!tot || m.mse < tot.mse) tot = { J, T, A, ...m }; }
  const fit = { K: best.K, S: best.S, C: best.C, B: best.B, J: tot.J, T: tot.T, A: tot.A };
  writeFileSync(`${out}/fit-ts.json`, JSON.stringify({ fit, games: best.n, marginMse: best.mse, totalMse: tot.mse }, null, 1));
  console.log(JSON.stringify({ fit, games: best.n, marginMse: best.mse, totalMse: tot.mse }));
  process.exit();
}

// ------------------------------------------------------------------ the seasons kept aside (what = judge), or the fit seasons for the power sum (what = power)
const { fit } = JSON.parse(readFileSync(`${out}/fit-ts.json`, "utf8")), PART = (g) => (g.season <= 2022 ? `${g.season - 1}-${String(g.season).slice(2)}` : "from Oct 2022");
/** Plain Elo and the teams' last ten totals, the two plain opponents. */
const elo = { t: {}, V: RULE.start.V, W: RULE.start.W };
const eloOf = (k, season) => { const x = elo.t[k]; return x ? { e: 1500 + (x.e - 1500) * 0.75 ** Math.max(0, season - x.season), tens: x.tens } : { e: 1500, tens: [] }; };
/** Read afresh: two teams played twice on 7 March 2008 (a game played again), and both totals count. */
const tensOf = (team, total) => [...(elo.t[teamKey(team)]?.tens ?? []), total].slice(-10);
const rows = [], skipped = { neutral: 0, tooFew: 0 }, w = emptyWalk();
const inScope = (g) => (what === "judge" ? g.season > FIT[1] : g.season >= FIT[0] && g.season <= FIT[1]);
for (const d of days) {
  if (what === "power" && d.season > FIT[1]) break;
  const before = d.games.map((g) => ({ g, s: look(w, g, fit), h: eloOf(teamKey(g.home), g.season), a: eloOf(teamKey(g.away), g.season) }));
  const M = Math.floor(w.L) + 0.5, asks = { winner: [{ kind: "winner", side: "home", line: 0 }], spread: [["home", 3.5], ["home", 7.5], ["home", 11.5], ["away", 3.5], ["away", 7.5]].map(([side, line]) => ({ kind: "spread", side, line })), total: [-16, -8, 0, 8, 16].map((o) => ({ kind: "total", side: "over", line: M + o })) };
  const share = new Map();
  for (const { g, s, h, a } of before) {
    if (!inScope(g)) continue;
    if (g.neutral) { skipped.neutral++; continue; }
    if (s.games < RULE.games) { skipped.tooFew++; continue; }
    const gap = h.e - a.e + 100, ten = mean([mean(h.tens), mean(a.tens)]);
    for (const kind of KINDS) for (const [i, q] of asks[kind].entries()) {
      const k = `${kind}${i}`; if (!share.has(k)) share.set(k, plainShare(w, q));
      const plain = kind === "winner" ? 1 / (1 + 10 ** (-gap / 400)) : kind === "spread" ? below(((q.side === "home" ? gap / 28 : -gap / 28) - q.line) / Math.sqrt(elo.V)) : below((ten - q.line) / Math.sqrt(elo.W));
      rows.push({ day: g.day, game: `${g.day}|${g.away}|${g.home}`, part: PART(g), kind, i, p: chance(s, q), share: share.get(k), plain, y: cameTrue(q, { home: g.homePts, away: g.awayPts }), games: s.games, season: g.season });
    }
  }
  const eV = elo.V, eW = elo.W;
  for (const { g, h, a } of before) {
    const gap = h.e - a.e + (g.neutral ? 0 : 100), m = g.homePts - g.awayPts, total = g.homePts + g.awayPts, shift = 20 * ((m > 0 ? 1 : 0) - 1 / (1 + 10 ** (-gap / 400)));
    elo.V += RULE.missStep * ((m - gap / 28) ** 2 - eV);
    if (h.tens.length && a.tens.length) elo.W += RULE.missStep * ((total - mean([mean(h.tens), mean(a.tens)])) ** 2 - eW);
    elo.t[teamKey(g.home)] = { e: h.e + shift, season: g.season, tens: tensOf(g.home, total) };
    elo.t[teamKey(g.away)] = { e: a.e - shift, season: g.season, tens: tensOf(g.away, total) };
  }
  takeDay(w, d.games, fit);
}
const r5 = (x) => Math.round(x * 1e6) / 1e6;
/** One game one case; the day is the group for the error. */
function gain(list, key) {
  const by = new Map();
  for (const r of list) { const x = by.get(r.game) ?? { day: r.day, d: [] }; x.d.push(logLoss(r[key], r.y) - logLoss(r.p, r.y)); by.set(r.game, x); }
  const g = [...by.values()].map((x) => ({ day: x.day, d: mean(x.d) })), m = mean(g.map((x) => x.d)), sum = new Map();
  for (const x of g) sum.set(x.day, (sum.get(x.day) ?? 0) + x.d - m);
  const G = sum.size, se = Math.sqrt(([...sum.values()].reduce((a, b) => a + b * b, 0) * G) / (G - 1)) / g.length;
  return { games: g.length, days: G, mean: m, t: m / se };
}
const loss = (list, key) => { const by = new Map(); for (const r of list) by.set(r.game, [...(by.get(r.game) ?? []), logLoss(r[key], r.y)]); return mean([...by.values()].map(mean)); };
function tenths(list) {
  const t = Array.from({ length: 10 }, () => ({ rows: 0, said: 0, came: 0, games: new Set() }));
  for (const r of list) { const x = t[Math.min(9, Math.floor(r.p * 10))]; x.rows++; x.said += r.p; x.came += r.y ? 1 : 0; x.games.add(r.game); }
  const out = t.map((x, i) => ({ from: i / 10, rows: x.rows, games: x.games.size, said: x.rows ? r5(x.said / x.rows) : null, came: x.rows ? r5(x.came / x.rows) : null }));
  const big = out.filter((x) => x.games >= 200).map((x) => Math.abs(x.said - x.came));
  return { tenths: out, worst: big.length ? r5(Math.max(...big)) : null, meanGap: r5(out.reduce((a, x) => a + (x.rows ? x.rows * Math.abs(x.said - x.came) : 0), 0) / list.length) };
}
const parts = [...new Set(rows.map((r) => r.part))];
const kinds = KINDS.map((kind) => {
  const list = rows.filter((r) => r.kind === kind), vs = Object.fromEntries(["share", "plain"].map((k) => { const g = gain(list, k); return [k, { ...g, mean: r5(g.mean), t: Math.round(g.t * 1e3) / 1e3, loss: r5(loss(list, k)), byPart: Object.fromEntries(parts.map((p) => [p, r5(gain(list.filter((r) => r.part === p), k).mean)])) }]; }));
  const c = tenths(list), better = ["share", "plain"].every((k) => vs[k].t >= 3 && Object.values(vs[k].byPart).every((x) => x > 0)), calibrated = c.worst != null && c.worst <= 0.06 && c.meanGap <= 0.025;
  const last = list.filter((r) => r.part === "from Oct 2022");
  // The last two weeks of a regular season: before the first day of the playoffs is not marked here, so by the calendar of each season.
  const END = { 2018: "2018-04-11", 2019: "2019-04-10", 2021: "2021-05-16", 2022: "2022-04-10", 2025: "2025-04-13" }, late = (r) => { const e = END[r.season]; return e && r.day <= e && Date.parse(e) - Date.parse(r.day) < 14 * 864e5; }, reg = (r) => END[r.season] && r.day <= END[r.season] && !late(r);
  const two = (f) => { const l = list.filter(f); return l.length ? { games: new Set(l.map((r) => r.game)).size, loss: r5(loss(l, "p")), share: r5(loss(l, "share")) } : null; };
  return { kind, games: vs.share.games, rows: list.length, loss: r5(loss(list, "p")), vs, better, calibrated, passes: better && calibrated, ...c, newest: last.length ? { games: gain(last, "share").games, ...tenths(last) } : null, seasonsEnd: { lastTwoWeeks: two(late), before: two(reg) }, soonAfterAHole: two((r) => r.day >= "2025-01-01" && r.games < 20), laterAfterAHole: two((r) => r.day >= "2025-01-01" && r.games >= 20) };
});
const answer = { registerId: "2026-12-31-card7-nba-before-start-history", what, fit, skipped, walkEnds: w.day, kinds };
writeFileSync(`${out}/${what}-ts.json`, JSON.stringify(answer, null, 1));
writeFileSync(`${out}/${what}-rows-ts.txt`, rows.map((r) => `${r.game}|${r.kind}${r.i} ${r.p.toFixed(9)} ${r.share.toFixed(9)} ${r.plain.toFixed(9)} ${r.y ? 1 : 0}`).join("\n") + "\n");
if (what === "judge") writeFileSync(`${out}/walk-ts.json`, JSON.stringify(w));
if (existsSync(`${out}/quiet`)) process.exit();
for (const k of kinds) console.log(k.kind, k.passes ? "PASSES" : "does not pass", JSON.stringify({ games: k.games, loss: k.loss, share: k.vs.share.loss, t1: k.vs.share.t, plain: k.vs.plain.loss, t2: k.vs.plain.t, worst: k.worst, gap: k.meanGap }));
