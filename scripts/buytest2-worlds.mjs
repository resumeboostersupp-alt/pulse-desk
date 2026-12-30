// buytest2: the registered check on made-up worlds (2026-12-30-buytest2-bench-check-v2; the first entry ran on seeds 20261230 and rough worlds 1 to 300). No price of any market is read.
//   node --experimental-strip-types scripts/buytest2-worlds.mjs part <sessions> <lead in points, or free> <out.json>    1,000 worlds
//   node --experimental-strip-types scripts/buytest2-worlds.mjs join <research/buytest/round2.json> <part.json ...>     the registered lines
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { callsOf, runBench } from "../src/lib/buytest/bench.ts";
import { buyMarked, markedWorld } from "../src/lib/buytest/worlds.ts";
import { compareRough } from "./buytest2-compare.mjs";

export const ID = "2026-12-30-buytest2-bench-check-v2", RUNS = 1000, SEED = 20280000, ROUGH = 100_001;
export const registered = () => { const e = JSON.parse(readFileSync(new URL("../research/register.json", import.meta.url), "utf8")).entries.find((x) => x.id === ID); if (!e) throw new Error("not registered"); return e; };
const mean = (a) => a.reduce((p, q) => p + q, 0) / a.length;
export function part(sessions, lead, runs = RUNS) {
  const means = [], errors = [], degrees = []; let yes = 0;
  for (let i = 0; i < runs; i++) {
    const m = markedWorld({ seed: SEED + i, sessions, lead: lead === "free" ? 0 : lead / 100, free: lead === "free" }), s = runBench(m.world, callsOf(m.world, buyMarked, m.sessions, m.notes)).whole.spy.after;
    means.push(s.mean); errors.push(s.error); degrees.push(s.degrees);
    if (s.p < 0.05) yes++;
  }
  const c = mean(means);
  return { sessions, lead, runs, yes: yes / runs, meanLeadPoints: 100 * c, spreadOfTheMeanPoints: 100 * Math.sqrt(mean(means.map((x) => (x - c) ** 2))), meanErrorPoints: 100 * mean(errors), degrees: mean(degrees) };
}
/** The entry's lines 1, 2 and 4; line 3 is the test file and line 5 scripts/buytest2-judged.mjs. */
export function lines(parts, stated, agree) {
  const at = (s, l) => { const x = parts.find((p) => p.sessions === s && p.lead === l); if (!x) throw new Error(`missing: ${s} ${l}`); return x; }, spans = [250, 500, 1250];
  return {
    noLead: spans.every((s) => at(s, 0).yes <= 0.065) && at(500, "free").yes <= 0.05,
    found: spans.flatMap((s) => [1, 2, 3].map((l) => ({ sessions: s, lead: l, stated: stated[`${s} sessions`][l], found: at(s, l).yes, holds: at(s, l).yes >= stated[`${s} sessions`][l] - 0.05 }))),
    agree: agree.worlds >= 300 && agree.different === 0,
  };
}
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const [mode, a, b, c] = process.argv.slice(2);
  const e = registered();
  if (mode === "part") { const r = part(Number(a), b === "free" ? b : Number(b)); writeFileSync(c, `${JSON.stringify(r)}\n`); console.log(JSON.stringify(r)); }
  else if (mode === "join") {
    const parts = process.argv.slice(4).map((f) => JSON.parse(readFileSync(f, "utf8"))).sort((p, q) => p.sessions - q.sessions || String(p.lead).localeCompare(String(q.lead))), s = compareRough(300, ROUGH), agree = { ...s, different: s.different.length }, l = lines(parts, e.stated, agree);
    let old = {}; try { old = JSON.parse(readFileSync(a, "utf8")); } catch { /* the first run */ }
    writeFileSync(a, `${JSON.stringify({ ...old, registerId: ID, ranAt: new Date().toISOString(), parts, twoPrograms: agree, lines: l }, null, 1)}\n`);
    console.log(JSON.stringify(l, null, 1), s.different.slice(0, 10).join("\n"));
  } else { console.error("usage: buytest2-worlds.mjs part <sessions> <lead|free> <out.json> | join <out.json> <parts>"); process.exit(2); }
}
