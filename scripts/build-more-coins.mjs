// Builds src/lib/more-coins-data.ts: every further coin with real dollar trading on Coinbase Exchange or Kraken that the
// board does not list yet (assets round 2, owner 2026-12-07: "add more stocks and assets").
//
// Run: node --experimental-strip-types scripts/build-more-coins.mjs <cache-dir> [--day YYYY-MM-DD]
// Reads, one request at a time (each file kept in <cache-dir> and reused on a re-run):
//   Coinbase Exchange  /products, /products/stats, /currencies   (api.exchange.coinbase.com)
//   Kraken             /0/public/AssetPairs, /0/public/Ticker     (api.kraken.com)
// The stats and ticker reads are each coin's live price: a coin is kept only when that read priced it.
//
// RULES. "Real volume": at least MIN_USD_VOLUME dollars traded on that venue in the last 24 hours. Left out: coins
// already on the board; dollar-pegged coins (a price within 2% of $1 that moved less than 1% in the day); currencies
// and gold tokens; wrapped or staked copies of another coin. A coin on both venues is read from Coinbase (the board's
// coin venue, with a live socket); Kraken adds only the coins Coinbase does not trade against the dollar.
// KEPT (pipeline6, src/lib/coin-keep.ts): a coin on the committed list stays while its venue still trades it, at any
// volume; it leaves when its venue marks it delisted, when it is missing from its venue's read four rebuilds in a row
// (MORE_COINS_MISSES carries the count), or when a rule that does not depend on the day rules it out.
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { ADDED_COINS, ORIGINAL_COIN_IDS } from "../src/lib/market-lists.ts";
// pipeline6: the list as committed, so a coin already listed stays while its venue trades it (src/lib/coin-keep.ts).
import * as PREV from "../src/lib/more-coins-data.ts";
import { MAX_MISSES, keepListed, shrinkShare } from "../src/lib/coin-keep.ts";

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = join(HERE, "..", "src", "lib", "more-coins-data.ts");
const UA = "Mozilla/5.0 (compatible; PulseDesk/1.0)";
export const MIN_USD_VOLUME = 250_000;
const cache = process.argv[2];
if (!cache) {
  console.error("usage: node --experimental-strip-types scripts/build-more-coins.mjs <cache-dir> [--day YYYY-MM-DD]");
  process.exit(2);
}
mkdirSync(cache, { recursive: true });
const dayArg = process.argv.indexOf("--day");
const DAY = dayArg > 0 ? process.argv[dayArg + 1] : new Date().toISOString().slice(0, 10);

const FILES = {
  "products.json": "https://api.exchange.coinbase.com/products",
  "products-stats.json": "https://api.exchange.coinbase.com/products/stats",
  "currencies.json": "https://api.exchange.coinbase.com/currencies",
  "kraken-pairs.json": "https://api.kraken.com/0/public/AssetPairs",
  "kraken-ticker.json": "https://api.kraken.com/0/public/Ticker",
};
async function read(file) {
  const path = join(cache, file);
  if (!existsSync(path)) {
    const res = await fetch(FILES[file], { headers: { "User-Agent": UA, Accept: "application/json" }, signal: AbortSignal.timeout(30_000) });
    if (res.status !== 200 || /text\/html/i.test(res.headers.get("content-type") ?? "")) throw new Error(`${new URL(FILES[file]).host} answered ${res.status}: stopped, nothing written`);
    writeFileSync(path, Buffer.from(await res.arrayBuffer()));
    await new Promise((r) => setTimeout(r, 1500));
  }
  return JSON.parse(readFileSync(path, "utf8"));
}

/** Currencies, gold tokens and copies of another coin: never listed as coins. */
const NOT_COINS = new Set([
  "USD", "EUR", "GBP", "AUD", "CAD", "CHF", "JPY", "AED", "SGD",
  // Coins pegged to the euro.
  "EURC", "EURCV", "EURQ", "EURR", "EURT", "EURS", "EURI",
  "XAUT", "PAXG", "WBTC", "CBBTC", "CBETH", "STETH", "WSTETH", "RETH", "MSOL", "JITOSOL", "LSETH", "WETH", "WAXL",
]);
const pegged = (last, high, low) => Math.abs(last - 1) < 0.02 && high > 0 && (high - low) / last < 0.01;
/** Kraken: the day's volume-weighted price within 1% of $1 (a single stray print can widen the day's high and low). */
const peggedByVwap = (vwap) => Math.abs(vwap - 1) < 0.01;

async function main() {
  const [products, stats, currencies, kPairs, kTicker] = [await read("products.json"), await read("products-stats.json"), await read("currencies.json"), await read("kraken-pairs.json"), await read("kraken-ticker.json")];
  const onBoard = new Set([...ORIGINAL_COIN_IDS, ...ADDED_COINS.map((c) => c.symbol)]);
  const nameOf = new Map(currencies.map((c) => [String(c.id).toUpperCase(), String(c.name ?? "").trim()]));
  const left = { "on the board already": 0, "under the volume bar": 0, "a currency, gold token or copy of a coin": 0, "pegged to the dollar": 0, "no price": 0 };

  const coinbase = [];
  const cbUsd = new Set();
  const productById = new Map(products.map((p) => [String(p.id), p]));
  for (const p of products) {
    if (p.quote_currency !== "USD" || p.status !== "online" || p.trading_disabled) continue;
    cbUsd.add(String(p.base_currency).toUpperCase());
    const s = stats[p.id]?.stats_24hour;
    const last = Number(s?.last), high = Number(s?.high), low = Number(s?.low), vol = Number(s?.volume);
    const base = String(p.base_currency).toUpperCase();
    if (onBoard.has(p.id)) left["on the board already"]++;
    else if (!(last > 0)) left["no price"]++;
    else if (NOT_COINS.has(base)) left["a currency, gold token or copy of a coin"]++;
    else if (pegged(last, high, low)) left["pegged to the dollar"]++;
    else if (!(vol * last >= MIN_USD_VOLUME)) left["under the volume bar"]++;
    else coinbase.push([p.id, base, nameOf.get(base) || base, Math.round(vol * last)]);
  }
  const cbKeep = keepListed({
    prev: PREV.MORE_COINBASE_COINS ?? [], prevMisses: PREV.MORE_COINS_MISSES ?? {}, fresh: coinbase, idOf: (r) => r[0],
    statusOf: (r) => {
      const p = productById.get(r[0]);
      if (!p) return { state: "missing" };
      if (p.status === "delisted") return { state: "delisted" };
      const base = String(p.base_currency).toUpperCase();
      if (onBoard.has(r[0])) return { state: "ruled out", why: "on the board now" };
      if (NOT_COINS.has(base)) return { state: "ruled out", why: "a currency, gold token or copy of a coin" };
      const st = stats[p.id]?.stats_24hour;
      const last = Number(st?.last), high = Number(st?.high), low = Number(st?.low), vol = Number(st?.volume);
      if (p.quote_currency !== "USD" || p.status !== "online" || p.trading_disabled || !(last > 0)) return { state: "missing" };
      if (pegged(last, high, low)) return { state: "ruled out", why: "pegged to the dollar" };
      return { state: "traded", row: [r[0], r[1], r[2], Math.round((vol > 0 ? vol : 0) * last)] };
    },
  });
  coinbase.length = 0;
  coinbase.push(...cbKeep.rows);
  coinbase.sort((a, b) => b[3] - a[3]);

  const kraken = [];
  const kLeft = { "traded on Coinbase (read there)": 0, "under the volume bar": 0, "a currency, gold token or copy of a coin": 0, "pegged to the dollar": 0, "no price": 0 };
  const ALIAS = { XBT: "BTC", XDG: "DOGE" };
  for (const [key, p] of Object.entries(kPairs.result ?? {})) {
    if (!["ZUSD", "USD"].includes(p.quote) || (p.status && p.status !== "online") || !p.wsname || key.endsWith(".d")) continue;
    const raw = p.wsname.split("/")[0];
    const base = ALIAS[raw] ?? raw;
    const t = kTicker.result?.[key];
    const last = Number(t?.c?.[0]), high = Number(t?.h?.[1]), low = Number(t?.l?.[1]), vol = Number(t?.v?.[1]), vwap = Number(t?.p?.[1]);
    if (cbUsd.has(base) || onBoard.has(`${base}-USD`)) kLeft["traded on Coinbase (read there)"]++;
    else if (!(last > 0)) kLeft["no price"]++;
    else if (NOT_COINS.has(base)) kLeft["a currency, gold token or copy of a coin"]++;
    else if (pegged(last, high, low) || peggedByVwap(vwap)) kLeft["pegged to the dollar"]++;
    else if (!(vol * vwap >= MIN_USD_VOLUME)) kLeft["under the volume bar"]++;
    else kraken.push([`${base}-USD`, base, nameOf.get(base) || base, p.altname, key, Math.round(vol * vwap)]);
  }
  const onCoinbase = new Set(coinbase.map((r) => r[0]));
  const krKeep = keepListed({
    prev: PREV.KRAKEN_COINS ?? [], prevMisses: PREV.MORE_COINS_MISSES ?? {}, fresh: kraken, idOf: (r) => r[0],
    statusOf: (r) => {
      const p = kPairs.result?.[r[4]];
      if (!p) return { state: "missing" };
      if (p.status === "delisted") return { state: "delisted" };
      if (onCoinbase.has(r[0])) return { state: "ruled out", why: "listed from Coinbase now" };
      if (onBoard.has(r[0])) return { state: "ruled out", why: "on the board now" };
      if (NOT_COINS.has(r[1])) return { state: "ruled out", why: "a currency, gold token or copy of a coin" };
      const t = kTicker.result?.[r[4]];
      const last = Number(t?.c?.[0]), vol = Number(t?.v?.[1]), vwap = Number(t?.p?.[1]);
      if ((p.status && p.status !== "online") || !(last > 0)) return { state: "missing" };
      if (peggedByVwap(vwap)) return { state: "ruled out", why: "pegged to the dollar" };
      return { state: "traded", row: [r[0], r[1], r[2], r[3], r[4], Math.round((vol > 0 ? vol : 0) * (vwap > 0 ? vwap : last))] };
    },
  });
  kraken.length = 0;
  kraken.push(...krKeep.rows);
  kraken.sort((a, b) => b[5] - a[5]);
  const misses = { ...cbKeep.misses, ...krKeep.misses };
  const kept = { coinbase: { kept: cbKeep.kept, dropped: cbKeep.dropped, added: cbKeep.added }, kraken: { kept: krKeep.kept, dropped: krKeep.dropped, added: krKeep.added } };

  const text = `// Generated by \`node --experimental-strip-types scripts/build-more-coins.mjs <cache-dir>\`. Do not edit by hand.
// Every further coin with real dollar trading (at least $${MIN_USD_VOLUME.toLocaleString("en-US")} in 24 hours on the venue) that the board did not list,
// from Coinbase Exchange's and Kraken's own product lists, each priced live by that venue's read the same day. Display,
// search and single pages only: nothing scored, ranked or graded reads this file. Live prices are never stored here;
// the 24-hour dollar volume is the build's read, kept only to order the rows.
export const MORE_COINS_READ_AT = ${JSON.stringify(DAY)};
/** ${coinbase.length} Coinbase USD products: [Coinbase product id, ticker, name, 24h dollar volume at the build]. */
export const MORE_COINBASE_COINS: ReadonlyArray<readonly [id: string, label: string, name: string, usdVolume: number]> = [
${coinbase.map((r) => `  ${JSON.stringify(r)},`).join("\n")}
];
/** ${kraken.length} Kraken USD pairs Coinbase does not trade: [board id, ticker, name, Kraken pair, Kraken ticker key, 24h dollar volume]. */
export const KRAKEN_COINS: ReadonlyArray<readonly [id: string, label: string, name: string, pair: string, key: string, usdVolume: number]> = [
${kraken.map((r) => `  ${JSON.stringify(r)},`).join("\n")}
];
/** What each venue's read left out, and why (counts over the read; coins kept from the list are not counted here). */
export const MORE_COINS_LEFT_OUT = ${JSON.stringify({ coinbase: left, kraken: kLeft }, null, 2)};
/** Kept coins missing from their venue's read, and on how many rebuilds in a row (src/lib/coin-keep.ts: out at ${MAX_MISSES}). */
export const MORE_COINS_MISSES: Record<string, number> = ${JSON.stringify(misses)};
`;
  writeFileSync(OUT, text);
  const before = (PREV.MORE_COINBASE_COINS ?? []).length + (PREV.KRAKEN_COINS ?? []).length;
  const after = coinbase.length + kraken.length;
  console.log(`wrote ${coinbase.length} Coinbase and ${kraken.length} Kraken coins (${before} before; shrank ${(shrinkShare(before, after) * 100).toFixed(1)}%)`, JSON.stringify({ coinbase: left, kraken: kLeft }));
  console.log("kept, dropped and added:", JSON.stringify(kept));
}
main().catch((e) => {
  console.error(String(e?.message ?? e));
  process.exit(1);
});
