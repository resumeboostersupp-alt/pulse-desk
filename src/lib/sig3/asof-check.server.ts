// sig3 (2026-12-23): a read-only check of this round's as-of amendments on the live store, for the integrator after the
// deploy. Reads only; nothing is written. Mounted as /api/jobs?mode=sig3-asof-check by the integrator (jobs.ts is
// another builder's file this round; the hunk is in the sig3 hand-back).
//   squeeze   the FINRA reports the short-interest index holds (date, first seen, fully read) and, for each stored
//             squeeze record (v1, v2, v3; newest 30 each), the report it names (from this deploy on) or, before, the
//             newest report first seen by its write time, and whether that report was first seen after the session's
//             close (2026-12-23-sig3-squeeze-si-known-by-close: such a session read a report the market did not have).
//   board     the stored board's asOf for each board list and the BUY session tier A counts it for now
//             (2026-12-23-sig3-tier-a-board-sessions).
//   laggard   the stored likely-laggard lists' slots (2026-12-23-sig3-laggard-list-in-force).
import type { Sql } from "../db.ts";
import { lastClosedSession, sessionCloseMs } from "../nyse-calendar.ts";
import { boardFiringSession } from "./asof.ts";

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));

export type SiDateRow = { date: string; firstSeen: string; complete: boolean };
export type RecordCheck = { kind: string; day: string; writtenAt: string | null; siDate: string | null; siFirstSeen: string | null; named: boolean; afterClose: boolean | null };

/** The report a record read: the one it names, else the newest report first seen by its write time (an upper bound). */
export function checkRecord(kind: string, day: string, detail: { writtenAt?: string; siDate?: string | null; siFirstSeen?: string | null }, dates: readonly SiDateRow[]): RecordCheck {
  const close = sessionCloseMs(day);
  const writtenAt = detail.writtenAt ?? null;
  let siDate = detail.siDate ?? null;
  let siFirstSeen = detail.siFirstSeen ?? null;
  const named = siDate != null;
  if (!named && writtenAt) {
    const by = Date.parse(writtenAt);
    const d = dates.filter((x) => x.complete && Date.parse(x.firstSeen) <= by).sort((a, b) => (a.date < b.date ? 1 : -1))[0];
    siDate = d?.date ?? null;
    siFirstSeen = d?.firstSeen ?? null;
  }
  const afterClose = close != null && siFirstSeen ? Date.parse(siFirstSeen) > close : null;
  return { kind, day, writtenAt, siDate, siFirstSeen, named, afterClose };
}

export async function sig3AsofCheck(sql: Sql, now: Date = new Date()) {
  const [idx] = await sql<{ value: unknown }>`select value from kv where key = 'short-interest-index'`;
  const dates: SiDateRow[] = (asJson<{ dates?: SiDateRow[] }>(idx?.value ?? null)?.dates ?? []).map((d) => ({ date: d.date, firstSeen: d.firstSeen, complete: Boolean(d.complete) }));
  const records: RecordCheck[] = [];
  for (const kind of ["squeeze-watch-day", "squeeze-v2-day", "squeeze-v3-day"]) {
    const rows = await sql<{ slot: string; detail: unknown }>`select slot::text as slot, detail from estimates where kind = ${kind} and subject = 'day' order by slot desc limit 30`;
    for (const r of rows) records.push(checkRecord(kind, String(r.slot).slice(0, 10), asJson(r.detail) ?? {}, dates));
  }
  const { readBoardLite } = await import("../signals/strip.server.ts");
  const board = await readBoardLite(sql).catch(() => null);
  const last = (ms: number) => lastClosedSession(ms, 15);
  const lists = (board?.signals ?? []).map((s) => ({ id: s.id, asOf: s.asOf, countsFor: boardFiringSession(s.id, s.asOf, last), firings: s.firings?.length ?? 0 }));
  const lag = await sql<{ slot: string; skipped: boolean | null }>`select slot::text as slot, (detail->>'skipped')::boolean as skipped from estimates where kind = 'learn2-laggard-list' and subject = 'stocks' order by slot`;
  const after = records.filter((r) => r.afterClose === true);
  return {
    ok: true as const,
    at: now.toISOString(),
    squeeze: { dates, records, afterClose: after.length, afterCloseDays: [...new Set(after.map((r) => r.day))].sort() },
    board: { at: board?.at ?? null, lists },
    laggard: lag.map((r) => ({ slot: String(r.slot).slice(0, 10), skipped: Boolean(r.skipped) })),
    note: `${after.length} of ${records.length} stored squeeze records read (or, before this deploy, could have read) a FINRA report first seen after their session's close: ${[...new Set(after.map((r) => r.day))].sort().join(", ") || "none"}. Records written before the deploy name no report, so theirs is the newest first seen by the write time, an upper bound.`,
  };
}
