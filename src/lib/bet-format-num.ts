// A bet side's price from the other side's quote, kept to the exchange's own precision (dataaudit4, coordinator
// 2026-12-14: Polymarket's No side at a Yes bid of 0.94 was carried as 0.06000000000000005). Pure.
// Prices on both exchanges are quoted to at most four decimals (Kalshi's subpenny ticks are 0.001; Polymarket's
// 0.001), so rounding 1 - bid to 1e-6 removes only float noise and never moves a price.
export const noPrice = (yesBid: number): number => Math.round((1 - yesBid) * 1e6) / 1e6;
