// React side of the intraday charts (src/lib/intraday.ts, intraday.functions.ts).
//   useIntraday(market, span)  the span's bars, refetched on the span's cadence (60 s for 1D), with every streamed
//                              tick for the open symbol moving the newest bar on 1D and 5D. Repaints at most four
//                              times a second; stops listening and fetching while the tab is hidden.
//   useDaySparks()             the day's 5-minute closes for the Live tiles and the Today strip: one request a
//                              minute per page, shared by every sparkline on it.
import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { sharedStreamClient } from "./stream-client.ts";
import type { StreamSource } from "./stream-hub.ts";
import { SPAN_SPEC, applyTick, backfillDue, reconcile, type IntradayBar, type IntradaySpan, type LiveBars, type MarketKind } from "./intraday.ts";
import { loadDaySparks, loadIntraday, type DaySparks, type IntradaySeries } from "./intraday.functions.ts";

export const REPAINT_MS = 250;
const SOURCE_WORD: Record<StreamSource, string> = { yahoo: "Yahoo", coinbase: "Coinbase", pyth: "Pyth", kraken: "Kraken" };

const hidden = () => typeof document !== "undefined" && document.visibilityState === "hidden";

/** Calls `fn` now and on every return to a visible tab; returns a cleanup. */
function onVisible(fn: () => void): () => void {
  const h = () => {
    if (!hidden()) fn();
  };
  document.addEventListener("visibilitychange", h);
  return () => document.removeEventListener("visibilitychange", h);
}

export type IntradayState = {
  series: IntradaySeries | null;
  bars: IntradayBar[];
  loading: boolean;
  error: string | null;
  /** The newest streamed tick: when it arrived here, its own trade time, and which feed sent it. */
  tick: { receivedAt: number; asOf: number; source: string } | null;
};

export function useIntraday(market: { id: string; kind: MarketKind; streamId: string } | null, span: IntradaySpan | null): IntradayState {
  const fetchIntraday = useServerFn(loadIntraday);
  const [series, setSeries] = useState<IntradaySeries | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [, setPaint] = useState(0);
  const live = useRef<LiveBars>({ bars: [], lastTickAt: 0 });
  const tick = useRef<IntradayState["tick"]>(null);
  const timer = useRef(0);
  // charts-d: the fetch effect's read, so a tick after a silence (a dropped socket) can ask for the missed bars at once.
  const refetch = useRef<() => void>(() => undefined);
  const lastTick = useRef(0);
  const lastBackfill = useRef(0);
  // The bar length of the read on screen (a coin off Coinbase reads 5-minute bars on 1D), so a streamed tick lands in a bar of that length.
  const readBarMs = useRef<number | null>(null);
  const id = market?.id ?? null;
  const kind = market?.kind ?? null;
  const streamId = market?.streamId ?? null;

  const repaint = () => {
    if (timer.current) return;
    timer.current = window.setTimeout(() => {
      timer.current = 0;
      setPaint((n) => n + 1);
    }, REPAINT_MS);
  };

  // Fetch on the span's cadence; a fetch replaces the bars it covers and keeps bars built after its newest one.
  useEffect(() => {
    live.current = { bars: [], lastTickAt: 0 };
    tick.current = null;
    readBarMs.current = null;
    setSeries(null);
    setError(null);
    if (!id || !kind || !span) return;
    let alive = true;
    let busy = false;
    const go = () => {
      if (busy || hidden()) return;
      busy = true;
      fetchIntraday({ data: { id, kind, span } })
        .then((r) => {
          if (!alive) return;
          if ("error" in r) {
            setError(r.error);
            return;
          }
          const built = live.current.bars.filter((b) => b.live);
          live.current = { bars: reconcile(r.bars, built), lastTickAt: live.current.lastTickAt };
          readBarMs.current = r.barMs;
          setError(null);
          setSeries(r);
        })
        .catch((e) => alive && setError(e instanceof Error ? e.message : "The intraday read failed"))
        .finally(() => {
          busy = false;
        });
    };
    go();
    refetch.current = go;
    const t = window.setInterval(go, SPAN_SPEC[span].refetchMs);
    const off = onVisible(go);
    window.addEventListener("online", go);
    return () => {
      alive = false;
      refetch.current = () => undefined;
      window.clearInterval(t);
      window.removeEventListener("online", go);
      off();
    };
  }, [fetchIntraday, id, kind, span]);

  // Streamed ticks into the newest bar (1D and 5D), through the page's shared stream; no socket of our own.
  useEffect(() => {
    if (!streamId || !kind || !span || !SPAN_SPEC[span].live) return;
    const client = sharedStreamClient();
    if (!client) return;
    const source: StreamSource = kind === "crypto" ? "coinbase" : "yahoo";
    const barMs = SPAN_SPEC[span].barMs;
    let stop: (() => void) | null = null;
    const start = () => {
      if (stop || hidden()) return;
      stop = client.watch(source, streamId, (q) => {
        if (backfillDue(lastTick.current, q.receivedAt, lastBackfill.current, barMs)) {
          lastBackfill.current = q.receivedAt;
          refetch.current();
        }
        lastTick.current = q.receivedAt;
        const next = applyTick(live.current, { price: q.price, asOf: q.asOf, session: q.session }, readBarMs.current ?? barMs);
        tick.current = { receivedAt: q.receivedAt, asOf: q.asOf, source: SOURCE_WORD[q.source] ?? q.source };
        if (next !== live.current) live.current = next;
        repaint();
      });
    };
    const pause = () => {
      if (hidden() && stop) {
        stop();
        stop = null;
        // A hidden tab hears nothing: the first tick after it returns is not a socket drop (onVisible re-reads anyway).
        lastTick.current = 0;
      } else start();
    };
    start();
    document.addEventListener("visibilitychange", pause);
    return () => {
      document.removeEventListener("visibilitychange", pause);
      stop?.();
      window.clearTimeout(timer.current);
      timer.current = 0;
    };
  }, [streamId, kind, span]);

  return { series, bars: series ? live.current.bars : [], loading: !!span && !!id && !series && !error, error, tick: tick.current };
}

// ------------------------------------------------------------------ day sparklines

let sparks: DaySparks | null = null;
const sparkListeners = new Set<() => void>();
let sparkTimer = 0;
let sparkVisOff: (() => void) | null = null;
let sparkFetch: (() => Promise<DaySparks>) | null = null;

function pullSparks() {
  if (!sparkFetch || hidden()) return;
  sparkFetch()
    .then((s) => {
      sparks = s;
      for (const l of sparkListeners) l();
    })
    .catch(() => {});
}

/** The day's 5-minute closes by Yahoo symbol; every caller on the page shares one request a minute. */
export function useDaySparks(): DaySparks | null {
  const fetchSparks = useServerFn(loadDaySparks);
  const [, bump] = useState(0);
  useEffect(() => {
    sparkFetch = () => fetchSparks();
    const l = () => bump((n) => n + 1);
    sparkListeners.add(l);
    if (sparkListeners.size === 1) {
      pullSparks();
      sparkTimer = window.setInterval(pullSparks, 60_000);
      sparkVisOff = onVisible(pullSparks);
    }
    return () => {
      sparkListeners.delete(l);
      if (!sparkListeners.size) {
        window.clearInterval(sparkTimer);
        sparkTimer = 0;
        sparkVisOff?.();
        sparkVisOff = null;
      }
    };
  }, [fetchSparks]);
  return sparks;
}
