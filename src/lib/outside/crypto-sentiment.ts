// The Crypto Fear and Greed Index (alternative.me, key-less API): one number from 0 (extreme fear) to 100 (extreme
// greed) a day, built by alternative.me from Bitcoin's recent swings and momentum, trading volume, social-media
// activity, Bitcoin's share of the whole crypto market and search trends.
//
// Shown ONLY on questions that settle on this index itself, where today's value and its recent path are the plainest
// fact there is. It is not shown on coin price questions: most of the index is the price's own recent moves restated,
// this site has never tested it, and published evidence that it forecasts prices is weak, so beside a price question
// it would add a mood word rather than information. Context only; no chance. One request, kept for an hour.
//
// alternative.me asks that the data be credited to it next to where it is shown; the read names it as the source.

import { politeFetch } from "../polite-fetch.ts";
import type { OutsideQuestion, OutsideRead, OutsideReader } from "./types.ts";

export const FNG_API = "https://api.alternative.me/fng/?limit=31";
export const FNG_PAGE = "https://alternative.me/crypto/fear-and-greed-index/";
const HEADERS = { "User-Agent": "PulseDesk/1.0", Accept: "application/json" };
const DAY_MS = 86400000;

export type FngDay = { value: number; label: string; time: number };

/** The API's rows ({value, value_classification, timestamp in seconds}), newest first. Empty on any odd shape. */
export function parseFng(json: unknown): FngDay[] {
  const data = (json as { data?: unknown })?.data;
  if (!Array.isArray(data)) return [];
  const out: FngDay[] = [];
  for (const row of data as Array<Record<string, unknown> | null>) {
    if (!row || typeof row !== "object") continue;
    const value = Number(row.value);
    const time = Number(row.timestamp) * 1000;
    const label = typeof row.value_classification === "string" ? row.value_classification : "";
    if (!Number.isInteger(value) || value < 0 || value > 100 || !Number.isFinite(time) || !label) continue;
    out.push({ value, label, time });
  }
  out.sort((a, b) => b.time - a.time);
  return out;
}

/**
 * Whether the question settles on the CRYPTO Fear and Greed Index. CNN publishes a stock-market index with the same
 * name, so the title must say crypto (or Bitcoin), or the rules must name alternative.me.
 */
export function matchFngQuestion(q: OutsideQuestion): boolean {
  const title = q.title ?? "";
  const rules = q.rules ?? "";
  const named = /fear\s*(?:and|&|\/)\s*greed/i;
  if (!named.test(title) && !named.test(rules)) return false;
  if (/\bcnn\b|\bstocks?\b|s&p|nasdaq|\bdow\b/i.test(`${title}\n${rules}`) && !/alternative\.me/i.test(rules)) return false;
  return /alternative\.me/i.test(rules) || (named.test(title) && /\b(crypto|bitcoin|btc)\b/i.test(title));
}

/** The read: today's value and word, the change over a week, and the range over the last 30 days. */
export function buildFngRead(days: FngDay[], now: number): OutsideRead | null {
  if (days.length < 8) return null;
  const today = days[0];
  if (now - today.time > 2 * DAY_MS || today.time - now > DAY_MS) return null;
  const weekAgo = days.find((d) => Math.abs(today.time - d.time - 7 * DAY_MS) < 3 * 3600000);
  const month = days.filter((d) => today.time - d.time <= 30 * DAY_MS);
  const lo = Math.min(...month.map((d) => d.value));
  const hi = Math.max(...month.map((d) => d.value));
  const lastSeven = days.slice(0, 7).map((d) => d.value).reverse().join(", ");
  return {
    id: "alternative-fng",
    source: "alternative.me (Crypto Fear and Greed Index)",
    url: FNG_PAGE,
    label: "Crypto Fear and Greed Index today (0 = extreme fear, 100 = extreme greed)",
    value: `${today.value} (${today.label})${weekAgo ? `, ${weekAgo.value} a week ago` : ""}; ${lo} to ${hi} over the last 30 days`,
    detail:
      `alternative.me publishes one figure a day, made from Bitcoin's recent swings and momentum, trading volume, social-media activity, Bitcoin's share of the crypto market and search trends. ` +
      `The last seven days, oldest first: ${lastSeven}. A new value appears about once a day, so a question days away will be settled by figures not yet made; this site has not tested how well the index's own path can be foretold.`,
    asOf: new Date(today.time).toISOString(),
  };
}

const KEEP_MS = 3600000;
let kept: { at: number; p: Promise<FngDay[]> } | null = null;

/** The last 31 days of the index: one request, kept for an hour. Never throws. */
export function fetchFng(now: number): Promise<FngDay[]> {
  if (kept && Math.abs(now - kept.at) < KEEP_MS) return kept.p;
  const p = (async () => {
    try {
      const res = await politeFetch(FNG_API, { headers: HEADERS, signal: AbortSignal.timeout(8000) });
      if (res.status !== 200 || !/json/i.test(res.headers.get("content-type") ?? "")) return [];
      return parseFng(await res.json());
    } catch {
      return [];
    }
  })();
  const mine = { at: now, p };
  kept = mine;
  p.then((d) => {
    if (d.length === 0 && kept === mine) kept = null;
  });
  return p;
}

export const readCryptoSentiment: OutsideReader = async (question, now) => {
  try {
    if (!matchFngQuestion(question)) return [];
    const closes = question.closesAt ? Date.parse(question.closesAt) : NaN;
    if (Number.isFinite(closes) && closes <= now) return [];
    const read = buildFngRead(await fetchFng(now), now);
    return read ? [read] : [];
  } catch {
    return [];
  }
};

export default readCryptoSentiment;
