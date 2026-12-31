// tests3-c, register 2026-12-31-tests3c-big-moves-and-squeeze-on-traded-prices: the chance of a big move, the studies of
// its inputs, its closes-only version's history and squeeze-v2, run again as published and with the $1 line and the
// share-price input read on prices as they traded. The site's own scripts in a scratch copy; the changed lines are below.
// Asks nobody; only totals leave it. One step at a time, for a small machine.
//   node research/tests/round3c-moves.mjs <plain|traded> copy | moves | contraction | inputs | closes | squeeze | collect   with
//   TESTS3_PARTS (price store files), TESTS3C_KEPT (the kept cache; only linked, never written), TESTS3C_WORK (scratch)
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { codeCopy, factorFile } from "./round3c-copy.mjs";

/** In both runs: the list of rows, to say who leaves and who joins. */
const LIST = ["scripts/backtest-explosive4.mjs", "  return { rows, formations };", "  if (process.env.TESTS3C_ROWS) writeFileSync(process.env.TESTS3C_ROWS, rows.map((r) => `${r.sym}|${r.day}|${r.y}`).join(\"\\n\"));\n  return { rows, formations };"];
export const EDITS = [
  ["scripts/backtest-squeeze.mjs", "    if (!b || b.close.length < 80) continue;\n", "    if (!b || b.close.length < 80) continue;\n    addFactor(b, f);\n"],
  ["scripts/backtest-squeeze.mjs", "s.b.close[i] >= 1 &&", "s.b.close[i] * (s.b.factor?.[i] ?? 1) >= 1 &&"],
  ["scripts/backtest-squeeze.mjs", `import * as Q from "../src/lib/squeeze.ts";`, `import * as Q from "../src/lib/squeeze.ts";\nimport { addFactor } from "./tests2-factor.mjs";`],
  ["scripts/backtest-explosive4.mjs", "      if (!bar) return;\n", `      if (!bar) return;\n      bar[E.STOCK_FEATURES.indexOf("lnPrice")] = Math.min(9, Math.max(-3, Math.log(b.close[i] * (b.factor?.[i] ?? 1))));\n`],
];
const LINKS = /^(cheap-stocks-yahoo-.*|explosive|squeeze-shortvol|earnings-swing-nasdaq)$/;
const STEPS = { moves: ["scripts/backtest-explosive4.mjs", "stocks"], contraction: ["scripts/explosive-contraction.mjs"], inputs: ["scripts/backtest-m9-explosive4-ablation.mjs", "inputs.json"], closes: ["scripts/explosive-closes-only.mjs"], squeeze: ["scripts/backtest-squeeze-v2.mjs"] };

const [mode, step] = process.argv.slice(2), WORK = process.env.TESTS3C_WORK;
if (/^(plain|traded)$/.test(mode ?? "") && WORK) {
  mkdirSync(WORK, { recursive: true });
  const dir = `${WORK}/moves-${mode}`, factors = factorFile(process.env.TESTS3_PARTS, WORK);
  if (step === "copy") {
    codeCopy(dir, [], process.env.TESTS3C_KEPT, LINKS);
    const { patched } = await import("./round2-traded-band.mjs");
    patched(dir, [LIST, ...(mode === "traded" ? EDITS : [])]);
  } else if (STEPS[step]) {
    const env = { ...process.env, TESTS2_FACTORS: factors, ...(step === "moves" ? { TESTS3C_ROWS: `${WORK}/rows-${mode}.txt` } : {}) }; delete env.PULSE_CACHE; // the copy's own linked cache, never the kept one
    const [file, arg] = STEPS[step];
    execFileSync(process.execPath, ["--max-old-space-size=4000", "--experimental-strip-types", file, ...(arg ? [arg] : [])], { cwd: dir, env, stdio: "inherit" });
  } else if (step === "collect") {
    const get = async (f) => import(`${dir}/src/lib/${f}`), { explosive4Stocks: a } = await get("explosive4-results.ts"), { explosiveContraction: b } = await get("explosive-contraction-results.ts"), { explosiveClosesOnly: c } = await get("explosive-closes-results.ts"), { squeezeV2History: d } = await get("squeeze-v2-results.ts"), inputs = JSON.parse(readFileSync(`${dir}/inputs.json`, "utf8"));
    const slim = (t) => ({ judge: t.judge, arms: t.arms, gainBase: t.gainBase, gainCurrent: t.gainCurrent, gainVol: t.gainVol, slope: t.cal.slope, inLarge: t.cal.inLarge, bars: t.bars, placeboA: t.placeboA });
    const out = { mode, ranAt: a.generatedAt, moves: { verdict: a.verdict, rows: a.groups[0].coverage.rows, big25: slim(a.groups[0].primary), big15: slim(a.groups[0].secondary) },
      contraction: { reproduces: b.reproduces, verdict: b.verdict, ablated: b.ablated, gain: b.brierGain }, inputs: Object.fromEntries(Object.entries(inputs.sets).map(([k, s]) => [k, { reproduces: inputs.reproduces, verdict: s.verdict, ablated: s.ablated, gain: s.brierGain, pAdj: s.pAdj }])),
      closes: { status: c.status, closes: c.history.closes, full: c.history.full, gain: c.history.closesGainOverBase, controls: c.controls }, squeeze: { verdict: d.verdict, coverage: d.coverage, targets: d.targets.map((t) => ({ target: t.target, verdict: t.verdict, why: t.why, predictions: t.predictions, months: t.months, baseRate: t.baseRate, gainV1: t.gainV1, gainBase: t.gainBase, slope: t.calibration.slope, top20: t.top20 })) } };
    writeFileSync(`${WORK}/moves-${mode}.json`, JSON.stringify(out, null, 1));
    console.log(JSON.stringify(out, null, 1));
  }
}
