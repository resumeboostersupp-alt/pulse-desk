// algo7: turns a kept look into the row to commit. Reads the saved answer of /api/jobs?mode=algo7-looks, works out the
// whole-register bar for the look's own p among every other tried cell, and prints the row for SEQUENTIAL_LOOKS
// (src/lib/bp7/sequential-looks.ts) with the verdict it gives. It writes nothing and asks no host.
//
//   node --experimental-strip-types scripts/algo7-look.mjs <saved answer.json>
//
// Then: append the row in its own commit, run scripts/m6-register-fdr.mjs, run src/lib/bp7/bp7.test.ts.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

/** The p of every cell of the whole-register family except this entry's own. */
export async function otherCells(id) {
  const entries = JSON.parse(readFileSync(`${ROOT}research/register.json`, "utf8")).entries.filter((e) => e && typeof e.id === "string");
  const { verdictFor } = await import("../src/lib/test-ledger.ts");
  const { sequentialRegisterCells } = await import("../src/lib/bp7/sequential-looks.ts");
  const { compute } = await import("./m6-register-fdr.mjs");
  const { bh, holm, family } = await import("./edge-ledger.mjs");
  const verdicts = new Map();
  for (const e of entries) verdicts.set(e.id, await verdictFor(e.id, entries).then((v) => v.verdict, () => "see results file"));
  const today = new Date().toISOString().slice(0, 10);
  const cells = [];
  // compute() builds the family; the p's are caught on their way into its correction, so the two can never differ.
  compute(entries.filter((e) => e.id !== id), verdicts, (await family()).filter((c) => c.registerId !== id), (ps) => (cells.splice(0, cells.length, ...ps), bh(ps)), holm, sequentialRegisterCells(entries, today).filter((c) => c.registerId !== id));
  return cells.map((p) => p ?? 1);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const saved = JSON.parse(readFileSync(process.argv[2], "utf8"));
  const { finishLook } = await import("../src/lib/algo7/looks.ts");
  const { SEQUENTIAL_LOOKS } = await import("../src/lib/bp7/sequential-looks.ts");
  const entries = JSON.parse(readFileSync(`${ROOT}research/register.json`, "utf8")).entries;
  for (const e of saved.entries) {
    if (!e.look) {
      console.log(`${e.registerId}: no look (${e.gate.why})`);
      continue;
    }
    const f = finishLook(entries.find((x) => x.id === e.registerId), SEQUENTIAL_LOOKS[e.registerId] ?? [], e.look, await otherCells(e.registerId), new Date().toISOString().slice(0, 10));
    console.log(JSON.stringify({ registerId: e.registerId, append: f.look, boundary: f.boundary, stagewiseP: f.stagewiseP, wholeRegisterP: f.registerP, verdict: f.outcome.verdict, said: f.outcome.said }, null, 1));
  }
}
