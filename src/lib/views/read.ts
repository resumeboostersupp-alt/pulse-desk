// sent3: whose view a headline carries, which way, why, for how long and how sure (register
// 2026-12-31-sent3-who-says-what-and-why, "classes"; this is version 2, 2026-12-31-sent3-who-says-what-v2). Fixed word rules on the headline alone; no model, no request. Pure.
// Written on 900 labelled headlines; how often each class is right on others, read once, is in
// reader-results.ts, and only classes that passed there are shown or counted (part.ts).
//
// Order of the questions: is it a list; is the company speaking; who is named (a house, an investor, an official, an
// economist, "analysts"); does the outlet judge the asset itself; and only then direction, reason, span and how sure.
// Nothing found is "fact" or "none": the reader stays silent rather than guess.
import { ANALYST_FIRMS, analystActionOf } from "../sentiment-core/analyst-action.ts";
import { coinEntity, companyEntity, macroEntity, relevanceOf, type EntityProfile } from "../sentiment-core/relevance.ts";
import { tidy } from "../sentiment-core/text.ts";
import type { Direction, Reason, Span, Speaker, Sure, ViewRead } from "./types.ts";

export type ToRead = { title: string; symbol: string; name: string; cls: string; outlet: string; voice: string | null };
export const READER_VERSION = 2;
/** For the store's own filter (a POSIX pattern): a headline without one of these words holds no view the rules can find. */
export const NEEDS = "momentum|survive|protect|justify|dump|worst|squeeze|relief|recover|fair value|favorite|i.d |boast|worry|stall|giant|poised|primed|positioned|bargain|attractive|rated|overlook|oversold|overbought|overpriced|room to run|catalyst|news for|trouble|headwind|fading|narrower|vulnerable|gain|likes|love|favor|favour|eyes|fear|concern|steal|winner|unstoppable|optimis|pessimis|upbeat|wiped|red flag|warning|avoid|steer|stay away|don.t|deal|project|guid|raise|lower|analyst|grade|target|rat(ed|ing)|buy|sell|hold|perform|weight|bull|bear|should|could|may |might|will|why|predict|forecast|expect|outlook|say|said|see|warn|think|believe|strateg|econom|invest|fund|value|cheap|expens|bubble|risk|rall|crash|better|best|top|bet|hike|cut|worth|opportun|soar|upside|downside|stock|\\?";

const w = (s: string, flags = "i"): RegExp => new RegExp(`(?<![\\p{L}\\p{N}$])(?:${s})(?![\\p{L}\\p{N}])`, `${flags}u`);

// ------------------------------------------------------------------ what is set aside

const NOTHING: ViewRead = { holds: "fact", speaker: "unsure", name: null, direction: "none", reason: "none", span: "none", sure: "none", action: false };
/** "5 stocks to buy", "my top 3 coins": a list says nothing of one asset (register, "once", lists). */
const LIST = w("(?:\\d{1,2}|two|three|four|five|six|seven|eight|nine|ten) (?:[\\p{L}\\p{N}'&%$.+-]+ ){0,6}?(?:stocks|companies|coins|cryptos|cryptocurrencies|tokens|altcoins|etfs|funds|names|picks)|(?:best|top|these) (?:[\\p{L}'&-]+ ){0,3}(?:stocks|etfs|coins|cryptos|picks)");
const THREE_TICKERS = /\b[A-Z]{2,5}, [A-Z]{2,5}(?:,| and| &)/;
/** Pieces made from a form, a day's round-up, and "why did it move": they report, whatever words they use. */
const FORM = w("what(?:'s| is) going on with|(?:attracting|getting|drawing) (?:investor )?attention|(?:some |key )?facts to know|trending stock|than (?:the )?broader market|since last earnings|if you(?:'d)? invested|here'?s how (?:much|many)|option(?:s)? activity|(?:analyst|stock|research) (?:reports?|calls|blog)|stock market today|stocks? to watch|class action|deadline|law (?:firm|offices)|shareholder alert|investor alert|dividend report|week (?:in review|ahead)|crossed? (?:above|below)|inflows? detected|market (?:size|worth|report)|cagr");
/** "Why is X stock falling?": a report, unless the same line holds a judgement. */
const WHY_MOVE = w("why (?:is|are|did|was|were) (?:[\\p{L}\\p{N}'&.()-]+ ){1,6}(?:stocks?|shares?|down|up|falling|rising|soaring|surging|plunging|gaining|trading|moving|jump|drop|fall|rise)|why (?:[\\p{L}\\p{N}'&.()-]+ ){1,6}(?:stock|shares?) (?:is|are|was|just|fell|rose|jumped|soared|plunged|dropped|surged|tumbled)");

// ------------------------------------------------------------------ who speaks

/** Verbs in either case of their first letter: headlines write "Sees Gains", names keep theirs. */
const cap = (x: string): string => x.replace(/\b([a-z])/g, (c) => `[${c.toUpperCase()}${c}]`);
const ACT = "says?|said|sees?|warns?|warned|expects?|predicts?|predicted|forecasts?|thinks?|believes?|calls?|argues?|projects?|eyes|flags?|bets?|crowns?|sticks?|hints?|likes?|loves?|recommends?|urges?|cautions?|turns?|names?|picks?|backs?|favou?rs?|prefers?|is|are|remains?|stays?|buys?|sells?|is buying|dumps?|adds?|trims?";
const ANALYST_SAYS = w(`(?:analysts?|wall street(?: analysts?| pros?)?|strategists?|brokerages?|bulls|bears) (?:${ACT}|look|align|can't get enough)|fair value .{0,40}analysts?|analyst rankings|wall street's favou?rite|(?:analysts?|strategists?|wall street)(?:'s?)? (?:[\\p{L}]+ ){0,2}(?:targets?|forecasts?|consensus|ratings?|views?)|(?:according to|per|say|says|sees?|expects?) (?:[\\p{L}]+ ){0,2}(?:analysts?|strategists?|wall street)`);
const HOUSE = `(?:${ANALYST_FIRMS.source.replace(/^\\b\(\?:|\)\\b$/g, "")}|Bloomberg (?:Intelligence )?Analyst|Dan Ives|Tom Lee|Fundstrat|Standard Chartered|Bernstein|Zacks|Moody's|Fitch|S&P Global|Coinbase(?: Institutional)?|CryptoQuant|Glassnode|10x Research|Lyn Alden|Ed Yardeni|Yardeni|Mike Wilson|ING|Commerzbank|MUFG|Societe Generale|Saxo Bank|OCBC|Rabobank|TD Securities|Capital Economics)`;
const CAP = cap(ACT);
const HOUSE_SAYS = new RegExp(`(?<![\\p{L}\\p{N}])(?<!Benjamin )(${HOUSE})(?:'s?)?(?: (?:[Aa]nalysts?|[Ss]trategists?|[Ee]conomists?|[A-Z][a-z]+ [A-Z][a-z]+))?(?: [Jj]ust| [Aa]lso| [Nn]ow| [Ss]till)? (?:${CAP}|(?:\\d{4} )?(?:[Oo]utlook|[Ff]orecast|[Tt]arget|[Pp]rediction))(?![\\p{L}\\p{N}])|(?:${CAP}|[Pp]er|[Aa]ccording [Tt]o) (${HOUSE})(?![\\p{L}\\p{N}])|[,:] (${HOUSE}) (?:${CAP})`, "u");
const PEOPLE = "Warren Buffett|Buffett|Berkshire Hathaway|Berkshire|Cathie Wood|Ark Invest|Michael Burry|Burry|Bill Ackman|Ackman|Pershing Square|Stanley Druckenmiller|Druckenmiller|Ray Dalio|Dalio|Bridgewater|David Tepper|Tepper|Ken Griffin|Citadel|Coatue|Tiger Global|Peter Thiel|George Soros|Soros|Howard Marks|Jeremy Grantham|Paul Tudor Jones|Carl Icahn|Icahn|Dan Loeb|Third Point|David Einhorn|Einhorn|Jeffrey Gundlach|Gundlach|Mike Novogratz|Novogratz|Galaxy Digital|Michael Saylor|Saylor|Arthur Hayes|Benjamin Cowen|Peter Schiff|Schiff|BlackRock|Larry Fink|Fidelity|Vanguard|Bitwise|Grayscale|Pantera|VanEck|Elliott Management|Elliott|Peter Brandt|Robert Kiyosaki|Kiyosaki";
const FUND_SAYS = new RegExp(`(?<![\\p{L}\\p{N}])(${PEOPLE})(?:'s?)?(?: (?:[A-Z][a-z]+ [A-Z][a-z]+|CEO|CIO|[Jj]ust|[Nn]ow|[Aa]gain|[Aa]lso))? (${CAP}|${cap("bought|sold|loaded up on|keeps? buying")})(?![\\p{L}\\p{N}])`, "u");
const BUYS = /bought|buy|add|loaded/i, SELLS = /sold|sell|dump|trim/i;
const ECONOMIST_SAYS = w(`economists? (?:${ACT})|(?:say|says|according to|per) (?:[\\p{L}]+ ){0,2}economists?`);
const OFFICIAL_SAYS = new RegExp(`(?<![\\p{L}\\p{N}])(Powell|Warsh|Hassett|Bessent|Waller|Bowman|Miran|Goolsbee|Kashkari|Daly|Bostic|Logan|Hammack|Schmid|Musalem|Lagarde|Ueda|Trump|Fed Chair|Fed (?:[A-Z][a-z]+ )?(?:official|[A-Z][a-z]+)|ECB(?: [A-Z][a-z]+)?|IMF|IEA|EIA|OPEC\\+?|USDA|World Bank) (?:${cap("says?|said|sees?|warns?|expects?|forecasts?|predicts?|cuts?|raises?|lowers?")})(?![\\p{L}\\p{N}])`, "u");

// ------------------------------------------------------------------ which way

const ASK_BUY = w("should (?:you|investors|i|we) (?:still |now )?(?:buy|invest|own|add|load up|bet on)|(?:is|are) (?:it|now|this|the [\\p{L}]+|[\\p{L}\\p{N}'&.()-]+(?: [\\p{L}\\p{N}'&.()-]+){0,5}) (?:still |now |really |finally )?(?:the |a |an )?(?:good |great |smart |right |better |strong |best |screaming )?(?:time to |stock to |dip to )?(?:buy|bargain|buying opportunity)|time to buy|buy the dip|worth buying|a buy(?: now)?");
const GOOD = w("strong buy|no[- ]brainer|must[- ]own|screaming buy|table[- ]pounding|top (?:stock )?pick|(?:reasons?|smart|good|great|best|better) (?:stock )?(?:to )?(?:buy|own|load up on)|(?:i'm|i am|i'd) (?:still )?(?:buying|buy)|buying opportunity|bullish|bull case|bulls|upbeat|optimistic|upside|undervalued|(?:looks?|still|is|too|so|dirt) (?:still )?(?:cheap|attractive|underrated)|cheap (?:as|on|at|despite|after)|bargain|underrated|overlooked|oversold|room to run|(?:poised|positioned|primed) (?:to|for)|(?:set|ready) (?:to|for) (?:a )?(?:soar|surge|rise|climb|rally|double|jump|gain|outperform|rebound|recover|comeback|breakout)|(?:concerns?|fears?|worries) (?:are |is |look )?overstated|unstoppable|catalysts? (?:align|ahead)|gains ahead|(?:can|will|could) (?:[\\p{L}\\p{N}'&.()-]+ ){1,5}(?:hit|reach|reclaim|top|break) (?:a )?\\$[\\d,.]+|(?:sees?|eyes|expects?|predicts?|projects?|forecasts?) (?:[\\p{L}\\p{N}$%'.-]+ ){0,4}(?:gains?|upside|rally|rise|higher|growth|surge|rebound|recovery)|likes?|loves?|(?<!in )favou?rs?|favou?rite|opportunity at this price|price (?:at which )?i'd (?:pay|buy)|here's why you should buy|most valuable company|(?:could|can|will) (?:[\\p{L}\\p{N}'&.()-]+ ){1,4}become (?:a |the )?(?:giant|leader|winner|next)|fair value (?:edges|moves|rises|climbs|nudged|lifted|raised) ?(?:higher|up)?|moves up in analyst|bring relief|a recovery|(?:great|good) news for|eyes \\$[\\d,.]+|(?:could|may|might) be (?:a |an )?(?:steal|winner|bargain|buy)|better days|loaded up on|outperform|overweight|(?:could|can|may|might|will|should) (?:\\p{L}+ )?(?:soar|surge|rise|climb|rally|double|triple|quadruple|skyrocket|jump|gain|outperform|hit \\$[\\d,.]+|reach|top \\$[\\d,.]+|beat|explode|rebound|recover|be worth more|make you|go higher|move higher|keep (?:rising|climbing|winning))");
const BAD = w("(?:reasons?|time) to (?:sell|avoid)|strong sell|stay away|steer clear|sell now|don't buy|not (?:a |to )?buy|avoid|bearish|bear case|bears|pessimistic|downside|overvalued|overpriced|overbought|too (?:expensive|hot|rich)|(?:wouldn't|would not) buy|time to dump|(?:could|may|might) stall|worst (?:may|might) not be over|should worry|squeeze on|warning for|have to wait|aren't convinced|fair value (?:cut|lowered|trimmed|slips|edges lower|nudged lower)|as a risk|(?:in a |a )?bubble|warning signs?|warns?(?! against)|bad news for|red flags?|trouble|headwinds?|vulnerable|fading|narrower|wiped out|worst[- ]case|way lower|weak (?:\\p{L}+ )?returns|what could go wrong|hit (?:it|them) hard|even harder|can't count on|running out of|underperform|underweight|(?:sees?|expects?|predicts?|projects?|forecasts?) (?:[\\p{L}\\p{N}$%'.-]+ ){0,4}(?:losses|downside|drop|fall|lower|decline|slump|crash|correction)|(?:could|can|may|might|will|should) (?:\\p{L}+ )?(?:fall|drop|sink|plunge|tumble|crash|slide|decline|slump|underperform|lose|collapse|go lower|weaken|disappoint|get worse|hurt)");
const BOTH = w("(?:to|at|a|rated) hold|hold rating|neutral|equal[- ]weight|market perform|bulls? (?:and|vs\\.?|or) bears?|too late to buy|is it worth it|(?:a )?(?:\\p{L}+ )?or a (?:risk|trap|bubble)|vs\\.?|versus|case .{0,40}could change");
/** The question form of the stock-screen sites: "Can new drugs drive X's growth?". It leans to yes. */
const CAN_IT = w("(?:can|will|could) .{4,90}?(?:growth|returns?|revenues?|sales|profits?|margins?|gains?|momentum|recovery|valuation|rebound|comeback|upside|earnings)");
/** "Can it survive, protect its margins, justify its price?": the question itself doubts. */
const HARD = w("(?:can|will|could) .{3,60}?(?:survive|protect|justify|withstand|offset|take a hit|hurt|weigh on|derail)");
const FIRM = w("momentum|boasts?|solid|strong|optimistic|discount|still cheap|times (?:forward )?(?:earnings|sales)|near \\$[\\d,.]+|opportunity|here's why you should");

// ------------------------------------------------------------------ why, how long, how sure

const WHY: ReadonlyArray<readonly [Reason, RegExp]> = [
  ["chart", w("charts?|technicals?|support level|resistance|moving average|golden cross|death cross|breakout|elliott wave|head and shoulders|oversold|overbought")],
  ["war", w("tariffs?|trade (?:war|fight|deal|tensions?|talks)|war|sanctions?|geopolitic(?:s|al)|iran|russia|ukraine|middle east|hormuz|ceasefire|export (?:curbs?|controls?|ban)")],
  ["rules", w("lawsuits?|class action|court|judge|regulat(?:ion|ions|or|ors|ory)|antitrust|probe|sec|legal|ban|clarity act|crackdown")],
  ["rates", w("rate (?:cuts?|hikes?|path|outlook|decision)|interest rates?|fed|inflation|(?:bond|treasury) yields?|ecb|central banks?|boj|cpi|dovish|hawkish")],
  ["price", w("cheap|undervalued|overvalued|expensive|overpriced|(?<!trillion )valuation|fair value|bargain|discount|on sale|dip|pullback|sell-?off|off its high|times (?:forward )?(?:earnings|sales)|p/e|(?:multi-year|year|record|time|week) highs?|record high|(?:down|off) (?:by |over |nearly |about |more than )?\\d+(?:\\.\\d+)?%|\\d+(?:\\.\\d+)?% run|near \\$[\\d,.]+|at this price|price (?:at which )?i'd|too (?:high|far|late)")],
  ["deal", w("deals?|merger|acqui(?:re|res|red|sition)|takeover|buyout|partnership|contracts?|spin-?off")],
  ["costs", w("costs?|margins?|capex|expenses?|comes with a price|spending")],
  ["results", w("earnings (?:beat|miss|report)|results|q[1-4]|quarterly")],
  ["supply", w("supply|output|production|opec\\+?|shortage|deficit|glut|surplus|inventor(?:y|ies)|stockpiles?|harvest|crop|weather|drought|halving")],
  ["demand", w("demand|orders|consumers?|homeowners|customers|buyers|adoption|traffic|deliveries|bookings|reservations|subscribers?|users")],
  ["flows", w("etf (?:inflows?|outflows?|flows?)|inflows?|outflows?|buybacks?|insiders?|whales?|short (?:interest|squeeze)|positioning")],
  ["product", w("ai|artificial intelligence|chips?|drugs?|pill|trials?|launch(?:es)?|data centers?|robotaxis?|iphone|technology|gemini|platform|quantum|gpus?|pipeline|vaccine")],
  ["forecast", w("guidance|forecasts?|estimates|backlog")],
];
const LONG = w("20(?:29|[3-9]\\d)|(?:five|ten|10|5|20|three|3|several|\\d+) years|decades?|next decade|long[- ]term|long run|forever|retire(?:ment)?|lifetime|millionaires?|years to come|generational");
const MIDDLE = w("202[78]|(?:12|six|6|twelve)[- ]months?|next year|this year|year[- ]end|by (?:the )?end of|in the (?:new|coming) year|(?:first|second) half|a year|next (?:few )?(?:quarters?|months)");
const SHORT = w("today|tomorrow|this week|next week|this month|next month|days ahead|near[- ]term|short[- ]term|before (?:earnings|(?:jan|feb|mar|apr|may|jun|jul|aug|sept?|oct|nov|dec)[a-z.]* \\d+)|(?:january|february|march|april|june|july|august|september|october|november|december)(?: \\d+)?|santa claus|soon");
const MAY = w("may|might|could|can(?!'t)|possibl[ey]|potential(?:ly)?|if|perhaps");
const WILL = w("will|must|set to|going to|guaranteed|inevitable|no doubt|won't|certain(?:ly)?|bound to|unstoppable|no[- ]brainer");

function reasonOf(t: string): Reason | "none" {
  for (const [r, re] of WHY) if (re.test(t)) return r;
  return "none";
}
const spanOf = (t: string): Span => (/\b2027\b/.test(t) && !/\bthrough 2027\b/i.test(t) ? "middle" : LONG.test(t) ? "long" : MIDDLE.test(t) ? "middle" : SHORT.test(t) ? "short" : "none");
const sureOf = (t: string): Sure => (/\?/.test(t) || MAY.test(t) ? "may" : WILL.test(t) ? "will" : "none");

/** The way the words point; null when nothing leans. */
function leanOf(t: string, q: boolean): Direction | null {
  if (BOTH.test(t)) return "mixed";
  if (q && HARD.test(t)) return "down";
  const ask = ASK_BUY.test(t), good = GOOD.test(t), bad = BAD.test(t);
  if (good && bad) return "mixed";
  if (bad) return "down";
  // "Is X a buy?" alone is a neutral question: it leans only with a word that leans beside it.
  if (ask && !good) return FIRM.test(t) ? "up" : null;
  if (good) return "up";
  if (q && CAN_IT.test(t)) return "up";
  return null;
}

const entityOf = (h: ToRead): EntityProfile | null =>
  h.cls === "equity" ? companyEntity(h.symbol, h.name) : h.cls === "crypto" ? coinEntity(h.symbol.replace(/-USD$/, ""), h.name) : macroEntity(h.symbol);
const COMPANY_SAYS = w("(?:sees|expects|forecasts|projects|eyes|guides|says) .{0,60}?(?:demand|growth|revenue|profit|sales|margins?|earnings|costs?)|(?:raises|lifts|boosts|cuts|lowers|slashes|trims|reaffirms|reiterates|maintains) .{0,30}?(?:guidance|outlook|forecast|view)|profit warning");
const WORSE = w("cuts|lowers|slashes|trims|weak(?:er)?|slow(?:er|ing)?|lowered|lower|decline|drop|loss|warning|expense outlook|costs?");
const OPINION = w("prediction|opinion|here's why (?:i|you)|the bull case|the bear case");

/** One headline, one asset. The headline must be about the asset: the caller's own test is repeated here so that no path skips it. */
export function readView(h: ToRead): ViewRead {
  const t = tidy(h.title), fact = NOTHING;
  if (h.voice === "company" || h.voice === "promoter" || h.voice === "official") return fact;
  const e = entityOf(h);
  if (!e || relevanceOf(t, null, e).level !== "about") return { ...fact, holds: "other" };
  if (LIST.test(t) || (h.cls === "equity" && THREE_TICKERS.test(t))) return { ...fact, holds: "other" };
  if (FORM.test(t) || (WHY_MOVE.test(t) && !w("could|may|still|bullish|bearish|discount|top|should|i'm|i'd").test(t))) return fact;
  const q = /\?/.test(t), own = (name: string | null): boolean => name != null && relevanceOf(name, null, e).level !== "unrelated";
  const view = (speaker: Speaker | "unsure", name: string | null, direction: Direction, action = false): ViewRead => ({ holds: "view", speaker, name, direction, reason: reasonOf(t), span: spanOf(t), sure: sureOf(t), action });

  // A company whose name holds the asset's word ("Dollar General", "Southern Copper"): the piece is about that share.
  if (h.cls !== "equity" && h.cls !== "crypto" && (/\([A-Z]{1,5}\)/.test(t) || /\bstock\b/i.test(t.replace(/stock market/gi, "")))) return { ...fact, holds: "other" };
  // A bank or fund speaking of something else is not a view of its own share.
  const asHouse = new RegExp(`(?<![\\p{L}\\p{N}])(?:${HOUSE}|${PEOPLE}|Charles Schwab|Schwab)(?![\\p{L}\\p{N}])`, "gu");
  if (h.cls === "equity" && (t.match(asHouse) ?? []).some((x) => own(x)) && !new RegExp(`\\(${h.symbol.replace(/[^A-Z]/g, ".")}\\)`).test(t) && !/\b(?:stock|shares)\b/i.test(t) && !COMPANY_SAYS.test(t)) return { ...fact, holds: "other" };

  const act = analystActionOf(t);
  if (act && own(act.firm) && w("(?:up|down)graded").test(t)) return view("analyst", null, act.dir > 0 ? "up" : "down", true);
  if (act && !own(act.firm) && (act.firm || ANALYST_SAYS.test(t) || w("price target|rating").test(t))) return view("analyst", act.firm, act.dir > 0 ? "up" : act.dir < 0 ? "down" : "mixed", true);
  const lean = leanOf(t, q);
  // The company on its own prospects.
  if (h.cls === "equity" && !q && COMPANY_SAYS.test(t) && !HOUSE_SAYS.test(t) && !ANALYST_SAYS.test(t)) return view("company", null, WORSE.test(t) ? "down" : "up");
  const fund = FUND_SAYS.exec(t);
  const trade = fund ? (SELLS.test(fund[2]) ? "down" : BUYS.test(fund[2]) || /^\s*(?:just |again |now )?buying/i.test(t.slice(fund.index + fund[0].length)) ? "up" : null) : null;
  if (fund && !own(fund[1]) && (trade || lean)) return view("fund", fund[1], trade ?? lean!);
  const house = HOUSE_SAYS.exec(t), houseName = house ? (house[1] ?? house[2] ?? house[3]) : null;
  if (house && !own(houseName) && lean) return view(h.cls === "fx" || h.cls === "rates" ? "economist" : "analyst", houseName, lean);
  if (ANALYST_SAYS.test(t) && lean) return view("analyst", null, lean);
  if (ECONOMIST_SAYS.test(t) && lean) return view("economist", null, lean);
  const off = OFFICIAL_SAYS.exec(t);
  if (off && lean && h.cls !== "equity") return view("official", off[1], lean);
  // Somebody else is named as speaking: who it is cannot be told from the headline.
  if (lean && h.cls === "equity" && w("ceo|cfo|chief executive|executives?|management").test(t) && w(ACT).test(t)) return view("company", null, lean);
  if (lean && (w("says?|said|told|warns?").test(t) || /[Ww]hy (?:[A-Z][\w.'&]+ ){1,4}(?:[Ii]s|[Aa]re|[Rr]emains?|[Ss]tays?) (?:[Ss]till )?(?:[Bb]ullish|[Bb]earish)/.test(t))) return view("unsure", null, lean);
  if (lean) return view("journalist", null, lean);
  return OPINION.test(t) ? view("journalist", null, "none") : fact;
}
