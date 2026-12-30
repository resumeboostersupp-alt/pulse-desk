// cause6: the rule for trial results against the labels of an AI reader.
//   node --experimental-strip-types scripts/cause6-judge.mjs <registers dir> <labels.json> [<result.json>]
import { readFileSync, writeFileSync } from "node:fs";
import { studies, mainGoals } from "./cause6-read.mjs";
import { resultOf } from "../src/lib/cause/trial-result.ts";
import { fileURLToPath } from "node:url";
export function judge(all, read) {
  const table = {}, wrong = [];
  for (const [id, label] of Object.entries(read)) { const s = all.get(id), r = resultOf(mainGoals(s), s.protocolSection.designModule?.studyType); (table[r] ??= {})[label] = (table[r][label] ?? 0) + 1; if (r !== label) wrong.push([id, r, label]); }
  const n = (r, l) => table[r]?.[l] ?? 0, sum = (r) => Object.values(table[r] ?? {}).reduce((a, b) => a + b, 0), told = Object.values(read).filter((l) => l === "met" || l === "missed").length;
  const out = { table, metRight: n("met", "met") / sum("met"), missedRight: n("missed", "missed") / sum("missed"), called: (n("met", "met") + n("met", "missed") + n("missed", "met") + n("missed", "missed")) / told };
  return { ...out, passes: out.metRight >= 0.9 && out.missedRight >= 0.9 && out.called >= 0.6, wrong };
}
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const [raw, labels, out] = process.argv.slice(2), { read } = JSON.parse(readFileSync(labels, "utf8")), r = judge(studies(raw), read);
  if (out) writeFileSync(out, `${JSON.stringify(r, null, 1)}\n`);
  console.log(JSON.stringify({ ...r, wrong: undefined }), "\n" + r.wrong.map((w) => w.join(" ")).join("\n"));
}
