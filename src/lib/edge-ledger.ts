// The edge ledger's shape and the few pure reads pages make of it (edge audit 2026-12-08). The figures live in the
// generated src/lib/edge-ledger-results.ts (scripts/edge-ledger.mjs, reading the results files); nothing here types a
// figure or a verdict. A registered test's own verdict is never changed by this: the edge verdict sits beside it and
// asks the trader's questions the registered test did not (realistic costs, the whole register's multiple testing,
// the obvious baseline, decay, capacity).

/** The four plain verdicts of the edge ledger. */
export type EdgeVerdict = "real edge after costs" | "edge before costs only" | "no edge" | "not yet testable";
export const EDGE_VERDICTS: readonly EdgeVerdict[] = ["real edge after costs", "edge before costs only", "no edge", "not yet testable"];

export type EdgeRow = {
  id: string;
  /** Today's board signal ids this row judges (empty when it is not a board signal). */
  boardIds: string[];
  where: string;
  name: string;
  registerIds: string[];
  /** The ledger's verdict on the first register id, as read from its results file. */
  verdictRegistered: string | null;
  effect: { mean: number | null; lo: number | null; hi: number | null; unit: string };
  events: string;
  outOfSample: string;
  costs: string;
  survivesCosts: boolean | null;
  multiple: string;
  survivesMultiple: boolean | null;
  baseline: string;
  decay: string;
  capacity: string;
  verdict: EdgeVerdict;
  /** One plain line: the tested status and the after-cost result. */
  line: string;
  parts?: unknown[];
  related?: Array<{ id: string; v: string }>;
};

export type EdgeLedger = {
  generated: string;
  registerEntries: number;
  costsAssumed: Record<string, number>;
  family: { cells: number; registerIds: number; holmSurvivors?: number; bhSurvivors: Array<{ registerId: string; label: string; bh: number | null; holm: number | null }> };
  recompute: { ruleSweep: Record<string, unknown> | null; preHoliday: Record<string, unknown> | null };
  counts: Partial<Record<EdgeVerdict, number>>;
  notes: string[];
  rows: EdgeRow[];
};

/** Only a real edge after costs is shown as a pick; everything else is context. */
export const isPick = (v: EdgeVerdict | null | undefined): boolean => v === "real edge after costs";

/** The edge row that judges a board signal, or null. */
export function edgeForSignal(ledger: Pick<EdgeLedger, "rows">, signalId: string): EdgeRow | null {
  return ledger.rows.find((r) => r.boardIds.includes(signalId)) ?? null;
}

/** The short label a page shows beside a signal. */
export const EDGE_WORD: Record<EdgeVerdict, string> = {
  "real edge after costs": "Edge after costs",
  "edge before costs only": "Before costs only",
  "no edge": "No edge in price",
  "not yet testable": "Not yet shown",
};

/** Board signals split into picks (a real edge after costs) and context (passed a test, but no after-cost edge). */
export function splitByEdge<T extends { id: string }>(signals: readonly T[], ledger: Pick<EdgeLedger, "rows">): { picks: T[]; context: Array<T & { edge: EdgeRow | null }> } {
  const picks: T[] = [];
  const context: Array<T & { edge: EdgeRow | null }> = [];
  for (const s of signals) {
    const e = edgeForSignal(ledger, s.id);
    if (e && isPick(e.verdict)) picks.push(s);
    else context.push({ ...s, edge: e });
  }
  return { picks, context };
}
