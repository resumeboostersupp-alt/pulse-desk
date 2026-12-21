// ux1: the chart's BUY / NOT A BUY band (verdict-history.ts) worked out in small slices between frames, newest days
// first, so a ten-year window never holds the page still while it is replayed. Arithmetic on bars the page already has.
import { useEffect, useMemo, useRef, useState } from "react";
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

/** tabs16: how long the band waits for its worker before replaying in slices on the page instead. */
export const WORKER_WAIT_MS = 6000;
let worker: Worker | null = null;
let workerBroken = false;
let jobSeq = 0;
/** The page's one band worker, started on first use; null where workers cannot run (the server, an old browser) or one failed. */
function bandWorker(): Worker | null {
  if (workerBroken || typeof window === "undefined" || typeof Worker === "undefined") return null;
  try {
    worker ??= new Worker(new URL("./verdict-band.worker.ts", import.meta.url), { type: "module" });
    return worker;
  } catch {
    workerBroken = true;
    return null;
  }
}

type BandInput = { days: DayBar[]; benchDays: DayBar[]; start: number };
const sameDays = (a: readonly DayBar[], b: readonly DayBar[]) => a.length === b.length && a.every((x, i) => x.day === b[i].day && x.close === b[i].close && x.volume === b[i].volume);
/** Whether two inputs hold the same days, closes and volumes, so one replay answers both. */
export const sameInput = (a: BandInput, b: BandInput): boolean => a.start === b.start && sameDays(a.days, b.days) && sameDays(a.benchDays, b.benchDays);

export function useVerdictBand(bars: readonly Bar[] | null, kind: MarketKind, bench: readonly Bar[] | null, fromT: number | null): VerdictBand {
  const held = useRef<BandInput | null>(null);
  const input = useMemo(() => {
    if (!bars || bars.length < 2 || fromT == null) return null;
    const days = finishedDays(bars, kind);
    const benchDays = bench ? cleanBars(bench.map((b) => ({ day: dayOf(b.t), close: b.c }))) : [];
    // tabs26: a live price gives the chart a new list of bars with the same finished days in it. The replay is kept then;
    // it used to start again from nothing at every such redraw.
    const made: BandInput = { days, benchDays, start: firstIndex(days, dayOf(fromT)) };
    if (held.current && sameInput(held.current, made)) return held.current;
    held.current = made;
    return made;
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
    // tabs16: the whole replay goes to a worker first (off the main thread, one draw at the end); the slices below
    // run only where no worker can start or it fails.
    const id = ++jobSeq;
    const w = bandWorker();
    if (w) {
      let guard: ReturnType<typeof setTimeout> | null = null;
      const onMessage = (e: MessageEvent<{ id: number; points: VerdictPoint[] }>) => {
        if (e.data?.id !== id || !alive) return;
        w.removeEventListener("message", onMessage);
        if (guard) clearTimeout(guard);
        setState({ input, points: e.data.points, left: 0 });
      };
      const fallBack = () => {
        w.removeEventListener("message", onMessage);
        if (guard) clearTimeout(guard);
        if (alive && !timer) timer = setTimeout(run, 0);
      };
      const onError = () => {
        workerBroken = true;
        fallBack();
      };
      // A worker that has not answered in WORKER_WAIT_MS is not waited on: the slices take over.
      guard = setTimeout(fallBack, WORKER_WAIT_MS);
      w.addEventListener("message", onMessage);
      w.addEventListener("error", onError, { once: true });
      try {
        w.postMessage({ id, days: input.days, benchDays: input.benchDays, kind, start: input.start });
      } catch {
        onError();
      }
      return () => {
        alive = false;
        w.removeEventListener("message", onMessage);
        w.removeEventListener("error", onError);
        if (guard) clearTimeout(guard);
        if (timer) clearTimeout(timer);
        try {
          w.postMessage({ drop: id });
        } catch {
          /* a worker that has gone holds no jobs */
        }
      };
    }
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
