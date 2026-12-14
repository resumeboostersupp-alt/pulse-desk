// The passed range at the top of a market page (nextlevel bet 9, integrator go 2026-12-14): how far the price is
// likely to move over 5 and 20 sessions, from the conformal ranges that passed their registered tests, with each
// one's live record. It says how far, not which way; the page's direction lines stay further down with their badges.
import { AssetRangeLine, StockRangeLine } from "@/components/models5-lines";
import { rangeSourceFor, type MarketKind } from "@/lib/market-layout";
import { marketFor } from "@/lib/ranges";

export function RangeFirst({ kind, id, symbol, fund }: { kind: MarketKind; id: string; symbol: string; fund: boolean }) {
  const source = rangeSourceFor(kind, { fund, id });
  if (!source) return null;
  const market = source === "asset" ? (marketFor(id)?.ids[0] ?? id) : null;
  return (
    <section aria-label="How far it may move" className="mb-4" data-range-first={source}>
      <p className="mb-1 text-xs text-muted">
        <span className="font-semibold text-fg">How far it may move</span> · a range that passed its test, with its live record · how far, not which way (no direction reading has passed a test)
      </p>
      {source === "stock" ? <StockRangeLine symbol={symbol} /> : market ? <AssetRangeLine market={market} /> : null}
    </section>
  );
}
