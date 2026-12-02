import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { isFailed, loadBetOutside, type Failed } from "@/lib/bets.functions";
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
  const [outside, setOutside] = useState<OutsideReads | Failed | null | undefined>(undefined);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    setOutside(undefined);
    fetchOutside({ data: { venue, key: questionKey } })
      .then((o) => live && setOutside(o ?? null))
      .catch(() => live && setOutside({ failed: "The outside sources could not be read just now." }));
    return () => {
      live = false;
    };
  }, [fetchOutside, venue, questionKey, attempt]);

  if (outside === undefined) return <p className="rounded-lg border border-border px-4 py-3 text-xs text-muted">Asking outside sources about this question…</p>;
  if (isFailed(outside))
    return (
      <p className="rounded-lg border border-border px-4 py-3 text-xs text-muted">
        What outside sources say: {outside.failed}{" "}
        <button type="button" onClick={() => setAttempt((n) => n + 1)} className="text-primary hover:underline">Try again</button>
      </p>
    );
  const reads = Array.isArray(outside?.reads) ? outside.reads.filter((r) => r && typeof r.source === "string") : [];
  if (!outside || reads.length === 0) return <p className="rounded-lg border border-border px-4 py-3 text-xs text-muted">What outside sources say: {outside ? `none of the ${outside.asked} sources this site reads has a figure for this question.` : "this question is no longer in the stored list."}</p>;
  // The exchange's figure beside each source is the one this panel shows: live where the exchange answered, else stored.
  const priceOf = (label: string) => {
    const o = detail.outcomes.find((x) => typeof x.outcome === "string" && x.outcome.toLowerCase() === label.toLowerCase());
    return o ? { price: o.price, stored: !detail.live || !o.fresh } : null;
  };
  const readAt = Date.parse(outside.at);
  return (
    <div className="rounded-lg border border-border bg-surface px-4 py-3">
      <p className="text-[11px] uppercase tracking-wider text-muted">What outside sources say</p>
      {outside.kept && Number.isFinite(readAt) && (
        <p className="mt-0.5 text-xs text-muted" suppressHydrationWarning>
          The sources did not answer just now, so these are what they said at {new Date(readAt).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}.
        </p>
      )}
      <ul className="mt-1.5 space-y-2.5">
        {reads.map((r, i) => {
          const quote = typeof r.chance === "number" && r.chanceFor ? priceOf(String(r.chanceFor)) : null;
          const price = quote?.price ?? null;
          const gap = price != null && typeof r.chance === "number" ? r.chance - price : null;
          return (
            <li key={`${r.id}-${i}`} className="text-sm">
              <p>
                <a href={r.url} target="_blank" rel="noreferrer" className="font-medium hover:underline">
                  {r.source}
                </a>
                <span className="text-muted"> · {r.label}: </span>
                <span className="font-mono">{r.value}</span>
              </p>
              {typeof r.chance === "number" && r.chanceFor && (
                <p className="mt-0.5 text-xs">
                  Implies <span className="font-mono">{pts(r.chance)} in 100</span> for "{r.chanceFor}"
                  {price != null && gap != null ? (
                    <span className={Math.abs(gap) >= 0.05 ? "text-fg" : "text-muted"}>
                      {" "}against the exchange's {quote?.stored ? "stored " : ""}{pts(price)}{Math.abs(gap) >= 0.05 ? `: ${pts(Math.abs(gap))} ${gap > 0 ? "higher" : "lower"}` : ", about the same"}.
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
