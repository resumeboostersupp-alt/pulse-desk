// Pyth Pro (the owner's key, PYTH_DATA_KEY) as a second real-time source behind the Yahoo stream. A symbol the site
// already streams from Yahoo is also asked of Pyth when Pyth carries the same instrument: US stocks and funds (with
// pre-market, after-hours and overnight trading), the currency pairs Pyth lists, and, once their units were checked
// against Yahoo's, the dollar index and Treasury yields (PYTH_CHECKED_OTHER). Never a near match: Pyth's gold is spot
// gold, not the COMEX future GC=F, and its oil feeds are inactive, so neither is mapped. The newer tick of the two
// sources wins (newerQuote), and a Pyth price that was only carried forward keeps its own update time, so it is never
// shown as a fresh trade.
//
// Endpoints (docs.pyth.network/pro, read 2026-12-07): stream wss://pyth-lazer-{0,1,2}.dourolabs.app/v1/stream with the
// browser token in the protocol list ["pyth-lazer-auth", token]; the token is minted on the server (pyth.server.ts) so
// the key never reaches the browser.

import { PYTH_EQUITY, PYTH_FX, PYTH_OTHER } from "./pyth-feeds-data.ts";

export const PYTH_STREAM_URL = "wss://pyth-lazer-0.dourolabs.app/v1/stream";
export const PYTH_LATEST_URL = "https://pyth-lazer-0.dourolabs.app/v1/latest_price";
export const PYTH_TOKEN_URL = "https://pyth.dourolabs.app/auth/token";
/** Every mapped feed allows 200 ms or slower (pyth-feeds-data.ts keeps only those). */
export const PYTH_CHANNEL = "fixed_rate@200ms";
export const PYTH_PROPERTIES = ["price", "exponent", "marketSession", "feedUpdateTimestamp"] as const;
/** One subscription carries the tab's whole Pyth list; it is replaced when the list changes. */
export const PYTH_SUBSCRIPTION_ID = 1;

/**
 * Yahoo ids whose Pyth feed was compared with Yahoo's price before being turned on (units and scale). Empty until the
 * daily check's Pyth read showed them side by side.
 */
export const PYTH_CHECKED_OTHER: Readonly<Record<string, string>> = {};

/**
 * Spot gold and silver, priced only by Pyth (Yahoo has no spot symbol for them; GC=F and SI=F are the futures). The
 * ids are the site's own: XAUUSD=X and XAGUSD=X. Metal.XAU/USD is 346 and Metal.XAG/USD 345 in Pyth's list.
 */
export const PYTH_METAL: Readonly<Record<string, number>> = { "XAUUSD=X": 346, "XAGUSD=X": 345 };

/**
 * Coins as the site streams them from Coinbase (BTC-USD), with Pyth's spot feed for the same coin in dollars
 * (Crypto.BTC/USD is 1, read from pyth.dourolabs.app/v1/symbols 2026-12-07). These are the coins the owner's plan
 * covers; a coin outside the plan is dropped by the entitlement list anyway.
 */
export const PYTH_COIN: Readonly<Record<string, number>> = {
  "BTC-USD": 1,
  "ETH-USD": 2,
  "PYTH-USD": 3,
  "SOL-USD": 6,
  "USDC-USD": 7,
  "USDT-USD": 8,
  "SUI-USD": 11,
  "DOGE-USD": 13,
  "XRP-USD": 14,
  "BNB-USD": 15,
  "WBTC-USD": 103,
  "HYPE-USD": 110,
  "JITOSOL-USD": 458,
  "STETH-USD": 572,
};

/** The Pyth Pro feed id for a coin as the site streams it from Coinbase; null when not mapped. */
export function pythCoinIdFor(coinbaseId: string): number | null {
  return PYTH_COIN[coinbaseId.trim().toUpperCase()] ?? null;
}

/** The Pyth Pro feed id for a symbol as the site streams it from Yahoo; null when Pyth has no same instrument. */
export function pythIdFor(yahooId: string): number | null {
  const id = yahooId.trim().toUpperCase();
  if (!id) return null;
  if (PYTH_METAL[id] != null) return PYTH_METAL[id];
  const other = PYTH_CHECKED_OTHER[id];
  if (other) return PYTH_OTHER[other] ?? null;
  if (id.endsWith("=X") || /^[A-Z]{6}$/.test(id)) {
    const letters = id.replace(/=X$/, "");
    const pair = letters.length === 3 ? `USD${letters}` : letters;
    if (/^[A-Z]{6}$/.test(pair) && PYTH_FX[pair] != null) return PYTH_FX[pair];
    // A six-letter id that is not a listed pair may still be a stock ticker (GOOGL is five; none of the six-letter
    // tickers collide with a Pyth pair, but fall through to the stock map to be sure).
    if (id.endsWith("=X")) return null;
  }
  if (/^[A-Z][A-Z0-9-]{0,9}$/.test(id) && PYTH_EQUITY[id] != null) return PYTH_EQUITY[id];
  return null;
}

/** Pyth's market session as Yahoo's session number (0 pre-market, 1 regular, 2 after hours, 3 overnight); null otherwise. */
export function sessionOfPyth(s: unknown): number | null {
  switch (typeof s === "string" ? s.toLowerCase().replace(/[_\s-]/g, "") : "") {
    case "premarket":
      return 0;
    case "regular":
      return 1;
    case "postmarket":
      return 2;
    case "overnight":
      return 3;
    default:
      return null;
  }
}

export type PythTick = { feedId: number; price: number; asOf: number; session: number | null };

const num = (v: unknown): number | null => {
  const n = typeof v === "string" ? Number(v) : typeof v === "number" ? v : NaN;
  return Number.isFinite(n) ? n : null;
};

/**
 * Reads one stream message (type "streamUpdated", parsed JSON) or a latest_price answer into ticks. The price is
 * price x 10^exponent. The time is the feed's own last update (feedUpdateTimestamp, microseconds), so a price carried
 * forward keeps the time it last changed; the message time is used only when that is missing. A feed with no price
 * yet, or with a non-positive one, is left out.
 */
export function readPythMessage(data: string | unknown): PythTick[] {
  let msg: unknown = data;
  if (typeof data === "string") {
    try {
      msg = JSON.parse(data);
    } catch {
      return [];
    }
  }
  const parsed = (msg as { parsed?: { timestampUs?: unknown; priceFeeds?: unknown } } | null)?.parsed;
  if (!parsed || !Array.isArray(parsed.priceFeeds)) return [];
  const msgUs = num(parsed.timestampUs);
  const out: PythTick[] = [];
  for (const f of parsed.priceFeeds as Array<Record<string, unknown>>) {
    const feedId = num(f?.priceFeedId);
    const raw = num(f?.price);
    const exp = num(f?.exponent);
    if (feedId == null || raw == null || exp == null) continue;
    // Divide for a negative exponent: 35000000 / 10^5 is exactly 350, where 35000000 x 10^-5 is not.
    const price = exp < 0 ? raw / 10 ** -exp : raw * 10 ** exp;
    if (!(price > 0) || !Number.isFinite(price)) continue;
    const us = num(f.feedUpdateTimestamp) ?? msgUs;
    if (us == null || !(us > 0)) continue;
    out.push({ feedId, price, asOf: Math.floor(us / 1000), session: sessionOfPyth(f.marketSession) });
  }
  return out;
}

/** The frames that make the socket carry exactly `feedIds`: drop the old subscription, then subscribe to the list. */
export function pythSubscriptionFrames(feedIds: readonly number[], hadSubscription: boolean): string[] {
  const out: string[] = [];
  if (hadSubscription) out.push(JSON.stringify({ type: "unsubscribe", subscriptionId: PYTH_SUBSCRIPTION_ID }));
  const ids = [...new Set(feedIds)].sort((a, b) => a - b);
  if (ids.length) {
    out.push(
      JSON.stringify({
        type: "subscribe",
        subscriptionId: PYTH_SUBSCRIPTION_ID,
        priceFeedIds: ids,
        properties: PYTH_PROPERTIES,
        formats: [],
        channel: PYTH_CHANNEL,
        deliveryFormat: "json",
        jsonBinaryEncoding: "hex",
        parsed: true,
        ignoreInvalidFeeds: true,
      }),
    );
  }
  return out;
}
