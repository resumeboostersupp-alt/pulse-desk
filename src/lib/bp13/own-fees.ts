// bp13 (beat the price, round 13, 2026-12-28): own-fees-v1, our own price-free chance held to what a bet would cost.
// Registers: 2026-12-28-bp13-weather-after-fees-forward and -props-after-fees-forward (forward, counts only until a
// look), 2026-12-28-bp13-own-chance-after-fees-history (scored once on rows already graded).
// The flag rule is the site's frozen one (bet-models/mismatch.ts flagFor), our chance as the centre and 5 points either
// way as its range. The price is never read into our chance. Shown nowhere as a bet, never a BUY. Pure.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import { flagFor, MAX_QUOTE_AGE_MS } from "../bet-models/mismatch.ts";
import { clustered } from "../bp2/scoreboard.ts";

export const ownFees = {
  version: "own-fees-v1",
  weatherId: "2026-12-28-bp13-weather-after-fees-forward",
  propsId: "2026-12-28-bp13-props-after-fees-forward",
  historyId: "2026-12-28-bp13-own-chance-after-fees-history",
  /** Half the width of the range put around our chance (the Weather family's registered floor). */
  range: 0.05,
} as const;

export type FeeFields = { bid?: number; ask?: number; feesV?: string; feesSide?: "yes" | "no"; feesCost?: number };
const cents = (x: number) => Math.round(x * 1e4) / 1e4;

/** What a row stores: the quote its price was made from and, when the rule flags it, the side and its cost with the fee. */
export function feeFields(ours: number | null | undefined, bid: number | null | undefined, ask: number | null | undefined, quoteAt: string | null | undefined, writeAt: number): FeeFields {
  if (typeof bid !== "number" || typeof ask !== "number" || !Number.isFinite(bid) || !Number.isFinite(ask)) return {};
  const out: FeeFields = { bid: cents(bid), ask: cents(ask), feesV: ownFees.version };
  const age = quoteAt ? writeAt - Date.parse(quoteAt) : NaN;
  if (!(age >= -60_000 && age <= MAX_QUOTE_AGE_MS)) return out;
  if (typeof ours !== "number" || !Number.isFinite(ours) || ours < 0 || ours > 1) return out;
  const flag = flagFor("kalshi", { p: ours, low: Math.max(0, ours - ownFees.range), high: Math.min(1, ours + ownFees.range) }, { bid, ask, feeRate: null });
  return flag ? { ...out, feesSide: flag.side, feesCost: cents(flag.cost) } : out;
}

export type Flagged = { day: string; side: "yes" | "no"; cost: number; yes: boolean };
export type FeesCell = { flags: number; days: number; mean: number | null; se: number | null; t: number | null; halves: [number | null, number | null]; won: number | null; costMean: number | null };

/** Mean result per flagged share after the fee, clustered by due day, and each half of the due days. */
export function feesCell(rows: Flagged[]): FeesCell {
  const res = (r: Flagged) => ((r.side === "yes") === r.yes ? 1 : 0) - r.cost;
  const avg = (xs: number[]) => (xs.length ? xs.reduce((a, x) => a + x, 0) / xs.length : null);
  const byDay = new Map<string, number[]>();
  for (const r of rows) byDay.set(r.day, [...(byDay.get(r.day) ?? []), res(r)]);
  const days = [...byDay.keys()].sort();
  const first = new Set(days.slice(0, Math.floor(days.length / 2)));
  const c = clustered(byDay);
  return {
    flags: rows.length, days: days.length, mean: avg(rows.map(res)), se: c?.se ?? null, t: c?.t ?? null,
    halves: [avg(rows.filter((r) => first.has(r.day)).map(res)), avg(rows.filter((r) => !first.has(r.day)).map(res))],
    won: avg(rows.map((r) => ((r.side === "yes") === r.yes ? 1 : 0))), costMean: avg(rows.map((r) => r.cost)),
  };
}
