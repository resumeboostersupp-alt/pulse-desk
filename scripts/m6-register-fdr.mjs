// The whole-register false-discovery count (register 2026-12-14-m6-register-wide-fdr, descriptive; models6 audit F7).
// The edge ledger's family (scripts/edge-ledger.mjs family(), rules E3 unchanged) holds the cells of 13 register entries;
// every other entry that tried an idea is added as one cell at p = 1, so the correction counts every idea tried.
// Nothing changes any entry's own verdict: the corrected word is shown beside it.
//
//   node --experimental-strip-types scripts/m6-register-fdr.mjs        (writes src/lib/m6-register-fdr-results.ts)
//
// No network, no prices: committed files only.
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const ID = "2026-12-14-m6-register-wide-fdr";
const r4 = (x) => (Number.isFinite(x) ? Math.round(x * 1e4) / 1e4 : null);

/** Exact binomial tail P(X >= k), X ~ Bin(n, q). */
export function binomTail(k, n, q) {
  if (k <= 0) return 1;
  let acc = 0;
  let lc = 0;
  for (let i = 0; i <= n; i++) {
    if (i > 0) lc += Math.log(n - i + 1) - Math.log(i);
    if (i >= k) acc += Math.exp(lc + i * Math.log(q) + (n - i) * Math.log(1 - q));
  }
  return Math.min(1, acc);
}

const NOT_TRIED = new Set(["withdrawn", "void", "descriptive record"]);
const JUDGED = new Set(["passed", "passed in part", "did not pass", "too few to tell"]);
const PASSES = new Set(["passed", "passed in part"]);

/** The whole computation, pure given the register's verdicts and the edge family's cells. */
// bp7: seqCells are the sequential entries' stagewise-ordering p (src/lib/bp7/sequential.ts sequentialCells), one per
// entry that reached a final verdict at a registered checkpoint; they count like the edge family's readable cells.
export function compute(entries, verdicts, edgeCells, bh, holm, seqCells = []) {
  const inEdge = new Set([...edgeCells, ...seqCells].map((c) => c.registerId));
  const cells = [...edgeCells, ...seqCells].map((c) => ({ registerId: c.registerId, label: c.label, p: c.p }));
  for (const e of entries) {
    const v = verdicts.get(e.id) ?? "see results file";
    if (NOT_TRIED.has(v) || inEdge.has(e.id) || e.id === ID) continue;
    cells.push({ registerId: e.id, label: "(no readable p)", p: 1 });
  }
  const q = bh(cells.map((c) => c.p));
  const h = holm(cells.map((c) => c.p));
  const fam = cells.map((c, i) => ({ ...c, bh: r4(q[i]), holm: r4(h[i]) }));
  const judged = entries.filter((e) => JUDGED.has(verdicts.get(e.id)));
  const passed = judged.filter((e) => PASSES.has(verdicts.get(e.id)));
  const perEntry = passed.map((e) => {
    const mine = fam.filter((c) => c.registerId === e.id);
    const readable = mine.filter((c) => c.label !== "(no readable p)");
    const best = readable.length ? readable.reduce((a, b) => ((a.bh ?? 1) <= (b.bh ?? 1) ? a : b)) : null;
    const word = best == null ? "no readable p" : best.bh != null && best.bh <= 0.05 ? "survives the whole-register correction" : "does not survive the whole-register correction";
    return { registerId: e.id, raw: verdicts.get(e.id), word, cells: readable.length, bestCell: best ? best.label : null, bestBh: best ? best.bh : null, bestHolm: best ? best.holm : null, bestP: best ? r4(best.p) : null };
  });
  const J = judged.length;
  const P = passed.length;
  return {
    registerId: ID,
    m: fam.length,
    edgeCells: edgeCells.length,
    edgeEntries: inEdge.size,
    addedAtOne: fam.length - edgeCells.length - seqCells.length,
    ...(seqCells.length ? { sequentialCells: seqCells.length } : {}),
    registerEntries: entries.length,
    judged: J,
    passes: P,
    expectedByChance: r4(0.05 * J),
    chanceOfThisMany: r4(binomTail(P, J, 0.05)),
    bhSurvivors: fam.filter((c) => c.bh != null && c.bh <= 0.05).map((c) => ({ registerId: c.registerId, label: c.label, bh: c.bh, holm: c.holm })),
    holmSurvivors: fam.filter((c) => c.holm != null && c.holm <= 0.05).length,
    perEntry,
    noReadableP: perEntry.filter((x) => x.word === "no readable p").map((x) => x.registerId),
  };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  // An entry with no id (an empty record left by a merge) is not an idea tried and is skipped.
  const entries = JSON.parse(readFileSync(`${ROOT}research/register.json`, "utf8")).entries.filter((e) => e && typeof e.id === "string");
  const { verdictFor } = await import(`${ROOT}src/lib/test-ledger.ts`);
  const verdicts = new Map();
  for (const e of entries) {
    try {
      verdicts.set(e.id, (await verdictFor(e.id, entries)).verdict);
    } catch {
      verdicts.set(e.id, "see results file");
    }
  }
  const el = await import(`${ROOT}scripts/edge-ledger.mjs`);
  const edgeCells = await el.family();
  const { sequentialRegisterCells } = await import(`${ROOT}src/lib/bp7/sequential-looks.ts`);
  const seqCells = sequentialRegisterCells(entries, new Date().toISOString().slice(0, 10));
  const out = { ...compute(entries, verdicts, edgeCells, el.bh, el.holm, seqCells), generatedAt: new Date().toISOString().slice(0, 10) };
  const ts = `// Generated by scripts/m6-register-fdr.mjs (register ${ID}). Do not edit by hand.\nexport const m6RegisterFdr = ${JSON.stringify(out, null, 1)} as const;\n`;
  writeFileSync(`${ROOT}src/lib/m6-register-fdr-results.ts`, ts);
  console.log(JSON.stringify({ m: out.m, judged: out.judged, passes: out.passes, expected: out.expectedByChance, tail: out.chanceOfThisMany, bh: out.bhSurvivors.length, holm: out.holmSurvivors, words: out.perEntry.reduce((a, x) => ((a[x.word] = (a[x.word] ?? 0) + 1), a), {}) }));
}
