// Types for scripts/backtest-m9-explosive4-ablation.mjs (register 2026-12-14-m9-explosive4-earnings-short-ablation).
export const ID: string;
export const SETS: { earn: string[]; short: string[] };
export function pUpper(t: number): number;
export function bhAdjust(ps: readonly number[]): number[];
export function verdictOf(s: { dates: number; mean: number | null; t: number; first: number | null; second: number | null }, big: number, pAdj: number): "too few to tell" | "helps" | "hurts" | "no measurable help";
