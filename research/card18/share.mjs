// card18: what is left of a written practice amount under a tighter limit: whole shares with their fee, never more than were written.
// Only the seasons use it: no limit tried in 2026-12-31-card18-practice-size-seasons met its bars, so the site lowers nothing.
import { orderCost } from "../../src/lib/kpm157/card.ts";
export function sharesFor(c, left) {
  if (c.cost <= left + 1e-9) return { shares: c.shares, cost: c.cost };
  let n = Math.min(c.shares, Math.floor(left / c.price + 1e-9));
  while (n > 0 && orderCost(c.venue, c.price, c.feeRate, n) > left + 1e-9) n--;
  return n > 0 ? { shares: n, cost: orderCost(c.venue, c.price, c.feeRate, n) } : { shares: 0, cost: 0 };
}
