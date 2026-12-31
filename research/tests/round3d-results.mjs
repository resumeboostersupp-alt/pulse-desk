// tests3-d: compares the two programs' outputs by the limits of the register entries of 2026-12-31 (tests3d), says which
// limit each planted mistake broke, and writes src/lib/tests3/round3d-results.ts. A difference is kept and shown, never picked.
//   node research/tests/round3d-results.mjs <first program's folder> <second program's folder>
import { existsSync, readFileSync, writeFileSync } from "node:fs";
const [A, B] = process.argv.slice(2), one = (f) => JSON.parse(readFileSync(`${A}/${f}`, "utf8")), two = (f) => JSON.parse(readFileSync(`${B}/${f}`, "utf8"));
const r = (x, d = 6) => (x == null ? null : Number(x.toFixed(d)));
/** NAME|day lines; both programs spell a symbol with "-". */
const list = (f) => new Set(readFileSync(f, "utf8").trim().split("\n").map((l) => l.toUpperCase().replace(/[./ ](?=[^|]*\|)/g, "-")));
const less = (x, y) => new Set([...x].filter((k) => !y.has(k)));

/** Broken limits, in words; empty when the two programs agree. */
function limits() {
  const out = [];
  const near = (what, a, b, by) => { if (a == null || b == null || !(Math.abs(a - b) <= by)) out.push(`${what}: ${r(a, 5)} and ${r(b, 5)}`); };
  return { out, near, gain: (what, a, b) => { near(`${what}, gain`, a.mean, b.mean, Math.max(5e-6, Math.abs(a.mean) * 0.05)); near(`${what}, t`, a.t, b.t, 0.3); }, count: (what, a, b) => { if (!(Math.abs(a / b - 1) <= 0.01)) out.push(`${what}, rows: ${a} and ${b}`); }, same: (what, a, b) => { if (a !== b) out.push(`${what}, bar met: ${a} and ${b}`); } };
}
/** The names that leave and join, compared one by one: the share of all named by either that both name. */
function lists(L, what, first, second) {
  const [p1, t1, p2, t2] = [...first, ...second], out = {};
  for (const [k, a, b] of [["leave", less(p1, t1), less(p2, t2)], ["join", less(t1, p1), less(t2, p2)]]) {
    const all = new Set([...a, ...b]).size, both = [...a].filter((x) => b.has(x)).length, share = all ? both / all : 1;
    if (share < 0.95) L.out.push(`${what} that ${k}: ${a.size} and ${b.size}, ${both} the same`);
    out[k] = a.size; out[`${k}Second`] = b.size; out[`${k}Both`] = both;
  }
  return { before: p1.size, ...out };
}
const ok = (x) => x > 0;

function squeeze(L, a, s) {
  for (const t of a.v2) {
    const y = s[t.target], w = `squeeze-v2 ${t.target}`;
    L.count(w, t.n, y.v1.n); L.gain(`${w} over v1`, t.v1, y.v1); L.gain(`${w} over the base rate`, t.base, y.base); L.near(`${w}, slope`, t.slope, y.slope, 0.03);
    L.same(w, t.verdict === "passed", y.v1.t >= 2 && y.base.t >= 2 && [y.v1.early, y.v1.late, y.base.early, y.base.late].every(ok) && y.slope >= 0.8 && y.slope <= 1.25);
  }
  const u = a.v3.up, y = s.v3up; L.gain("squeeze-v3 +25% over v2", u.gainV2, y.v2); L.gain("squeeze-v3 +25% over the base rate", u.gainBase, y.base);
  L.same("squeeze-v3 +25%", u.pass, y.v2.t >= 2 && ok(y.v2.early) && ok(y.v2.late) && ok(y.base.mean));
  const b = a.rebuilt, z = s.rebuilt; for (const [p, q] of [["upRate", "up"], ["allUpRate", "allUp"], ["downRate", "down"], ["allDownRate", "allDown"]]) L.near(`rebuilt score, ${p}`, b.likely[p], z[q], 0.003);
  for (const h of ["early", "late"]) L.near(`rebuilt score, ${h} t`, b[h].t, z[h].t, 0.3);
  L.same("rebuilt score", b.verdict === "passed", z.early.t >= 2 && z.late.t >= 2);
  const model = (what, x, ref, w, bar) => { L.count(what, x[ref].n, w[0].n); L.gain(`${what} against its rival`, x[ref], w[0]); L.gain(`${what} over the base rate`, x.vsBase, w[1]); L.near(`${what}, slope`, x.vsBase.slope, w[2], 0.03);
    L.same(what, x.verdict === "passed", w[0].t >= bar && ok(w[0].early) && ok(w[0].late) && w[1].t >= bar && ok(w[1].early) && ok(w[1].late) && w[2] >= 0.8 && w[2] <= 1.25); };
  model("combined model", a.combined, "vsV2", [s.combined.v2, s.combined.base, s.combined.slope], 2);
  model("big-move model", a.moves, "vsVol", [s.big.swing, s.big.base, s.big.slope], 2.24);
}
const first = { mended: one("squeeze-mended.json"), traded: one("squeeze-traded.json") }, rows1 = [list(`${A}/rows-mended.txt`), list(`${A}/rows-traded.txt`)], rows2 = list(`${B}/list-plain.txt`);
const S = {}, plantedS = {};
for (const [mode, file, tag] of [["mended", "judge-plain.json", "plain"], ["traded", "judge-traded.json", "traded"]]) { const L = limits(); squeeze(L, first[mode], two(file)); S[mode] = L.out; if (tag === "traded") S.rows = lists(L, "stock-days", rows1, [rows2, list(`${B}/list-traded.txt`)]); }
for (const [bad, mode] of [["full", "mended"], ["moved", "traded"], ["late", "traded"]]) {
  const tag = bad === "full" ? "plainfull" : `traded${bad}`, L = limits(); if (!existsSync(`${B}/judge-${tag}.json`)) continue;
  squeeze(L, first[mode], two(`judge-${tag}.json`)); if (mode === "traded") lists(L, "stock-days", rows1, [rows2, list(`${B}/list-${tag}.txt`)]); plantedS[bad] = L.out.filter((x) => !S[mode].includes(x)); // what was already different does not count as caught
}

// ---- the Bollinger squeeze studies
const KIND = { trend: ["squeeze", (x) => x.direction], volume: ["break", (x) => x.judged] };
const bandsOne = (m) => { const a = one(`bands-${m}-squeeze.json`), b = one(`bands-${m}-break.json`); return { data: a.data, members: a.members ?? a.verdicts ?? a.judged, expansion: a.expansion, direction: a.direction, breakVerdict: b.verdict, judged: b.judged }; };
function bands(L, a, s) {
  for (const e of a.expansion) for (const p of ["dev", "held"]) { const y = s.expansion[e.h][p], w = `${e.h} sessions, ${p}`; L.near(`${w}, D`, e[p].meanD, y.D, 0.002); L.near(`${w}, ratio`, e[p].ratio, y.ratio, 0.005); L.near(`${w}, t`, e[p].t, y.t, 0.15); }
  for (const [k, [, get]] of Object.entries(KIND)) for (const p of ["dev", "held"]) { const x = get(a)[p], y = s.trades[`${k} ${p}`], w = `${k} break, ${p}`; L.count(w, x.filtered.trades, y.n); L.near(`${w}, week`, x.filtered.weeklyMean, y.week, 0.0003); L.near(`${w}, t`, x.filtered.t, y.t, 0.15); L.same(w, x.filtered.t >= 2, y.t >= 2); }
}
const b1 = { plain: bandsOne("plain"), traded: bandsOne("traded") }, bl = [list(`${A}/bands-rows-plain.txt`), list(`${A}/bands-rows-traded.txt`)], bp = list(`${B}/bands-plain.txt`), BD = {}, plantedB = {};
for (const m of ["plain", "traded"]) { const L = limits(); bands(L, b1[m], two(`bands-${m}.json`)); if (m === "traded") BD.rows = lists(L, "stock-days", bl, [bp, list(`${B}/bands-traded.txt`)]); BD[m] = L.out; }
for (const bad of ["moved", "nocost", "late"]) { const L = limits(); bands(L, b1.traded, two(`bands-traded${bad}.json`)); lists(L, "stock-days", bl, [bp, list(`${B}/bands-traded${bad}.txt`)]); plantedB[bad] = L.out; }

console.log(JSON.stringify({ squeeze: { ...S, planted: plantedS }, bands: { ...BD, planted: plantedB } }, null, 1));
const g = (x) => ({ mean: r(x.mean), t: r(x.t, 2) });
const slim = (a) => ({ steps: a.steps,
  v1: a.v1.map((p) => ({ arm: p.arm, target: p.target, verdict: p.verdict, slope: p.slope })),
  v2: a.v2.map((t) => ({ target: t.target, verdict: t.verdict, n: t.n, over1: g(t.v1), overBase: g(t.base), slope: r(t.slope, 3) })),
  v3: { up: { pass: a.v3.up.pass, over2: g(a.v3.up.gainV2), overBase: g(a.v3.up.gainBase) }, direction: { pass: a.v3.direction.pass, auc: a.v3.direction.auc.v3, lo: a.v3.direction.auc.lo } },
  rebuilt: { verdict: a.rebuilt.verdict, up: a.rebuilt.likely.upRate, allUp: a.rebuilt.likely.allUpRate, down: a.rebuilt.likely.downRate, allDown: a.rebuilt.likely.allDownRate, early: a.rebuilt.early.t, late: a.rebuilt.late.t },
  combined: { verdict: a.combined.verdict, over2: g(a.combined.vsV2), overBase: g(a.combined.vsBase), slope: r(a.combined.vsBase.slope, 3) },
  regime: a.regime.verdict,
  moves: { verdict: a.moves.verdict, overSwing: g(a.moves.vsVol), overBase: g(a.moves.vsBase), slope: r(a.moves.vsBase.slope, 3) } });
const band = (a) => ({ expansion: a.expansion.map((e) => ({ h: e.h, dev: { D: r(e.dev.meanD, 4), t: r(e.dev.t, 2), ratio: r(e.dev.ratio, 4) }, held: { D: r(e.held.meanD, 4), t: r(e.held.t, 2), ratio: r(e.held.ratio, 4), days: e.held.squeeze } })),
  ...Object.fromEntries(Object.entries(KIND).map(([k, [, get]]) => [k, Object.fromEntries(["dev", "held"].map((p) => { const f = get(a)[p].filtered; return [p, { trades: f.trades, week: r(f.weeklyMean), t: r(f.t, 2) }]; }))])), breakVerdict: a.breakVerdict });
const out = {
  squeeze: { registerId: "2026-12-31-tests3d-squeeze-tests-with-a-steady-fit-and-traded-prices", rows: S.rows, differ: { mended: S.mended, traded: S.traded }, planted: Object.fromEntries(Object.entries(plantedS).map(([k, x]) => [k, x.length])), mended: slim(first.mended), traded: slim(first.traded) },
  bands: { registerId: "2026-12-31-tests3d-bollinger-squeeze-tests-on-traded-prices", rows: BD.rows, differ: { plain: BD.plain, traded: BD.traded }, planted: Object.fromEntries(Object.entries(plantedB).map(([k, x]) => [k, x.length])), plain: band(b1.plain), traded: band(b1.traded) },
};
if (!process.env.TESTS3D_LOOK) writeFileSync(new URL("../../src/lib/tests3/round3d-results.ts", import.meta.url), `// Written by research/tests/round3d-results.mjs. Do not edit by hand. "differ" lists every limit on which two programs\n// written apart do not agree; "planted" counts the limits each planted mistake broke. Months and dates judged before: no new pass.\nexport const round3dResults = ${JSON.stringify(out, null, 1)} as const;\n`);
