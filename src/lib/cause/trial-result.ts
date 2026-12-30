// cause6 (2026-12-30): did a trial meet its main goals? Plain rules over the main goals and p-values of a ClinicalTrials.gov
// record. Written after 300 records were read and labelled (research/cause/results-read-learn-2026-12-30.json) and judged once
// on 150 more. Pure. The record's p-value does not say which way a difference went, so a loss can read as a win.
export type Goal = { title?: string; analyses?: ReadonlyArray<{ pValue?: string; nonInferiorityType?: string; groupDescription?: string }> };
export type Result = "met" | "missed" | "mixed" | "not told";
const HARM = /adverse|safety|tolerab|toxicit|bleeding events? adjudicated|discontinu.* due to|laboratory|vital sign|bradycardia|tachycardia|arrhythmia events/i;
const BLOOD = /area under the (plasma|serum|concentration|curve)|pharmacokinetic|\bAUC|\bCmax|\bCtrough|clearance|half-life|maximum (observed )?(plasma|serum) conc|glucose excretion/i;
/** "<0.0001", "= 0.12", ".03", "1": the number, and whether it says "more than". */
export function pOf(raw: string | undefined): number | null { const m = /^\s*(<=|>=|[<>=≤≥])?\s*(\d*\.?\d+)\s*$/.exec(String(raw ?? "")); if (!m) return null; const p = Number(m[2]); return !(p >= 0 && p <= 1) ? null : /[>≥]/.test(m[1] ?? "") ? Math.max(p, 0.051) : p; }
export function resultOf(goals: readonly Goal[], studyType = "INTERVENTIONAL"): Result {
  if (studyType !== "INTERVENTIONAL") return "not told";
  let won = 0, lost = 0;
  for (const g of goals) {
    if (HARM.test(g.title ?? "") || BLOOD.test(g.title ?? "")) continue;
    for (const a of g.analyses ?? []) {
      const p = pOf(a.pValue), same = /NON_INF|EQUIV/.test(a.nonInferiorityType ?? "");
      if (p === null) continue;
      // a "no worse than" test with a high p may still have been met by its interval: the record does not say
      if (p < 0.05 || (p === 0.05 && /</.test(a.pValue ?? ""))) won++; else if (!same) lost++;
    }
  }
  const n = won + lost;
  return n === 0 ? "not told" : lost === 0 || won / n >= 0.8 ? "met" : won === 0 ? "missed" : "mixed";
}
