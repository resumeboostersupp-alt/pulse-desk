// Context for Bitcoin and Ethereum price questions, with no chance attached: how traders on OKX's never-expiring
// futures are leaning (the funding rate), and how much the price has actually moved day to day over the last 30
// days on Coinbase, set beside the swing the options market is paying for (Deribit's DVOL).

import { politeFetch } from "../polite-fetch.ts";
import type { OutsideQuestion, OutsideRead, OutsideReader } from "./types.ts";
import { fmtNumber, leadingLevel, plausibleLevel } from "./cboe.ts";
import { COIN_NAME, fetchDvol, matchCoin } from "./deribit.ts";
import type { Coin } from "./deribit.ts";

/** OKX's funding rate answer: the rate for the period now running and how long a period is. */
export function parseOkxFunding(json: unknown): { rate: number; hours: number; time: number } | null {
  const body = json as { code?: unknown; data?: Array<Record<string, unknown>> };
  if (String(body?.code) !== "0" || !Array.isArray(body.data) || body.data.length === 0) return null;
  const row = body.data[0];
  const rate = Number(row.fundingRate);
  const next = Number(row.fundingTime);
  const prev = Number(row.prevFundingTime);
  const ts = Number(row.ts);
  if (!Number.isFinite(rate) || Math.abs(rate) > 0.05) return null;
  const hours = Number.isFinite(next) && Number.isFinite(prev) && next > prev ? Math.round((next - prev) / 3600000) : 8;
  if (!(hours >= 1 && hours <= 24)) return null;
  return { rate, hours, time: Number.isFinite(ts) ? ts : Date.now() };
}

/** Daily closes from Coinbase candles (rows are [seconds, low, high, open, close, volume], newest first), oldest first, leaving out the day still running. */
export function parseCoinbaseCloses(json: unknown, now: number): Array<{ time: number; close: number }> {
  if (!Array.isArray(json)) return [];
  const out: Array<{ time: number; close: number }> = [];
  for (const row of json) {
    if (!Array.isArray(row) || row.length < 5) continue;
    const time = Number(row[0]) * 1000;
    const close = Number(row[4]);
    if (!Number.isFinite(time) || !Number.isFinite(close) || close <= 0) continue;
    if (time + 86400000 > now) continue; // the day still running
    out.push({ time, close });
  }
  out.sort((a, b) => a.time - b.time);
  return out;
}

/** The standard deviation of daily log returns over the last `days` days (sample, n-1), as a fraction; null when too few. */
export function realisedDailySwing(closes: Array<{ close: number }>, days = 30): number | null {
  const tail = closes.slice(-(days + 1));
  if (tail.length < Math.min(days, 20) + 1) return null;
  const r: number[] = [];
  for (let i = 1; i < tail.length; i++) r.push(Math.log(tail[i].close / tail[i - 1].close));
  const mean = r.reduce((a, b) => a + b, 0) / r.length;
  const v = r.reduce((a, b) => a + (b - mean) ** 2, 0) / (r.length - 1);
  return Math.sqrt(v);
}

function signedPct(fraction: number, digits: number): string {
  const p = fraction * 100;
  return `${p >= 0 ? "+" : "−"}${Math.abs(p).toFixed(digits)}%`;
}

/** The funding read in plain words. */
export function buildFundingRead(coin: Coin, funding: { rate: number; hours: number; time: number }): OutsideRead {
  const name = COIN_NAME[coin];
  const perYear = funding.rate * (8760 / funding.hours);
  const lean =
    Math.abs(funding.rate) < 0.00002
      ? "It is close to zero, so traders are not leaning hard either way."
      : funding.rate > 0
        ? "Positive means more traders want to bet on a rise than on a fall (the futures trade above the spot price), so the up side pays the down side."
        : "Negative means more traders want to bet on a fall than on a rise (the futures trade below the spot price), so the down side pays the up side.";
  return {
    id: `okx-funding-${coin.toLowerCase()}`,
    source: "OKX (crypto futures)",
    url: `https://www.okx.com/trade-swap/${coin.toLowerCase()}-usdt-swap`,
    label: `What ${name} futures traders pay to keep a bet on a rise`,
    value: `${signedPct(funding.rate, 4)} every ${funding.hours} hours (about ${signedPct(perYear, 1)} a year)`,
    detail: `On OKX's never-expiring ${name} futures, traders betting on a rise pay this share of their bet to those betting on a fall every ${funding.hours} hours (when it is negative, the fall side pays instead). ${lean} It shows how traders are positioned right now on one exchange, not where the price will go, and it can flip within hours.`,
    asOf: new Date(funding.time).toISOString(),
  };
}

/** The realised-swing read, with the implied swing beside it when known. */
export function buildRealisedRead(coin: Coin, daily: number, lastClose: { time: number; close: number }, dvol: number | null): OutsideRead {
  const name = COIN_NAME[coin];
  const implied = dvol != null ? (dvol / 100) / Math.sqrt(365) : null;
  const compare =
    implied == null
      ? ""
      : ` Options traders are paying for about ±${(implied * 100).toFixed(1)}% a day (Deribit's DVOL of ${fmtNumber(dvol!, 1)}), ${
          implied > daily * 1.1 ? "more than recent days have shown; options usually carry a little extra for protection." : implied < daily * 0.9 ? "less than recent days have shown, so options are priced for calmer days than the last month." : "about the same as recent days."
        }`;
  return {
    id: `coinbase-realised-${coin.toLowerCase()}`,
    source: "Coinbase (daily prices)",
    url: `https://exchange.coinbase.com/trade/${coin}-USD`,
    label: `How much ${name} actually moved in a day, last 30 days`,
    value: `about ±${(daily * 100).toFixed(1)}% a day${implied != null ? ` (options imply ±${(implied * 100).toFixed(1)}%)` : ""}`,
    detail: `The typical day-to-day change in ${name}'s closing price on Coinbase over the last 30 days (one standard deviation, so about two days in three moved less than this); last close $${fmtNumber(lastClose.close)}.${compare} Past swings are a guide, not a promise.`,
    asOf: new Date(lastClose.time + 86400000).toISOString(),
  };
}

/** Whether the leading outcome, when it names a level, sits near the price (a guard against a wrong match). */
export function levelFits(question: OutsideQuestion, spot: number): boolean {
  const lead = leadingLevel(question);
  if (lead) return plausibleLevel(lead.level, spot, 1 / 3, 3);
  // An outcome that names some other number (e.g. "10,000 coins") is not a price level: say nothing.
  const label = question.outcomes[0]?.label ?? "";
  return !/\d{3,}/.test(label.replace(/,/g, "")) || /^\s*yes\s*$/i.test(label);
}

async function getJson(url: string): Promise<unknown> {
  try {
    const res = await politeFetch(url, { headers: { "User-Agent": "PulseDesk/1.0", Accept: "application/json" }, signal: AbortSignal.timeout(8000) });
    if (res.status !== 200) return null;
    return await res.json();
  } catch {
    return null;
  }
}

export const readCryptoFunding: OutsideReader = async (question, now) => {
  try {
    const coin = matchCoin(question);
    if (!coin) return [];
    if (question.closesAt) {
      const closesAt = Date.parse(question.closesAt);
      if (Number.isFinite(closesAt) && closesAt < now) return [];
    }
    const [fundingJson, candlesJson, dvol] = await Promise.all([
      getJson(`https://www.okx.com/api/v5/public/funding-rate?instId=${coin}-USDT-SWAP`),
      getJson(`https://api.exchange.coinbase.com/products/${coin}-USD/candles?granularity=86400`),
      fetchDvol(coin, now),
    ]);
    const closes = parseCoinbaseCloses(candlesJson, now);
    const last = closes[closes.length - 1];
    // Without a price to check the question's levels against, only speak when it names no level at all.
    if (last ? !levelFits(question, last.close) : leadingLevel(question) != null) return [];
    const reads: OutsideRead[] = [];
    const funding = parseOkxFunding(fundingJson);
    if (funding && now - funding.time < 12 * 3600000) reads.push(buildFundingRead(coin, funding));
    const daily = realisedDailySwing(closes);
    if (daily != null && last && now - last.time < 3 * 86400000) reads.push(buildRealisedRead(coin, daily, last, dvol?.value ?? null));
    return reads;
  } catch {
    return [];
  }
};

export default readCryptoFunding;
