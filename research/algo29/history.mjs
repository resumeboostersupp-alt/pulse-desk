// algo29 (register 2026-12-30-algo29-score-chance-history): the first of the two programs. Fits 'score-v1' on the fit
// seasons, one stretch number a kind on the choose seasons, and (with --final) scores the seasons kept aside, once.
//   node --experimental-strip-types research/algo29/history.mjs <NFL|NHL> <dir with nfl/ and nhl/> <out dir> [--final] [--made-up]
// Reads the reduced files of tools (each change of a score with its clock), the NFL games file and team weeks (scores, rest,
// quarterbacks and plays; no line or price), the NHL schedule. --made-up: games drawn from the model itself, no file read.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
const src = (p) => new URL(`../../src/lib/${p}`, import.meta.url).href;
const S = await import(src("algo29/score-chance.ts"));
const B = await import(src("algo29/before.ts"));
const [, , LEAGUE, DIR, OUT, ...flags] = process.argv;
const NFL = LEAGUE === "NFL", MADE = flags.includes("--made-up"), FINAL = flags.includes("--final");
const span = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
export const SEASONS = NFL ? { fit: span(2012, 2019), choose: [2020, 2021], aside: span(2022, 2025) } : { fit: span(2012, 2019), choose: span(2020, 2022), aside: span(2023, 2026) };
const MINUTES = [5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55, 58];
// How old a score may be (not judged): 5 and 10 minutes of play as registered, and what 5, 10 and 30 minutes by the clock on
// the wall come to: a game's 60 minutes take about 150 (NHL) and 190 (NFL).
const AGES = NFL ? [1.6, 3.2, 5, 9.5, 10] : [2, 4, 5, 10, 12];
const LINES = NFL ? { spread: [3.5, 6.5, 9.5, 13.5], total: [37.5, 41.5, 44.5, 47.5, 51.5] } : { spread: [1.5, 2.5], total: [4.5, 5.5, 6.5, 7.5] };
const ASKS = [{ kind: "winner", side: "home", line: 0 }, ...LINES.spread.flatMap((line) => ["home", "away"].map((side) => ({ kind: "spread", side, line }))), ...LINES.total.map((line) => ({ kind: "total", side: "over", line }))];
const rows = (text) => { const [h, ...r] = text.trim().split(/\r?\n/).map((l) => l.split(",")); return r.map((x) => Object.fromEntries(h.map((k, i) => [k, x[i]]))); };
const read = (f) => readFileSync(`${DIR}/${f}`, "utf8");
const WANT = [...SEASONS.fit, ...SEASONS.choose, ...(FINAL ? SEASONS.aside : [])];
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;

// ---------------------------------------------------------------- the games: { id, season, home, away, final, steps: [minute, home, away][], margin? }
const dropped = {};
const drop = (why) => { dropped[why] = (dropped[why] ?? 0) + 1; };
function ols(X, y) { // least squares through nothing but its columns
  const p = X[0].length, A = Array.from({ length: p }, (_, i) => [...Array.from({ length: p }, (_, j) => X.reduce((s, x) => s + x[i] * x[j], 0)), X.reduce((s, x, k) => s + x[i] * y[k], 0)]);
  for (let c = 0; c < p; c++) for (let r = 0; r < p; r++) if (r !== c) { const k = A[r][c] / A[c][c]; for (let j = c; j <= p; j++) A[r][j] -= k * A[c][j]; }
  return A.map((r, i) => r[p] / r[i]);
}
async function real() {
  const all = [], steps = new Map(), margins = new Map();
  if (NFL) {
    const M = await import(src("nfl-game-model.ts")), { parseCsv } = await import(src("outside/nflverse-usage.ts")), { nflGameResults } = await import(src("nfl-game-results.ts"));
    const gz = (f) => parseCsv(gunzipSync(readFileSync(`${DIR}/${f}`)).toString("utf8"));
    const games = M.gamesFromRows(gz("nfl/games.csv.gz")).filter((g) => g.season <= Math.max(...WANT));
    const stats = span(1999, Math.max(...WANT)).flatMap((y) => M.teamGamesFromRows(gz(`nfl/stats_team_week_${y}.csv.gz`)));
    for (const { game, f } of M.walk(games, stats).rows) margins.set(game.id, M.predict(nflGameResults.fit, f).margin);
    games.sort((a, b) => a.day.localeCompare(b.day) || (Number.isFinite(a.kickoff) && Number.isFinite(b.kickoff) ? a.kickoff - b.kickoff : 0) || a.id.localeCompare(b.id));
    for (const g of games) all.push({ id: g.id, season: g.season, day: g.day, home: g.home, away: g.away, homePts: g.homeScore, awayPts: g.awayScore });
    for (const y of WANT) for (const r of rows(read(`nfl/scores_${y}.csv`))) {
      const list = steps.get(r.game_id) ?? steps.set(r.game_id, []).get(r.game_id);
      list.push({ reg: Number(r.qtr) <= 4, min: Number(r.qtr) <= 4 ? (3600 - Number(r.left)) / 60 : 60 + Number(r.qtr) + (3600 - Number(r.left)) / 3600, h: Number(r.home), a: Number(r.away) });
    }
  } else {
    for (const y of span(2010, Math.max(...WANT))) for (const r of rows(read(`nhl/schedule_${y}.csv`))) {
      if (!/^(R|P)$/.test(r.game_type) || !/^(OFF|FINAL)$/.test(r.game_state)) continue;
      all.push({ id: r.game_id, season: y, day: r.game_date, at: r.game_time, home: r.home_team_abbr, away: r.away_team_abbr, homePts: Number(r.home_score), awayPts: Number(r.away_score) });
    }
    all.sort((a, b) => a.day.localeCompare(b.day) || a.at.localeCompare(b.at) || a.id.localeCompare(b.id));
    for (const y of WANT) for (const r of rows(read(`nhl/goals_${y}.csv`))) {
      if (r.type === "SO") continue;
      const [m, s] = r.time.split(":").map(Number), list = steps.get(r.game_id) ?? steps.set(r.game_id, []).get(r.game_id);
      list.push({ reg: Number(r.period) <= 3, min: (Number(r.period) - 1) * 20 + m + s / 60, h: Number(r.home), a: Number(r.away) });
    }
  }
  const walk = B.emptyWalk(), seen = [];
  for (const g of all) {
    const x = B.look(LEAGUE, walk, g);
    if (x) seen.push({ g, x });
    B.take(LEAGUE, walk, g);
  }
  const fitRows = seen.filter(({ g }) => SEASONS.fit.includes(g.season) && g.homePts != null), pts = (g) => g.homePts + g.awayPts;
  const before = { w: ols(fitRows.map(({ x }) => [x.dev]), fitRows.map(({ g, x }) => pts(g) - x.L))[0] };
  if (!NFL) [before.home, before.gap] = ols(fitRows.map(({ x }) => [1, x.eloGap / 100]), fitRows.map(({ g }) => g.homePts - g.awayPts));
  const out = [];
  for (const { g, x } of seen) {
    if (!WANT.includes(g.season) || g.homePts == null) continue;
    const list = (steps.get(g.id) ?? []).sort((a, b) => a.min - b.min || a.h + a.a - b.h - b.a), end = list.at(-1) ?? { h: 0, a: 0, reg: true }, reg = list.filter((s) => s.reg).at(-1) ?? { h: 0, a: 0 };
    const shootout = !NFL && end.h === end.a && Math.abs(g.homePts - g.awayPts) === 1 && Math.min(g.homePts, g.awayPts) === end.h;
    if (!shootout && (end.h !== g.homePts || end.a !== g.awayPts)) { drop("plays do not add up to the final score"); continue; }
    if (NFL && margins.get(g.id) == null) { drop("no pre-game figure"); continue; }
    out.push({ id: g.id, season: g.season, final: { home: g.homePts, away: g.awayPts }, reg: { home: reg.h, away: reg.a }, steps: list.filter((s) => s.reg), before: B.expected(x, before, margins.get(g.id)), x, margin: margins.get(g.id) });
  }
  return { games: out, before, walk };
}
/** Games drawn from a known model: both programs must find its numbers again and be calibrated on it. */
function madeUp() {
  let a = 20261230;
  const u = () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const mix = NFL ? [[2, 0.02], [3, 0.4], [6, 0.05], [7, 0.5], [8, 0.03]] : [[1, 1]], games = [], base = NFL ? 22 : 3;
  for (const season of WANT) for (let i = 0; i < (NFL ? 270 : 600); i++) {
    const tilt = (u() - 0.5) * (NFL ? 14 : 1.4), before = { home: base + tilt / 2, away: base - tilt / 2 }, steps = [];
    const each = mix.reduce((s, [v, q]) => s + v * q, 0), st = { home: 0, away: 0 };
    for (const side of ["home", "away"]) for (let t = 0; ;) {
      t += (-Math.log(1 - u()) * 60 * each) / before[side];
      if (t >= 60) break;
      let x = u(), v = mix[0][0];
      for (const [val, q] of mix) { v = val; if ((x -= q) < 0) break; }
      steps.push({ min: t, side, v, reg: true });
    }
    steps.sort((p, q) => p.min - q.min);
    for (const s of steps) { st[s.side] += s.v; s.h = st.home; s.a = st.away; }
    const reg = { ...st }, final = { ...st };
    if (final.home === final.away) final[u() < 0.5 ? "home" : "away"] += NFL ? 3 : 1;
    games.push({ id: `${season}-${i}`, season, final, reg, steps, before });
  }
  return { games, before: { w: 0 }, walk: null };
}

const { games, before, walk } = MADE ? madeUp() : await real();
const stateAt = (g, minute) => { let h = 0, a = 0; for (const s of g.steps) { if (s.min > minute + 1e-9) break; h = s.h; a = s.a; } return { played: minute, home: h, away: a }; };
const of = (list) => games.filter((g) => list.includes(g.season));

// ---------------------------------------------------------------- models 2, 4 and 5 from the fit seasons
const fitGames = of(SEASONS.fit), n = S.LEADS[LEAGUE];
const avg = mean(fitGames.flatMap((g) => [g.before.home, g.before.away]));
const table = MINUTES.map((m) => {
  const cell = Array.from({ length: n }, () => ({ n: 0, left: 0, exp: 0 })), all = { n: 0, left: 0, exp: 0 };
  for (const g of fitGames) {
    const st = stateAt(g, m);
    for (const [me, you] of [["home", "away"], ["away", "home"]]) for (const c of [cell[S.leadOf(LEAGUE, st[me] - st[you])], all]) { c.n++; c.left += g.reg[me] - st[me]; c.exp += g.before[me]; }
  }
  const whole = all.left / all.exp;
  return { whole, row: cell.map((c) => (c.n < 200 ? whole : c.left / c.exp)) };
});
const start = mean(fitGames.flatMap((g) => [g.reg.home, g.reg.away])) / avg;
const count = new Map();
if (NFL) for (const g of fitGames) {
  let p = { h: 0, a: 0, min: 0 };
  const jumps = [];
  for (const s of g.steps) { const side = s.h !== p.h ? "h" : "a", v = s[side] - p[side], last = jumps.at(-1); if (v > 0) { if (last && last.side === side && last.v === 6 && v <= 2) last.v += v; else jumps.push({ side, v }); } p = s; }
  for (const j of jumps) if ([2, 3, 6, 7, 8].includes(j.v)) count.set(j.v, (count.get(j.v) ?? 0) + 1); else drop("score of another size");
}
const scored = [...count.values()].reduce((x, y) => x + y, 0);
const mix = NFL ? [2, 3, 6, 7, 8].map((v) => [v, (count.get(v) ?? 0) / scored]).filter(([, q]) => q > 0) : [[1, 1]];
const level = fitGames.filter((g) => g.reg.home === g.reg.away), share = (f) => level.filter((g) => f(g.final.home - g.final.away)).length / level.length;
const extra = (NFL
  ? [{ home: 3, away: 0, share: share((m) => m > 0 && m <= 3) }, { home: 6, away: 0, share: share((m) => m > 3) }, { home: 0, away: 3, share: share((m) => m < 0 && m >= -3) }, { home: 0, away: 6, share: share((m) => m < -3) }, { home: 0, away: 0, share: share((m) => m === 0) }]
  : [{ home: 1, away: 0, share: share((m) => m > 0) }, { home: 0, away: 1, share: share((m) => m < 0) }]).filter((x) => x.share > 0);
const shape = { avg, minutes: [0, ...MINUTES, 60], r: [new Array(n).fill(1), ...table.map((t) => t.row), new Array(n).fill(0)], all: [1, ...table.map((t) => t.whole), 0], mix, extra, stretch: { winner: 1, spread: 1, total: 1 } };

// ---------------------------------------------------------------- model 6
const cases = (list) => list.flatMap((g) => MINUTES.map((m) => { const st = stateAt(g, m); return { g, st, y: ASKS.map((q) => (S.alreadyPast(q, st) ? null : S.cameTrue(q, g.final))) }; }));
/** Mean log loss of the three kinds, each kind's rows alike. */
function lossOf(fit, list) {
  const sum = { winner: [0, 0], spread: [0, 0], total: [0, 0] };
  for (const c of list) { const p = S.scoreChances(LEAGUE, fit, c.g.before, c.st, ASKS, true); p.forEach((x, i) => { if (c.y[i] != null) { const k = sum[ASKS[i].kind]; k[0] += S.logLoss(x, c.y[i]); k[1]++; } }); }
  return mean(S.KINDS.map((k) => sum[k][0] / sum[k][1]));
}
const fitCases = cases(fitGames), tried = [];
for (const g of [0.6, 0.8, 1, 1.2]) for (const K of NFL ? [7, 14, 28, 56, null] : [1, 2, 4, 8, null]) for (const s of [0, 0.2, 0.4, 0.6]) tried.push({ g, K, s, loss: lossOf({ ...shape, g, K, s }, fitCases) });
tried.sort((a, b) => a.loss - b.loss);
const { g: bestG, K, s } = tried[0], fit = { ...shape, g: bestG, K, s };
const chooseP = cases(of(SEASONS.choose)).flatMap((c) => S.scoreChances(LEAGUE, fit, c.g.before, c.st, ASKS, true).flatMap((p, i) => (c.y[i] == null ? [] : [{ kind: ASKS[i].kind, x: Math.log(Math.min(1 - 1e-9, Math.max(1e-9, p)) / (1 - Math.min(1 - 1e-9, Math.max(1e-9, p)))), y: c.y[i] }])));
for (const kind of S.KINDS) {
  const own = chooseP.filter((r) => r.kind === kind), loss = (c) => own.reduce((a, r) => a + S.logLoss(1 / (1 + Math.exp(-c * r.x)), r.y), 0);
  let lo = 0.5, hi = 1.6;
  for (let i = 0; i < 40; i++) { const a = lo + (hi - lo) / 3, b = hi - (hi - lo) / 3; if (loss(a) < loss(b)) hi = b; else lo = a; }
  fit.stretch[kind] = Math.round(((lo + hi) / 2) * 1000) / 1000;
}
const rd = (x, k = 6) => (typeof x === "number" ? Math.round(x * 10 ** k) / 10 ** k : x);
const deep = (x) => (Array.isArray(x) ? x.map(deep) : x && typeof x === "object" ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, deep(v)])) : rd(x));
const frozen = deep(fit);

// ---------------------------------------------------------------- the reading
function reading(seasons) {
  const list = of(seasons), per = Object.fromEntries(S.KINDS.map((k) => [k, []])), tenths = Object.fromEntries(S.KINDS.map((k) => [k, Array.from({ length: 10 }, () => ({ n: 0, said: 0, came: 0, games: new Set() }))]));
  const parts = {}, old = { now: {}, noView: {} }, brier = {};
  const put = (o, k, v) => { const c = (o[k] ??= [0, 0]); c[0] += v; c[1]++; };
  const even = { home: frozen.avg, away: frozen.avg };
  for (const g of list) {
    const acc = Object.fromEntries(S.KINDS.map((k) => [k, [0, 0, 0, 0]])), was = S.beforeChances(LEAGUE, frozen, g.before, ASKS);
    for (const m of MINUTES) {
      const st = stateAt(g, m), p = S.scoreChances(LEAGUE, frozen, g.before, st, ASKS), pace = S.paceChances(LEAGUE, frozen, g.before, st, ASKS), flat = S.scoreChances(LEAGUE, frozen, even, st, ASKS);
      const late = AGES.map((d) => (m < 15 ? null : S.scoreChances(LEAGUE, frozen, g.before, stateAt(g, m - d), ASKS)));
      ASKS.forEach((q, i) => {
        if (S.alreadyPast(q, st)) return;
        const y = S.cameTrue(q, g.final);
        if (y == null) return;
        const a = acc[q.kind], ll = S.logLoss(p[i], y), t = tenths[q.kind][Math.min(9, Math.floor(p[i] * 10))];
        a[0] += ll; a[1] += S.logLoss(was[i], y); a[2] += S.logLoss(pace[i], y); a[3]++;
        t.n++; t.said += p[i]; t.came += y ? 1 : 0; t.games.add(g.id);
        const part = `${q.kind} minute ${m}`;
        (parts[part] ??= [0, 0, 0, 0]); parts[part][0] += ll; parts[part][1] += S.logLoss(was[i], y); parts[part][2] += S.logLoss(pace[i], y); parts[part][3]++;
        for (const [name, x] of [["ours", p[i]], ["before", was[i]], ["pace", pace[i]]]) put(brier, `${q.kind} ${name}`, (x - (y ? 1 : 0)) ** 2);
        put(old.noView, q.kind, S.logLoss(flat[i], y));
        if (late[0]) { put(old.now, q.kind, ll); AGES.forEach((d, j) => put((old[d] ??= {}), q.kind, S.logLoss(late[j][i], y))); }
      });
    }
    for (const k of S.KINDS) if (acc[k][3]) per[k].push({ season: g.season, ours: acc[k][0] / acc[k][3], before: acc[k][1] / acc[k][3], pace: acc[k][2] / acc[k][3] });
  }
  const stat = (xs) => { const m = mean(xs), sd = Math.sqrt(xs.reduce((a, x) => a + (x - m) ** 2, 0) / (xs.length - 1)), se = sd / Math.sqrt(xs.length); return { gain: rd(m, 5), se: rd(se, 5), t: rd(m / se, 2) }; };
  return Object.fromEntries(S.KINDS.map((k) => {
    const v = per[k], against = Object.fromEntries(["before", "pace"].map((o) => [o, { ...stat(v.map((r) => r[o] - r.ours)), loss: rd(mean(v.map((r) => r[o])), 5), seasons: Object.fromEntries(seasons.map((y) => [y, rd(mean(v.filter((r) => r.season === y).map((r) => r[o] - r.ours)), 5)])) }]));
    const bands = tenths[k].map((t, i) => ({ from: i / 10, rows: t.n, games: t.games.size, said: t.n ? rd(t.said / t.n, 4) : null, came: t.n ? rd(t.came / t.n, 4) : null })), total = bands.reduce((a, b) => a + b.rows, 0);
    const gap = bands.reduce((a, b) => a + (b.rows ? b.rows * Math.abs(b.said - b.came) : 0), 0) / total, worst = Math.max(...bands.filter((b) => b.games >= 100).map((b) => Math.abs(b.said - b.came)));
    const better = ["before", "pace"].every((o) => against[o].t >= 3 && Object.values(against[o].seasons).every((x) => x > 0)), calibrated = worst <= 0.06 && gap <= 0.025;
    const avgOf = (o) => (o[k] ? rd(o[k][0] / o[k][1], 5) : null);
    return [k, { games: v.length, rows: total, loss: rd(mean(v.map((r) => r.ours)), 5), against, tenths: bands, meanGap: rd(gap, 4), worstGap: rd(worst, 4), better, calibrated, passes: better && calibrated,
      brier: Object.fromEntries(["ours", "before", "pace"].map((o) => [o, avgOf({ [k]: brier[`${k} ${o}`] })])), oldScore: { fromMinute: 15, fresh: avgOf(old.now), playMinutesOld: AGES.map((d) => [d, avgOf(old[d])]) }, withoutOurView: avgOf(old.noView),
      byMinute: MINUTES.map((m) => { const c = parts[`${k} minute ${m}`]; return c ? [m, rd(c[0] / c[3], 4), rd(c[1] / c[3], 4), rd(c[2] / c[3], 4)] : [m, null, null, null]; }) }];
  }));
}
const out = { registerId: "2026-12-30-algo29-score-chance-history", program: "typescript", league: LEAGUE, madeUp: MADE, at: new Date().toISOString(), seasons: SEASONS, games: { fit: fitGames.length, choose: of(SEASONS.choose).length, aside: of(SEASONS.aside).length }, dropped, startShare: rd(start), before: deep(before), fit: frozen, best: deep(tried.slice(0, 5)), worst: deep(tried.at(-1)), chosen: reading(SEASONS.choose), ...(FINAL ? { aside: reading(SEASONS.aside) } : {}) };
const tag = `${LEAGUE.toLowerCase()}${MADE ? "-made-up" : ""}`;
writeFileSync(`${OUT}/${tag}-ts.json`, JSON.stringify(out, null, 1) + "\n");
// what the second program is handed: the games, with the NFL margin of the frozen model (no line, no price)
writeFileSync(`${OUT}/${tag}-games.json`, JSON.stringify(games.map((g) => [g.id, g.season, rd(g.before.home), rd(g.before.away), g.final.home, g.final.away, g.reg.home, g.reg.away, g.steps.map((x) => [rd(x.min, 4), x.h, x.a]), g.margin == null ? null : rd(g.margin)])));
if (walk && existsSync(OUT)) writeFileSync(`${OUT}/${tag}-walk.json`, JSON.stringify(deep(walk)));
const say = (r) => Object.entries(r).map(([k, v]) => `${k}: loss ${v.loss} | before +${v.against.before.gain} t ${v.against.before.t} | pace +${v.against.pace.gain} t ${v.against.pace.t} | gap ${v.meanGap} worst ${v.worstGap} | ${v.passes ? "PASSES" : "does not pass"}`).join("\n");
console.log(tag, JSON.stringify(out.games), JSON.stringify(dropped), "\nfit", bestG, K, s, JSON.stringify(frozen.stretch), "\nchoose seasons\n" + say(out.chosen) + (FINAL ? "\nKEPT ASIDE\n" + say(out.aside) : ""));
