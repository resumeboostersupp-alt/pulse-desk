// New York Fed Markets API, central bank liquidity swaps (markets.newyorkfed.org/api/fxs, no key): the dollars the
// Fed lends to other central banks through its standing swap lines, operation by operation. The site already reads
// SOFR, BGCR, TGCR, reverse repo and SOMA from the same API (rates-feeds.ts); this is the one simple extra.
// Primary dealer statistics are not read: their series keys change with each survey form and need a lookup first.
// Pure: no request is made here.
//
// Shape relied on (confirmed with one live request on 2026-12-05): { fxSwaps: { operations: [ { operationType,
// counterparty, currency, tradeDate, settlementDate, maturityDate, termInDays, amount, interestRate, lastUpdated } ] } },
// amount in the currency's units (US dollars here). Terms: copying allowed with attribution (see NYFED_TERMS in
// rates-feeds.ts). Context only; not used in any score.

export const FXS_URL = "https://markets.newyorkfed.org/api/fxs/usdollar/last/20.json";
export const FXS_PAGE = "https://www.newyorkfed.org/markets/desk-operations/central-bank-liquidity-swap-operations";

export type SwapOp = { counterparty: string; tradeDate: string; maturityDate: string | null; termDays: number | null; amountUsd: number; rate: number | null };
export type SwapsView = { latestTrade: string; latest: SwapOp[]; latestTotal: number; outstanding: number; ops: SwapOp[] };

const day = (x: unknown) => (typeof x === "string" && /^\d{4}-\d{2}-\d{2}/.test(x) ? x.slice(0, 10) : null);
const n = (x: unknown) => {
  const v = typeof x === "number" ? x : typeof x === "string" && x.trim() !== "" ? Number(x) : NaN;
  return Number.isFinite(v) ? v : null;
};

/** The swap operations, newest first; the latest trade day's total; and what was still outstanding on `today`. Pure. */
export function parseSwaps(json: unknown, today: string): SwapsView | null {
  const list = (json as { fxSwaps?: { operations?: unknown } } | null)?.fxSwaps?.operations;
  if (!Array.isArray(list)) return null;
  const ops: SwapOp[] = [];
  for (const raw of list) {
    const o = raw as Record<string, unknown> | null;
    if (!o) continue;
    const tradeDate = day(o.tradeDate);
    const amount = n(o.amount);
    const cp = typeof o.counterparty === "string" ? o.counterparty.trim() : "";
    if (!tradeDate || amount == null || !cp || (typeof o.currency === "string" && o.currency !== "USD")) continue;
    ops.push({ counterparty: cp, tradeDate, maturityDate: day(o.maturityDate), termDays: n(o.termInDays), amountUsd: amount, rate: n(o.interestRate) });
  }
  if (!ops.length) return null;
  ops.sort((a, b) => b.tradeDate.localeCompare(a.tradeDate) || b.amountUsd - a.amountUsd);
  const latestTrade = ops[0].tradeDate;
  const latest = ops.filter((o) => o.tradeDate === latestTrade);
  const outstanding = ops.filter((o) => o.tradeDate <= today && (o.maturityDate ?? "") > today).reduce((s, o) => s + o.amountUsd, 0);
  return { latestTrade, latest, latestTotal: latest.reduce((s, o) => s + o.amountUsd, 0), outstanding, ops };
}
