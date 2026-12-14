import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { loadMarketstackLive } from "@/lib/marketstack.functions";

type Live = Awaited<ReturnType<typeof loadMarketstackLive>>;
const money = (x: number) => `$${x.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: x >= 1 ? 2 : 4 })}`;

/**
 * A US stock's latest price from Marketstack's real-time part (stocks6; owner 12-14: "We have all of market stack
 * correct?"), under the page's own price: the price, the bar's New York time and the source. Asked only when the page
 * is opened, kept ten minutes for every viewer. Says nothing while Marketstack's figures may not be shown yet.
 */
export function MarketstackLiveLine({ symbol }: { symbol: string }) {
  const fetchLive = useServerFn(loadMarketstackLive);
  const [live, setLive] = useState<Live | null>(null);
  useEffect(() => {
    let on = true;
    setLive(null);
    fetchLive({ data: { symbol } })
      .then((r) => on && setLive(r))
      .catch(() => on && setLive(null));
    return () => {
      on = false;
    };
  }, [symbol, fetchLive]);
  if (!live || !live.shown || live.price == null) return null;
  return (
    <p className="mt-1 text-xs text-muted" data-ms-live={symbol}>
      Also <span className="font-mono">{money(live.price)}</span>: {live.text}.
      {live.realtime && live.interval && (
        <>
          {" "}Marketstack real-time price <span className="font-mono">{money(live.realtime.price)}</span>
          {live.realtime.at ? ` (trade time ${live.realtime.at.slice(0, 16).replace("T", " ")} UTC${live.realtime.behind ? ", older than the intraday bar" : ""})` : ""}.
        </>
      )}
    </p>
  );
}
