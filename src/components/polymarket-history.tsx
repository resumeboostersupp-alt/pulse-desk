import { useServerFn } from "@tanstack/react-start";
import { Fold } from "@/components/ui/fold";
import { FeedBlock, Panel, usd, useFeed } from "@/components/feed-panel";
import { loadPolymarketHistoryView, type PmRow } from "@/lib/polymarket-history.functions";
import { pmEventUrl } from "@/lib/outside/polymarket-history";

const cents = (p: number | null | undefined) => (p == null || !Number.isFinite(p) ? "–" : `${(p * 100).toFixed(p < 0.01 || p > 0.99 ? 1 : 0)}¢`);
const move = (r: PmRow) => {
  const h = r.history;
  if (!h || h.now == null || h.weekAgo == null) return "–";
  const d = (h.now - h.weekAgo) * 100;
  return `${d > 0 ? "+" : d < 0 ? "−" : ""}${Math.abs(d).toFixed(0)} pts`;
};

function Spark({ xs }: { xs: number[] }) {
  if (xs.length < 2) return <span className="text-muted">–</span>;
  const w = 90;
  const h = 22;
  const pts = xs.map((p, i) => `${((i / (xs.length - 1)) * w).toFixed(1)},${(h - p * h).toFixed(1)}`).join(" ");
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden="true" className="inline-block align-middle">
      <polyline points={pts} fill="none" stroke="currentColor" strokeWidth="1.2" />
    </svg>
  );
}

/** Bets tab: Polymarket's busiest open markets, with a week of prices and the money in open positions. Facts only. */
export function PolymarketHistory() {
  const read = useServerFn(loadPolymarketHistoryView);
  const v = useFeed(read);
  return (
    <Panel
      title="Polymarket's busiest markets this week"
      intro="The open Polymarket events that traded most in the last day, each with its busiest question."
    >
      <FeedBlock title="Price over the last week" feed={v} href="https://polymarket.com">
        {(rows) => (
          <ul className="divide-y divide-border">
            {rows.map((r) => (
              <li key={r.yesToken} className="py-2">
                <a href={pmEventUrl(r.slug)} target="_blank" rel="noreferrer" className="text-sm underline underline-offset-2">{r.question || r.event || "–"}</a>
                <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
                  <span className="font-mono">Yes {cents(r.history?.now ?? r.price)}</span>
                  <span className="font-mono">week {move(r)}</span>
                  <span className="font-mono text-muted">low {cents(r.history?.low)} · high {cents(r.history?.high)}</span>
                  <span className="text-muted"><Spark xs={r.history?.spark ?? []} /></span>
                  <span className="font-mono text-muted">open positions {usd(r.openInterest)}</span>
                  <span className="font-mono text-muted">24h traded (event) {usd(r.volume24h)}</span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </FeedBlock>
      <p className="text-xs text-muted">Not yet graded: these prices are not counted as right or wrong here.</p>
      <Fold summary="How this works" hint="what each figure means" className="mt-2" inset>
        <p className="text-xs text-muted">For each event, the most-traded question: its price now (the crowd's chance of Yes, in cents), the move over the past week, the week's low and high, and the money held in open positions.</p>
        <p className="mt-2 text-xs text-muted">The site has not yet graded Polymarket prices against how questions turned out, so these prices are not counted as right or wrong here.</p>
      </Fold>
    </Panel>
  );
}
