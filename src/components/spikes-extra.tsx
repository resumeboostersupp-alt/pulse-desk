import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { CatalystChip } from "@/components/catalysts";
import { loadSpikeFollow, type SpikeFollowLoad } from "@/lib/daily-tabs.functions";
import { SPIKE_KINDS } from "@/lib/volume";
import { DASH, FOLLOW_MIN, UNTESTED, followWords } from "@/lib/daily-tabs";
import type { SpikeItem } from "@/lib/volume.functions";

// Volume spikes additions: relative volume against the 20 sessions before (the stored figure), the time-of-day gap
// said plainly, the stock's next company event as a known reason, and what stored spikes of the same kind went on to
// do over five sessions — only from the site's own stored lists, labelled untested.

let memo: Promise<SpikeFollowLoad> | null = null;

export function useSpikeFollow(): SpikeFollowLoad | null {
  const fetchIt = useServerFn(loadSpikeFollow);
  const [v, setV] = useState<SpikeFollowLoad | null>(null);
  useEffect(() => {
    let live = true;
    memo ??= fetchIt().catch(() => ({ follow: {}, days: 0, first: null, last: null, unavailable: "The stored history could not be read." }));
    memo.then((x) => live && setV(x));
    return () => {
      live = false;
    };
  }, [fetchIt]);
  return v;
}

const TIME_OF_DAY = "By time of day: – (the intraday store keeps minute bars only for the indexes and sector funds the Live tab reads, not for these stocks, so a same-minute average is not available).";

/** Lines under one spike card. */
export function SpikeExtras({ item, follow }: { item: SpikeItem; follow: SpikeFollowLoad | null }) {
  const main = (item.kinds ?? [])[0] ?? null;
  const f = main ? follow?.follow[main] : undefined;
  const label = main ? SPIKE_KINDS.find((k) => k.id === main)?.label ?? main : null;
  return (
    <div className="mt-2 space-y-1 text-xs">
      <p className="text-muted">
        Relative volume: {Number.isFinite(item.volumeRatio) ? `${item.volumeRatio.toFixed(1)}×` : DASH} the average of the 20 sessions before <span title={TIME_OF_DAY}>(daily volume, Yahoo, read after the close)</span>.
      </p>
      <p className="flex flex-wrap items-center gap-1 text-muted">Known reason on the calendar: <CatalystChip symbol={item.symbol} /></p>
      {label && (
        <p className="text-muted" title={UNTESTED}>
          <span className="text-fg">{label}:</span> {follow ? followWords(f) : "Reading the stored history…"}
        </p>
      )}
    </div>
  );
}

/** The follow-through table for every kind, from the stored lists. */
export function SpikeFollowTable({ follow }: { follow: SpikeFollowLoad | null }) {
  if (!follow) return <p className="px-4 py-3 text-sm text-muted">Reading the stored spike history…</p>;
  return (
    <section className="rounded-xl border border-border bg-surface">
      <div className="border-b border-border px-4 py-3">
        <h2 className="text-sm font-medium">What stored spikes went on to do</h2>
        <p className="mt-1 text-xs text-muted">
          {follow.unavailable
            ? `${DASH} The stored lists could not be read: ${follow.unavailable}`
            : follow.days
              ? `From the site's own spike lists, ${follow.days} session${follow.days === 1 ? "" : "s"} stored (${follow.first} to ${follow.last}), each graded on the next five stored sessions of the daily scan. A rate is shown once a kind has ${FOLLOW_MIN} graded spikes. ${UNTESTED}`
              : `${DASH} No spike list is stored yet; the record starts with the collector's next run.`}
        </p>
      </div>
      <table className="w-full text-xs">
        <thead>
          <tr className="border-b border-border text-left text-muted">
            <th scope="col" className="px-4 py-2 font-medium">Kind</th>
            <th scope="col" className="px-2 py-2 font-medium text-right">Graded</th>
            <th scope="col" className="px-2 py-2 font-medium text-right">Rose over 5 trading days</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {SPIKE_KINDS.map((k) => {
            const f = follow.follow[k.id];
            return (
              <tr key={k.id}>
                <td className="px-4 py-1.5">{k.label}</td>
                <td className="px-2 text-right font-mono">{f?.n ?? 0}</td>
                <td className="px-2 font-mono text-right">{f?.in100 != null ? `${f.in100} in 100` : f?.n ? `${f.up} of ${f.n} (too few for a rate)` : DASH}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}
