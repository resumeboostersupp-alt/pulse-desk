// The fake-money account for the model stock portfolio (register 2026-12-02-model-stock-portfolio).
// A pretend $100,000 follows the rule's holdings month by month, beside the same $100,000 spread
// equally across every stock in the list. It is the forward record restated in dollars: the same
// monthly returns and the same 0.10% cost the registered test uses, nothing fitted, no real money
// and no trades placed. Pure arithmetic, so it can be tested.
export const PAPER_START = 100_000;
const KEEP_TRADES = 300;

export type PaperTrade = { month: string; side: "buy" | "sell"; symbol: string; dollars: number; reason: string };
export type PaperPosition = { symbol: string; dollars: number; close: number | null };
export type PaperMonth = { month: string; balance: number; yard: number };
export type PaperAccount = {
  start: number;
  /** Month-end the fake money was first put in, "YYYY-MM". */
  since: string;
  asOf: string;
  /** Fake dollars in the rule's holdings at the asOf month-end, after that month-end's trading cost. */
  balance: number;
  /** The same start spread across every stock, rebalanced monthly, no cost. */
  yard: number;
  costPaid: number;
  positions: PaperPosition[];
  months: PaperMonth[];
  trades: PaperTrade[];
};

export type PaperStep = {
  month: string;
  /** The holdings' return over the month just ended, before cost (0 on the first month). */
  gross: number;
  /** Every stock's average return over the same month, or null when it could not be measured. */
  yardReturn: number | null;
  /** This month-end's trading cost as a share of the portfolio. */
  cost: number;
  /** Last month's holdings with weights moved by prices, before this month-end's changes. */
  moved: Array<{ symbol: string; weight: number }>;
  /** The holdings after this month-end's changes. */
  holdings: Array<{ symbol: string; weight: number; close: number | null }>;
  sells: Array<{ symbol: string; reason: string }>;
  buys: Array<{ symbol: string; reason: string }>;
};

/** One month-end. A repeat of a month already taken returns the account unchanged. */
export function stepPaper(prev: PaperAccount | null, s: PaperStep): PaperAccount {
  if (prev && prev.asOf >= s.month) return prev;
  const before = prev ? prev.balance * (1 + s.gross) : PAPER_START;
  const fee = before * s.cost;
  const balance = before - fee;
  const yard = prev ? prev.yard * (1 + (s.yardReturn ?? 0)) : PAPER_START;
  const movedTotal = s.moved.reduce((a, h) => a + h.weight, 0) || 1;
  const heldTotal = s.holdings.reduce((a, h) => a + h.weight, 0) || 1;
  const movedOf = new Map(s.moved.map((h) => [h.symbol, h.weight / movedTotal]));
  const heldOf = new Map(s.holdings.map((h) => [h.symbol, h.weight / heldTotal]));
  const trades: PaperTrade[] = [
    ...s.sells.map((t) => ({ month: s.month, side: "sell" as const, symbol: t.symbol, dollars: before * (movedOf.get(t.symbol) ?? 0), reason: t.reason })),
    ...s.buys.map((t) => ({ month: s.month, side: "buy" as const, symbol: t.symbol, dollars: balance * (heldOf.get(t.symbol) ?? 0), reason: t.reason })),
  ];
  return {
    start: PAPER_START,
    since: prev?.since ?? s.month,
    asOf: s.month,
    balance,
    yard,
    costPaid: (prev?.costPaid ?? 0) + fee,
    positions: s.holdings.map((h) => ({ symbol: h.symbol, dollars: balance * (h.weight / heldTotal), close: h.close })),
    months: [...(prev?.months ?? []), { month: s.month, balance, yard }],
    trades: [...trades, ...(prev?.trades ?? [])].slice(0, KEEP_TRADES),
  };
}

/** The account's value at live prices: each position moved from its month-end close. A position with no live price stays at its month-end dollars. */
export function paperNow(account: PaperAccount, priceOf: (symbol: string) => number | null | undefined): { balance: number; priced: number; bySymbol: Record<string, number> } {
  let balance = 0;
  let priced = 0;
  const bySymbol: Record<string, number> = {};
  for (const p of account.positions) {
    const live = priceOf(p.symbol);
    const ok = live != null && Number.isFinite(live) && live > 0 && p.close != null && p.close > 0;
    const v = ok ? p.dollars * ((live as number) / (p.close as number)) : p.dollars;
    if (ok) priced += 1;
    bySymbol[p.symbol] = v;
    balance += v;
  }
  return { balance, priced, bySymbol };
}
