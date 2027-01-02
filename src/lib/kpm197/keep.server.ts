// kpm197: /api/jobs?mode=buys-traced-keep, each half hour after the boards and the cards are made: the second look at every BUY
// (kpm195/trace.server.ts), its counts kept for 30 days in buy_traces. No exchange is asked, no bet is named, no ending is read.
import type { Sql } from "../db.ts";
import { buysTraced, type BuysTraced } from "../kpm195/trace.server.ts";
import { KEEP_DAYS } from "./alarm.ts";

export type Kept = { ok: boolean; note: string; looked?: number; clean?: number; noLean?: number; faults?: Record<string, number> };
export async function keepTrace(sql: Sql, now: number = Date.now(), look: (sql: Sql, now: number) => Promise<BuysTraced> = buysTraced): Promise<Kept> {
  const r = await look(sql, now), unread = Object.entries(r.read).filter(([, ok]) => !ok).map(([k]) => k);
  // A part that could not be read is not "no fault there": nothing is kept, and Data status says when the last whole look is too old.
  if (unread.length) return { ok: false, note: `nothing kept: ${unread.join(" and ")} could not be read` };
  const faults = Object.fromEntries(Object.entries(r.faults).map(([f, x]) => [f, x!.buys]));
  await sql.query(`insert into buy_traces (at, looked, clean, faults, kinds) values ($1::timestamptz, $2, $3, $4::jsonb, $5::jsonb) on conflict (at) do nothing`, [new Date(now).toISOString(), r.looked, r.clean, JSON.stringify(faults), JSON.stringify(r.byKind)]);
  await sql.query(`delete from buy_traces where at < $1::timestamptz - make_interval(days => $2)`, [new Date(now).toISOString(), KEEP_DAYS]);
  return { ok: true, note: `${r.clean} of ${r.looked} BUYs with no fault`, looked: r.looked, clean: r.clean, noLean: r.noLean, faults };
}
