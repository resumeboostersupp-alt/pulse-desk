// card10 (register 2026-12-31-card10-mlb-before-start-history), first program: the fit and the one reading of the seasons kept aside.
//   node --experimental-strip-types research/card10/history.mjs <gameinfo.csv> <out folder> fit|try|judge [days late]
// `fit` reads 2003 to 2016 only. `try` scores the fit seasons. `judge` needs the fit's file and reads the seasons kept aside, once.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { addScore, cameTrue, chance, emptyCounts, emptyWalk, homeWins, leanTo, logLoss, look, margins, plainShare, QUESTIONS, raw, RULE, takeDay, totals } from "../../src/lib/card10/mlb.ts";
import { load } from "./read.mjs";

const [file, out, what, late = "0"] = process.argv.slice(2), LATE = Number(late), { days, left } = load(file);
const FIT = [2010, 2016], KEPT = [2017, 2018, 2019, 2021, 2022], BESIDE = [2025, 2026];
const GRID = { K: [0.004, 0.006, 0.008, 0.012, 0.016, 0.024], S: [0.4, 0.5, 0.6, 0.7, 0.8], C: [4, 6, 8, 100], B: [0, 0.05, 0.1, 0.2], J: [0.002, 0.003, 0.004, 0.006, 0.009, 0.014], T: [0.3, 0.5, 0.7, 0.9], Q: [0.002, 0.004, 0.008, 0.016], A: [0.0005, 0.001, 0.002], pull: [0.5, 0.6, 0.7, 0.8, 0.9, 1, 1.1, 1.2] };
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length, KINDS = ["winner", "spread", "total"];
/** Shares of the three seasons before a season that the file holds, without 2020. */
const bySeason = new Map();
for (const d of days) { if (!bySeason.has(d.season)) bySeason.set(d.season, emptyCounts()); for (const g of d.games) addScore(bySeason.get(d.season), g.homeRuns, g.awayRuns); }
export const sharesFor = (season) => { const n = emptyCounts(); for (const s of [...bySeason.keys()].filter((x) => x < season && x !== RULE.ratingsOnly).sort((a, b) => b - a).slice(0, 3)) for (const k of ["margin", "total"]) bySeason.get(s)[k].forEach((x, i) => { n[k][i] += x; }); return n; };

function miss(f, which) {
  const w = emptyWalk(); let sum = 0, n = 0;
  for (const d of days) {
    if (d.season > FIT[1]) break;
    if (d.season >= FIT[0]) for (const g of d.games) { const x = raw(w, g, f); if (x.games >= RULE.games) { const e = which === "margin" ? g.homeRuns - g.awayRuns - x.H - x.gap : g.homeRuns + g.awayRuns - x.L - x.sum; sum += e * e; n++; } }
    takeDay(w, d.games, f);
    w.past.length = 0; // not needed for the fit
  }
  return { mse: sum / n, n };
}
if (what === "fit") {
  let m1 = null, m2 = null;
  for (const K of GRID.K) for (const S of GRID.S) for (const C of GRID.C) for (const B of GRID.B) { const m = miss({ K, S, C, B, J: 0.004, T: 0.5, Q: 0.004, A: 0.001 }, "margin"); if (!m1 || m.mse < m1.mse) m1 = { K, S, C, B, ...m }; }
  for (const J of GRID.J) for (const T of GRID.T) for (const Q of GRID.Q) for (const A of GRID.A) { const m = miss({ K: 0.008, S: 0.6, C: 100, B: 0, J, T, Q, A }, "total"); if (!m2 || m.mse < m2.mse) m2 = { J, T, Q, A, ...m }; }
  const f = { K: m1.K, S: m1.S, C: m1.C, B: m1.B, J: m2.J, T: m2.T, Q: m2.Q, A: m2.A }, w = emptyWalk(), sumA = GRID.pull.map(() => 0), sumB = GRID.pull.map(() => 0); let n = 0;
  const loss = (kinds, p, g) => { const v = QUESTIONS.filter((q) => kinds.includes(q.kind)).flatMap((q) => { const y = cameTrue(q, { home: g.homeRuns, away: g.awayRuns }); return y == null ? [] : [logLoss(chance(p, q), y)]; }); return mean(v); };
  let season = 0, shares = null;
  for (const d of days) {
    if (d.season > FIT[1]) break;
    if (d.season !== season) { season = d.season; shares = sharesFor(season); }
    if (d.season >= FIT[0]) for (const g of d.games) {
      const x = raw(w, g, f); if (x.games < RULE.games) continue;
      n++;
      GRID.pull.forEach((v, i) => { sumA[i] += loss(["winner", "spread"], { margins: margins(shares, x.H + v * x.gap) }, g); sumB[i] += loss(["total"], { totals: totals(shares, x.L + v * x.sum) }, g); });
    }
    takeDay(w, d.games, f);
  }
  const best = (xs) => GRID.pull[xs.indexOf(Math.min(...xs))];
  const answer = { fit: { ...f, a: best(sumA), b: best(sumB) }, games: m1.n, mseMargin: m1.mse, mseTotal: m2.mse, rowA: sumA.map((x) => x / n), rowB: sumB.map((x) => x / n) };
  writeFileSync(`${out}/fit-ts.json`, JSON.stringify(answer, null, 1));
  console.log(JSON.stringify(answer));
  process.exit();
}

// ------------------------------------------------ the rows of a stretch of seasons, with the plain opponents
const { fit } = JSON.parse(readFileSync(`${out}/fit-ts.json`, "utf8")), GROUPS = what === "judge" ? KEPT : Array.from({ length: 7 }, (_, i) => 2010 + i), WANT = new Set(what === "judge" ? [...KEPT, ...BESIDE] : GROUPS);
const elo = new Map(), parks = new Map(), rows = [], skipped = { ...left, tooFew: 0 }, w = emptyWalk(), waiting = [];
const eloOf = (t, season) => { const x = elo.get(t); return x ? 1500 + (x.e - 1500) * (2 / 3) ** Math.max(0, season - x.season) : 1500; };
let season = 0, shares = null, seen = 0;
for (const d of days) {
  if (what !== "judge" && d.season > FIT[1]) break;
  if (d.season !== season) { season = d.season; shares = sharesFor(season); }
  while (waiting.length && Date.parse(d.day) - Date.parse(waiting[0].day) > LATE * 864e5) takeDay(w, waiting.shift().games, fit);
  const share = new Map(), before = d.games.map((g) => ({ g, gap: eloOf(g.home, season) - eloOf(g.away, season) + 24 }));
  if (WANT.has(season)) for (const { g, gap } of before) {
    const s = look(w, g, fit, shares); seen++;
    if (s.games < RULE.games) { skipped.tooFew++; continue; }
    const ten = parks.get(g.park) ?? [], win = 1 / (1 + 10 ** (-gap / 400));
    const plain = { margins: leanTo(shares.margin, win, homeWins), totals: totals(shares, w.L + ten.reduce((a, b) => a + b, 0) / (81 + ten.length)) };
    QUESTIONS.forEach((q, i) => {
      const y = cameTrue(q, { home: g.homeRuns, away: g.awayRuns }); if (y == null) return;
      if (!share.has(i)) share.set(i, plainShare(w, q));
      rows.push({ day: g.day, game: `${g.day}|${g.away}|${g.home}|${before.findIndex((x) => x.g === g)}`, part: season, kind: q.kind, i, p: chance(s, q), share: share.get(i), plain: q.kind === "winner" ? win : chance(plain, q), y });
    });
  }
  for (const { g, gap } of before) {
    const m = g.homeRuns - g.awayRuns, shift = 4 * ((m > 0 ? 1 : m < 0 ? 0 : 0.5) - 1 / (1 + 10 ** (-gap / 400)));
    for (const [t, by] of [[g.home, shift], [g.away, -shift]]) elo.set(t, { e: eloOf(t, season) + by, season });
  }
  const L = w.L;
  for (const { g } of before) parks.set(g.park, [...(parks.get(g.park) ?? []), g.homeRuns + g.awayRuns - L].slice(-81));
  if (LATE) waiting.push(d); else takeDay(w, d.games, fit);
}
for (const d of waiting) takeDay(w, d.games, fit);

const r6 = (x) => Math.round(x * 1e6) / 1e6;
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
  const cells = t.map((x, i) => ({ from: i / 10, rows: x.rows, games: x.games.size, said: x.rows ? r6(x.said / x.rows) : null, came: x.rows ? r6(x.came / x.rows) : null })), big = cells.filter((x) => x.games >= 200).map((x) => Math.abs(x.said - x.came));
  return { worst: big.length ? r6(Math.max(...big)) : null, meanGap: r6(cells.reduce((a, x) => a + (x.rows ? x.rows * Math.abs(x.said - x.came) : 0), 0) / list.length), tenths: cells };
}
const sure = (list) => r6(list.reduce((a, r) => a + (r.p - r.share) * ((r.y ? 1 : 0) - r.share), 0) / list.reduce((a, r) => a + (r.p - r.share) ** 2, 0));
const vsAll = (list) => Object.fromEntries(["share", "plain"].map((k) => { const g = gain(list, k); return [k, { mean: r6(g.mean), t: Math.round(g.t * 1e3) / 1e3, loss: r6(loss(list, k)) }]; }));
const kinds = KINDS.map((kind) => {
  const all = rows.filter((r) => r.kind === kind), list = all.filter((r) => GROUPS.includes(r.part)), g = gain(list, "share"), vs = vsAll(list), c = tenths(list), howSure = sure(list);
  const byPart = Object.fromEntries(GROUPS.map((p) => { const l = list.filter((r) => r.part === p), x = gain(l, "share"); return [p, { games: x.games, gain: r6(x.mean), overPlain: r6(gain(l, "plain").mean), howSure: sure(l), meanGap: tenths(l).meanGap }]; }));
  const better = vs.share.t >= 3 && Object.values(byPart).every((x) => x.gain > 0), calibrated = c.worst != null && c.worst <= 0.05 && c.meanGap <= 0.02, sureEnough = howSure >= 0.75 && howSure <= 1.25;
  const beside = Object.fromEntries((what === "judge" ? BESIDE : []).map((p) => { const l = all.filter((r) => r.part === p); return [p, { games: gain(l, "share").games, loss: r6(loss(l, "p")), vs: vsAll(l), howSure: sure(l), ...tenths(l) }]; }));
  return { kind, games: g.games, days: g.days, rows: list.length, loss: r6(loss(list, "p")), vs, byPart, howSure, better, calibrated, sureEnough, passes: better && calibrated && sureEnough, farFromPlain: r6(list.filter((r) => Math.abs(r.p - r.share) > 0.05).length / list.length), ...c, beside };
});
writeFileSync(`${out}/${what}${LATE || ""}-ts.json`, JSON.stringify({ registerId: "2026-12-31-card10-mlb-before-start-history", what, fit, skipped, gamesSeen: seen, walkEnds: w.day, kinds }, null, 1));
if (!LATE) writeFileSync(`${out}/${what}-rows-ts.txt`, rows.map((r) => `${r.game}|${r.kind}${r.i} ${r.p.toFixed(9)} ${r.share.toFixed(9)} ${r.plain.toFixed(9)} ${r.y ? 1 : 0}`).join("\n") + "\n");
if (what === "judge" && !LATE) writeFileSync(`${out}/walk-ts.json`, JSON.stringify({ walk: w, counts: sharesFor(2027), parks: Object.fromEntries([...new Set(days.filter((d) => d.season === 2026).flatMap((d) => d.games.map((g) => g.home)))].sort().map((t) => { const n = {}; for (const d of days) if (d.season === 2026) for (const g of d.games) if (g.home === t) n[g.park] = (n[g.park] ?? 0) + 1; return [t, Object.entries(n).sort((a, b) => b[1] - a[1])[0][0]]; })) }));
if (existsSync(`${out}/quiet`)) process.exit();
for (const k of kinds) console.log(k.kind, k.passes ? "PASSES" : "does not pass", JSON.stringify({ games: k.games, loss: k.loss, share: k.vs.share, plain: k.vs.plain, worst: k.worst, gap: k.meanGap, howSure: k.howSure, far: k.farFromPlain }));
console.log(JSON.stringify(skipped));
