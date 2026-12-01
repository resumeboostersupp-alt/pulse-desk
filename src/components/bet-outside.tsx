import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { loadBetOutside } from "@/lib/bets.functions";
import type { BetDetail } from "@/lib/bet-detail.server";
import type { OutsideReads } from "@/lib/outside.server";

const pts = (x: number) => (x * 100).toFixed(x < 0.1 || x > 0.9 ? 1 : 0);

/**
 * What sources outside the exchange say about this question: the options market, futures, other forecasting
 * sites, official forecasts, models. Each is named and linked. Where one implies a chance for an outcome it is
 * set beside the exchange's price. None of it changes the prediction: no outside source has yet passed a test
 * against the price here.
 */
export function BetOutside({ detail, venue, questionKey }: { detail: BetDetail; venue: string; questionKey: string }) {
  const fetchOutside = useServerFn(loadBetOutside);
  const [outside, setOutside] = useState<OutsideReads | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    setOutside(undefined);
    fetchOutside({ data: { venue, key: questionKey } })
      .then((o) => live && setOutside(o))
      .catch(() => live && setOutside(null));
    return () => {
      live = false;
    };
  }, [fetchOutside, venue, questionKey]);

  if (outside === undefined) return <p className="rounded-lg border border-border px-4 py-3 text-xs text-muted">Asking outside sources about this question…</p>;
  if (!outside || outside.reads.length === 0) return <p className="rounded-lg border border-border px-4 py-3 text-xs text-muted">What outside sources say: none of the {outside?.asked ?? ""} sources this site reads has a figure for this question.</p>;
  const priceOf = (label: string) => detail.outcomes.find((o) => o.outcome.toLowerCase() === label.toLowerCase())?.price ?? null;
  return (
    <div className="rounded-lg border border-border bg-surface px-4 py-3">
      <p className="text-[11px] uppercase tracking-wider text-muted">What outside sources say</p>
      <ul className="mt-1.5 space-y-2.5">
        {outside.reads.map((r, i) => {
          const price = r.chance != null && r.chanceFor ? priceOf(r.chanceFor) : null;
          const gap = price != null && r.chance != null ? r.chance - price : null;
          return (
            <li key={`${r.id}-${i}`} className="text-sm">
              <p>
                <a href={r.url} target="_blank" rel="noreferrer" className="font-medium hover:underline">
                  {r.source}
                </a>
                <span className="text-muted"> · {r.label}: </span>
                <span className="font-mono">{r.value}</span>
              </p>
              {r.chance != null && r.chanceFor && (
                <p className="mt-0.5 text-xs">
                  Implies <span className="font-mono">{pts(r.chance)} in 100</span> for "{r.chanceFor}"
                  {price != null && gap != null ? (
                    <span className={Math.abs(gap) >= 0.05 ? "text-fg" : "text-muted"}>
                      {" "}against the exchange's {pts(price)}{Math.abs(gap) >= 0.05 ? `: ${pts(Math.abs(gap))} ${gap > 0 ? "higher" : "lower"}` : ", about the same"}.
                    </span>
                  ) : "."}
                  {r.method ? <span className="text-muted"> {r.method}</span> : null}
                </p>
              )}
              <p className="mt-0.5 text-xs text-muted">{r.detail}</p>
            </li>
          );
        })}
      </ul>
      <p className="mt-2 text-[11px] text-muted">
        Each source is matched to this question by its words and may be answering a slightly different one. A gap between a source and the exchange is something to look into, not a finding: none of these sources has yet beaten the exchange's price in a test here, so none changes the prediction above.
      </p>
    </div>
  );
}
