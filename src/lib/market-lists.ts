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
  // Yahoo has no continuous dollar-index future (DX=F did not answer); this is ICE's spot index.
  { id: "DXY", symbol: "DXY", name: "Dollar index", yahoo: "DX-Y.NYB", group: "Dollar index" },
];

export type FuturesGroup = "Stock indexes" | "Interest rates" | "Energy" | "Metals" | "Grains" | "Softs" | "Livestock" | "Currencies" | "Crypto" | "World stock indexes" | "Treasury yields";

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
