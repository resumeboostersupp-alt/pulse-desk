// tests3-c, register 2026-12-31-tests3c-win-rate-and-base-rates-on-traded-prices, part 1: the win-rate model wl-1 walked
// forward again, as published and with its $1 line, its cost under $5 and its price input read on prices as they traded.
// The site's own script (scripts/learn-wl-train.mjs) in a scratch copy; the four changed lines are named below. Asks nobody.
//   node --max-old-space-size=3000 --experimental-strip-types research/tests/round3c-winrate.mjs <plain|traded> <horizon> with
//   TESTS3_PARTS (price store files), PULSE_CACHE (kept charts), TESTS3C_WORK (scratch)
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { codeCopy, factorFile } from "./round3c-copy.mjs";

export const EDITS = [
  ["scripts/learn-wl-train.mjs", `if (s && id !== "SPY") series.push({ id, ...s });`, `if (s && id !== "SPY") { const b = { days: s.d }; addFactor(b, f); series.push({ id, ...s, f: b.factor ?? new Array(s.d.length).fill(1) }); }`],
  ["scripts/learn-wl-train.mjs", "if (t < W.WINDOW - 1 || s.c[t] < L.minPrice) continue;", "if (t < W.WINDOW - 1 || s.c[t] * s.f[t] < L.minPrice) continue;"],
  ["scripts/learn-wl-train.mjs", "      if (!f) continue;\n", `      if (!f) continue;\n      f[W.FEATURES.indexOf("lnPrice")] += Math.log(s.f[t]);\n`],
  ["scripts/learn-wl-train.mjs", "rows.close.push(s.c[t]);", "rows.close.push(s.c[t] * s.f[t]);"],
  ["scripts/learn-wl-train.mjs", `import * as W from "../src/lib/learn/wl-model.ts";`, `import * as W from "../src/lib/learn/wl-model.ts";\nimport { addFactor } from "./tests2-factor.mjs";`],
];

const [mode, hArg] = process.argv.slice(2), WORK = process.env.TESTS3C_WORK, h = Number(hArg);
if (mode && WORK) {
  mkdirSync(WORK, { recursive: true });
  process.env.TESTS2_FACTORS = factorFile(process.env.TESTS3_PARTS, WORK);
  const dir = codeCopy(`${WORK}/wl-${mode}`, mode === "traded" ? EDITS : []);
  const T = await import(`${dir}/scripts/learn-wl-train.mjs`), W = await import(`${dir}/src/lib/learn/wl-model.ts`), N = await import(`${dir}/src/lib/learn/learn8.ts`);
  const panel = T.loadPanel(), D = T.buildRows(panel);
  D.byK = D.dates.map(() => []); D.rows.k.forEach((k, i) => D.byK[k].push(i));
  for (const s of panel.series) s.at = null;
  const res = T.horizon(D, h);
  // the older choices, held: the ensemble, and its two sell cuts; what the rule would choose today is in res
  const old = JSON.parse(/= (\{.*\});/.exec(readFileSync(`${dir}/src/lib/learn/wl-model-results.ts`, "utf8"))[1]).horizons.find((x) => x.h === h), key = T.FAM[old.chosen];
  const held = {};
  for (const [name, part] of [["selection", res._selection], ["report", res._report]]) held[name] = part.map((x) => [panel.series[D.rows.s[x.i]].id, D.dates[x.k].day, Math.round(x[key] * 1e8) / 1e8]);
  // the older cuts on these chances, by date: what happened to SELL and STRONG SELL, and every stock beside them
  const bands = {};
  for (const r of ["SELL", "STRONG SELL"]) {
    let n = 0, hit = 0; const by = new Map();
    for (const x of res._report) if (W.ratingOf(x[key], old.cuts) === r) { const e = D.rows.ex[h][x.i], c = T.costAt(D.rows, x.i); n++; if (e < -c) hit++; by.set(x.k, [...(by.get(x.k) ?? []), -e - c]); }
    const nw = W.neweyWest([...by].sort((a, b) => a[0] - b[0]).map(([, v]) => v.reduce((a, b) => a + b, 0) / v.length), Math.max(1, Math.ceil(h / W.WL.step) - 1));
    // learn8's base beside it: every stock read on the same dates
    const ks = [...new Set(res._report.map((x) => x.k))].sort((a, b) => a - b), at = new Map(ks.map((k) => [k, []]));
    for (const x of res._report) at.get(x.k).push({ ex: D.rows.ex[h][x.i], cost: T.costAt(D.rows, x.i), in: W.ratingOf(x[key], old.cuts) === r });
    const cell = N.baseCell(ks.map((k) => ({ day: D.dates[k].day, rows: at.get(k) })), "sell", Math.max(1, Math.ceil(h / W.WL.step) - 1));
    bands[r] = { base: cell.base, gap: cell.gap, gapT: cell.gapT, n, dates: by.size, hit: n ? hit / n : null, mean: n ? nw.mean : null, t: n ? nw.t : null };
  }
  writeFileSync(`${WORK}/held-${mode}-${h}.json`, JSON.stringify(held));
  const fam = res.report.families[old.chosen], { calibration, ...rep } = fam;
  const out = { mode, h, rows: D.rows.k.length, dates: D.dates.length, wouldChoose: { family: res.chosen, cuts: res.cuts }, held: { family: old.chosen, cuts: old.cuts }, selectionBase: res.selection.base, from: res.report.from, to: res.report.to, report: rep, bands, published: { rows: 583436, auc: old.report.auc, brier: old.report.brier, brierBase: old.report.brierBase, base: old.report.base, spread: old.report.spreadAfterCosts, bands: old.report.bands.filter((b) => /SELL/.test(b.rating)).map((b) => ({ rating: b.rating, n: b.n, hit: b.hit, mean: b.meanAfterCosts, t: b.t })) } };
  writeFileSync(`${WORK}/wl-${mode}-${h}.json`, JSON.stringify(out, null, 1));
  writeFileSync(`${WORK}/eligible-${mode}.txt`, D.rows.k.map((k, i) => `${panel.series[D.rows.s[i]].id}|${D.dates[k].day}`).join("\n"));
  console.log(JSON.stringify(out));
}
