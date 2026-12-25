// e2e4 (register 2026-12-25-e2e4-squeeze-chart-by-session, version s1): the squeeze watch's two chart parts counted
// by NYSE session, written beside squeeze-v1's record of the same session for the same stocks. Descriptive: it decides
// nothing, and squeeze-v1, v2 and v3 keep their position-counted parts as registered. e2e6 (amendment
// 2026-12-25-e2e6-squeeze-rvol2-by-session) adds a third part, the volume part by session, on board rows.
import { WATCH_MIN, setupScore, type WatchDay } from "../squeeze.ts";
import type { SqueezeView } from "../squeeze.server.ts";

export const SESSIONS_DAY_KIND = "squeeze-sessions-day";
export const SESSIONS_VERSION = "s1";

/** One part's tally: both countings read and equal, both read and different, read by position only. */
export type PartCount = { agree: number; differ: number; notBySession: number };
/**
 * [symbol, list, above20 by position, ABOVE20_S, up5 by position, UP5_S, v1 score as recorded, v1 score with ABOVE20_S],
 * and from e2e6 (2026-12-25-e2e6-squeeze-rvol2-by-session, board rows only, else null): [rvol2 by position, RVOL2_S,
 * NYSE sessions of the last 55 the chart does not hold, v1 score with ABOVE20_S and RVOL2_S].
 */
export type SessionsRow = [string, "explosive" | "under10", boolean | null, boolean | null, boolean | null, boolean | null, number, number | null, (boolean | null)?, (boolean | null)?, (number | null)?, (number | null)?];
export type SessionsDay = {
  day: string;
  version: typeof SESSIONS_VERSION;
  writtenAt: string;
  rows: SessionsRow[];
  counts: {
    rows: number; above20: PartCount; up5: PartCount; byList: Record<"explosive" | "under10", { rows: number; above20Off: number; up5Off: number }>; watchChanged: string[];
    /** e2e6: the volume part on board rows only (Under $10 rows keep no volumes and are not counted); rows off = differ + notBySession. */
    rvol2?: PartCount;
    /** e2e6: board rows by sessions of the last 55 missing from the chart (rows read, rows with at least one missing, sessions missing in all). */
    missing55?: { read: number; withGap: number; sessions: number };
    /** e2e6: watch calls that would change with ABOVE20_S and RVOL2_S both in place (board rows with both read). */
    watchChangedBoth?: string[];
  };
};

const tally = (c: PartCount, a: boolean | null, b: boolean | null): boolean => {
  if (a == null) return false;
  if (b == null) {
    c.notBySession++;
    return true;
  }
  if (a === b) {
    c.agree++;
    return false;
  }
  c.differ++;
  return true;
};

const r4 = (x: number) => Math.round(x * 1e4) / 1e4;

/** The record of session D for exactly the stocks squeeze-v1 scored on D (its record `v1`), from the same view. */
export function sessionsDayOf(view: SqueezeView, v1: WatchDay, now: Date): SessionsDay | null {
  if (!view.day || v1.day !== view.day || !v1.scored.length) return null;
  const byS = new Map(view.rows.map((r) => [r.s, r]));
  const rows: SessionsRow[] = [];
  const counts: SessionsDay["counts"] = {
    rows: 0,
    above20: { agree: 0, differ: 0, notBySession: 0 },
    up5: { agree: 0, differ: 0, notBySession: 0 },
    byList: { explosive: { rows: 0, above20Off: 0, up5Off: 0 }, under10: { rows: 0, above20Off: 0, up5Off: 0 } },
    watchChanged: [],
    rvol2: { agree: 0, differ: 0, notBySession: 0 },
    missing55: { read: 0, withGap: 0, sessions: 0 },
    watchChangedBoth: [],
  };
  for (const [s, score] of v1.scored) {
    const r = byS.get(s);
    if (!r) continue;
    // The chart read that gave the row's parts: the board's when the stock is on it (the view's own rule).
    const list = r.lists.includes("explosive") ? "explosive" : "under10";
    const [a20s, u5s] = r.ss ?? [null, null];
    const sScore = a20s == null ? null : r4(setupScore({ ...r.inputs, above20: a20s }));
    // e2e6: the volume part and the missing sessions, from the board chart's read only.
    const board = list === "explosive";
    const [rv2s, missed] = board ? (r.sr ?? [null, null]) : [null, null];
    const bothScore = board && a20s != null && rv2s != null ? r4(setupScore({ ...r.inputs, above20: a20s, rvol2: rv2s })) : null;
    rows.push([s, list, r.inputs.above20, a20s, r.inputs.up5, u5s, score, sScore, board ? r.inputs.rvol2 : null, rv2s, missed, bothScore]);
    counts.rows++;
    counts.byList[list].rows++;
    if (tally(counts.above20, r.inputs.above20, a20s)) counts.byList[list].above20Off++;
    if (tally(counts.up5, r.inputs.up5, u5s)) counts.byList[list].up5Off++;
    if (sScore != null && (score >= WATCH_MIN) !== (sScore >= WATCH_MIN)) counts.watchChanged.push(s);
    if (board) {
      tally(counts.rvol2!, r.inputs.rvol2, rv2s);
      if (missed != null) {
        counts.missing55!.read++;
        if (missed > 0) counts.missing55!.withGap++;
        counts.missing55!.sessions += missed;
      }
      if (bothScore != null && (score >= WATCH_MIN) !== (bothScore >= WATCH_MIN)) counts.watchChangedBoth!.push(s);
    }
  }
  if (!rows.length) return null;
  return { day: view.day, version: SESSIONS_VERSION, writtenAt: now.toISOString(), rows, counts };
}
