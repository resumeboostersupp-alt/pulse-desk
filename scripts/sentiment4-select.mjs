// The registered choice of the stance model's configuration (2026-12-14-sentiment4-bet-stance-model): chosen on the DEV
// half only, by macro-F1 over yes / no / neutral; ties by dev accuracy, then the smaller model (GRID.sizeOrder). Only a
// model whose card names an allowed licence (GRID.licences) may be chosen. The chosen configuration is then scored on
// the holdout half, and the pass bars of the entry are applied to it. Every candidate's figures are reported.
//   node --experimental-strip-types scripts/sentiment4-select.mjs PAIRS.json PROBS.json OUT.json
import { readFileSync, writeFileSync, appendFileSync } from "node:fs";
import { decide, GRID } from "../src/lib/sentiment4/model-config.ts";

const [pairsPath, probsPath, outPath] = process.argv.slice(2);
const { pairs } = JSON.parse(readFileSync(pairsPath, "utf8"));
const { models } = JSON.parse(readFileSync(probsPath, "utf8"));
const CLASSES = ["yes", "no", "neutral"];

export function score(rows) {
  const by = Object.fromEntries(CLASSES.map((c) => [c, { n: 0, called: 0, right: 0 }]));
  let right = 0;
  for (const { truth, said } of rows) {
    by[truth].n++;
    by[said].called++;
    if (truth === said) {
      right++;
      by[truth].right++;
    }
  }
  const r3 = (x) => Math.round(x * 1000) / 1000;
  const cls = Object.fromEntries(CLASSES.map((c) => {
    const b = by[c];
    const precision = b.called ? b.right / b.called : null;
    const recall = b.n ? b.right / b.n : null;
    const f1 = precision && recall ? (2 * precision * recall) / (precision + recall) : 0;
    return [c, { n: b.n, called: b.called, right: b.right, precision: precision == null ? null : r3(precision), recall: recall == null ? null : r3(recall), f1: r3(f1) }];
  }));
  return { pairs: rows.length, accuracy: r3(right / rows.length), macroF1: r3(CLASSES.reduce((s, c) => s + cls[c].f1, 0) / 3), ...cls };
}

const said = (m, d, p) => (p.pro && m.rows[p.k] ? decide(m.rows[p.k], d, p.rules) : d.mode === "rules-first" ? p.rules : "neutral");
const on = (split, f) => score(pairs.filter((p) => p.split === split).map((p) => ({ truth: p.truth, said: f(p) })));

const rulesDev = on("dev", (p) => p.rules);
const rulesHold = on("holdout", (p) => p.rules);
const candidates = [];
for (const m of models) {
  const allowed = GRID.licences.includes(String(m.license ?? "").toLowerCase());
  for (const mode of GRID.modes) for (const tau of GRID.tau) for (const margin of GRID.margin) {
    const d = { mode, tau, margin };
    candidates.push({ model: m.id, revision: m.revision, license: m.license, allowed, decision: d, dev: on("dev", (p) => said(m, d, p)) });
  }
}
const size = (id) => GRID.sizeOrder.indexOf(id);
const ranked = candidates.filter((c) => c.allowed).sort((a, b) => b.dev.macroF1 - a.dev.macroF1 || b.dev.accuracy - a.dev.accuracy || size(a.model) - size(b.model));
const chosen = ranked[0] ?? null;
const holdout = chosen ? on("holdout", (p) => said(models.find((m) => m.id === chosen.model), chosen.decision, p)) : null;
const bars = holdout ? { accuracy: holdout.accuracy >= 0.9, yesPrecision: (holdout.yes.precision ?? 0) >= 0.8, noPrecision: (holdout.no.precision ?? 0) >= 0.8 } : null;
const bestPerModel = models.map((m) => {
  const best = candidates.filter((c) => c.model === m.id).sort((a, b) => b.dev.macroF1 - a.dev.macroF1 || b.dev.accuracy - a.dev.accuracy)[0];
  return { model: m.id, revision: m.revision, license: m.license, allowed: best.allowed, seconds: m.seconds, pairsPerSecond: m.pairsPerSecond, threads: m.threads, decision: best.decision, dev: best.dev, holdout: on("holdout", (p) => said(m, best.decision, p)) };
});
const misses = chosen ? pairs.filter((p) => p.split === "holdout").map((p) => ({ p, s: said(models.find((m) => m.id === chosen.model), chosen.decision, p) })).filter(({ p, s }) => s !== p.truth).map(({ p, s }) => ({ question: p.question, outcome: p.outcome, headline: p.premise, truth: p.truth, said: s, rules: p.rules })) : [];
const out = { registerId: "2026-12-14-sentiment4-bet-stance-model", at: new Date().toISOString(), rules: { dev: rulesDev, holdout: rulesHold }, chosen: chosen && { model: chosen.model, revision: chosen.revision, license: chosen.license, decision: chosen.decision, dev: chosen.dev, holdout }, holdoutBars: bars, holdoutPassed: bars ? Object.values(bars).every(Boolean) : false, note: "The entry passes only if held-out-2 (300 fresh labelled live pairs) also clears the bars.", bestPerModel, misses };
writeFileSync(outPath, JSON.stringify(out, null, 1));
const line = (name, s) => `| ${name} | ${s.accuracy} | ${s.macroF1} | ${s.yes.precision ?? "-"} / ${s.yes.recall ?? "-"} | ${s.no.precision ?? "-"} / ${s.no.recall ?? "-"} |`;
const md = [
  "# sentiment4 stance check (dev choice, holdout once)",
  "",
  "| reader | accuracy | macro-F1 | yes P / R | no P / R |",
  "|---|---|---|---|---|",
  line("rules v1, dev", rulesDev),
  line("rules v1, holdout", rulesHold),
  ...bestPerModel.flatMap((b) => [line(`${b.model} (${b.license}; ${JSON.stringify(b.decision)}), dev`, b.dev), line(`same, holdout`, b.holdout)]),
  "",
  chosen ? `Chosen on dev: ${chosen.model} ${JSON.stringify(chosen.decision)}. Holdout: accuracy ${holdout.accuracy}, yes precision ${holdout.yes.precision}, no precision ${holdout.no.precision}; holdout bars ${out.holdoutPassed ? "met" : "NOT met"}.` : "No candidate with an allowed licence.",
  ...models.map((m) => `- ${m.id} rev ${String(m.revision).slice(0, 12)}, licence ${m.license}, ${m.seconds} s for ${Object.keys(m.rows).length} pairs (${m.pairsPerSecond}/s, ${m.threads} threads)`),
].join("\n");
console.log(md);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, md + "\n");
