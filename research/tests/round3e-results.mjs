// tests3-e: compares the two programs' outputs by the limits of register 2026-12-31-tests3e-sharp-rise-tests-on-traded-prices,
// says which limit each planted mistake broke, and writes src/lib/tests3/round3e-results.ts. A difference is kept and shown.
//   node --experimental-strip-types research/tests/round3e-results.mjs <first program's folder> <second program's folder>
import { existsSync, readFileSync, writeFileSync } from "node:fs";
const [A, B] = process.argv.slice(2), MODES = ["plain", "traded"];
const r = (x, d = 6) => (x == null || !Number.isFinite(x) ? null : Number(x.toFixed(d)));
const list = (f) => new Set(readFileSync(f, "utf8").trim().split("\n").map((l) => l.toUpperCase().replace(/[./ ](?=[^|]*\|)/g, "-")));
const less = (x, y) => new Set([...x].filter((k) => !y.has(k)));
const json = (f) => JSON.parse(readFileSync(f, "utf8"));

const one = {};
for (const m of MODES) {
  const at = (f) => import(`${A}/rise-${m}/src/lib/${f}-results.ts`), v3 = await at("explosive-v3");
  one[m] = { v1: await at("explosive"), v2: (await at("explosive-v2")).explosiveV2Results, v3: v3.explosiveV3Results, down: v3.explosiveDownsideResults, pead: v3.peadResults, assets: v3.explosiveAssetsResults, exits: (await at("exploder-exits")).exploderExitsResults, header: (await at("ticker-header")).tickerHeaderResults, price: json(`${A}/rise-${m}-price.json`), m8: json(`${A}/rise-${m}-m8.json`) };
}
const H1 = [["shorted", "explosiveH1"], ["gaps", "explosiveH5Daily"], ["bigday", "explosiveH6"]];

/** Every limit the two programs break, in words. */
function compare(a, s, q, wide = true) {
  const out = [], near = (what, x, y, by) => { if (x == null || y == null || !(Math.abs(x - y) <= by)) out.push(`${what}: ${r(x, 5)} and ${r(y, 5)}`); }, same = (what, x, y) => { if (x !== y) out.push(`${what}: ${x} and ${y}`); };
  for (const [k, key] of H1) { near(`${k}, effect`, a.v1[key].primary.effect, s[k].effect, 0.0005); near(`${k}, t`, a.v1[key].primary.t, s[k].t, 0.15); }
  const rows = a.v2.coverage.rows; if (Math.abs(s.rows / rows - 1) > 0.01) out.push(`rows: ${rows} and ${s.rows}`);
  for (const ing of [...a.v2.ingredients, ...a.v3.ingredients]) for (const t of ing.perTarget) {
    const y = s.signs[`${ing.id} ${t.target}`]; if (!y) continue;
    for (const p of ["search", "check"]) { near(`${ing.id} ${t.target} ${p}, mean`, t[p].mean, y[p].mean, 0.001); near(`${ing.id} ${t.target} ${p}, t`, t[p].t, y[p].t, 0.25); }
    same(`${ing.id} ${t.target}, reads`, t.verdict, y.verdict);
  }
  for (const v of ["v2", "v3"]) for (const t of a[v].targets) {
    const y = s.models[`${v} ${t.target}`], w = `${v} ${t.target}`, gain = (n, x, z) => { near(`${w} ${n}, gain`, x.mean, z.mean, Math.max(5e-6, Math.abs(x.mean) * 0.05)); near(`${w} ${n}, t`, x.t, z.t, 0.3); };
    if (y.over && t.uses.length) gain("over v1", t.gainV1, y.over); same(`${w}, signs used`, t.uses.join(" "), y.uses.join(" ")); gain("over the base rate", t.gainBase, y.base);
    near(`${w}, slope`, t.calibration.slope, y.slope, 0.02); same(`${w}, slope in its bars`, t.calibration.slope >= 0.8 && t.calibration.slope <= 1.25, y.slope >= 0.8 && y.slope <= 1.25);
    near(`${w}, top 20`, t.top20[v], y.top[0], 0.01); near(`${w}, top 20 of v1`, t.top20.v1, y.topOld[0], 0.01); near(`${w}, falls in the top 20`, t.top20[`${v}Down`], y.top[1], 0.01);
  }
  for (const c of a.down.candidates) { const y = s.sides[c.id]; if (y) { for (const p of ["search", "check"]) { near(`${c.id} ${p}, gap`, c[p].mean, y[p].mean, 0.001); near(`${c.id} ${p}, t`, c[p].t, y[p].t, 0.25); } same(`${c.id}, carried`, c.verdict !== "NOT CARRIED", y.carried); } }
  for (const h of ["search", "check"]) {
    const x = a.exits.halves[h], y = s.exits[h]; near(`holding, ${h}`, x.arms.HOLD.mean, y.hold, 0.003); near(`all stocks held, ${h}`, x.base.HOLD.mean, y.holdAll, 0.003);
    for (const [k, v] of Object.entries(x.tests)) { near(`${k} ${h}, difference`, v.diff, y[k].diff, 0.003); near(`${k} ${h}, z`, v.z, y[k].z, 0.4); same(`${k} ${h}, better`, v.diff > 0, y[k].diff > 0); }
  }
  const pr = a.price, z = s.exits.check; for (const k of ["all", "picks"]) for (const d of ["up", "down"]) near(`${k}, ${d}`, pr[k][d], z[k][d], 0.003);
  pr.fifths.forEach((f, i) => { near(`price fifth ${i + 1}, up`, f.up, z.fifths[i].up, 0.003); near(`price fifth ${i + 1}, down`, f.down, z.fifths[i].down, 0.003); });
  for (const x of a.header.rows) { const y = s.header[`${x.bucket} ${x.h}`]; near(`${x.bucket} ${x.h}, mean`, x.meanExcess, y.mean, 0.0003); near(`${x.bucket} ${x.h}, t`, x.t, y.t, 0.15); same(`${x.bucket} ${x.h}, passed`, !/NO EDGE|TOO FEW/.test(x.verdict), y.pass); }
  if (wide || q) for (const h of ["first", "second", "whole"]) { near(`matched rise, ${h}`, a.m8.size[h].mean.jump, q[h].up.mean, 0.001); near(`matched rise, ${h} z`, a.m8.size[h].z.jump, q[h].up.z, 0.4); near(`matched fall, ${h}`, a.m8.size[h].mean.drop, q[h].down.mean, 0.001); near(`matched return, ${h}`, a.m8.ret[h].mean.r1, q[h].ret.mean, 0.0015); near(`matched return, ${h} z`, a.m8.ret[h].z.r1, q[h].ret.z, 0.4); }
  if (wide || q) same("matched rise, bar met", a.m8.size.first.z.jump >= 2.3 && a.m8.size.second.z.jump >= 2.3, q.first.up.z >= 2.3 && q.second.up.z >= 2.3);
  return out;
}
function lists(out, what, p1, t1, p2, t2, floor) {
  const got = { before: p1.size };
  for (const [k, a, b] of [["leave", less(p1, t1), less(p2, t2)], ["join", less(t1, p1), less(t2, p2)]]) {
    const all = new Set([...a, ...b]).size, both = [...a].filter((x) => b.has(x)).length;
    if (all && both / all < floor) out.push(`${what} that ${k}: ${a.size} and ${b.size}, ${both} the same`);
    got[k] = a.size; got[`${k}Second`] = b.size; got[`${k}Both`] = both;
  }
  return got;
}
const L1 = { rows: MODES.map((m) => list(`${A}/rise-${m}-v2.txt`)), picks: MODES.map((m) => list(`${A}/rise-${m}-picks.txt`)) }, L2 = { rows: list(`${B}/rise-list-plain.txt`), picks: list(`${B}/picks-plain.txt`) };
const sameRows = less(L1.rows[1], list(`${A}/rise-traded-v3.txt`)).size === 0; if (!sameRows) throw new Error("parts 2 and 3 do not read the same stock-days");
const both = (out, tag) => ({ rows: lists(out, "stock-days", ...L1.rows, L2.rows, list(`${B}/rise-list-${tag}.txt`), 0.95), picks: lists(out, "picks", ...L1.picks, L2.picks, list(`${B}/picks-${tag}.txt`), 0.9) });
const two = (tag) => json(`${B}/rise-judge-${tag}.json`), sq = (tag) => (existsSync(`${B}/rise-squeeze-${tag}.json`) ? json(`${B}/rise-squeeze-${tag}.json`) : null);
const differ = { plain: compare(one.plain, two("plain"), sq("plain")), traded: compare(one.traded, two("traded"), sq("traded")) }, named = both(differ.traded, "traded"), planted = {}, broke = {};
for (const bad of ["moved", "late", "level"]) { const out = compare(one.traded, two(`traded${bad}`), sq(`traded${bad}`), false); both(out, `traded${bad}`); const known = new Set(differ.traded.map((x) => x.split(":")[0])); broke[bad] = out.filter((x) => !known.has(x.split(":")[0])); planted[bad] = broke[bad].length; }
// Not registered, a look at a cause: the second program with 9 January 2025 counted as a session, as the site counts it.
const calendar = Object.fromEntries(MODES.map((m) => { const out = compare(one[m], two(`${m}calendar`), sq(m)); if (m === "traded") lists(out, "stock-days", ...L1.rows, list(`${B}/rise-list-plaincalendar.txt`), list(`${B}/rise-list-tradedcalendar.txt`), 0.95); return [m, out]; }));
console.log(JSON.stringify({ named, differ, calendar, planted, broke: Object.fromEntries(Object.entries(broke).map(([k, x]) => [k, x.filter((y) => / that /.test(y)).concat(x.slice(0, 6))])) }, null, 1));

const g = (x) => ({ mean: r(x.mean), t: r(x.t, 2) });
const model = (a, v) => a[v].targets.map((t) => ({ target: t.target, verdict: t.verdict, uses: t.uses, rows: t.rows, over1: g(t.gainV1), overBase: g(t.gainBase), bhP: r(t.bhP, 5), slope: t.calibration.slope, top: t.top20[v], top1: t.top20.v1, all: t.top20.base, down: t.top20[`${v}Down`], down1: t.top20.v1Down, allDown: t.top20.baseDown }));
const slim = (a) => ({
  v1: Object.fromEntries(H1.map(([k, key]) => { const p = a.v1[key]; return [k, { verdict: p.verdict, n: p.primary.n, effect: p.primary.effect, t: p.primary.t }]; })),
  v2: { rows: a.v2.coverage.rows, stocks: a.v2.coverage.distinct, verdict: a.v2.verdict, targets: model(a, "v2") },
  v3: { verdict: a.v3.verdict, targets: model(a, "v3"), trees: Object.fromEntries(a.v3.trees.map((t) => [t.target, { verdict: t.verdict, t: r(t.gainOverBaseline.t, 2) }])) },
  downside: { verdict: a.down.verdict, carried: a.down.candidates.filter((c) => c.verdict !== "NOT CARRIED").map((c) => c.id) },
  exits: { n: a.price.picks.n, hold: a.exits.halves.check.arms.HOLD.mean, holdAll: a.exits.halves.check.base.HOLD.mean, median: a.exits.halves.check.arms.HOLD.median, rules: Object.fromEntries(Object.entries(a.exits.halves.check.tests).map(([k, t]) => [k, { mean: a.exits.halves.check.arms[k].mean, diff: r(t.diff), z: r(t.z, 2), passes: t.passes }])) },
  score: { picks: a.price.picks, all: a.price.all, fifths: a.price.fifths },
  header: { verdict: a.header.verdict, stockDays: a.header.coverage.stockDates, stocks: a.header.coverage.stocks, passed: a.header.rows.filter((x) => !/NO EDGE|TOO FEW/.test(x.verdict)).length, best: a.header.rows.map((x) => ({ bucket: x.bucket, h: x.h, mean: x.meanExcess, t: x.t })).sort((x, y) => Math.abs(y.t) - Math.abs(x.t))[0] },
  matched: { jump: a.m8.jumpVerdict, ret: a.m8.returnVerdict, kept: a.m8.kept, rise: r(a.m8.size.whole.mean.jump), first: r(a.m8.size.first.z.jump, 2), second: r(a.m8.size.second.z.jump, 2), gain: r(a.m8.ret.whole.mean.r1), check: a.m8.harness.ok },
});
const changed = []; for (const [k, name] of [["v2", "v2"], ["v3", "v3"]]) for (const ing of one.plain[k].ingredients) for (const t of ing.perTarget) { const now = one.traded[k].ingredients.find((x) => x.id === ing.id).perTarget.find((x) => x.target === t.target); if (now.verdict !== t.verdict) changed.push({ study: name, sign: ing.id, name: ing.name, target: t.target, was: t.verdict, now: now.verdict }); }
const bare = (x) => JSON.stringify(x, (k, v) => (k === "generatedAt" || k === "entrySha256" ? undefined : v));
const tested = (x) => [x.verdict, x.rows, x.tests]; // the market's mood, reported only, reads the stocks and may move
const out = { registerId: "2026-12-31-tests3e-sharp-rise-tests-on-traded-prices", rows: named.rows, picks: named.picks, differ, calendar, planted, changed,
  untouched: { coins: bare(one.plain.v1.explosiveH8History) === bare(one.traded.v1.explosiveH8History), assets: bare(tested(one.plain.assets)) === bare(tested(one.traded.assets)), earnings: bare(one.plain.pead) === bare(one.traded.pead) }, plain: slim(one.plain), traded: slim(one.traded) };
if (!process.env.TESTS3E_LOOK) writeFileSync(new URL("../../src/lib/tests3/round3e-results.ts", import.meta.url), `// Written by research/tests/round3e-results.mjs. Do not edit by hand. "differ" lists every limit on which two programs\n// written apart do not agree; "planted" counts the limits each planted mistake broke. Months judged before: no new pass.\nexport const round3eResults = ${JSON.stringify(out, null, 1)} as const;\n`);
