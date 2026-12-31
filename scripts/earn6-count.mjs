// earn6: how often each reading turns, how often a turn turns back, and which industries move together (register
// 2026-12-30-earn6-company-trends). Reads the site's own exports saved OUTSIDE the repository; no request, no price.
//   node --experimental-strip-types scripts/earn6-count.mjs readings <dir> <out.json> [ciks.txt]   the first program's readings and turns, for the check
//   node ...                                         draw     <dir> <ciks.txt>                200 companies by lot
//   node ...                                         check    <first.json> <second.json> [out.json]  lays the two side by side
//   node ...                                         count    <dir> <out.json> <as of day>    the counts, the noise, the industries
//   node ...                                         write    <count.json> <checked 200.json>  src/lib/trends/turn-results.ts and research/earn/round6.json, from that stored run
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";
import * as X from "../src/lib/trends/across.ts";
import { quartersFromFigures } from "../src/lib/trends/figures.ts";
import * as D from "../src/lib/trends/readings.ts";
import * as R from "../src/lib/trends/rule.ts";

const NI = 9; // ttm_ni's place in filing_history's values (filings/history.ts HISTORY_KEYS)
const rd = (x, d = 4) => (x == null || !Number.isFinite(x) ? null : Number(x.toFixed(d)));
const lines = function* (dir, kind) { for (const f of readdirSync(dir).filter((f) => f.startsWith(`${kind}-`) && f.endsWith(".jsonl.gz")).sort()) for (const l of gunzipSync(readFileSync(`${dir}/${f}`)).toString("utf8").split("\n")) if (l) yield JSON.parse(l); };

/** cik -> { symbol, quarters }: the two exports, and the figures no store holds yet (fx, made-up companies only), joined by period end. */
export function companies(dir, only = null) {
  const out = new Map(), at = (o) => { const k = String(o.cik); if (only && !only.has(k)) return null; if (!out.has(k)) out.set(k, { symbol: o.symbol ?? null, history: [], measures: [], extra: [], kept: [] }); return out.get(k); };
  for (const o of lines(dir, "fh")) at(o)?.history.push(...o.rows);
  for (const o of lines(dir, "fl")) if (o.kind === "periodic") at(o)?.measures.push({ filed: o.filed, end: o.f.xbrl_end ?? null, runway_months: o.f.runway_months, debt_assets: o.f.debt_assets, share_chg_12m: o.f.share_chg_12m });
  for (const o of lines(dir, "fx")) at(o)?.extra.push(...o.rows);
  for (const o of lines(dir, "ft")) at(o)?.kept.push(...o.rows); // the site's ?trends=part, as scripts/earn7-figures.mjs saves it
  for (const c of out.values()) {
    const by = new Map();
    for (const q of [...D.quartersFromHistory(c.history, NI), ...D.quartersFromMeasures(c.measures)]) by.set(q.end, { ...by.get(q.end), ...q });
    for (const [day, end, name, v] of c.extra.sort((a, b) => (a[0] < b[0] ? -1 : 1))) { const q = by.get(end) ?? { end }; q[name] ??= [v, day]; by.set(end, q); }
    // as the site joins them (store.server.ts, joined): the older stores stand first, the kept figures fill what they lack
    for (const f of quartersFromFigures(c.kept)) { const q = by.get(f.end) ?? { end: f.end }; for (const [k, v] of Object.entries(f)) if (k === "sales" ? !Object.keys(q.sales ?? {}).length : q[k] == null) q[k] = v; by.set(f.end, q); }
    c.quarters = [...by.values()].sort((a, b) => (a.end < b.end ? -1 : 1));
    delete c.history; delete c.measures; delete c.extra; delete c.kept;
  }
  return out;
}
export function readOne(c) {
  return Object.fromEntries(D.READINGS.map((k) => {
    const points = D.seriesOf(k, c.quarters), turns = R.runsOf(points).flatMap((run) => R.turnsIn(run, D.MOVE[k]).map((u) => { const b = R.mayJudge(run, u) ? R.turnedBack(run, u) : null; return [u.way, u.end, u.low, u.day, b?.half ?? null, b?.all ?? null]; }));
    return [k, { line: points.filter((p) => p.x != null).map((p) => [p.end, p.x, p.day]), turns }];
  }));
}
/** Every difference between the two programs, named. */
export function differences(a, b) {
  const out = [], ids = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const id of ids) for (const k of D.READINGS) {
    const p = a[id]?.[k], q = b[id]?.[k];
    if (!p || !q) { out.push(`${id} ${k}: only one program has it`); continue; }
    if (p.line.length !== q.line.length) out.push(`${id} ${k}: ${p.line.length} quarters against ${q.line.length}`);
    else p.line.forEach(([e, x, d], i) => { const [e2, x2, d2] = q.line[i]; if (e !== e2 || d !== d2 || Math.abs(x - x2) > 1e-6 * Math.max(1e-3, Math.abs(x))) out.push(`${id} ${k} ${e}: ${x} (${d}) against ${e2} ${x2} (${d2})`); });
    const s = (t) => JSON.stringify([...t].sort((m, n) => (m[1] + m[0] < n[1] + n[0] ? -1 : 1)));
    if (s(p.turns) !== s(q.turns)) out.push(`${id} ${k}: turns ${s(p.turns)} against ${s(q.turns)}`);
  }
  return { companies: ids.size, readings: Object.values(a).reduce((n, c) => n + D.READINGS.reduce((m, k) => m + c[k].line.length, 0), 0), turns: Object.values(a).reduce((n, c) => n + D.READINGS.reduce((m, k) => m + c[k].turns.length, 0), 0), differences: out };
}

const blank = () => ({ quarters: 0, up: 0, down: 0, judged: 0, half: 0, all: 0 });
function tallyOf(runs, move, into, byYear, byWay) {
  for (const run of runs) for (let t = R.TURN.least; t < run.length; t++) {
    const day = run.slice(Math.max(0, t - R.TURN.farBack), t + 1).reduce((d, p) => (p.day > d ? p.day : d), "");
    if (!R.openYear(day)) continue;
    const u = R.turnAt(run, t, move), y = byYear ? (byYear[day.slice(0, 4)] ??= blank()) : null, w = u && byWay ? byWay[u.way] : null;
    into.quarters++; if (y) y.quarters++;
    if (!u) continue;
    into[u.way]++; if (y) y[u.way]++;
    if (!R.mayJudge(run, u)) continue;
    const b = R.turnedBack(run, u);
    for (const g of [into, y, w]) if (g) { g.judged = (g.judged ?? 0) + 1; g.half += b.half ? 1 : 0; g.all += b.all ? 1 : 0; }
  }
}
const rates = (g) => ({ ...g, upIn100: rd((100 * g.up) / g.quarters, 2), downIn100: rd((100 * g.down) / g.quarters, 2), backIn100: rd((100 * g.half) / g.judged, 1), allBackIn100: rd((100 * g.all) / g.judged, 1) });

export function count(cos, asOf, industryOf, only = D.READINGS.filter((k) => !D.NOT_HELD_YET.includes(k))) {
  const rand = R.dice(R.TURN.seed), out = {}, steps = {};
  for (const k of D.READINGS) {
    if (!only.includes(k)) continue;
    const move = D.MOVE[k], real = blank(), chance = blank(), byYear = {}, byWay = { up: blank(), down: blank() }, fresh = { reported: 0, up: 0, down: 0 }; let firms = 0; steps[k] = [];
    for (const [cik, c] of cos) {
      const runs = R.runsOf(D.seriesOf(k, c.quarters)); if (!runs.length) continue; firms++;
      tallyOf(runs, move, real, byYear, byWay);
      const long = runs.filter((r) => r.length > R.TURN.least);
      for (let i = 0; i < R.TURN.shuffles && long.length; i++) tallyOf(long.map((r) => R.byChance(r, rand)), move, chance, null, null);
      const last = runs.at(-1), p = last.at(-1), newest = c.quarters.at(-1)?.end;
      if (p.end === newest && R.daysBetween(p.day, asOf) <= R.TURN.freshDays && R.judgeable(last, last.length - 1)) { fresh.reported++; const u = R.turnAt(last, last.length - 1, move); if (u) fresh[u.way]++; }
      steps[k].push(...X.stepsOf(cik, industryOf(c.symbol), runs, move));
    }
    out[k] = { companies: firms, now: fresh, real: rates(real), chance: rates(chance), backByWay: Object.fromEntries(Object.entries(byWay).map(([w, g]) => [w, { judged: g.judged, backIn100: rd((100 * g.half) / g.judged, 1) }])), byYear: Object.fromEntries(Object.entries(byYear).sort().map(([y, g]) => [y, rates(g)])) };
  }
  return { out, steps };
}
export function acrossAll(steps, asOf) {
  const out = {};
  for (const [k, all] of Object.entries(steps)) {
    const rand = R.dice(R.TURN.seed), byQ = new Map(); for (const s of all) { if (!byQ.has(s.quarter)) byQ.set(s.quarter, []); byQ.get(s.quarter).push(s); }
    const pool = (q) => [...(byQ.get(q) ?? []), ...(byQ.get(X.quarterBefore(q)) ?? [])], rows = [], season = { early: 0, late: 0, sameEarly: 0, gone: 0 }; let luck = 0, luckLoose = 0, loose = 0, looked = 0, quarters = 0;
    for (const q of [...byQ.keys()].sort()) {
      const day = X.addDays(X.quarterEnd(q), X.ACROSS.asOf), late = X.addDays(X.quarterEnd(q), X.ACROSS.late), early = X.addDays(X.quarterEnd(q), X.ACROSS.early);
      if (!R.openYear(day) || day > asOf) continue;
      const mid = X.acrossAt(pool(q), q, day).filter((r) => r.filed >= X.ACROSS.least && r.filed >= X.ACROSS.share * r.expected); if (!mid.length) continue;
      quarters++; looked += mid.length; const lot = X.byLot(pool(q), q, day, rand); luck += lot.strict; luckLoose += lot.loose; loose += mid.filter((r) => r.loose).length; rows.push(...mid.filter((r) => r.way));
      if (late <= asOf && R.openYear(late)) { const l = new Map(X.acrossAt(pool(q), q, late).map((r) => [r.industry, r.way])); for (const r of X.acrossAt(pool(q), q, early).filter((r) => r.way)) { season.early++; if (l.get(r.industry) === r.way) season.sameEarly++; } for (const r of mid.filter((r) => r.way)) { season.late++; if (l.get(r.industry) !== r.way) season.gone++; } }
    }
    const byYear = {}; for (const r of rows) byYear[r.quarter.slice(0, 4)] = (byYear[r.quarter.slice(0, 4)] ?? 0) + 1;
    out[k] = { quarters, industryQuarters: looked, shown: rows.length, shownIn100: rd((100 * rows.length) / looked, 1), byLotIn100: rd((100 * luck) / looked, 1), firstRule: { shown: loose, shownIn100: rd((100 * loose) / looked, 1), byLotIn100: rd((100 * luckLoose) / looked, 1) }, filingSeason: season, byYear, newest: rows.slice(-12).map((r) => ({ industry: r.industry, quarter: r.quarter, way: r.way, up: r.up, down: r.down, filed: r.filed, expected: r.expected, rest: rd(r.rest, 2) })) };
  }
  return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [cmd, a, b, c] = process.argv.slice(2), read = (p) => JSON.parse(readFileSync(p, "utf8"));
  if (cmd === "readings") { const cos = companies(a, c ? new Set(readFileSync(c, "utf8").split(/\s+/).filter(Boolean)) : null); writeFileSync(b, JSON.stringify(Object.fromEntries([...cos].map(([k, v]) => [k, readOne(v)])))); console.log(cos.size, "companies"); }
  else if (cmd === "draw") { const cos = [...companies(a)].filter(([, v]) => v.quarters.some((q) => q.sales) && v.quarters.some((q) => q.shares)).map(([k]) => k).sort(); writeFileSync(b, R.shuffled(cos, R.dice(R.TURN.seed)).slice(0, 200).join("\n") + "\n"); console.log(cos.length, "to draw from"); }
  else if (cmd === "check") { const d = differences(read(a), read(b)); if (c) writeFileSync(c, JSON.stringify({ companies: d.companies, readings: d.readings, turns: d.turns, differences: d.differences.length })); console.log(JSON.stringify({ ...d, differences: d.differences.length }, null, 1)); for (const x of d.differences.slice(0, 20)) console.log(x.slice(0, 400)); if (d.differences.length) process.exitCode = 1; }
  else if (cmd === "count") {
    const { industries } = await import("./rise5-waves.mjs"), ind = industries(), cos = companies(a), { out, steps } = count(cos, c, (s) => ind.get(String(s).toUpperCase().replace(/[-/]/g, ".")) ?? null);
    writeFileSync(b, JSON.stringify({ registerId: "2026-12-30-earn6-company-trends", asOf: c, companies: cos.size, readings: out, across: acrossAll(steps, c) }, null, 1)); console.log("counted", cos.size);
  } else if (cmd === "write") {
    const root = fileURLToPath(new URL("..", import.meta.url)), r = { ...read(a), check: read(b) };
    writeFileSync(`${root}research/earn/round6.json`, `${JSON.stringify(r, null, 1)}\n`);
    const short = { registerId: r.registerId, status: "scored", asOf: r.asOf, companies: r.companies, check: r.check, readings: Object.fromEntries(Object.entries(r.readings).map(([k, v]) => [k, { companies: v.companies, quarters: v.real.quarters, upIn100: v.real.upIn100, downIn100: v.real.downIn100, judged: v.real.judged, backIn100: v.real.backIn100, chanceBackIn100: v.chance.backIn100, now: v.now }])), across: Object.fromEntries(Object.entries(r.across).map(([k, v]) => [k, { industryQuarters: v.industryQuarters, shown: v.shown, shownIn100: v.shownIn100, byLotIn100: v.byLotIn100, firstRule: v.firstRule }])) };
    writeFileSync(`${root}src/lib/trends/turn-results.ts`, `// Written by scripts/earn6-count.mjs write, from a stored run on the site's own exports (research/earn/round6.json holds all of\n// it). Do not edit by hand. Counts of turns in reported figures; no price was read.\nexport const turnResults = ${JSON.stringify(short, null, 1)} as const;\n`);
    console.log("written");
  } else throw new Error("readings | draw | check | count | write");
}
