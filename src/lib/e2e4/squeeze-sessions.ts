// e2e4 (register 2026-12-25-e2e4-squeeze-chart-by-session, version s1): the squeeze watch's two chart parts counted
// by NYSE session, written beside squeeze-v1's record of the same session for the same stocks. Descriptive: it decides
// nothing, and squeeze-v1, v2 and v3 keep their position-counted parts as registered.
import { WATCH_MIN, setupScore, type WatchDay } from "../squeeze.ts";
import type { SqueezeView } from "../squeeze.server.ts";

export const SESSIONS_DAY_KIND = "squeeze-sessions-day";
export const SESSIONS_VERSION = "s1";

/** One part's tally: both countings read and equal, both read and different, read by position only. */
export type PartCount = { agree: number; differ: number; notBySession: number };
/** [symbol, list, above20 by position, ABOVE20_S, up5 by position, UP5_S, v1 score as recorded, v1 score with ABOVE20_S]. */
export type SessionsRow = [string, "explosive" | "under10", boolean | null, boolean | null, boolean | null, boolean | null, number, number | null];
export type SessionsDay = {
  day: string;
  version: typeof SESSIONS_VERSION;
  writtenAt: string;
  rows: SessionsRow[];
  counts: { rows: number; above20: PartCount; up5: PartCount; byList: Record<"explosive" | "under10", { rows: number; above20Off: number; up5Off: number }>; watchChanged: string[] };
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
  };
  for (const [s, score] of v1.scored) {
    const r = byS.get(s);
    if (!r) continue;
    // The chart read that gave the row's parts: the board's when the stock is on it (the view's own rule).
    const list = r.lists.includes("explosive") ? "explosive" : "under10";
    const [a20s, u5s] = r.ss ?? [null, null];
    const sScore = a20s == null ? null : r4(setupScore({ ...r.inputs, above20: a20s }));
    rows.push([s, list, r.inputs.above20, a20s, r.inputs.up5, u5s, score, sScore]);
    counts.rows++;
    counts.byList[list].rows++;
    if (tally(counts.above20, r.inputs.above20, a20s)) counts.byList[list].above20Off++;
    if (tally(counts.up5, r.inputs.up5, u5s)) counts.byList[list].up5Off++;
    if (sScore != null && (score >= WATCH_MIN) !== (sScore >= WATCH_MIN)) counts.watchChanged.push(s);
  }
  if (!rows.length) return null;
  return { day: view.day, version: SESSIONS_VERSION, writtenAt: now.toISOString(), rows, counts };
}
