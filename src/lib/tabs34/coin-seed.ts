// tabs34: the Live tab's coin tiles take their first price from the page's price board (useLivePrices).
import type { PriceState } from "../live-hub.ts";

/**
 * tabs34: first prices for coins with none yet, from the price board's rows ({ id, price, asOf }). Price and trade time
 * only (base null: the board's change is from Yahoo's previous close, not 24 hours). A coin that already has a price
 * is left alone. Returns whether any coin was seeded.
 */
export function seedCoinsFromBoard(rows: readonly unknown[], coins: readonly string[], states: Map<string, PriceState>, receivedAt: number): boolean {
  const want = new Set(coins);
  let seeded = false;
  for (const raw of rows) {
    const r = raw as { id?: unknown; price?: unknown; asOf?: unknown };
    if (typeof r?.id !== "string" || !want.has(r.id) || states.has(r.id)) continue;
    if (typeof r.price !== "number" || !Number.isFinite(r.price) || r.price <= 0) continue;
    const asOf = typeof r.asOf === "number" && Number.isFinite(r.asOf) && r.asOf <= receivedAt ? r.asOf : null;
    states.set(r.id, { price: r.price, asOf, base: null, session: null, source: "poll", receivedAt });
    seeded = true;
  }
  return seeded;
}
