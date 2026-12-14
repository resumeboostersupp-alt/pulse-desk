// The market-hours refresh (assets2-b, 2026-12-14): GitHub's market-refresh.yml calls /api/jobs?warm=1 every 5 minutes
// on weekdays. While the NYSE regular session is open it reads the whole board into this server's memory (the fast
// lane's path: no kv read) and returns how many rows of each kind it holds. It writes nothing to the database, ever,
// so a run at any minute leaves the database asleep (the collector's writes stay inside its window, tick-window.ts).
import { isMarketOpen } from "./nyse-calendar.ts";

export type WarmResult = { ran: boolean; why: string; ms: number; rows: Record<string, number>; dbWrites: 0 };

export async function warmRefresh(now: number, opts: { force?: boolean } = {}): Promise<WarmResult> {
  const started = Date.now();
  if (!opts.force && !isMarketOpen(now)) return { ran: false, why: "the NYSE regular session is closed", ms: 0, rows: {}, dbWrites: 0 };
  const { wideBoard } = await import("@/lib/market.functions");
  const rows = await wideBoard(null, { fast: true, store: false });
  const byKind: Record<string, number> = {};
  for (const r of rows) byKind[r.kind] = (byKind[r.kind] ?? 0) + 1;
  return { ran: true, why: rows.length ? "board read into memory" : "no board prices could be read", ms: Date.now() - started, rows: byKind, dbWrites: 0 };
}
