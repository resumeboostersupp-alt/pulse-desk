// The Crypto tab's "whole market at a glance" card (crypto round 2, 2026-12-07): Bitcoin's share of all crypto value,
// dollar stablecoin supply, funding, futures premium, open futures bets and US bitcoin fund flows, each from the reader
// the site already has (kept copies at each feed's own cadence; this file asks no host of its own). It leads with the
// plain answer the crypto drivers test gives about direction (2026-12-07-crypto-drivers-history), read from its file.
import type { FeedDeps, FeedView } from "./feed-cache.server.ts";

export type Fig = { value: number | null; at: string | null; source: string; note: string | null };
export type CryptoGlance = {
  plain: { lead: string; trust: string; tone: "pass" | "fail" | "open" };
  btcShare: Fig;
  totalValue: Fig;
  totalChange24h: Fig;
  stables: Fig & { change7d: number | null; change30d: number | null };
  funding: Array<{ coin: string; mean7d: number | null; at: string | null; source: string }>;
  premium: Array<{ coin: string; perp: number | null; annualised: number | null; contract: string | null; at: string | null; source: string }>;
  openBets: Array<{ coin: string; usd: number | null; weekAgo: number | null; at: string | null; source: string }>;
  etf: { sum5: number | null; sum20: number | null; through: string | null; at: string | null; source: string } | null;
  unlocks: string;
};

const fig = (v: number | null | undefined, f: FeedView<unknown> | null | undefined, source: string): Fig => ({ value: typeof v === "number" && Number.isFinite(v) ? v : null, at: f?.readAt ?? null, source, note: f?.note ?? f?.off ?? null });
const settle = async <T,>(p: Promise<T>): Promise<T | null> => p.catch(() => null);

/** The crypto drivers test's plain answer about direction, read from its own results file. */
export async function driversPlain(): Promise<CryptoGlance["plain"]> {
  try {
    const r = (await import("./crypto-drivers-results.ts")).cryptoDriversResults;
    const passedDirection = r.arms.filter((a) => a.verdict === "PASS");
    if (passedDirection.length) return { tone: "pass", trust: "Passed a registered test (in part)", lead: `Some market-wide readings passed a test for direction: ${passedDirection.map((a) => `${a.arm === "A" ? "the owner's weights" : "the walk-forward model"} over ${a.h} days`).join(", ")}. The coin pages show those chances.` };
    return { tone: "fail", trust: "Tested, no edge", lead: "Up or down? These market-wide readings cannot tell you. Funding, stablecoin supply, fear and greed, the dollar, rates, network use and trading volume were tested together on six years of coin prices (2026-12-07-crypto-drivers-history): over 1, 7 and 30 days they told rises from falls no better than the plain share of up days. They describe the market now, not where it goes." };
  } catch {
    return { tone: "open", trust: "Untested", lead: "Up or down? These readings describe the market now; their test result could not be read just now." };
  }
}

export async function loadCryptoGlance(deps: FeedDeps = {}): Promise<CryptoGlance> {
  const sql = deps.sql ?? (await (await import("./db.ts")).getSql());
  const d = { ...deps, sql };
  const [drivers, desk, sweep2, deriv, net] = await Promise.all([import("./crypto-drivers.server.ts"), import("./coin-desk.server.ts"), import("./free-sweep-2.server.ts"), import("./crypto-derivatives.server.ts"), import("./bitcoin-network.server.ts")]);
  const [plain, paprika, stables, funding, basis, okx, etf] = await Promise.all([
    driversPlain(),
    settle(drivers.loadPaprika(d)),
    settle(sweep2.loadStables(d)),
    settle(desk.loadDeribitFunding7d(d)),
    settle(sweep2.loadBasis(d)),
    settle(deriv.loadOkxPositioning(d)),
    settle(net.loadEtfFlows(d)),
  ]);
  const pg = paprika?.data ?? null;
  const st = stables?.data ?? null;
  return {
    plain,
    btcShare: fig(pg?.btcDominance, paprika, "CoinPaprika"),
    totalValue: fig(pg?.marketCap, paprika, "CoinPaprika"),
    totalChange24h: fig(pg?.marketCapChange24h, paprika, "CoinPaprika"),
    stables: { ...fig(st?.total, stables, "DefiLlama"), change7d: st?.change7d ?? null, change30d: st?.change30d ?? null },
    funding: ["BTC", "ETH"].map((coin) => ({ coin, mean7d: funding?.data?.[coin]?.mean ?? null, at: funding?.readAt ?? null, source: "Deribit" })),
    premium: ["BTC", "ETH"].map((coin) => {
      const b = basis?.data?.find((x) => x.coin === coin) ?? null;
      const next = b?.curve.filter((c) => c.days >= 7).sort((x, y) => x.days - y.days)[0] ?? null;
      return { coin, perp: b?.perpPremium ?? null, annualised: next?.annualised ?? null, contract: next?.name ?? null, at: basis?.readAt ?? null, source: "Deribit" };
    }),
    openBets: ["BTC", "ETH"].map((coin) => {
      const o = okx?.data?.find((x) => x.coin === coin) ?? null;
      return { coin, usd: o?.openInterest ?? null, weekAgo: o?.openInterestWeekAgo ?? null, at: okx?.readAt ?? null, source: "OKX" };
    }),
    etf: etf?.data ? { sum5: etf.data.sum5, sum20: etf.data.sum20, through: etf.data.updatedThrough, at: etf.readAt, source: "TFTC ETF tracker" } : null,
    unlocks: "No free source for token unlock dates: DefiLlama's unlock data is on its paid plan and Token Unlocks is paid (the owner's decision).",
  };
}
