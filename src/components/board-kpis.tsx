import { fmtPct, fmtPrice, fundLabel } from "@/components/ui/format";
import type { Kpi } from "@/components/ui/kpi-row";
import { breadthLine, breadthOf, freshQuotes } from "@/lib/kpi";
import type { Quote } from "@/lib/market.functions";

/**
 * The KPI header row for the four price pages (UI round 5, 2026-12-08), from the price board those pages already load:
 * two or three yardsticks with the day's sparkline, then breadth (share up), the middle move and the biggest move each
 * way. Arithmetic on the board as shown; nothing is tested or forecast.
 */
const YARDSTICKS: Record<Quote["kind"], ReadonlyArray<readonly [id: string, label: string, spark: string]>> = {
  equity: [
    ["SPY", "S&P 500 fund · SPY", "SPY"],
    ["QQQ", "Nasdaq 100 fund · QQQ", "QQQ"],
    ["IWM", "Russell 2000 fund · IWM", "IWM"],
  ],
  crypto: [
    ["BTC-USD", "Bitcoin", "BTC-USD"],
    ["ETH-USD", "Ether", "ETH-USD"],
  ],
  futures: [
    ["ES=F", "S&P 500 future", "ES=F"],
    ["CL=F", "Crude oil future", "CL=F"],
    ["GC=F", "Gold future", "GC=F"],
  ],
  fx: [["DXY", "Dollar index", "DX-Y.NYB"]],
};

export function boardKpis(kind: Quote["kind"], board: readonly Quote[] | null, onOpen: (q: Quote) => void): Kpi[] {
  if (!board?.length) return [];
  const mine = board.filter((q) => q.kind === kind);
  const out: Kpi[] = [];
  for (const [id, label, spark] of YARDSTICKS[kind]) {
    const q = board.find((row) => row.id === id) ?? null;
    if (!q) continue;
    out.push({ key: id, label, value: q.price > 0 ? fmtPrice(q.price) : "–", change: q.price > 0 ? q.change : null, spark, at: q.asOf ?? null, onClick: () => onOpen(q), title: `${fundLabel(q.symbol, q.name)}: open its market page` });
  }
  // Only rows printed in the newest session count as today's (the lead line's own 20-hour window).
  const b = breadthOf(freshQuotes(mine));
  if (b.priced) {
    out.push({ key: "breadth", label: kind === "crypto" ? "Coins up / down today" : "Names up / down today", value: `${b.up.toLocaleString("en-US")} up · ${b.down.toLocaleString("en-US")} down`, sub: breadthLine(b), title: `${b.up} up, ${b.down} down, ${b.flat} unchanged of ${b.priced} priced on this page${kind === "crypto" ? " (each coin as its source counts the day: priced from Yahoo or Kraken, since 00:00 UTC; from Coinbase or another exchange, over the last 24 hours)" : " (against the prior close)"}.` });
    out.push({ key: "median", label: "Middle move", value: fmtPct(b.median, 2), sub: "half moved more, half less", title: "The median day move of every priced row: one wild mover does not drag it, as it would an average." });
    if (out.length < 6 && b.best) out.push({ key: "best", label: "Biggest rise", value: b.best.symbol, change: b.best.change, sub: b.worst ? `Biggest fall ${b.worst.symbol} ${fmtPct(b.worst.change, 2)}` : undefined, onClick: () => onOpen(b.best as Quote), title: "Moves past ±90% are left out of this tile (a bad print or a split, not a move)." });
  }
  return out.slice(0, 6);
}
