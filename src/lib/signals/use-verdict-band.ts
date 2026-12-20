// ux1: the chart's BUY / NOT A BUY band (verdict-history.ts) worked out in small slices between frames, newest days
// first, so a ten-year window never holds the page still while it is replayed. Arithmetic on bars the page already has.
import { useEffect, useMemo, useState } from "react";
import { changesOf, firstIndex, runsOf, verdictPointAt, type VerdictChange, type VerdictPoint, type VerdictRun, type VerdictState } from "./verdict-history.ts";
import { cleanBars, type DayBar, type MarketKind } from "./asset-signal.ts";

export type BandState = VerdictState;
type Bar = { t: number; c: number; v?: number | null };
export type VerdictBand = { points: VerdictPoint[]; runs: VerdictRun[]; changes: VerdictChange[]; byDay: Map<string, VerdictPoint>; pending: boolean };

/** Days replayed per slice at the least: about 10 ms of work on a phone. */
export const BAND_SLICE = 40;
/**
 * tabs14: a slice goes on past BAND_SLICE days until it has worked this long, and the chart is redrawn with the days
 * done so far at most every BAND_PUBLISH_MS (and once at the end). Each slice used to redraw the whole chart: a
 * five-year window was 32 redraws, and the "BUY history in this window" line was the last thing to change on every
 * stock, index and fund page, 8-10 s after the data had landed (live check of f096a103).
 */
export const BAND_SLICE_MS = 12;
export const BAND_PUBLISH_MS = 500;

/** Whether a slice's days are drawn now: always the last slice, else once BAND_PUBLISH_MS has passed since the last draw. */
export function bandPublishes(finished: boolean, sinceDrawnMs: number): boolean {
  return finished || sinceDrawnMs >= BAND_PUBLISH_MS;
}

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
    let drawnAt = Date.now();
    const run = () => {
      const began = Date.now();
      let did = 0;
      while (next >= input.start && (did < BAND_SLICE || Date.now() - began < BAND_SLICE_MS)) {
        points[next - input.start] = verdictPointAt(input.days, input.benchDays, kind, next);
        next--;
        did++;
      }
      if (!alive) return;
      const finished = next < input.start;
      if (bandPublishes(finished, Date.now() - drawnAt)) {
        drawnAt = Date.now();
        setState({ input, points: points.slice(), left: Math.max(0, next - input.start + 1) });
      }
      if (!finished) timer = setTimeout(run, 0);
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
