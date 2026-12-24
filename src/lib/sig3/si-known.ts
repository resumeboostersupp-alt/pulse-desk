// sig3 (register 2026-12-23-sig3-squeeze-si-known-by-close): the FINRA short-interest reports a session's squeeze record
// may read: those the site had first seen by the session's close. Pure, with no import, so short-interest.server.ts can
// use it under node without the rest of the app.
export type SiDate = { date: string; complete: boolean; firstSeen: string };

/**
 * The newest fully read short-interest report first seen at or before `byMs`, and the one before it (squeeze-v2's
 * days-to-cover change reads both). With no `byMs` the newest two fully read, as the page shows them.
 */
export function siDatesKnownBy<T extends SiDate>(dates: readonly T[], byMs?: number | null): { shown: T | null; prior: T | null } {
  const ok = (d: T) => d.complete && (byMs == null || (Number.isFinite(Date.parse(d.firstSeen)) && Date.parse(d.firstSeen) <= byMs));
  const done = dates.filter(ok).sort((a, b) => (a.date < b.date ? 1 : -1));
  return { shown: done[0] ?? null, prior: done[1] ?? null };
}
