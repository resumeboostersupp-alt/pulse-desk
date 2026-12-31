// card8 (register 2026-12-31-card8-nfl-v2-fit), first program: the fit on 2020 to 2022 and what it says there. No past season is a test.
//   node --experimental-strip-types research/card8/fit.mjs <games.csv[.gz]> <out folder>
import { writeFileSync } from "node:fs";
import { below, logLoss } from "../../src/lib/card7/nba.ts";
import { cameTrue, chance, emptyWalk, margins, plainShare, QUESTIONS, raw, takeWeek, totals } from "../../src/lib/card8/nfl.ts";
import { countsOf, inFit, load } from "./read.mjs";
const [file, out] = process.argv.slice(2), weeks = load(file), n = countsOf(weeks);
const steps = (from, to, by) => Array.from({ length: Math.round((to - from) / by) + 1 }, (_, i) => Math.round((from + i * by) * 1e6) / 1e6), mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
const GRID = { K: [0.04, 0.06, 0.08, 0.1, 0.12], S: [0.4, 0.5, 0.6, 0.7, 0.8], C: [14, 21, 28, 100], J: [0.02, 0.03, 0.04, 0.06, 0.08], T: [0.3, 0.5, 0.7], A: [0.003, 0.006, 0.01, 0.02], a: steps(0.5, 1.2, 0.05), b: steps(0.2, 1.2, 0.1), g: steps(0, 0.0015, 0.0001) };
/** Every fit game with what was known before its week. */
function walked(f, share = false) {
  const w = emptyWalk(), rows = [];
  for (const games of weeks) {
    if (games[0].season > 2022) break;
    for (const g of games) if (inFit(g)) rows.push({ g, x: raw(w, g, f), plain: share ? QUESTIONS.map((q) => plainShare(w, q)) : null });
    takeWeek(w, games, f);
  }
  return rows;
}
const rest = { K: 0.08, S: 0.6, C: 100, J: 0.04, T: 0.5, A: 0.006 };
let M = null, N = null;
for (const K of GRID.K) for (const S of GRID.S) for (const C of GRID.C) { const v = mean(walked({ ...rest, K, S, C }).map(({ g, x }) => (g.homePts - g.awayPts - x.H - x.gap) ** 2)); if (!M || v < M.mse) M = { K, S, C, mse: v }; }
for (const J of GRID.J) for (const T of GRID.T) for (const A of GRID.A) { const v = mean(walked({ ...rest, J, T, A }).map(({ g, x }) => (g.homePts + g.awayPts - x.L - x.sum) ** 2)); if (!N || v < N.mse) N = { J, T, A, mse: v }; }
const rates = { K: M.K, S: M.S, C: M.C, J: N.J, T: N.T, A: N.A }, rows = walked(rates, true), came = rows.map(({ g }) => QUESTIONS.map((q) => cameTrue(q, { home: g.homePts, away: g.awayPts })));
const seen = ({ x }, a, ga, b, gb) => ({ H: x.H, L: x.L, margins: ga == null ? [] : margins(n, x.H + a * x.gap, ga), totals: gb == null ? [] : totals(n, x.L + b * x.sum, gb) });
const lossOf = (p, i, kinds) => mean(QUESTIONS.flatMap((q, j) => (kinds.includes(q.kind) && came[i][j] != null ? [logLoss(p[j], came[i][j])] : [])));
const chances = (s) => QUESTIONS.map((q) => (s[q.kind === "total" ? "totals" : "margins"].length ? chance(s, q) : 0.5));
let A1 = null, B1 = null;
for (const a of GRID.a) for (const g of GRID.g) { const v = mean(rows.map((r, i) => lossOf(chances(seen(r, a, g, 0, null)), i, ["winner", "spread"]))); if (!A1 || v < A1.loss) A1 = { a, ga: g, loss: v }; }
for (const b of GRID.b) for (const g of GRID.g) { const v = mean(rows.map((r, i) => lossOf(chances(seen(r, 0, null, b, g)), i, ["total"]))); if (!B1 || v < B1.loss) B1 = { b, gb: g, loss: v }; }
const fit = { ...rates, a: A1.a, ga: A1.ga, b: B1.b, gb: B1.gb };

// ------------------------------------------------------------------ described on the same seasons, so flattered
const bell = (m, t, sm, st) => QUESTIONS.map((q) => { if (q.kind === "total") return below((t - q.line) / st); const s = q.side === "home" ? 1 : -1; return below((s * m - q.line) / sm); });
const widths = steps(10, 16, 0.25), best = (list) => list.reduce((x, y) => (y.loss < x.loss ? y : x));
const sm = best(widths.map((s) => ({ s, loss: mean(rows.map(({ x }, i) => lossOf(bell(x.H + fit.a * x.gap, 0, s, 13), i, ["winner", "spread"]))) }))).s, st = best(widths.map((s) => ({ s, loss: mean(rows.map(({ x }, i) => lossOf(bell(0, x.L + fit.b * x.sum, 13, s), i, ["total"]))) }))).s;
const pull1 = { ga: best(GRID.g.map((g) => ({ g, loss: mean(rows.map((r, i) => lossOf(chances(seen(r, 1, g, 0, null)), i, ["winner", "spread"]))) }))).g, gb: best(GRID.g.map((g) => ({ g, loss: mean(rows.map((r, i) => lossOf(chances(seen(r, 0, null, 1, g)), i, ["total"]))) }))).g };
const all = { ours: rows.map((r) => chances(seen(r, fit.a, fit.ga, fit.b, fit.gb))), plain: rows.map((r) => r.plain), bell: rows.map(({ x }) => bell(x.H + fit.a * x.gap, x.L + fit.b * x.sum, sm, st)), pullAtOne: rows.map((r) => chances(seen(r, 1, pull1.ga, 1, pull1.gb))) };
const r5 = (x) => Math.round(x * 1e5) / 1e5;
function tenths(kind) {
  const t = Array.from({ length: 10 }, () => [0, 0, 0]);
  rows.forEach((_, i) => QUESTIONS.forEach((q, j) => { if (q.kind !== kind || came[i][j] == null) return; const c = t[Math.min(9, Math.floor(all.ours[i][j] * 10))]; c[0]++; c[1] += all.ours[i][j]; c[2] += came[i][j] ? 1 : 0; }));
  return { meanGap: r5(t.reduce((a, c) => a + Math.abs(c[1] - c[2]), 0) / t.reduce((a, c) => a + c[0], 0)), tenths: t.map((c, i) => ({ from: i / 10, rows: c[0], said: c[0] ? r5(c[1] / c[0]) : null, came: c[0] ? r5(c[2] / c[0]) : null })) };
}
const kinds = ["winner", "spread", "total"].map((kind) => {
  const use = rows.flatMap((_, i) => (kind === "winner" && came[i][0] == null ? [] : [i])), l = Object.fromEntries(Object.keys(all).map((k) => [k, use.map((i) => lossOf(all[k][i], i, [kind]))]));
  const d = use.map((_, i) => l.plain[i] - l.ours[i]), m = mean(d), sd = Math.sqrt(mean(d.map((x) => (x - m) ** 2)) * d.length / (d.length - 1));
  return { kind, games: use.length, loss: Object.fromEntries(Object.entries(l).map(([k, v]) => [k, r5(mean(v))])), gainInSpreads: r5(m / sd), gamesForT2: Math.ceil((2.8416 / (m / sd)) ** 2), ...tenths(kind), byLine: kind === "winner" ? undefined : QUESTIONS.flatMap((q, j) => (q.kind === kind ? [{ side: q.side, line: q.line, ours: r5(mean(use.map((i) => logLoss(all.ours[i][j], came[i][j])))), bell: r5(mean(use.map((i) => logLoss(all.bell[i][j], came[i][j])))), said: r5(mean(use.map((i) => all.ours[i][j]))), bellSaid: r5(mean(use.map((i) => all.bell[i][j]))), came: r5(mean(use.map((i) => (came[i][j] ? 1 : 0)))) }] : [])) };
});
const sum = n.margin.reduce((a, b) => a + b, 0), shares = Object.fromEntries([0, 3, 6, 7, 10, 14].map((k) => [k, r5(n.margin[k] / sum)]));
// The end of the file: where the live record starts. No game after the fit is scored.
const w = emptyWalk();
for (const games of weeks) takeWeek(w, games, rates);
const answer = { registerId: "2026-12-31-card8-nfl-v2-fit", fit, fitGames: rows.length, missMargin: r5(Math.sqrt(M.mse)), missTotal: r5(Math.sqrt(N.mse)), bellWidths: { margin: sm, total: st }, pullAtOne: pull1, shareGames: sum, shares, kinds };
writeFileSync(`${out}/fit-ts.json`, JSON.stringify(answer, null, 1));
writeFileSync(`${out}/counts.json`, JSON.stringify(n));
writeFileSync(`${out}/walk-ts.json`, JSON.stringify(w));
writeFileSync(`${out}/rows-ts.txt`, rows.flatMap(({ g }, i) => QUESTIONS.map((q, j) => `${g.season}-${g.week}-${g.away}-${g.home}|${j} ${all.ours[i][j].toFixed(9)} ${all.plain[i][j].toFixed(9)} ${came[i][j] == null ? "-" : came[i][j] ? 1 : 0}`)).join("\n") + "\n");
console.log(JSON.stringify({ fit, games: rows.length }));
for (const k of kinds) console.log(k.kind, JSON.stringify({ games: k.games, ...k.loss, gap: k.meanGap, needs: k.gamesForT2 }));
