// tests3-f: compares the two programs' outputs by the limits of the registers 2026-12-31-tests3f-*, says which limit each
// planted mistake broke, and writes src/lib/tests3/round3f-results.ts. A difference is kept and shown, never settled.
//   node --experimental-strip-types research/tests/round3f-results.mjs <first program's folder> <second program's folder>
import { readFileSync, writeFileSync } from "node:fs";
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

// ---- the Drivers card's readings. The combined model of the same register was not run this round.
const card = {}; for (const m of MODES) card[m] = (await at(m, "drivers-readings")).readingsHistory;
function readings(a, b) {
  const { out, near, same, count } = limits();
  for (const x of a.rules) { const y = b.readings[x.key]; for (const h of x.horizons) { const z = y.cells[h.h], w = `${x.key} ${h.h}`; count(`${w}, flagged`, h.flagged, z.flagged); near(`${w}, mean`, h.gross, z.gross, 0.0003); near(`${w}, t`, h.tGross, z.t, 0.1); near(`${w}, t after costs`, h.tNet, z.tNet, 0.1); } same(`${x.key}, verdict`, x.verdict, y.verdict); }
  return out;
}
const readOut = { registerId: "2026-12-31-tests3f-drivers-tests-on-traded-prices" };
{
  const two = (t) => json(`${B}/judge-${t}.json`), L1 = MODES.map((m) => names(`${A}/${m}-readings.txt`)), L2 = (t) => [names(`${B}/readings-plain.txt`), names(`${B}/readings-${t}.txt`)];
  const differ = { plain: readings(card.plain, two("plain")), traded: readings(card.traded, two("traded")) }; Object.assign(readOut, { rows: moved(differ.traded, "stock-days", L1, L2("traded")), differ, planted: {}, broke: {} });
  for (const bad of ["moved", "late"]) { const out = readings(card.traded, two(`traded${bad}`)); moved(out, "stock-days", L1, L2(`traded${bad}`)); const known = new Set(differ.traded.map((x) => x.split(":")[0])), left = out.filter((x) => !known.has(x.split(":")[0])); readOut.planted[bad] = left.length; readOut.broke[bad] = left.slice(0, 4); }
  for (const m of MODES) readOut[m] = { readings: card[m].rules.map((x) => ({ key: x.key, label: x.label, verdict: x.verdict, dates: x.horizons[0].dates ?? null, flagged: x.horizons[0].flagged, h5: x.horizons[0].gross, t5: x.horizons[0].tGross, h20: x.horizons[1].gross, t20: x.horizons[1].tGross, net5: x.horizons[0].net, net20: x.horizons[1].net })) };
}
console.log(JSON.stringify({ catalyst: { ...catOut, plain: undefined, traded: undefined }, readings: { ...readOut, plain: undefined, traded: undefined } }, null, 1));
for (const o of [catOut, readOut]) delete o.broke;
if (!process.env.TESTS3F_LOOK) writeFileSync(new URL("../../src/lib/tests3/round3f-results.ts", import.meta.url), `// Written by research/tests/round3f-results.mjs. Do not edit by hand. "differ" lists every limit on which two programs\n// written apart do not agree; "planted" counts the limits each planted mistake broke. Dates judged before: no new pass.\nexport const round3fResults = ${JSON.stringify({ catalyst: catOut, readings: readOut }, null, 1)} as const;\n`);
