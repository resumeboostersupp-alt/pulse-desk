// What the Bitcoin and Ethereum options market expects: Deribit's DVOL (the yearly swing options traders are
// paying for) turned into the typical move by the question's close, and, where the question's leading outcome is
// a price level or range, a bell-curve chance for it. Crypto trades every day, so time is counted in calendar days.

import type { OutsideQuestion, OutsideRead, OutsideReader } from "./types.ts";
import { describeLevel, expectedMove, fmtNumber, fmtPercent, leadingLevel, levelChance, plausibleLevel, questionMode } from "./cboe.ts";

export type Coin = "BTC" | "ETH";

const BTC = /\b(bitcoin|btc)\b/i;
const ETH = /\b(ethereum|ether|eth)\b/i;
const OTHER_COIN = /\b(bitcoin cash|bch|bitcoin sv|bsv|bitcoin gold|ethereum classic|etc|ether\.fi|etherfi|ethena|lido|steth|wsteth|weth|wbtc|cbbtc|wrapped|solana|sol|xrp|ripple|doge|dogecoin|cardano|ada|bnb|litecoin|ltc|avax|polkadot|shib|tron|hype|sui|usdt|usdc|stablecoin|microstrategy|mstr|coinbase stock|coin stock)\b/i;
const NOT_PRICE =
  /\b(etf|etfs|flow|flows|inflow|inflows|outflow|outflows|dominance|market cap|reserve|treasury|hashrate|hash rate|halving|fee|fees|transaction|transactions|wallet|holdings|hold|buy|buys|bought|sell|sells|sold|mention|mentions|say|says|tweet|ban|legal tender|strategic|saylor|el salvador|airdrop|staking|gas|upgrade|flip|flips|flippening|vs\.?|versus|outperform|ratio|gold|dominate|adoption|supply|mined|miner|miners|stock|stocks|share|shares|fund|funds|ibit|fbtc|gbtc|etha|depot|futures volume|open interest)\b/i;
const PRICE_WORD = /\b(price|above|below|between|range|close|hit|reach|dip|dips|fall|falls|drop|drops|up or down|higher|lower|over|under|all[- ]time high|ath|end|trade|trades)\b/i;

/** Which coin's price the question is about, by strict word tests on its title; null when it is not plainly one. */
export function matchCoin(question: OutsideQuestion): Coin | null {
  const title = question.title ?? "";
  const btc = BTC.test(title);
  const eth = ETH.test(title);
  if (btc === eth) return null;
  if (OTHER_COIN.test(title) || NOT_PRICE.test(title) || !PRICE_WORD.test(title)) return null;
  return btc ? "BTC" : "ETH";
}

/** The latest DVOL close and its time from get_volatility_index_data (rows are [ms, open, high, low, close]). */
export function parseDvol(json: unknown): { value: number; time: number } | null {
  const rows = (json as { result?: { data?: unknown } })?.result?.data;
  if (!Array.isArray(rows) || rows.length === 0) return null;
  let best: { value: number; time: number } | null = null;
  for (const row of rows) {
    if (!Array.isArray(row) || row.length < 5) continue;
    const time = Number(row[0]);
    const value = Number(row[4]);
    if (Number.isFinite(time) && Number.isFinite(value) && value > 0 && (!best || time > best.time)) best = { value, time };
  }
  return best;
}

/** The index price from get_index_price. */
export function parseIndexPrice(json: unknown): number | null {
  const n = Number((json as { result?: { index_price?: unknown } })?.result?.index_price);
  return Number.isFinite(n) && n > 0 ? n : null;
}

export const COIN_NAME: Record<Coin, string> = { BTC: "Bitcoin", ETH: "Ethereum" };

function whenText(ms: number): string {
  return new Date(ms).toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) + " New York time";
}

function leftText(days: number): string {
  return days < 2 ? `${fmtNumber(days * 24, 0)} hours` : `${fmtNumber(days, 1)} days`;
}

/** Builds the read from fetched figures. Pure, so it can be tested without the network. */
export function buildDeribitRead(args: { question: OutsideQuestion; coin: Coin; dvol: { value: number; time: number }; spot: number | null; now: number; closesAt: number }): OutsideRead | null {
  const { question, coin, dvol, spot, now, closesAt } = args;
  const days = (closesAt - now) / 86400000;
  if (!(days > 0) || !(dvol.value > 0)) return null;
  const years = days / 365;
  const move = expectedMove(dvol.value, years);
  const name = COIN_NAME[coin];
  const dollars = spot ? ` (±$${fmtNumber(spot * move)} from $${fmtNumber(spot)})` : "";
  const read: OutsideRead = {
    id: `deribit-dvol-${coin.toLowerCase()}`,
    source: "Deribit (crypto options)",
    url: `https://www.deribit.com/statistics/${coin}/volatility-index`,
    label: `Options market's expected ${name} move by ${whenText(closesAt)}`,
    value: `about ±${fmtPercent(move)}${dollars}`,
    detail: `DVOL, Deribit's gauge of how big a yearly swing ${name} options traders are paying for, is ${fmtNumber(dvol.value, 1)}. Over the ${leftText(days)} left that works out to a typical move of about ±${fmtPercent(move)}: roughly two times in three the price ends inside that band. DVOL looks 30 days ahead, so over a few hours or over many months the real swing can differ.`,
    asOf: new Date(dvol.time).toISOString(),
  };
  const lead = leadingLevel(question);
  const mode = questionMode(question.title);
  if (spot && lead && mode && days <= 120 && plausibleLevel(lead.level, spot, 1 / 3, 3)) {
    const p = levelChance(lead.level, spot, dvol.value / 100, years, mode);
    if (p != null) {
      read.chance = Math.round(p * 1000) / 1000;
      read.chanceFor = lead.label;
      read.method =
        mode === "close"
          ? `A bell curve on log returns, starting from Deribit's ${name} index at $${fmtNumber(spot, 2)} with a yearly swing of ${fmtNumber(dvol.value, 1)}% (DVOL) scaled to the ${leftText(days)} left (calendar days out of 365), gives the chance it ends ${describeLevel(lead.level, "$")}; real markets have fatter tails than a bell curve, so far-off levels are likelier than this says.`
          : `A bell curve on log returns, starting from Deribit's ${name} index at $${fmtNumber(spot, 2)} with a yearly swing of ${fmtNumber(dvol.value, 1)}% (DVOL) scaled to the ${leftText(days)} left (calendar days out of 365), gives the chance it ends beyond the level, doubled for the chance of touching it on the way; real markets have fatter tails than a bell curve, so far-off levels are likelier than this says.`;
    }
  }
  return read;
}

async function getJson(url: string): Promise<unknown> {
  try {
    const res = await fetch(url, { headers: { "User-Agent": "PulseDesk/1.0", Accept: "application/json" }, signal: AbortSignal.timeout(8000) });
    if (res.status !== 200) return null;
    return await res.json();
  } catch {
    return null;
  }
}

/** The latest DVOL for a coin, from the last six hours of hourly bars. One request. Never throws. */
export async function fetchDvol(coin: Coin, now: number): Promise<{ value: number; time: number } | null> {
  try {
    const end = Math.floor(now);
    const start = end - 6 * 3600000;
    const json = await getJson(`https://www.deribit.com/api/v2/public/get_volatility_index_data?currency=${coin}&resolution=3600&start_timestamp=${start}&end_timestamp=${end}`);
    const dvol = parseDvol(json);
    return dvol && now - dvol.time < 12 * 3600000 ? dvol : null;
  } catch {
    return null;
  }
}

export const readDeribit: OutsideReader = async (question, now) => {
  try {
    const coin = matchCoin(question);
    if (!coin || !question.closesAt) return [];
    const closesAt = Date.parse(question.closesAt);
    if (!Number.isFinite(closesAt) || closesAt - now < 10 * 60000 || closesAt - now > 400 * 86400000) return [];
    const dvol = await fetchDvol(coin, now);
    if (!dvol) return [];
    let spot: number | null = null;
    if (leadingLevel(question)) spot = parseIndexPrice(await getJson(`https://www.deribit.com/api/v2/public/get_index_price?index_name=${coin.toLowerCase()}_usd`));
    const read = buildDeribitRead({ question, coin, dvol, spot, now, closesAt });
    return read ? [read] : [];
  } catch {
    return [];
  }
};

export default readDeribit;
