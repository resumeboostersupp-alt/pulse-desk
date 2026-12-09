// The markets added to the board for browsing, search and single pages (2026-12-05), and where each one's prices
// come from. Pure data: no server imports, so the search, the board and tests can all read it.
//
// None of these lists feeds a scan, a screen, the Picks model, the model portfolio, the collector or a backtest.
// Those read the board's original lists in src/lib/market.functions.ts (NAMES, MORE, MORE2, COINS, FX, FUTURES),
// which are left exactly as they were; scripts/backtest-entry-open-close.mjs reads those six by name from that file's
// text, so nothing here may be named after them.

import { KRAKEN_COINS, MORE_COINBASE_COINS } from "./more-coins-data.ts";
import { VENUE_COINS } from "./venue-coins-data.ts";
import { VENUE_NAME, type CoinVenue } from "./venue-coins.ts";

export type BoardKind = "equity" | "crypto" | "fx" | "futures";

/** Coins added on 2026-12-05: with the board's 18, the 60 coins with the most dollar trading against USD on Coinbase
 * Exchange (one /products and one /products/stats read that day), less fixed-price coins (USDT), a gold-backed token
 * (PAXG) and a staked duplicate of ether (CBETH). ATOM and APT were on the board already and stay. Where the
 * coin's full name was not certain, the name is its ticker. */
export const ADDED_COINS: Array<{ symbol: string; label: string; name: string }> = [
  { symbol: "ZEC-USD", label: "ZEC", name: "Zcash" },
  { symbol: "HYPE-USD", label: "HYPE", name: "Hyperliquid" },
  { symbol: "XLM-USD", label: "XLM", name: "Stellar" },
  { symbol: "VVV-USD", label: "VVV", name: "Venice Token" },
  { symbol: "TAO-USD", label: "TAO", name: "Bittensor" },
  { symbol: "STRK-USD", label: "STRK", name: "Starknet" },
  { symbol: "HBAR-USD", label: "HBAR", name: "Hedera" },
  { symbol: "ALGO-USD", label: "ALGO", name: "Algorand" },
  { symbol: "QNT-USD", label: "QNT", name: "Quant" },
  { symbol: "AERO-USD", label: "AERO", name: "Aerodrome" },
  { symbol: "PEPE-USD", label: "PEPE", name: "Pepe" },
  { symbol: "ENA-USD", label: "ENA", name: "Ethena" },
  { symbol: "AAVE-USD", label: "AAVE", name: "Aave" },
  { symbol: "LIGHTER-USD", label: "LIGHTER", name: "Lighter" },
  { symbol: "ONDO-USD", label: "ONDO", name: "Ondo" },
  { symbol: "PUMP-USD", label: "PUMP", name: "Pump.fun" },
  { symbol: "ICP-USD", label: "ICP", name: "Internet Computer" },
  { symbol: "MON-USD", label: "MON", name: "Monad" },
  { symbol: "INJ-USD", label: "INJ", name: "Injective" },
  { symbol: "RENDER-USD", label: "RENDER", name: "Render" },
  { symbol: "ZRO-USD", label: "ZRO", name: "LayerZero" },
  { symbol: "COMP-USD", label: "COMP", name: "Compound" },
  { symbol: "TRUMP-USD", label: "TRUMP", name: "Official Trump" },
  { symbol: "MANTLE-USD", label: "MANTLE", name: "Mantle" },
  { symbol: "FARTCOIN-USD", label: "FARTCOIN", name: "Fartcoin" },
  { symbol: "WLFI-USD", label: "WLFI", name: "World Liberty Financial" },
  { symbol: "FET-USD", label: "FET", name: "Artificial Superintelligence Alliance" },
  { symbol: "USELESS-USD", label: "USELESS", name: "Useless Coin" },
  { symbol: "MORPHO-USD", label: "MORPHO", name: "Morpho" },
  { symbol: "PENGU-USD", label: "PENGU", name: "Pudgy Penguins" },
  { symbol: "SKY-USD", label: "SKY", name: "Sky" },
  { symbol: "FIGHT-USD", label: "FIGHT", name: "FIGHT" },
  { symbol: "DRV-USD", label: "DRV", name: "Derive" },
  { symbol: "XPL-USD", label: "XPL", name: "Plasma" },
  { symbol: "PONS-USD", label: "PONS", name: "PONS" },
  { symbol: "CRV-USD", label: "CRV", name: "Curve" },
  { symbol: "SHIB-USD", label: "SHIB", name: "Shiba Inu" },
  { symbol: "WLD-USD", label: "WLD", name: "Worldcoin" },
  { symbol: "CT-USD", label: "CT", name: "CT" },
  { symbol: "ARB-USD", label: "ARB", name: "Arbitrum" },
  { symbol: "FIL-USD", label: "FIL", name: "Filecoin" },
  { symbol: "POL-USD", label: "POL", name: "Polygon" },
  { symbol: "PEARL-USD", label: "PEARL", name: "PEARL" },
  { symbol: "WIF-USD", label: "WIF", name: "dogwifhat" },
];

/**
 * Added coins whose daily history is read from Yahoo's plain <COIN>-USD symbol. Each is a coin trading since 2020 or
 * earlier, and on 2026-12-05 Yahoo's symbol carried that coin's own name and a price within 0.5% of Coinbase's.
 * Every other added coin reads Coinbase's own daily candles (about 300 days): Yahoo files newer coins under numbered
 * symbols, and its plain ARB-USD that day was a different token ("ARbit", priced at a hundredth of a cent).
 */
export const YAHOO_PLAIN_COINS = new Set(["XLM-USD", "HBAR-USD", "ALGO-USD", "AAVE-USD", "ICP-USD", "FIL-USD", "SHIB-USD", "ZEC-USD", "CRV-USD", "QNT-USD", "INJ-USD"]);

/** Added coins whose prices and history come from Coinbase Exchange, never from Yahoo (the 2026-12-07 additions too). */
export const COINBASE_ONLY_COINS = new Set([...ADDED_COINS.map((c) => c.symbol).filter((id) => !YAHOO_PLAIN_COINS.has(id)), ...MORE_COINBASE_COINS.map((c) => c[0])]);

/**
 * Coins added on 2026-12-07 (assets round 2): every further Coinbase USD product and every Kraken USD pair Coinbase does
 * not trade, with at least $250,000 traded in the day (src/lib/more-coins-data.ts, scripts/build-more-coins.mjs). The
 * Coinbase ones are priced like the coins above (Coinbase's day summary on the board, its socket while on screen, its
 * daily candles on the chart). The Kraken ones are priced by Kraken's ticker on the board's 15-second poll (Kraken has
 * no socket on this site) and charted from Kraken's daily bars; their change is since 00:00 UTC, Kraken's day open.
 */
export const MORE_COIN_ITEMS: Array<{ symbol: string; label: string; name: string; venue: "coinbase" | "kraken" | CoinVenue }> = [
  ...MORE_COINBASE_COINS.map(([symbol, label, name]) => ({ symbol, label, name, venue: "coinbase" as const })),
  ...KRAKEN_COINS.map(([symbol, label, name]) => ({ symbol, label, name: name === label ? `${label} (Kraken)` : `${name} (Kraken)`, venue: "kraken" as const })),
  // Feeds round 4 (2026-12-08): coins neither Coinbase nor Kraken carries here, from five further exchanges' public
  // tickers (venue-coins.ts). The venue is in the name; a USDT market says so (its price is in USDT, not converted).
  ...VENUE_COINS.map(([symbol, label, name, venue, , quote]) => ({ symbol, label, name: `${name} (${VENUE_NAME[venue]}${quote === "USDT" ? ", in USDT" : ""})`, venue })),
];
/** Coins read from one of the further exchanges by board id: the venue, its pair name and the quote currency. Polled only (no socket). */
export const VENUE_PAIRS: ReadonlyMap<string, { venue: CoinVenue; pair: string; quote: "USD" | "USDT" }> = new Map(VENUE_COINS.map(([id, , , venue, pair, quote]) => [id, { venue, pair, quote }]));
/** Whether a coin id is priced by a further exchange's poll (no Coinbase product, no socket of any kind). */
export const isPolledCoin = (id: string | null | undefined): boolean => VENUE_PAIRS.has(String(id ?? ""));
/** Kraken coins by board id: the Kraken pair name (for its bars) and ticker key (for its prices). */
export const KRAKEN_PAIRS: ReadonlyMap<string, { pair: string; key: string }> = new Map(KRAKEN_COINS.map(([id, , , pair, key]) => [id, { pair, key }]));
/** Whether a coin id is read from Kraken (no Coinbase product, no socket). */
export const isKrakenCoin = (id: string | null | undefined): boolean => KRAKEN_PAIRS.has(String(id ?? ""));

/** The board's original 18 coins (COINS in market.functions.ts), in its order. */
export const ORIGINAL_COIN_IDS = ["BTC-USD", "ETH-USD", "SOL-USD", "XRP-USD", "BNB-USD", "DOGE-USD", "LINK-USD", "ADA-USD", "AVAX-USD", "DOT-USD", "LTC-USD", "BCH-USD", "UNI-USD", "ATOM-USD", "NEAR-USD", "APT-USD", "SUI-USD", "TON-USD"];

/** Every coin on the board: the original 18, then the added ones. All are Coinbase USD products. */
export const BOARD_COIN_IDS = [...ORIGINAL_COIN_IDS, ...ADDED_COINS.map((c) => c.symbol)];

export type FxGroup = "Majors" | "Crosses" | "Dollar against other currencies" | "Dollar index";

/** The board's original seven pairs are majors; these are added. Every Yahoo symbol was answered by Yahoo on 2026-12-05. */
export const ADDED_FX: Array<{ id: string; symbol: string; name: string; yahoo: string; group: FxGroup }> = [
  { id: "EURGBP", symbol: "EURGBP", name: "Euro in pounds", yahoo: "EURGBP=X", group: "Crosses" },
  { id: "EURJPY", symbol: "EURJPY", name: "Euro in yen", yahoo: "EURJPY=X", group: "Crosses" },
  { id: "GBPJPY", symbol: "GBPJPY", name: "Pound in yen", yahoo: "GBPJPY=X", group: "Crosses" },
  { id: "EURCHF", symbol: "EURCHF", name: "Euro in Swiss francs", yahoo: "EURCHF=X", group: "Crosses" },
  { id: "AUDJPY", symbol: "AUDJPY", name: "Aussie in yen", yahoo: "AUDJPY=X", group: "Crosses" },
  { id: "EURAUD", symbol: "EURAUD", name: "Euro in Australian dollars", yahoo: "EURAUD=X", group: "Crosses" },
  { id: "EURCAD", symbol: "EURCAD", name: "Euro in Canadian dollars", yahoo: "EURCAD=X", group: "Crosses" },
  { id: "GBPCHF", symbol: "GBPCHF", name: "Pound in Swiss francs", yahoo: "GBPCHF=X", group: "Crosses" },
  { id: "CADJPY", symbol: "CADJPY", name: "Canadian dollar in yen", yahoo: "CADJPY=X", group: "Crosses" },
  { id: "CHFJPY", symbol: "CHFJPY", name: "Swiss franc in yen", yahoo: "CHFJPY=X", group: "Crosses" },
  { id: "AUDNZD", symbol: "AUDNZD", name: "Aussie in New Zealand dollars", yahoo: "AUDNZD=X", group: "Crosses" },
  { id: "NZDJPY", symbol: "NZDJPY", name: "New Zealand dollar in yen", yahoo: "NZDJPY=X", group: "Crosses" },
  { id: "GBPAUD", symbol: "GBPAUD", name: "Pound in Australian dollars", yahoo: "GBPAUD=X", group: "Crosses" },
  { id: "EURNZD", symbol: "EURNZD", name: "Euro in New Zealand dollars", yahoo: "EURNZD=X", group: "Crosses" },
  { id: "AUDCAD", symbol: "AUDCAD", name: "Aussie in Canadian dollars", yahoo: "AUDCAD=X", group: "Crosses" },
  { id: "GBPCAD", symbol: "GBPCAD", name: "Pound in Canadian dollars", yahoo: "GBPCAD=X", group: "Crosses" },
  { id: "USDMXN", symbol: "MXN", name: "Mexican peso", yahoo: "USDMXN=X", group: "Dollar against other currencies" },
  { id: "USDBRL", symbol: "BRL", name: "Brazilian real", yahoo: "USDBRL=X", group: "Dollar against other currencies" },
  { id: "USDZAR", symbol: "ZAR", name: "South African rand", yahoo: "USDZAR=X", group: "Dollar against other currencies" },
  { id: "USDINR", symbol: "INR", name: "Indian rupee", yahoo: "USDINR=X", group: "Dollar against other currencies" },
  { id: "USDCNH", symbol: "CNH", name: "Chinese yuan (offshore)", yahoo: "USDCNH=X", group: "Dollar against other currencies" },
  { id: "USDCNY", symbol: "CNY", name: "Chinese yuan (onshore)", yahoo: "USDCNY=X", group: "Dollar against other currencies" },
  { id: "USDKRW", symbol: "KRW", name: "South Korean won", yahoo: "USDKRW=X", group: "Dollar against other currencies" },
  { id: "USDSGD", symbol: "SGD", name: "Singapore dollar", yahoo: "USDSGD=X", group: "Dollar against other currencies" },
  { id: "USDHKD", symbol: "HKD", name: "Hong Kong dollar", yahoo: "USDHKD=X", group: "Dollar against other currencies" },
  { id: "USDTWD", symbol: "TWD", name: "Taiwan dollar", yahoo: "USDTWD=X", group: "Dollar against other currencies" },
  { id: "USDTRY", symbol: "TRY", name: "Turkish lira", yahoo: "USDTRY=X", group: "Dollar against other currencies" },
  { id: "USDPLN", symbol: "PLN", name: "Polish zloty", yahoo: "USDPLN=X", group: "Dollar against other currencies" },
  { id: "USDSEK", symbol: "SEK", name: "Swedish krona", yahoo: "USDSEK=X", group: "Dollar against other currencies" },
  { id: "USDNOK", symbol: "NOK", name: "Norwegian krone", yahoo: "USDNOK=X", group: "Dollar against other currencies" },
  { id: "USDDKK", symbol: "DKK", name: "Danish krone", yahoo: "USDDKK=X", group: "Dollar against other currencies" },
  { id: "USDCZK", symbol: "CZK", name: "Czech koruna", yahoo: "USDCZK=X", group: "Dollar against other currencies" },
  { id: "USDHUF", symbol: "HUF", name: "Hungarian forint", yahoo: "USDHUF=X", group: "Dollar against other currencies" },
  { id: "USDILS", symbol: "ILS", name: "Israeli shekel", yahoo: "USDILS=X", group: "Dollar against other currencies" },
  { id: "USDTHB", symbol: "THB", name: "Thai baht", yahoo: "USDTHB=X", group: "Dollar against other currencies" },
  { id: "USDIDR", symbol: "IDR", name: "Indonesian rupiah", yahoo: "USDIDR=X", group: "Dollar against other currencies" },
  { id: "USDPHP", symbol: "PHP", name: "Philippine peso", yahoo: "USDPHP=X", group: "Dollar against other currencies" },
  { id: "USDCLP", symbol: "CLP", name: "Chilean peso", yahoo: "USDCLP=X", group: "Dollar against other currencies" },
  { id: "USDCOP", symbol: "COP", name: "Colombian peso", yahoo: "USDCOP=X", group: "Dollar against other currencies" },
  // Added later on 2026-12-05 (feeds round): more crosses and emerging-market pairs. Each symbol was answered by Yahoo's
  // batched quote that day with a current price and a trade time.
  { id: "EURSEK", symbol: "EURSEK", name: "Euro in Swedish krona", yahoo: "EURSEK=X", group: "Crosses" },
  { id: "EURNOK", symbol: "EURNOK", name: "Euro in Norwegian krone", yahoo: "EURNOK=X", group: "Crosses" },
  { id: "EURPLN", symbol: "EURPLN", name: "Euro in Polish zloty", yahoo: "EURPLN=X", group: "Crosses" },
  { id: "EURHUF", symbol: "EURHUF", name: "Euro in Hungarian forint", yahoo: "EURHUF=X", group: "Crosses" },
  { id: "EURCZK", symbol: "EURCZK", name: "Euro in Czech koruna", yahoo: "EURCZK=X", group: "Crosses" },
  { id: "EURTRY", symbol: "EURTRY", name: "Euro in Turkish lira", yahoo: "EURTRY=X", group: "Crosses" },
  { id: "EURZAR", symbol: "EURZAR", name: "Euro in South African rand", yahoo: "EURZAR=X", group: "Crosses" },
  { id: "EURMXN", symbol: "EURMXN", name: "Euro in Mexican peso", yahoo: "EURMXN=X", group: "Crosses" },
  { id: "EURSGD", symbol: "EURSGD", name: "Euro in Singapore dollars", yahoo: "EURSGD=X", group: "Crosses" },
  { id: "EURHKD", symbol: "EURHKD", name: "Euro in Hong Kong dollars", yahoo: "EURHKD=X", group: "Crosses" },
  { id: "EURDKK", symbol: "EURDKK", name: "Euro in Danish krone", yahoo: "EURDKK=X", group: "Crosses" },
  { id: "GBPNZD", symbol: "GBPNZD", name: "Pound in New Zealand dollars", yahoo: "GBPNZD=X", group: "Crosses" },
  { id: "GBPSGD", symbol: "GBPSGD", name: "Pound in Singapore dollars", yahoo: "GBPSGD=X", group: "Crosses" },
  { id: "GBPZAR", symbol: "GBPZAR", name: "Pound in South African rand", yahoo: "GBPZAR=X", group: "Crosses" },
  { id: "NZDCAD", symbol: "NZDCAD", name: "New Zealand dollar in Canadian dollars", yahoo: "NZDCAD=X", group: "Crosses" },
  { id: "NZDCHF", symbol: "NZDCHF", name: "New Zealand dollar in Swiss francs", yahoo: "NZDCHF=X", group: "Crosses" },
  { id: "AUDCHF", symbol: "AUDCHF", name: "Aussie in Swiss francs", yahoo: "AUDCHF=X", group: "Crosses" },
  { id: "AUDSGD", symbol: "AUDSGD", name: "Aussie in Singapore dollars", yahoo: "AUDSGD=X", group: "Crosses" },
  { id: "CADCHF", symbol: "CADCHF", name: "Canadian dollar in Swiss francs", yahoo: "CADCHF=X", group: "Crosses" },
  { id: "SGDJPY", symbol: "SGDJPY", name: "Singapore dollar in yen", yahoo: "SGDJPY=X", group: "Crosses" },
  { id: "USDPEN", symbol: "PEN", name: "Peruvian sol", yahoo: "USDPEN=X", group: "Dollar against other currencies" },
  { id: "USDARS", symbol: "ARS", name: "Argentine peso (official)", yahoo: "USDARS=X", group: "Dollar against other currencies" },
  { id: "USDMYR", symbol: "MYR", name: "Malaysian ringgit", yahoo: "USDMYR=X", group: "Dollar against other currencies" },
  { id: "USDVND", symbol: "VND", name: "Vietnamese dong", yahoo: "USDVND=X", group: "Dollar against other currencies" },
  { id: "USDPKR", symbol: "PKR", name: "Pakistani rupee", yahoo: "USDPKR=X", group: "Dollar against other currencies" },
  { id: "USDBDT", symbol: "BDT", name: "Bangladeshi taka", yahoo: "USDBDT=X", group: "Dollar against other currencies" },
  { id: "USDLKR", symbol: "LKR", name: "Sri Lankan rupee", yahoo: "USDLKR=X", group: "Dollar against other currencies" },
  { id: "USDKZT", symbol: "KZT", name: "Kazakh tenge", yahoo: "USDKZT=X", group: "Dollar against other currencies" },
  { id: "USDUAH", symbol: "UAH", name: "Ukrainian hryvnia", yahoo: "USDUAH=X", group: "Dollar against other currencies" },
  { id: "USDRON", symbol: "RON", name: "Romanian leu", yahoo: "USDRON=X", group: "Dollar against other currencies" },
  { id: "USDISK", symbol: "ISK", name: "Icelandic krona", yahoo: "USDISK=X", group: "Dollar against other currencies" },
  { id: "USDSAR", symbol: "SAR", name: "Saudi riyal", yahoo: "USDSAR=X", group: "Dollar against other currencies" },
  { id: "USDAED", symbol: "AED", name: "UAE dirham", yahoo: "USDAED=X", group: "Dollar against other currencies" },
  { id: "USDQAR", symbol: "QAR", name: "Qatari riyal", yahoo: "USDQAR=X", group: "Dollar against other currencies" },
  { id: "USDEGP", symbol: "EGP", name: "Egyptian pound", yahoo: "USDEGP=X", group: "Dollar against other currencies" },
  { id: "USDNGN", symbol: "NGN", name: "Nigerian naira", yahoo: "USDNGN=X", group: "Dollar against other currencies" },
  { id: "USDKES", symbol: "KES", name: "Kenyan shilling", yahoo: "USDKES=X", group: "Dollar against other currencies" },
  { id: "USDGHS", symbol: "GHS", name: "Ghanaian cedi", yahoo: "USDGHS=X", group: "Dollar against other currencies" },
  { id: "USDMAD", symbol: "MAD", name: "Moroccan dirham", yahoo: "USDMAD=X", group: "Dollar against other currencies" },
  { id: "USDJMD", symbol: "JMD", name: "Jamaican dollar", yahoo: "USDJMD=X", group: "Dollar against other currencies" },
  // Added 2026-12-07 (owner: "add every stock and asset"): every further G10 and emerging-market pair against the dollar,
  // and crosses against the euro, pound and yen, that Yahoo's batched read answered on 2026-12-06 with a price and a
  // trade time from the last trading day (Friday 2026-12-04) or later. A currency held at a fixed rate says so in its
  // name. Left out: USDBGN, USDHRK, USDKGS, USDANG and USDSSP (no answer) and USDFJD (last print 2026-11-25).
  { id: "GBPPLN", symbol: "GBPPLN", name: "Pound in Polish zloty", yahoo: "GBPPLN=X", group: "Crosses" },
  { id: "GBPINR", symbol: "GBPINR", name: "Pound in Indian rupee", yahoo: "GBPINR=X", group: "Crosses" },
  { id: "GBPHKD", symbol: "GBPHKD", name: "Pound in Hong Kong dollar", yahoo: "GBPHKD=X", group: "Crosses" },
  { id: "GBPDKK", symbol: "GBPDKK", name: "Pound in Danish krone", yahoo: "GBPDKK=X", group: "Crosses" },
  { id: "EURCNY", symbol: "EURCNY", name: "Euro in Chinese yuan (onshore)", yahoo: "EURCNY=X", group: "Crosses" },
  { id: "GBPTRY", symbol: "GBPTRY", name: "Pound in Turkish lira", yahoo: "GBPTRY=X", group: "Crosses" },
  { id: "GBPNOK", symbol: "GBPNOK", name: "Pound in Norwegian krone", yahoo: "GBPNOK=X", group: "Crosses" },
  { id: "GBPSEK", symbol: "GBPSEK", name: "Pound in Swedish krona", yahoo: "GBPSEK=X", group: "Crosses" },
  { id: "GBPILS", symbol: "GBPILS", name: "Pound in Israeli shekel", yahoo: "GBPILS=X", group: "Crosses" },
  { id: "GBPMXN", symbol: "GBPMXN", name: "Pound in Mexican peso", yahoo: "GBPMXN=X", group: "Crosses" },
  { id: "GBPTHB", symbol: "GBPTHB", name: "Pound in Thai baht", yahoo: "GBPTHB=X", group: "Crosses" },
  { id: "GBPCZK", symbol: "GBPCZK", name: "Pound in Czech koruna", yahoo: "GBPCZK=X", group: "Crosses" },
  { id: "GBPHUF", symbol: "GBPHUF", name: "Pound in Hungarian forint", yahoo: "GBPHUF=X", group: "Crosses" },
  { id: "GBPCNY", symbol: "GBPCNY", name: "Pound in Chinese yuan (onshore)", yahoo: "GBPCNY=X", group: "Crosses" },
  { id: "EURILS", symbol: "EURILS", name: "Euro in Israeli shekel", yahoo: "EURILS=X", group: "Crosses" },
  { id: "EURINR", symbol: "EURINR", name: "Euro in Indian rupee", yahoo: "EURINR=X", group: "Crosses" },
  { id: "EURBRL", symbol: "EURBRL", name: "Euro in Brazilian real", yahoo: "EURBRL=X", group: "Crosses" },
  { id: "EURRON", symbol: "EURRON", name: "Euro in Romanian leu", yahoo: "EURRON=X", group: "Crosses" },
  { id: "EURCNH", symbol: "EURCNH", name: "Euro in Chinese yuan (offshore)", yahoo: "EURCNH=X", group: "Crosses" },
  { id: "EURIDR", symbol: "EURIDR", name: "Euro in Indonesian rupiah", yahoo: "EURIDR=X", group: "Crosses" },
  { id: "EURTHB", symbol: "EURTHB", name: "Euro in Thai baht", yahoo: "EURTHB=X", group: "Crosses" },
  { id: "EURPEN", symbol: "EURPEN", name: "Euro in Peruvian sol", yahoo: "EURPEN=X", group: "Crosses" },
  { id: "EURKRW", symbol: "EURKRW", name: "Euro in South Korean won", yahoo: "EURKRW=X", group: "Crosses" },
  { id: "EURISK", symbol: "EURISK", name: "Euro in Icelandic krona", yahoo: "EURISK=X", group: "Crosses" },
  { id: "EURCOP", symbol: "EURCOP", name: "Euro in Colombian peso", yahoo: "EURCOP=X", group: "Crosses" },
  { id: "EURAED", symbol: "EURAED", name: "Euro in UAE dirham", yahoo: "EURAED=X", group: "Crosses" },
  { id: "EURSAR", symbol: "EURSAR", name: "Euro in Saudi riyal", yahoo: "EURSAR=X", group: "Crosses" },
  { id: "EURMYR", symbol: "EURMYR", name: "Euro in Malaysian ringgit", yahoo: "EURMYR=X", group: "Crosses" },
  { id: "EURRUB", symbol: "EURRUB", name: "Euro in Russian ruble", yahoo: "EURRUB=X", group: "Crosses" },
  { id: "EUREGP", symbol: "EUREGP", name: "Euro in Egyptian pound", yahoo: "EUREGP=X", group: "Crosses" },
  { id: "EURPHP", symbol: "EURPHP", name: "Euro in Philippine peso", yahoo: "EURPHP=X", group: "Crosses" },
  { id: "EURTWD", symbol: "EURTWD", name: "Euro in Taiwan dollar", yahoo: "EURTWD=X", group: "Crosses" },
  { id: "EURUAH", symbol: "EURUAH", name: "Euro in Ukrainian hryvnia", yahoo: "EURUAH=X", group: "Crosses" },
  { id: "EURCLP", symbol: "EURCLP", name: "Euro in Chilean peso", yahoo: "EURCLP=X", group: "Crosses" },
  { id: "EURQAR", symbol: "EURQAR", name: "Euro in Qatari riyal", yahoo: "EURQAR=X", group: "Crosses" },
  { id: "EURNGN", symbol: "EURNGN", name: "Euro in Nigerian naira", yahoo: "EURNGN=X", group: "Crosses" },
  { id: "EURKZT", symbol: "EURKZT", name: "Euro in Kazakh tenge", yahoo: "EURKZT=X", group: "Crosses" },
  { id: "EURARS", symbol: "EURARS", name: "Euro in Argentine peso (official)", yahoo: "EURARS=X", group: "Crosses" },
  { id: "EURMAD", symbol: "EURMAD", name: "Euro in Moroccan dirham", yahoo: "EURMAD=X", group: "Crosses" },
  { id: "ZARJPY", symbol: "ZARJPY", name: "South African rand in Yen", yahoo: "ZARJPY=X", group: "Crosses" },
  { id: "HKDJPY", symbol: "HKDJPY", name: "Hong Kong dollar in Yen", yahoo: "HKDJPY=X", group: "Crosses" },
  { id: "TRYJPY", symbol: "TRYJPY", name: "Turkish lira in Yen", yahoo: "TRYJPY=X", group: "Crosses" },
  { id: "EURKES", symbol: "EURKES", name: "Euro in Kenyan shilling", yahoo: "EURKES=X", group: "Crosses" },
  { id: "KRWJPY", symbol: "KRWJPY", name: "South Korean won in Yen", yahoo: "KRWJPY=X", group: "Crosses" },
  { id: "NOKJPY", symbol: "NOKJPY", name: "Norwegian krone in Yen", yahoo: "NOKJPY=X", group: "Crosses" },
  { id: "MXNJPY", symbol: "MXNJPY", name: "Mexican peso in Yen", yahoo: "MXNJPY=X", group: "Crosses" },
  { id: "BRLJPY", symbol: "BRLJPY", name: "Brazilian real in Yen", yahoo: "BRLJPY=X", group: "Crosses" },
  { id: "USDCRC", symbol: "CRC", name: "Costa Rican colon", yahoo: "USDCRC=X", group: "Dollar against other currencies" },
  { id: "USDRUB", symbol: "RUB", name: "Russian ruble", yahoo: "USDRUB=X", group: "Dollar against other currencies" },
  { id: "PLNJPY", symbol: "PLNJPY", name: "Polish zloty in Yen", yahoo: "PLNJPY=X", group: "Crosses" },
  { id: "TWDJPY", symbol: "TWDJPY", name: "Taiwan dollar in Yen", yahoo: "TWDJPY=X", group: "Crosses" },
  { id: "USDDOP", symbol: "DOP", name: "Dominican peso", yahoo: "USDDOP=X", group: "Dollar against other currencies" },
  { id: "SEKJPY", symbol: "SEKJPY", name: "Swedish krona in Yen", yahoo: "SEKJPY=X", group: "Crosses" },
  { id: "THBJPY", symbol: "THBJPY", name: "Thai baht in Yen", yahoo: "THBJPY=X", group: "Crosses" },
  { id: "INRJPY", symbol: "INRJPY", name: "Indian rupee in Yen", yahoo: "INRJPY=X", group: "Crosses" },
  { id: "CNYJPY", symbol: "CNYJPY", name: "Chinese yuan (onshore) in Yen", yahoo: "CNYJPY=X", group: "Crosses" },
  { id: "DKKJPY", symbol: "DKKJPY", name: "Danish krone in Yen", yahoo: "DKKJPY=X", group: "Crosses" },
  { id: "CNHJPY", symbol: "CNHJPY", name: "Chinese yuan (offshore) in Yen", yahoo: "CNHJPY=X", group: "Crosses" },
  { id: "USDBHD", symbol: "BHD", name: "Bahraini dinar (fixed to the dollar)", yahoo: "USDBHD=X", group: "Dollar against other currencies" },
  { id: "USDUYU", symbol: "UYU", name: "Uruguayan peso", yahoo: "USDUYU=X", group: "Dollar against other currencies" },
  { id: "USDZMW", symbol: "ZMW", name: "Zambian kwacha", yahoo: "USDZMW=X", group: "Dollar against other currencies" },
  { id: "USDJOD", symbol: "JOD", name: "Jordanian dinar (fixed to the dollar)", yahoo: "USDJOD=X", group: "Dollar against other currencies" },
  { id: "USDKWD", symbol: "KWD", name: "Kuwaiti dinar", yahoo: "USDKWD=X", group: "Dollar against other currencies" },
  { id: "USDXOF", symbol: "XOF", name: "West African CFA franc (fixed to the euro)", yahoo: "USDXOF=X", group: "Dollar against other currencies" },
  { id: "USDXAF", symbol: "XAF", name: "Central African CFA franc (fixed to the euro)", yahoo: "USDXAF=X", group: "Dollar against other currencies" },
  { id: "USDTND", symbol: "TND", name: "Tunisian dinar", yahoo: "USDTND=X", group: "Dollar against other currencies" },
  { id: "USDRSD", symbol: "RSD", name: "Serbian dinar", yahoo: "USDRSD=X", group: "Dollar against other currencies" },
  { id: "USDOMR", symbol: "OMR", name: "Omani rial (fixed to the dollar)", yahoo: "USDOMR=X", group: "Dollar against other currencies" },
  { id: "USDTZS", symbol: "TZS", name: "Tanzanian shilling", yahoo: "USDTZS=X", group: "Dollar against other currencies" },
  { id: "USDUGX", symbol: "UGX", name: "Ugandan shilling", yahoo: "USDUGX=X", group: "Dollar against other currencies" },
  { id: "USDNPR", symbol: "NPR", name: "Nepalese rupee", yahoo: "USDNPR=X", group: "Dollar against other currencies" },
  { id: "USDAZN", symbol: "AZN", name: "Azerbaijani manat", yahoo: "USDAZN=X", group: "Dollar against other currencies" },
  { id: "USDMMK", symbol: "MMK", name: "Myanmar kyat", yahoo: "USDMMK=X", group: "Dollar against other currencies" },
  { id: "USDAMD", symbol: "AMD", name: "Armenian dram", yahoo: "USDAMD=X", group: "Dollar against other currencies" },
  { id: "USDGEL", symbol: "GEL", name: "Georgian lari", yahoo: "USDGEL=X", group: "Dollar against other currencies" },
  { id: "USDMNT", symbol: "MNT", name: "Mongolian tugrik", yahoo: "USDMNT=X", group: "Dollar against other currencies" },
  { id: "USDBBD", symbol: "BBD", name: "Barbados dollar (fixed to the dollar)", yahoo: "USDBBD=X", group: "Dollar against other currencies" },
  { id: "USDMUR", symbol: "MUR", name: "Mauritian rupee", yahoo: "USDMUR=X", group: "Dollar against other currencies" },
  { id: "USDBOB", symbol: "BOB", name: "Bolivian boliviano", yahoo: "USDBOB=X", group: "Dollar against other currencies" },
  { id: "USDMWK", symbol: "MWK", name: "Malawian kwacha", yahoo: "USDMWK=X", group: "Dollar against other currencies" },
  { id: "USDPAB", symbol: "PAB", name: "Panamanian balboa (fixed to the dollar)", yahoo: "USDPAB=X", group: "Dollar against other currencies" },
  { id: "USDNIO", symbol: "NIO", name: "Nicaraguan cordoba", yahoo: "USDNIO=X", group: "Dollar against other currencies" },
  { id: "USDKHR", symbol: "KHR", name: "Cambodian riel", yahoo: "USDKHR=X", group: "Dollar against other currencies" },
  { id: "USDPGK", symbol: "PGK", name: "Papua New Guinea kina", yahoo: "USDPGK=X", group: "Dollar against other currencies" },
  { id: "USDHNL", symbol: "HNL", name: "Honduran lempira", yahoo: "USDHNL=X", group: "Dollar against other currencies" },
  { id: "USDGTQ", symbol: "GTQ", name: "Guatemalan quetzal", yahoo: "USDGTQ=X", group: "Dollar against other currencies" },
  { id: "USDTTD", symbol: "TTD", name: "Trinidad and Tobago dollar", yahoo: "USDTTD=X", group: "Dollar against other currencies" },
  { id: "USDSCR", symbol: "SCR", name: "Seychelles rupee", yahoo: "USDSCR=X", group: "Dollar against other currencies" },
  { id: "USDBMD", symbol: "BMD", name: "Bermudian dollar (fixed to the dollar)", yahoo: "USDBMD=X", group: "Dollar against other currencies" },
  { id: "USDETB", symbol: "ETB", name: "Ethiopian birr", yahoo: "USDETB=X", group: "Dollar against other currencies" },
  { id: "USDPYG", symbol: "PYG", name: "Paraguayan guarani", yahoo: "USDPYG=X", group: "Dollar against other currencies" },
  { id: "USDBSD", symbol: "BSD", name: "Bahamian dollar (fixed to the dollar)", yahoo: "USDBSD=X", group: "Dollar against other currencies" },
  { id: "USDMZN", symbol: "MZN", name: "Mozambican metical", yahoo: "USDMZN=X", group: "Dollar against other currencies" },
  { id: "USDLAK", symbol: "LAK", name: "Lao kip", yahoo: "USDLAK=X", group: "Dollar against other currencies" },
  { id: "USDAOA", symbol: "AOA", name: "Angolan kwanza", yahoo: "USDAOA=X", group: "Dollar against other currencies" },
  { id: "USDIQD", symbol: "IQD", name: "Iraqi dinar", yahoo: "USDIQD=X", group: "Dollar against other currencies" },
  { id: "USDBWP", symbol: "BWP", name: "Botswana pula", yahoo: "USDBWP=X", group: "Dollar against other currencies" },
  { id: "USDNAD", symbol: "NAD", name: "Namibian dollar (fixed to the rand)", yahoo: "USDNAD=X", group: "Dollar against other currencies" },
  { id: "USDRWF", symbol: "RWF", name: "Rwandan franc", yahoo: "USDRWF=X", group: "Dollar against other currencies" },
  { id: "USDAFN", symbol: "AFN", name: "Afghan afghani", yahoo: "USDAFN=X", group: "Dollar against other currencies" },
  { id: "USDLYD", symbol: "LYD", name: "Libyan dinar", yahoo: "USDLYD=X", group: "Dollar against other currencies" },
  { id: "USDDZD", symbol: "DZD", name: "Algerian dinar", yahoo: "USDDZD=X", group: "Dollar against other currencies" },
  { id: "USDYER", symbol: "YER", name: "Yemeni rial", yahoo: "USDYER=X", group: "Dollar against other currencies" },
  { id: "USDLBP", symbol: "LBP", name: "Lebanese pound (official)", yahoo: "USDLBP=X", group: "Dollar against other currencies" },
  { id: "USDIRR", symbol: "IRR", name: "Iranian rial (official)", yahoo: "USDIRR=X", group: "Dollar against other currencies" },
  { id: "USDTMT", symbol: "TMT", name: "Turkmen manat", yahoo: "USDTMT=X", group: "Dollar against other currencies" },
  { id: "USDUZS", symbol: "UZS", name: "Uzbek som", yahoo: "USDUZS=X", group: "Dollar against other currencies" },
  { id: "USDBYN", symbol: "BYN", name: "Belarusian ruble", yahoo: "USDBYN=X", group: "Dollar against other currencies" },
  { id: "USDMKD", symbol: "MKD", name: "Macedonian denar", yahoo: "USDMKD=X", group: "Dollar against other currencies" },
  { id: "USDMDL", symbol: "MDL", name: "Moldovan leu", yahoo: "USDMDL=X", group: "Dollar against other currencies" },
  { id: "USDSDG", symbol: "SDG", name: "Sudanese pound", yahoo: "USDSDG=X", group: "Dollar against other currencies" },
  { id: "USDALL", symbol: "ALL", name: "Albanian lek", yahoo: "USDALL=X", group: "Dollar against other currencies" },
  { id: "USDSYP", symbol: "SYP", name: "Syrian pound (official)", yahoo: "USDSYP=X", group: "Dollar against other currencies" },
  { id: "USDTJS", symbol: "TJS", name: "Tajik somoni", yahoo: "USDTJS=X", group: "Dollar against other currencies" },
  { id: "USDCUP", symbol: "CUP", name: "Cuban peso (official) (fixed to the dollar)", yahoo: "USDCUP=X", group: "Dollar against other currencies" },
  { id: "USDBZD", symbol: "BZD", name: "Belize dollar (fixed to the dollar)", yahoo: "USDBZD=X", group: "Dollar against other currencies" },
  { id: "USDHTG", symbol: "HTG", name: "Haitian gourde", yahoo: "USDHTG=X", group: "Dollar against other currencies" },
  { id: "USDKYD", symbol: "KYD", name: "Cayman Islands dollar (fixed to the dollar)", yahoo: "USDKYD=X", group: "Dollar against other currencies" },
  { id: "USDMVR", symbol: "MVR", name: "Maldivian rufiyaa", yahoo: "USDMVR=X", group: "Dollar against other currencies" },
  { id: "USDXCD", symbol: "XCD", name: "East Caribbean dollar (fixed to the dollar)", yahoo: "USDXCD=X", group: "Dollar against other currencies" },
  { id: "USDBND", symbol: "BND", name: "Brunei dollar", yahoo: "USDBND=X", group: "Dollar against other currencies" },
  { id: "USDVES", symbol: "VES", name: "Venezuelan bolivar (official)", yahoo: "USDVES=X", group: "Dollar against other currencies" },
  { id: "USDGNF", symbol: "GNF", name: "Guinean franc", yahoo: "USDGNF=X", group: "Dollar against other currencies" },
  { id: "USDCDF", symbol: "CDF", name: "Congolese franc", yahoo: "USDCDF=X", group: "Dollar against other currencies" },
  { id: "USDGYD", symbol: "GYD", name: "Guyanese dollar", yahoo: "USDGYD=X", group: "Dollar against other currencies" },
  { id: "USDMOP", symbol: "MOP", name: "Macanese pataca", yahoo: "USDMOP=X", group: "Dollar against other currencies" },
  { id: "USDLRD", symbol: "LRD", name: "Liberian dollar", yahoo: "USDLRD=X", group: "Dollar against other currencies" },
  { id: "USDAWG", symbol: "AWG", name: "Aruban florin (fixed to the dollar)", yahoo: "USDAWG=X", group: "Dollar against other currencies" },
  { id: "USDGMD", symbol: "GMD", name: "Gambian dalasi", yahoo: "USDGMD=X", group: "Dollar against other currencies" },
  { id: "USDSLL", symbol: "SLL", name: "Sierra Leonean leone (old)", yahoo: "USDSLL=X", group: "Dollar against other currencies" },
  { id: "USDCVE", symbol: "CVE", name: "Cape Verdean escudo (fixed to the euro)", yahoo: "USDCVE=X", group: "Dollar against other currencies" },
  { id: "USDSRD", symbol: "SRD", name: "Surinamese dollar", yahoo: "USDSRD=X", group: "Dollar against other currencies" },
  { id: "USDBAM", symbol: "BAM", name: "Bosnia-Herzegovina convertible mark (fixed to the euro)", yahoo: "USDBAM=X", group: "Dollar against other currencies" },
  { id: "USDBIF", symbol: "BIF", name: "Burundian franc", yahoo: "USDBIF=X", group: "Dollar against other currencies" },
  { id: "USDDJF", symbol: "DJF", name: "Djiboutian franc (fixed to the dollar)", yahoo: "USDDJF=X", group: "Dollar against other currencies" },
  { id: "USDSOS", symbol: "SOS", name: "Somali shilling", yahoo: "USDSOS=X", group: "Dollar against other currencies" },
  { id: "USDKMF", symbol: "KMF", name: "Comorian franc (fixed to the euro)", yahoo: "USDKMF=X", group: "Dollar against other currencies" },
  { id: "AUDCNY", symbol: "AUDCNY", name: "Aussie in Chinese yuan (onshore)", yahoo: "AUDCNY=X", group: "Crosses" },
  { id: "USDLSL", symbol: "LSL", name: "Lesotho loti (fixed to the rand)", yahoo: "USDLSL=X", group: "Dollar against other currencies" },
  { id: "CHFSGD", symbol: "CHFSGD", name: "Swiss franc in Singapore dollar", yahoo: "CHFSGD=X", group: "Crosses" },
  { id: "AUDHKD", symbol: "AUDHKD", name: "Aussie in Hong Kong dollar", yahoo: "AUDHKD=X", group: "Crosses" },
  { id: "USDMGA", symbol: "MGA", name: "Malagasy ariary", yahoo: "USDMGA=X", group: "Dollar against other currencies" },
  { id: "SGDHKD", symbol: "SGDHKD", name: "Singapore dollar in Hong Kong dollar", yahoo: "SGDHKD=X", group: "Crosses" },
  { id: "USDSZL", symbol: "SZL", name: "Eswatini lilangeni (fixed to the rand)", yahoo: "USDSZL=X", group: "Dollar against other currencies" },
  { id: "NZDSGD", symbol: "NZDSGD", name: "New Zealand dollar in Singapore dollar", yahoo: "NZDSGD=X", group: "Crosses" },
  { id: "USDSTN", symbol: "STN", name: "Sao Tome and Principe dobra (fixed to the euro)", yahoo: "USDSTN=X", group: "Dollar against other currencies" },
  { id: "USDERN", symbol: "ERN", name: "Eritrean nakfa (fixed to the dollar)", yahoo: "USDERN=X", group: "Dollar against other currencies" },
  // Yahoo has no continuous dollar-index future (DX=F did not answer); this is ICE's spot index.
  { id: "DXY", symbol: "DXY", name: "Dollar index", yahoo: "DX-Y.NYB", group: "Dollar index" },
];

export type FuturesGroup = "Stock indexes" | "Interest rates" | "Energy" | "Metals" | "Grains" | "Softs" | "Livestock" | "Dairy" | "Currencies" | "Crypto" | "World stock indexes" | "Treasury yields";

/** Every futures contract on the board with its group: the original 14 and the added ones. */
export const FUTURES_GROUP: Record<string, FuturesGroup> = {
  "ES=F": "Stock indexes", "NQ=F": "Stock indexes", "YM=F": "Stock indexes", "RTY=F": "Stock indexes",
  "ZT=F": "Interest rates", "ZF=F": "Interest rates", "ZN=F": "Interest rates", "ZB=F": "Interest rates", "UB=F": "Interest rates", "ZQ=F": "Interest rates", "SR3=F": "Interest rates",
  "CL=F": "Energy", "BZ=F": "Energy", "NG=F": "Energy", "RB=F": "Energy", "HO=F": "Energy",
  "GC=F": "Metals", "SI=F": "Metals", "HG=F": "Metals", "PL=F": "Metals", "PA=F": "Metals",
  "ZC=F": "Grains", "ZW=F": "Grains", "KE=F": "Grains", "ZS=F": "Grains", "ZM=F": "Grains", "ZL=F": "Grains", "ZO=F": "Grains", "ZR=F": "Grains",
  "KC=F": "Softs", "SB=F": "Softs", "CC=F": "Softs", "CT=F": "Softs", "OJ=F": "Softs", "LBR=F": "Softs",
  "LE=F": "Livestock", "HE=F": "Livestock", "GF=F": "Livestock",
  "6E=F": "Currencies", "6J=F": "Currencies", "6B=F": "Currencies", "6A=F": "Currencies", "6C=F": "Currencies", "6S=F": "Currencies", "6M=F": "Currencies", "6N=F": "Currencies",
  "BTC=F": "Crypto", "ETH=F": "Crypto",
  // Added 2026-12-07 (EXTRA_FUTURES below).
  "MES=F": "Stock indexes", "MNQ=F": "Stock indexes", "MYM=F": "Stock indexes", "M2K=F": "Stock indexes", "EMD=F": "Stock indexes", "NKD=F": "Stock indexes", "NIY=F": "Stock indexes",
  "XAK=F": "Stock indexes", "XAE=F": "Stock indexes", "XAF=F": "Stock indexes", "XAV=F": "Stock indexes", "XAI=F": "Stock indexes", "XAB=F": "Stock indexes", "XAP=F": "Stock indexes",
  "XAU=F": "Stock indexes", "XAY=F": "Stock indexes", "XAZ=F": "Stock indexes", "XAR=F": "Stock indexes",
  "TN=F": "Interest rates", "MTN=F": "Interest rates", "SR1=F": "Interest rates", "10Y=F": "Interest rates",
  "QM=F": "Energy", "MCL=F": "Energy", "QG=F": "Energy",
  "MGC=F": "Metals", "SIL=F": "Metals", "SIC=F": "Metals", "MHG=F": "Metals", "ALI=F": "Metals", "HRC=F": "Metals",
  "DC=F": "Dairy", "GNF=F": "Dairy", "CB=F": "Dairy", "CSC=F": "Dairy",
  "6L=F": "Currencies", "6Z=F": "Currencies", "RP=F": "Currencies", "RY=F": "Currencies", "E7=F": "Currencies", "J7=F": "Currencies", "M6E=F": "Currencies", "M6A=F": "Currencies", "M6B=F": "Currencies",
  "MBT=F": "Crypto", "MET=F": "Crypto", "SOL=F": "Crypto", "XRP=F": "Crypto",
};

/**
 * Front-month contracts added on 2026-12-05. Each symbol was answered by Yahoo that day as a future (cotton as an
 * alias of one). Not carried by Yahoo, so left out: VIX futures (VX=F), the dollar-index future (DX=F) and the old
 * lumber contract (LBS=F); LBR=F is the current lumber contract.
 */
export const ADDED_FUTURES: Array<[string, string]> = [
  ["YM=F", "Dow futures"], ["RTY=F", "Russell 2000 futures"],
  ["ZT=F", "2-year note"], ["ZF=F", "5-year note"], ["UB=F", "Ultra bond"], ["ZQ=F", "Fed funds futures"], ["SR3=F", "Three-month SOFR"],
  ["BZ=F", "Brent crude"],
  ["PL=F", "Platinum futures"], ["PA=F", "Palladium futures"],
  ["KE=F", "Kansas City wheat"], ["ZM=F", "Soybean meal"], ["ZL=F", "Soybean oil"], ["ZO=F", "Oat futures"], ["ZR=F", "Rough rice"],
  ["KC=F", "Coffee futures"], ["SB=F", "Sugar futures"], ["CC=F", "Cocoa futures"], ["CT=F", "Cotton futures"], ["OJ=F", "Orange juice futures"], ["LBR=F", "Lumber futures"],
  ["LE=F", "Live cattle"], ["HE=F", "Lean hogs"], ["GF=F", "Feeder cattle"],
  ["6E=F", "Euro futures"], ["6J=F", "Yen futures"], ["6B=F", "Pound futures"], ["6A=F", "Australian dollar futures"],
  ["6C=F", "Canadian dollar futures"], ["6S=F", "Swiss franc futures"], ["6M=F", "Mexican peso futures"], ["6N=F", "New Zealand dollar futures"],
  ["BTC=F", "Bitcoin futures (CME)"], ["ETH=F", "Ether futures (CME)"],
  // Added 2026-12-07 (owner: "add every stock and asset"): every further front month from the CME, CBOT, NYMEX and
  // COMEX groups that Yahoo's batched read answered on 2026-12-06 as a future with a print from the last trading day.
  // Micro and E-mini contracts track the same index or commodity as their full-size contract at a smaller size. Left
  // out after that read: no answer (ZE=F, BTI=F, BRN=F, B=F, G=F, MWE=F, DX=F, VX=F, LBS=F and the old pit symbols
  // SP=F, DJ=F, ND=F, TU=F, FV=F, TY=F, US=F, GE=F); an alias or an expired contract, no current front month (TT=F,
  // 6R=F, TWE=F, UL=F, KW=F, RS=F, MXR=F, UX=F, EH=F, 30Y=F, 5YY=F); a print over a week old (2YY=F).
  ["MES=F", "Micro E-mini S&P 500 futures"], ["MNQ=F", "Micro E-mini Nasdaq-100 futures"], ["MYM=F", "Micro E-mini Dow futures"], ["M2K=F", "Micro E-mini Russell 2000 futures"],
  ["EMD=F", "E-mini S&P MidCap 400 futures"], ["NKD=F", "Nikkei 225 futures (in dollars)"], ["NIY=F", "Nikkei 225 futures (in yen)"],
  ["XAK=F", "E-mini Technology Select Sector futures"], ["XAE=F", "E-mini Energy Select Sector futures"], ["XAF=F", "E-mini Financial Select Sector futures"],
  ["XAV=F", "E-mini Health Care Select Sector futures"], ["XAI=F", "E-mini Industrial Select Sector futures"], ["XAB=F", "E-mini Materials Select Sector futures"],
  ["XAP=F", "E-mini Consumer Staples Select Sector futures"], ["XAU=F", "E-mini Utilities Select Sector futures"], ["XAY=F", "E-mini Consumer Discretionary Select Sector futures"],
  ["XAZ=F", "E-mini Communication Services Select Sector futures"], ["XAR=F", "E-mini Real Estate Select Sector futures"],
  ["TN=F", "Ultra 10-year note"], ["MTN=F", "Micro Ultra 10-year note"], ["SR1=F", "One-month SOFR"], ["10Y=F", "10-year yield futures (yield in percent)"],
  ["QM=F", "E-mini crude oil"], ["MCL=F", "Micro WTI crude oil"], ["QG=F", "E-mini natural gas"],
  ["MGC=F", "Micro gold"], ["SIL=F", "Micro silver"], ["SIC=F", "100-ounce silver"], ["MHG=F", "Micro copper"], ["ALI=F", "Aluminum futures"], ["HRC=F", "US Midwest hot-rolled steel"],
  ["DC=F", "Class III milk"], ["GNF=F", "Nonfat dry milk"], ["CB=F", "Butter (cash-settled)"], ["CSC=F", "Cheese (cash-settled)"],
  ["6L=F", "Brazilian real futures"], ["6Z=F", "South African rand futures"], ["RP=F", "Euro in pounds futures"], ["RY=F", "Euro in yen futures"],
  ["E7=F", "E-mini euro futures"], ["J7=F", "E-mini yen futures"], ["M6E=F", "Micro euro futures"], ["M6A=F", "Micro Australian dollar futures"], ["M6B=F", "Micro pound futures"],
  ["MBT=F", "Micro bitcoin futures (CME)"], ["MET=F", "Micro ether futures (CME)"], ["SOL=F", "Solana futures (CME)"], ["XRP=F", "XRP futures (CME)"],
];

/**
 * World stock indexes as Yahoo carries them (the index level itself, not a fund or a future), added 2026-12-05 in the
 * feeds round. They sit with the futures (kind "futures", group "World stock indexes") because, like futures, they
 * have no company behind them: no earnings, filings or option chains. Every symbol was answered by Yahoo's batched
 * quote that day with a current level and the exchange's own time zone (tz below). Left out: Argentina's MERVAL
 * (Yahoo's last print was weeks old) and Istanbul's BIST 100 (no answer).
 */
export const WORLD_INDEXES: Array<{ id: string; name: string; tz: string }> = [
  { id: "^GSPC", name: "S&P 500 index", tz: "America/New_York" },
  { id: "^DJI", name: "Dow Jones Industrial Average", tz: "America/New_York" },
  { id: "^IXIC", name: "Nasdaq Composite", tz: "America/New_York" },
  { id: "^RUT", name: "Russell 2000 index", tz: "America/New_York" },
  { id: "^VIX", name: "Cboe Volatility Index (VIX)", tz: "America/Chicago" },
  { id: "^GSPTSE", name: "S&P/TSX Composite (Toronto)", tz: "America/Toronto" },
  { id: "^MXX", name: "IPC (Mexico)", tz: "America/Mexico_City" },
  { id: "^BVSP", name: "Ibovespa (Brazil)", tz: "America/Sao_Paulo" },
  { id: "^FTSE", name: "FTSE 100 (London)", tz: "Europe/London" },
  { id: "^GDAXI", name: "DAX (Frankfurt)", tz: "Europe/Berlin" },
  { id: "^FCHI", name: "CAC 40 (Paris)", tz: "Europe/Paris" },
  { id: "^STOXX50E", name: "Euro Stoxx 50", tz: "Europe/Zurich" },
  { id: "^STOXX", name: "Stoxx Europe 600", tz: "Europe/Zurich" },
  { id: "^N100", name: "Euronext 100", tz: "Europe/Paris" },
  { id: "^AEX", name: "AEX (Amsterdam)", tz: "Europe/Amsterdam" },
  { id: "^BFX", name: "BEL 20 (Brussels)", tz: "Europe/Brussels" },
  { id: "^IBEX", name: "IBEX 35 (Madrid)", tz: "Europe/Madrid" },
  { id: "FTSEMIB.MI", name: "FTSE MIB (Milan)", tz: "Europe/Rome" },
  { id: "^SSMI", name: "SMI (Zurich)", tz: "Europe/Zurich" },
  { id: "^OMXC25", name: "OMX Copenhagen 25", tz: "Europe/Copenhagen" },
  { id: "^TA125.TA", name: "TA-125 (Tel Aviv)", tz: "Asia/Jerusalem" },
  { id: "^N225", name: "Nikkei 225 (Tokyo)", tz: "Asia/Tokyo" },
  { id: "^HSI", name: "Hang Seng (Hong Kong)", tz: "Asia/Hong_Kong" },
  { id: "000001.SS", name: "Shanghai Composite", tz: "Asia/Shanghai" },
  { id: "^KS11", name: "KOSPI (Seoul)", tz: "Asia/Seoul" },
  { id: "^TWII", name: "Taiwan Weighted (TAIEX)", tz: "Asia/Taipei" },
  { id: "^BSESN", name: "Sensex (Mumbai)", tz: "Asia/Kolkata" },
  { id: "^NSEI", name: "Nifty 50 (India)", tz: "Asia/Kolkata" },
  { id: "^STI", name: "Straits Times (Singapore)", tz: "Asia/Singapore" },
  { id: "^KLSE", name: "FTSE Bursa Malaysia KLCI", tz: "Asia/Kuala_Lumpur" },
  { id: "^JKSE", name: "Jakarta Composite", tz: "Asia/Jakarta" },
  { id: "^SET.BK", name: "SET (Thailand)", tz: "Asia/Bangkok" },
  { id: "^AXJO", name: "S&P/ASX 200 (Australia)", tz: "Australia/Sydney" },
  { id: "^NZ50", name: "S&P/NZX 50 (New Zealand)", tz: "Pacific/Auckland" },
];

/**
 * US Treasury yields as Cboe's yield indexes on Yahoo, added 2026-12-05. The level is the yield in percent (5.02
 * means 5.02%), so a "change" on these is the change in the yield, not in a bond's price. Each answered that day.
 * The full daily curve from the Treasury itself stays on the Futures tab (src/lib/tab-extras.server.ts).
 */
export const TREASURY_YIELDS: Array<{ id: string; name: string }> = [
  { id: "^IRX", name: "13-week Treasury bill yield" },
  { id: "^FVX", name: "5-year Treasury yield" },
  { id: "^TNX", name: "10-year Treasury yield" },
  { id: "^TYX", name: "30-year Treasury yield" },
];

/** Index and yield ids, for readers that open them by id. */
export const INDEX_AND_YIELD_IDS: ReadonlySet<string> = new Set([...WORLD_INDEXES.map((x) => x.id), ...TREASURY_YIELDS.map((x) => x.id)]);

/** The note a market page shows under the chart for a market on the futures list, by what it really is. */
export function futuresPageNote(id: string): string {
  if (TREASURY_YIELDS.some((x) => x.id === id)) return "A Treasury yield in percent (Cboe's yield index). The change shown is the change in the yield, not in a bond's price. A level here is not an entry.";
  const index = WORLD_INDEXES.find((x) => x.id === id);
  if (index) return `A stock index level, not something you can buy directly; its prints follow its own exchange's hours (${index.tz.replace(/_/g, " ")}) and many arrive 15 to 20 minutes late. A level here is not an entry.`;
  return "Futures are the front contract. A price here is not an entry.";
}

/** A market from the widened lists, for the search box. */
export type ListedMarket = { id: string; symbol: string; name: string; kind: BoardKind; group: string };

/**
 * Funds added on 2026-12-07 (sweep 3, owner: "more ETFs incl. sector/thematic/leveraged clearly labelled"). Display,
 * search and single pages only, like the lists above. Each name says what kind of fund it is; a leveraged or inverse
 * fund says so and that it resets daily, because over more than a day it does not track the multiple of the index.
 */
export const ADDED_ETFS: Array<{ symbol: string; name: string; group: "Sector ETFs" | "Thematic ETFs" | "Country ETFs" | "Leveraged and inverse ETFs (reset daily)" }> = [
  // Sector funds (Vanguard and SPDR industry slices)
  { symbol: "VGT", name: "Information technology sector ETF (Vanguard)", group: "Sector ETFs" },
  { symbol: "VHT", name: "Health care sector ETF (Vanguard)", group: "Sector ETFs" },
  { symbol: "VFH", name: "Financials sector ETF (Vanguard)", group: "Sector ETFs" },
  { symbol: "VDE", name: "Energy sector ETF (Vanguard)", group: "Sector ETFs" },
  { symbol: "VIS", name: "Industrials sector ETF (Vanguard)", group: "Sector ETFs" },
  { symbol: "IBB", name: "Biotechnology sector ETF (iShares)", group: "Sector ETFs" },
  { symbol: "KBE", name: "Banks sector ETF (SPDR)", group: "Sector ETFs" },
  { symbol: "KIE", name: "Insurance sector ETF (SPDR)", group: "Sector ETFs" },
  { symbol: "IYT", name: "Transportation sector ETF (iShares)", group: "Sector ETFs" },
  { symbol: "XAR", name: "Aerospace and defense sector ETF (SPDR)", group: "Sector ETFs" },
  { symbol: "ITA", name: "Aerospace and defense sector ETF (iShares)", group: "Sector ETFs" },
  { symbol: "IHI", name: "Medical devices sector ETF (iShares)", group: "Sector ETFs" },
  { symbol: "XSD", name: "Semiconductor sector ETF, equal weight (SPDR)", group: "Sector ETFs" },
  { symbol: "XSW", name: "Software sector ETF, equal weight (SPDR)", group: "Sector ETFs" },
  { symbol: "PAVE", name: "US infrastructure ETF (Global X)", group: "Sector ETFs" },
  // Thematic funds
  { symbol: "ICLN", name: "Clean energy thematic ETF (iShares)", group: "Thematic ETFs" },
  { symbol: "LIT", name: "Lithium and battery thematic ETF (Global X)", group: "Thematic ETFs" },
  { symbol: "URA", name: "Uranium thematic ETF (Global X)", group: "Thematic ETFs" },
  { symbol: "BOTZ", name: "Robotics and AI thematic ETF (Global X)", group: "Thematic ETFs" },
  { symbol: "CIBR", name: "Cybersecurity thematic ETF (First Trust)", group: "Thematic ETFs" },
  { symbol: "SKYY", name: "Cloud computing thematic ETF (First Trust)", group: "Thematic ETFs" },
  { symbol: "ARKG", name: "Genomics thematic ETF (ARK)", group: "Thematic ETFs" },
  { symbol: "ARKW", name: "Next-generation internet thematic ETF (ARK)", group: "Thematic ETFs" },
  { symbol: "BLOK", name: "Blockchain thematic ETF (Amplify)", group: "Thematic ETFs" },
  { symbol: "REMX", name: "Rare earth and strategic metals thematic ETF (VanEck)", group: "Thematic ETFs" },
  { symbol: "COPX", name: "Copper miners thematic ETF (Global X)", group: "Thematic ETFs" },
  { symbol: "GDXJ", name: "Junior gold miners ETF (VanEck)", group: "Thematic ETFs" },
  { symbol: "SIL", name: "Silver miners ETF (Global X)", group: "Thematic ETFs" },
  { symbol: "MOO", name: "Agribusiness thematic ETF (VanEck)", group: "Thematic ETFs" },
  { symbol: "QTUM", name: "Quantum computing and machine learning thematic ETF (Defiance)", group: "Thematic ETFs" },
  { symbol: "ESPO", name: "Video games and esports thematic ETF (VanEck)", group: "Thematic ETFs" },
  // Country funds
  { symbol: "EWG", name: "Germany country ETF (iShares)", group: "Country ETFs" },
  { symbol: "EWU", name: "United Kingdom country ETF (iShares)", group: "Country ETFs" },
  { symbol: "EWC", name: "Canada country ETF (iShares)", group: "Country ETFs" },
  { symbol: "EWA", name: "Australia country ETF (iShares)", group: "Country ETFs" },
  { symbol: "INDA", name: "India country ETF (iShares)", group: "Country ETFs" },
  { symbol: "EWY", name: "South Korea country ETF (iShares)", group: "Country ETFs" },
  { symbol: "EWT", name: "Taiwan country ETF (iShares)", group: "Country ETFs" },
  { symbol: "MCHI", name: "China country ETF (iShares)", group: "Country ETFs" },
  { symbol: "EWW", name: "Mexico country ETF (iShares)", group: "Country ETFs" },
  // Leveraged and inverse funds: a daily multiple, reset every day
  { symbol: "TQQQ", name: "Nasdaq-100 3x daily leveraged ETF (ProShares, resets daily)", group: "Leveraged and inverse ETFs (reset daily)" },
  { symbol: "SQQQ", name: "Nasdaq-100 −3x daily inverse ETF (ProShares, resets daily)", group: "Leveraged and inverse ETFs (reset daily)" },
  { symbol: "UPRO", name: "S&P 500 3x daily leveraged ETF (ProShares, resets daily)", group: "Leveraged and inverse ETFs (reset daily)" },
  { symbol: "SPXU", name: "S&P 500 −3x daily inverse ETF (ProShares, resets daily)", group: "Leveraged and inverse ETFs (reset daily)" },
  { symbol: "SOXL", name: "Semiconductors 3x daily leveraged ETF (Direxion, resets daily)", group: "Leveraged and inverse ETFs (reset daily)" },
  { symbol: "SOXS", name: "Semiconductors −3x daily inverse ETF (Direxion, resets daily)", group: "Leveraged and inverse ETFs (reset daily)" },
  { symbol: "TNA", name: "Russell 2000 3x daily leveraged ETF (Direxion, resets daily)", group: "Leveraged and inverse ETFs (reset daily)" },
  { symbol: "TZA", name: "Russell 2000 −3x daily inverse ETF (Direxion, resets daily)", group: "Leveraged and inverse ETFs (reset daily)" },
  { symbol: "LABU", name: "Biotech 3x daily leveraged ETF (Direxion, resets daily)", group: "Leveraged and inverse ETFs (reset daily)" },
  { symbol: "TMF", name: "20+ year Treasuries 3x daily leveraged ETF (Direxion, resets daily)", group: "Leveraged and inverse ETFs (reset daily)" },
  { symbol: "SH", name: "S&P 500 −1x daily inverse ETF (ProShares, resets daily)", group: "Leveraged and inverse ETFs (reset daily)" },
  { symbol: "UVXY", name: "VIX short-term futures 1.5x daily leveraged ETF (ProShares, resets daily; decays over time)", group: "Leveraged and inverse ETFs (reset daily)" },
];

/**
 * Toronto listings added on 2026-12-07 (owner: "add every stock and asset"; a gap the global-macro builder found): the
 * largest TSX companies and iShares' TSX sector funds, by their Yahoo ".TO" symbol. Every symbol answered Yahoo's quote
 * read that day in Canadian dollars on the Toronto exchange. Prices are in CAD, never converted; the Toronto session is
 * judged by its own calendar (src/lib/tsx-calendar.ts). Display, search and single pages only.
 */
export const CANADA_GROUP = "Canada: Toronto (prices in CAD)";
export const CANADA_TSX: Array<{ symbol: string; name: string }> = [
  { symbol: "RY.TO", name: "Royal Bank of Canada (Toronto, CAD)" },
  { symbol: "TD.TO", name: "Toronto-Dominion Bank (Toronto, CAD)" },
  { symbol: "SHOP.TO", name: "Shopify (Toronto, CAD)" },
  { symbol: "ENB.TO", name: "Enbridge (Toronto, CAD)" },
  { symbol: "CNR.TO", name: "Canadian National Railway (Toronto, CAD)" },
  { symbol: "CP.TO", name: "Canadian Pacific Kansas City (Toronto, CAD)" },
  { symbol: "BN.TO", name: "Brookfield Corporation (Toronto, CAD)" },
  { symbol: "BMO.TO", name: "Bank of Montreal (Toronto, CAD)" },
  { symbol: "BNS.TO", name: "Bank of Nova Scotia (Toronto, CAD)" },
  { symbol: "CNQ.TO", name: "Canadian Natural Resources (Toronto, CAD)" },
  { symbol: "SU.TO", name: "Suncor Energy (Toronto, CAD)" },
  { symbol: "TRI.TO", name: "Thomson Reuters (Toronto, CAD)" },
  { symbol: "ATD.TO", name: "Alimentation Couche-Tard (Toronto, CAD)" },
  { symbol: "CSU.TO", name: "Constellation Software (Toronto, CAD)" },
  { symbol: "MFC.TO", name: "Manulife Financial (Toronto, CAD)" },
  { symbol: "XEG.TO", name: "TSX energy sector ETF (iShares; Toronto, CAD)" },
  { symbol: "XFN.TO", name: "TSX financials sector ETF (iShares; Toronto, CAD)" },
  { symbol: "XIT.TO", name: "TSX information technology sector ETF (iShares; Toronto, CAD)" },
  { symbol: "XMA.TO", name: "TSX materials sector ETF (iShares; Toronto, CAD)" },
  { symbol: "XUT.TO", name: "TSX utilities sector ETF (iShares; Toronto, CAD)" },
  { symbol: "XRE.TO", name: "TSX real estate (REIT) sector ETF (iShares; Toronto, CAD)" },
  { symbol: "XIU.TO", name: "TSX 60 index ETF (iShares; Toronto, CAD)" },
];

/** Whether a board id is a Toronto listing (priced in CAD, judged by the Toronto calendar). */
export const isTorontoListing = (id: string | null | undefined): boolean => /\.TO$/i.test(String(id ?? ""));

/** What a row of the every-US-listing file is, in the words the board shows. */
export const LISTING_TYPE_LABEL: Record<string, string> = {
  s: "Stock",
  a: "ADR (a foreign company's US shares)",
  f: "Fund (ETF)",
  l: "Leveraged or inverse fund (resets daily)",
  p: "Preferred stock",
  n: "Exchange-traded note",
};

/**
 * The US stocks and funds of the every-listing file (src/lib/every-stock-data.ts, the Pyth Pro universe) that are not
 * already on the board under `onBoard`, as board items. A name says what it is when the group does not: an ADR, a
 * leveraged or inverse fund (resets daily), a preferred stock or a note.
 */
export function everyListingItems(
  rows: ReadonlyArray<readonly [string, string, string, string]>,
  onBoard: ReadonlySet<string>,
): Array<{ symbol: string; name: string; group: string; type: string }> {
  const out: Array<{ symbol: string; name: string; group: string; type: string }> = [];
  const seen = new Set<string>();
  for (const [symbol, name, group, type] of rows) {
    if (onBoard.has(symbol) || seen.has(symbol)) continue;
    seen.add(symbol);
    const tag = type === "a" ? " (ADR)" : type === "l" ? " (leveraged or inverse fund, resets daily)" : type === "n" && !/\bETN\b/.test(name) ? " (exchange-traded note)" : "";
    out.push({ symbol, name: `${name}${tag}`, group, type });
  }
  return out;
}
