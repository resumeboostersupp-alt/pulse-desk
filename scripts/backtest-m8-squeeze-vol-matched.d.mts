// Types for scripts/backtest-m8-squeeze-vol-matched.mjs (register 2026-12-14-m8-squeeze-rebuilt-vol-matched).
import type { Block } from "./backtest-m7-vol-matched.mjs";
export const ID: string;
export const SEED: number;
export const BAR: { jump: number; ret: number; beat: number; broken: number; harnessRate: number; harnessDates: number };
export type SqRow = { sym: string; day: string; vol: number; likely: boolean; jump: boolean; drop: boolean; r1: number | null; r2: number | null; tenth?: number };
export type SqCell = { n: number; j: number; d: number; rn: number; r1: number; r2: number };
export type SqExcess = { jump: number | null; drop: number | null; r1: number | null; r2: number | null };
export function tenthsOf(rows: ReadonlyArray<{ sym: string; vol: number }>): Map<string, number>;
export function matchedRow(own: SqRow, cell: SqCell): SqExcess;
export function cellOf(rows: readonly SqRow[]): SqCell;
export function scoreSet(rows: ReadonlyArray<SqExcess & { day: string }>, cut: string, rng: () => number): { size: { first: Block; second: Block; whole: Block }; ret: { first: Block; second: Block; whole: Block }; jumpBar: boolean; best: { month: string | null; mean: number | null; share: number | null } };
