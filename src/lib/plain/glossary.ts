// The glossary: every term of art a page shows, said in 20 words or fewer, with one worked example. <Term> shows
// the definition on hover, tap and focus; the Glossary page lists them all. `aliases` are the other spellings a
// page uses for the same idea; the guard test (plain-guard.test.ts) looks for all of them in a converted card's
// visible text. A definition says what the thing is and never what to do about it. Pure data.

export type GlossaryGroup = "The basics" | "Trust and testing" | "Price and volume" | "Short selling" | "Options" | "Bets and odds" | "Companies and filings" | "Crypto" | "This site's words";

export type GlossaryEntry = {
  id: string;
  term: string;
  /** Other spellings that mean the same thing on screen. Matched as whole words, case-insensitive unless `exact`. */
  aliases: readonly string[];
  /** 20 words or fewer. */
  plain: string;
  /** One worked example with a number in it. */
  example: string;
  group: GlossaryGroup;
  /** Match case exactly (short capitals such as "IV", "OI", "ATR" that are also ordinary letters). */
  exact?: boolean;
};

const e = (id: string, term: string, group: GlossaryGroup, plain: string, example: string, aliases: readonly string[] = [], exact = false): GlossaryEntry => ({ id, term, aliases, plain, example, group, exact });

export const GLOSSARY: readonly GlossaryEntry[] = [
  // The basics
  e("trading-day", "trading day", "The basics", "A day the stock market is open. Weekends and market holidays do not count.", "10 trading days is about two weeks on the calendar.", ["session", "sessions", "trading days"]),
  e("in-100", "in 100", "The basics", "A chance written as a count: out of 100 times like this, how many times it happened.", "79 in 100 means it happened about 79 times in every 100 similar cases.", ["in 100"]),
  e("either-way", "either way", "The basics", "Up or down. The reading is about how big the move is, not its direction.", "A 25% move either way: the price ends 25% higher or 25% lower.", []),
  e("median", "median", "The basics", "The middle value: half of the readings were higher and half were lower.", "A median move of 2%: half the stocks moved more than 2%, half less.", ["middle move"]),
  e("percentile", "percentile", "The basics", "Where a reading sits among past readings, from 0 (the lowest) to 100 (the highest).", "A 90th-percentile day is higher than 90 in 100 past days.", ["percentile rank", "place in year's range"]),
  e("points", "points", "The basics", "The plain difference between two percentages.", "A chance going from 40% to 55% rose 15 points.", ["pts", "percentage points"]),
  e("basis-points", "basis points", "The basics", "Hundredths of one percent, used for interest rates and small price gaps.", "25 basis points is 0.25%.", ["bps", "bp"]),
  e("market-cap", "market value", "The basics", "What all of a company's shares are worth together at today's price.", "1 billion shares at $50 is a $50 billion company.", ["market cap", "market capitalization"]),
  e("etf", "fund (ETF)", "The basics", "A basket of many stocks or bonds that trades like one share.", "SPY is a fund that holds the 500 largest US companies.", ["ETF", "ETFs"], true),
  e("index", "index", "The basics", "A published average of many prices that shows how a whole market is doing.", "The S&P 500 index tracks 500 large US companies.", []),
  e("futures", "futures", "The basics", "Contracts to buy or sell something at a set price on a later date; they trade nearly all night.", "S&P 500 futures down 1% overnight: the index is priced to open about 1% lower.", []),
  // Trust and testing
  e("tested", "tested", "Trust and testing", "Checked against past data or a live record under rules written down before looking at the result.", "A rule tested on 146 past dates was scored the same way on each one.", ["registered", "registered test"]),
  e("edge", "edge", "Trust and testing", "An advantage that held up in testing. No edge means it did no better than chance.", "A list that made +0.2% against +0.2% for any stock has no edge.", ["no edge"]),
  e("after-costs", "after costs", "Trust and testing", "With trading fees and the gap between buying and selling prices taken off the result.", "A +0.3% gain with 0.5% of costs is −0.2% after costs.", ["after fees", "round trip"]),
  e("forward-record", "live record", "Trust and testing", "Calls written down before the outcome is known, then checked. Harder to fool than a look back.", "A pick written Monday and graded 10 trading days later is one row of the live record.", ["forward record", "forward test", "live check"]),
  e("on-history", "on past data", "Trust and testing", "Tested by looking back at what already happened. It can flatter a rule that got lucky.", "A rule that passed on 2016 to 2026 data passed on past data.", ["on history", "history test", "backtest"]),
  e("base-rate", "usual rate", "Trust and testing", "How often something happens for any stock, with no signal at all. The bar a signal must beat.", "If 27 in 100 of all stocks hit the target, 27 in 100 is the usual rate.", ["base rate"]),
  e("calibrated", "well set", "Trust and testing", "Chances that come true about as often as they say.", "Of things given 70 in 100, about 70 in 100 happened.", ["calibrated", "calibration"]),
  e("miss-score", "miss score", "Trust and testing", "How far off a set of chances was. 0 is perfect; lower is better.", "Always saying 50% scores 0.25. A score of 0.18 is better than that.", ["Brier", "Brier score"]),
  e("graded", "graded", "Trust and testing", "The outcome is now known and has been compared with what was said.", "4,442 graded means 4,442 calls have a known result.", ["settled"]),
  e("t-stat", "t figure", "Trust and testing", "How sure a test is that a result is not luck. Roughly, above 2 is a real difference.", "t 0.5 is well inside what luck alone produces.", ["t-stat", "t statistic", "Newey-West"]),
  e("p-value", "luck odds (p)", "Trust and testing", "The chance that luck alone would give a result this strong. Smaller is more convincing.", "p 0.03: luck alone does this well 3 times in 100.", ["p-value", "Random p", "Benjamini-Hochberg"]),
  e("hit-rate", "hit rate", "Trust and testing", "The share of calls that came out right. It needs many calls before it means anything.", "1 right out of 1 is a 100% hit rate and tells you nothing.", ["won"]),
  // Price and volume
  e("volume", "volume", "Price and volume", "How many shares changed hands. Heavy volume means many people traded that day.", "11× usual volume: eleven times the shares of a normal day.", ["relative volume", "RVOL", "usual volume"]),
  e("moving-average", "average price line", "Price and volume", "The average closing price over a set number of days, redrawn each day.", "Below its 200-day average: today's price is under the average of the last 200 closes.", ["moving average", "200-day average", "50-day average", "30-week average", "200-day", "50-day"]),
  e("atr", "usual daily range (ATR)", "Price and volume", "How far a stock typically moves between its high and low in a day.", "A $100 stock with an ATR of $2 usually swings about 2% a day.", ["ATR", "average true range", "daily range"], true),
  e("volatility", "swinginess", "Price and volume", "How much a price jumps around. More of it means bigger moves both up and down.", "A stock that moves 5% a day is more volatile than one that moves 1%.", ["volatility", "volatile", "VIX"]),
  e("bollinger-bands", "price bands (Bollinger)", "Price and volume", "Two lines drawn above and below the 20-day average price, two typical swings away.", "Bands 4% apart: the price kept within about 2% of its average.", ["Bollinger bands", "Bollinger band", "Bollinger"]),
  // tabs9 (dataaudit11 O7): one meaning of "52-week range" across the site; the header's intraday range says "(intraday)".
  e("range-52w", "52-week range", "Price and volume", "The lowest and highest daily close of the last 52 weeks. A range of intraday lows and highs says \"intraday\".", "Closes between $40 and $60 over the year, now $55: 75% of the way up its 52-week range.", ["52-week range", "52-week high", "52-week low", "52-wk range"]),
  e("breakout", "breakout", "Price and volume", "A price moving above a level it had stalled under for some time.", "A stock stuck under $20 for months that closes at $21 broke out.", ["breakouts"]),
  e("gap", "gap", "Price and volume", "A jump between one day's close and the next day's open, with no trading in between.", "Closing at $10 and opening at $11 is a 10% gap up.", []),
  e("momentum", "momentum", "Price and volume", "How strongly a price has been rising or falling lately.", "Up 30% in three months is strong upward momentum.", ["relative strength"]),
  e("stop-target", "reference lines", "Price and volume", "Two prices a model watches: a lower line and an upper line. They are not orders.", "Lines at $98 and $103: the model asks which is touched first.", ["stop line", "target line", "stop / target", "stop", "target"]),
  e("spread", "price gap (spread)", "Price and volume", "The difference between the best price to buy at and the best price to sell at.", "Buy at $10.05, sell at $10.00: a 5-cent spread you pay to trade.", ["spread", "bid", "ask"]),
  e("liquidity", "ease of trading", "Price and volume", "How easily you can buy or sell without moving the price. Thin trading means a worse price.", "A stock trading $50,000 a day is hard to sell quickly.", ["liquidity", "liquid", "illiquid", "dollar volume"]),
  e("dark-pool", "off-exchange trading", "Price and volume", "Trades done away from the public exchanges and reported afterwards.", "40% off-exchange: four in ten shares traded away from the exchanges.", ["dark pool", "dark-pool"]),
  e("drawdown", "worst run", "Price and volume", "The largest fall from a high point to a later low point.", "From $100 down to $70 is a 30% worst run.", ["drawdown"]),
  e("regime", "market backdrop", "Price and volume", "Whether the whole market is broadly rising, falling or jumpy right now.", "SPY below its 200-day average is a falling backdrop.", ["regime", "market regime"]),
  // Short selling
  e("short", "sold short", "Short selling", "Shares borrowed and sold by people betting the price will fall. They must buy them back later.", "165 million shares sold short: that many must be bought back some day.", ["short interest", "shorts", "shares short", "short selling"]),
  e("days-to-cover", "days to cover", "Short selling", "Days of normal trading it would take to buy back every share sold short.", "11.4 days: at the usual pace, buying them all back takes over two weeks.", []),
  e("squeeze", "short squeeze", "Short selling", "A fast rise forced by people who bet against a stock rushing to buy it back.", "A stock jumping 40% as short sellers buy back is a squeeze.", ["squeeze"]),
  e("reg-sho", "Reg SHO list", "Short selling", "An exchange's list of stocks where many short sales were not delivered on time.", "On the list for 5 days: delivery failures have lasted a week.", ["Reg SHO", "threshold list"]),
  e("short-float", "share of shares sold short", "Short selling", "The part of a company's tradable shares that is currently sold short.", "20%: one in five tradable shares has been sold short.", ["short % of shares", "% of float", "float"]),
  // Options
  e("option", "option", "Options", "A contract that gains or loses with a stock's price and runs out on a set date.", "One contract covers 100 shares.", ["options", "contract", "contracts"]),
  e("call", "call", "Options", "An option that gains if the stock rises.", "A $130 call pays off if the stock ends above $130.", ["calls"]),
  e("put", "put", "Options", "An option that gains if the stock falls. Often bought as insurance on shares.", "A $120 put pays off if the stock ends below $120.", ["puts"]),
  e("strike", "strike price", "Options", "The stock price an option is measured against.", "A $650 call has a strike of $650.", ["strike", "strikes"]),
  e("expiry", "expiry date", "Options", "The day an option runs out. After it, the contract is worth nothing or is settled.", "A Dec 18 call stops existing after Dec 18.", ["expiry", "expiration", "expires"]),
  e("premium", "money paid (premium)", "Options", "What the buyers of an option paid for it, in dollars.", "$8.7M premium: buyers paid about $8.7 million in all.", ["premium", "est. premium"]),
  e("open-interest", "contracts already open", "Options", "Option contracts that exist and have not been closed yet.", "Volume 164 times open interest suggests brand-new bets today.", ["open interest", "OI", "Vol / OI", "Vol/OI"], true),
  e("otm", "still needs a move (OTM)", "Options", "The stock has not reached the option's strike price, so the option pays nothing yet.", "A $130 call with the stock at $125 is 4% out of the money.", ["OTM", "ITM", "out of the money", "in the money"], true),
  e("iv", "expected swing (IV)", "Options", "How big a move option prices are bracing for. Higher means traders expect bigger swings.", "IV of 60% is bracing for much larger moves than IV of 20%.", ["IV", "implied volatility", "implied vol"], true),
  e("delta", "delta", "Options", "How much an option's price moves when the stock moves $1.", "Delta 0.5: the option gains about 50 cents when the stock gains $1.", ["gamma", "theta", "vega"]),
  e("print", "trade (print)", "Options", "One reported trade, with its size and price.", "A 5,000-contract print is a single trade of 5,000 contracts.", ["print", "prints", "sweep", "block"]),
  e("side-hint", "side (a guess)", "Options", "Whether a trade looks bought or sold, guessed from its price. It is a hint, not a fact.", "Asked $2.10, traded at $2.10: probably a buyer.", ["Bought (hint)", "Sold (hint)", "bought-side hint", "hint"]),
  // Bets and odds
  e("cents-price", "price in cents", "Bets and odds", "What one share of a bet costs. It pays $1 if right, so 42¢ is roughly 42 in 100.", "Pay 42¢, receive $1 if it happens: the market says about 42%.", ["¢", "Yes price", "No price"]),
  e("lock-in", "locks in", "Bets and odds", "Buying every outcome for less than the payout, so the gain does not depend on the result.", "Yes at 40¢ and No at 57¢ cost 97¢ and pay $1: 3¢ locked in.", ["lock in", "lock-in", "arbitrage"]),
  e("reference", "outside reference", "Bets and odds", "A chance worked out from a source other than the betting exchanges themselves.", "A weather model saying 70 in 100 is an outside reference for a bet priced at 55¢.", ["reference", "reference's range", "nowcast"]),
  e("vig", "bookmaker's cut", "Bets and odds", "The margin a bookmaker builds into its odds, which must be removed to see the real chance.", "Odds that add to 105% hold a 5% cut.", ["vig", "de-vig", "margin"]),
  e("settle", "settles", "Bets and odds", "How and when a bet is decided and paid, under the exchange's own rule.", "A bet that settles Dec 31 is decided and paid on Dec 31.", ["settlement", "settles on"]),
  // Companies and filings
  e("earnings", "earnings report", "Companies and filings", "A company's quarterly report of sales and profit. Prices often jump on the day.", "A stock moving 8% on its report day is common.", ["earnings", "EPS", "beat", "miss"]),
  e("guidance", "guidance", "Companies and filings", "A company's own forecast of its future sales or profit.", "Guidance raised from $10 billion to $11 billion: the company now expects to sell more.", []),
  e("dilution", "share dilution", "Companies and filings", "A company issuing new shares, which shrinks each existing share's slice of it.", "10% more shares: each old share now owns about 9% less.", ["dilution", "diluted", "share count"]),
  e("cash-burn", "cash burn", "Companies and filings", "How fast a company that loses money is spending its cash.", "$189M cash and $28M burned a quarter: about 7 quarters left.", ["burn", "cash runway"]),
  e("sec-filing", "SEC filing", "Companies and filings", "A report a company must file with the US markets regulator.", "An 8-K reports a major event within four business days.", ["8-K", "10-Q", "10-K", "S-3", "Form 4", "13F"]),
  e("insider", "insider", "Companies and filings", "A company's own officers and directors, who must report their trades in its shares.", "22 insider sales in 91 days were all reported on Form 4.", ["insiders", "insider buying"]),
  e("catalyst", "catalyst", "Companies and filings", "A dated event that can move a price: a report, a ruling, a trial result.", "An earnings report on Dec 17 is a catalyst.", ["catalysts"]),
  e("fomc", "Fed meeting", "Companies and filings", "The US central bank's meeting where it sets interest rates.", "The Jan 26 to 27 meeting ends with a rate decision.", ["FOMC", "Fed decision"]),
  // Crypto
  // Stage B (2026-12-13): words from the blocks other rounds landed (dividends, shortages, best bets, outside view)
  e("dividend-yield", "dividend yield", "Companies and filings", "A year of dividends as a share of today's price.", "$2 a year on a $50 share is a 4% yield.", ["trailing yield", "forward yield"]),
  e("ex-dividend", "ex-dividend day", "Companies and filings", "The first day a buyer of the share no longer gets the next dividend.", "Buy on or after the ex-day of Mar 14 and the March payment goes to the seller.", ["ex-day", "ex-dividend", "ex-date"]),
  e("payout-ratio", "payout ratio", "Companies and filings", "Dividends paid as a share of profit or of spare cash. Over 100% means paying out more than it earns.", "$3 of dividends on $4 of profit is a 75% payout ratio.", []),
  e("buyback", "buyback", "Companies and filings", "A company buying its own shares on the market. It is not income to a holder.", "A $1 billion buyback removes shares worth $1 billion from the market.", ["buybacks", "share repurchase"]),
  e("total-return", "total return", "Price and volume", "The price change plus the dividends, with each dividend put back into the stock.", "Price up 5% and dividends worth 3%: a total return of about 8%.", []),
  e("yield-trap", "yield trap", "Companies and filings", "A yield that looks high because the price fell or a payment will not repeat.", "A 12% yield after the price halved is often a trap.", []),
  e("tightness", "tightness score", "This site's words", "How short supply of a commodity reads today, from 0 to 100, where 50 is normal.", "A tightness of 72 reads tighter than usual; it is not a price forecast.", ["tightness"]),
  e("stocks-to-use", "stocks-to-use", "Price and volume", "How much of a crop or metal is in storage compared with how much is used in a year.", "Stocks-to-use of 10% means storage would last about five weeks.", ["stocks to use"]),
  e("outside-view", "outside view", "Bets and odds", "The chance that sources outside one exchange give the same question, such as the other exchange or a forecast.", "Outside view 61 in 100 against a price of 52 cents: 9 points apart.", ["outside sources"]),
  e("proxy", "proxy", "Bets and odds", "A different but related question, shown for comparison and never counted in the outside view.", "A party at 60 in 100 to win is a proxy for its candidate at 55 in 100.", ["proxies"]),
  e("funding", "funding rate", "Crypto", "A fee futures traders pay each other. High means many are betting on a rise.", "Funding of 0.05% every 8 hours is a crowded bet on a rise.", ["funding"]),
  e("perp", "perpetual future", "Crypto", "A crypto futures contract with no end date.", "A Bitcoin perpetual trades 24 hours a day and never expires.", ["perp", "perps", "perpetual"]),
  e("carry", "carry", "Crypto", "What it costs or pays to hold a position over time.", "Earning 4% a year for holding a futures spread is positive carry.", ["basis"]),
  // This site's words
  e("stored", "stored", "This site's words", "Saved by this site at an earlier time. It can be older than the live price.", "Stored 3 hours ago: the figure is from 3 hours back.", ["kept", "on record", "on file"]),
  e("written-down", "written down", "This site's words", "Recorded before the outcome was known, so it cannot be changed afterwards.", "Each day's top 10 are written down before they settle.", ["written"]),
  e("family", "kind of evidence", "This site's words", "One independent type of information about a stock, such as price, options or news.", "2 of 6 kinds active: two types show something unusual.", ["family", "families", "evidence families"]),
  e("engine", "engine", "This site's words", "One part of a model that looks for one kind of pattern.", "The swing model has 5 engines: trend, momentum, reversal, breakout, catalyst.", ["engines"]),
  e("window", "buying window", "This site's words", "A stretch of days after a tested signal fired. It is a description, not an instruction to buy.", "Open since Dec 11, about 4 weeks left.", ["window", "windows"]),
  e("lean", "lean", "This site's words", "Which way a reading tilts. A lean is weaker than a forecast and is not advice.", "4 of 6 readings pointing lower is a lean down.", ["leans", "our lean", "model leans"]),
  e("rule-in-out", "the rule holds / is out", "This site's words", "What the site's one tested monthly rule holds this month. Not a call for you.", "When the rule holds 2 of its 9 funds, those 2 read Rule: in.", ["Rule: in", "Rule: out"]),
];

const words = (s: string) => s.trim().split(/\s+/).filter(Boolean).length;
export const plainWordCount = (entry: GlossaryEntry): number => words(entry.plain);

const BY_ID = new Map(GLOSSARY.map((g) => [g.id, g]));
export const glossaryEntry = (id: string): GlossaryEntry | null => BY_ID.get(id) ?? null;

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
const pattern = (g: GlossaryEntry, w: string) => new RegExp(`(?<![A-Za-z0-9])${esc(w)}(?![A-Za-z0-9])`, g.exact && w === w.toUpperCase() ? "" : "i");

/** The entry a word or phrase belongs to, by term or alias. */
export function lookupTerm(word: string): GlossaryEntry | null {
  const w = word.trim();
  if (!w) return null;
  for (const g of GLOSSARY) for (const name of [g.term, ...g.aliases]) if (g.exact && name === name.toUpperCase() ? name === w : name.toLowerCase() === w.toLowerCase()) return g;
  return null;
}

/** Every glossary entry whose term or alias appears in the text, with the spelling found. */
export function termsIn(text: string): Array<{ id: string; found: string }> {
  const out: Array<{ id: string; found: string }> = [];
  for (const g of GLOSSARY) {
    const hit = [g.term, ...g.aliases].find((w) => pattern(g, w).test(text));
    if (hit) out.push({ id: g.id, found: hit });
  }
  return out;
}

/** The Glossary page's search: every word typed must appear in the term, an alias, the definition or the example. */
export function searchGlossary(query: string): GlossaryEntry[] {
  const q = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!q.length) return [...GLOSSARY];
  return GLOSSARY.filter((g) => { const hay = `${g.term} ${g.aliases.join(" ")} ${g.plain} ${g.example} ${g.group}`.toLowerCase(); return q.every((w) => hay.includes(w)); });
}

export const GLOSSARY_GROUPS: readonly GlossaryGroup[] = ["The basics", "Trust and testing", "Price and volume", "Short selling", "Options", "Bets and odds", "Companies and filings", "Crypto", "This site's words"];

/**
 * Spellings that are also ordinary words ("our calls", "put it", "the stop"). They are in the glossary and found by
 * lookup, but running text is never auto-linked on them: a wrong definition under a common word would mislead.
 */
export const AMBIGUOUS: ReadonlySet<string> = new Set(["call", "calls", "put", "puts", "stop", "target", "window", "windows", "written", "kept", "points", "index", "bid", "ask", "beat", "miss", "won", "margin", "basis", "burn", "contract", "contracts", "reference", "hint", "block", "sweep", "gap", "lean", "leans", "stored", "tested", "print", "prints", "shorts", "settled", "on record", "on file", "registered", "liquid", "option", "options", "futures", "volume", "family", "families", "engine", "engines", "strike", "strikes", "expires", "earnings", "session", "sessions", "delta", "volatile", "catalyst", "catalysts", "insider", "insiders", "funding", "momentum", "carry", "float", "graded", "tested", "in 100", "either way"]);

export type Segment = { text: string; id: string | null };

/**
 * A sentence cut into plain text and glossary terms, for <Terms>. Each entry is linked once (its first appearance),
 * longest spelling first, and never on an ambiguous everyday word unless `only` names the entry.
 */
export function segmentTerms(text: string, only?: readonly string[]): Segment[] {
  type Hit = { at: number; len: number; id: string };
  const hits: Hit[] = [];
  for (const g of GLOSSARY) {
    if (only && !only.includes(g.id)) continue;
    let best: Hit | null = null;
    for (const w of [g.term, ...g.aliases]) {
      if (!only && AMBIGUOUS.has(w.toLowerCase())) continue;
      const m = pattern(g, w).exec(text);
      if (m && (!best || m.index < best.at || (m.index === best.at && w.length > best.len))) best = { at: m.index, len: m[0].length, id: g.id };
    }
    if (best) hits.push(best);
  }
  hits.sort((a, b) => a.at - b.at || b.len - a.len);
  const out: Segment[] = [];
  let at = 0;
  for (const h of hits) {
    if (h.at < at) continue;
    if (h.at > at) out.push({ text: text.slice(at, h.at), id: null });
    out.push({ text: text.slice(h.at, h.at + h.len), id: h.id });
    at = h.at + h.len;
  }
  if (at < text.length) out.push({ text: text.slice(at), id: null });
  return out;
}
