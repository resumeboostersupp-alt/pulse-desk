// The labelled asset-stance set as model input (sentiment4 stage c; registered as 2026-12-14-sentiment4-asset-stance-model).
// The 409 pairs of data/fixtures/sentiment3-pairs.json labelled "about", each with the rule reader's stance, its label,
// its fixed split and the two NLI hypotheses about the named asset.
//   node --experimental-strip-types scripts/sentiment4-asset-pairs.mjs OUT.json
import { readFileSync, writeFileSync } from "node:fs";
import { stanceOf } from "../src/lib/sentiment-core/stance.ts";

export function hypotheses(cls, name) {
  return cls === "equity" || cls === "crypto" ? [`This is good news for ${name}.`, `This is bad news for ${name}.`] : [`The price of ${name} will rise.`, `The price of ${name} will fall.`];
}
const short = (name) => String(name).replace(/[\s,]+(?:Inc|Corp|Corporation|Ltd|plc|Holdings|Group|Co)\.?$/i, "").trim();

if (import.meta.url === `file://${process.argv[1]}`) {
  const f = JSON.parse(readFileSync(new URL("../data/fixtures/sentiment3-pairs.json", import.meta.url), "utf8"));
  const pairs = f.pairs
    .filter((p) => p.relevance === "about" && p.stance)
    .map((p) => {
      const [pro, con] = hypotheses(p.cls, short(p.name));
      return { k: p.id, split: p.split, cls: p.cls, truth: p.stance, rules: stanceOf(p.cls, p.title, p.snippet).stance, premise: p.title, pro, con };
    });
  writeFileSync(process.argv[2] ?? "sentiment4-asset-pairs.json", JSON.stringify({ pairs }));
  const by = (s) => pairs.filter((p) => p.split === s).length;
  console.log(`${pairs.length} pairs: dev ${by("dev")}, holdout ${by("holdout")}, fresh ${by("fresh")}`);
}
