// sentiment6: measures the headline matcher (src/lib/sentiment-core/relevance.ts) on the hand-labelled corpus
// research/sentiment6/corpus.json, for the train two-thirds and the held-out third, pooled and per asset.
//   node --experimental-strip-types scripts/sentiment6-corpus.mjs [--version 1|2] [--rows]
// Pure: reads the corpus file and the rules; no network, no database.
import { readFileSync } from "node:fs";

const args = process.argv.slice(2);
const want = args.includes("--version") ? Number(args[args.indexOf("--version") + 1]) : null;
const { macroEntity, relevanceOf, RELEVANCE_VERSION } = await import("../src/lib/sentiment-core/relevance.ts");
if (want != null && want !== RELEVANCE_VERSION) throw new Error(`the rules in the tree are version ${RELEVANCE_VERSION}, not ${want}`);
const corpus = JSON.parse(readFileSync(new URL("../research/sentiment6/corpus.json", import.meta.url), "utf8"));

export function measure(rows) {
  let tp = 0, fp = 0, fn = 0, tn = 0;
  for (const r of rows) {
    if (r.said && r.about) tp++;
    else if (r.said) fp++;
    else if (r.about) fn++;
    else tn++;
  }
  return { n: rows.length, about: tp + fn, said: tp + fp, tp, fp, fn, tn, precision: tp + fp ? tp / (tp + fp) : null, recall: tp + fn ? tp / (tp + fn) : null };
}

const read = corpus.rows.map((r) => {
  const e = macroEntity(r.asset);
  const rel = e ? relevanceOf(r.title, "", e) : { level: "unrelated", why: "no profile" };
  return { ...r, said: rel.level === "about", level: rel.level, levelWhy: rel.why };
});
const f = (x) => (x == null ? "  -  " : x.toFixed(3));
const line = (name, m) => `${name.padEnd(22)} n ${String(m.n).padStart(3)}  about ${String(m.about).padStart(3)}  said ${String(m.said).padStart(3)}  precision ${f(m.precision)}  recall ${f(m.recall)}  (fp ${m.fp}, fn ${m.fn})`;
console.log(`relevance rules v${RELEVANCE_VERSION} on ${read.length} labelled headlines`);
for (const split of ["train", "holdout", "all"]) {
  const rows = split === "all" ? read : read.filter((r) => r.split === split);
  console.log(`\n== ${split}`);
  console.log(line("pooled", measure(rows)));
  for (const cls of ["commodity", "fx"]) console.log(line(`  ${cls}`, measure(rows.filter((r) => r.cls === cls))));
  const assets = [...new Set(rows.map((r) => r.asset))].sort();
  for (const a of assets) {
    const m = measure(rows.filter((r) => r.asset === a));
    if (m.n >= 5) console.log(line(`  ${a}`, m));
  }
}
if (args.includes("--rows")) {
  console.log("\n== disagreements (train only)");
  for (const r of read.filter((x) => x.split === "train" && x.said !== x.about)) console.log(`${r.n} ${r.asset} label ${r.about ? "A" : "N"} said ${r.level}: ${r.title.slice(0, 120)} | ${r.levelWhy}`);
}
