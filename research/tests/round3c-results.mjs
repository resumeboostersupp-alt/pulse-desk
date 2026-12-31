// tests3-c: writes src/lib/tests3/round3c-results.ts from the two programs' own outputs, and refuses when they disagree by
// more than the two register entries of 2026-12-31 (tests3c) allow.
//   node --experimental-strip-types research/tests/round3c-results.mjs <first program's folder> <second program's folder>
import { readFileSync, writeFileSync } from "node:fs";
const [A, B] = process.argv.slice(2), one = (f) => JSON.parse(readFileSync(`${A}/${f}`, "utf8")), two = (f) => JSON.parse(readFileSync(`${B}/${f}`, "utf8"));
const near = (a, b, by, what) => { if (!(Math.abs(a - b) <= by)) throw new Error(`the programs differ on ${what}: ${a} and ${b}`); return a; };
const count = (a, b, by, what) => { if (!(Math.abs(a / b - 1) <= by)) throw new Error(`the programs count ${what} differently: ${a} and ${b}`); return a; };
const r = (x, d = 6) => (x == null ? null : Number(x.toFixed(d)));

/** One difference found and kept in the open, as registered: the site's own fit, which takes full Newton steps, ran away in two
 *  months of this target (every chance 0), the second program's halves a step that makes the fit worse. Neither is picked. */
const KNOWN_DIFFERENCE = new Set(["traded UP50_20"]);
// ---- entry 1: the win-rate model, the base rates, the formula
const wl = Object.fromEntries([20, 5].map((h) => [h, Object.fromEntries(["plain", "traded"].map((m) => {
  const a = one(`wl-${m}-${h}.json`), b = two(`wl-${m}-${h}.json`), w = `wl-1 ${m} ${h}`;
  count(a.rows, b.eligible, 0.01, w); near(a.report.auc, b.area, 0.001, `${w} area`); near(a.report.spreadAfterCosts.mean, b.spread[0], 0.0002, `${w} spread`); near(a.report.brier, b.brier, 0.0002, `${w} error`);
  const bands = Object.fromEntries(Object.entries(a.bands).filter(([, x]) => x.n).map(([k, x]) => { count(x.n, b[k].n, 0.01, `${w} ${k}`); near(x.hit, b[k].hit, 0.002, `${w} ${k}`); near(x.base, b[k].base, 0.002, `${w} ${k} base`); return [k, { n: x.n, hit: r(x.hit), base: r(x.base), gapT: r(x.gapT, 2), mean: r(x.mean), t: r(x.t, 2) }]; }));
  return [m, { rows: a.rows, n: a.report.n, auc: r(a.report.auc, 4), brier: r(a.report.brier), brierBase: r(a.report.brierBase), base: r(a.report.base), spread: r(a.report.spreadAfterCosts.mean), t: r(a.report.spreadAfterCosts.t, 2), wouldChoose: a.wouldChoose, bands }];
}))]));
const rowsOf = (m) => new Set(readFileSync(`${A}/eligible-${m}.txt`, "utf8").split("\n")), less = (x, y) => [...x].filter((k) => !y.has(k)).length;
const p0 = rowsOf("plain"), t0 = rowsOf("traded"), movedRows = { leave: less(p0, t0), join: less(t0, p0), before: p0.size };
const bases = Object.fromEntries(["published", "traded"].map((m) => {
  const a = one(`base-${m}.json`), b = two(`base-${m}.json`);
  return [m, a.bases.map((x) => { const y = b.bases.find((q) => q.rating === x.rating && q.h === x.h), w = `${m} ${x.rating} ${x.h}`; count(x.n, y.n, 0.01, w); near(x.hit, y.hit, 0.002, w); near(x.base, y.base, 0.002, `${w} base`); return { rating: x.rating, h: x.h, n: x.n, hit: r(x.hit), base: r(x.base), gapT: r(x.gapT, 2) }; })];
}));
const formula = Object.fromEntries(["published", "traded"].map((m) => {
  const a = one(`base-${m}.json`).formula, b = two(`base-${m}.json`).formula;
  return [m, a.horizons.map((x) => { const y = b.find((q) => q.h === x.h); near(x.mean, y.mean, 0.0002, `formula ${m} ${x.h}`); count(x.dates, y.dates, 0.01, `formula ${m} dates`); return { h: x.h, dates: x.dates, mean: r(x.mean), t: r(x.t, 2), listMean: r(x.listOrder.mean), listT: r(x.listOrder.t, 2), holm: x.holm, olderBar: x.verdictByOlderBar }; })];
}));

// ---- entry 2: the chance of a big move, its inputs, its closes-only history, squeeze-v2
const fits = readFileSync(`${B}/../moves2.log`, "utf8").split("\n").filter((l) => /judged rows/.test(l)).map((l) => { const n = (re) => Number(re.exec(l)[1]); return { target: l.slice(0, 3), rows: n(/judged rows (\d+)/), brier: n(/error ([\d.]+)/), auc: n(/AUC ([\d.]+)/), top: n(/top tenth ([\d.]+)/), t: n(/ t (-?[\d.]+)/) }; });
const ARMS = ["full", "15", "contraction", "earn", "short", "closes"], second = { plain: {}, traded: {} };
ARMS.forEach((k, i) => { second.plain[k] = fits[i]; second.traded[k] = fits[ARMS.length + i]; });
const agree = (a, b, w) => { count(a.n, b.rows, 0.025, w); near(a.auc, b.auc, 0.002, `${w} AUC`); near(a.brier, b.brier, 0.0001, `${w} error`); near(a.top10Rate, b.top, 0.005, `${w} top tenth`); return { n: a.n, auc: a.auc, brier: a.brier, top10Rate: a.top10Rate }; };
const helps = (g) => (g.mean > 0 && g.t >= 2 && g.first > 0 && g.second > 0 ? "helps" : g.mean < 0 && g.t <= -2 && g.first < 0 && g.second < 0 ? "hurts" : "no measurable help");
const moves = Object.fromEntries(["plain", "traded"].map((m) => {
  const a = one(`moves-${m}.json`), s = second[m], g = two(`gains-${m}.json`), q = two(`squeeze-${m}.json`);
  const input = (k, x, verdict, gain) => { if (helps(g[k]) !== verdict) throw new Error(`the programs read ${m} ${k} differently: ${verdict} and ${helps(g[k])}`); return { verdict, auc: x.auc, mean: gain.mean, t: r(gain.t, 2) }; };
  const big = (x, y, w) => { const arms = agree(x.arms.model, y, w); if ((x.gainBase.t >= 2) !== (y.t >= 2)) throw new Error(`${w}: the gain's bar`); return { ...arms, brierBase: x.arms.base.brier, volAuc: x.arms.vol.auc, big: x.judge.big, rate: x.judge.rate, gainT: x.gainBase.t, currentT: x.gainCurrent.t, volT: x.gainVol.t, slope: x.slope, bars: x.bars, placeboA: x.placeboA }; };
  return [m, { verdict: a.moves.verdict, rows: a.moves.rows, big25: big(a.moves.big25, s.full, `25% ${m}`), big15: big(a.moves.big15, s["15"], `15% ${m}`),
    inputs: { contraction: input("contraction", a.contraction.ablated, a.contraction.verdict, a.contraction.gain), earn: input("earn", a.inputs.earn.ablated, a.inputs.earn.verdict, a.inputs.earn.gain), short: input("short", a.inputs.short.ablated, a.inputs.short.verdict, a.inputs.short.gain) },
    closes: { ...agree(a.closes.closes, s.closes, `closes only ${m}`), status: a.closes.status },
    squeeze: { verdict: a.squeeze.verdict, rows: a.squeeze.coverage.stockDates, targets: a.squeeze.targets.map((t) => { const y = q[t.target], w = `squeeze ${m} ${t.target}`; count(t.predictions, y.predictions, 0.025, w); for (const [x, z] of [[t.gainV1.t, y.overV1[1]], [t.gainBase.t, y.overBase[1]]]) if ((x >= 2) !== (z >= 2)) throw new Error(`${w}: a gain's bar`); const differ = (t.slope >= 0.8 && t.slope <= 1.25) !== (y.slope >= 0.8 && y.slope <= 1.25); if (differ && !KNOWN_DIFFERENCE.has(`${m} ${t.target}`)) throw new Error(`${w}: the slope's bar`); return { target: t.target, verdict: t.verdict, second: { t: y.overV1[1], slope: y.slope }, differ, predictions: t.predictions, gainV1: t.gainV1.mean, t: t.gainV1.t, gainBaseT: t.gainBase.t, slope: t.slope, top20: r(t.top20.v2, 4), all20: r(t.top20.base, 4) }; }) } }];
}));
const list = (m) => new Set(readFileSync(`${A}/rows-${m}.txt`, "utf8").split("\n").map((l) => l.split("|").slice(0, 2).join("|"))), m0 = list("plain"), m1 = list("traded");
const out = {
  first: { registerId: "2026-12-31-tests3c-win-rate-and-base-rates-on-traded-prices", rows: movedRows, wl, bases, formula },
  second: { registerId: "2026-12-31-tests3c-big-moves-and-squeeze-on-traded-prices", rows: { leave: less(m0, m1), join: less(m1, m0), before: m0.size }, ...moves },
};
writeFileSync(new URL("../../src/lib/tests3/round3c-results.ts", import.meta.url), `// Written by research/tests/round3c-results.mjs. Do not edit by hand. Each figure was reached by two programs written apart,\n// except the bars on the current score, the random draws and the swings-alone lines, which the first program alone reads.\nexport const round3cResults = ${JSON.stringify(out, null, 1)};\n`);
console.log("written", JSON.stringify(out.second, null, 1));
