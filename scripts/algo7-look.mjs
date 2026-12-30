// algo7: turns a kept look into the row to commit. Reads the saved answer of /api/jobs?mode=looks, works out the
// whole-register bar for the look's own p among every other tried cell, and prints the row for SEQUENTIAL_LOOKS
// (src/lib/bp7/sequential-looks.ts) with the verdict it gives. It writes nothing and asks no host.
//
//   node --experimental-strip-types scripts/algo7-look.mjs <saved answer.json>
//
// algo11: the answer of mode=looks holds every look. An entry judged once on a fixed day has no row to append: its verdict
// is printed, and goes into its line of src/lib/test-ledger.ts.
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

/** algo11: the verdicts of the entries judged once on a fixed day. Cells of one entry are corrected with each other too. */
export function onceVerdicts(entries, others, finishOnce) {
  return entries.filter((e) => e.look?.bar).map((e) => {
    const sisters = entries.filter((x) => x !== e && x.registerId === e.registerId);
    const missing = sisters.filter((x) => !x.look).length;
    // An entry judged in several cells is judged when all are read: BH over its own cells, or the register with them in it.
    // algo22: a cell with the entry's own rule is corrected with nothing, so it does not wait for the others.
    if (missing && e.look.bar !== "own") return { registerId: e.registerId, part: e.part, verdict: null, said: `${missing} more of its cells to read first` };
    const near = sisters.map((x) => (x.look.cell.enough && x.look.cell.p != null ? x.look.cell.p : 1));
    const f = finishOnce(e.look.cell, e.look.bar === "register" ? [...near, ...others(e.registerId)] : near);
    return { registerId: e.registerId, ...(e.part ? { part: e.part } : {}), date: e.look.date, rows: e.look.cell.rows, dueDays: e.look.cell.dueDays, meanD: e.look.cell.meanD, t: e.look.cell.t, p: e.look.cell.p, adjustedP: f.adjustedP, over: e.look.bar === "register" ? "the whole register" : e.look.bar === "parts" ? "the entry's own cells" : "the entry's own rule", verdict: f.verdict };
  });
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const saved = JSON.parse(readFileSync(process.argv[2], "utf8"));
  const { finishLook } = await import("../src/lib/algo7/looks.ts");
  const { finishOnce } = await import("../src/lib/algo11/cells.ts");
  const { SEQUENTIAL_LOOKS } = await import("../src/lib/bp7/sequential-looks.ts");
  const entries = JSON.parse(readFileSync(`${ROOT}research/register.json`, "utf8")).entries;
  const once = saved.entries.filter((e) => e.look?.bar);
  const others = new Map();
  for (const e of once) if (e.look.bar === "register" && !others.has(e.registerId)) others.set(e.registerId, await otherCells(e.registerId));
  for (const v of onceVerdicts(saved.entries, (id) => others.get(id) ?? [], finishOnce)) console.log(JSON.stringify(v, null, 1));
  for (const e of saved.entries) {
    if (e.look?.bar) continue;
    if (!e.look) {
      console.log(`${e.registerId}: no look (${e.gate.why})`);
      continue;
    }
    const f = finishLook(entries.find((x) => x.id === e.registerId), SEQUENTIAL_LOOKS[e.registerId] ?? [], e.look, await otherCells(e.registerId), new Date().toISOString().slice(0, 10));
    console.log(JSON.stringify({ registerId: e.registerId, append: f.look, boundary: f.boundary, stagewiseP: f.stagewiseP, wholeRegisterP: f.registerP, verdict: f.outcome.verdict, said: f.outcome.said }, null, 1));
  }
}
