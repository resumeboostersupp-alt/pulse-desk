// sentiment-core / relevance: is this headline ABOUT this asset, or does it only mention it? (sentiment3, 2026-12-12)
// Pure and dependency-free. One rule set for every kind of asset, driven by an EntityProfile:
//   company    the cleaned company name, a distinctive first word of it, or its ticker written as a listing
//              ("(CRON)", "$CRON", "NASDAQ: CRON", "CRON stock"); a bare ticker only when it cannot be a word
//   coin       the coin's name or code
//   macro      a fixed alias list for a future, an index or a currency ("crude", "WTI", "OPEC" for CL=F; "dollar",
//              "Fed" for the dollar index), with the phrases that only look like it ("silver lining", "Gold Corp")
// ABOUT      the headline names the asset and the asset is its subject, or one of two subjects.
// MENTION    it names the asset, but in a roundup, a list, a comparison or a templated screen; or names another
//            listing first; or names the asset only in the stored summary, not the headline.
// UNRELATED  neither the headline nor the first 200 characters of the stored summary names it.
// Only ABOUT items are scored for stance. Measured on the hand-labelled pairs of data/fixtures/sentiment3-pairs.json
// (figures in sentiment-core.test.ts); RELEVANCE_VERSION names the rules.
import { escapeRe, tidy } from "./text.ts";

export const RELEVANCE_VERSION = 1;
/** How much of a stored summary is read (the labelled set keeps the same amount). */
export const SNIPPET_USE = 200;

export type AssetClass = "equity" | "crypto" | "commodity" | "index" | "fx" | "rates";
export type Level = "about" | "mention" | "unrelated";
export type EntityProfile = {
  id: string;
  cls: AssetClass;
  /** The name to show ("Cronos", "Bitcoin", "crude oil"). */
  short: string;
  /** Matchers that name the asset, run on the tidied text with its case kept. */
  res: RegExp[];
  /** Phrases that look like the asset and are not ("silver lining"); a match that sits inside one is dropped. */
  not: RegExp | null;
  /** Phrases that name the asset only as a venue or a business around it ("Solana-based", "Bitcoin ATM"): a mention. */
  beside: RegExp | null;
};
export type RelevanceRead = { level: Level; why: string; matched: string | null; at: number };

// ------------------------------------------------------------------ companies

/** Common English words that are also tickers or first words of names; never matched bare. */
const ORDINARY = new Set(
  "about above after again against all also american and another any are around back based best better big bill bio blue bold boston bright build business but buy call can capital care cash center central century charge city clean clear cloud coast code come community core corp cost could data day deal digital direct does down drive each earth east easy edge eight energy enter even ever every exact express fair farm fast fire first five flow focus for form four free from front fuel full fund future general give global gold good great green grow growth harbor have health heart her here high his home hope how hub ideal impact inc income insight into its just key kind land last lead life light like line live long look made main make man many mark market mass match max may meta midwest mind mobile more most move much must national natural near net new news next nice nine north now off old one only open organic other our out over own pacific park partners peak people plan play plus point power premier prime pro protect pure quantum rapid real red regional rent rich right rise river rock royal run safe sea see select sense service set seven shift ship sign silver simple six smart solar sound south spirit sport star state steel still stock strategy strong summit sun super sure system take target team tech ten the their them then there these they think this three time today top total tower town trade trump trans true trust two union unit united unity up urban us value very via view vision vital wave way west what when where which while white who why will wind with wise work world year yes you your zone block square financial technology technologies international resources systems solutions services industries holdings group bank bancorp pharma therapeutics medical communications software networks entertainment materials motors airlines foods brands labs sciences realty properties insurance healthcare advanced applied general first united american".split(" "),
);
/** Three-letter capitals that usually mean something other than a ticker in a headline. */
const AMBIGUOUS3 = new Set("WTI CEO CFO COO CTO USA GDP CPI PPI ETF IPO SEC FDA FED ECB BOE BOJ IMF OIL GAS EPS ESG NFL NBA NHL MLB EVS API AWS USD EUR GBP JPY CNY RUN ONE ALL BIG NOW CAN AND FOR THE NEW AIR BIO".split(" "));

const SUFFIX = /[\s,]+(?:incorporated|inc|corporation|corp|company|co|limited|ltd|plc|llc|lp|l\.p|n\.v|nv|s\.a|sa|ag|se|holdings?|group|trust|technologies|technology|platforms|international|global|enterprises|industries|worldwide|& co)\.?$/i;

/** "Apple Inc." -> "Apple"; "Advanced Micro Devices, Inc. Common Stock" -> "Advanced Micro Devices". */
export function cleanName(name: string): string {
  let s = tidy(name)
    .replace(/\s*\(.*?\)\s*/g, " ")
    .replace(/\b(?:class [a-c] )?(?:common|ordinary|subordinate voting|voting|preferred) (?:shares?|stock)\b.*$|\bclass [a-c]\b.*$|\bamerican depositary (?:shares?|receipts?)\b.*$|\bADS\b.*$|\bADR\b.*$|\bwarrants?\b.*$|\bunits?\b$/gi, " ")
    .trim();
  for (let i = 0; i < 4; i++) s = s.replace(SUFFIX, "").replace(/[\s,.-]+$/, "");
  return s.replace(/^the\s+/i, "").replace(/\.com$/i, "").replace(/\s+/g, " ").trim();
}

/** Names a headline uses that the listing's own name does not give. Keyed by ticker. */
export const COMPANY_ALIASES: Record<string, readonly string[]> = {
  GOOGL: ["Google", "Alphabet"], GOOG: ["Google", "Alphabet"], META: ["Meta Platforms", "Facebook"], DIS: ["Disney"], JNJ: ["J&J", "Johnson & Johnson"], T: ["AT&T"], "BRK.A": ["Berkshire"], "BRK.B": ["Berkshire"],
  MSTR: ["MicroStrategy"], KO: ["Coca-Cola", "Coke"], PG: ["P&G", "Procter & Gamble"], JPM: ["JPMorgan", "JPMorganChase", "JPMorgan Chase"], BAC: ["Bank of America", "BofA"], GS: ["Goldman Sachs", "Goldman"], MS: ["Morgan Stanley"],
  XOM: ["Exxon", "ExxonMobil", "Exxon Mobil"], GM: ["General Motors"], F: ["Ford"], GE: ["General Electric", "GE Aerospace"], IBM: ["IBM"], HPQ: ["HP Inc"], MMM: ["3M"], UNH: ["UnitedHealth"], LLY: ["Eli Lilly", "Lilly"],
  BA: ["Boeing"], WMT: ["Walmart"], COST: ["Costco"], AMZN: ["Amazon"], AAPL: ["Apple"], MSFT: ["Microsoft"], NVDA: ["Nvidia"], TSLA: ["Tesla"], AMD: ["AMD"], INTC: ["Intel"], CRM: ["Salesforce"], NFLX: ["Netflix"], PEP: ["PepsiCo", "Pepsi"],
  SBUX: ["Starbucks"], NKE: ["Nike"], VZ: ["Verizon"], HOOD: ["Robinhood"], COIN: ["Coinbase"], SMCI: ["Super Micro", "Supermicro"], FUBO: ["Fubo", "fuboTV"], RIG: ["Transocean"], SOUN: ["SoundHound"], BBAI: ["BigBear.ai"], QBTS: ["D-Wave"], TSM: ["TSMC"], C: ["Citigroup", "Citi"], WFC: ["Wells Fargo"], V: ["Visa"], MA: ["Mastercard"], HD: ["Home Depot"], MCD: ["McDonald's"], CVX: ["Chevron"], PFE: ["Pfizer"], MRK: ["Merck"], ABBV: ["AbbVie"], ORCL: ["Oracle"], AVGO: ["Broadcom"], PLTR: ["Palantir"], UBER: ["Uber"],
};

const VERB_AFTER = "(?:buys|bought|sells|sold|says|said|reports|reported|posts|posted|announces|announced|raises|raised|cuts|cut|falls|fell|rises|rose|sinks|slides|drops|jumps|plans|adds|added|is|has|was|will|to|names|named|wins|won|stock|shares|inc|corp)".replace(/\b([a-z])/g, (_, c: string) => `[${c}${c.toUpperCase()}]`);

/** The ways a headline can name a company. `aliases` are extra exact names ("J&J", "Google"). */
export function companyEntity(symbol: string, name: string, aliases: readonly string[] = []): EntityProfile {
  const sym = String(symbol ?? "").toUpperCase().replace(/-/g, ".");
  const clean = cleanName(String(name ?? ""));
  const words = clean.split(" ").filter(Boolean);
  const first = words[0] ?? "";
  const names = new Set<string>([...aliases, ...(COMPANY_ALIASES[sym] ?? [])].filter((a) => a.length >= 2));
  // The listing's name with only its legal ending dropped ("Meta Platforms", "Zoom Communications").
  const legal = tidy(String(name ?? "")).replace(/\s*\(.*?\)\s*/g, " ").replace(/\b(?:class [a-c] )?(?:common|ordinary) (?:shares?|stock)\b.*$/i, "").replace(/[\s,]+(?:incorporated|inc|corporation|corp|company|co|limited|ltd|plc|llc|n\.v|nv|s\.a|sa|ag|se)\.?\s*$/i, "").replace(/^the\s+/i, "").trim();
  if (legal.split(" ").length >= 2 && legal.length >= 6) names.add(legal);
  const res: RegExp[] = [];
  const oneOrdinary = words.length === 1 && ORDINARY.has(clean.toLowerCase());
  const allOrdinary = words.length >= 2 && words.every((w) => ORDINARY.has(w.toLowerCase()));
  if (clean.length >= 3 && !oneOrdinary && !allOrdinary) names.add(clean);
  else if (clean && !oneOrdinary) names.add(`${clean}, Inc`).add(`${clean} Inc`);
  if (words.length >= 2 && first.length >= 4 && !ORDINARY.has(first.toLowerCase()) && /^[A-Z]/.test(first)) names.add(first);
  // A brand with a run of capitals at its end is also written without it ("FuboTV" -> "Fubo").
  const stem = first.replace(/([a-z])[A-Z]{2,}$/, "$1");
  if (stem !== first && stem.length >= 4 && !ORDINARY.has(stem.toLowerCase())) names.add(stem);
  if (words.length >= 3 && !(ORDINARY.has(words[0].toLowerCase()) && ORDINARY.has(words[1].toLowerCase()))) names.add(`${words[0]} ${words[1]}`);
  for (const n of [...names].sort((a, b) => b.length - a.length)) res.push(new RegExp(`(?<![A-Za-z0-9])${escapeRe(n)}(?:'s)?(?![A-Za-z0-9])(?!\\s+(?:stocks|sector|industry|names)\\b)`, /^[A-Z0-9&.]{1,4}$/.test(n) ? "" : "i"));
  // An ordinary one-word name ("Strategy", "Target", "Block") counts only capitalised, with a possessive or a verb after it.
  if (oneOrdinary && clean.length >= 4) res.push(new RegExp(`(?<![A-Za-z0-9])(?<![A-Z][\\w-]{1,20} )${escapeRe(clean)}(?:'s\\b| ${VERB_AFTER}\\b)`));
  const t = escapeRe(sym);
  if (t) {
    res.push(new RegExp(`\\((?:(?:NASDAQ|Nasdaq|NasdaqGS|NasdaqGM|NasdaqCM|NYSE|NYSE American|NYSEAMERICAN|NYSEArca|AMEX|OTC|OTCQB|OTCQX)\\s*:\\s*)?${t}\\)`), new RegExp(`\\$${t}\\b`), new RegExp(`\\b(?:NASDAQ|NYSE|AMEX|OTC|TSX)\\s*:\\s*${t}\\b`), new RegExp(`\\b${t} (?:[Ss]tock|[Ss]hares|[Ii]nvestors)\\b`), new RegExp(`^${t}(?:'s|:| -)`), new RegExp(`- ${t}$`));
    if ((sym.length >= 4 && !ORDINARY.has(sym.toLowerCase())) || (sym.length === 3 && /^[A-Z]{3}$/.test(sym) && !AMBIGUOUS3.has(sym))) res.push(new RegExp(`(?<![A-Za-z0-9$:])${t}(?:'s)?(?![A-Za-z0-9])`));
  }
  const short = (stem !== first && stem.length >= 4 ? stem : words.length >= 2 && first.length >= 4 && !ORDINARY.has(first.toLowerCase()) ? first : clean) || sym;
  return { id: sym, cls: "equity", short, res, not: null, beside: null };
}

// ------------------------------------------------------------------ coins

/** code -> [name, name matcher source]. The code itself is always matched in capitals. A company that shares a coin's story (Ripple, Coinbase) is not the coin. */
export const COINS: Record<string, [string, string]> = {
  BTC: ["Bitcoin", "bitcoin(?!\\s+cash)s?"],
  ETH: ["Ethereum", "ethereum|ether(?=\\b)"],
  SOL: ["Solana", "solana"],
  XRP: ["XRP", "xrp"],
  DOGE: ["Dogecoin", "dogecoin"],
  ADA: ["Cardano", "cardano"],
  BNB: ["BNB", "bnb|binance coin"],
  LTC: ["Litecoin", "litecoin"],
  LINK: ["Chainlink", "chainlink"],
  AVAX: ["Avalanche", "avalanche"],
  HYPE: ["Hyperliquid", "hyperliquid"],
  ZEC: ["Zcash", "zcash"],
  DOT: ["Polkadot", "polkadot"],
  TRX: ["Tron", "tron(?=\\b)"],
  TON: ["Toncoin", "toncoin"],
  SHIB: ["Shiba Inu", "shiba inu"],
  XLM: ["Stellar", "stellar lumens?"],
  XMR: ["Monero", "monero"],
  BCH: ["Bitcoin Cash", "bitcoin cash"],
  UNI: ["Uniswap", "uniswap"],
  AAVE: ["Aave", "aave"],
  SUI: ["Sui", "sui(?=\\b)"],
  NEAR: ["NEAR", "near protocol"],
  APT: ["Aptos", "aptos"],
  ARB: ["Arbitrum", "arbitrum"],
  OP: ["Optimism", "optimism(?= (?:network|mainnet|superchain|foundation))"],
  PEPE: ["Pepe", "pepe(?: coin)?"],
  ATOM: ["Cosmos", "cosmos (?:hub|network)"],
  FIL: ["Filecoin", "filecoin"],
  HBAR: ["Hedera", "hedera"],
};
const BARE_CODE_OK = new Set(["BTC", "ETH", "XRP", "DOGE", "BNB", "SHIB", "HBAR", "AVAX", "HYPE", "ZEC"]);

export function coinEntity(code: string, name?: string, pattern?: string): EntityProfile {
  const c = String(code ?? "").toUpperCase().replace(/-USDT?$/, "");
  const known = COINS[c];
  const short = name ?? known?.[0] ?? c;
  const src = pattern ?? known?.[1] ?? escapeRe(short.toLowerCase());
  const res = [new RegExp(`(?<![A-Za-z0-9])(?:${src})(?:'s)?(?![A-Za-z0-9])`, "i"), new RegExp(`\\$${escapeRe(c)}\\b`), new RegExp(`\\(CRYPTO:\\s*${escapeRe(c)}\\)`)];
  if (BARE_CODE_OK.has(c) || c.length >= 4) res.push(new RegExp(`(?<![A-Za-z0-9$:])${escapeRe(c)}(?![A-Za-z0-9])`));
  const n = `(?:${src}|${escapeRe(c.toLowerCase())})`;
  const beside = new RegExp(`${n}[- ]based\\b|\\b(?:lists?|listed|launch(?:es|ed)?|built|live|debuts?|trades?) on ${n}\\b|\\busing (?:an? )?${n}\\b|${n} (?:atms?|miners?|mining (?:firm|company|stock)s?|protocol \\w+|[a-z]{2,6} perps?)\\b|\\b(?:an?|the) ${n}[- ]based\\b`, "i");
  return { id: c, cls: "crypto", short, res, not: null, beside };
}

// ------------------------------------------------------------------ futures, indexes, currencies

type MacroRow = { cls: AssetClass; short: string; about: string; not?: string };
const OIL = "crude|oil prices?|oil (?:price|output|production|exports?|supply|supplies|tankers?|refiner(?:y|ies)|fields?|market|futures|demand|embargo|sanctions|pipeline|terminal|depot)|opec\\+?|barrels?(?: a day| per day)?|petroleum|oil-for-";
const GRAIN = "grains?(?! of)";
const NOT_COMMODITY = "\\b(?:recipe|how to (?:freeze|cook|store)|you can freeze|nanoparticles?|sponsored|corp\\.?|mining (?:corp|ltd|inc|consolidates)|gold (?:search|strike|rush|medal|coast|standard of)|silver lining|golden|steel(?:ers| city)|sugar (?:land|daddy)|cotton candy|coffee (?:shop|table|chain)|cattle slaughter|iron (?:man|dome))\\b";
/** site symbol -> what names it in a headline. Symbols with the same subject share a row. */
export const MACRO: Record<string, MacroRow> = {
  "CL=F": { cls: "commodity", short: "crude oil", about: `${OIL}|\\bwti\\b`, not: "lithium|alumina|palm oil|olive oil|cooking oil|edible oil" },
  "BZ=F": { cls: "commodity", short: "Brent crude", about: `${OIL}|brent`, not: "lithium|alumina|palm oil|olive oil|cooking oil|edible oil" },
  "NG=F": { cls: "commodity", short: "natural gas", about: "natural gas|\\blng\\b|henry hub|gas (?:shortages?|supply|supplies|prices?|pipelines?|exports?|output|storage|field)" },
  "HO=F": { cls: "commodity", short: "heating oil and diesel", about: "diesel|heating oil|distillates?|fuel (?:shortages?|supply|supplies|rationing|prices?)|(?<!lithium |alumina |sugar )(?:oil )?refiner(?:y|ies) (?:strikes?|attack|fire|outage|shutdown)", not: "lithium|alumina" },
  "RB=F": { cls: "commodity", short: "gasoline", about: "gasoline|petrol\\b|fuel (?:shortages?|supply|supplies|rationing|prices?)|(?<!lithium |alumina |sugar )(?:oil )?refiner(?:y|ies) (?:strikes?|attack|fire|outage|shutdown)", not: "lithium|alumina" },
  "GC=F": { cls: "commodity", short: "gold", about: "gold|bullion" },
  "SI=F": { cls: "commodity", short: "silver", about: "silver" },
  "HG=F": { cls: "commodity", short: "copper", about: "copper" },
  "PL=F": { cls: "commodity", short: "platinum", about: "platinum" },
  "PA=F": { cls: "commodity", short: "palladium", about: "palladium" },
  "ALI=F": { cls: "commodity", short: "aluminum", about: "alumin(?:a|um|ium)|bauxite" },
  "HRC=F": { cls: "commodity", short: "steel", about: "steel|iron ore" },
  "ZC=F": { cls: "commodity", short: "corn", about: `corn|maize|${GRAIN}` },
  "ZW=F": { cls: "commodity", short: "wheat", about: `wheat|${GRAIN}` },
  "KE=F": { cls: "commodity", short: "Kansas wheat", about: `wheat|${GRAIN}` },
  "ZS=F": { cls: "commodity", short: "soybeans", about: "soybeans?|soy(?:a)?\\b|soymeal|soyoil" },
  "ZM=F": { cls: "commodity", short: "soybean meal", about: "soybean meal|soymeal|soybeans?" },
  "ZL=F": { cls: "commodity", short: "soybean oil", about: "soybean oil|soyoil|soybeans?" },
  "ZR=F": { cls: "commodity", short: "rice", about: "rice\\b" },
  "ZO=F": { cls: "commodity", short: "oats", about: "oats?\\b" },
  "CT=F": { cls: "commodity", short: "cotton", about: "cotton" },
  "KC=F": { cls: "commodity", short: "coffee", about: "coffee|arabica|robusta" },
  "CC=F": { cls: "commodity", short: "cocoa", about: "cocoa" },
  "SB=F": { cls: "commodity", short: "sugar", about: "sugar(?:cane)?" },
  "OJ=F": { cls: "commodity", short: "orange juice", about: "orange juice|citrus|oranges" },
  "DC=F": { cls: "commodity", short: "milk", about: "dairy|milk" },
  "LE=F": { cls: "commodity", short: "live cattle", about: "cattle|beef|screwworm|feedlots?" },
  "GF=F": { cls: "commodity", short: "feeder cattle", about: "cattle|beef|screwworm|feedlots?" },
  "HE=F": { cls: "commodity", short: "lean hogs", about: "hogs?\\b|pork|swine|pigs\\b" },
  "LBR=F": { cls: "commodity", short: "lumber", about: "lumber|timber" },
  "ES=F": { cls: "index", short: "US stocks", about: "stock market|wall street|s&p 500|\\bs&p\\b|dow jones|\\bdow\\b|nasdaq (?:composite|100|jumps|falls|rises|slides|sinks|tumbles|drops|gains|rallies|climbs|tanks)|(?<!these |\\d )(?<![a-z]-)\\bstocks (?:tumble|fall|rise|rally|slide|sink|drop|jump|gain|climb|plunge|tank|rebound|surge|slump|close|end|finish|open|waver|retreat|extend)|equities|market (?:sell-?off|rally|rout|pullback|correction|volatility|rebound)|markets (?:slide|fall|rise|rally|tumble|sink|drop|rebound)|bull market|bear market|year-end rally|(?:hammer|hit|rattle|sink|lift|boost|drag|pressure)s? stocks|market's (?:steep |sharp )?(?:pullback|sell-?off|rally|slide)", not: "stock market (?:jargon|scam|fraud|game)" },
  "DX-Y.NYB": { cls: "fx", short: "the dollar", about: "dollar|greenback|\\bdxy\\b|federal reserve|\\bfed\\b|\\bfomc\\b" },
  "EURUSD=X": { cls: "fx", short: "the euro", about: "\\beuro\\b|eur/usd|\\becb\\b|european central bank|eurozone" },
  "JPY=X": { cls: "fx", short: "the yen", about: "\\byen\\b|usd/jpy|bank of japan|\\bboj\\b" },
  "GBPUSD=X": { cls: "fx", short: "the pound", about: "\\bsterling\\b|pound sterling|british pound|gbp/usd|bank of england|\\bboe\\b" },
  "AUDUSD=X": { cls: "fx", short: "the Australian dollar", about: "australian dollar|\\baussie\\b|aud/usd|reserve bank of australia|\\brba\\b" },
  "CAD=X": { cls: "fx", short: "the Canadian dollar", about: "canadian dollar|\\bloonie\\b|usd/cad|bank of canada" },
  "CHF=X": { cls: "fx", short: "the Swiss franc", about: "swiss franc|usd/chf|swiss national bank|\\bsnb\\b" },
  "CNY=X": { cls: "fx", short: "the yuan", about: "\\byuan\\b|renminbi|usd/cny|people's bank of china|\\bpboc\\b" },
  "MXN=X": { cls: "fx", short: "the Mexican peso", about: "mexican peso|usd/mxn|banxico|bank of mexico" },
  "ZN=F": { cls: "rates", short: "Treasury notes", about: "treasur(?:y|ies) (?:yields?|notes?|bonds?|auction|sell-?off|rally)|10-year yield|bond yields?|bond market" },
};
const MACRO_ALIAS: Record<string, string> = { "^GSPC": "ES=F", "^DJI": "ES=F", "^IXIC": "ES=F", "^NDX": "ES=F", "NQ=F": "ES=F", "YM=F": "ES=F", "RTY=F": "ES=F", SPY: "ES=F", QQQ: "ES=F", DIA: "ES=F", IWM: "ES=F", "DX=F": "DX-Y.NYB", "DX-Y.NYB": "DX-Y.NYB", "EUR=X": "EURUSD=X", "6E=F": "EURUSD=X", "6J=F": "JPY=X", "USDJPY=X": "JPY=X", "6B=F": "GBPUSD=X", "GBP=X": "GBPUSD=X", "ZB=F": "ZN=F", "ZT=F": "ZN=F", "ZF=F": "ZN=F", "UB=F": "ZN=F", "^TNX": "ZN=F", TLT: "ZN=F", IEF: "ZN=F", GLD: "GC=F", SLV: "SI=F", USO: "CL=F", UNG: "NG=F", "MGC=F": "GC=F", "SIL=F": "SI=F", "QM=F": "CL=F" };

/** Site spellings of the currencies ("EUR", "EURUSD", "USDJPY=X") onto the rows above. */
const FX_CODE: Record<string, string> = { EUR: "EURUSD=X", JPY: "JPY=X", GBP: "GBPUSD=X", AUD: "AUDUSD=X", CAD: "CAD=X", CHF: "CHF=X", CNY: "CNY=X", MXN: "MXN=X", DXY: "DX-Y.NYB", USD: "DX-Y.NYB" };
/** The row a site symbol reads as, or null. */
export function macroId(symbolIn: string): string | null {
  const s = String(symbolIn ?? "").trim().toUpperCase();
  if (MACRO[s]) return s;
  if (MACRO_ALIAS[s]) return MACRO_ALIAS[s];
  const bare = s.replace(/=X$/, "");
  if (FX_CODE[bare]) return FX_CODE[bare];
  const pair = /^(?:USD)?([A-Z]{3})(?:USD)?$/.exec(bare);
  if (pair && FX_CODE[pair[1]]) return FX_CODE[pair[1]];
  if (MACRO[`${bare}=F`]) return `${bare}=F`;
  return null;
}
/**
 * Plain lower-case fragments that any headline about the row must contain one of: a cheap first filter for a store
 * query (`title ilike any`), before `relevanceOf` decides. Derived from the row's own matcher: its literal words.
 */
export function macroWords(symbol: string): string[] {
  const id = macroId(symbol);
  if (!id) return [];
  const words = new Set<string>();
  const plain = MACRO[id].about.replace(/\\b|\(\?<?[!=][^)]*\)|\\\+\?|\\\+/g, "").replace(/\(\?:[^()]*\)\??/g, "");
  for (const part of plain.split("|")) {
    const w = part.replace(/[()?\\]/g, "").replace(/\[[^\]]*\]/g, "").trim().split(/\s+/)[0];
    if (w && w.length >= 3 && /^[a-z&/.-]+$/.test(w)) words.add(w);
  }
  return [...words];
}

/**
 * sentiment6 (register 2026-12-22-sentiment6-matching-and-asof rule 3): funds that hold one commodity, Treasuries, a
 * broad US stock index or one currency, and the MACRO row whose headlines move them. A mapped fund's page reads its
 * row's headlines as well as those tagged with its own ticker. Sector funds are not here: they keep the company matcher.
 * The daily record (equityViews) does not use this.
 */
export const FUND_UNDERLYING: Readonly<Record<string, string>> = {
  GLD: "GC=F", IAU: "GC=F", GLDM: "GC=F", SGOL: "GC=F", AAAU: "GC=F", BAR: "GC=F",
  SLV: "SI=F", SIVR: "SI=F",
  USO: "CL=F", USL: "CL=F", BNO: "BZ=F",
  UNG: "NG=F", UNL: "NG=F",
  CPER: "HG=F", PPLT: "PL=F", PALL: "PA=F",
  CORN: "ZC=F", WEAT: "ZW=F", SOYB: "ZS=F",
  TLT: "ZN=F", IEF: "ZN=F", SHY: "ZN=F", IEI: "ZN=F", TLH: "ZN=F", GOVT: "ZN=F", EDV: "ZN=F", VGLT: "ZN=F", VGIT: "ZN=F", SPTL: "ZN=F",
  SPY: "ES=F", VOO: "ES=F", IVV: "ES=F", SPLG: "ES=F", RSP: "ES=F", VTI: "ES=F", QQQ: "ES=F", QQQM: "ES=F", DIA: "ES=F", IWM: "ES=F",
  UUP: "DX-Y.NYB", FXE: "EURUSD=X", FXY: "JPY=X", FXB: "GBPUSD=X", FXF: "CHF=X", FXC: "CAD=X", FXA: "AUDUSD=X",
};

/** The MACRO row a fund's page reads, or null for a fund (or stock) that keeps the company matcher. */
export function fundUnderlying(symbol: string): string | null {
  return FUND_UNDERLYING[String(symbol ?? "").trim().toUpperCase()] ?? null;
}

/**
 * A mapped fund's profile: about when a headline names the row's asset (by the row's own rules, so a commodity fund's
 * headlines are read exactly as its commodity's page reads them) or the fund itself, by its ticker or its name.
 */
export function fundEntity(symbol: string, name: string): EntityProfile | null {
  const row = fundUnderlying(symbol);
  const m = row ? macroEntity(row) : null;
  if (!m) return null;
  // The ticker's own patterns, and the fund's full name; never the family's first word ("Invesco", "SPDR").
  const own = companyEntity(symbol, symbol).res;
  const full = tidy(String(name ?? "")).replace(/\s*\(.*?\)\s*/g, " ").trim();
  if (full.split(" ").length >= 2 && full.toUpperCase() !== String(symbol).toUpperCase()) own.push(new RegExp(`(?<![A-Za-z0-9])${escapeRe(full)}(?![A-Za-z0-9])`, "i"));
  return { ...m, id: String(symbol).toUpperCase(), res: [...m.res, ...own] };
}

/** The profile of a future, an index or a currency, or null when the site has no alias list for it (the page then says so). */
export function macroEntity(symbol: string): EntityProfile | null {
  const id = macroId(symbol);
  const row = id ? MACRO[id] : undefined;
  if (!row || !id) return null;
  return { id: symbol, cls: row.cls, short: row.short, res: [new RegExp(`(?<![A-Za-z0-9])(?:${row.about})(?![A-Za-z0-9])`, "i")], not: new RegExp(`${NOT_COMMODITY}${row.not ? `|\\b(?:${row.not})\\b` : ""}`, "i"), beside: row.cls === "commodity" ? /\b(?:mining|mines|metals|resources|minerals|exploration|gold fields) (?:corp|inc|ltd|limited|plc)\b|\((?:TSX|TSXV|ASX|CSE|LSE|NYSE|NASDAQ)\s*:/i : null };
}

// ------------------------------------------------------------------ the reading

/** Headlines that list, rank, compare or screen: the asset is one of several, or the piece is a template. */
export const ROUNDUP =
  /\b(?:and \d+ other|(?:(?:^|(?:top|best|these|my|the|of|and|buy|own|owns) )\d+|two|three|four|five|six|seven|ten) (?:(?!as |after |in |on |a )[\w'()-]+ ){0,5}(?:stocks|picks|names|companies|buys|giants|plays|etfs|coins|tokens|cryptos)\b|(?:top|best) \d+ (?:[\w-]+ ){0,3}(?:stocks|picks|names|companies|shares|buys)\b|\d+ best|market report|stocks? to (?:watch|buy|sell|avoid)|vs\.?|versus|compared (?:to|with)|which (?:[\w'-]+ ){0,4}(?:stock|coin|token|etf|giant|pick) (?:is|to|could|should|would|will|has|looks)\b|better buy|(?:safer|smarter) (?:bet|pick)|outperforming other|underperforming other|among (?:the )?\w+ stocks|movers?\b|stocks? moving|biggest (?:gainers|losers)|penny stocks|most[- ]traded|most active|week in review|weekly wrap|sector update|(?:analyst|stock|research) reports for|analyst blog|highlights:?(?= [A-Z])|industry outlook|value investor highlights|etf (?:in|out)flows?|(?:in|out)flows? detected|inflow alert|option activity|daily dividend report|stocks that explain|lunchtime news|zero to sixty|this is the .{0,40}stock i'd buy|here's the (?:one|1) i'd buy|if i could (?:only )?buy)\b|^not [A-Z]/i;
/** "(ABCD)" or "NASDAQ: ABCD" naming a listing. */
const LISTED = /\((?:(?:NASDAQ|NYSE|NYSE American|AMEX|OTC|TSX|TSXV|CSE)\s*:\s*)?([A-Z][A-Z0-9.]{0,5})\)|\b(?:NASDAQ|NYSE|AMEX|OTC)\s*:\s*([A-Z][A-Z0-9.]{0,5})\b/g;
/** Another company's stock is the subject: "DoorDash Stock Jumps as ...", "Why Is Roblox Stock Soaring". */
const OTHER_STOCK_FIRST = /^(?:why (?:is|are|did) |what(?:'s| is) going on with |is )?((?:[A-Z][\w&.'-]*\s?){1,4}?)(?:'s)? (?:[Ss]tock|[Ss]hares) (?:[Ii]s|[Aa]re|[Jj]umps?|[Ff]alls?|[Ss]inks?|[Ss]oars?|[Ss]urges?|[Ss]lides?|[Dd]rops?|[Rr]ises?|[Cc]limbs?|[Tt]umbles?|[Gg]ains?|[Pp]lunges?|[Rr]allies|[Ff]ell|[Rr]ose|[Ss]oaring|[Ff]alling|[Gg]aining|[Ss]urging|[Ss]liding|[Tt]umbling|[Aa] [Bb]uy|[Uu]p|[Dd]own|[Ss]wooned|[Gg]ot)\b/;

/** Text before the name ends a list ("IonQ, Rigetti and ") or a group of movers ("Red Cat Sinks 9%, "). */
export function inList(before: string): boolean {
  if (!before.includes(",")) return false;
  if (/(?:\band|&)\s*$/i.test(before)) return true;
  if (!/,\s*$/.test(before)) return false;
  const piece = before.replace(/,\s*$/, "").split(/[,;:]/).pop()!.trim();
  return piece.split(/\s+/).length >= 3 && /\d+(?:\.\d+)?%$/.test(piece);
}

function find(text: string, e: EntityProfile): { at: number; text: string } | null {
  let best: { at: number; text: string } | null = null;
  for (const re of e.res) {
    const g = new RegExp(re.source, re.flags.includes("g") ? re.flags : `${re.flags}g`);
    for (let m = g.exec(text); m; m = g.exec(text)) {
      if (e.not) {
        const around = text.slice(Math.max(0, m.index - 24), m.index + m[0].length + 24);
        const n = new RegExp(e.not.source, e.not.flags.replace("g", "")).exec(around);
        if (n) continue;
      }
      if (!best || m.index < best.at) best = { at: m.index, text: m[0].trim() };
      break;
    }
  }
  return best;
}

/** Relevance of one headline (and the start of its stored summary) to one asset. */
export function relevanceOf(titleIn: string, snippetIn: string | null | undefined, e: EntityProfile): RelevanceRead {
  const title = tidy(titleIn).normalize("NFD").replace(/[̀-ͯ]/g, "");
  const snippet = tidy(snippetIn ?? "").slice(0, SNIPPET_USE);
  const hit = find(title, e);
  if (!hit) {
    const s = snippet ? find(snippet, e) : null;
    if (s) return { level: "mention", why: `names ${e.short} only in the summary, not the headline`, matched: s.text, at: -1 };
    return { level: "unrelated", why: `does not name ${e.short}`, matched: null, at: -1 };
  }
  const how = `names "${hit.text}"`;
  const m = (why: string): RelevanceRead => ({ level: "mention", why: `${how}, but ${why}`, matched: hit.text, at: hit.at });
  if (ROUNDUP.test(title)) return m("reads as a roundup, a comparison or a templated screen");
  const before = title.slice(0, hit.at);
  if (inList(before)) return m("as one of a list");
  if (e.beside) {
    const b = new RegExp(e.beside.source, e.beside.flags.replace("g", "")).exec(title);
    if (b) return m(`only as a venue or a business around it ("${b[0].trim()}")`);
  }
  if (e.cls === "equity") {
    const after = title.slice(hit.at + hit.text.length, hit.at + hit.text.length + 40);
    const other = /^(?:,? (?:Inc|Corp|Ltd)\.?)?\s*\((?:[A-Za-z ]+:\s*)?([A-Z][A-Z0-9.]{0,5})\)/.exec(after) ?? /^ [A-Z][a-z]+ \(([A-Z][A-Z0-9.]{0,5})\)/.exec(after);
    if (other && other[1] !== e.id && other[1] !== e.id.replace(/\./g, "-")) return m(`as part of another listing's name (${other[1]})`);
    for (const l of title.matchAll(LISTED)) {
      const o = (l[1] ?? l[2] ?? "").toUpperCase();
      if (o && o !== e.id && (l.index ?? 0) < hit.at) return m(`names ${o} first`);
    }
    const rest = title.slice(hit.at + hit.text.length);
    if ((/,\s*$/.test(before) && /^(?:,| and | & )/.test(rest)) || (/^, [A-Z][\w&.'-]*(?:, (?:and |& )?| (?:and|&) )[A-Z]/.test(rest) && !rest.slice(2, 5).startsWith(hit.text.slice(0, 3)))) return m("as one of a list of three or more");
    if (/(?:\bsays?|\bsaid|\bper|\baccording to|\bwarns?)\s+$/i.test(before) && /^ (?:CEO|CFO|chief|chair|[A-Z][a-z]+ [A-Z][a-z]+)/.test(rest)) return m("only as the employer of the person quoted");
    const first = OTHER_STOCK_FIRST.exec(title);
    if (first && first.index + first[0].length <= hit.at) return m(`the headline is about ${first[1].trim()}'s stock`);
  }
  if (e.cls === "fx" && find(title, MACRO_INDEX) && !/\b(?:dollar|greenback|euro|yen|sterling|pound|franc|yuan|peso|currenc(?:y|ies))\b/i.test(title)) return m("only as the reason given for a move in stocks");
  return { level: "about", why: how, matched: hit.text, at: hit.at };
}
const MACRO_INDEX: EntityProfile = { id: "ES=F", cls: "index", short: "US stocks", res: [new RegExp(`(?<![A-Za-z0-9])(?:${MACRO["ES=F"].about})(?![A-Za-z0-9])`, "i")], not: null, beside: null };
