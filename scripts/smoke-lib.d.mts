// Types for smoke-lib.mjs (read by src/lib/live-check.test.ts).
export const SITE: string;
export const VIEWPORTS: Array<{ name: string; width: number; height: number }>;
export const MARKETS: Array<{ kind: string; id: string; k: string }>;
export const LOADING_LIMIT_MS: number;
export const CONNECTION_LINE: RegExp;
/** tabs31: a live age under a minute ("9 s ago"); the settle size ignores its digits. */
export const TICK_AGE: RegExp;
/** polish1: Live › Monitor's count of markets with a price under a minute old; the settle size ignores its digits. */
export const LIVE_COUNT: RegExp;
export function settleSize(text: unknown, elements: number, connectionElements?: number): number;
export const SLOW_FIRST_CONTENT_MS: number;
export type Finding = { where: string; kind: string; text: string };
export type Allow = { active: any[]; expired: any[]; bad: any[] };
export function swTargets(signedIn?: boolean): Array<{ id: string; tab: string; view: string | null; path: string }>;
export function buildTargets(tabIds: readonly string[], viewsOf: (tab: string) => any, markets?: Array<{ kind: string; id: string; k: string }>): Array<{ id: string; tab: string; view: string | null; path: string }>;
export function textProblems(text: unknown): Array<{ id: string; sample: string }>;
export function hostOf(url: string): string;
export function isCancelled(error: unknown): boolean;
export function parseAllowlist(raw: unknown, today: string): Allow;
export function allows(entry: any, finding: Finding): boolean;
export function judgeLoad(rec: any): { hard: Finding[]; soft: Finding[] };
export function applyAllowlist(hard: Finding[], active: any[]): { failing: Finding[]; allowed: any[] };
export function summarize(records: any[], opts: { at: string; build?: string | null; expected?: string | null; buildMatched?: boolean | null; allow: Allow; durationMs?: number | null; runUrl?: string | null; pages?: number; previous?: any }): any;
export function forSite(summary: any): any;
export function markdown(summary: any): string;
export function buildMatches(served: unknown, expected: unknown): boolean;
export const COMPLETE_SOFT_SHARE: number;
export const COMPLETE_MIN_CELLS: number;
export const COMPLETE_EMPTY_COLUMN_ROWS: number;
export function isMissingCell(text: unknown): boolean;
export function completenessOf(rec: any): { cells: number; empty: number; share: number; columns: Array<{ section: string; column: string; rows: number; empty: number; slot?: boolean }> };
export function completenessFindings(rec: any): string[];
export function completenessSummary(records: any[], previous?: any): { cells: number; empty: number; share: number; before: number | null; worst: any[]; pages: Record<string, { cells: number; empty: number; share: number }> };
export function judgeClicks(clicks: any): string[];
export function linkProblems(links: Array<{ href: string; text?: string }>, opts: { site: string; here: string; ids: string[]; resolveTab: (raw: string | null) => any; viewsOf: (tab: string) => any }): Array<{ href: string; text: string; why: string }>;
export function layoutFindings(layout: { width: number; scrollWidth: number; overflow: { text: string; right: number }[]; overlaps: { a: string; b: string; share: number }[] } | null | undefined): string[];
export function budgetFindings(rec: any, budget?: any): string[];
export function tallestWords(tallest: unknown): string;
