// audit1 (2026-12-21): the dividend yield the Undervalued tab shows, read from the Dividends tab's own row and its own
// judgement of it. The Dividends tab's trailing yield counts every payment of the last twelve months, one-offs included,
// and marks a yield of 25% or more "check the figure" (dividends.ts TRAP_EXTREME) and a year whose payments are 30% or
// more one-off (TRAP_SPECIAL_SHARE). Undervalued showed that trailing figure bare: SUPN 25.5% from one 8.13 payment, AD
// 57.5% from two special distributions, TASK 36.6%, ETD 33.1%, UWMC 28.6% (value_rows, 2026-12-21). Now a yield the
// Dividends tab marks extreme is not shown (with the reason), and a year with specials shows the regular yield. Pure.
import { regularYield, type TrapCode } from "../dividends.ts";

export type DivViewRow = { s: string; yT: number | null; pDay: string; ttm?: number; special?: number; p?: number; basisBreak?: unknown; traps?: readonly TrapCode[] };

export function undervaluedYield(r: DivViewRow): { yield: number | null; why: string | null } {
  const traps = r.traps ?? [];
  if (traps.includes("extreme")) return { yield: null, why: "the Dividends tab marks this trailing yield to be checked (a one-off payment, a liquidation or a figure on another share basis)" };
  if (traps.includes("special") && typeof r.ttm === "number" && typeof r.special === "number") {
    const y = regularYield(r.ttm, r.special, r.p, r.basisBreak);
    return y == null ? { yield: null, why: "no regular yield worked out" } : { yield: y, why: null };
  }
  return { yield: r.yT ?? null, why: r.yT == null ? "no trailing yield worked out" : null };
}
