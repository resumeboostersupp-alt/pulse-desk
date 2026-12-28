// buys11 (accurate BUY ratings, round 11, 2026-12-28): how the stricter BUY has lost, how many separate stocks its list
// moves like, and what SPY's line does to it. Registers 2026-12-28-buys11-strict-buy-bad-stretches, -strict-buy-crowding
// and -spy-line-flips, all pushed before this script. Descriptive: nothing passes or fails here. GitHub Actions only
// (.github/workflows/buys11-run.yml); no market-data host is asked; raw rows stay in the runner and are deleted.
//
//   LEARN_PARTS=<dir> node ... scripts/buys11.mjs run <out>
//   LEARN_SMOKE=1 LEARN_SMOKE_DAYS=1500 ... on made-up random walks (mechanics only; marked smoke)
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as W from "../src/lib/learn/wl-model.ts";
import * as S6 from "../src/lib/ratings6/study.ts";
import { priceOnly } from "../src/lib/buys3/study.ts";
import { factsOf, indicatorRule, strongBuy } from "../src/lib/signals/asset-signal.ts";
import { F } from "../src/lib/learn/learn5.ts";
import { S1, marketUp, nearHigh } from "../src/lib/buys1/strict.ts";
import { universe as listed } from "../src/lib/universe-data.ts";
import { cheapUniverse } from "../src/lib/cheap-universe-data.ts";
import { CROWD, averageCorrelation, crowdOf, scaledReturns, separateBets, topSector } from "../src/lib/buys11/crowd.ts";
import * as B from "../src/lib/buys11/study.ts";
import * as X from "./learn-wl-challenger.mjs";
import { load } from "./buys2.mjs";

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const SMOKE = process.env.LEARN_SMOKE === "1";
const t0 = Date.now();
const log = (...a) => console.log(`${Math.round((Date.now() - t0) / 1000)}s`, ...a);
const r4 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e4) / 1e4);
const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const q = (xs, p) => { const a = xs.filter(Number.isFinite).sort((x, y) => x - y); return a.length ? r4(a[Math.floor(p * (a.length - 1))]) : null; };
const mid = (xs) => ({ n: xs.length, low: q(xs, 0.25), median: q(xs, 0.5), high: q(xs, 0.75) });
const K = B.K11;

function entryHash(id) {
  if (SMOKE) return "smoke";
  const e = JSON.parse(readFileSync(here("../research/register.json"), "utf8")).entries.find((x) => x.id === id);
  if (!e) throw new Error(`register entry ${id} is missing: register before running`);
  return createHash("sha256").update(JSON.stringify(e)).digest("hex");
}

const LIST = new Map();
for (const x of [...cheapUniverse.markets, ...listed.markets]) LIST.set(X.norm(x.s), x);
const sectorOf = (id) => LIST.get(id)?.sec || null;

/** Companies only, each with the product of the share splits dated after every session (its price as traded). */
function companiesOf({ panel, cikOf, splits }) {
  const out = [];
  for (const s of panel.series) {
    const id = X.norm(s.id);
    if (!cikOf.has(id)) continue;
    const sp = (splits.get(id) ?? []).slice().sort((a, b) => (a[0] < b[0] ? 1 : -1));
    const later = new Float64Array(s.d.length), jump = new Int32Array(s.d.length).fill(2 ** 30);
    let k = 0, f = 1;
    for (let i = s.d.length - 1; i >= 0; i--) { while (k < sp.length && sp[k][0] > s.d[i]) f *= sp[k++][1]; later[i] = f; }
    for (let i = s.d.length - 2; i >= 0; i--) { const r = s.c[i + 1] / s.c[i]; jump[i] = r > S6.R6.jump || r < 1 / S6.R6.jump ? i + 1 : jump[i + 1]; }
    out.push({ s, id, sector: sectorOf(id), later, jump, c: Array.from(s.c) });
  }
  return out;
}

/** One session: the rule's names, every company as easy to trade, and each one's return over the next 20 sessions. */
function readSession(cos, master, spy, bench, up, m, tally) {
  const easy = [], names = [], has = m + K.h < master.length;
  for (const x of cos) {
    const { s, c } = x, t = s.at[m];
    if (!(t >= S1.bars - 1) || !(s.mi[t - (S1.bars - 1)] >= m - (S1.bars - 1) - 10)) continue;
    if (!(c[t] * x.later[t] >= S1.close) || !(S6.medDv(s.c, s.v, t) >= S1.dv)) continue;
    let ret = NaN, stopped = false;
    if (has) {
      const u = t + K.h, e = c.length - 1;
      if (u <= e && s.mi[u] >= 0 && s.mi[u] - m <= K.h + 3) { if (x.jump[t] > u) ret = c[u] / c[t] - 1; else tally.jump++; }
      else if (s.mi[e] >= 0 && s.mi[e] < m + K.h && s.mi[e] < master.length - 10 && x.jump[t] > e) { ret = c[e] / c[t] - 1; stopped = true; }
      else tally.broken++;
    }
    const row = { x, t, ret, stopped, year: t >= 252 ? c[t] / c[t - 252] - 1 : NaN, mom: t >= 252 ? c[t - 21] / c[t - 252] - 1 : NaN };
    easy.push(row);
    if (!up) continue;
    let hi = 0;
    for (let j = t - S1.bars + 1; j <= t; j++) if (c[j] > hi) hi = c[j];
    if (c[t] / hi - 1 < -S1.nearHigh - 1e-9) continue;
    const bars = [];
    for (let j = Math.max(0, t - F.barsForRule + 1); j <= t; j++) bars.push({ day: s.d[j], close: c[j], volume: s.v[j] });
    const f = factsOf(bars, "equity", bench), r = f ? indicatorRule(f, bars.length) : null;
    if (r?.reading === "buy" && strongBuy(f) && nearHigh(c.slice(t - S1.bars + 1, t + 1)) === true) names.push(row);
  }
  return { easy, names };
}

function winnersGap(easy) {
  const a = easy.filter((r) => Number.isFinite(r.mom) && Number.isFinite(r.ret)).sort((p, r) => p.mom - r.mom), k = Math.floor(a.length / 5);
  return k >= 5 ? mean(a.slice(-k).map((r) => r.ret)) - mean(a.slice(0, k).map((r) => r.ret)) : null;
}

function crowdAt(names, easy, spyC, m, index) {
  const less = Array.from(spyC.slice(m - CROWD.returns, m + 1)), cache = new Map();
  const z = (r, own) => { const k = `${r.x.id}|${own}`; if (!cache.has(k)) { const { s, c } = r.x; cache.set(k, s.mi[r.t - CROWD.returns] === m - CROWD.returns ? scaledReturns(c.slice(r.t - CROWD.returns, r.t + 1), own ? less : undefined) : null); } return cache.get(k); };
  const raw = crowdOf(names.map((r) => z(r, false))), own = crowdOf(names.map((r) => z(r, true)));
  if (!raw) return null;
  const R = S6.mulberry(CROWD.seed + index), pool = easy.filter((r) => z(r, false)), draw = { raw: [], own: [] };
  for (let d = 0; d < CROWD.draws && pool.length > raw.n; d++) {
    for (let i = 0; i < raw.n; i++) { const j = i + Math.floor(R() * (pool.length - i)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
    draw.raw.push(averageCorrelation(pool.slice(0, raw.n).map((r) => z(r, false))));
    draw.own.push(averageCorrelation(pool.slice(0, raw.n).map((r) => z(r, true)).filter(Boolean)));
  }
  const g = (xs) => { const r = mean(xs); return r == null ? null : { r, bets: separateBets(raw.n, r) }; };
  return { raw, own, drawRaw: g(draw.raw), drawOwn: g(draw.own) };
}

function run(outDir) {
  const hashes = Object.fromEntries(Object.values(B.IDS_B11).map((id) => [id, entryHash(id)]));
  const D = load(), { master, spy } = D.panel, cos = companiesOf(D);
  const spyC = SMOKE ? Float64Array.from(spy.c) : priceOnly(master, spy.c, JSON.parse(readFileSync(here("../research/buys3/spy-dividends.json"), "utf8")).steps);
  const line = master.map((_, m) => (m >= S1.sma - 1 ? spyC[m] / mean(Array.from(spyC.slice(m - S1.sma + 1, m + 1))) - 1 : null));
  const up = master.map((_, m) => (m >= S1.sma - 1 ? marketUp(Array.from(spyC.slice(m - S1.sma + 1, m + 1))) : null));
  const wild = (m) => { let a = 0, b = 0; for (let i = m - 19; i <= m; i++) { const x = Math.log(spyC[i] / spyC[i - 1]); a += x; b += x * x; } return Math.sqrt(Math.max(0, b / 20 - (a / 20) ** 2) * 252) >= K.wild; };
  const flips = B.flipsOf(up), backAt = new Int32Array(master.length).fill(-1), offAt = new Int32Array(master.length).fill(-1);
  { let on = -1, off = -1; const next = new Map(flips.map((f) => [f.m, f])); for (let m = 0; m < master.length; m++) { const f = next.get(m); if (f?.on) on = m; backAt[m] = up[m] ? on : -1; } for (let m = master.length - 1; m >= 0; m--) { offAt[m] = up[m] ? off : -1; const f = next.get(m); if (f && !f.on) off = m; } }
  log(`${master[0]} to ${master.at(-1)}, ${cos.length} companies, ${flips.length} flips`);

  const benchDays = master.map((d, i) => ({ day: d, close: spyC[i] }));
  const tally = { jump: 0, broken: 0, stoppedNames: 0, stoppedBase: 0, nameSessions: 0, emptyUp: 0 }, sessions = [];
  for (let m = Math.max(S1.bars, S1.sma); m < master.length; m++) {
    if (!SMOKE && master[m] < K.from) continue;
    if (!up[m]) { sessions.push({ m, up: false, n: 0 }); continue; }
    const { easy, names } = readSession(cos, master, spyC, benchDays.slice(Math.max(0, m - F.barsForRule + 1), m + 1), true, m, tally);
    if (!names.length) tally.emptyUp++;
    const s = { m, up: true, n: names.length, easy: easy.length, sector: topSector(names.map((r) => r.x.sector)), year: q(names.map((r) => r.year), 0.5), crowd: names.length >= CROWD.minNames ? crowdAt(names, easy, spyC, m, m) : null };
    if (m + K.h < master.length) {
      const spy20 = spyC[m + K.h] / spyC[m] - 1, got = names.filter((r) => Number.isFinite(r.ret)), base = easy.filter((r) => Number.isFinite(r.ret));
      tally.nameSessions += got.length; tally.stoppedNames += got.filter((r) => r.stopped).length; tally.stoppedBase += base.filter((r) => r.stopped).length;
      if (got.length) Object.assign(s, { graded: got.length, spy20, adj20: spy.c[m + K.h] / spy.c[m] - 1, own: mean(got.map((r) => r.ret)), base: mean(base.map((r) => r.ret)), winners: winnersGap(easy), lineLost: Array.from({ length: K.h }, (_, i) => up[m + 1 + i]).some((v) => v === false) });
    }
    sessions.push(s);
    if (m % 250 === 0) log(`${master[m]}: ${easy.length} easy to trade, ${names.length} names`);
  }

  // ---- 1. the bad stretches
  const S = sessions.filter((s) => (s.graded ?? 0) >= K.minNames);
  for (const s of S) s.v = s.own - s.spy20 - K.cost;
  const hotCut = q(S.map((s) => s.year), 1 - K.hotTop);
  const CIRC = [
    ["near-line", "known", "SPY no more than 1% above its 200-session average", (s) => line[s.m] <= K.nearLine],
    ["wild", "known", "SPY's last 20 daily moves at 20% a year or more", (s) => wild(s.m)],
    ["rebound", "known", "a sharp rebound after a fall of 7% or more", (s) => B.rebound(spyC, s.m)],
    ["sector", "known", "one sector holds 40% or more of the names", (s) => (s.n >= K.sectorNames ? (s.sector?.share ?? 0) >= K.sector : null)],
    ["hot-year", "known", "the names' typical past year in the top fifth of all sessions", (s) => s.year >= hotCut],
    ["came-back", "known", "the list came back within the last 10 sessions", (s) => backAt[s.m] >= 0 && s.m - backAt[s.m] < K.back],
    ["spy-fell", "after", "SPY fell 3% or more over the 20 sessions", (s) => s.spy20 <= K.spyFell],
    ["spy-rose", "after", "SPY rose 5% or more over the 20 sessions", (s) => s.spy20 >= K.spyRose],
    ["line-lost", "after", "SPY closed at or under its average inside the 20 sessions", (s) => s.lineLost],
    ["winners-behind", "after", "past winners fell at least 3 points behind past losers", (s) => (s.winners == null ? null : s.winners <= K.winnersBehind)],
  ];
  const flags = CIRC.map(([, , , is]) => S.map(is)), ms = S.map((s) => s.m);
  const table = (vals) => {
    const worst = B.worstOf(vals), circumstances = CIRC.map(([id, when, label], k) => B.circumstance({ id, when, label }, flags[k], worst, ms, SMOKE ? 100 : undefined));
    for (const c of circumstances) for (const k of ["worstShare", "allShare", "ratio", "shiftsAsHigh"]) c[k] = r4(c[k]);
    const at = new Map(ms.map((m, i) => [m, i]));
    const stretches = B.stretchesOf(worst.map((i) => ms[i])).map((g) => {
      const is = g.map((m) => at.get(m)), low = is.reduce((a, b) => (vals[b] < vals[a] ? b : a));
      return { from: master[g[0]], to: master[g.at(-1)], sessions: g.length, names: r4(mean(is.map((i) => S[i].n))), value: r4(mean(is.map((i) => vals[i]))), lowest: r4(vals[low]), spy: r4(mean(is.map((i) => S[i].spy20))), own: r4(mean(is.map((i) => S[i].own))), base: r4(mean(is.map((i) => S[i].base))), sector: S[low].sector?.sector ?? null, held: CIRC.flatMap(([id], k) => (is.filter((i) => flags[k][i]).length * 2 >= is.length ? [id] : [])) };
    });
    return { cut: r4(Math.max(...worst.map((i) => vals[i]))), sessions: worst.length, mean: r4(mean(worst.map((i) => vals[i]))), stretches, circumstances, named: B.mayName(circumstances).map((c) => c.id) };
  };
  const V = S.map((s) => s.v), own = S.map((s) => s.own);
  const years = [...new Set(S.map((s) => master[s.m].slice(0, 4)))].map((y) => { const a = S.filter((s) => master[s.m].startsWith(y)); return { year: y, sessions: a.length, names: r4(mean(a.map((s) => s.n))), value: r4(mean(a.map((s) => s.v))), own: r4(mean(a.map((s) => s.own))), spy: r4(mean(a.map((s) => s.spy20))), base: r4(mean(a.map((s) => s.base - s.spy20 - K.cost))) }; });
  const fifth = sessions.filter((s) => s.graded && (s.m - (W.WINDOW - 1)) % K.step === 0 && master[s.m] >= "2020-04-01");
  const bad = {
    registerId: B.IDS_B11.bad,
    data: { from: master[S[0].m], to: master[S.at(-1).m], counted: S.length, nameSessions: tally.nameSessions, names: mid(S.map((s) => s.n)), gradedAtLastClose: { names: tally.stoppedNames, base: tally.stoppedBase }, brokenSeries: tally.broken, leftOutJumps: tally.jump, notCompanies: D.panel.series.length - cos.length },
    all: { mean: r4(mean(V)), median: q(V, 0.5), p10: q(V, 0.1), p90: q(V, 0.9), aheadOfSpy: r4(V.filter((x) => x > 0).length / V.length), own: { mean: r4(mean(own)), median: q(own, 0.5), p10: q(own, 0.1) }, base: r4(mean(S.map((s) => s.base - s.spy20 - K.cost))) },
    againstSpy: table(V), ownReturn: table(own), hotYearCut: hotCut, byYear: years,
    check: { note: "every fifth session from April 2020, as buys1 read it (-0.26%, funds in, laggards out, dividends in SPY)", sessions: fifth.length, priceOnlySpy: r4(mean(fifth.map((s) => s.own - s.spy20 - K.cost))), dividendsInSpy: r4(mean(fifth.map((s) => s.own - s.adj20 - K.cost))),
      // added after the first reading: how much the choice of which fifth session moves this figure
      otherFifths: Array.from({ length: K.step }, (_, k) => { const a = sessions.filter((s) => s.graded && (s.m - (W.WINDOW - 1)) % K.step === k && master[s.m] >= "2020-04-01"); return { sessions: a.length, dividendsInSpy: r4(mean(a.map((s) => s.own - s.adj20 - K.cost))) }; }) },
  };

  // ---- 2. crowding
  const C = sessions.filter((s) => s.crowd), worstSet = new Set(B.worstOf(V).map((i) => ms[i]));
  const c4 = (c) => c && { r: r4(c.r), bets: r4(c.bets) };
  const crowdMid = (a) => ({ sessions: a.length, names: mid(a.map((s) => s.crowd.raw.n)), bets: mid(a.map((s) => s.crowd.raw.bets)), r: mid(a.map((s) => s.crowd.raw.r)), drawBets: mid(a.map((s) => s.crowd.drawRaw?.bets ?? NaN)), drawR: mid(a.map((s) => s.crowd.drawRaw?.r ?? NaN)), fewerThanDraw: r4(mean(a.filter((s) => s.crowd.drawRaw).map((s) => (s.crowd.raw.bets < s.crowd.drawRaw.bets ? 1 : 0)))), withoutSpy: { bets: mid(a.map((s) => s.crowd.own?.bets ?? NaN)), drawBets: mid(a.map((s) => s.crowd.drawOwn?.bets ?? NaN)), r: mid(a.map((s) => s.crowd.own?.r ?? NaN)), drawR: mid(a.map((s) => s.crowd.drawOwn?.r ?? NaN)) }, topSector: mid(a.map((s) => s.sector?.share ?? NaN)), sector30: r4(mean(a.map((s) => ((s.sector?.share ?? 0) >= 0.3 ? 1 : 0)))), sector40: r4(mean(a.map((s) => ((s.sector?.share ?? 0) >= 0.4 ? 1 : 0)))) });
  const crowd = {
    registerId: B.IDS_B11.crowd, all: crowdMid(C), from20Names: crowdMid(C.filter((s) => s.n >= 20)), beforeWorstTenth: crowdMid(C.filter((s) => worstSet.has(s.m))),
    byYear: [...new Set(C.map((s) => master[s.m].slice(0, 4)))].map((y) => { const x = crowdMid(C.filter((s) => master[s.m].startsWith(y))); return { year: y, sessions: x.sessions, names: x.names.median, bets: x.bets.median, drawBets: x.drawBets.median, ownBets: x.withoutSpy.bets.median, ownDrawBets: x.withoutSpy.drawBets.median, topSector: x.topSector.median }; }),
    newest: C.slice(-1).map((s) => ({ day: master[s.m], n: s.n, raw: c4(s.crowd.raw), own: c4(s.crowd.own), drawRaw: c4(s.crowd.drawRaw), drawOwn: c4(s.crowd.drawOwn), sector: s.sector && { ...s.sector, share: r4(s.sector.share) } }))[0] ?? null,
  };

  // ---- 3. SPY's line
  const rowsOf = (is) => S.filter(is).map((s) => ({ m: s.m, n: s.n, gap: s.own - s.base, net: s.v }));
  const since = (s) => (backAt[s.m] < 0 ? Infinity : s.m - backAt[s.m]);
  const isA = (s) => since(s) === 0, isB = (s) => since(s) >= 1 && since(s) < K.back, isC = (s) => offAt[s.m] === s.m + 1, isD = (s) => line[s.m] <= K.atLine;
  const cell = (is, block) => { const c = B.cellOf(rowsOf(is), block); return { ...c, gap: r4(c.gap), spy: r4(c.spy), early: r4(c.early), late: r4(c.late) }; };
  const cells = { firstDayBack: cell(isA), days2to10Back: cell(isB), first10DaysBack: cell((s) => isA(s) || isB(s)), lastDayBeforeOff: cell(isC), withinHalfPoint: cell(isD), everyOther: cell((s) => !isA(s) && !isB(s) && !isC(s) && !isD(s), true) };
  const from0 = master.findIndex((_, m) => up[m] != null), offs = B.spells(flips, false), ons = B.spells(flips, true);
  const close = master.map((_, m) => m).filter((m) => up[m] && line[m] >= K.today[0] && line[m] <= K.today[1]);
  const offWithin = Object.fromEntries([1, 5, 10, 20].map((n) => { const a = close.filter((m) => m + n < master.length), hit = (m) => offAt[m] > 0 && offAt[m] - m <= n, g = B.stretchesOf(a); return [n, { sessions: a.length, share: r4(mean(a.map((m) => (hit(m) ? 1 : 0)))), stretches: g.length, stretchShare: r4(mean(g.map((x) => mean(x.map((m) => (hit(m) ? 1 : 0)))))) }]; }));
  // Added after the first reading: the same counts for the years the stock prices cover. SPY's dividend steps start in 2011,
  // so before that the line is drawn on closes with dividends in, and those years are printed only as background.
  const counts = (fl, f0) => {
    const off = B.spells(fl, false), on = B.spells(fl, true);
    return { from: master[f0], sessions: master.length - f0, sessionsOff: up.filter((v, m) => m >= f0 && v === false).length, flips: fl.length, offs: fl.filter((f) => !f.on).length, stretches: B.stretchesOf(fl.map((f) => f.m)).length, offsFinished: off.length, offBackWithin10: off.filter((x) => x <= K.short).length, offLastedOneDay: off.filter((x) => x === 1).length, offLasted: mid(off), onsFinished: on.length, onOffWithin10: on.filter((x) => x <= K.short).length, onLasted: mid(on) };
  };
  const m0 = SMOKE ? from0 : master.findIndex((d) => d >= K.from), stockYears = counts(flips.filter((f) => f.m >= m0), m0);
  const nearSince = Object.fromEntries([1, 5, 10, 20].map((n) => { const a = close.filter((m) => m >= m0 && m + n < master.length); return [n, { sessions: a.length, stretches: B.stretchesOf(a).length, share: r4(mean(a.map((m) => (offAt[m] > 0 && offAt[m] - m <= n ? 1 : 0)))) }]; }));
  const flipsOut = {
    stockYears, offFollowsSince: nearSince,
    registerId: B.IDS_B11.flips, from: master[from0], to: master.at(-1), sessions: master.length - from0, sessionsOff: up.filter((v) => v === false).length,
    flips: flips.length, offs: flips.filter((f) => !f.on).length, stretches: B.stretchesOf(flips.map((f) => f.m)).length,
    offBackWithin10: offs.filter((x) => x <= K.short).length, offsFinished: offs.length, offLasted: mid(offs), offLastedOneDay: offs.filter((x) => x === 1).length,
    onOffWithin10: ons.filter((x) => x <= K.short).length, onsFinished: ons.length, onLasted: mid(ons),
    byYear: [...new Set(master.slice(from0).map((d) => d.slice(0, 4)))].map((y) => ({ year: y, flips: flips.filter((f) => master[f.m].startsWith(y)).length, offWithin10: flips.filter((f, i) => !f.on && master[f.m].startsWith(y) && i + 1 < flips.length && flips[i + 1].m - f.m <= K.short).length, sessionsOff: up.filter((v, m) => v === false && master[m].startsWith(y)).length })),
    aboveBeforeOff: mid(flips.filter((f) => !f.on).map((f) => line[f.m - 1])), offFollowsWhenThisClose: offWithin, newestAbove: r4(line.at(-1)),
    cells, shadowFollows: B.shadowFollows(cells.first10DaysBack),
  };
  const res = { entries: hashes, generatedAt: new Date().toISOString(), smoke: SMOKE, bad, crowd, flips: flipsOut };
  mkdirSync(outDir, { recursive: true });
  const text = JSON.stringify(res);
  writeFileSync(`${outDir}/buys11-results.json`, text);
  writeFileSync(`${outDir}/results.ts`, `// Generated by scripts/buys11.mjs run (registers ${Object.values(B.IDS_B11).join(", ")}). Copied from the Actions artifact unchanged.\n/* eslint-disable */\nexport const buys11Results: Record<string, any> = ${text};\n`);
  log(JSON.stringify(res));
}

const [mode, a] = process.argv.slice(2);
if (!(process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1])) { /* imported: no command */ }
else if (mode === "run") run(a ?? "buys11-out");
else throw new Error("mode is run");
