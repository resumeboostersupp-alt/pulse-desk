// tests3-f: compares the two programs' outputs by the limits of the registers 2026-12-31-tests3f-*, says which limit each
// planted mistake broke, and writes src/lib/tests3/round3f-results.ts. A difference is kept and shown, never settled.
//   node --experimental-strip-types research/tests/round3f-results.mjs <first program's folder> <second program's folder>
import { existsSync, readFileSync, writeFileSync } from "node:fs";
const [A, B] = process.argv.slice(2), MODES = ["plain", "traded"];
const r = (x, d = 6) => (x == null || !Number.isFinite(x) ? null : Number(x.toFixed(d))), json = (f) => JSON.parse(readFileSync(f, "utf8"));
const list = (f) => new Set(readFileSync(f, "utf8").trim().split("\n")), less = (x, y) => new Set([...x].filter((k) => !y.has(k)));
const at = (m, f) => import(`${A}/${m}/src/lib/${f}-results.ts`);
const limits = () => { const out = []; return { out, near: (what, x, y, by) => { if (x == null && y == null) return; if (x == null || y == null || !(Math.abs(x - y) <= by)) out.push(`${what}: ${r(x, 5)} and ${r(y, 5)}`); }, same: (what, x, y) => { if (x !== y) out.push(`${what}: ${x} and ${y}`); }, count: (what, x, y) => { if (Math.abs(x - y) > Math.max(x, y) / 200) out.push(`${what}: ${x} and ${y}`); } }; };
/** Names on one list and not on the other, by both programs: at least 95 in 100 must be the same. */
function moved(out, what, [p1, t1], [p2, t2]) {
  const got = { before: p1.size };
  for (const [k, a, b] of [["leave", less(p1, t1), less(p2, t2)], ["join", less(t1, p1), less(t2, p2)]]) {
    const all = new Set([...a, ...b]).size, both = [...a].filter((x) => b.has(x)).length; if (all && both / all < 0.95) out.push(`${what} that ${k}: ${a.size} and ${b.size}, ${both} the same`);
    got[k] = a.size; got[`${k}Second`] = b.size; got[`${k}Both`] = both;
  }
  return got;
}
const names = (f) => list(f), bare = (s) => new Set([...s].map((x) => x.slice(0, -2)));
/** Reports whose price group changes, as "stock|day|new group". */
const changed = (p, t) => { const had = bare(p); return new Set([...t].filter((x) => !p.has(x) && had.has(x.slice(0, -2)))); };

// ---- the catalyst study
const KEY = { any: "any", beat: "beat", miss: "miss" }, GROUP = { "under $1M a day": "dv0", "$1M-$10M": "dv1", "$10M-$100M": "dv2", "$100M+": "dv3", "under $10": "p0", "$10+": "p1" };
const cat = {}; for (const m of MODES) { const x = await at(m, "catalyst-study"); cat[m] = { study: x.catalystStudy, after: x.catalystAfterNews }; }
function catalyst(a, b) {
  const { out, near, same, count } = limits();
  for (const c of a.study.cells) {
    const k = `${KEY[c.type]} ${GROUP[c.bucket]}`, y = b.groups[k]; count(`${k}, reports`, c.h1.n, y.n); if (c.h1.n) near(`${k}, moved 25%`, c.h1.share25, y.share, 0.0005); near(`${k}, ordinary`, c.h1.base, y.ordinary, 0.0001);
    if (c.h1.tested) near(`${k}, z`, c.h1.z, y.z, 0.1); same(`${k}, verdict`, c.h1.verdict, y.verdict);
  }
  for (const p of a.after.parts) { const y = b.parts[p.id]; for (const w of ["r20", "r5", "under10", "over10"]) { count(`${p.id} ${w}, reports`, p[w].events, y[w].n); near(`${p.id} ${w}, mean`, p[w].mean, y[w].mean, 0.0005); if (p[w].tested) near(`${p.id} ${w}, t`, p[w].t, y[w].t, 0.1); } same(`${p.id}, verdict`, p.verdict, y.verdict); }
  return out;
}
const ev1 = MODES.map((m) => names(`${A}/${m}-events.txt`)), ev2 = (tag) => [names(`${B}/events-plain.txt`), names(`${B}/events-${tag}.txt`)];
function catLists(out, two) {
  const got = moved(out, "reports", ev1.map(bare), two.map(bare)), a = changed(...ev1), b = changed(...two), all = new Set([...a, ...b]).size, both = [...a].filter((x) => b.has(x)).length;
  if (all && both / all < 0.95) out.push(`reports that change price group: ${a.size} and ${b.size}, ${both} the same`);
  return { ...got, change: a.size, changeSecond: b.size, changeBoth: both, toUnder10: [...a].filter((x) => x.endsWith("|0")).length };
}
const catOut = { registerId: "2026-12-31-tests3f-catalyst-study-on-traded-prices" };
{
  const two = (t) => json(`${B}/catalyst-${t}.json`), differ = { plain: catalyst(cat.plain, two("plain")), traded: catalyst(cat.traded, two("traded")) };
  catOut.reports = catLists(differ.traded, ev2("traded")); catOut.differ = differ; catOut.planted = {}; catOut.broke = {};
  for (const bad of ["moved", "late", "level"]) { const out = catalyst(cat.traded, two(`traded${bad}`)); catLists(out, ev2(`traded${bad}`)); const known = new Set(differ.traded.map((x) => x.split(":")[0])), left = out.filter((x) => !known.has(x.split(":")[0])); catOut.planted[bad] = left.length; catOut.broke[bad] = left.slice(0, 4); }
  for (const m of MODES) {
    const { study: s, after: f } = cat[m]; catOut[m] = { verdict: s.verdict, after: f.verdict, all: { n: s.all.n, share25: s.all.share25, share10: s.all.share10, median: s.all.medianAbs, up: s.all.big25Up },
      cells: s.cells.map((c) => ({ type: c.type, kind: c.bucketKind, bucket: c.bucket, n: c.figures.n, share25: c.figures.share25, ordinary: c.h1.base, median: c.figures.medianAbs, z: r(c.h1.z ?? null, 2), verdict: c.h1.verdict })),
      parts: f.parts.map((p) => ({ id: p.id, label: p.label, n: p.r20.events, groups: p.r20.groups, mean: p.r20.mean, each: p.r20.eventMean ?? p.r20.mean, t: r(p.r20.t ?? null, 2), under10: p.under10.mean, over10: p.over10.mean, verdict: p.verdict })) };
  }
}

// ---- the drivers model and the card's readings
const drv = {}; for (const m of MODES) drv[m] = { model: (await at(m, "drivers")).driversHistory, card: (await at(m, "drivers-readings")).readingsHistory };
function drivers(a, b, modelOnly = false) {
  const { out, near, same, count } = limits(); count("model, stock-days", a.model.coverage.stockDates, b.rows);
  for (const h of a.model.horizons) {
    const y = b.horizons[h.h], w = `${h.h} sessions`; for (const [n, x, z] of [["over the plain share", h.gainBase, y.base], ["over momentum", h.gainMom, y.mom]]) { near(`${w}, gain ${n}`, x.mean, z.mean, 0.0001); near(`${w}, t ${n}`, x.t, z.t, 0.15); }
    near(`${w}, slope`, h.calibration.slope, y.slope, 0.03); same(`${w}, passes`, h.verdict === "passed", y.passed); same(`${w}, range`, h.quantiles.verdict === "calibrated", y.calibrated);
    for (const p of ["all", "early", "late"]) ["inside", "below10", "above90", "belowMedian"].forEach((k, i) => near(`${w}, range ${p} ${k}`, h.quantiles[p][k], y.range[p][i], 0.003));
  }
  if (!modelOnly) for (const x of a.card.rules) { const y = b.readings[x.key]; for (const h of x.horizons) { const z = y.cells[h.h], w = `${x.key} ${h.h}`; count(`${w}, flagged`, h.flagged, z.flagged); near(`${w}, mean`, h.gross, z.gross, 0.0003); near(`${w}, t`, h.tGross, z.t, 0.1); near(`${w}, t after costs`, h.tNet, z.tNet, 0.1); } same(`${x.key}, verdict`, x.verdict, y.verdict); }
  return out;
}
const drvOut = { registerId: "2026-12-31-tests3f-drivers-tests-on-traded-prices" };
{
  const two = (t) => json(`${B}/judge-${t}.json`), L1 = (w) => MODES.map((m) => names(`${A}/${m}-${w}.txt`)), L2 = (w, t) => [names(`${B}/${w}-plain.txt`), names(`${B}/${w}-${t}.txt`)];
  const both = (out, t) => ({ model: moved(out, "model, stock-days", L1("drivers"), L2("drivers", t)), card: moved(out, "card, stock-days", L1("readings"), L2("readings", t)) });
  const differ = { plain: drivers(drv.plain, two("plain")), traded: drivers(drv.traded, two("traded")) }; Object.assign(drvOut, { rows: both(differ.traded, "traded"), differ, calendar: {}, planted: {}, broke: {} });
  for (const m of MODES) if (existsSync(`${B}/judge-${m}calendar.json`)) drvOut.calendar[m] = drivers(drv[m], two(`${m}calendar`));
  for (const bad of ["moved", "late", "peek"]) { const out = drivers(drv.traded, two(`traded${bad}`), bad === "peek"); if (bad !== "peek") both(out, `traded${bad}`); const known = new Set(differ.traded.map((x) => x.split(":")[0])), left = out.filter((x) => !known.has(x.split(":")[0])); drvOut.planted[bad] = left.length; drvOut.broke[bad] = left.slice(0, 4); }
  // the published fits beside the steady ones, in the order they were made: each month the model; then momentum; then the shuffled check
  const H = [1, 5, 10, 30]; drvOut.fits = H.map((h) => { const f = json(`${A}/plain-fits-h${h}.json`), n = f.length / 3, part = (k) => f.slice(k * n, (k + 1) * n), off = (a) => a.filter((x) => x[1] == null || x[1] > 1e-4).length; return { h, each: n, model: off(part(0)), momentum: off(part(1)), shuffled: off(part(2)), widest: part(0).reduce((m, x) => Math.max(m, x[1] ?? Infinity), 0), widestShuffled: r(part(2).reduce((m, x) => Math.max(m, x[1] ?? Infinity), 0), 6) }; });
  for (const m of MODES) { const { model: d, card: c } = drv[m]; drvOut[m] = { verdict: d.verdict, stockDays: d.coverage.stockDates, clusters: d.clusters.map((x) => x.join("+")),
    horizons: d.horizons.map((h) => ({ h: h.h, verdict: h.verdict, overBase: h.gainBase.mean, t: h.gainBase.t, overMomentum: h.gainMom.mean, tMomentum: h.gainMom.t, slope: h.calibration.slope, shuffled: h.placebo.gainBase, shuffledPasses: h.placebo.passes, range: h.quantiles.verdict, inside: h.quantiles.all.inside, earlyInside: h.quantiles.early.inside, earlyAbove: h.quantiles.early.above90 })),
    readings: c.rules.map((x) => ({ key: x.key, label: x.label, verdict: x.verdict, flagged: x.horizons[0].flagged, h5: x.horizons[0].gross, t5: x.horizons[0].tGross, h20: x.horizons[1].gross, t20: x.horizons[1].tGross, net5: x.horizons[0].net, net20: x.horizons[1].net })) }; }
}
console.log(JSON.stringify({ catalyst: { ...catOut, plain: undefined, traded: undefined }, drivers: { ...drvOut, plain: undefined, traded: undefined } }, null, 1));
for (const o of [catOut, drvOut]) delete o.broke;
if (!process.env.TESTS3F_LOOK) writeFileSync(new URL("../../src/lib/tests3/round3f-results.ts", import.meta.url), `// Written by research/tests/round3f-results.mjs. Do not edit by hand. "differ" lists every limit on which two programs\n// written apart do not agree; "planted" counts the limits each planted mistake broke. Dates judged before: no new pass.\nexport const round3fResults = ${JSON.stringify({ catalyst: catOut, drivers: drvOut }, null, 1)} as const;\n`);
