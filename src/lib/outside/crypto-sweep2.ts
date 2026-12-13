// Free-data sweep 2 (2026-12-06), Crypto, Futures and Live tabs. Pure parsers, no request here.
//
//  - DefiLlama stablecoins (stablecoins.llama.fi/stablecoins, no key): every stablecoin's supply now, a day, a week
//    and a month ago. About 600 KB; read every six hours. Shape confirmed live on 2026-12-05.
//  - DefiLlama chains and DEX volume (api.llama.fi/v2/chains and /overview/dexs, no key): money locked per chain, and
//    exchange volume on decentralised exchanges with day, week and month changes. The DEX overview is about 2.7 MB,
//    read every six hours. Shapes confirmed live on 2026-12-05. DefiLlama's API is free and open; it is credited by
//    name (LLAMA_CREDIT). No terms page was read.
//  - Deribit futures (www.deribit.com/api/v2/public/get_book_summary_by_currency?kind=future, no key; the site
//    already reads Deribit options and volatility): mark price of every dated BTC and ETH future against the index,
//    giving the basis curve. Shape confirmed live on 2026-12-05.
//  - OKX liquidations (www.okx.com/api/v5/public/liquidation-orders, no key; the site already reads OKX statistics):
//    the last 100 forced closes in the BTC-USDT and ETH-USDT perpetuals. Contract sizes (0.01 BTC, 0.1 ETH) confirmed
//    from OKX's instrument list on 2026-12-05. A long position closed by force shows as posSide "long".
// Context only; not used in any score.

import { num } from "./feed-parse.ts";

export const LLAMA_STABLES_URL = "https://stablecoins.llama.fi/stablecoins?includePrices=false";
export const LLAMA_CHAINS_URL = "https://api.llama.fi/v2/chains";
export const LLAMA_DEXS_URL = "https://api.llama.fi/overview/dexs?excludeTotalDataChart=true&excludeTotalDataChartBreakdown=true&dataType=dailyVolume";
export const LLAMA_PAGE = "https://defillama.com/stablecoins";
export const LLAMA_CREDIT = "Data: DefiLlama.";

const usdOf = (x: unknown) => num((x as { peggedUSD?: unknown } | null)?.peggedUSD);
// Percent points to two decimals: the day change is shown to 0.01 (a one-decimal round showed +0.13% as "+0.10%").
export const pctCh = (now: number, then: number | null) => (then != null && then > 0 ? Math.round((now / then - 1) * 10000) / 100 : null);

export type StablesView = {
  total: number;
  change1d: number | null;
  change7d: number | null;
  change30d: number | null;
  top: Array<{ symbol: string; name: string; supply: number; change7d: number | null; change30d: number | null; share: number }>;
};

/** Dollar-pegged stablecoin supply, total and the six largest. Null when nothing parses. Pure. */
export function parseStables(json: unknown): StablesView | null {
  const xs = (json as { peggedAssets?: unknown } | null)?.peggedAssets;
  if (!Array.isArray(xs)) return null;
  let total = 0, d = 0, w = 0, m = 0;
  const coins: StablesView["top"] = [];
  for (const a of xs as Array<Record<string, unknown>>) {
    if (a.pegType !== "peggedUSD") continue;
    const now = usdOf(a.circulating);
    if (now == null || now <= 0) continue;
    const pd = usdOf(a.circulatingPrevDay), pw = usdOf(a.circulatingPrevWeek), pm = usdOf(a.circulatingPrevMonth);
    total += now;
    d += pd ?? now;
    w += pw ?? now;
    m += pm ?? now;
    coins.push({ symbol: String(a.symbol ?? ""), name: String(a.name ?? ""), supply: now, change7d: pctCh(now, pw), change30d: pctCh(now, pm), share: 0 });
  }
  if (total <= 0) return null;
  coins.sort((a, b) => b.supply - a.supply);
  return {
    total,
    change1d: pctCh(total, d),
    change7d: pctCh(total, w),
    change30d: pctCh(total, m),
    top: coins.slice(0, 6).map((c) => ({ ...c, share: Math.round((c.supply / total) * 1000) / 10 })),
  };
}

export type ChainsView = { total: number; top: Array<{ name: string; tvl: number; share: number }> };

/** Money locked in DeFi, total and the eight largest chains. Pure. */
export function parseChains(json: unknown): ChainsView | null {
  if (!Array.isArray(json)) return null;
  const xs = (json as Array<Record<string, unknown>>).map((c) => ({ name: String(c.name ?? ""), tvl: num(c.tvl) ?? 0 })).filter((c) => c.name && c.tvl > 0);
  const total = xs.reduce((s, c) => s + c.tvl, 0);
  if (total <= 0) return null;
  xs.sort((a, b) => b.tvl - a.tvl);
  return { total, top: xs.slice(0, 8).map((c) => ({ ...c, share: Math.round((c.tvl / total) * 1000) / 10 })) };
}

export type DexView = {
  total24h: number;
  change1d: number | null;
  total7d: number | null;
  change7dOver7d: number | null;
  total30d: number | null;
  change30dOver30d: number | null;
  top: Array<{ name: string; volume24h: number; change7d: number | null }>;
  /** Prediction markets DefiLlama counts among DEXs (Kalshi): kept out of `top`, still inside its totals. */
  prediction?: { names: string[]; volume24h: number };
};

/** DefiLlama files prediction markets (Kalshi) under DEX volume; they are not exchanges of coins (dataaudit M30). */
const isPrediction = (p: Record<string, unknown>) => /prediction/i.test(String(p.category ?? ""));

/** DEX volume totals and the five busiest exchanges in the last day. Pure. */
export function parseDexs(json: unknown): DexView | null {
  const j = json as Record<string, unknown> | null;
  const t = num(j?.total24h);
  if (!j || t == null || t <= 0) return null;
  const ps = Array.isArray(j.protocols) ? (j.protocols as Array<Record<string, unknown>>) : [];
  return {
    total24h: t,
    change1d: num(j.change_1d),
    total7d: num(j.total7d),
    change7dOver7d: num(j.change_7dover7d),
    total30d: num(j.total30d),
    change30dOver30d: num(j.change_30dover30d),
    prediction: (() => {
      const pm = ps.filter(isPrediction).map((p) => ({ name: String(p.displayName ?? p.name ?? ""), v: num(p.total24h) ?? 0 })).filter((p) => p.name && p.v > 0);
      return { names: pm.map((p) => p.name), volume24h: pm.reduce((a, p) => a + p.v, 0) };
    })(),
    top: ps
      .filter((p) => !isPrediction(p))
      .map((p) => ({ name: String(p.displayName ?? p.name ?? ""), volume24h: num(p.total24h) ?? 0, change7d: num(p.change_7d) }))
      .filter((p) => p.name && p.volume24h > 0)
      .sort((a, b) => b.volume24h - a.volume24h)
      .slice(0, 5),
  };
}

// ---------------------------------------------------------------- Deribit basis curve

export const DERIBIT_COINS = ["BTC", "ETH"] as const;
export const deribitFuturesUrl = (coin: string) => `https://www.deribit.com/api/v2/public/get_book_summary_by_currency?currency=${coin}&kind=future`;
export const DERIBIT_FUT_PAGE = "https://www.deribit.com/futures/BTC";

const MON: Record<string, number> = { JAN: 0, FEB: 1, MAR: 2, APR: 3, MAY: 4, JUN: 5, JUL: 6, AUG: 7, SEP: 8, OCT: 9, NOV: 10, DEC: 11 };

/** Expiry of a Deribit future from its name, e.g. BTC-29JAN27 → 2027-01-29 08:00 UTC (ms). Null for the perpetual. */
export function deribitExpiry(name: string): number | null {
  const m = /-(\d{1,2})([A-Z]{3})(\d{2})$/.exec(name);
  if (!m || MON[m[2]] == null) return null;
  return Date.UTC(2000 + Number(m[3]), MON[m[2]], Number(m[1]), 8);
}

export type BasisView = {
  coin: string;
  index: number;
  perpPremium: number | null;
  perpVolumeUsd: number | null;
  curve: Array<{ name: string; expiry: string; days: number; mark: number; basis: number; annualised: number | null; openInterestUsd: number | null }>;
};

/** Every dated future's premium to the index; annualised from a week out. Null without an index. Pure. */
export function parseBasis(json: unknown, coin: string, nowMs: number): BasisView | null {
  const r = (json as { result?: unknown } | null)?.result;
  if (!Array.isArray(r)) return null;
  const rows = r as Array<Record<string, unknown>>;
  const index = rows.map((x) => num(x.estimated_delivery_price)).find((x): x is number => x != null && x > 0);
  if (!index) return null;
  const perp = rows.find((x) => String(x.instrument_name).endsWith("-PERPETUAL"));
  const perpMark = num(perp?.mark_price);
  const curve: BasisView["curve"] = [];
  for (const x of rows) {
    const name = String(x.instrument_name ?? "");
    const exp = deribitExpiry(name);
    const mark = num(x.mark_price);
    if (exp == null || mark == null || exp <= nowMs) continue;
    const days = (exp - nowMs) / 86400_000;
    const basis = (mark / index - 1) * 100;
    // Deribit BTC and ETH inverse futures quote open interest in USD.
    curve.push({ name, expiry: new Date(exp).toISOString().slice(0, 10), days: Math.round(days * 10) / 10, mark, basis: Math.round(basis * 100) / 100, annualised: days >= 7 ? Math.round(basis * (365 / days) * 100) / 100 : null, openInterestUsd: num(x.open_interest) });
  }
  curve.sort((a, b) => a.days - b.days);
  return { coin, index, perpPremium: perpMark != null ? Math.round((perpMark / index - 1) * 10000) / 100 : null, perpVolumeUsd: num(perp?.volume_usd), curve };
}

// ---------------------------------------------------------------- OKX liquidations

export const OKX_LIQ = [
  { coin: "BTC", family: "BTC-USDT", ctVal: 0.01 },
  { coin: "ETH", family: "ETH-USDT", ctVal: 0.1 },
] as const;
export const okxLiqUrl = (family: string) => `https://www.okx.com/api/v5/public/liquidation-orders?instType=SWAP&instFamily=${family}&state=filled&limit=100`;
export const OKX_LIQ_PAGE = "https://www.okx.com/trade-swap/btc-usdt-swap";

export type LiqView = {
  coin: string;
  count: number;
  /** Minutes from the oldest to the newest forced close read. */
  minutes: number;
  newest: string;
  longUsd: number;
  shortUsd: number;
  largest: { side: "long" | "short"; usd: number; price: number; time: string } | null;
};

/** The last forced closes on one OKX perpetual, longs against shorts in dollars. Null when none parse. Pure. */
export function parseLiquidations(json: unknown, coin: string, ctVal: number): LiqView | null {
  const j = json as { code?: unknown; data?: unknown } | null;
  if (!j || String(j.code) !== "0" || !Array.isArray(j.data)) return null;
  const det = (j.data as Array<{ details?: unknown }>).flatMap((d) => (Array.isArray(d.details) ? (d.details as Array<Record<string, unknown>>) : []));
  let longUsd = 0, shortUsd = 0, tMin = Infinity, tMax = -Infinity, count = 0;
  let largest: LiqView["largest"] = null;
  for (const d of det) {
    const sz = num(d.sz), px = num(d.bkPx), ts = num(d.ts);
    const side = d.posSide === "long" ? "long" : d.posSide === "short" ? "short" : null;
    if (sz == null || px == null || ts == null || !side) continue;
    const usd = sz * ctVal * px;
    if (side === "long") longUsd += usd;
    else shortUsd += usd;
    count++;
    tMin = Math.min(tMin, ts);
    tMax = Math.max(tMax, ts);
    if (!largest || usd > largest.usd) largest = { side, usd, price: px, time: new Date(ts).toISOString() };
  }
  if (!count) return null;
  return { coin, count, minutes: Math.round((tMax - tMin) / 60000), newest: new Date(tMax).toISOString(), longUsd, shortUsd, largest };
}
