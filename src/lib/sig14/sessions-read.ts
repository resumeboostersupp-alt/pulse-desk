// sig14 (register 2026-12-26-sig14-sessions-read-v1-stocks): the input of the squeeze session record's 20-session read
// (2026-12-25-e2e4-squeeze-chart-by-session, with 2026-12-25-e2e6-squeeze-rvol2-by-session). Pure: no I/O, no clock.
//   (a) a stored 'squeeze-sessions-day' record of slot D is read only on the stocks the stored 'squeeze-watch-day' record
//       of slot D scored (the entry's "every stock squeeze-v1 scores on D"); no v1 record of the slot, no read;
//   (b) the 2026-12-24 record's board rows are not read (its board was built before e2e4's deploy: no session part);
//   (c) a row written before e2e6's deploy (no rvol2 field) is not read for RVOL2_S or MISSED55.
// The tallies are worked out again from the kept rows; a record's own stored counts are never read.
import { WATCH_MIN } from "../squeeze.ts";
import type { PartCount, SessionsRow } from "../e2e4/squeeze-sessions.ts";

/** (b): sessions whose stored record's board rows were read from a board built before the session parts existed. */
export const BOARD_BEFORE_PARTS: readonly string[] = ["2026-12-24"];

type List = "explosive" | "under10";
export type SessionsRead = {
  day: string;
  stored: number;
  /** No squeeze-v1 record of the slot: the record is not read at all. */
  noV1: boolean;
  /** Rows kept by (a), then by (b). */
  keptByV1: number;
  read: number;
  /** Rows of stocks v1 did not store, by list. */
  notInV1: Record<List, number>;
  /** v1's stored stocks the record does not hold. */
  v1Missing: number;
  /** Board rows left out by (b). */
  boardBeforeParts: number;
  /** Every board row (kept by (a)) with both session parts unread: reported, read as stored unless (b) names the day. */
  allBoardUnread: boolean;
  /** Kept rows carrying e2e6's fields (rule (c)). */
  withE2e6: number;
  above20: PartCount;
  up5: PartCount;
  rvol2: PartCount;
  byList: Record<List, { rows: number; above20Off: number; up5Off: number }>;
  watchChanged: string[];
  watchChangedBoth: string[];
};

const count = (): PartCount => ({ agree: 0, differ: 0, notBySession: 0 });
/** One part: position count unread, not counted; session part unread, counted as not read; else agree or differ. True when off. */
function tally(c: PartCount, pos: boolean | null | undefined, ses: boolean | null | undefined): boolean {
  if (pos == null) return false;
  if (ses == null) {
    c.notBySession++;
    return true;
  }
  if (pos === ses) {
    c.agree++;
    return false;
  }
  c.differ++;
  return true;
}
const crosses = (a: number, b: number | null | undefined) => typeof b === "number" && a >= WATCH_MIN !== b >= WATCH_MIN;

/** The read of one stored record: `v1Scored` the symbols of the stored v1 record of the same slot (null when there is none). */
export function readSessionsRecord(rec: { day: string; rows: readonly SessionsRow[] }, v1Scored: readonly string[] | null): SessionsRead {
  const out: SessionsRead = {
    day: rec.day, stored: rec.rows.length, noV1: v1Scored == null, keptByV1: 0, read: 0, notInV1: { explosive: 0, under10: 0 }, v1Missing: 0, boardBeforeParts: 0,
    allBoardUnread: false, withE2e6: 0, above20: count(), up5: count(), rvol2: count(),
    byList: { explosive: { rows: 0, above20Off: 0, up5Off: 0 }, under10: { rows: 0, above20Off: 0, up5Off: 0 } }, watchChanged: [], watchChangedBoth: [],
  };
  if (v1Scored == null) return out;
  const v1 = new Set(v1Scored);
  const held = new Set(rec.rows.map((r) => r[0]));
  out.v1Missing = [...v1].filter((s) => !held.has(s)).length;
  const kept = rec.rows.filter((r) => {
    if (v1.has(r[0])) return true;
    out.notInV1[r[1]]++;
    return false;
  });
  out.keptByV1 = kept.length;
  const board = kept.filter((r) => r[1] === "explosive");
  out.allBoardUnread = board.length > 0 && board.every((r) => r[3] == null && r[5] == null);
  const skipBoard = BOARD_BEFORE_PARTS.includes(rec.day);
  for (const r of kept) {
    const list = r[1];
    if (list === "explosive" && skipBoard) {
      out.boardBeforeParts++;
      continue;
    }
    out.read++;
    out.byList[list].rows++;
    if (tally(out.above20, r[2], r[3])) out.byList[list].above20Off++;
    if (tally(out.up5, r[4], r[5])) out.byList[list].up5Off++;
    if (crosses(r[6], r[7])) out.watchChanged.push(r[0]);
    const e2e6 = r.length >= 12;
    if (e2e6) out.withE2e6++;
    if (list === "explosive" && e2e6) {
      tally(out.rvol2, r[8], r[9]);
      if (crosses(r[6], r[11])) out.watchChangedBoth.push(r[0]);
    }
  }
  return out;
}

/** The read's per-list shares over many records: off = differ + not read by session, over rows read. */
export function readShares(lines: readonly SessionsRead[]): Record<List, { rows: number; above20Off: number; up5Off: number; above20Share: number | null; up5Share: number | null }> {
  const sum = { explosive: { rows: 0, above20Off: 0, up5Off: 0 }, under10: { rows: 0, above20Off: 0, up5Off: 0 } };
  for (const l of lines) for (const k of ["explosive", "under10"] as const) {
    sum[k].rows += l.byList[k].rows;
    sum[k].above20Off += l.byList[k].above20Off;
    sum[k].up5Off += l.byList[k].up5Off;
  }
  const share = (n: number, d: number) => (d ? Math.round((n / d) * 1e4) / 1e4 : null);
  return {
    explosive: { ...sum.explosive, above20Share: share(sum.explosive.above20Off, sum.explosive.rows), up5Share: share(sum.explosive.up5Off, sum.explosive.rows) },
    under10: { ...sum.under10, above20Share: share(sum.under10.above20Off, sum.under10.rows), up5Share: share(sum.under10.up5Off, sum.under10.rows) },
  };
}

/** One plain line a record. */
export function readLine(l: SessionsRead): string {
  if (l.noV1) return `${l.day}: ${l.stored} rows stored, no squeeze-v1 record of the session: not read`;
  const extra = l.notInV1.explosive + l.notInV1.under10;
  const parts = [`${l.day}: ${l.stored} rows stored, ${l.keptByV1} of squeeze-v1's stocks`];
  if (extra) parts.push(`${extra} left out as stocks v1 did not score (${l.notInV1.under10} Under $10, ${l.notInV1.explosive} board)`);
  if (l.v1Missing) parts.push(`${l.v1Missing} of v1's stocks missing from the record`);
  if (l.boardBeforeParts) parts.push(`${l.boardBeforeParts} board rows left out (board built before the session parts)`);
  else if (l.allBoardUnread) parts.push("every board row has no session part (reported, read as stored)");
  parts.push(`${l.read} read`);
  return parts.join("; ");
}
