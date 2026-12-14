// Types for the parts of scripts/edge-ledger.mjs that tests and scripts/m6-register-fdr.mjs import.
export type FamilyCell = { registerId: string; label: string; p: number | null; bh: number | null; holm: number | null };
export function normCdf(z: number): number;
export function pOfWeakest(zs: readonly number[]): number | null;
export function bh(ps: ReadonlyArray<number | null>): number[];
export function holm(ps: ReadonlyArray<number | null>): number[];
export function deflatedSharpe(series: readonly number[], trials: number): { sr: number | null; sr0: number | null; dsr: number | null };
export function family(): Promise<FamilyCell[]>;
export function build(): Promise<unknown>;
