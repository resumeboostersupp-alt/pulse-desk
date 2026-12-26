// e2e9 brief item 2: Kraken coins' 24-hour change (e2e3, coin-day-base.ts), worked again from the stored rows: the board's
// kv copy (its price and change for each Kraken coin, and when it was read) against the kept half-hourly samples. A row
// marked rolling-24h should be price / base24(samples, its read minute) - 1 exactly; a row marked utc-day should have no
// sample within 45 minutes of 24 hours before. Pure.
import { base24, type DaySamples } from "../e2e3/coin-day-base.ts";

export type BoardRow = { id: string; symbol?: string; price: number; change: number; venue?: string; dayBasis?: string; kind?: string };
export type CoinCheck = { id: string; basis: string | null; change: number; recomputed: number | null; baseAt: string | null; agrees: boolean; why: string };

export function checkCoinBasis(board: { at: number; rows: readonly BoardRow[] } | null, samples: DaySamples | null): { at: string | null; coins: number; rolling: number; utcDay: number; agree: number; rows: CoinCheck[]; samples: Record<string, { n: number; oldest: string | null; newest: string | null }> } {
  const rows: CoinCheck[] = [];
  const at = board?.at ?? null;
  const minute = at != null ? Math.floor(at / 60000) * 60000 : null;
  for (const r of board?.rows ?? []) {
    if (r.venue !== "kraken") continue;
    const b = minute != null && samples ? base24(samples, r.id, minute) : null;
    const recomputed = b ? r.price / b.price - 1 : null;
    const basis = r.dayBasis ?? null;
    let agrees: boolean;
    let why: string;
    if (basis === "rolling-24h") {
      agrees = recomputed != null && Math.abs(recomputed - r.change) <= 1e-9;
      why = recomputed == null ? "marked 24 hours but no kept sample near 24 hours before its read (another instance's samples, or merged later)" : agrees ? "price over the kept sample 24 hours before" : "differs from price over the kept sample";
    } else {
      agrees = b == null;
      why = b == null ? "no sample near 24 hours before: Kraken's own since-00:00 figure, as marked" : "a kept sample now exists for that time (merged after the read)";
    }
    rows.push({ id: r.id, basis, change: r.change, recomputed, baseAt: b ? new Date(b.at).toISOString() : null, agrees, why });
  }
  const per: Record<string, { n: number; oldest: string | null; newest: string | null }> = {};
  for (const [id, list] of Object.entries(samples ?? {})) {
    const ts = (Array.isArray(list) ? list : []).map((s) => Number(s?.[0])).filter(Number.isFinite).sort((a, b) => a - b);
    per[id] = { n: ts.length, oldest: ts.length ? new Date(ts[0]).toISOString() : null, newest: ts.length ? new Date(ts[ts.length - 1]).toISOString() : null };
  }
  return { at: at != null ? new Date(at).toISOString() : null, coins: rows.length, rolling: rows.filter((r) => r.basis === "rolling-24h").length, utcDay: rows.filter((r) => r.basis === "utc-day").length, agree: rows.filter((r) => r.agrees).length, rows, samples: per };
}
