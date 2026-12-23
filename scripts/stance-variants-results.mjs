// weak2 (W2): turns the kept answer of a bets14 stance variant into src/lib/weak2/stance-variants-results.ts, with the
// whole-register correction applied, the bets14-results.mjs pattern. No network: committed files and the saved answer.
//
//   node --experimental-strip-types scripts/stance-variants-results.mjs fast  answer.json   (kv weak1-fast-entry-history)
//   node --experimental-strip-types scripts/stance-variants-results.mjs maker answer.json   (kv weak2-maker-entry-history)
//
// answer.json: the route's whole answer (`curl … | jq .` ) or its .answer. Each history is written once and never
// re-written. The correction is Benjamini-Hochberg at q = 0.05 over the whole register as 2026-12-22-ratings5-edge-family
// defines it (src/lib/ratings5/edge.ts wholeRegisterFamily over scripts/bets14-results.mjs's cells: the edge ledger's
// cells and one p = 1 cell for every other entry tried), this entry's two cells added. The Kalshi cell is primary.
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const OUT = `${ROOT}src/lib/weak2/stance-variants-results.ts`;
export const VARIANTS = {
  fast: { id: "2026-12-23-weak1-stance-fast-entry-history", exportName: "weak1FastHistory", primary: "K1h", key: "kv weak1-fast-entry-history", what: "entered at the first tick within 60 minutes, as a taker" },
  maker: { id: "2026-12-23-weak2-stance-maker-entry-history", exportName: "weak2MakerHistory", primary: "KM", key: "kv weak2-maker-entry-history", what: "bought with a resting order at the first tick within 60 minutes, filled from the stored tape" },
};
const Q = 0.05;

/** The final word of one cell from its registered bar and its corrected p (bets14-results.mjs wordOf). */
export function wordOf(cell, adjusted) {
  if (cell.before === "meets the bar before the correction") return adjusted != null && adjusted <= Q ? "passed" : "did not pass";
  return cell.before;
}

/** The results object for one kept answer; `family(ownPs)` gives { m, adjusted } for this entry's cells. Pure. */
export function resultOf(kind, answer, family) {
  const v = VARIANTS[kind];
  if (answer?.registerId !== v.id || !Array.isArray(answer?.scored?.cells)) throw new Error(`not the kept ${kind} history answer`);
  const cells = answer.scored.cells;
  const own = cells.map((c) => (c.before === "meets the bar before the correction" || c.before === "did not pass" ? c.p ?? 1 : 1));
  const fam = family(own);
  const out = cells.map((c, i) => ({ ...c, bhAdjusted: Math.round(fam.adjusted[i] * 1e4) / 1e4, verdict: wordOf(c, fam.adjusted[i]) }));
  const k = out.find((c) => c.cell === v.primary);
  const fmt = (c) => `${c.cell === v.primary ? "Kalshi" : "Polymarket"}: ${c.meanCents == null ? "no trades" : `${c.meanCents > 0 ? "+" : ""}${c.meanCents.toFixed(2)}¢ a contract after costs`} (${c.units} trades, ${c.events} events${c.posted != null ? `, ${c.posted} orders posted, fill share ${c.fillShare ?? "–"}` : ""}, clustered t ${c.t == null ? "–" : c.t.toFixed(2)}, placebo ${c.placebo.reach} of ${c.placebo.draws}, corrected p ${c.bhAdjusted}): ${c.verdict}${c.reasons?.length ? ` (${c.reasons.join("; ")})` : ""}`;
  return {
    registerId: v.id,
    status: "scored",
    verdict: k ? k.verdict : "too few to tell",
    headline: `Scored once on ${String(answer.scoredAt).slice(0, 10)} on the stored history: bets14's stance trade ${v.what}. ${out.map(fmt).join(". ")}. Expected: too few to tell or no edge after costs.`,
    family: { m: fam.m, q: Q },
    cells: out,
    units: answer.scored.units,
    dropped: answer.scored.dropped,
    source: v.key,
    at: answer.scoredAt,
  };
}

/**
 * The ledger row of one variant, wired to the results file once it is written (until then the row stays `file: null`,
 * the ledger's rule: a named file must hold the export). Pure text in, text out; refuses a row that is not the
 * registration's one-line form, so a hand edit is never overwritten.
 */
export function wireLedger(text, kind) {
  const v = VARIANTS[kind];
  const start = text.indexOf(`  "${v.id}": { file: null, exportName: null, fields: [], name: `);
  if (start < 0) throw new Error(`the ledger row of ${v.id} is not in its registered one-line form`);
  const end = text.indexOf("\n", start) + 1;
  const line = text.slice(start, end);
  const name = /name: ("(?:[^"\\]|\\.)*")/.exec(line)?.[1];
  const said = /said: ("(?:[^"\\]|\\.)*") \}\) \},\n$/.exec(line)?.[1];
  if (!name || !said) throw new Error(`the ledger row of ${v.id} has no name or said`);
  const row = [
    `  "${v.id}": {`,
    `    // The results file is written by scripts/stance-variants-results.mjs from the job's kept answer (${v.key}), whole-register BH applied (weak2).`,
    `    file: "src/lib/weak2/stance-variants-results.ts",`,
    `    exportName: "${v.exportName}",`,
    `    fields: ["registerId", "status", "verdict", "headline"],`,
    `    name: ${name},`,
    `    read: async (): Promise<Outcome> => {`,
    `      const h = (await import("./weak2/stance-variants-results.ts")).${v.exportName};`,
    `      if (!h) return { registerId: "${v.id}", verdict: "not yet run" as const, said: ${said} };`,
    `      const words = ["passed", "did not pass", "too few to tell", "void"];`,
    "      if (h.registerId !== \"" + v.id + "\" || !words.includes(h.verdict)) throw new Error(`stance variant verdict \"${String(h.verdict)}\" is not one of the script's words`);",
    `      return { registerId: h.registerId, verdict: h.verdict as "passed" | "did not pass" | "too few to tell" | "void", said: String(h.headline) };`,
    `    },`,
    `  },`,
  ].join("\n");
  return text.slice(0, start) + row + "\n" + text.slice(end);
}

/** results-files.ts with the variants' file listed (once). */
export function listResultsFile(text) {
  const line = `  "src/lib/weak2/stance-variants-results.ts": () => import("./weak2/stance-variants-results.ts"),\n`;
  if (text.includes(line)) return text;
  const at = text.indexOf("export const RESULTS_FILES");
  const brace = text.indexOf("{\n", at) + 2;
  if (at < 0 || brace < 2) throw new Error("results-files.ts has no RESULTS_FILES map");
  return text.slice(0, brace) + line + text.slice(brace);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const [kind, file] = process.argv.slice(2);
  if (!VARIANTS[kind] || !file) throw new Error("usage: stance-variants-results.mjs fast|maker <answer.json>");
  const raw = JSON.parse(readFileSync(file, "utf8"));
  const answer = raw?.answer ?? raw;
  const R = await import(`${ROOT}src/lib/ratings5/edge.ts`);
  // The whole-register cells exactly as bets14-results.mjs reads them (its m6Cells is not exported: the same reading).
  const entries = JSON.parse(readFileSync(`${ROOT}research/register.json`, "utf8")).entries.filter((e) => e && typeof e.id === "string");
  const { verdictFor } = await import(`${ROOT}src/lib/test-ledger.ts`);
  const edgeCells = await (await import("./edge-ledger.mjs")).family();
  const inEdge = new Set(edgeCells.map((c) => c.registerId));
  const NOT_TRIED = new Set(["withdrawn", "void", "descriptive record"]);
  const m6 = edgeCells.map((c) => ({ registerId: c.registerId, p: c.p }));
  for (const e of entries) {
    if (e.id === VARIANTS[kind].id || e.id === "2026-12-14-m6-register-wide-fdr" || inEdge.has(e.id)) continue;
    let w = "see results file";
    try {
      w = (await verdictFor(e.id, entries)).verdict;
    } catch {
      /* counted as tried */
    }
    if (!NOT_TRIED.has(w)) m6.push({ registerId: e.id, p: 1 });
  }
  const res = resultOf(kind, answer, (own) => R.wholeRegisterFamily(m6, own.map((p, i) => ({ label: String(i), p }))));
  const now = await import(`${OUT}?t=${Date.now()}`);
  if (now[VARIANTS[kind].exportName]) throw new Error(`the ${kind} history is already written: it is scored once and never re-written`);
  const keep = { ...Object.fromEntries(Object.values(VARIANTS).map((x) => [x.exportName, now[x.exportName] ?? null])), [VARIANTS[kind].exportName]: res };
  const head = readFileSync(OUT, "utf8").split("\n").filter((l) => l.startsWith("//")).join("\n");
  writeFileSync(OUT, `${head}\n${Object.entries(keep).map(([k, v]) => `export const ${k}: Record<string, any> | null = ${JSON.stringify(v, null, 1)};`).join("\n")}\n`);
  const LEDGER = `${ROOT}src/lib/test-ledger.ts`;
  writeFileSync(LEDGER, wireLedger(readFileSync(LEDGER, "utf8"), kind));
  const FILES = `${ROOT}src/lib/results-files.ts`;
  writeFileSync(FILES, listResultsFile(readFileSync(FILES, "utf8")));
  console.log(`${kind}: ${res.verdict} (m = ${res.family.m}); wrote ${OUT.slice(ROOT.length)}, its ledger row and its results-files line`);
}
