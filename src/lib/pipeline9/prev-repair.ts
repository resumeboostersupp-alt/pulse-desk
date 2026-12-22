// pipeline9: which stored previous closes are not the close of the session before (prev-close.ts says why that
// happened). Pure; the store side is prev-repair.server.ts. A row is called wrong only when a store holds the close of
// the session before AND the row's previous close is exactly that same store's close of an older session: then the day
// change spans two sessions or more, and both closes are on one share basis. Anything else is counted, never changed.
import { previousSession } from "../nyse-calendar.ts";
import type { PrevStore } from "../prev-close.ts";

/** Two copies of one Yahoo close are the same number (float noise only). */
export const SAME_CLOSE = 1e-5;
/** Older sessions a previous close is looked for in. */
export const OLDER = 8;

export type PrevRow = { symbol: string; day: string; close: number; prev: number };
export type StoreBars = { store: PrevStore; closes: ReadonlyMap<string, number> };
export type PrevVerdict =
  | { is: "right" }
  | { is: "wrong"; want: string; prev: number; from: string; store: PrevStore }
  /** The store holds the session before, and the row's previous close is neither that nor an older one. */
  | { is: "apart"; want: string; stored: number }
  /** No store holds the session before; `older`: the row's previous close is a stored older one. */
  | { is: "unchecked"; older: boolean };

export function olderSessions(day: string): { want: string; older: string[] } {
  const want = previousSession(day);
  const older: string[] = [];
  for (let d = previousSession(want); older.length < OLDER; d = previousSession(d)) older.push(d);
  return { want, older };
}

const same = (a: number, b: number | undefined): boolean => b != null && b > 0 && Math.abs(a / b - 1) <= SAME_CLOSE;
/**
 * pipeline11: Yahoo gives the previous close to the cent (13.80) where the stored close keeps more places (13.795).
 * Within half a cent it is the same close. Read 2026-12-22: SRPT's 13.80 against the stored 13.795 of 2026-12-18 was
 * called "wrong" because the 2026-12-10 close was 13.80 to the cent; EAI the same (18.07 against 18.065); nine more
 * rows (BGC 10.69 against 10.685, SLM, LAMR and others) were counted "apart" for the same half cent.
 */
export const HALF_CENT = 0.005 + 1e-9;
const toTheCent = (a: number, b: number | undefined): boolean => b != null && b > 0 && Math.abs(a - b) <= HALF_CENT;
/** A stored close of the session before this far from the row's own close (either way) is not used to correct it. */
export const STEP_LIMIT = 1.45;

export function judgePrev(row: PrevRow, stores: readonly StoreBars[]): PrevVerdict {
  const { want, older } = olderSessions(row.day);
  let apart: PrevVerdict | null = null;
  let sawOlder = false;
  for (const s of stores) {
    const w = s.closes.get(want);
    const from = older.find((d) => same(row.prev, s.closes.get(d)));
    if (!(w != null && w > 0)) {
      if (from) sawOlder = true;
      continue;
    }
    if (same(row.prev, w) || toTheCent(row.prev, w)) return { is: "right" };
    // pipeline11: MECPF 2026-12-18 closed 0.005; universe_bars holds 0.154 for 12-17, so the "correction" made the day
    // -96.8% instead of -28.6%. A stored close a step that large from the row's own close is not trusted to correct it.
    if (from && Math.abs(Math.log(row.close / w)) > Math.log(STEP_LIMIT) && Math.abs(Math.log(row.close / w)) > Math.abs(Math.log(row.close / row.prev))) {
      apart ??= { is: "apart", want, stored: w };
      continue;
    }
    if (from) return { is: "wrong", want, prev: w, from, store: s.store };
    apart ??= { is: "apart", want, stored: w };
  }
  return apart ?? { is: "unchecked", older: sawOlder };
}

export type PrevFix = { symbol: string; day: string; close: number; prev: number; prevOf: string; now: number; nowOf: string; store: PrevStore; change: [shown: number, corrected: number] };
export type PrevTally = { rows: number; right: number; wrong: number; apart: number; unchecked: number; uncheckedOlder: number; fixes: PrevFix[]; apartExamples: Array<PrevRow & { stored: number }>; uncheckedExamples: PrevRow[] };

export const emptyTally = (): PrevTally => ({ rows: 0, right: 0, wrong: 0, apart: 0, unchecked: 0, uncheckedOlder: 0, fixes: [], apartExamples: [], uncheckedExamples: [] });

export function addVerdict(t: PrevTally, row: PrevRow, v: PrevVerdict): void {
  t.rows++;
  if (v.is === "right") t.right++;
  else if (v.is === "wrong") {
    t.wrong++;
    t.fixes.push({ symbol: row.symbol, day: row.day, close: row.close, prev: row.prev, prevOf: v.from, now: v.prev, nowOf: v.want, store: v.store, change: [row.close / row.prev - 1, row.close / v.prev - 1] });
  } else if (v.is === "apart") {
    t.apart++;
    if (t.apartExamples.length < 20) t.apartExamples.push({ ...row, stored: v.stored });
  } else {
    t.unchecked++;
    if (v.older) {
      t.uncheckedOlder++;
      if (t.uncheckedExamples.length < 20) t.uncheckedExamples.push(row);
    }
  }
}
