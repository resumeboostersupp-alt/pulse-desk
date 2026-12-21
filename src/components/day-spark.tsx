import { sparkPath } from "@/lib/live-top";
import { useDaySparks } from "@/lib/use-intraday";

/**
 * A tiny 1D sparkline: the day's 5-minute closes from Yahoo's batched spark read (one request a minute per page, kept a
 * minute on the server for every viewer), green when above the previous close. Renders "–" when the symbol has none.
 */
export function DaySpark({ symbol, w = 60, h = 18 }: { symbol: string; w?: number; h?: number }) {
  const sparks = useDaySparks();
  const s = sparks?.sparks[symbol];
  const d = s ? sparkPath(s.closes, w, h) : null;
  if (!s || !d) return <span className="block overflow-hidden text-center text-[10px] text-muted" style={{ width: w, height: h, lineHeight: `${h}px` }} aria-hidden="true">–</span>;
  const last = s.closes[s.closes.length - 1];
  const up = s.prevClose != null ? last >= s.prevClose : last >= s.closes[0];
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} className="shrink-0" role="img" aria-label={`${symbol} today, 5-minute closes`}>
      <title>{`Today, 5-minute closes (Yahoo)${s.at ? `, newest ${new Date(s.at).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/New_York" })} ET` : ""}`}</title>
      <path d={d} fill="none" strokeWidth="1.5" className={up ? "stroke-up" : "stroke-down"} />
    </svg>
  );
}
