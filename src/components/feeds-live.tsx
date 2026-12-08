// The Sources page's "Feeds always live" panel (feeds round 3, owner 2026-12-08). Store only: one server read.
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { loadFeedsLive, type FeedsLiveView } from "@/lib/feeds-live.functions";
import { Fold } from "@/components/ui/fold";

const pct = (x: number) => `${(Math.floor(x * 1000) / 10).toFixed(1)}%`;

export function FeedsLiveBlock({ className = "" }: { className?: string }) {
  const fetchView = useServerFn(loadFeedsLive);
  const [view, setView] = useState<FeedsLiveView | null | undefined | "failed">(undefined);
  useEffect(() => {
    let on = true;
    fetchView()
      .then((v) => on && setView(v))
      .catch(() => on && setView("failed"));
    return () => {
      on = false;
    };
  }, [fetchView]);
  const box = `rounded-lg border border-border bg-surface px-3 py-2 text-sm ${className}`;
  if (view === undefined) return <p className={`${box} text-muted`}>Reading the feeds' always-live check…</p>;
  if (view === null || view === "failed") return <p className={`${box} text-muted`}>The feeds' always-live check could not be read just now.</p>;
  const amber = view.live.level === "amber" || view.late.length > 0;
  return (
    <div id="feeds-live" className={`${box} scroll-mt-28`}>
      <p className="font-medium">
        {view.late.length ? `Feeds always live: ${view.late.length} warmed feed${view.late.length === 1 ? "" : "s"} late now` : view.live.below.length ? `Feeds always live: ${view.live.below.length} under ${pct(view.live.target)} of the day` : "Feeds always live: every warmed feed on time"}
        <span className="font-normal text-muted"> · {view.live.text}</span>
      </p>
      <p className="mt-1 text-xs text-muted">{view.sentence} Warmed feeds are read by the collector on their own cadence (never less often than its half-hourly run); feeds read for one symbol or one page's question are judged when a page asks for them.</p>
      {(view.late.length > 0 || view.live.below.length > 0) && (
        <ul className={`mt-1 list-disc space-y-0.5 pl-5 ${amber ? "text-primary" : "text-muted"}`}>
          {view.late.map((l) => (
            <li key={`late-${l.key}`}>{l.text}</li>
          ))}
          {view.live.below.slice(0, 12).map((b) => (
            <li key={`below-${b.key}`}>
              {b.key}: within its cadence {pct(b.share)} of the last 24 hours ({b.lateSamples} late check{b.lateSamples === 1 ? "" : "s"}).
            </li>
          ))}
        </ul>
      )}
      <Fold summary="Per-feed data checks" hint={view.monitors.findings.length ? `${view.monitors.findings.length} to look at` : "nothing to look at"} className="mt-2" inset>
        <p className="text-xs text-muted">{view.monitors.text} Shape: a source's answer changing format. Range: a figure outside what it can be. Duplicates and gaps: a daily history with a day twice or missing. Jumps: a change too big to be real. Agreement: two sources for the same figure (Treasury vs FRED 10-year yield; Coinbase vs Kraken BTC; Deribit vs Bitfinex open interest). Amber means look, never that a figure was hidden.</p>
        <ul className="mt-1 list-disc space-y-0.5 pl-5 text-xs">
          {!view.monitors.findings.length && <li className="text-muted">Every check passed at the last run.</li>}
          {view.monitors.findings.map((f) => (
            <li key={f.id} className="text-primary">
              {f.text}
            </li>
          ))}
        </ul>
        {view.onViewProblems.length > 0 && (
          <>
            <p className="mt-2 text-xs font-medium">Read when a page asks, and failing:</p>
            <ul className="list-disc space-y-0.5 pl-5 text-xs text-muted">
              {view.onViewProblems.slice(0, 10).map((p) => (
                <li key={p.key}>{p.text}</li>
              ))}
            </ul>
          </>
        )}
      </Fold>
    </div>
  );
}
