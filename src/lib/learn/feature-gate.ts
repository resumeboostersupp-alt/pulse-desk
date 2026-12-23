// learn3 stage C item 5 (learn4-brief.md): the feature-quality check. The collector's data status step (run.server.ts,
// about once an hour) already judges every stored dataset's age, coverage and validity into the data_status table; this
// reads the newest judgement of each dataset a site feature is built from and turns the feature OFF while any input is
// stopped (past twice its age limit), empty, or breaks a red validity rule; while an input is only late (past its limit,
// not twice) the feature stays on with a note. An unknown state (no judgement in the last day) leaves it on: the check
// never hides a feature on a guess. The indicator workbench's history runs use the same three
// tests on their own table (workbench.ts quality). Pure: the reader is in context.server.ts.

export const GATE_VERSION = 1;
/** Each gated site feature and the data_status datasets (registry.ts ids) it is built from. */
export const FEATURE_INPUTS = {
  shortInterest: ["short-interest-history"],
  insiderTrades: ["insider-trades"],
} as const;
export type GatedFeature = keyof typeof FEATURE_INPUTS;
export const GATED_DATASETS: readonly string[] = [...new Set(Object.values(FEATURE_INPUTS).flat())];
/**
 * audit12 (owner 2026-12-22, photo of CCL: "Insider trades off" for one row out of the whole table): validity rules
 * whose bad rows the feature's own reader leaves out, row by row (`BAD_ROW_SQL`, the same predicate the rule counts).
 * A red finding of one of these rules does not switch the feature off: the card is built without those rows and its
 * line says how many the check found. A rule not listed here still switches its feature off.
 */
export const ROW_RULES: Readonly<Record<GatedFeature, readonly string[]>> = { shortInterest: [], insiderTrades: ["negative", "after-filing"] };
/** The rows the insider reader leaves out: the registry's "negative" and "after-filing" rules (registry.ts), as one predicate. */
export const INSIDER_BAD_ROW_SQL = "(price < 0 or shares <= 0 or trade_day > coalesce(filed, current_date) + 1 or trade_day > current_date + 1)";
/** A judgement older than this is unknown. */
export const GATE_MAX_AGE_HOURS = 24;
const OFF_STATES = new Set(["stopped", "empty"]);

export type StatusRow = { dataset: string; state: string; checkedAt: string; findings: ReadonlyArray<{ id?: string; level?: string; text?: string; bad?: number }> };
export type Gate = { feature: GatedFeature; on: boolean; known: boolean; reasons: string[]; notes: string[] };

export function gateOf(feature: GatedFeature, rows: ReadonlyMap<string, StatusRow>, nowMs: number): Gate {
  const reasons: string[] = [], notes: string[] = [];
  let known = true;
  for (const id of FEATURE_INPUTS[feature]) {
    const r = rows.get(id);
    const age = r ? (nowMs - Date.parse(r.checkedAt)) / 3_600_000 : Number.POSITIVE_INFINITY;
    if (!r || !(age <= GATE_MAX_AGE_HOURS)) { known = false; continue; }
    if (OFF_STATES.has(r.state)) reasons.push(`its data (${id}) is ${r.state}`);
    else if (r.state === "late") notes.push(`its data (${id}) is running late`);
    for (const f of r.findings) {
      if (f.level !== "red") continue;
      // The stored finding's text starts with its count ("1 insider trades with ..."; registry.ts judgeDataset).
      const n = typeof f.bad === "number" && Number.isFinite(f.bad) ? f.bad : Number(/^([\d,]+) /.exec(f.text ?? "")?.[1]?.replace(/,/g, "") ?? NaN);
      if (Number.isFinite(n) && n <= 0) continue;
      if (f.id && ROW_RULES[feature].includes(f.id)) notes.push(`the site's data check found ${f.text ?? "rows that break a rule"}; ${n === 1 ? "that row is" : "those rows are"} left out here`);
      else reasons.push(`its data (${id}) has ${f.text ?? "rows that break a rule"}`);
    }
  }
  return { feature, on: reasons.length === 0, known, reasons, notes };
}

/** A chip or card line shown while its feature is off: says why, never a stale figure. */
export function offLine(g: Gate): string {
  return `Off while the site's data check finds a problem: ${g.reasons.join("; ")}. It comes back on by itself when the data is fresh again.`;
}
