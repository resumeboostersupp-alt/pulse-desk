// ux1: the chart's BUY / NOT A BUY band (verdict-history.ts) worked out in small slices between frames, newest days
// first, so a ten-year window never holds the page still while it is replayed. Arithmetic on bars the page already has.
import { useEffect, useMemo, useState } from "react";
import { changesOf, firstIndex, runsOf, verdictPointAt, type VerdictChange, type VerdictPoint, type VerdictRun, type VerdictState } from "./verdict-history.ts";
import { cleanBars, type DayBar, type MarketKind } from "./asset-signal.ts";

export type BandState = VerdictState;
type Bar = { t: number; c: number; v?: number | null };
export type VerdictBand = { points: VerdictPoint[]; runs: VerdictRun[]; changes: VerdictChange[]; byDay: Map<string, VerdictPoint>; pending: boolean };

/** Days replayed per slice: about 10 ms of work on a phone. */
export const BAND_SLICE = 40;

const dayOf = (t: number) => new Date(t).toISOString().slice(0, 10);
const EMPTY: VerdictBand = { points: [], runs: [], changes: [], byDay: new Map(), pending: false };

/** The finished days of a chart's bars, as the Signal card reads them (today's still-moving bar left out). */
export function finishedDays(bars: readonly Bar[], kind: MarketKind, now = new Date()): DayBar[] {
  const openDay = now.getUTCHours() >= 22 && kind !== "crypto" ? null : now.toISOString().slice(0, 10);
  return cleanBars(bars.filter((b) => Number.isFinite(b.c) && b.c > 0 && dayOf(b.t) !== openDay).map((b) => ({ day: dayOf(b.t), close: b.c, volume: typeof b.v === "number" ? b.v : null })));
}

export function useVerdictBand(bars: readonly Bar[] | null, kind: MarketKind, bench: readonly Bar[] | null, fromT: number | null): VerdictBand {
  const input = useMemo(() => {
    if (!bars || bars.length < 2 || fromT == null) return null;
    const days = finishedDays(bars, kind);
    const benchDays = bench ? cleanBars(bench.map((b) => ({ day: dayOf(b.t), close: b.c }))) : [];
    return { days, benchDays, start: firstIndex(days, dayOf(fromT)) };
  }, [bars, bench, kind, fromT]);
  const [state, setState] = useState<{ input: typeof input; points: Array<VerdictPoint | undefined>; left: number }>({ input: null, points: [], left: 0 });
  useEffect(() => {
    if (!input) return;
    const n = input.days.length - input.start;
    const points: Array<VerdictPoint | undefined> = new Array(Math.max(0, n));
    let next = input.days.length - 1;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let alive = true;
    const run = () => {
      const stop = Math.max(input.start, next - BAND_SLICE + 1);
      for (let i = next; i >= stop; i--) points[i - input.start] = verdictPointAt(input.days, input.benchDays, kind, i);
      next = stop - 1;
      if (!alive) return;
      setState({ input, points: points.slice(), left: Math.max(0, next - input.start + 1) });
      if (next >= input.start) timer = setTimeout(run, 0);
    };
    timer = setTimeout(run, 0);
    return () => {
      alive = false;
      if (timer) clearTimeout(timer);
    };
  }, [input, kind]);
  return useMemo(() => {
    if (!input || state.input !== input) return input ? { ...EMPTY, pending: true } : EMPTY;
    const done = state.points.filter((p): p is VerdictPoint => !!p);
    return { points: done, runs: runsOf(done), changes: changesOf(done), byDay: new Map(done.map((p) => [p.day, p])), pending: state.left > 0 };
  }, [input, state]);
}
