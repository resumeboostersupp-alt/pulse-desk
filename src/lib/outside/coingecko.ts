import { politeFetch } from "../polite-fetch.ts";
import { ensureEnvAliases } from "./env-alias.ts";
// CoinGecko (free "Demo" key) for crypto questions about MARKET VALUE, which every other crypto reader here leaves
// out on purpose (deribit.ts, perps.ts and crypto-funding.ts all refuse titles with "dominance", "market cap", "FDV",
// "flip" or a rank): Bitcoin's or Ether's share of all crypto market value ("Bitcoin dominance above 60%?"), the whole
// crypto market's value ("Total crypto market cap above $4T?"), one coin's market value or fully diluted value
// ("Solana market cap above $100B?", "Hyperliquid FDV above $50B?"), its rank ("Will XRP be #3?") and one coin
// overtaking another ("Will ETH flip BTC?").
//
// Context only, never a chance: CoinGecko publishes today's figures, not a forecast. Where the question names a level,
// the read says which side of it the figure is on today and how far away. Questions often settle on CoinGecko itself,
// but some name CoinMarketCap, whose figures differ slightly (different exchanges and supply counts); the read says so.
//
// Documented requests (https://docs.coingecko.com/v3.0.1/reference, read 2026-12-02; Demo root
// https://api.coingecko.com/api/v3/; key in the "x-cg-demo-api-key" header, which the docs recommend over the query
// parameter because a key in a URL ends up in logs):
//   GET /global → { "data": { "total_market_cap": { "usd": 2621040321355.04, … },
//                   "market_cap_percentage": { "btc": 57.95, "eth": 9.58, "usdt": 7.22, … }, "updated_at": 1779878351 } }
//   GET /coins/markets?vs_currency=usd&order=market_cap_desc&per_page=250&page=1 → [ { "id": "bitcoin",
//       "symbol": "btc", "name": "Bitcoin", "current_price": 77671, "market_cap": 1555886872303, "market_cap_rank": 1,
//       "fully_diluted_valuation": 1555914058873, "last_updated": "2026-05-18T12:49:21.599Z" }, … ]
// Free tier (https://www.coingecko.com/en/api/pricing): Demo, 100 calls a minute and 10,000 calls a month,
// "Attribution required". The Attribution Guide (https://brand.coingecko.com/resources/attribution-guide, read
// 2026-12-02) asks for text such as "Source: CoinGecko" or "Data provided by CoinGecko", linked to
// https://www.coingecko.com, shown close to the data. Every read here names CoinGecko and links to a coingecko.com
// page; the page that shows a read must keep the source name and its link visible beside the figure.
//
// The key is read from process.env.COINGECKO_DEMO_API_KEY; with none set the reader returns [] and asks nothing.
// Two requests in all, each kept for 15 minutes and shared by every question (at most about 5,800 a month even if
// asked all the time), and never more than 300 a UTC day. On a 401, 403 or 429 it stops asking for the rest of the
// process. Only the 250 largest coins are known; a coin outside them (a token launched this week) gets nothing.

import type { OutsideQuestion, OutsideRead, OutsideReader } from "./types.ts";

export const COINGECKO_ENV = "COINGECKO_DEMO_API_KEY";
const API = "https://api.coingecko.com/api/v3";
const KEEP_MS = 15 * 60_000;
const PER_DAY = 300;
const SOURCE = "CoinGecko";
export const GLOBAL_PAGE = "https://www.coingecko.com/en/global-charts";
export const coinPage = (id: string) => `https://www.coingecko.com/en/coins/${encodeURIComponent(id)}`;

export type Global = { totalUsd: number; share: Record<string, number>; updatedAt: number };
export type CoinRow = { id: string; symbol: string; name: string; price: number | null; marketCap: number; rank: number | null; fdv: number | null; updated: string | null };

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** The /global answer. Null on any odd shape. */
export function parseGlobal(json: unknown): Global | null {
  const d = (json as { data?: Record<string, unknown> })?.data;
  if (!d || typeof d !== "object") return null;
  const total = num((d.total_market_cap as Record<string, unknown> | undefined)?.usd);
  const pct = d.market_cap_percentage;
  if (total == null || total <= 0 || !pct || typeof pct !== "object") return null;
  const share: Record<string, number> = {};
  for (const [k, v] of Object.entries(pct as Record<string, unknown>)) {
    const x = num(v);
    if (x != null && x >= 0 && x <= 100) share[k.toLowerCase()] = x;
  }
  if (share.btc == null) return null;
  const at = num(d.updated_at);
  return { totalUsd: total, share, updatedAt: at != null ? at * 1000 : 0 };
}

/** The /coins/markets answer. Rows without an id, name, symbol or positive market cap are dropped. */
export function parseMarkets(json: unknown): CoinRow[] {
  if (!Array.isArray(json)) return [];
  const out: CoinRow[] = [];
  for (const r of json as Array<Record<string, unknown>>) {
    if (!r || typeof r !== "object") continue;
    const cap = num(r.market_cap);
    if (typeof r.id !== "string" || typeof r.symbol !== "string" || typeof r.name !== "string" || cap == null || cap <= 0) continue;
    const rank = num(r.market_cap_rank);
    out.push({
      id: r.id,
      symbol: r.symbol.toLowerCase(),
      name: r.name,
      price: num(r.current_price),
      marketCap: cap,
      rank: rank != null && rank >= 1 ? rank : null,
      fdv: num(r.fully_diluted_valuation),
      updated: typeof r.last_updated === "string" ? r.last_updated : null,
    });
  }
  return out;
}

export type CapQuestion =
  | { kind: "dominance"; coin: "btc" | "eth" }
  | { kind: "total" }
  | { kind: "cap" | "fdv" | "rank" | "flip" };

const CRYPTO = /\bcrypto\w*|\bcoins?\b|\btokens?\b|\bbitcoin\b|\bethereum\b|\bether\b|\bBTC\b|\bETH\b|\bstablecoins?\b|\baltcoins?\b/i;
// "#3" sits outside the \b group: a "#" has no word boundary before it after a space, so inside it never matched.
const VALUE_WORD = /\b(dominance|market ?cap\w*|mcap|fdv|fully[- ]diluted|flip\w*|flippening|overtake\w*|ranks?|ranked|ranking|top \d+)\b|#\s?\d/i;
// A token that has not launched yet ("FDV one day after launch", "at TGE", "airdrop") is not on CoinGecko's list,
// so any coin the title seems to name is a different one; say nothing rather than show its figures.
const PRE_LAUNCH = /\b(launch\w*|tge|airdrop\w*|token generation|pre-?market|ico|listing day)\b/i;
const NOT_THIS = /\b(etf|stock|shares?|company|companies|microstrategy|strategy inc|mstr|coinbase|nvidia|apple|microsoft|tesla|mention\w*|say|says|tweet\w*|app store|chart|billboard|spotify)\b/i;

/** What kind of market-value question this is, or null. */
export function matchCapQuestion(q: Pick<OutsideQuestion, "title" | "category" | "rules">): CapQuestion | null {
  const title = q.title ?? "";
  if (!VALUE_WORD.test(title) || NOT_THIS.test(title) || PRE_LAUNCH.test(title)) return null;
  if (!/crypto/i.test(q.category ?? "") && !CRYPTO.test(`${title}\n${q.rules ?? ""}`)) return null;
  if (/\bdominance\b/i.test(title)) {
    if (/\b(bitcoin|btc)\b/i.test(title)) return { kind: "dominance", coin: "btc" };
    if (/\b(ethereum|ether|eth)\b/i.test(title)) return { kind: "dominance", coin: "eth" };
    return null;
  }
  if (/\b(total|whole|entire|global|overall)\b.*\bcrypto\b.*\bmarket ?cap|\bcrypto market ?cap/i.test(title)) return { kind: "total" };
  if (/\bflip\w*|flippening|overtake\w*/i.test(title)) return { kind: "flip" };
  if (/\bfdv\b|fully[- ]diluted/i.test(title)) return { kind: "fdv" };
  if (/\bmarket ?cap\w*|\bmcap\b/i.test(title)) return { kind: "cap" };
  return { kind: "rank" };
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * The coins a title names, in the order written: by full name (first letter a capital) or by ticker written in capitals (or after
 * "$"), tickers of three letters or more only, so ordinary words are not read as coins. At most three.
 */
export function coinsIn(title: string, rows: CoinRow[]): CoinRow[] {
  const found: Array<{ at: number; len: number; row: CoinRow }> = [];
  const seen = new Set<string>();
  const alias: Record<string, string> = { ether: "ethereum" };
  for (const row of rows) {
    if (seen.has(row.id)) continue;
    const names = [row.name, ...Object.entries(alias).filter(([, id]) => id === row.id).map(([a]) => a)];
    let hit: { at: number; len: number } | null = null;
    for (const nm of names) {
      if (nm.length < 3) continue;
      // A name matches in any case after its first letter, which must be a capital as written: coins named with
      // ordinary words ("Story", "Flow", "Core", "Sky") must not match "story", "flow", "core" or "sky" in a title.
      const m = [...title.matchAll(new RegExp(`(?<![\\w])${escapeRe(nm)}(?![\\w])`, "gi"))].find((x) => x[0][0] === x[0][0].toUpperCase());
      if (m && m.index != null) { hit = { at: m.index, len: m[0].length }; break; }
    }
    if (!hit && row.symbol.length >= 3) {
      const m = new RegExp(`(?<![\\w$])\\$?${escapeRe(row.symbol.toUpperCase())}(?![\\w])`).exec(title);
      if (m) hit = { at: m.index, len: m[0].length };
    }
    if (hit) {
      seen.add(row.id);
      found.push({ ...hit, row });
    }
  }
  // "Bitcoin" inside "Bitcoin Cash" is not a second coin: drop a match that sits inside a longer one. Where two coins
  // share a ticker, CoinGecko's order (largest first) has already kept the larger one.
  const kept = found.filter((f) => !found.some((g) => g !== f && g.len > f.len && g.at <= f.at && f.at + f.len <= g.at + g.len));
  return kept.sort((a, b) => a.at - b.at).slice(0, 3).map((f) => f.row);
}

/** A money level written in a title: "$1T", "$100B", "$2.5 billion", "$750M". Null when there is none. */
export function levelIn(title: string): number | null {
  const m = title.match(/\$\s?(\d+(?:\.\d+)?)\s?(t|tn|trillion|b|bn|billion|m|mn|million)\b/i);
  if (!m) return null;
  const k = m[2].toLowerCase();
  const mult = k.startsWith("t") ? 1e12 : k.startsWith("b") ? 1e9 : 1e6;
  return Number(m[1]) * mult;
}

/** A percentage level written in a title ("above 60%"). Null when there is none. */
export function percentIn(title: string): number | null {
  const m = title.match(/(\d+(?:\.\d+)?)\s?%/);
  return m ? Number(m[1]) : null;
}

export const money = (x: number): string => {
  if (x >= 1e12) return `$${(x / 1e12).toFixed(2)} trillion`;
  if (x >= 1e9) return `$${(x / 1e9).toFixed(x >= 1e11 ? 0 : 1)} billion`;
  return `$${(x / 1e6).toFixed(0)} million`;
};

function sideOf(now: number, level: number, unit: (x: number) => string): string {
  const gap = (now - level) / level;
  return `${now >= level ? "above" : "below"} the question's level of ${unit(level)} by ${Math.abs(gap * 100).toFixed(1)}%`;
}

const SETTLE_NOTE = "If the question settles on another site, such as CoinMarketCap, its figure can differ slightly.";

/** The reads for a matched question. Pure. */
export function buildCapReads(q: OutsideQuestion, kind: CapQuestion, global: Global | null, rows: CoinRow[], now: number): OutsideRead[] {
  const asOf = new Date(now).toISOString();
  const title = q.title ?? "";
  if (kind.kind === "dominance" || kind.kind === "total") {
    if (!global) return [];
    const at = global.updatedAt ? new Date(global.updatedAt).toISOString() : asOf;
    if (kind.kind === "total") {
      const lvl = levelIn(title);
      return [{
        id: "coingecko-market-value", source: SOURCE, url: GLOBAL_PAGE,
        label: "The whole crypto market's value",
        value: money(global.totalUsd),
        detail: `CoinGecko puts the value of all crypto coins together at ${money(global.totalUsd)}${lvl ? `, ${sideOf(global.totalUsd, lvl, money)}` : ""}. Crypto prices move several percent in a day, so the gap matters more the closer the question is to closing. ${SETTLE_NOTE}`,
        asOf: at,
      }];
    }
    const share = global.share[kind.coin];
    if (share == null) return [];
    const name = kind.coin === "btc" ? "Bitcoin" : "Ethereum";
    const lvl = percentIn(title);
    const pct = (x: number) => `${x.toFixed(2)}%`;
    return [{
      id: "coingecko-market-value", source: SOURCE, url: GLOBAL_PAGE,
      label: `${name}'s share of all crypto market value ("dominance")`,
      value: pct(share),
      detail: `CoinGecko puts ${name} at ${pct(share)} of the value of all crypto coins${lvl != null ? `, ${share >= lvl ? "above" : "below"} the question's ${pct(lvl)} by ${Math.abs(share - lvl).toFixed(2)} points` : ""}. This share counts stablecoins in the total; sites that leave some coins out give a different share. ${SETTLE_NOTE}`,
      asOf: at,
    }];
  }
  const coins = coinsIn(title, rows);
  if (!coins.length) return [];
  const reads: OutsideRead[] = [];
  const lvl = levelIn(title);
  for (const c of coins) {
    const fdvText = c.fdv != null && c.fdv > 0 ? `; fully diluted ${money(c.fdv)}` : "";
    const figure = kind.kind === "fdv" ? c.fdv : c.marketCap;
    const vs = lvl != null && figure != null && coins.length === 1 ? ` That is ${sideOf(figure, lvl, money)}.` : "";
    reads.push({
      id: "coingecko-market-value", source: SOURCE, url: coinPage(c.id),
      label: `${c.name}'s market value and rank`,
      value: `${money(c.marketCap)}${c.rank ? `, #${c.rank}` : ""}${fdvText}`,
      detail:
        `CoinGecko's market value for ${c.name} is ${money(c.marketCap)} (the coins in circulation times the price)${c.rank ? `, ranking it #${c.rank} among all coins` : ""}` +
        `${c.fdv != null && c.fdv > 0 ? `; counting every coin that will ever exist ("fully diluted") it is ${money(c.fdv)}` : ""}.${vs} ${SETTLE_NOTE}`,
      asOf: c.updated ?? asOf,
    });
  }
  if (kind.kind === "flip" && coins.length >= 2) {
    const [a, b] = coins;
    const ratio = a.marketCap / b.marketCap;
    reads.push({
      id: "coingecko-market-value", source: SOURCE, url: coinPage(a.id),
      label: `${a.name} against ${b.name}`,
      value: `${(ratio * 100).toFixed(1)}% of ${b.name}'s market value`,
      detail: ratio >= 1
        ? `${a.name}'s market value is already above ${b.name}'s on CoinGecko today.`
        : `${a.name}'s price would have to rise about ${((1 / ratio - 1) * 100).toFixed(0)}% against ${b.name}'s for its market value to pass it, with supplies unchanged.`,
      asOf,
    });
  }
  return reads;
}

// ---- requests: shared cache, daily cap and the stop switch, all in memory ----
let stopped = false;
let counted = { day: "", n: 0 };
const cache = new Map<string, { at: number; value: Promise<unknown | null> }>();

/** For tests. */
export function resetCoinGecko(): void {
  stopped = false;
  counted = { day: "", n: 0 };
  cache.clear();
}

async function getJson(path: string, now: number): Promise<unknown | null> {
  ensureEnvAliases();
  const key = process.env[COINGECKO_ENV];
  if (!key || stopped) return null;
  const hit = cache.get(path);
  if (hit && now - hit.at < KEEP_MS) return hit.value;
  const day = new Date(now).toISOString().slice(0, 10);
  if (counted.day !== day) counted = { day, n: 0 };
  if (counted.n >= PER_DAY) return null;
  counted.n++;
  const value = (async () => {
    try {
      const res = await politeFetch(`${API}${path}`, {
        headers: { "x-cg-demo-api-key": key, Accept: "application/json", "User-Agent": "PulseDesk/1.0" },
        signal: AbortSignal.timeout(8000),
      });
      if (res.status === 401 || res.status === 403 || res.status === 429) {
        stopped = true;
        return null;
      }
      if (res.status !== 200) return null;
      const text = await res.text();
      if (/^\s*</.test(text)) return null;
      return JSON.parse(text) as unknown;
    } catch {
      return null;
    }
  })();
  cache.set(path, { at: now, value });
  void value.then((v) => {
    if (v === null && cache.get(path)?.value === value) cache.delete(path);
  });
  return value;
}

export const readCoinGecko: OutsideReader = async (question, now) => {
  try {
    ensureEnvAliases();
    if (!process.env[COINGECKO_ENV]) return [];
    if (question.closesAt && Date.parse(question.closesAt) < now) return [];
    const kind = matchCapQuestion(question);
    if (!kind) return [];
    if (kind.kind === "dominance" || kind.kind === "total") {
      return buildCapReads(question, kind, parseGlobal(await getJson("/global", now)), [], now);
    }
    const rows = parseMarkets(await getJson("/coins/markets?vs_currency=usd&order=market_cap_desc&per_page=250&page=1", now));
    return buildCapReads(question, kind, null, rows, now);
  } catch {
    return [];
  }
};

export default readCoinGecko;
