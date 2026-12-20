// media7 scorer check (register 2026-12-20-media7-scorer-v4). Committed before its one run.
//   node --experimental-strip-types scripts/media7-scorer.mjs OUT.json
// Reads data/fixtures/media7-pairs.json (TEST, labelled before any reader ran) and the two DEV files; scores rule
// reader v3 (R) and rule reader v4 (V4) on the headline only. Asks no host; writes only OUT.json.
import { readFileSync, writeFileSync } from "node:fs";
import { stanceOf } from "../src/lib/sentiment-core/index.ts";
import { stanceOfV4 } from "../src/lib/media7/stance-v4.ts";
import { mcnemar, score } from "./media6-eval.mjs";

export const REGISTER_ID = "2026-12-20-media7-scorer-v4";
const root = new URL("../", import.meta.url);
const read = (p) => JSON.parse(readFileSync(new URL(p, root), "utf8"));
const cls = (c) => (["equity", "crypto", "commodity", "index", "fx", "rates"].includes(c) ? c : "equity");

function run(pairs) {
  const truth = pairs.map((p) => p.y);
  const r = pairs.map((p) => stanceOf(cls(p.cls), p.title, p.snip).stance);
  const v = pairs.map((p) => stanceOfV4(cls(p.cls), p.title, p.snip).stance);
  const confusion = (pred) => {
    const m = {};
    truth.forEach((t, i) => (m[`${t}->${pred[i]}`] = (m[`${t}->${pred[i]}`] ?? 0) + 1));
    return m;
  };
  const byClass = {};
  for (const c of [...new Set(pairs.map((p) => p.cls))].sort()) {
    const idx = pairs.map((p, i) => (p.cls === c ? i : -1)).filter((i) => i >= 0);
    byClass[c] = { n: idx.length, R: score(idx.map((i) => [truth[i], r[i]])), V4: score(idx.map((i) => [truth[i], v[i]])) };
  }
  return { n: pairs.length, R: score(truth.map((t, i) => [t, r[i]])), V4: score(truth.map((t, i) => [t, v[i]])), mcnemar: mcnemar(truth, v, r), confusion: { R: confusion(r), V4: confusion(v) }, byClass };
}

const test = read("data/fixtures/media7-pairs.json").pairs.filter((p) => p.label !== "not about").map((p) => ({ ...p, y: p.label, snip: null }));
const devM6 = read("data/fixtures/media6-pairs.json").pairs.filter((p) => p.label !== "not about").map((p) => ({ ...p, y: p.label, snip: null }));
const devS3 = read("data/fixtures/sentiment3-pairs.json").pairs.filter((p) => p.relevance === "about" && p.stance).map((p) => ({ ...p, y: p.stance, snip: p.snippet ?? null }));
const T = run(test);
const n = T.n;
const need = Math.round((T.R.macroF1 + 0.03) * 1e4) / 1e4;
const wwCap = T.R.wrongWay + Math.ceil(0.01 * n);
const passed = n >= 200 && T.V4.macroF1 >= need && T.V4.wrongWay <= wwCap;
const result = {
  registerId: REGISTER_ID,
  ranAt: new Date().toISOString(),
  verdict: n < 200 ? "too few to tell" : passed ? "passed" : "did not pass",
  rule: { minN: 200, macroF1Needed: need, wrongWayCap: wwCap },
  test: T,
  dev: { media6: run(devM6), sentiment3: run(devS3) },
  labelsPerClass: Object.fromEntries([...new Set(test.map((p) => p.cls))].sort().map((c) => [c, Object.fromEntries(["positive", "negative", "neutral"].map((l) => [l, test.filter((p) => p.cls === c && p.y === l).length]))])),
};
writeFileSync(process.argv[2] ?? "media7-scorer.json", JSON.stringify(result, null, 1));
console.log(`${result.verdict}: N ${n}; R macro-F1 ${T.R.macroF1} wrong-way ${T.R.wrongWay}; V4 macro-F1 ${T.V4.macroF1} (needed ${need}) wrong-way ${T.V4.wrongWay} (cap ${wwCap}); McNemar p ${T.mcnemar.p}`);
