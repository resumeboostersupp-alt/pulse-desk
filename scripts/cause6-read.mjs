// cause6: a sheet of trial records to read, drawn by lot from first postings that belong to a company we hold and carry a
// p-value for a main goal. The first 300 to learn from, the next 150 kept back. No price is opened and no request is made.
//   node --experimental-strip-types scripts/cause6-read.mjs <registers dir> <events.json> <sheet out> learn|kept
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { lots } from "../src/lib/buytest/worlds.ts";
export const READ_SEED = 20261232, LEARN = 300, KEPT = 150;
export function studies(raw) { const m = new Map(); for (const f of readdirSync(raw).filter((x) => /^ct\d-\d+\.json$/.test(x)).sort()) for (const s of JSON.parse(readFileSync(`${raw}/${f}`, "utf8")).studies) m.set(s.protocolSection.identificationModule.nctId, s); return m; }
export const mainGoals = (s) => (s?.resultsSection?.outcomeMeasuresModule?.outcomeMeasures ?? []).filter((o) => o.type === "PRIMARY");
export const withP = (s) => mainGoals(s).some((o) => (o.analyses ?? []).some((a) => a.pValue));
export function drawn(raw, events) {
  const all = studies(raw), ids = [...new Set(JSON.parse(readFileSync(events, "utf8")).found.filter((f) => f.kind === "results-posted").map((f) => f.id))].filter((n) => withP(all.get(n))).sort(), l = lots(READ_SEED), out = [];
  while (out.length < LEARN + KEPT && ids.length) out.push(ids.splice(Math.floor(l.u() * ids.length), 1)[0]);
  return { all, learn: out.slice(0, LEARN), kept: out.slice(LEARN) };
}
if (process.argv[1]?.endsWith("cause6-read.mjs")) {
  const [raw, events, out, which] = process.argv.slice(2), d = drawn(raw, events), cut = (x, n) => String(x ?? "").replace(/\s+/g, " ").slice(0, n);
  const line = (n) => { const s = d.all.get(n), g = mainGoals(s); return `${n} ${cut(s.protocolSection.identificationModule.briefTitle, 90)}\n${g.slice(0, 4).map((o) => ` - ${cut(o.title, 100)}: ${(o.analyses ?? []).slice(0, 5).map((a) => `${a.pValue ? `p${a.pValue}` : "no p"}${/NON_INF/.test(a.nonInferiorityType ?? "") ? " NI" : /EQUIV/.test(a.nonInferiorityType ?? "") ? " EQ" : ""}${a.groupDescription ? ` (${cut(a.groupDescription, 60)})` : ""}`).join("; ") || "none"}${(o.analyses?.length ?? 0) > 5 ? ` +${o.analyses.length - 5}` : ""}`).join("\n")}${g.length > 4 ? `\n - and ${g.length - 4} more goals` : ""}`; };
  writeFileSync(out, `${d[which].map((n, i) => `#${i + 1} ${line(n)}`).join("\n")}\n`);
}
