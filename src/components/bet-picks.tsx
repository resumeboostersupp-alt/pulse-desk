import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { loadPicks } from "@/lib/bets.functions";
import { BetDetailPanel } from "@/components/bet-detail";
import { auditedBand } from "@/components/bet-accuracy";
import type { PicksBoard } from "@/lib/outside-ledger.server";

const VENUE: Record<string, string> = { kalshi: "Kalshi", polymarket: "Polymarket" };
const pts = (x: number) => (x * 100).toFixed(x < 0.1 || x > 0.9 ? 1 : 0);
const closes = (iso: string | null) => {
  if (!iso) return "";
  const days = Math.round((Date.parse(iso) - Date.now()) / 86400000);
  return days <= 0 ? "closes today" : days === 1 ? "closes tomorrow" : `closes in ${days} days`;
};
const STRENGTH = {
  strong: { label: "Outside source agrees", style: "border-up/50 text-up" },
  contested: { label: "Outside source disagrees", style: "border-down/50 text-down" },
  price: { label: "Price only", style: "border-border text-muted" },
} as const;

/**
 * The first thing on an exchange tab: who is likeliest to win, and where an outside source says the price is
 * wrong. Both lists are the same for everyone and neither is advice. The first is the exchange's price, which the
 * audit found accurate. The second is unproven: it is the forward record's open paper trades.
 */
export function BetPicks({ only }: { only?: "kalshi" | "polymarket" }) {
  const fetchPicks = useServerFn(loadPicks);
  const [board, setBoard] = useState<PicksBoard | null | undefined>(undefined);
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    setBoard(undefined);
    fetchPicks({ data: { venue: only } })
      .then((b) => live && setBoard(b))
      .catch(() => live && setBoard(null));
    return () => {
      live = false;
    };
  }, [fetchPicks, only]);
  if (board === undefined) return <section className="rounded-xl border border-border bg-surface px-5 py-4 text-sm text-muted">Working out the likeliest winners…</section>;
  if (!board) return null;
  return (
    <section className="grid gap-4 xl:grid-cols-2">
      <div className="rounded-xl border border-border bg-surface">
        <div className="border-b border-border px-5 py-3">
          <p className="text-xs uppercase tracking-wider text-muted">Who to pick</p>
          <h2 className="mt-0.5 text-lg font-semibold">The likeliest winners, closing within a month</h2>
          <p className="mt-1 text-xs text-muted">The most traded questions with a clear favourite (60 to 95 in 100), surest first. The chance is the exchange's price, which matched what happened on 7,081 settled bets. Picks surer than 95 are left out: they are all but settled and pay almost nothing. The return is what a dollar earns, after the fee, if the pick is right.</p>
        </div>
        {board.winners.length === 0 ? (
          <p className="px-5 py-4 text-sm text-muted">No heavily traded question closing within a month has a clear favourite right now.</p>
        ) : (
          <ul>
            {board.winners.map((w) => {
              const id = `${w.venue}|${w.key}`;
              const band = auditedBand(w.venue, w.pick === "No" ? 1 - w.chance : w.chance);
              const s = STRENGTH[w.strength];
              return (
                <li key={id} className="border-t border-border first:border-t-0">
                  <button type="button" onClick={() => setOpen(open === id ? null : id)} aria-expanded={open === id} className="block w-full px-5 py-3 text-left hover:bg-surface-2">
                    <span className="flex items-start justify-between gap-3">
                      <span className="min-w-0">
                        <span className="block text-xs text-muted">{w.title}</span>
                        <span className="mt-0.5 block text-base font-semibold">Pick: {w.pick}</span>
                      </span>
                      <span className="shrink-0 text-right">
                        <span className="block font-mono text-xl font-semibold">{pts(w.chance)}%</span>
                        <span className="block text-[11px] text-muted">{w.returns != null ? `+${(w.returns * 100).toFixed(0)}% if right` : "no ask"}</span>
                      </span>
                    </span>
                    <span className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px] text-muted">
                      <span className={`rounded-full border px-2 py-0.5 ${s.style}`}>{s.label}</span>
                      {w.firm && <span className="rounded-full border border-border px-2 py-0.5">Firm quote</span>}
                      {w.sources.map((x) => (
                        <span key={x.name}>
                          {x.name}: {pts(x.chance)}
                        </span>
                      ))}
                      <span suppressHydrationWarning>
                        · {only ? "" : `${VENUE[w.venue]} · `}{closes(w.closesAt)}
                      </span>
                    </span>
                    {band && w.pick !== "No" && <span className="mt-1 block text-[11px] text-muted">Bets priced like this came true {(band.band.came * 100).toFixed(0)} times in 100 ({band.band.n.toLocaleString()} settled).</span>}
                  </button>
                  {open === id && <BetDetailPanel venue={w.venue} questionKey={w.key} />}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div className="rounded-xl border border-border bg-surface">
        <div className="border-b border-border px-5 py-3">
          <p className="text-xs uppercase tracking-wider text-muted">Where the market may be wrong</p>
          <h2 className="mt-0.5 text-lg font-semibold">Bets an outside source says are mispriced, biggest upside first</h2>
          <p className="mt-1 text-xs text-muted">
            An outside source (options, futures, bookmakers, weather models, other forecasting sites) puts the chance at least 5 points better than the asking price after fees. Unproven: {board.marks === 0 ? "the record starts with the next collector run." : `the record began ${board.since}, and no source has yet shown it beats the price.`} A source matched by words may be answering a slightly different question.
          </p>
        </div>
        {board.wrong.length === 0 ? (
          <p className="px-5 py-4 text-sm text-muted">No outside source is 5 points or more away from an asking price right now. Prices that contradict each other outright are in "Prices that are provably wrong" below.</p>
        ) : (
          <ul>
            {board.wrong.map((g, i) => (
              <li key={`${g.venue}-${g.event}-${g.outcome}-${g.source}-${i}`} className="border-t border-border px-5 py-3 first:border-t-0">
                <span className="flex items-start justify-between gap-3">
                  <span className="min-w-0">
                    <a href={g.url} target="_blank" rel="noreferrer" className="block text-xs text-muted hover:underline">
                      {g.event}
                    </a>
                    <span className="mt-0.5 block text-base font-semibold">
                      {g.side === "yes" ? "Yes" : "No"} on "{g.outcome}"
                    </span>
                  </span>
                  <span className="shrink-0 text-right">
                    <span className="block font-mono text-xl font-semibold text-up">+{(g.returns * 100).toFixed(0)}%</span>
                    <span className="block text-[11px] text-muted">if right</span>
                  </span>
                </span>
                <span className="mt-1 block text-xs">
                  {g.source} says <span className="font-mono">{pts(g.side === "yes" ? g.chance : 1 - g.chance)} in 100</span>; it costs <span className="font-mono">{pts(g.price)}¢</span>.{" "}
                  <span className="text-muted">
                    If the source is right about the odds, a dollar returns {g.expected >= 0 ? "+" : "−"}{Math.abs(g.expected * 100).toFixed(0)}% on average. If the exchange is right, it loses money. {only ? "" : `${VENUE[g.venue]}. `}
                    <span suppressHydrationWarning>{closes(g.closesAt)}.</span>
                  </span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
