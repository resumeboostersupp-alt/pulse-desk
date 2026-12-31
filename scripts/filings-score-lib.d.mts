// Types of filings-score-lib.mjs for the site's code that imports it (src/lib/filings/forward-judge.ts). The functions are
// the registered scorer's and stay as they are; this file only names what they take and give.
type Num = number | null;
export const COST: number;
export const COST_CHEAP: number;
export const T_BAR: number;
export const ARMS: string[];
export const MEASURES: Array<[name: string, dir: number]>;
export function costAt(price: number): number;
export function mean(xs: readonly number[]): Num;
export function tStat(xs: readonly number[]): Num;
export function nwT(xs: readonly number[], lag: number): Num;
export function clusteredT<T>(items: readonly T[], valueOf: (x: T) => number, groupOf: (x: T) => string): Num;
export function oneSidedP(t: Num, dir: number): number;
export function holm(ps: readonly number[], alpha?: number): boolean[];
export type Shares = { at: string; shares: number };
export type Split = { at: string; ratio: number };
export function detectSplits(series: readonly Shares[]): Split[];
export function marketValue(adjClose: number, series: readonly Shares[], splits: readonly Split[], t: string): Num;
export function cells(rows: ReadonlyArray<{ key: string; size: Num; mom: Num }>): Map<string, string>;
export function matchedExcess(cellOf: ReadonlyMap<string, string>, retOf: ReadonlyMap<string, number>): Map<string, number>;
export function sizeBand(mv: Num): "<$300M" | "$300M-$2B" | ">$2B" | null;
export function quintiles(entries: ReadonlyArray<[string, number]>): Map<string, number> | null;
export type Leg = { gross: number; net: number; long: string[]; short: string[]; longRet: number; shortRet: number };
export function legMonth(q: ReadonlyMap<string, number>, ex: ReadonlyMap<string, number>, price: ReadonlyMap<string, number>, longQ: number, prev?: { long: string[]; short: string[] } | null): Leg | null;
/** What a verdict holds; `verdict` is missing from an event arm until Holm has been applied, `pre` is its own bar. */
export type Verdict = { verdict?: string; months?: number; n?: number; meanNet?: Num; meanGross?: Num; t?: Num; halves?: Num[]; p?: number; pre?: boolean };
export function monthlyVerdict(months: ReadonlyArray<{ net: number; gross: number }>, minMonths: number, nwLag: number | null): Verdict;
export function firstWarnings<T extends { cik: string; arm: string; day: string }>(rows: readonly T[]): T[];
export function eventVerdict(events: ReadonlyArray<{ day: string; ex: number; cost: number }>, minEvents?: number): Verdict;
export function readiness(status: unknown, hasLabels: boolean): Record<"a1" | "a2" | "b1" | "b2" | "c1", string>;
