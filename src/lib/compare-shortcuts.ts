// ux1 (brief: "compare with SPY or a sector"): the one-tap compare-with choices beside the market header's box.
/** ux1: the compare-with shortcuts: SPY for a stock or fund, the stock's sector fund, Bitcoin for another coin. */
export function compareShortcuts(market: { id: string; kind: string }, sectorFund: string | null, sector: string | null): Array<{ id: string; title: string }> {
  const id = market.id.toUpperCase();
  const out: Array<{ id: string; title: string }> = [];
  if (market.kind === "equity" && id !== "SPY") out.push({ id: "SPY", title: "Lay the S&P 500 fund (SPY) over the chart, started level with this price" });
  if (market.kind === "equity" && sectorFund && sectorFund.toUpperCase() !== id) out.push({ id: sectorFund.toUpperCase(), title: `Lay ${sectorFund.toUpperCase()}, the SPDR fund for ${sector ?? "its sector"}, over the chart, started level with this price` });
  if (market.kind === "crypto" && id !== "BTC-USD") out.push({ id: "BTC-USD", title: "Lay Bitcoin over the chart, started level with this price" });
  return out;
}
