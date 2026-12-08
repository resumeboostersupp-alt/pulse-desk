// The coin page's supply-and-demand arithmetic and the Explosive tab's coin readings, pure. No network, no database.
// Every reading here is context ("Untested — shown as context, not used in any score."); the Explosive board's
// registered tilt and lists are not touched (these readings are shown beside them, never added to them).
import { btcInflation, coinChipText, nextTechCatalyst, type CoinCatalyst } from "./coin-catalysts.ts";
import { fmtSignedPct } from "../components/ui/format.ts";

const n = (x: unknown): number | null => (typeof x === "number" && Number.isFinite(x) ? x : null);

/** CoinGecko /coins/markets (Demo key) supply fields, by lower-case symbol (the largest coin wins a shared symbol). */
export type SupplyRow = { id: string; symbol: string; circulating: number | null; total: number | null; max: number | null; volumeUsd: number | null; marketCap: number | null; price: number | null; updated: string | null };

export function parseSupply(json: unknown): Record<string, SupplyRow> {
  const out: Record<string, SupplyRow> = {};
  if (!Array.isArray(json)) return out;
  for (const r of json as Array<Record<string, unknown>>) {
    if (!r || typeof r.id !== "string" || typeof r.symbol !== "string") continue;
    const sym = r.symbol.toLowerCase();
    if (out[sym]) continue; // the list comes largest first
    out[sym] = { id: r.id, symbol: sym, circulating: n(r.circulating_supply), total: n(r.total_supply), max: n(r.max_supply), volumeUsd: n(r.total_volume), marketCap: n(r.market_cap), price: n(r.current_price), updated: typeof r.last_updated === "string" ? r.last_updated : null };
  }
  return out;
}

export type SupplyView = {
  circulating: number | null;
  max: number | null;
  /** Circulating as a share of the cap; null with no cap. */
  issuedShare: number | null;
  /** New coins a year as a share of circulating: computed for Bitcoin from the block reward; "–" for others. */
  inflation: number | null;
  inflationNote: string;
  /** Coinbase's 24-hour dollar volume as a share of CoinGecko's all-venue 24-hour volume. */
  coinbaseShare: number | null;
};

export function supplyView(coin: string, row: SupplyRow | null | undefined, opts: { height?: number | null; coinbaseVolumeUsd?: number | null }): SupplyView {
  const c = coin.toUpperCase();
  const circ = row?.circulating ?? null;
  const max = row?.max ?? null;
  const inflation = c === "BTC" ? btcInflation(opts.height ?? null, circ) : null;
  return {
    circulating: circ,
    max,
    issuedShare: circ != null && max != null && max > 0 ? circ / max : null,
    inflation,
    inflationNote: c === "BTC" ? (inflation != null ? "today's block reward x 52,560 blocks a year / coins in circulation" : "– needs the block height and the supply") : "– no free issuance source is read for this coin",
    coinbaseShare: opts.coinbaseVolumeUsd != null && row?.volumeUsd != null && row.volumeUsd > 0 ? Math.min(1, opts.coinbaseVolumeUsd / row.volumeUsd) : null,
  };
}

// ------------------------------------------------------------------ Explosive tab coin readings (display only)

/** The H8 rule's line, quoted from register 2026-12-06-explosive-h8-crypto-flush-history: Deribit 7-day mean funding above 0.01% per 8 hours. */
export const H8_LINE = 0.0001;

export type CoinExtra = { label: string; value: string; source: string; at: string | null };

export function coinExtras(args: {
  coin: string;
  today: string;
  deribitFunding7d?: { mean: number | null; at: string | null } | null;
  oi7d?: { change: number | null; at: string | null } | null;
  cvd24?: { imbalance: number | null; buy: number; sell: number; at: string | null } | null;
  book?: { imbalance1: number | null; at: string | null } | null;
  catalysts?: readonly CoinCatalyst[];
  h8Verdict: string;
}): CoinExtra[] {
  const out: CoinExtra[] = [];
  const pct = (x: number, d = 1) => fmtSignedPct(x, d);
  const f = args.deribitFunding7d;
  out.push({
    label: "Funding crowding (the H8 rule: Deribit 7-day mean above 0.01% per 8 hours)",
    value: f?.mean != null ? `${(f.mean * 100).toFixed(4)}% per 8 hours: ${f.mean > H8_LINE ? "crowded longs by the H8 line" : "not crowded by the H8 line"} (H8 ${args.h8Verdict})` : "–",
    source: "Deribit",
    at: f?.at ?? null,
  });
  const o = args.oi7d;
  out.push({ label: "Open interest, OKX futures (7 days)", value: o?.change != null ? pct(o.change) : "–", source: "OKX", at: o?.at ?? null });
  const v = args.cvd24;
  out.push({ label: "Volume delta, OKX spot takers (last 24 hours)", value: v?.imbalance != null ? `${pct(v.imbalance)} of taker volume (${v.buy >= v.sell ? "buyers" : "sellers"} ahead)` : "–", source: "OKX", at: v?.at ?? null });
  const b = args.book;
  out.push({ label: "Book imbalance within 1% of the mid, Coinbase", value: b?.imbalance1 != null ? `${pct(b.imbalance1)} (${b.imbalance1 >= 0 ? "more bid than offered" : "more offered than bid"})` : "–", source: "Coinbase", at: b?.at ?? null });
  const next = args.catalysts ? nextTechCatalyst(args.catalysts) : null;
  out.push({ label: "Next tech catalyst", value: next ? `${next.title} · ${coinChipText(next, args.today)}${next.confidence === "estimated" ? " (estimated)" : ""}` : "– none known in 90 days", source: next?.source ?? "site table", at: null });
  return out;
}
