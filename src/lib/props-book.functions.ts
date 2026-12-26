import { createServerFn } from "@tanstack/react-start";
import type { PropsBookView } from "@/lib/props-book-line.server";
import type { PropsGateView } from "@/lib/props-gate.server";
import type { settleLine } from "@/lib/src5/gate-settle";
import type { examInjuryLine } from "@/lib/src6/exam-injuries";

export type { PropsBookPair, PropsBookTallyRow, PropsBookView } from "@/lib/props-book-line.server";
export type { PropsGateUnit, PropsGateView } from "@/lib/props-gate.server";

/** What the site has stored for the two player-prop tests. Each half is null when its rows could not be read. */
export type PropsStored = { book: PropsBookView | null; gate: PropsGateView | null; asOf: string; /** src5: Kalshi's own settlement of the gate's units that settled neither yes nor no (kv src5-gate-settlements), or null. */ gateSettle?: ReturnType<typeof settleLine>; /** src6: the site's own read of the exam weeks' injury report (kv props-exam-injuries), or null. */ examInjuries?: ReturnType<typeof examInjuryLine> };

/**
 * The stored sportsbook lines beside the exchange's price (register 2026-12-02-props-sportsbook-line) and the frozen
 * quotes of the props model gate (register 2026-12-02-props-model-gate). Reads the site's own store only: no outside
 * source is asked and nothing is written. Null when the store did not answer at all.
 */
export const loadPropsStored = createServerFn({ method: "GET" }).handler(async (): Promise<PropsStored | null> => {
  try {
    const [{ getSql }, { loadPropsBookView }, { loadPropsGateView }] = await Promise.all([import("@/lib/db"), import("@/lib/props-book-line.server"), import("@/lib/props-gate.server")]);
    const sql = await getSql();
    const [{ loadGateSettleLine }, { loadExamInjuryLine }] = await Promise.all([import("@/lib/src5/src5.server"), import("@/lib/src6/exam-injuries.server")]);
    const [book, gate, gateSettle, examInjuries] = await Promise.all([loadPropsBookView(sql).catch(() => null), loadPropsGateView(sql).catch(() => null), loadGateSettleLine(sql).catch(() => null), loadExamInjuryLine(sql).catch(() => null)]);
    return { book, gate, asOf: new Date().toISOString(), gateSettle, examInjuries };
  } catch {
    return null;
  }
});
