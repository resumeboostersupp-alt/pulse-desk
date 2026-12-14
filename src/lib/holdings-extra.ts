// The pure parts of the Holdings section's extras: the stored earnings value read back, and each holding's row
// figures. Pure (split-after.ts is pure too), so it runs in the browser and under node's test runner alike.
import type { HoldingExtra } from "./holdings-extra.server.ts";
import { splitFactorAfter } from "./split-after.ts";

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
const day = (x: unknown): string | null => (typeof x === "string" && /^\d{4}-\d{2}-\d{2}$/.test(x) && Number.isFinite(Date.parse(x)) ? x : null);
const iso = (x: unknown): string | null => {
  const t = typeof x === "string" ? Date.parse(x) : NaN;
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
};

/** The stored earnings-outlook value to what the row shows. Anything not the expected shape is null. Pure. */
export function earningsFrom(value: unknown): HoldingExtra["earnings"] {
  try {
    const v = asJson<{ at?: unknown; next?: { date?: unknown; timing?: unknown; fiscalQuarter?: unknown } | null }>(value);
    const readAt = iso(v?.at);
    if (!readAt) return null;
    const next = v.next && typeof v.next === "object" ? v.next : null;
    return { date: day(next?.date), timing: typeof next?.timing === "string" ? next.timing : null, quarter: typeof next?.fiscalQuarter === "string" ? next.fiscalQuarter : null, readAt };
  } catch {
    return null;
  }
}

export type PositionInput = { id: string; symbol: string; kind: string; paid: number; /** The day the holding was added (YYYY-MM-DD). */ since?: string };
export type PositionRow = {
  id: string;
  symbol: string;
  /** Price now from the site's price board, or null when the board has no price for it. */
  price: number | null;
  /** Change since the price paid, as a fraction, or null. */
  sincePaid: number | null;
  /** Share of the list by count (each holding counts once): holdings here carry no quantity. */
  countShare: number;
};

/**
 * Each holding's row figures. Holdings are kept as a price paid without a quantity, so a money value and a share of
 * money cannot be worked out; the share given is by count, and the page says so. Pure.
 */
export function positionRows(holdings: PositionInput[], prices: Array<{ id: string; price: number }>, splitsOf: (symbol: string) => ReadonlyArray<{ day: string; factor: number }> | undefined = () => undefined, today: string = new Date().toISOString().slice(0, 10)): PositionRow[] {
  const by = new Map(prices.filter((q) => Number.isFinite(q.price) && q.price > 0).map((q) => [q.id, q.price]));
  const n = holdings.length;
  return holdings.map((h) => {
    const price = by.get(h.id) ?? null;
    // dataaudit9 stage B: the price paid on today's share basis (a 2-for-1 since the holding was added halves it).
    const f = h.since ? splitFactorAfter(splitsOf(h.symbol.toUpperCase()) ?? null, h.since, today) : 1;
    const paid = Number.isFinite(h.paid) && h.paid > 0 ? h.paid / (f > 0 ? f : 1) : null;
    return { id: h.id, symbol: h.symbol, price, sincePaid: price != null && paid != null ? price / paid - 1 : null, countShare: n ? 1 / n : 0 };
  });
}

