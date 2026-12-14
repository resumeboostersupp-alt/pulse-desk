// The labelled stance set as model input (sentiment4; registered as 2026-12-14-sentiment4-bet-stance-model). For each
// hand-labelled (headline, outcome) pair of data/fixtures/betsmedia-stance.json: the two claim sentences
// (src/lib/sentiment4/claim.ts), the rule reader's stance, the label and the split fixed in 2026-12. Pairs whose outcome
// makes no claim are kept with pro = con = null: they are neutral by rule and count in every score.
//   node --experimental-strip-types scripts/sentiment4-pairs.mjs OUT.json
import { readFileSync, writeFileSync } from "node:fs";
import { claimOf } from "../src/lib/sentiment4/claim.ts";
import { stanceOf } from "../src/lib/bet-media/stance.ts";

const f = JSON.parse(readFileSync(new URL("../data/fixtures/betsmedia-stance.json", import.meta.url), "utf8"));
const pairs = [];
f.pairs.forEach((p, i) => {
  const e = f.events[p.e];
  const t = e.outcomes.find((o) => o.id === p.target);
  if (!t) return;
  const c = claimOf(e, t);
  pairs.push({ k: `p${i}`, split: p.split, truth: p.stance, rules: stanceOf(e, t, p.headline).stance, premise: p.headline, pro: c?.pro ?? null, con: c?.con ?? null, frame: c?.frame ?? null, question: e.title, outcome: t.label });
});
writeFileSync(process.argv[2] ?? "sentiment4-pairs.json", JSON.stringify({ pairs }));
console.log(`${pairs.length} pairs (${pairs.filter((p) => p.pro).length} with a claim; dev ${pairs.filter((p) => p.split === "dev").length}, holdout ${pairs.filter((p) => p.split === "holdout").length})`);
