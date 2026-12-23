// outside3: the single registered measurement of the cross-venue matchers on the corpus's held-out third (registers
// 2026-12-22-outside2-matcher-corpus, -outside3-corpus-as-drawn, -outside3-v3-measure), from the corpus answer and the
// labels, both kept outside the repository until the labels are committed as research/outside3/corpus-labels.json.
//   node --experimental-strip-types scripts/outside3-corpus.mjs <corpus.json> <labels.json> [<labels.json> ...]
// Prints, per matcher and third: labelled pairs, true pairs, false pairs, misses, precision, recall (also weighted to the
// candidate population by stratum); version 2 as stored and version 3 (crowd only); and the reported-not-judged counts.
import { readFileSync } from "node:fs";

const [corpusPath, ...labelPaths] = process.argv.slice(2);
if (!corpusPath || !labelPaths.length) throw new Error("usage: outside3-corpus.mjs <corpus.json> <labels.json>...");
const C = await import("../src/lib/outside2/corpus.ts");
const V = await import("../src/lib/outside3/corpus-v3.ts");
const corpus = JSON.parse(readFileSync(corpusPath, "utf8"));
const rows = labelPaths.flatMap((p) => { const j = JSON.parse(readFileSync(p, "utf8")); return Array.isArray(j) ? j : j.labels; }); // research/outside3/corpus-labels.json, or the label lists
const labels = new Map(rows.map((x) => [x.pairId, x.label]));
const out = { labelledInAll: labels.size, byLabel: {}, thirds: {} };
for (const r of rows) out.byLabel[`${r.kind} ${r.label}`] = (out.byLabel[`${r.kind} ${r.label}`] ?? 0) + 1;
for (const which of ["0", "working"]) {
  const pick = (p) => (which === "0" ? p.third === 0 : p.third !== 0);
  const t = {};
  for (const kind of ["crowd", "exchange"]) {
    const pairs = corpus.pairs.filter((p) => p.kind === kind && pick(p));
    const v2 = C.measure(pairs, labels, corpus.byKind[kind]);
    const v3 = kind === "crowd" ? C.measure(pairs, labels, corpus.byKind[kind], (p) => V.v3Says(p) === "same") : null;
    // Reported, not judged: false pairs whose paired outcome is not among the outcomes the labelling file showed.
    const fp = pairs.filter((p) => p.matcher.relation === "same" && labels.has(p.pairId) && labels.get(p.pairId) !== "same");
    const unseen = fp.filter((p) => p.matcher.paired.some((x) => !p.ours.outcomes.includes(x.ours))).length;
    const misses = pairs.filter((p) => p.matcher.relation !== "same" && labels.get(p.pairId) === "same");
    const yearOnly = misses.filter((p) => {
      const ya = new Set(String(p.ours.title).match(/\b20\d\d\b/g) ?? []);
      const yb = new Set(String(p.theirs.question).match(/\b20\d\d\b/g) ?? []);
      return [...ya].some((y) => !yb.has(y)) || [...yb].some((y) => !ya.has(y));
    }).length;
    const drawn = { same: 0, proxy: 0, rest: 0 };
    for (const p of pairs) drawn[p.stratum]++;
    t[kind] = { pairs: pairs.length, drawn, v2, v3, falsePairsOnUnshownOutcome: unseen, missesByStratum: Object.fromEntries(["same", "proxy", "rest"].map((s) => [s, misses.filter((p) => p.stratum === s).length])), missesWithAYearOnOneSide: yearOnly, missList: misses.map((p) => `${p.ours.title} || ${p.theirs.question}`), falseList: fp.map((p) => `${p.ours.title} || ${p.theirs.question}`) };
  }
  out.thirds[which === "0" ? "0 (held out)" : "1 and 2 (working)"] = t;
}
const h = out.thirds["0 (held out)"].crowd;
const a = h.v2;
const b = h.v3;
out.v3Adopted = b.labelled >= 0 && labels.size >= 300 && b.precision != null && b.precision >= 0.95 && b.falsePairs <= a.falsePairs && b.truePairs >= a.truePairs + 1;
out.rule = "version 3 replaces version 2 only if on third 0 its precision is at least 0.95, it has no more false pairs than version 2, at least as many true pairs and at least one more; at least 300 labelled pairs in all";
console.log(JSON.stringify(out, null, 1));
