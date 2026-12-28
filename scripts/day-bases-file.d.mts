export const PARTS: Record<string, "coins" | "futures">;
export const FILE: string;
export function fileOf(rows: ReadonlyArray<{ key: string; value: unknown }>, now: number): { v: 1; at: number; coins?: Record<string, unknown>; futures?: Record<string, unknown> } | null;
