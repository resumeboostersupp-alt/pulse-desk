export function usable(rows: unknown): Array<{ beat: boolean; eps: number; consensus: number; pct: number | null }> | null;
export function run(state: { rows: Record<string, { rows?: unknown }>; refusal?: string | null }, opts?: { shuffles?: number; ranAt?: string }): any;
