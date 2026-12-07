// Everything the site's outside sources say about one thing on the Markets pages (a stock, fund, future, currency
// pair or coin), gathered when a person opens it. Until now most of these sources were read only for prediction-
// market questions; this shows the same reads on the asset's own page.
//   coins:   Coinbase and Binance side by side, then the crypto readers (futures funding, options, fund flows, mood).
//   others:  the volatility-index and Treasury readers where they have something to say.
//   all:     futures positioning (CFTC), short-sale volume (FINRA) and recent filings (SEC), as on the Holdings page.
//   backdrop (2026-12-07, backdrop.ts): the kept Fed, money-market, Fama-French, OECD, JODI, PortWatch and Treasury
//            figures that bear on this kind of asset, and a stock's or fund's own factor tilt.
// The readers are asked a plain question about the asset ("above today's price a week from now?"), so any chance
// they give is the market's own, for that question only. Nothing here changes a prediction or a ranking.
import type { OutsideQuestion, OutsideRead, OutsideReader } from "./outside/types.ts";
import type { ExchangeStats } from "./outside/exchange-stats.ts";
import type { BackdropItem } from "./backdrop.ts";

export type AssetRead = Pick<OutsideRead, "id" | "source" | "url" | "label" | "value" | "detail" | "asOf"> & { chance: boolean };
export type AssetContext = {
  symbol: string;
  kind: string;
  exchanges: ExchangeStats | null;
  reads: AssetRead[];
  lines: Array<{ source: string; url: string; text: string }>;
  /** The backdrop lines for this kind of asset (backdrop.ts); empty when they could not be read. */
  backdrop: BackdropItem[];
  /** The question the readers were asked, in plain words. */
  asked: string | null;
  at: string;
};

const COIN_NAMES: Record<string, string> = { BTC: "Bitcoin", ETH: "Ethereum", SOL: "Solana", XRP: "XRP", DOGE: "Dogecoin", ADA: "Cardano", LTC: "Litecoin", LINK: "Chainlink", AVAX: "Avalanche", TON: "Toncoin", BNB: "BNB", DOT: "Polkadot" };
const level = (p: number) => (p >= 1000 ? p.toLocaleString("en-US", { maximumFractionDigits: 0 }) : p >= 10 ? p.toFixed(2) : p.toPrecision(4));
const day = (ms: number) => new Date(ms).toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "America/New_York" });

/** The plain question put to the readers for one asset, or null when there is no price to ask about. */
export function assetQuestion(symbol: string, kind: string, name: string, price: number | null, now: number): OutsideQuestion | null {
  if (!(price != null && price > 0 && Number.isFinite(price))) return null;
  const closes = now + 7 * 86400_000;
  if (kind === "crypto") {
    const base = symbol.toUpperCase().replace(/-USD$/, "");
    const coin = COIN_NAMES[base] ?? name;
    return { venue: "site", title: `Will ${coin} (${base}) be above $${level(price)} on ${day(closes)}?`, category: "Crypto", closesAt: new Date(closes).toISOString(), rules: `The price of ${coin} (${base}) in US dollars.`, outcomes: [{ label: "Yes", price: null }] };
  }
  // The index readers know the indexes by name; the futures trade within a few points of them.
  const index: Record<string, string> = { "ES=F": "the S&P 500", "^GSPC": "the S&P 500", "NQ=F": "the Nasdaq-100", "^NDX": "the Nasdaq-100" };
  const what = index[symbol.toUpperCase()] ?? name;
  return { venue: "site", title: `Will ${what} close above ${level(price)} on ${day(closes)}?`, category: kind === "fx" ? "Financials" : kind === "futures" ? "Commodities" : "Financials", closesAt: new Date(closes).toISOString(), rules: `${name} (${symbol}).`, outcomes: [{ label: "Yes", price: null }] };
}

async function readersFor(kind: string): Promise<OutsideReader[]> {
  if (kind === "crypto") {
    const [a, b, c, d, e, f, g] = await Promise.all([import("./outside/crypto-funding.ts"), import("./outside/perps.ts"), import("./outside/deribit.ts"), import("./outside/deribit-options.ts"), import("./outside/etf-flows.ts"), import("./outside/crypto-sentiment.ts"), import("./outside/coingecko.ts")]);
    return [a.default, b.default, c.default, d.default, e.default, f.default, g.default];
  }
  if (kind === "equity") return [];
  const [a, b] = await Promise.all([import("./outside/cboe.ts"), import("./outside/treasury-yields.ts")]);
  return [a.default, b.default];
}

/** The site's symbol as the positioning and filings readers know it: "GC=F" is the futures root GC, "EURUSD=X" the euro, "JPY=X" the yen. */
export function contextSymbol(symbol: string, kind: string): string {
  const s = symbol.toUpperCase();
  if (kind === "futures") return s.replace(/=F$/, "");
  if (kind === "fx") return /^EUR/.test(s) ? "EUR" : /JPY/.test(s) ? "JPY" : s.replace(/=X$/, "");
  return s;
}

const capped = <T,>(p: Promise<T>, ms: number, fallback: T): Promise<T> => Promise.race([p.catch(() => fallback), new Promise<T>((resolve) => setTimeout(() => resolve(fallback), ms))]);

type Deps = {
  readers?: OutsideReader[];
  stats?: (id: string, now: number) => Promise<ExchangeStats | null>;
  lines?: () => Promise<AssetContext["lines"]>;
  backdrop?: (input: { kind: string; symbol: string; id: string; closes: Array<[string, number]> | null }) => Promise<BackdropItem[]>;
};

/** Daily closes as the page sends them: [YYYY-MM-DD, close] pairs with a positive close, at most 600 of the newest. */
export function cleanCloses(raw: unknown): Array<[string, number]> | null {
  if (!Array.isArray(raw)) return null;
  const out: Array<[string, number]> = [];
  for (const x of raw.slice(-600)) {
    if (!Array.isArray(x)) continue;
    const d = typeof x[0] === "string" && /^\d{4}-\d{2}-\d{2}$/.test(x[0]) ? x[0] : null;
    const c = typeof x[1] === "number" && Number.isFinite(x[1]) && x[1] > 0 ? x[1] : null;
    if (d && c != null) out.push([d, c]);
  }
  return out.length ? out : null;
}

/** The context for one asset. Never throws; every part that fails is simply absent. */
export async function loadAssetContext(input: { symbol: string; kind: string; name: string; price: number | null; id?: string; closes?: unknown }, now: number = Date.now(), deps: Deps = {}): Promise<AssetContext> {
  const symbol = String(input.symbol ?? "").toUpperCase().replace(/[^A-Z0-9.=^-]/g, "").slice(0, 14);
  const kind = String(input.kind ?? "").toLowerCase().replace(/[^a-z]/g, "").slice(0, 12);
  const name = String(input.name ?? "").replace(/[^\w .,&'()/-]/g, "").trim().slice(0, 80) || symbol;
  const question = assetQuestion(symbol, kind, name, input.price, now);
  const readers = deps.readers ?? (await readersFor(kind).catch(() => [] as OutsideReader[]));
  const stats = deps.stats ?? (async (id: string, t: number) => (await import("./outside/exchange-stats.ts")).exchangeStats(id, t));
  const lines =
    deps.lines ??
    (async () => {
      const { getSql } = await import("@/lib/db");
      const { holdingContext } = await import("@/lib/outside.server");
      return (await holdingContext(await getSql(), contextSymbol(symbol, kind), kind, name)).lines;
    });
  const id = String(input.id ?? symbol).toUpperCase().replace(/[^A-Z0-9.=^-]/g, "").slice(0, 14) || symbol;
  const closes = kind === "equity" || kind === "fund" ? cleanCloses(input.closes) : null;
  const backdrop =
    deps.backdrop ?? (async (b: { kind: string; symbol: string; id: string; closes: Array<[string, number]> | null }) => (await import("./backdrop.server.ts")).loadAssetBackdrop(b));
  const [exchanges, readLists, contextLines, backdropItems] = await Promise.all([
    kind === "crypto" ? capped(stats(symbol, now), 9000, null) : Promise.resolve(null),
    question ? Promise.all(readers.map((r) => capped(r(question, now), 12000, [] as OutsideRead[]))) : Promise.resolve([] as OutsideRead[][]),
    capped(lines(), 20000, [] as AssetContext["lines"]),
    capped(backdrop({ kind, symbol, id, closes }), 10000, [] as BackdropItem[]),
  ]);
  const seen = new Set<string>();
  const reads: AssetRead[] = [];
  for (const r of readLists.flat()) {
    if (!r || typeof r.label !== "string" || typeof r.value !== "string") continue;
    const key = `${r.id}|${r.label}`;
    if (seen.has(key)) continue;
    seen.add(key);
    reads.push({ id: r.id, source: r.source, url: r.url, label: r.label, value: r.value, detail: r.detail, asOf: r.asOf, chance: r.chance != null });
  }
  return { symbol, kind, exchanges, reads, lines: contextLines, backdrop: Array.isArray(backdropItems) ? backdropItems : [], asked: question && reads.some((r) => r.chance) ? question.title : null, at: new Date(now).toISOString() };
}
