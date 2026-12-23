// bets14: turns the job's kept answer into src/lib/bets14/results.ts, with the whole-register correction applied
// (register 2026-12-23-bets14-stance-first-seen-history and -forward). No network: committed files and the saved answer.
//
//   node --experimental-strip-types scripts/bets14-results.mjs history answer.json   (the job's answer or kv bets14-stance-history-v2)
//   node --experimental-strip-types scripts/bets14-results.mjs forward judged.json   (kv bets14-stance-forward-judged)
//
// The correction is Benjamini-Hochberg at q = 0.05 over the whole register as 2026-12-22-ratings5-edge-family defines
// it (src/lib/ratings5/edge.ts wholeRegisterFamily): the edge ledger's cells (scripts/edge-ledger.mjs family()), one
// cell at p = 1 for every other entry tried (not withdrawn, void or descriptive), learn8's and learn3's families at six
// cells, and this entry's two cells at their own p. K24 is primary; P24 cannot lift it.
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const OUT = `${ROOT}src/lib/bets14/results.ts`;
const IDS = { history: "2026-12-23-bets14-stance-first-seen-history", forward: "2026-12-23-bets14-stance-first-seen-forward" };
const Q = 0.05;

/** Benjamini-Hochberg adjusted p values (step-up, monotone), same order as given. */
export function bh(ps) {
  const m = ps.length;
  const idx = ps.map((p, i) => [Number.isFinite(p) ? p : 1, i]).sort((a, b) => a[0] - b[0]);
  const out = new Array(m).fill(1);
  let run = 1;
  for (let r = m - 1; r >= 0; r--) {
    const [p, i] = idx[r];
    run = Math.min(run, (p * m) / (r + 1));
    out[i] = Math.min(1, run);
  }
  return out;
}

/** The final word of one cell from its registered bar and its corrected p. */
export function wordOf(cell, adjusted) {
  if (cell.before === "meets the bar before the correction") return adjusted != null && adjusted <= Q ? "passed" : "did not pass";
  return cell.before;
}

/**
 * The results object for one kept answer. `family(own)` gives the corrected p of this entry's cells within the whole
 * register (default: plain BH over `others` and them).
 */
export function resultOf(kind, answer, others, family = (own) => ({ m: others.length + own.length, adjusted: bh([...others, ...own]).slice(others.length) })) {
  const cells = kind === "history" ? answer.scored.cells : answer.cells;
  const own = cells.map((c) => (c.before === "meets the bar before the correction" || c.before === "did not pass" ? c.p ?? 1 : 1));
  const fam = family(own);
  const adj = fam.adjusted;
  const out = cells.map((c, i) => ({ ...c, bhAdjusted: Math.round(adj[i] * 1e4) / 1e4, verdict: wordOf(c, adj[i]) }));
  const k = out.find((c) => c.cell === "K24");
  const verdict = k ? k.verdict : "too few to tell";
  const fmt = (c) => `${c.cell === "K24" ? "Kalshi" : "Polymarket"}: ${c.meanCents == null ? "no trades" : `${c.meanCents > 0 ? "+" : ""}${c.meanCents.toFixed(2)}¢ a contract after the spread and both fees`} (${c.units} trades, ${c.events} events, clustered t ${c.t == null ? "–" : c.t.toFixed(2)}, later half ${c.halves.later.meanCents == null ? "–" : `${c.halves.later.meanCents.toFixed(2)}¢`}, placebo ${c.placebo.reach} of ${c.placebo.draws}, corrected p ${c.bhAdjusted}): ${c.verdict}${c.reasons?.length ? ` (${c.reasons.join("; ")})` : ""}`;
  const when = kind === "history" ? `Scored once on ${String(answer.scoredAt).slice(0, 10)} on the stored history` : `Judged once on ${String(answer.judgedAt).slice(0, 10)} on the forward record`;
  return {
    registerId: kind === "history" ? IDS.history : IDS.forward,
    status: "scored",
    verdict,
    headline: `${when}. ${out.map(fmt).join(". ")}. Expected: no edge after costs.`,
    family: { m: fam.m, q: Q },
    cells: out,
    dropped: kind === "history" ? answer.scored.dropped : answer.dropped,
    source: kind === "history" ? "kv bets14-stance-history-v2" : "kv bets14-stance-forward-judged",
    at: kind === "history" ? answer.scoredAt : answer.judgedAt,
  };
}

/** scripts/ratings5.mjs m6Cells: the edge ledger's cells and one p = 1 cell for every other entry tried, without this entry. */
async function m6Cells() {
  const entries = JSON.parse(readFileSync(`${ROOT}research/register.json`, "utf8")).entries.filter((e) => e && typeof e.id === "string");
  const { verdictFor } = await import(`${ROOT}src/lib/test-ledger.ts`);
  const el = await import("./edge-ledger.mjs");
  const edgeCells = await el.family();
  const inEdge = new Set(edgeCells.map((c) => c.registerId));
  const NOT_TRIED = new Set(["withdrawn", "void", "descriptive record"]);
  const cells = edgeCells.map((c) => ({ registerId: c.registerId, p: c.p }));
  for (const e of entries) {
    if (e.id === IDS.history || e.id === IDS.forward || e.id === "2026-12-14-m6-register-wide-fdr" || inEdge.has(e.id)) continue;
    let v = "see results file";
    try {
      v = (await verdictFor(e.id, entries)).verdict;
    } catch {
      /* counted as tried */
    }
    if (NOT_TRIED.has(v)) continue;
    cells.push({ registerId: e.id, p: 1 });
  }
  return cells;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const [kind, file] = process.argv.slice(2);
  if ((kind !== "history" && kind !== "forward") || !file) throw new Error("usage: bets14-results.mjs history|forward <answer.json>");
  const raw = JSON.parse(readFileSync(file, "utf8"));
  // The job's whole answer, or the kv value itself.
  const answer = kind === "history" ? (raw?.history?.answer ?? raw?.answer ?? raw) : raw;
  if (kind === "history" && (answer?.registerId !== IDS.history || !answer?.scored?.cells)) throw new Error("not the kept history answer");
  if (kind === "forward" && (answer?.registerId !== IDS.forward || !answer?.cells)) throw new Error("not the kept forward judgement");
  const R = await import(`${ROOT}src/lib/ratings5/edge.ts`);
  const m6 = await m6Cells();
  const res = resultOf(kind, answer, [], (own) => R.wholeRegisterFamily(m6, own.map((p, i) => ({ label: String(i), p }))));
  const { bets14History, bets14Forward } = await import(`${OUT}?t=${Date.now()}`);
  if (kind === "history" && bets14History) throw new Error("the history result is already written: it is scored once and never re-written");
  if (kind === "forward" && bets14Forward) throw new Error("the forward result is already written");
  const h = kind === "history" ? res : bets14History;
  const f = kind === "forward" ? res : bets14Forward;
  const head = readFileSync(OUT, "utf8").split("\n").filter((l) => l.startsWith("//") || l.startsWith("/*")).join("\n");
  writeFileSync(OUT, `${head}\nexport const bets14History: Record<string, any> | null = ${JSON.stringify(h, null, 1)};\nexport const bets14Forward: Record<string, any> | null = ${JSON.stringify(f, null, 1)};\n`);
  console.log(`${kind}: ${res.verdict} (m = ${res.family.m}); wrote ${OUT.slice(ROOT.length)}`);
}
