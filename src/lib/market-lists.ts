// The markets added to the board for browsing, search and single pages (2026-12-05), and where each one's prices
// come from. Pure data: no server imports, so the search, the board and tests can all read it.
//
// None of these lists feeds a scan, a screen, the Picks model, the model portfolio, the collector or a backtest.
// Those read the board's original lists in src/lib/market.functions.ts (NAMES, MORE, MORE2, COINS, FX, FUTURES),
// which are left exactly as they were; scripts/backtest-entry-open-close.mjs reads those six by name from that file's
// text, so nothing here may be named after them.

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

/** Added coins whose prices and history come from Coinbase Exchange, never from Yahoo. */
export const COINBASE_ONLY_COINS = new Set(ADDED_COINS.map((c) => c.symbol).filter((id) => !YAHOO_PLAIN_COINS.has(id)));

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
  // Yahoo has no continuous dollar-index future (DX=F did not answer); this is ICE's spot index.
  { id: "DXY", symbol: "DXY", name: "Dollar index", yahoo: "DX-Y.NYB", group: "Dollar index" },
];

export type FuturesGroup = "Stock indexes" | "Interest rates" | "Energy" | "Metals" | "Grains" | "Softs" | "Livestock" | "Currencies" | "Crypto";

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
];

/** A market from the widened lists, for the search box. */
export type ListedMarket = { id: string; symbol: string; name: string; kind: BoardKind; group: string };
