// tests2 (register 2026-12-29-tests2-strict-buy-from-next-close, written before this file): the shown stock BUY's record
// read a second time from the close of the session AFTER the list's day, the first closing price a reader could have got.
// Same lists, same comparison stocks, same last day, same costs. Pure. Described only: it can pass and fail nothing, and
// like the registered figures it is read at the registered looks only.
import { gradeStrict, strictLook, type StrictDetail, type StrictLook, type StrictOutcome } from "../buys1/strict.ts";

export const NEXT_CLOSE_ID = "2026-12-29-tests2-strict-buy-from-next-close";
export type FromNextClose = Pick<StrictOutcome, "spy" | "rule" | "base" | "unlabelled"> & { registerId: string; from: string };
export type StrictOutcomeBoth = StrictOutcome & { fromNextClose?: FromNextClose };

/** `closes` and `spyCloses`: the closes on `from` (the session after the list's day) and on the registered last day. */
export function gradeFromNext(d: StrictDetail, from: string, horizonDay: string, closes: ReadonlyMap<string, [number | null, number | null]>, spyCloses: [number | null, number | null]): FromNextClose | null {
  if (!(from > d.day && from < horizonDay)) return null;
  const o = gradeStrict(d, horizonDay, closes, spyCloses);
  return o && { registerId: NEXT_CLOSE_ID, from, spy: o.spy, rule: o.rule, base: o.base, unlabelled: o.unlabelled };
}

/** At a look: the registered reading untouched, and the second one over the graded sessions that hold it. */
export function looksBoth(outs: readonly StrictOutcomeBoth[], at: (day: string) => number): { registered: StrictLook; fromNextClose: StrictLook; sessions: number } {
  const next = outs.flatMap((o) => (o.fromNextClose ? [{ ...o, spy: o.fromNextClose.spy, rule: o.fromNextClose.rule, base: o.fromNextClose.base }] : []));
  return { registered: strictLook(outs, at), fromNextClose: strictLook(next, at), sessions: next.length };
}

const signed = (x: number | null) => (x == null ? "not enough to read" : `${x >= 0 ? "+" : "−"}${Math.abs(x * 100).toFixed(2)}%`);
/** The line a look prints beside the registered figures. */
export const nextCloseLine = (b: ReturnType<typeof looksBoth>): string =>
  `From the list day's own close (the registered measure): ${signed(b.registered.vsSpy)} against SPY, ${signed(b.registered.vsBase)} against any stock as easy to trade. From the next session's close, the first closing price a reader could have got: ${signed(b.fromNextClose.vsSpy)} and ${signed(b.fromNextClose.vsBase)}. The second pair is described only and decides nothing.`;
/** What the Tests list says before the first look. */
export const NEXT_CLOSE_NOTE = "Each look also prints the same two figures from the next session's close, the first closing price a reader could have got. They are described only and decide nothing.";
