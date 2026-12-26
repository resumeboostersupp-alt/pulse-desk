// Types for scripts/bp7-sequential-sim.mjs (bp7: the sequential design's null simulation).
export type BrownianRow = { K: number; alpha: number; kind: "obf" | "pocock"; sims: number; drift: number; bounds: number[]; sequential: number; naiveT2EveryLook: number; oneLookT2: number; meanStopFraction: number; mcSe: number };
export type ClusteredRow = { days: number; looksAt: number[]; rowsPerDay: number; dayEffectSd: number; rowSd: number; mean: number; alpha: number; kind: "obf" | "pocock"; sims: number; halves: boolean; bounds: number[]; sequential: number; naiveT2EveryLook: number; oneLookT2: number; mcSe: number };
export function run(): { seeded: true; brownian: BrownianRow[]; clustered: ClusteredRow[] };
