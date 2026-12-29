// Generated from the one scoring run of register 2026-12-29-sig21-empty-cells-batch (scripts/sig21.mjs). Do not edit by hand.
import type { CellResult, CellVerdict } from "./study.ts";

export type Sig21Cell = CellResult & { adjusted: number; adjustedInBatch: number; verdict: CellVerdict; why: string };
export type Sig21Run = { registerId: string; entryHash: string; scoredAt: string; family: { m: number; batch: number; register: number }; panels: Record<string, { funds: string[]; from: string; to: string; badPrints: number }>; cells: Sig21Cell[] };
export const sig21Run: Sig21Run | null = null;
