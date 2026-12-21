// Builds src/lib/venue-coins-data.ts: coins with real trading on Bitstamp, Crypto.com, OKX, KuCoin or Gate.io that the
// site does not list yet (feeds round 4, owner 2026-12-08: "add more crypto tokens"). Rules and reasons:
// src/lib/venue-coins.ts.
//
// Run: node --experimental-strip-types scripts/build-venue-coins.mjs <cache-dir> [--day YYYY-MM-DD] [--cap N]
// Reads, ONE request a host (each answer kept in <cache-dir> and reused on a re-run), plain "PulseDesk/1.0":
//   the five venues' all-pairs tickers (venue-coins.ts VENUE_TICKERS_URL) and CoinPaprika's /v1/tickers.
// A host that does not answer 200 with JSON stops the build with nothing written; it is never retried from another
// host or client. binance.com and api.bybit.com are refused hosts and are not read.
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { BOARD_COIN_IDS } from "../src/lib/market-lists.ts";
import { KRAKEN_COINS, MORE_COINBASE_COINS } from "../src/lib/more-coins-data.ts";
import { MIN_VENUE_USD, NOT_COINS, PRICE_MATCH, VENUE_NAME, VENUE_ORDER, VENUE_TICKERS_URL, leveragedTicker, listVenueCoins, parsePaprika, parseVenueTickers, pegged } from "../src/lib/venue-coins.ts";
// pipeline6: the list as committed, so a coin already listed stays while its venue trades it (src/lib/coin-keep.ts).
// The venues' all-pairs answers carry no "delisted" mark: a coin leaves when its pair is missing from its venue's
// answer four rebuilds in a row (VENUE_COINS_MISSES carries the count), or when a day-independent rule rules it out.
import * as PREV from "../src/lib/venue-coins-data.ts";
import { MAX_MISSES, keepListed, shrinkShare } from "../src/lib/coin-keep.ts";

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = join(HERE, "..", "src", "lib", "venue-coins-data.ts");
const cache = process.argv[2];
if (!cache) {
  console.error("usage: node --experimental-strip-types scripts/build-venue-coins.mjs <cache-dir> [--day YYYY-MM-DD] [--cap N]");
  process.exit(2);
}
mkdirSync(cache, { recursive: true });
const arg = (name) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : null; };
const DAY = arg("--day") ?? new Date().toISOString().slice(0, 10);
const CAP = arg("--cap") ? Number(arg("--cap")) : Infinity;

const FILES = {
  bitstamp: "bitstamp-ticker.json", okx: "okx-tickers.json", cryptocom: "cryptocom-tickers.json", kucoin: "kucoin-alltickers.json", gate: "gate-tickers.json",
};
async function read(file, url) {
  const path = join(cache, file);
  if (!existsSync(path)) {
    const res = await fetch(url, { headers: { "User-Agent": "PulseDesk/1.0", Accept: "application/json" }, signal: AbortSignal.timeout(40_000) });
    if (res.status !== 200 || /text\/html/i.test(res.headers.get("content-type") ?? "")) throw new Error(`${new URL(url).host} answered ${res.status}: stopped, nothing written`);
    writeFileSync(path, Buffer.from(await res.arrayBuffer()));
    await new Promise((r) => setTimeout(r, 1500));
  }
  return JSON.parse(readFileSync(path, "utf8"));
}

const ticks = new Map();
for (const venue of VENUE_ORDER) ticks.set(venue, parseVenueTickers(venue, await read(FILES[venue], VENUE_TICKERS_URL[venue])));
const paprika = parsePaprika(await read("coinpaprika-tickers.json", "https://api.coinpaprika.com/v1/tickers"));
const onSite = new Set([...BOARD_COIN_IDS, ...MORE_COINBASE_COINS.map((c) => c[0]), ...KRAKEN_COINS.map((c) => c[0])].map((id) => id.replace(/-USD$/, "")));
const listed = listVenueCoins(ticks, paprika, onSite, CAP);
const left = listed.left;
const fromRow = (r) => ({ id: r[0], label: r[1], name: r[2], venue: r[3], pair: r[4], quote: r[5], paprika: r[6], rank: r[7], usdVolume: r[8] });
const freshIds = new Set(listed.coins.map((c) => c.id));
const keep = keepListed({
  prev: (PREV.VENUE_COINS ?? []).map(fromRow), prevMisses: PREV.VENUE_COINS_MISSES ?? {}, fresh: listed.coins, idOf: (c) => c.id,
  statusOf: (c) => {
    if (onSite.has(c.label)) return { state: "ruled out", why: "on the site's Coinbase, Kraken or board lists now" };
    if (NOT_COINS.has(c.label) || leveragedTicker(c.label)) return { state: "ruled out", why: "a currency, peg, gold token, copy or leveraged token" };
    const t = (ticks.get(c.venue) ?? []).find((x) => x.pair === c.pair);
    if (!t) return { state: "missing" };
    if (pegged(t)) return { state: "ruled out", why: "pegged to the dollar" };
    return { state: "traded", row: { ...c, usdVolume: Math.round(t.traded ?? 0) } };
  },
});
// A kept coin and a newly listed one never share a ticker (the fresh read wins).
const coins = keep.rows.filter((c, i, all) => freshIds.has(c.id) || all.findIndex((x) => x.label === c.label) === i).sort((a, b) => b.usdVolume - a.usdVolume || (a.id < b.id ? -1 : 1));
const byVenue = Object.fromEntries(VENUE_ORDER.map((v) => [v, coins.filter((c) => c.venue === v).length]));
const esc = (s) => JSON.stringify(s);
const body = `// Generated by \`node --experimental-strip-types scripts/build-venue-coins.mjs <cache-dir>\`. Do not edit by hand.
// Coins with at least $${MIN_VENUE_USD.toLocaleString("en-US")} traded in 24 hours on one of five further exchanges, that Coinbase and
// Kraken do not carry on this site, each matched by ticker AND price (within ${PRICE_MATCH * 100}%) to one CoinPaprika listing
// (rules: src/lib/venue-coins.ts). Display, search and single pages only: nothing scored, ranked or graded reads this
// file. Live prices are never stored here; the 24-hour volume is the build's read, kept only to order the rows.
import type { CoinVenue } from "./venue-coins.ts";
export const VENUE_COINS_READ_AT = ${esc(DAY)};
export const VENUE_COINS_BY_VENUE: Record<CoinVenue, number> = ${JSON.stringify(byVenue)};
/** [board id, ticker, name, venue, the venue's pair, quote currency, CoinPaprika id, CoinPaprika rank, 24h volume in the quote currency at the build]. */
export const VENUE_COINS: ReadonlyArray<readonly [id: string, label: string, name: string, venue: CoinVenue, pair: string, quote: "USD" | "USDT", paprika: string, rank: number, usdVolume: number]> = [
${coins.map((c) => `  [${[c.id, c.label, c.name, c.venue, c.pair, c.quote, c.paprika].map(esc).join(",")},${c.rank},${c.usdVolume}],`).join("\n")}
];
/** What the build left out, and why (counts over all five venues' USD and USDT pairs; coins kept from the list are not counted here). */
export const VENUE_COINS_LEFT_OUT = ${JSON.stringify(left, null, 2)} as const;
/** Kept coins missing from their venue's answer, and on how many rebuilds in a row (src/lib/coin-keep.ts: out at ${MAX_MISSES}). */
export const VENUE_COINS_MISSES: Record<string, number> = ${JSON.stringify(keep.misses)};
`;
writeFileSync(OUT, body);
const before = (PREV.VENUE_COINS ?? []).length;
console.log(`${before} before; shrank ${(shrinkShare(before, coins.length) * 100).toFixed(1)}%; kept, dropped and added:`, JSON.stringify({ kept: keep.kept, dropped: keep.dropped, added: keep.added }));
console.log(`${coins.length} coins written (${VENUE_ORDER.map((v) => `${VENUE_NAME[v]} ${byVenue[v]}`).join(", ")}); left out:`, left);
