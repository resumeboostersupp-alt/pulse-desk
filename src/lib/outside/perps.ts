// Hyperliquid (a large on-chain futures exchange, public info endpoint, no key) for price questions about coins the
// site has no options market for: Solana, XRP, Dogecoin, Hyperliquid's own HYPE, Zcash, BNB and a few others.
// Bitcoin and Ethereum are left to the Deribit, OKX and Coinbase readers.
//
// Two reads, both context with no chance attached:
//  1. The coin's price on Hyperliquid's never-expiring futures ("perpetuals"), the change over the last day, the
//     funding rate (what traders betting on a rise pay those betting on a fall each hour) and the open interest (how
//     much money is riding on bets that are still open).
//  2. For questions settled by the price at one moment, how far the coin has typically moved in a day over the last
//     30 days, scaled to the time left as a plain bell curve. This is a figure from past swings only: the site's audit
//     found single-swing bell curves biased (too sure near the price, wrong on big falls), so no chance is given.
//
// Requests: the whole market list (one POST, kept for a minute, shared by every question) and the coin's daily
// candles (one POST per coin, kept for an hour). At most two per question.

import { politeFetch } from "../polite-fetch.ts";
import type { OutsideQuestion, OutsideRead, OutsideReader } from "./types.ts";
import { fmtNumber, leadingLevel, plausibleLevel, questionMode } from "./cboe.ts";
import { realisedDailySwing } from "./crypto-funding.ts";

export const INFO_URL = "https://api.hyperliquid.xyz/info";
const HEADERS = { "User-Agent": "PulseDesk/1.0", Accept: "application/json", "Content-Type": "application/json" };
const DAY_MS = 86400000;

/**
 * The coins this reader speaks for: Hyperliquid's ticker, the name shown, the coin's full name (enough on its own in
 * a crypto question) and its bare ticker, which is also an ordinary word or name ("Sol", "Ada", "hype", "DOGE" the
 * government office) and so counts only when the rules name the coin's trading pair (e.g. "SOL/USDT") or full name.
 */
export const PERP_COINS: Array<{ coin: string; name: string; full: RegExp; ticker: RegExp | null }> = [
  { coin: "SOL", name: "Solana", full: /\bsolana\b/i, ticker: /\bsol\b/i },
  // "Ripple" is the company (acquisitions, lawsuits, a stablecoin), not the coin's price: not a name for it here.
  { coin: "XRP", name: "XRP", full: /\bxrp\b/i, ticker: null },
  { coin: "DOGE", name: "Dogecoin", full: /\bdogecoin\b/i, ticker: /\bdoge\b/i },
  { coin: "HYPE", name: "Hyperliquid (HYPE)", full: /\bhyperliquid\b/i, ticker: /\bhype\b/i },
  { coin: "ZEC", name: "Zcash", full: /\bzcash\b/i, ticker: /\bzec\b/i },
  { coin: "BNB", name: "BNB", full: /\bbnb\b/i, ticker: null },
  { coin: "ADA", name: "Cardano", full: /\bcardano\b/i, ticker: /\bada\b/i },
  { coin: "LTC", name: "Litecoin", full: /\blitecoin\b/i, ticker: /\bltc\b/i },
  { coin: "LINK", name: "Chainlink", full: /\bchainlink\b/i, ticker: null },
  // "Avalanche" is also a hockey team and a film: only the ticker, with its pair in the rules.
  { coin: "AVAX", name: "Avalanche (AVAX)", full: /(?!)/, ticker: /\bavax\b/i },
  { coin: "BCH", name: "Bitcoin Cash", full: /\bbitcoin cash\b/i, ticker: /\bbch\b/i },
];

/** Bitcoin and Ethereum (other readers' coins) and coins that share words with ours ("Solana ETF", "wrapped SOL"). */
const OTHER_COIN = /\b(ethereum|ether|eth|btc|wrapped|staked|jitosol|msol|wsol|bsol|wbnb|usdt|usdc|stablecoin|meme ?coin index)\b|\bbitcoin\b(?!\s+cash)/i;
/** Anything about the coin that is not its price. */
const NOT_PRICE =
  /\b(etf|etfs|flow|flows|inflows?|outflows?|dominance|market cap|mcap|fdv|reserve|treasury|airdrop|staking|stake|launch|launches|listing|listed|list|delist|upgrade|hard fork|fork|flip|flips|flippening|vs\.?|versus|outperform|ratio|lawsuit|sec|approval|approve|approved|volume|open interest|tvl|revenue|fees?|holders?|wallets?|transactions?|unlock|burn|buyback|ipo|token launch|acquisition|acquire|acquires|dex|rank|ranked|ranking|hack|hacked|exploit|outage|users|ceo|mobile|phone)\b|#\s?\d/i;
const PRICE_WORD = /\b(price|above|below|between|range|close|hit|reach|dip|dips|fall|falls|drop|drops|up or down|higher|lower|all[- ]time high|ath|end|ends|trade|trades)\b/i;
const CRYPTO_CONTEXT = /\b(crypto|cryptocurrency|token|coin|binance|coinbase|usdt|usdc|on-chain|blockchain)\b/i;

/** The one Hyperliquid coin a question asks the price of, by strict word tests; null when it is not plainly one. */
export function matchPerpCoin(question: OutsideQuestion): (typeof PERP_COINS)[number] | null {
  const title = question.title ?? "";
  const rules = question.rules ?? "";
  const hits = PERP_COINS.filter((c) => c.full.test(title) || (c.ticker != null && c.ticker.test(title)));
  if (hits.length !== 1) return null;
  if (OTHER_COIN.test(title) || NOT_PRICE.test(title) || !PRICE_WORD.test(title)) return null;
  const context = `${question.category ?? ""}\n${rules}`;
  // Every coin needs a crypto category or crypto words in the rules; a sports page about "Avalanche" has neither.
  if (!CRYPTO_CONTEXT.test(context) && !/crypto/i.test(question.category ?? "")) return null;
  if (/\b(nhl|hockey|colorado avalanche|stanley cup)\b/i.test(`${title}\n${context}`)) return null;
  const hit = hits[0];
  if (!hit.full.test(title)) {
    // Named only by its ticker: the rules must name the coin's trading pair or its full name.
    const pair = new RegExp(`\\b${hit.coin}\\s*/\\s*US[DTC]+\\b`, "i");
    if (!pair.test(rules) && !hit.full.test(rules)) return null;
  }
  return hit;
}

export type AssetCtx = { coin: string; mark: number; oracle: number; prevDay: number | null; funding: number; openInterest: number; dayVolume: number | null };

/** The market list from {"type":"metaAndAssetCtxs"}: [ {universe: [{name, isDelisted?}]}, [ctx...] ] in the same order. */
export function parseMetaAndCtxs(json: unknown): Map<string, AssetCtx> {
  const out = new Map<string, AssetCtx>();
  if (!Array.isArray(json) || json.length < 2) return out;
  const universe = (json[0] as { universe?: unknown })?.universe;
  const ctxs = json[1];
  if (!Array.isArray(universe) || !Array.isArray(ctxs) || universe.length !== ctxs.length) return out;
  for (let i = 0; i < universe.length; i++) {
    const u = universe[i] as { name?: unknown; isDelisted?: unknown } | null;
    const c = ctxs[i] as Record<string, unknown> | null;
    if (!u || !c || typeof u.name !== "string" || u.isDelisted === true) continue;
    const mark = Number(c.markPx);
    const oracle = Number(c.oraclePx);
    const funding = Number(c.funding);
    const oi = Number(c.openInterest);
    const prev = Number(c.prevDayPx);
    const vol = Number(c.dayNtlVlm);
    if (!(mark > 0) || !(oracle > 0) || !Number.isFinite(funding) || Math.abs(funding) > 0.01 || !(oi >= 0)) continue;
    out.set(u.name, { coin: u.name, mark, oracle, prevDay: prev > 0 ? prev : null, funding, openInterest: oi, dayVolume: vol >= 0 ? vol : null });
  }
  return out;
}

/** Daily closes from candleSnapshot rows ({t: open ms, T: close ms, c: close}), oldest first, without the day still running. */
export function parseCandles(json: unknown, now: number): Array<{ time: number; close: number }> {
  if (!Array.isArray(json)) return [];
  const out: Array<{ time: number; close: number }> = [];
  for (const row of json as Array<Record<string, unknown> | null>) {
    if (!row || typeof row !== "object") continue;
    const t = Number(row.t);
    const end = Number(row.T);
    const close = Number(row.c);
    if (!Number.isFinite(t) || !Number.isFinite(end) || !(close > 0)) continue;
    if (end >= now) continue; // the day still running
    out.push({ time: t, close });
  }
  out.sort((a, b) => a.time - b.time);
  return out;
}

/** The typical range after `days` days from a daily swing, as a plain bell curve in log price: ±1 swing·√days. */
export function swingRange(price: number, daily: number, days: number): { lo: number; hi: number; pct: number } | null {
  if (!(price > 0) || !(daily > 0) || !(days > 0)) return null;
  const s = daily * Math.sqrt(days);
  return { lo: price * Math.exp(-s), hi: price * Math.exp(s), pct: s };
}

/** A price with as many decimals as its size needs: $72.44, $0.9397, $0.05939. */
export function fmtPrice(p: number): string {
  if (p >= 1000) return `$${fmtNumber(p, 0)}`;
  if (p >= 10) return `$${fmtNumber(p, 2)}`;
  if (p >= 0.1) return `$${fmtNumber(p, 4)}`;
  return `$${p.toPrecision(4)}`;
}

function signedPct(fraction: number, digits: number): string {
  const p = fraction * 100;
  return `${p >= 0 ? "+" : "−"}${Math.abs(p).toFixed(digits)}%`;
}

function fmtDollars(n: number): string {
  if (n >= 1e9) return `$${(n / 1e9).toFixed(2)} billion`;
  if (n >= 1e6) return `$${(n / 1e6).toFixed(1)} million`;
  return `$${fmtNumber(n, 0)}`;
}

const tradeUrl = (coin: string) => `https://app.hyperliquid.xyz/trade/${coin}`;

/** The price, funding and open-interest read. Null when the futures price and the spot index disagree oddly. */
export function buildPerpRead(name: string, ctx: AssetCtx, now: number): OutsideRead | null {
  if (Math.abs(ctx.mark / ctx.oracle - 1) > 0.02) return null;
  const perYear = ctx.funding * 24 * 365;
  const day = ctx.prevDay ? ctx.mark / ctx.prevDay - 1 : null;
  const baseline = Math.abs(ctx.funding - 0.0000125) < 1e-9;
  const lean = baseline
    ? "That is Hyperliquid's resting rate (about 11% a year), so traders are not leaning harder than usual either way."
    : ctx.funding > 0.0000125
      ? "That is above Hyperliquid's resting rate of about 11% a year: more traders want to bet on a rise than usual."
      : ctx.funding < 0
        ? "Negative means more traders want to bet on a fall, so the fall side pays the rise side."
        : "That is below Hyperliquid's resting rate of about 11% a year: traders lean less toward a rise than usual.";
  return {
    id: `hyperliquid-perp-${ctx.coin.toLowerCase()}`,
    source: "Hyperliquid (crypto futures)",
    url: tradeUrl(ctx.coin),
    label: `${name} on Hyperliquid's futures: price, funding and money at stake`,
    value: `${fmtPrice(ctx.mark)}${day != null ? ` (${signedPct(day, 1)} over 24 hours)` : ""}; funding ${signedPct(ctx.funding, 4)} an hour (about ${signedPct(perYear, 0)} a year); open bets ${fmtDollars(ctx.openInterest * ctx.mark)}`,
    detail:
      `Hyperliquid's never-expiring futures follow the coin's price on the big exchanges (its spot index stands at ${fmtPrice(ctx.oracle)}). ` +
      `Funding is what traders betting on a rise pay those betting on a fall each hour (the other way when negative). ${lean} ` +
      `Open bets is the value of all positions still open (${fmtNumber(ctx.openInterest, 0)} coins). This shows how traders are placed right now on one exchange, not where the price will go, and the question may settle on another exchange's price.`,
    asOf: new Date(now).toISOString(),
  };
}

/** The past-swings read: the typical daily move, and for a question settled at one moment the range it implies by then. */
export function buildSwingRead(name: string, coin: string, closes: Array<{ time: number; close: number }>, price: number, settleAt: number | null, now: number): OutsideRead | null {
  const daily = realisedDailySwing(closes, 30);
  const last = closes[closes.length - 1];
  if (daily == null || !last || now - last.time > 3 * DAY_MS) return null;
  const days = settleAt != null ? (settleAt - now) / DAY_MS : null;
  const range = days != null && days >= 1 / 24 && days <= 60 ? swingRange(price, daily, days) : null;
  const span = days == null ? "" : days < 1 ? `${Math.max(1, Math.round(days * 24))} hours` : `${fmtNumber(days, 1)} days`;
  return {
    id: `hyperliquid-swing-${coin.toLowerCase()}`,
    source: "Hyperliquid (daily prices)",
    url: tradeUrl(coin),
    label: range ? `How far ${name} has typically moved, scaled to the ${span} left (plain bell curve, context only)` : `How much ${name} has typically moved in a day, last 30 days`,
    value: range ? `about ±${(range.pct * 100).toFixed(1)}%, roughly ${fmtPrice(range.lo)} to ${fmtPrice(range.hi)}` : `about ±${(daily * 100).toFixed(1)}% a day`,
    detail:
      `The typical day-to-day change in ${name}'s closing price on Hyperliquid over the last 30 days was ±${(daily * 100).toFixed(1)}% (one standard deviation: about two days in three moved less). ` +
      (range
        ? `Scaled to the time left as a plain bell curve, past swings alone would put the price about two chances in three between ${fmtPrice(range.lo)} and ${fmtPrice(range.hi)} at the question's time. `
        : "") +
      `This is arithmetic on past moves, not a forecast and not a chance for any outcome: crypto has more big jumps than a bell curve allows, and the site found this kind of figure biased, so it is shown for scale only.`,
    asOf: new Date(last.time + DAY_MS).toISOString(),
  };
}

/** The question's settling time when it is settled by the price at one moment; null for touch questions or when unclear. */
export function settleAtFor(question: OutsideQuestion): number | null {
  if (questionMode(question.title ?? "") !== "close") return null;
  // "Up or Down" settles on the move within a window that may start later, measured from the price at its start, not
  // from today's price: a range from today's price to the window's end would answer a different question.
  if (/\bup or down\b/i.test(question.title ?? "")) return null;
  if (/\b["'“]?(high|low|highest|lowest)["'”]?\s+price\b|\bat any (time|point)\b|\bany\s+(?:binance\s+)?1[- ]minute candle\b/i.test(question.rules ?? "")) return null;
  const at = question.closesAt ? Date.parse(question.closesAt) : NaN;
  return Number.isFinite(at) ? at : null;
}

/** Whether the leading outcome, when it names a level, sits near the price (a guard against a wrong match). */
export function levelNearPrice(question: OutsideQuestion, price: number): boolean {
  const lead = leadingLevel(question);
  if (lead) return plausibleLevel(lead.level, price, 1 / 10, 10);
  return true;
}

// ---------------------------------------------------------------------------------------------------------------
// Fetching
// ---------------------------------------------------------------------------------------------------------------

async function postJson(body: unknown): Promise<unknown> {
  try {
    const res = await politeFetch(INFO_URL, { method: "POST", headers: HEADERS, body: JSON.stringify(body), signal: AbortSignal.timeout(8000) });
    if (res.status !== 200 || !/json/i.test(res.headers.get("content-type") ?? "")) return null;
    return await res.json();
  } catch {
    return null;
  }
}

const CTX_KEEP_MS = 60000;
const CANDLE_KEEP_MS = 3600000;
let ctxKept: { at: number; p: Promise<Map<string, AssetCtx>> } | null = null;
const candlesKept = new Map<string, { at: number; p: Promise<Array<{ time: number; close: number }>> }>();

/** Every coin's price, funding and open interest: one request, kept for a minute. Never throws. */
export function fetchCtxs(now: number): Promise<Map<string, AssetCtx>> {
  if (ctxKept && Math.abs(now - ctxKept.at) < CTX_KEEP_MS) return ctxKept.p;
  const p = postJson({ type: "metaAndAssetCtxs" }).then(parseMetaAndCtxs, () => new Map<string, AssetCtx>());
  const kept = { at: now, p };
  ctxKept = kept;
  p.then((m) => {
    if (m.size === 0 && ctxKept === kept) ctxKept = null;
  });
  return p;
}

/** The coin's last 40 daily candles: one request, kept for an hour. Never throws. */
export function fetchCloses(coin: string, now: number): Promise<Array<{ time: number; close: number }>> {
  const kept = candlesKept.get(coin);
  if (kept && Math.abs(now - kept.at) < CANDLE_KEEP_MS) return kept.p;
  const p = postJson({ type: "candleSnapshot", req: { coin, interval: "1d", startTime: now - 40 * DAY_MS, endTime: now } }).then(
    (j) => parseCandles(j, now),
    () => [],
  );
  candlesKept.set(coin, { at: now, p });
  p.then((c) => {
    if (c.length === 0 && candlesKept.get(coin)?.p === p) candlesKept.delete(coin);
  });
  return p;
}

export const readPerps: OutsideReader = async (question, now) => {
  try {
    const hit = matchPerpCoin(question);
    if (!hit) return [];
    const closes = question.closesAt ? Date.parse(question.closesAt) : NaN;
    if (Number.isFinite(closes) && closes <= now) return [];
    const ctxs = await fetchCtxs(now);
    const ctx = ctxs.get(hit.coin);
    if (!ctx || !levelNearPrice(question, ctx.mark)) return [];
    const reads: OutsideRead[] = [];
    const perp = buildPerpRead(hit.name, ctx, now);
    if (!perp) return [];
    reads.push(perp);
    const swing = buildSwingRead(hit.name, hit.coin, await fetchCloses(hit.coin, now), ctx.mark, settleAtFor(question), now);
    if (swing) reads.push(swing);
    return reads;
  } catch {
    return [];
  }
};

export default readPerps;
