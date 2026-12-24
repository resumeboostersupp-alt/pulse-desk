import { useServerFn } from "@tanstack/react-start";
import { loadMarketstackLive } from "@/lib/marketstack.functions";
import { ReadAt } from "@/components/ui/read-at";
import { INTRADAY_KEPT_MS, intradayCadenceMs } from "@/lib/freshness";
import { isMarketOpen } from "@/lib/nyse-calendar";
import { useVisiblePoll } from "@/lib/use-visible-poll";
import { compareBar } from "@/lib/ms-prefer";

type Live = Awaited<ReturnType<typeof loadMarketstackLive>>;
const money = (x: number) => `$${x.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: x >= 1 ? 2 : 4 })}`;

const LINE = "mt-1 h-5 truncate text-xs leading-5 text-muted";

/** One shared read per listing (visible-poll.ts): the line and the fold's second price never ask twice. */
const useMarketstackLive = (symbol: string) => {
  const fetchLive = useServerFn(loadMarketstackLive);
  return useVisiblePoll<Live>(`ms-live:${symbol}`, () => fetchLive({ data: { symbol } }).catch(() => null), INTRADAY_KEPT_MS);
};

/**
 * A US stock's latest price from Marketstack's real-time part (stocks6; owner 12-14: "We have all of market stack
 * correct?"), under the page's own price: the price, the bar's own time and the source.
 *
 * fresh1 (owner 2026-12-19: "we need real time data"): read again every ten minutes while the page is shown, the
 * server's own keep for every viewer, so a re-read never asks Marketstack more often than one viewer would; paused
 * while hidden. The time is the bar's true time on the shared as-of line: amber past one bar plus the keep while the
 * market is open, red past three; never coloured while it is shut.
 */
export function MarketstackLiveLine({ symbol, other }: { symbol: string; /** The page's own price and its time: the bar is checked against it (marketstack2 round 2, the truth route). */ other?: { price: number | null; asOf: number | null } }) {
  const live = useMarketstackLive(symbol);
  // tabs27: one line that keeps its place while it is read and after: on a phone the bar landed as up to three lines above
  // the Signal card and pushed it down 52 px. Its second price is in "Marketstack facts" (MarketstackLiveMore); with no
  // bar the line says why. An index has none and gets no line.
  if (symbol.startsWith("^")) return null;
  if (live === undefined) return <p className={LINE} data-ms-live={symbol}>Reading Marketstack's latest price…</p>;
  if (!live || !live.shown || live.price == null) {
    const why = live?.why ? `No Marketstack price: ${live.why}.` : "No Marketstack price: the read failed.";
    // uiux8: Simple says only that there is no second price (the reason named the site's daily allowance, "the live
    // share of today (194) is spent", on the first screen of every stock page); Detailed and the hover keep the reason.
    return (
      <p className={LINE} title={why} data-ms-live={symbol}>
        <span className="simple-only">No second price from Marketstack right now.</span>
        <span className="detail-only">{why}</span>
      </p>
    );
  }
  const every = intradayCadenceMs(live.interval, isMarketOpen(Date.now()));
  const label = live.interval ? `Marketstack, ${live.interval === "1min" ? "1-minute" : "15-minute"} bar` : "Marketstack, real-time price";
  const unchecked = typeof live.text === "string" && live.text.includes("not yet cross-checked");
  // Said only when the two disagree past the price check's band at about the same time: a line that changes a decision.
  const cmp = other && live.at ? compareBar({ price: live.price, at: live.at }, { price: other.price, at: other.asOf, source: "the price above" }) : null;
  return (
    <>
    <p className={LINE} data-ms-live={symbol}>
      Also <span className="font-mono">{money(live.price)}</span>: {label}, <ReadAt at={live.at} every={every} />
      {unchecked ? "; not yet cross-checked" : ""}.
    </p>
      {cmp && !cmp.agree && (
        <p className="text-xs font-medium text-warn" data-ms-disagree={symbol}>
          The bar {cmp.text}: one of the two may be late or a bad print.
        </p>
      )}
    </>
  );
}

/** The real-time price Marketstack sends beside the bar, with its own trade time: in the "Marketstack facts" fold. */
export function MarketstackLiveMore({ symbol }: { symbol: string }) {
  const live = useMarketstackLive(symbol);
  if (!live?.shown || !live.realtime || !live.interval) return null;
  return (
    <p className="text-xs text-muted">
      Marketstack real-time price <span className="font-mono">{money(live.realtime.price)}</span>
      {live.realtime.at ? (
        <>
          {" "}(trade <ReadAt at={live.realtime.at} />
          {live.realtime.behind ? ", older than the intraday bar" : ""})
        </>
      ) : null}
      .
    </p>
  );
}
