// e2e3 (pipeline 9): the newest session among an options table's per-stock reads (kv "options-big-today" keeps a stock's
// read up to three days). Pure.
export function newestFlowDay(symbols: Record<string, { day?: string }> | null | undefined): string | null {
  let best: string | null = null;
  for (const e of Object.values(symbols ?? {})) if (typeof e?.day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(e.day) && (!best || e.day > best)) best = e.day;
  return best;
}
