// algo14: the whole-register step, once, for every record whose entry asks for it "as 2026-12-22-ratings5-edge-family
// defines it" (Benjamini-Hochberg over the edge ledger's cells, one p = 1 cell for every other entry tried, and the
// entry's own cells). A scorer on the site cannot take it: it needs the register and every verdict as committed on the
// judging day. So the site says "meets the bar before the correction" and only this step may turn that into a pass.
//
//   node --experimental-strip-types scripts/whole-register.mjs tone answer.json
//       the judged tally of 2026-12-22-sentiment7-live-record (/api/sentiment3?part=live): prints each cell's final word.
//       The stance records (weak1, weak2) go through scripts/stance-variants-results.mjs, which takes the step from here.
//
// No network: committed files and the saved answer. Pure functions first; readers after.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
/** The one word a cell may carry before the step (src/lib/algo14/register-step.ts BEFORE). */
export const BEFORE = "meets the bar before the correction";

/** The final word of one cell. Without a corrected p there is no word for a cell that met its bar: it throws. */
export function wordOf(cell, adjusted, q = 0.05) {
  if (cell.before !== BEFORE) return cell.before;
  if (adjusted == null || !Number.isFinite(adjusted)) throw new Error(`${cell.cell ?? "a cell"} met its bar but the whole-register step was not taken: no pass can be said`);
  return adjusted <= q ? "passed" : "did not pass";
}

/** The p's an entry's own cells bring to the family: a cell with too few rows, or a void one, counts as 1. */
export const ownPs = (cells) => cells.map((c) => (c.before === BEFORE || c.before === "did not pass" ? c.p ?? 1 : 1));

/** Every cell with its corrected p and final word; `family(ps)` gives { m, adjusted } for the entry's own p's. */
export function finalWords(cells, family, q = 0.05) {
  const fam = family(ownPs(cells));
  return { m: fam.m, q, cells: cells.map((c, i) => ({ ...c, bhAdjusted: Math.round(fam.adjusted[i] * 1e4) / 1e4, verdict: wordOf(c, fam.adjusted[i], q) })) };
}

/** The family's other cells on the register as committed: the edge ledger's, and p = 1 for every other entry tried. */
export async function otherCells(ownId) {
  const entries = JSON.parse(readFileSync(`${ROOT}research/register.json`, "utf8")).entries.filter((e) => e && typeof e.id === "string");
  const { verdictFor } = await import("../src/lib/test-ledger.ts");
  const edgeCells = (await (await import("./edge-ledger.mjs")).family()).filter((c) => c.registerId !== ownId);
  const inEdge = new Set(edgeCells.map((c) => c.registerId));
  const NOT_TRIED = new Set(["withdrawn", "void", "descriptive record"]);
  const cells = edgeCells.map((c) => ({ registerId: c.registerId, p: c.p }));
  for (const e of entries) {
    if (e.id === ownId || e.id === "2026-12-14-m6-register-wide-fdr" || inEdge.has(e.id)) continue;
    const w = await verdictFor(e.id, entries).then((v) => v.verdict, () => "see results file"); // unreadable: counted as tried
    if (!NOT_TRIED.has(w)) cells.push({ registerId: e.id, p: 1 });
  }
  return cells;
}

/** `family` for finalWords, on the register as committed now. */
export async function registerFamily(ownId) {
  const others = await otherCells(ownId);
  const { wholeRegisterFamily } = await import("../src/lib/ratings5/edge.ts");
  return (own) => wholeRegisterFamily(others, own.map((p, i) => ({ label: String(i), p })));
}

export const TONE = { id: "2026-12-22-sentiment7-live-record", primary: "L5(equity)", q: 0.1 };
/**
 * The news-tone record's words from its judged tally. Its entry counts the primary cell in the family (q = 0.10); each
 * other class is held to the same step alone in the primary's place, the stricter reading of "judged on the same rule".
 */
export function toneWords(tally, family, tailOf) {
  if (tally?.status !== "judged" || !Array.isArray(tally.cells)) throw new Error("the news-tone record is not judged yet: nothing to say");
  return tally.cells.filter((c) => !c.shadow).map((c) => {
    const before = c.verdict === "MEETS THE BAR BEFORE THE CORRECTION" ? BEFORE : c.verdict === "FAIL" ? "did not pass" : String(c.verdict).toLowerCase();
    const r = finalWords([{ cell: c.cell, before, p: c.t == null ? null : tailOf(c.t) }], family, TONE.q);
    return { cell: c.cell, primary: c.cell === TONE.primary, sessions: c.sessions, m: r.m, bhAdjusted: r.cells[0].bhAdjusted, verdict: r.cells[0].verdict };
  });
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const [kind, file] = process.argv.slice(2);
  if (kind !== "tone" || !file) throw new Error("usage: whole-register.mjs tone <answer.json>");
  const raw = JSON.parse(readFileSync(file, "utf8"));
  const { pOf } = await import("../src/lib/ratings5/edge.ts");
  console.log(JSON.stringify({ registerId: TONE.id, words: toneWords(raw?.live?.tally ?? raw?.tally ?? raw, await registerFamily(TONE.id), pOf) }, null, 1));
}
