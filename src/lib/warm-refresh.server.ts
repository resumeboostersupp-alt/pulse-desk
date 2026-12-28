// The market-hours refresh (assets2-b, 2026-12-14): GitHub's market-refresh.yml calls /api/jobs?warm=1 every 5 minutes
// on weekdays. While the NYSE regular session is open it reads the whole board into this server's memory (the fast
// lane's path: no kv read) and returns how many rows of each kind it holds. The board read never touches the database.
// e2e14: this is the one read that sees every future's session while it trades, whoever visits, so inside the collector's
// database window (tick-window.ts, when the database is awake anyway) the settlements it noted are merged into their one
// stored row. Outside the window it still leaves the database asleep.
import { isMarketOpen } from "./nyse-calendar.ts";
import { tickWindowOpen } from "./tick-window.ts";

export type WarmResult = { ran: boolean; why: string; ms: number; rows: Record<string, number>; dbWrites: 0 | 1 };

export async function warmRefresh(now: number, opts: { force?: boolean; origin?: string } = {}): Promise<WarmResult> {
  const started = Date.now();
  if (!opts.force && !isMarketOpen(now)) return { ran: false, why: "the NYSE regular session is closed", ms: 0, rows: {}, dbWrites: 0 };
  const { wideBoard } = await import("@/lib/market.functions");
  const rows = await wideBoard(null, { fast: true, store: false, origin: opts.origin });
  // src21-c: with the site's own address the read is the edge's shared copy, which the five board asks after it reuse.
  let dbWrites: 0 | 1 = 0;
  if (rows.length && tickWindowOpen(new Date(started))) {
    await (await import("@/lib/futures-session-prev.server")).syncSessionPrevs(started, { db: true });
    dbWrites = 1;
  }
  const byKind: Record<string, number> = {};
  for (const r of rows) byKind[r.kind] = (byKind[r.kind] ?? 0) + 1;
  return { ran: true, why: rows.length ? "board read into memory" : "no board prices could be read", ms: Date.now() - started, rows: byKind, dbWrites };
}
