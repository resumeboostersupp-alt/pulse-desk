// tests3-d, register 2026-12-31-tests3d-squeeze-tests-with-a-steady-fit-and-traded-prices: the squeeze and big-move
// studies run again (mended) with the steady fit, and (traded) with every price line read on prices as they traded too.
// The site's own scripts in a scratch copy; the changed lines are below. Asks nobody; only totals leave it.
//   node research/tests/round3d-squeeze.mjs <mended|traded> copy | v1 | v2 | v3 | rebuilt | combined | moves | collect   with
//   TESTS3_PARTS (price store files), TESTS3C_KEPT (the kept cache; only linked, never written), TESTS3C_WORK (scratch)
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { codeCopy, factorFile } from "./round3c-copy.mjs";
import { patched } from "./round2-traded-band.mjs";

/** The steady fit in the published fit's place, in every script at once. A fit that has not settled stops the run. */
const STEADY = ["src/lib/squeeze-v2.ts", "export function fitLogisticMulti(", `import { steadyFit } from "./tests3/steady-fit.ts";
import { appendFileSync } from "node:fs";
export function fitLogisticMulti(groups: any, l2: number = V2_LINES.l2): V2Fit {
  const f = steadyFit(groups, { l2 });
  if (!f.settled) throw new Error("a fit did not settle: " + f.why);
  appendFileSync(process.env.TESTS3D_FITS!, f.halvings + "\\n");
  return { a: f.a, w: f.w };
}
export function fitFullSteps(`];
/** In both runs: the list of rows, to say who leaves and who joins, and one copy of each date's text (memory). */
const BOTH = [
  STEADY,
  ["scripts/backtest-squeeze.mjs", "idx: new Map(b.days.map((d, i) => [d, i]))", "idx: new Map(b.days.map((d, i) => [(b.days[i] = sameText(d)), i]))"],
  ["scripts/backtest-squeeze.mjs", "export function loadStocks() {", "const TEXT = new Map(), sameText = (d) => TEXT.get(d) ?? (TEXT.set(d, d), d);\nexport function loadStocks() {"],
  ["scripts/backtest-squeeze-v2.mjs", "  return { obs, formations };\n", "  if (process.env.TESTS3D_ROWS) writeFileSync(process.env.TESTS3D_ROWS, obs.map((o) => `${o.sym}|${o.day}`).sort().join(\"\\n\"));\n  return { obs, formations };\n"],
];
export const TRADED = [
  ["scripts/backtest-squeeze.mjs", "    if (!b || b.close.length < 80) continue;\n", "    if (!b || b.close.length < 80) continue;\n    addFactor(b, f);\n"],
  ["scripts/backtest-squeeze.mjs", "s.b.close[i] >= 1 &&", "s.b.close[i] * (s.b.factor?.[i] ?? 1) >= 1 &&"],
  ["scripts/backtest-squeeze.mjs", `import * as Q from "../src/lib/squeeze.ts";`, `import * as Q from "../src/lib/squeeze.ts";\nimport { addFactor } from "./tests2-factor.mjs";`],
  ["scripts/backtest-squeeze-v3.mjs", "      if (!p3 || !pr) return;\n", "      if (!p3 || !pr) return;\n      p3.lnPrice = Math.round((Math.max(0, Math.min(L.lnPriceMax, Math.log(c[i] * (s.b.factor?.[i] ?? 1)))) / L.lnPriceMax) * 1e4) / 1e4;\n"],
  ["scripts/backtest-models3.mjs", "    cheap[j] = c[i] < 10 ? 1 : 0;\n    if (c[i] >= 1 && c[i] < 10 && i >= 62) {", "    const was = c[i] * (s.b.factor?.[i] ?? 1);\n    cheap[j] = was < 10 ? 1 : 0;\n    if (was >= 1 && was < 10 && i >= 62) {"],
];
const LINKS = /^(cheap-stocks-yahoo-.*|explosive|squeeze-shortvol|earnings-swing-nasdaq|xasset-yahoo-VIX(9D)?\.json|below-line-swing-yahoo-SPY\.json)$/;
// combined before moves: the big-move script first checks itself against the combined model's file in the same copy.
const STEPS = { v1: ["backtest-squeeze.mjs"], v2: ["backtest-squeeze-v2.mjs"], v3: ["backtest-squeeze-v3.mjs"], rebuilt: ["backtest-squeeze-rebuilt.mjs"], combined: ["backtest-picks-models.mjs", "combined"], moves: ["backtest-models3.mjs", "moves"] };

const [mode, step] = process.argv.slice(2), WORK = process.env.TESTS3C_WORK;
if (/^(mended|traded)$/.test(mode ?? "") && WORK) {
  mkdirSync(WORK, { recursive: true });
  const dir = `${WORK}/squeeze-${mode}`, factors = factorFile(process.env.TESTS3_PARTS, WORK), fits = (s) => `${WORK}/fits-${mode}-${s}.txt`;
  if (step === "copy") {
    codeCopy(dir, [], process.env.TESTS3C_KEPT, LINKS);
    patched(dir, [...BOTH, ...(mode === "traded" ? TRADED : [])]);
  } else if (STEPS[step]) {
    rmSync(fits(step), { force: true });
    const env = { ...process.env, TESTS2_FACTORS: factors, TESTS3D_FITS: fits(step), ...(step === "v2" ? { TESTS3D_ROWS: `${WORK}/rows-${mode}.txt` } : {}) }; delete env.PULSE_CACHE; // the copy's own linked cache, never the kept one
    const [file, ...args] = STEPS[step];
    execFileSync(process.execPath, ["--max-old-space-size=4500", "--experimental-strip-types", `scripts/${file}`, ...args], { cwd: dir, env, stdio: "inherit" });
  } else if (step === "collect") {
    const get = (f) => import(`${dir}/src/lib/${f}-results.ts`);
    const { squeezeHistory: v1 } = await get("squeeze"), { squeezeV2History: v2 } = await get("squeeze-v2"), { squeezeV3History: v3 } = await get("squeeze-v3"), { squeezeRebuiltHistory: rb } = await get("squeeze-rebuilt"), { combinedHarness: co } = await get("picks-models"), { bigMoveResults: bm, regimeResults: rg } = await get("model-upgrade");
    const steps = Object.fromEntries(["v2", "v3", "rebuilt", "combined", "moves"].map((s) => { const a = readFileSync(fits(s), "utf8").trim().split("\n").map(Number); return [s, { fits: a.length, shorter: a.filter((x) => x > 0).length }]; }));
    const prob = (p) => ({ n: p.n, months: p.blocks, mean: p.gain.mean, t: p.gain.t, early: p.early.mean, late: p.late.mean, slope: p.calibration.slope });
    const out = { mode, ranAt: v2.generatedAt, steps,
      v1: v1.pairs.map((p) => ({ arm: p.arm, target: p.target, verdict: p.verdict, gainBase: p.gainBase, gainDtc: p.gainDtc, slope: p.calibration.slope })),
      v2: v2.targets.map((t) => ({ target: t.target, verdict: t.verdict, why: t.why, n: t.predictions, months: t.months, v1: t.gainV1, base: t.gainBase, slope: t.calibration.slope, top20: t.top20.v2, top20All: t.top20.base })),
      v3: { verdict: v3.verdict, n: v3.coverage.stockDates, up: v3.upChance, direction: { pass: v3.direction.pass, auc: v3.direction.auc, gainBase: v3.direction.gainBase, gainV2: v3.direction.gainV2, why: v3.direction.why } },
      rebuilt: { verdict: rb.verdict, why: rb.why, likely: rb.likely, early: rb.early, late: rb.late, placebo: rb.placebo },
      combined: { verdict: co.verdict, why: co.why, vsV2: prob(co.vsV2), vsBase: prob(co.vsBase), placebo: co.placebo.gain, top20: co.top20.precision },
      regime: { verdict: rg.verdict, regimes: rg.regimes },
      moves: { verdict: bm.verdict, why: bm.why, vsVol: prob(bm.vsVol), vsBase: prob(bm.vsBase), placebo: bm.placebo, sides: bm.sides, topTenth: bm.topTenth } };
    writeFileSync(`${WORK}/squeeze-${mode}.json`, JSON.stringify(out, null, 1));
    console.log(JSON.stringify(out, null, 1));
  }
}
