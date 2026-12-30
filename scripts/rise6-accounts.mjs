// rise6: long, slow winners and what their accounts looked like at the start.
//   node --max-old-space-size=2500 --experimental-strip-types scripts/rise6-accounts.mjs counts <list dir> <figures dir> <out.json>   who has which figure, by year; no price after a start
//   node ... scripts/rise6-accounts.mjs power <list dir> <figures dir> <out.json>       stretches, and the spread of stocks drawn by lot on the same days
//   node ... scripts/rise6-accounts.mjs look <list dir> <figures dir> <gone.json> <out.json>      the registered description, once
// The figures (/api/jobs?filings=history&sales=1) and prices stay outside the repository. No request.
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";
import * as Q from "../src/lib/rise/accounts.ts";
import * as L from "../src/lib/rise/like.ts";
import * as B from "../src/lib/buytest/bench.ts";
import { lots } from "../src/lib/buytest/worlds.ts";
import { cleanHistory } from "../src/lib/filings/history.ts";
import { touchesHeldBack } from "../src/lib/rise/rises.ts";
import { doubter, readMarket } from "./rise3-after.mjs";

export const ID = "2026-12-30-rise6-long-slow-winners";
/** Written before the spread was measured: looking forward is run only if the smallest lead that would be found 8 times in 10 at the register's own line is no more than this. */
export const GATE = { 252: 0.05, 756: 0.15 };
const mean = (a) => (a.length ? a.reduce((p, q) => p + q, 0) / a.length : null), mid = (a) => { const s = a.filter((x) => x != null).sort((p, q) => p - q), n = s.length; return n ? (n % 2 ? s[n >> 1] : (s[n / 2 - 1] + s[n / 2]) / 2) : null; };
const nextDay = (d) => new Date(Date.parse(d) + 86_400_000).toISOString().slice(0, 10);
const FIGURES = ["sales", "salesGrowth", "profit", "profitBefore", "cash", "margin", "marginBefore", "shareChange", "debt", "grossOnAssets", "assetGrowth", "interestCover"];

/** The market with each stock's filed figures. */
export function setting(dir, figures) {
  const m = readMarket(dir), by = new Map(), at = new Map(m.days.map((d, i) => [d, i]));
  let companies = 0, bad = 0;
  for (const f of readdirSync(figures).filter((x) => /^fh-\d+\.jsonl\.gz$/.test(x)).sort()) for (const line of gunzipSync(readFileSync(`${figures}/${f}`)).toString("utf8").split("\n")) {
    if (!line) continue;
    const j = JSON.parse(line), rows = cleanHistory(j.rows);
    if (!rows) { bad++; continue; }
    if (!rows.length || !j.symbol) continue;
    companies++; by.set(String(j.symbol).toUpperCase().replace(/[-/]/g, "."), rows);
  }
  const rows = m.syms.map((s) => by.get(s) ?? null);
  // the last session at or before a day; the price then over today's price is the splits still to come
  const last = (d) => { let lo = 0, hi = m.days.length; while (lo < hi) { const k = (lo + hi) >> 1; if (m.days[k] <= d) lo = k + 1; else hi = k; } return lo - 1; };
  const share = (i, d) => { for (let t = Math.max(0, last(d)); t < m.days.length; t++) if (m.C[i][t] > 0) return m.P[i][t] / m.C[i][t]; return 1; };
  /** New shares for each old one between two days; closes to the cent make tiny differences, so under 4% is none. */
  const split = (i) => (from, to) => { const x = share(i, from) / share(i, to); return Math.abs(Math.log(x)) < 0.04 ? 1 : x; };
  return { m, rows, all: by, companies, bad, at, last, figuresAt: (i, day) => (rows[i] ? Q.figuresAt(rows[i], day, split(i)) : null) };
}
/** The last session of June, 2012 to the last year whose three years end before the closed ones. */
export function starts(m) {
  const out = [];
  for (let y = 2012; y <= 2026; y++) { const t = m.days.findLastIndex((d) => d.startsWith(`${y}-06`)); if (t >= 0) out.push({ y, t, looked: t + Q.SLOW.hold < m.days.length && !touchesHeldBack(m.days[t], m.days[t + Q.SLOW.hold]) }); }
  return out;
}

function counts(dir, figures, out) {
  const x = setting(dir, figures), { m } = x, years = {}, starting = {};
  for (const rows of x.all.values()) {
    const seen = new Map();
    rows.forEach((r) => { if (!seen.has(r[1])) seen.set(r[1], r); });
    const got = {};
    for (const r of seen.values()) { const y = r[0].slice(0, 4), f = Q.figuresAt(rows, nextDay(r[0]), () => 1); if (!f || f.end !== r[1]) continue; const g = (got[y] ??= {}); g.any = true; for (const k of FIGURES) if (f[k] != null) g[k] = true; (g.wait ??= []).push((Date.parse(r[0]) - Date.parse(r[1])) / 86_400_000); }
    for (const [y, g] of Object.entries(got)) { const z = (years[y] ??= { companies: 0, waits: [], ...Object.fromEntries(FIGURES.map((k) => [k, 0])) }); z.companies++; z.waits.push(...g.wait); for (const k of FIGURES) if (g[k]) z[k]++; }
  }
  for (const y of Object.values(years)) { const w = y.waits.sort((p, q) => p - q); y.daysFromPeriodToPublic = { middle: w[w.length >> 1], nineInTen: w[Math.floor(0.9 * w.length)] }; delete y.waits; }
  for (const { y, t, looked } of starts(m)) {
    if (m.days[t] >= "2023-01-01" && m.days[t] <= "2024-12-31") continue;
    const z = (starting[y] = { day: m.days[t], threeYearsOpen: looked, mainList: 0, withFigures: 0, ...Object.fromEntries(FIGURES.map((k) => [k, 0])), marks: Object.fromEntries(Q.MARKS.map((k) => [k.id, [0, 0]])) });
    for (let i = 0; i < m.syms.length; i++) if (L.tradeable(m, i, t)) {
      z.mainList++; const f = x.figuresAt(i, m.days[t]); if (!f) continue;
      z.withFigures++; for (const k of FIGURES) if (f[k] != null) z[k]++;
      for (const k of Q.MARKS) { const v = k.of(f); if (v != null) { z.marks[k.id][1]++; if (v) z.marks[k.id][0]++; } }
    }
  }
  const j = { note: "Counts only: no price after a start was read. Figures as first filed, by the year they became public; marks are [yes, known].", companiesWithFigures: x.companies, unreadable: x.bad, onTheBoard: x.rows.filter(Boolean).length, years, starts: starting };
  writeFileSync(out, `${JSON.stringify(j, null, 1)}\n`); console.log(j.companiesWithFigures, j.onTheBoard, j.unreadable); console.table(years); console.table(Object.fromEntries(Object.entries(starting).map(([k, { marks, ...v }]) => [k, v]))); console.table(Object.fromEntries(Object.entries(starting).map(([k, v]) => [k, Object.fromEntries(Object.entries(v.marks).map(([q, [a, b]]) => [q, `${a}/${b}`]))])));
}

const inverse = (p, df) => { let lo = 0, hi = 1e4; for (let k = 0; k < 100; k++) { const q = (lo + hi) / 2; if (B.studentTail(q, df) > p) lo = q; else hi = q; } return (lo + hi) / 2; };
/** Every first filing with all four marks, bought once a company until its hold is over; then a stock drawn by lot in its place. */
function power(dir, figures, out) {
  const x = setting(dir, figures), { m } = x, r = lots(20261230), bad = doubter(m), j = { note: "The days are those on which companies showed all four marks. The stocks priced are others, drawn by lot, seed 20261230: no price of a company with the marks after its filing was read. Before costs, closes, without dividends. Only the spread is kept, not the mean.", gate: GATE, h: {} };
  const seen = [];
  for (let i = 0; i < m.syms.length; i++) { const rows = x.rows[i]; if (!rows) continue; const ends = new Set(); for (const q of rows) { if (ends.has(q[1])) continue; ends.add(q[1]); const a = x.last(q[0]); if (a < 0 || a + 1 >= m.days.length || !L.tradeable(m, i, a)) continue; const f = x.figuresAt(i, nextDay(q[0])); if (f && f.end === q[1] && Q.allFour(f)) seen.push([a, i]); } }
  seen.sort((p, q) => p[0] - q[0] || p[1] - q[1]);
  const tried = JSON.parse(readFileSync(new URL("../research/rise/round5-waves-results.json", import.meta.url), "utf8")).family;
  for (const h of [252, 756]) {
    const until = new Map(), calls = seen.filter(([a, i]) => { const t = a + h; if (t >= m.days.length || touchesHeldBack(m.days[a], m.days[t]) || (until.get(i) ?? -1) > a) return false; until.set(i, t); return true; });
    const rows = [], who = new Set(calls.map(([a, i]) => a * 8192 + i));
    for (const [a] of calls) for (let k = 0; k < 30; k++) {
      const i = r.int(m.syms.length); if (!L.tradeable(m, i, a) || who.has(a * 8192 + i) || !(m.C[i][a + h] > 0) || bad(i, a, a + h)) continue;
      const g = (L.likeAt(m, i, a, (q) => m.C[q][a + h] > 0 && !bad(q, a, a + h))?.ids ?? []).map((q) => m.C[q][a + h] / m.C[q][a] - 1); if (g.length < L.LIKE.least) continue;
      rows.push({ a, x: m.C[i][a + h] / m.C[i][a] - 1 - mean(g) }); break;
    }
    const s = B.statOf(rows, h), days = [...new Set(calls.map((c) => c[0]))].sort((p, q) => p - q), n = tried.own + tried.others + 1;
    let apart = 0, end = -1; for (const a of days) if (a >= end) { apart++; end = a + h; }
    let M = 0; for (const p of days) for (const q of days) if (Math.abs(p - q) < h) M++;
    const need = (p) => (s.error == null ? null : s.error * (inverse(p, s.degrees) + inverse(0.2, s.degrees)));
    j.h[h] = { purchases: calls.length, companies: new Set(calls.map((c) => c[1])).size, days: days.length, first: m.days[days[0]], last: m.days[days.at(-1)], stretchesThatDoNotOverlap: apart, shareOfDaysThatMoveTogether: M / days.length ** 2, benchGivesAnError: s.error != null, error: s.error, degrees: s.degrees, triedOnTheRegister: n, smallestLeadAskedAlone: need(0.05), smallestLeadAtTheRegistersLine: need(0.05 / n), go: s.error != null && need(0.05 / n) <= GATE[h] };
  }
  j.dividends = "The shared bench refuses a hold of over 63 sessions without dividends on both sides, and these prices hold none.";
  writeFileSync(out, `${JSON.stringify(j, null, 1)}\n`); console.log(JSON.stringify(j, null, 1));
}

/** The registered description: who went on a long, slow rise, their marks at the start beside like stocks that did not, and what followed each mark. */
function look(dir, figures, goneFile, out) {
  if (!JSON.parse(readFileSync(new URL("../research/register.json", import.meta.url), "utf8")).entries.some((e) => e.id === ID)) throw new Error("not registered");
  const x = setting(dir, figures), { m } = x, bad = doubter(m), all = [], pairs = [], left = { "no figures": 0, "three years not readable": 0, "a doubtful price": 0 }, noFigures = { read: 0, slow: 0 };
  const years = starts(m).filter((s) => s.looked);
  for (const { y, t } of years) {
    const here = new Map();
    for (let i = 0; i < m.syms.length; i++) if (L.tradeable(m, i, t)) {
      const f = x.figuresAt(i, m.days[t]), p = bad(i, t, t + Q.SLOW.hold) ? null : Q.pathOf(m.C[i], m.spy, t);
      if (!p) { left[bad(i, t, t + Q.SLOW.hold) ? "a doubtful price" : "three years not readable"]++; continue; }
      if (!f) { left["no figures"]++; noFigures.read++; if (p.slow) noFigures.slow++; continue; }
      const z = { y, t, i, f, p, marks: Object.fromEntries(Q.MARKS.map((k) => [k.id, k.of(f)])) }; here.set(i, z); all.push(z);
    }
    for (const z of here.values()) if (z.p.slow) { const g = L.likeAt(m, z.i, t, (j) => here.has(j) && !here.get(j).p.slow); pairs.push({ z, like: g ? g.ids.map((j) => here.get(j)) : null }); }
  }
  const share = (a, f) => (a.length ? a.filter(f).length / a.length : null), matched = pairs.filter((p) => p.like);
  const beside = (rows, k) => { const a = rows.flatMap(({ z, like }) => { const g = like.map((q) => q.marks[k]).filter((v) => v != null); return z.marks[k] == null || !g.length ? [] : [[z.marks[k] ? 1 : 0, mean(g.map(Number))]]; }); return { winners: a.length, had: mean(a.map((q) => q[0])), like: mean(a.map((q) => q[1])) }; };
  const middles = Object.fromEntries(["salesGrowth", "margin", "shareChange", "debt", "grossOnAssets"].map((k) => [k, { winners: mid(matched.map((p) => p.z.f[k])), known: matched.filter((p) => p.z.f[k] != null).length, like: mid(matched.flatMap((p) => p.like.map((q) => q.f[k]))) }]));
  const after = (rows) => ({ n: rows.length, companies: new Set(rows.map((z) => z.i)).size, slow: share(rows, (z) => z.p.slow), slowCount: rows.filter((z) => z.p.slow).length, aheadOfSpy: share(rows, (z) => z.p.lead > 0), lower: share(rows, (z) => z.p.growth < 0), halved: share(rows, (z) => z.p.growth <= -0.5), middleGrowth: mid(rows.map((z) => z.p.growth)), middleSpy: mid(rows.map((z) => z.p.spy)) });
  const marks = {};
  for (const k of Q.MARKS) {
    const yes = all.filter((z) => z.marks[k.id] === true), no = all.filter((z) => z.marks[k.id] === false);
    marks[k.id] = { what: k.what, atTheStart: beside(matched, k.id), byStart: Object.fromEntries(years.map(({ y }) => { const b = beside(matched.filter((p) => p.z.y === y), k.id); return [y, { winners: b.winners, had: b.had, like: b.like, slowWith: share(yes.filter((z) => z.y === y), (z) => z.p.slow), slowWithout: share(no.filter((z) => z.y === y), (z) => z.p.slow) }]; })), after: { with: after(yes), without: after(no) } };
  }
  const gone = JSON.parse(readFileSync(goneFile, "utf8")).years.filter((q) => q.venue === "listed"), missing = Object.fromEntries(years.map(({ y }) => { const g = gone.find((q) => q.year === y); return [y, { goneForEach100Held: (100 * g.stoppedSince) / g.heldLiving }]; }));
  // had every company since gone carried the marks as often as those held, and none of them gone on a long, slow rise
  const four = all.filter((z) => z.marks.four === true), withGone = four.filter((z) => z.p.slow).length / four.reduce((s, z) => s + 1 + missing[z.y].goneForEach100Held / 100, 0);
  const j = { registerId: ID, starts: years.map(({ y, t }) => ({ year: y, from: m.days[t], to: m.days[t + Q.SLOW.hold], read: all.filter((z) => z.y === y).length, slow: all.filter((z) => z.y === y && z.p.slow).length })), leftOut: left, withoutFigures: noFigures, whole: after(all), winners: { starts: pairs.length, companies: new Set(pairs.map((p) => p.z.i)).size, withLikeStocks: matched.length, middleGrowth: mid(pairs.map((p) => p.z.p.growth)), middleSpy: mid(pairs.map((p) => p.z.p.spy)) }, middles, marks, missingCompanies: { byStart: missing, fourMarksThenSlow: marks.four.after.with.slow, ifNoneOfTheGoneWas: withGone } };
  writeFileSync(out, `${JSON.stringify(j, null, 1)}\n`);
  if (process.env.ROWS) writeFileSync(process.env.ROWS, JSON.stringify({ all: all.map((z) => [z.y, m.syms[z.i], z.f, z.p.slow, z.p.lead, z.p.growth, z.marks]), pairs: matched.map((p) => [p.z.y, m.syms[p.z.i], p.like.map((q) => m.syms[q.i])]) }));
  const pc = (v) => (v == null ? "–" : (100 * v).toFixed(1));
  console.log(JSON.stringify({ starts: j.starts, left, noFigures, whole: j.whole, winners: j.winners, middles, missing: j.missingCompanies }));
  for (const [k, v] of Object.entries(marks)) console.log(k.padEnd(9), "start", pc(v.atTheStart.had), pc(v.atTheStart.like), v.atTheStart.winners, "| with", v.after.with.n, pc(v.after.with.slow), pc(v.after.with.aheadOfSpy), pc(v.after.with.lower), pc(v.after.with.halved), "| without", v.after.without.n, pc(v.after.without.slow), pc(v.after.without.aheadOfSpy), pc(v.after.without.lower), pc(v.after.without.halved), "|", Object.values(v.byStart).map((b) => `${pc(b.had)}-${pc(b.like)}`).join(" "));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const [mode, dir, figures, ...rest] = process.argv.slice(2);
  if (mode === "counts") counts(dir, figures, rest[0]);
  else if (mode === "power") power(dir, figures, rest[0]);
  else if (mode === "look") look(dir, figures, rest[0], rest[1]);
  else { console.error("usage: rise6-accounts.mjs counts|power|look <list dir> <figures dir> ..."); process.exit(2); }
}
