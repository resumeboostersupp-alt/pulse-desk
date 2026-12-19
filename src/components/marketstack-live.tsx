import { useServerFn } from "@tanstack/react-start";
import { loadMarketstackLive } from "@/lib/marketstack.functions";
import { ReadAt } from "@/components/ui/read-at";
import { INTRADAY_KEPT_MS, intradayCadenceMs } from "@/lib/freshness";
import { isMarketOpen } from "@/lib/nyse-calendar";
import { useVisiblePoll } from "@/lib/use-visible-poll";
import { compareBar } from "@/lib/ms-prefer";

type Live = Awaited<ReturnType<typeof loadMarketstackLive>>;
const money = (x: number) => `$${x.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: x >= 1 ? 2 : 4 })}`;

/**
 * A US stock's latest price from Marketstack's real-time part (stocks6; owner 12-14: "We have all of market stack
 * correct?"), under the page's own price: the price, the bar's own time and the source. Says nothing while
 * Marketstack's figures may not be shown yet.
 *
 * fresh1 (owner 2026-12-19: "we need real time data"): read again every ten minutes while the page is shown, the
 * server's own keep for every viewer, so a re-read never asks Marketstack more often than one viewer would; paused
 * while hidden. The time is the bar's true time on the shared as-of line: amber past one bar plus the keep while the
 * market is open, red past three; never coloured while it is shut.
 */
export function MarketstackLiveLine({ symbol, other }: { symbol: string; /** The page's own price and its time: the bar is checked against it (marketstack2 round 2, the truth route). */ other?: { price: number | null; asOf: number | null } }) {
  const fetchLive = useServerFn(loadMarketstackLive);
  const live = useVisiblePoll<Live>(`ms-live:${symbol}`, () => fetchLive({ data: { symbol } }).catch(() => null), INTRADAY_KEPT_MS);
  if (!live || !live.shown || live.price == null) return null;
  const every = intradayCadenceMs(live.interval, isMarketOpen(Date.now()));
  const label = live.interval ? `Marketstack, ${live.interval === "1min" ? "1-minute" : "15-minute"} bar` : "Marketstack, real-time price";
  const unchecked = typeof live.text === "string" && live.text.includes("not yet cross-checked");
  // Said only when the two disagree past the price check's band at about the same time: a line that changes a decision.
  const cmp = other && live.at ? compareBar({ price: live.price, at: live.at }, { price: other.price, at: other.asOf, source: "the price above" }) : null;
  return (
    <p className="mt-1 text-xs text-muted" data-ms-live={symbol}>
      Also <span className="font-mono">{money(live.price)}</span>: {label}, <ReadAt at={live.at} every={every} />
      {unchecked ? "; not yet cross-checked" : ""}.
      {cmp && !cmp.agree && (
        <span className="font-medium text-warn" data-ms-disagree={symbol}>
          {" "}The bar {cmp.text}: one of the two may be late or a bad print.
        </span>
      )}
      {live.realtime && live.interval && (
        <>
          {" "}Marketstack real-time price <span className="font-mono">{money(live.realtime.price)}</span>
          {live.realtime.at ? (
            <>
              {" "}(trade <ReadAt at={live.realtime.at} />
              {live.realtime.behind ? ", older than the intraday bar" : ""})
            </>
          ) : null}
          .
        </>
      )}
    </p>
  );
}
