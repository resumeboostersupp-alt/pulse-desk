// Is this a GOOD article to put on a bet? (betsmedia, owner 2026-12-08: "make sure they're good articles also".) Pure.
//
// Relevance (relevance.ts) says a headline is about the event. This file says whether it is worth showing:
//   1. THE SOURCE. A fixed, checked-in list of tiers (SOURCE_TIERS), each with its reason. The tiers are about how
//      reliably an outlet reports (its own desk, a corrections policy, an official body that settles the question),
//      never about political lean, and nothing here ranks by lean.
//        tier 1  wire services, outlets with their own reporting desks and a corrections policy, the trade press of
//                the subject, and OFFICIAL sources (the agency or body whose act settles the question);
//        tier 2  established national or regional outlets and specialist sites;
//        tier 3  everything else: shown only when nothing better exists, labelled "less established source".
//      EXCLUDED outright: stock-pick and content mills, betting-affiliate and tipster sites, press-release wires
//      presented as news, social-feed "news desks".
//   2. THE HEADLINE. Excluded: a headline that only restates the market's own price or odds, tipster copy ("best
//      bets", "picks and predictions"), filler ("how to watch", "fan discussion", "live updates"), listicles, service
//      or pick pieces ("is it a buy", "here's what it could mean for your ..."), and a bare question with no reported
//      fact ("Can X end the drought?"). A labelled opinion piece is kept only with its "opinion" label, last.
//   3. SUBSTANCE, from the headline only: which kind of dated fact it reports (an announcement, a result or figure, a
//      legal step, a poll or data release, a statement, talks or a deal). The card shows that as a short neutral clause
//      built from the tag, never a quotation.
// No article text is fetched or read. QUALITY_VERSION names these rules for the forward test.

/** Version 2 (betsmedia2, 2026-12-09): week-ahead and "stocks to watch" round-ups, "here's what I'm doing" pieces and a less established source's question headline are not shown (batch H of the labelled set). */
export const QUALITY_VERSION = 2;

export type Tier = 1 | 2 | 3;
export type SourceRule = { match: RegExp; name: string; tier: Tier | 0; official?: true; why: string };

/** Matched against "<outlet> <source id> <link host>", lower case; the first rule that matches decides. Tier 0 = excluded. */
export const SOURCE_TIERS: readonly SourceRule[] = [
  // ---- excluded outright
  { match: /motley fool|fool\.com/, name: "The Motley Fool", tier: 0, why: "stock-pick pieces written to sell a service, not reporting" },
  { match: /24\/7 wall st|247wallst/, name: "24/7 Wall St.", tier: 0, why: "content mill: templated, search-driven articles" },
  { match: /zacks|investorplace|insider ?monkey|simply ?wall|tipranks|tikr\.com|stocktwits|seeking ?alpha|benzinga insights/, name: "stock-pick and social-feed sites", tier: 0, why: "templated picks, re-hashed analyst notes or a social feed's desk" },
  { match: /covers\.com|oddschecker|action ?network|sportsbettingdime|vegasinsider|oddsshark|pickswise|bettingpros|dimers|rotowire|sportsbook ?review|betting ?news|gambling\.com|oddstrader/, name: "betting-affiliate and tipster sites", tier: 0, why: "written to send readers to a sportsbook; picks, not reporting" },
  { match: /pr ?newswire|globenewswire|business ?wire|accesswire|access newswire|\bpress\b.*release wire/, name: "press-release wires", tier: 0, why: "a party's own release, not reporting (official bodies that settle a question are listed separately)" },
  // ---- tier 1: official sources that settle questions
  { match: /white house|whitehouse\.gov/, name: "The White House", tier: 1, official: true, why: "official: appointments, signings, vetoes and orders are its own acts" },
  { match: /federal reserve|federalreserve\.gov|\bfomc\b/, name: "Federal Reserve", tier: 1, official: true, why: "official: sets the rate the Fed questions settle on" },
  { match: /justice department|justice\.gov|doj-press/, name: "Justice Department", tier: 1, official: true, why: "official: charges and pleas are its own acts" },
  { match: /\bfda\b|fda\.gov/, name: "FDA", tier: 1, official: true, why: "official: approvals are its own acts" },
  { match: /federal register|federalregister\.gov/, name: "Federal Register", tier: 1, official: true, why: "official record of rules and orders" },
  { match: /european central bank|ecb-press|ecb\.europa\.eu/, name: "European Central Bank", tier: 1, official: true, why: "official: sets the rate ECB questions settle on" },
  { match: /\bnasa\b|nasa\.gov/, name: "NASA", tier: 1, official: true, why: "official: launches and missions are its own acts" },
  { match: /\bbls\b|bureau of labor|\bbea\b|bureau of economic|weather service|\bnws\b|weather\.gov|\bsec\.gov\b/, name: "US statistical and weather agencies", tier: 1, official: true, why: "official: publish the figure the question settles on" },
  // ---- tier 1: wires and outlets with their own desks and a corrections policy
  { match: /associated press|\bap news\b|apnews/, name: "Associated Press", tier: 1, why: "wire service; published corrections policy" },
  { match: /reuters/, name: "Reuters", tier: 1, why: "wire service; published corrections policy" },
  { match: /bloomberg/, name: "Bloomberg", tier: 1, why: "own reporting desks; corrections policy" },
  { match: /wall street journal|wsj\.com|\bwsj\b/, name: "The Wall Street Journal", tier: 1, why: "own reporting desks; corrections policy" },
  { match: /new york times|nytimes/, name: "The New York Times", tier: 1, why: "own reporting desks; corrections policy" },
  { match: /washington post/, name: "The Washington Post", tier: 1, why: "own reporting desks; corrections policy" },
  { match: /\bbbc\b/, name: "BBC", tier: 1, why: "own reporting desks; editorial guidelines and corrections" },
  { match: /\bnpr\b/, name: "NPR", tier: 1, why: "own reporting desks; corrections policy" },
  { match: /politico/, name: "Politico", tier: 1, why: "own political desk; corrections policy" },
  { match: /axios/, name: "Axios", tier: 1, why: "own reporting desks; corrections policy" },
  { match: /financial times|\bft\.com\b/, name: "Financial Times", tier: 1, why: "own reporting desks; corrections policy" },
  { match: /cnbctv18/, name: "CNBC-TV18", tier: 2, why: "established national business channel (India)" },
  { match: /\bcnbc\b/, name: "CNBC", tier: 1, why: "own business desk; corrections policy" },
  // ---- tier 1: trade press of a subject
  { match: /coindesk/, name: "CoinDesk", tier: 1, why: "crypto trade press with its own desk and an ethics and corrections policy" },
  { match: /the ?block\b|theblock/, name: "The Block", tier: 1, why: "crypto trade press with its own desk" },
  { match: /variety/, name: "Variety", tier: 1, why: "entertainment trade press with its own desk" },
  { match: /deadline/, name: "Deadline", tier: 1, why: "entertainment trade press with its own desk" },
  { match: /hollywood reporter|\bthr\b/, name: "The Hollywood Reporter", tier: 1, why: "entertainment trade press with its own desk" },
  { match: /the athletic/, name: "The Athletic", tier: 1, why: "sports desk of The New York Times" },
  // ---- tier 2: established national or regional outlets and specialist sites
  { match: /the hill|thehill/, name: "The Hill", tier: 2, why: "established political outlet" },
  { match: /guardian|cbs news|abc news|nbc news|\bpbs\b|usa today|los angeles times|fox news|al jazeera|the economist|time magazine|\btime\b$|the atlantic|sky news|fortune|business insider|marketwatch|barron/, name: "national outlets", tier: 2, why: "established national outlets" },
  { match: /yahoo finance|finance\.yahoo/, name: "Yahoo Finance", tier: 2, why: "established finance site; mixes its own desk with syndicated copy" },
  { match: /yahoo sports|sports\.yahoo/, name: "Yahoo Sports", tier: 2, why: "established sports site; mixes its own desk with team-site copy" },
  { match: /investor'?s business daily|investors\.com/, name: "Investor's Business Daily", tier: 2, why: "established markets paper" },
  { match: /decrypt/, name: "Decrypt", tier: 2, why: "specialist crypto site" },
  { match: /alpaca-news/, name: "Licensed markets feed", tier: 2, why: "a licensed markets feed sourced from Benzinga: matched and counted for research, never shown" },
  { match: /benzinga/, name: "Benzinga", tier: 2, why: "specialist markets site; much of it templated, so the headline rules matter" },
  { match: /cbs sports|sky sports|espn|sports illustrated|bleacher/, name: "sports outlets", tier: 2, why: "established sports outlets" },
  { match: /livemint|times of india|economic times|hindustan times|nikkei|south china morning post|globe and mail|sydney morning herald/, name: "national papers abroad", tier: 2, why: "established national papers" },
  { match: /techcrunch|the verge|ars technica|wired/, name: "technology press", tier: 2, why: "specialist technology sites" },
  // media1 (2026-12-21): the three politics feeds added to the event cards (two wait for the owner).
  { match: /pew research|pewresearch/, name: "Pew Research Center", tier: 2, why: "nonpartisan research centre; publishes its survey methods with each report" },
  { match: /ballotpedia/, name: "Ballotpedia News", tier: 2, why: "nonpartisan elections and ballot-measure desk" },
  { match: /emerson college polling|emersoncollegepolling/, name: "Emerson College Polling", tier: 2, why: "a pollster's own release: its own figures, with toplines and crosstabs published" },
];

export type SourceRead = { tier: Tier | 0; name: string | null; official: boolean; why: string };

/** The tier of an article's source, from the outlet's name, the reader it came through and the link's host. */
export function sourceOf(outlet: string, sourceId: string, url: string): SourceRead {
  let host = "";
  try {
    host = new URL(url).hostname.replace(/^www\./, "");
  } catch {
    /* no host */
  }
  // "CNBC on MSN" is CNBC's article re-hosted: the outlet named first is the one that reported it.
  const who = String(outlet ?? "").replace(/\s+on MSN$/i, "");
  // A re-host names the outlet, not the host; a feed read names both, and they agree.
  const key = `${who} ${/^board:|^yahoo-company$/.test(sourceId) ? "" : sourceId} ${/msn\.com$|yahoo\.com$|google\.com$|bing\.com$/.test(host) ? "" : host}`.toLowerCase();
  const rule = SOURCE_TIERS.find((r) => r.match.test(key));
  if (rule) return { tier: rule.tier, name: rule.name, official: rule.official === true, why: rule.why };
  return { tier: 3, name: null, official: false, why: "not on the checked-in list of established sources" };
}

export type FactKind = "announcement" | "figure" | "legal" | "data" | "statement" | "talks";
const FACTS: Array<[FactKind, RegExp, string]> = [
  ["legal", /\b(charged|charges|indict\w+|sues?|sued|ruling|court|convict\w+|sentenc\w+|subpoena\w*|lawsuit|settle[sd]?|trial|verdict|arrest\w*|pleads?|guilty)\b/i, "reports a legal step"],
  ["announcement", /\b(announc\w+|names?|named|launch\w*|unveil\w*|signs?|signed|approv\w+|confirms?|confirmed|declares?|says (?:she|he|they) will|to step down|steps? down|resign\w*|fires?|fired|appoints?|endorses?|files?|filed|calls? off|opts for|bans?|restricts?|introduc\w+|releases?|issues?|finaliz\w+|exits?|raises? \$|becomes?)\b/i, "reports an announcement"],
  ["data", /\b(polls?|survey\w*|reports?|data|figures|minutes|statement|study|estimates?|forecasts?)\b/i, "reports a poll, survey or data release"],
  ["figure", /\b(wins?|won|beats?|defeats?|loses|lost|hikes?|cuts?|raises?|falls?|fell|drops?|slides?|rises?|rose|surges?|jumps?|hits?|record|lows?|highs?|holding|holds?|extends?|rebounds?|gains?|tops?)\b/i, "reports a result or a figure"],
  ["talks", /\b(talks|search|interview\w*|conversation|bid|deal|agreement|merger|stake|votes?|voted|debated?|runoff|field)\b/i, "reports talks, a bid or a deal"],
  ["statement", /\b(says?|said|warns?|predicts?|tells?|told|shoots? down|shuts? down|denies|vows?|demands?|urges?|slams?|calls? for|eyes|weighs?|plans?|backs?|sees|expected|likely)\b/i, "reports a statement"],
];

const PRICE_RESTATING = /\b(odds|polymarket|kalshi|prediction markets?|betting markets?|bettors|bets? (?:are|is) (?:high|on)|traders? (?:bet|price in|are pricing)|priced in|implied probability)\b/i;
const TIPSTER = /\b(best bets?|picks?(?: and| &|,) predictions?|predictions? edition|parlays?|prop bets?|promo codes?|bonus codes?|sportsbooks?|odds, picks|expert picks|betting (?:tips|preview|guide|lines?)|against the spread)\b/i;
const FILLER = /\b(how to watch|fan discussion|open thread|game thread|live updates?|live blog|watch live|what to know|everything you need to know|things to know|takeaways|most traded|year in review|quiz|stocks to watch|week ahead|what to watch|things to watch)\b|\bdiscussion:|^photos?:|^gallery:|^podcast:|\bpodcast\b/i;
const LISTICLE = /^\d+ (?:things|ways|reasons|stocks|takeaways|best|top|questions|numbers|charts)\b|^top \d+\b/i;
const SERVICE = /\b(is .{2,40} a buy|should you buy|why you should buy|time to buy|here'?s why|my (?:honest )?take|what (?:it|this) (?:could|might|may) mean for your|what to expect|what does it mean for|could cost you|here'?s what i'?m doing|what i'?m doing with|could be (?:terrible|great|good|bad|big|huge) news)\b/i;
const FORECAST = /\bcould (?:swing|soar|crash|plunge|surge|double|triple|skyrocket|explode|hit|reach|fall|drop|rise|jump)\b/i;
const RESEARCH_RELEASE = /\bmarket (?:forecast|size|report|outlook|share)\b[^.]*\b(?:to (?:grow|reach|hit)|cagr|by 20\d\d)\b|\bcagr\b|\bprofiling\b/i;
const FORECAST_Q = /\bto (?:crash|soar|surge|plunge|skyrocket|explode|collapse)\b[^?]*\?/i;
const COLOUR = /\b(girlfriend|boyfriend|wife|husband|swoons?|outfit|dating|goes viral|fans react|reacts? to|net worth)\b/i;
const OPINION = /^(?:opinion|op-ed|editorial|column|commentary)\s*[:|]|\|\s*opinion\s*$|\(opinion\)/i;

export type QualityRead = {
  /** May this article be shown on a card at all? */
  show: boolean;
  tier: Tier | 0;
  official: boolean;
  /** "opinion" when the headline labels itself one; such a piece is shown last and only with the label. */
  label: "opinion" | "less established source" | null;
  fact: FactKind | null;
  /** The short neutral clause for the card, from the tag ("reports an announcement"). */
  clause: string | null;
  /** Why it is not shown, in plain words; null when it is. */
  why: string | null;
};

/** The quality reading of one article, from its headline and source only. */
export function qualityOf(headline: string, outlet: string, sourceId: string, url: string): QualityRead {
  const src = sourceOf(outlet, sourceId, url);
  const h = String(headline ?? "").replace(/[‘’]/g, "'");
  const fact = FACTS.find(([, re]) => re.test(h));
  const base = { tier: src.tier, official: src.official, fact: fact?.[0] ?? null, clause: fact?.[2] ?? null };
  const no = (why: string): QualityRead => ({ ...base, show: false, label: null, why });
  if (src.tier === 0) return no(`${src.name ?? "this source"}: ${src.why}`);
  if (!src.official) {
    if (PRICE_RESTATING.test(h)) return no("the headline restates the market's own odds or bets");
    if (TIPSTER.test(h)) return no("betting-tip copy");
    // A live page whose headline states a figure ("holding near $47,000") is a report; one that only promises updates is not.
    if (FILLER.test(h) && !(/\blive updates?\b/i.test(h) && /[$€£]\s?\d|\d%/.test(h) && !/\b(score|highlights)\b/i.test(h))) return no("filler, not a report");
    if (COLOUR.test(h)) return no("colour about a person, not a report on the question");
    if (LISTICLE.test(h)) return no("a list piece");
    if (SERVICE.test(h)) return no("a service or stock-pick piece, not a report");
    if (FORECAST_Q.test(h)) return no("a forecast put as a question");
    if (FORECAST.test(h)) return no("a forecast of a move, not a report");
    if (RESEARCH_RELEASE.test(h)) return no("a market-research release");
    if (/\?\s*$/.test(h.trim()) && (!fact || fact[0] === "statement" || /^(?:can|could|will|would|should|is|are|does|do|did|what|why|how|who|when|where)\b/i.test(h.trim()))) return no("a question with no reported fact");
    // A less established source asking a question is a teaser, whatever follows the comma.
    if (src.tier === 3 && /\?\s*$/.test(h.trim())) return no("a question headline from a less established source");
    // Shouting capitals are how releases and promotions are written.
    if (h.length > 30 && h === h.toUpperCase()) return no("written like a release");
  }
  if (OPINION.test(h)) return { ...base, show: true, label: "opinion", why: null };
  return { ...base, show: true, label: src.tier === 3 ? "less established source" : null, why: null };
}

export const TIER_WORD: Record<Tier, string> = { 1: "Tier 1", 2: "Tier 2", 3: "Tier 3" };
export const tierTitle = (tier: Tier, official: boolean) => (official ? "Official source: the body whose act the question turns on" : tier === 1 ? "Tier 1: a wire service, an outlet with its own reporting desk and corrections policy, or the trade press of this subject" : tier === 2 ? "Tier 2: an established national, regional or specialist outlet" : "Tier 3: a less established source, shown because nothing better was found");
