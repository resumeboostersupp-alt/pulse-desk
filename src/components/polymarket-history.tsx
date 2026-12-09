import { useServerFn } from "@tanstack/react-start";
import { Fold } from "@/components/ui/fold";
import { FeedBlock, Panel, usd, useFeed } from "@/components/feed-panel";
import { loadPolymarketHistoryView, type PmRow } from "@/lib/polymarket-history.functions";
import { pmEventUrl, pmOutsideView, type OutsideView } from "@/lib/outside/polymarket-history";
import { accuracy } from "@/lib/accuracy-results";

const cents = (p: number | null | undefined) => (p == null || !Number.isFinite(p) ? "–" : `${(p * 100).toFixed(p < 0.01 || p > 0.99 ? 1 : 0)}¢`);
const move = (r: PmRow) => {
  const h = r.history;
  if (!h || h.now == null || h.weekAgo == null) return "–";
  const d = (h.now - h.weekAgo) * 100;
  // The sign follows the figure as written: a move under half a point read "+0 pts" or "−0 pts" (bug sweep 3).
  const r0 = Math.round(Math.abs(d));
  return `${r0 === 0 ? "" : d > 0 ? "+" : "−"}${r0} pts`;
};

/** The site's calibration record for Polymarket prices a day before close (register 2026-12-01-accuracy-audit). */
const BANDS = accuracy.polymarket.bands;
const AUDIT = `register ${accuracy.registerId}, ${accuracy.polymarket.bets.toLocaleString("en-US")} settled questions, ${accuracy.polymarket.from} to ${accuracy.polymarket.to}`;

/**
 * A week of Yes prices (0 to 100¢), with the outside view for the price now (the share of questions priced in the same
 * band that came true, shaded with its 95% range) and, for a closed market, a marker at its result.
 */
export function ProbChart({ xs, view, resolved, closed }: { xs: number[]; view: OutsideView | null; resolved: "yes" | "no" | null | undefined; closed: boolean }) {
  if (xs.length < 2) return <span className="text-muted">– no price history</span>;
  const w = 220;
  const h = 56;
  const padR = closed ? 14 : 4;
  const pw = w - padR;
  const y = (p: number) => 2 + (1 - p) * (h - 4);
  const pts = xs.map((p, i) => `${((i / (xs.length - 1)) * pw).toFixed(1)},${y(p).toFixed(1)}`).join(" ");
  const label = `Yes price over the week, ${cents(xs[0])} to ${cents(xs[xs.length - 1])}${view ? `; outside view ${Math.round(view.came * 100)}% (${Math.round(view.lo * 100)}–${Math.round(view.hi * 100)}%)` : ""}${closed ? `; ${resolved ? `resolved ${resolved === "yes" ? "Yes" : "No"}` : "closed, result not posted"}` : ""}`;
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} role="img" aria-label={label} className="inline-block max-w-full align-middle">
      <title>{label}</title>
      <line x1={0} x2={pw} y1={y(0.5)} y2={y(0.5)} stroke="var(--color-border)" strokeWidth={0.5} />
      {view && (
        <>
          <rect x={0} width={pw} y={y(view.hi)} height={Math.max(1, y(view.lo) - y(view.hi))} fill="var(--color-primary)" opacity={0.12} />
          <line x1={0} x2={pw} y1={y(view.came)} y2={y(view.came)} stroke="var(--color-primary)" strokeDasharray="3 2" strokeWidth={1} />
        </>
      )}
      <polyline points={pts} fill="none" stroke="var(--color-fg)" strokeWidth="1.3" />
      {closed && resolved && <circle cx={w - 6} cy={y(resolved === "yes" ? 1 : 0)} r={4} fill={resolved === "yes" ? "var(--color-up)" : "var(--color-down)"} />}
      {closed && !resolved && <line x1={pw + 2} x2={pw + 2} y1={2} y2={h - 2} stroke="var(--color-muted)" strokeDasharray="2 2" />}
    </svg>
  );
}

function outsideText(v: OutsideView | null, price: number | null | undefined): string {
  if (price == null) return "Outside view: – (no price)";
  if (!v) return "Outside view: – (too few settled questions at this price)";
  return `Outside view: questions priced ${Math.round(v.from * 100)}–${Math.round(v.to * 100)}¢ a day before close came true ${Math.round(v.came * 100)}% of the time (95% range ${Math.round(v.lo * 100)}–${Math.round(v.hi * 100)}%, ${v.n.toLocaleString("en-US")} questions)`;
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
            {rows.map((r) => {
              const now = r.closed ? r.price : (r.history?.now ?? r.price);
              const view = r.closed ? null : pmOutsideView(now, BANDS);
              return (
                <li key={r.yesToken} className="py-2">
                  <a href={pmEventUrl(r.slug)} target="_blank" rel="noreferrer" className="text-sm underline underline-offset-2">{r.question || r.event || "–"}</a>
                  <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
                    {r.closed ? (
                      <span className={`font-mono ${r.resolved === "yes" ? "text-up" : r.resolved === "no" ? "text-down" : "text-muted"}`}>{r.resolved ? `Resolved ${r.resolved === "yes" ? "Yes" : "No"}` : "Closed, result not posted"}</span>
                    ) : (
                      <span className="font-mono">Yes {cents(now)}</span>
                    )}
                    <span className="font-mono">week {move(r)}</span>
                    <span className="font-mono text-muted">low {cents(r.history?.low)} · high {cents(r.history?.high)}</span>
                    <span className="font-mono text-muted">open positions {usd(r.openInterest)}</span>
                    <span className="font-mono text-muted">24h traded (event) {usd(r.volume24h)}</span>
                  </div>
                  <div className="mt-1 text-muted">
                    <ProbChart xs={r.history?.spark ?? []} view={view} resolved={r.resolved} closed={r.closed === true} />
                  </div>
                  <p className="mt-0.5 text-[11px] text-muted">{r.closed ? (r.resolved ? `Resolved ${r.resolved === "yes" ? "Yes" : "No"}: the dot at the right edge marks the result.` : "Closed; Polymarket has not posted the result yet.") : outsideText(view, now)}</p>
                </li>
              );
            })}
          </ul>
        )}
      </FeedBlock>
      <p className="text-xs text-muted">Not yet graded: these prices are not counted as right or wrong here.</p>
      <Fold summary="How this works" hint="what each figure means" className="mt-2" inset>
        <p className="text-xs text-muted">For each event, the most-traded question: its price now (the crowd's chance of Yes, in cents), the move over the past week, the week's low and high, and the money held in open positions. When every question of an event has closed, its busiest closed question is shown with its result.</p>
        <p className="mt-2 text-xs text-muted">The chart is the week's Yes price, about every fourth hour. The dashed line and shaded band are the outside view: in the site's calibration record ({AUDIT}), how often questions priced in the same 10¢ band a day before close came true, with its 95% range. Most of these questions close later than a day out, so the band is a base rate for the price, not a forecast for this question.</p>
        <p className="mt-2 text-xs text-muted">The site has not yet graded Polymarket prices against how questions turned out, so these prices are not counted as right or wrong here.</p>
      </Fold>
    </Panel>
  );
}
