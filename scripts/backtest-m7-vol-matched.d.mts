// Types for scripts/backtest-m7-vol-matched.mjs (register 2026-12-14-m7-cheap-arms-vol-matched).
export const ID: string;
export const BAR: { jump: number; ret: number; beat: number; broken: number; harness: number };
export type MRow = { day: string; jump: number; drop: number; r1: number; r2: number };
export type Member = { symbol: string; vol: number; jump: boolean; drop: boolean; r1: number; r2: number };
export type CellSum = { n: number; j: number; d: number; r1: number; r2: number };
export type Block = { n: number; months: number; mean: Record<"jump" | "drop" | "r1" | "r2", number | null>; se: Record<"jump" | "drop" | "r1" | "r2", number | null>; z: Record<"jump" | "drop" | "r1" | "r2", number | null> };
export function vol20(closes: readonly number[], i: number): number | null;
export function tenths(rows: ReadonlyArray<{ symbol: string; vol: number }>): Map<string, number>;
export function matched(own: Member, cell: CellSum): Omit<MRow, "day"> | null;
export function blockStats(rows: readonly MRow[], rng: () => number, draws?: number): Block;
export function withoutBestMonth(rows: readonly MRow[]): { month: string | null; mean: number | null; share: number | null };
export function scoreRows(rows: readonly MRow[], cut: string, rng: () => number): { first: Block; second: Block; whole: Block; jumpBar: boolean };
