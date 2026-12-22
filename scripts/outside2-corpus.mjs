// outside2 item 5 (register 2026-12-22-outside2-matcher-corpus): the labelling file and the measurement, from the answer
// of /api/jobs?outside2=corpus saved OUTSIDE the repository.
//   node --experimental-strip-types scripts/outside2-corpus.mjs blind <corpus.json> <labels.json>
//       writes a labels file with every pair's two wordings, closes, outcomes and answers, and "label": null to fill in
//       with same, proxy or different (never the matcher's verdict or the stratum);
//   node --experimental-strip-types scripts/outside2-corpus.mjs measure <corpus.json> <labels.json> <third|working>
//       prints each matcher's false pairs, misses, precision and recall on third 0 (held out) or on thirds 1 and 2.
import { existsSync, readFileSync, writeFileSync } from "node:fs";

const [cmd, corpusPath, labelsPath, which] = process.argv.slice(2);
if (!cmd || !corpusPath || !labelsPath) throw new Error("usage: outside2-corpus.mjs blind|measure <corpus.json> <labels.json> [0|working]");
const C = await import("../src/lib/outside2/corpus.ts");
const corpus = JSON.parse(readFileSync(corpusPath, "utf8"));
if (cmd === "blind") {
  if (existsSync(labelsPath)) throw new Error("the labels file exists: labels are written once and never redrawn");
  writeFileSync(labelsPath, JSON.stringify(corpus.blind.map((p) => ({ ...p, label: null })), null, 1));
  console.log(`${corpus.blind.length} pairs to label`);
} else if (cmd === "measure") {
  const labels = new Map(JSON.parse(readFileSync(labelsPath, "utf8")).filter((x) => x.label).map((x) => [x.pairId, x.label]));
  const pick = (p) => (which === "working" ? p.third !== 0 : p.third === 0);
  const out = {};
  for (const kind of ["crowd", "exchange"]) {
    const pairs = corpus.pairs.filter((p) => p.kind === kind && pick(p));
    out[kind] = C.measure(pairs, labels, corpus.byKind[kind]);
  }
  console.log(JSON.stringify({ third: which === "working" ? "1 and 2" : "0 (held out)", labelledInAll: labels.size, ...out }, null, 1));
} else throw new Error(`unknown command ${cmd}`);
