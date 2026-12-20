// sentiment-core / outlets: WHO is speaking, and how much weight their word gets (sentiment3, 2026-12-12). Pure.
//
// Two questions about every stored headline, both answered from a fixed, checked-in table and never from lean:
//   VOICE   media      an outlet reporting or commenting on the asset
//           company    the company's own release (PR Newswire, GlobeNewswire, Business Wire, Accesswire): its own
//                      voice, shown under "the company itself", NEVER counted as media
//           promoter   a third party's paid release about the company: a law firm's "investor alert", a market-
//                      research vendor's report notice, an awards notice. Shown in the fold, counted nowhere
//           official   a regulator or agency whose act is the news (FDA, Justice, Federal Register, a central bank)
//           social     a social feed's own desk (never read; listed so a stray link is not counted as media)
//   TIER    1  wires, outlets with their own reporting desks and a corrections policy, the trade press of the subject
//           2  established outlets and specialist sites; aggregator desks that mix their own copy with syndication
//           3  everything else, and syndicated copy whose writer the feed does not name
//           0  not counted: stock-pick and content mills, templated screens, social desks, and every non-media voice
// The tiers follow src/lib/bet-media/quality.ts (SOURCE_TIERS, version 2) for every outlet both tables name;
// outlets.test.ts holds them to it. Finance-only outlets and the content markers of syndicated feeds are added here.
// OUTLET_VERSION names this table for any forward record that scores with it.
import { norm } from "./text.ts";

export const OUTLET_VERSION = 1;

export type Tier = 0 | 1 | 2 | 3;
export type Voice = "media" | "company" | "promoter" | "official" | "social";
export type OutletRule = { match: RegExp; name: string; tier: Tier; voice?: Voice; why: string };
export type OutletRead = {
  /** The outlet's name on the list, or null when it is not on it. */
  name: string | null;
  tier: Tier;
  voice: Voice;
  /** True for a regulator's or agency's own notice (the bet cards' "official"). */
  official: boolean;
  /** Outlets that share an owner or a template count as one voice for the per-outlet cap. */
  group: string;
  why: string;
};

/** Matched against "<outlet> <source id> <link host>", lower case; the first rule that matches decides. */
export const OUTLET_RULES: readonly OutletRule[] = [
  // ---- not media: a party's own release
  { match: /pr ?newswire|globenewswire|globe newswire|newswire\.ca|newswire-ca|cision canada|business ?wire|accesswire|access newswire|newsfile|einpresswire|companies' own newsrooms/, name: "press-release wire", tier: 0, voice: "company", why: "a party's own release, not reporting" },
  // ---- not counted: stock-pick and content mills, templated screens, social desks
  { match: /motley fool|fool\.com/, name: "The Motley Fool", tier: 0, why: "stock-pick pieces written to sell a service, not reporting" },
  { match: /24\/7 wall st|247wallst/, name: "24/7 Wall St.", tier: 0, why: "content mill: templated, search-driven articles" },
  { match: /stocktwits/, name: "StockTwits", tier: 0, voice: "social", why: "a social feed's own desk" },
  { match: /zacks|investorplace|insider ?monkey|simply ?wall|tipranks|tikr\.com|\btikr\b|seeking ?alpha|benzinga insights|marketbeat|trefis|moby\.co|stocknews|invezz|etf ?channel|dividend ?channel|stock ?options ?channel|bnk ?invest|market ?news ?video/, name: "stock-pick and templated-screen sites", tier: 0, why: "templated picks, re-hashed analyst notes or machine-written screens" },
  { match: /covers\.com|oddschecker|action ?network|sportsbettingdime|vegasinsider|oddsshark|pickswise|bettingpros|dimers|rotowire|sportsbook ?review|betting ?news|gambling\.com|oddstrader/, name: "betting-affiliate and tipster sites", tier: 0, why: "written to send readers to a sportsbook; picks, not reporting" },
  // ---- official: the body whose act is the news
  { match: /white house|whitehouse\.gov/, name: "The White House", tier: 1, voice: "official", why: "official: its own acts" },
  { match: /federal reserve|federalreserve\.gov|\bfomc\b|fed-press/, name: "Federal Reserve", tier: 1, voice: "official", why: "official: sets US policy rates" },
  { match: /justice department|justice\.gov|doj-press/, name: "Justice Department", tier: 1, voice: "official", why: "official: charges and pleas are its own acts" },
  { match: /\bfda\b|fda\.gov|fda-press|fda-medwatch/, name: "FDA", tier: 1, voice: "official", why: "official: approvals and safety notices are its own acts" },
  { match: /\bcftc\b|commodity futures trading|cftc\.gov|cftc-press/, name: "CFTC", tier: 1, voice: "official", why: "official: event-contract rules and enforcement are its own acts" },
  { match: /federal register|federalregister\.gov|federal-register/, name: "Federal Register", tier: 1, voice: "official", why: "official record of rules and orders" },
  { match: /european central bank|ecb-press|ecb\.europa\.eu/, name: "European Central Bank", tier: 1, voice: "official", why: "official: sets euro-area policy rates" },
  { match: /bank of england|bankofengland|boe-news/, name: "Bank of England", tier: 1, voice: "official", why: "official: sets UK policy rates" },
  // media6 (2026-12-14): central banks and a regulator whose feeds the news store reads (BIS and RBA from media5, BoJ, SNB
  // and the CFPB from media6). Before this they fell through to "not on the list" and counted as less-established media.
  { match: /bank for international settlements|bis-press|\bbis\.org\b/, name: "Bank for International Settlements", tier: 1, voice: "official", why: "official: the central banks' own bank" },
  { match: /reserve bank of australia|rba-media|rba\.gov\.au/, name: "Reserve Bank of Australia", tier: 1, voice: "official", why: "official: sets Australian policy rates" },
  { match: /bank of japan|boj-news|boj\.or\.jp/, name: "Bank of Japan", tier: 1, voice: "official", why: "official: sets Japanese policy rates" },
  { match: /swiss national bank|snb-press|snb\.ch/, name: "Swiss National Bank", tier: 1, voice: "official", why: "official: sets Swiss policy rates" },
  { match: /consumer financial protection|cfpb-news|consumerfinance\.gov/, name: "Consumer Financial Protection Bureau", tier: 1, voice: "official", why: "official: its rules and enforcement actions are its own acts" },
  // media7 (2026-12-20): the EU medicines agency and the four UK bodies read through GOV.UK.
  { match: /european medicines agency|ema-medicines|ema\.europa\.eu/, name: "European Medicines Agency", tier: 1, voice: "official", why: "official: its opinions on medicines are its own acts" },
  { match: /ukgov-regulators|competition and markets authority|medicines and healthcare products regulatory|serious fraud office|\bofgem\b/, name: "UK regulators (CMA, MHRA, SFO, Ofgem)", tier: 1, voice: "official", why: "official: merger rulings, approvals, recalls, charges and energy rules are their own acts" },
  { match: /\bnasa\b|nasa\.gov|nasa-releases/, name: "NASA", tier: 1, voice: "official", why: "official: awards and missions are its own acts" },
  { match: /department of war|war\.gov|war-contracts|defense\.gov/, name: "Department of War", tier: 1, voice: "official", why: "official: contract awards are its own acts" },
  { match: /\bbls\b|bureau of labor|\bbea\b|bureau of economic|weather service|\bnws\b|weather\.gov|\bsec\.gov\b|\beia\.gov\b|\busda\b/, name: "US statistical and other agencies", tier: 1, voice: "official", why: "official: publish the figures themselves" },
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
  { match: /s&p global|argus media|\bplatts\b|oilprice\.com|mining\.com|world-grain|agweb|farm progress|successful farming/, name: "commodity trade press", tier: 2, why: "specialist commodity press" },
  // ---- tier 2: established outlets and specialist sites
  { match: /the hill|thehill/, name: "The Hill", tier: 2, why: "established political outlet" },
  { match: /guardian|cbs news|abc news|nbc news|\bpbs\b|usa today|los angeles times|fox news|fox business|al jazeera|the economist|time magazine|\btime\b$|the atlantic|sky news|fortune|business insider|\binsider\b|marketwatch|barron|forbes|chicago tribune/, name: "established national outlets", tier: 2, why: "established national outlets" },
  { match: /yahoo finance|finance\.yahoo/, name: "Yahoo Finance", tier: 2, why: "established finance site; mixes its own desk with syndicated copy" },
  { match: /yahoo sports|sports\.yahoo/, name: "Yahoo Sports", tier: 2, why: "established sports site; mixes its own desk with team-site copy" },
  { match: /investor'?s business daily|investors\.com/, name: "Investor's Business Daily", tier: 2, why: "established markets paper" },
  { match: /thestreet/, name: "TheStreet", tier: 2, why: "established markets site" },
  { match: /rttnews|\brtt\b/, name: "RTTNews", tier: 2, why: "a markets wire: short factual items" },
  { match: /decrypt/, name: "Decrypt", tier: 2, why: "specialist crypto site" },
  { match: /alpaca-news/, name: "Licensed markets feed", tier: 2, why: "a licensed markets feed sourced from Benzinga" },
  { match: /benzinga/, name: "Benzinga", tier: 2, why: "specialist markets site; much of it templated, so the headline rules matter" },
  { match: /cbs sports|sky sports|espn|sports illustrated|bleacher/, name: "sports outlets", tier: 2, why: "established sports outlets" },
  { match: /livemint|times of india|economic times|hindustan times|nikkei|south china morning post|globe and mail|sydney morning herald/, name: "national papers abroad", tier: 2, why: "established national papers abroad" },
  { match: /techcrunch|the verge|ars technica|wired/, name: "technology press", tier: 2, why: "specialist technology sites" },
  { match: /barchart|investing\.com|kitco/, name: "markets data sites", tier: 3, why: "markets data sites with mixed, partly templated copy" },
];

/** A third party's paid release about a company: a law firm's investor alert, a market-size report, an awards notice. */
export const PROMOTER_TITLE =
  /\b(?:investor alert|shareholder alert|investor action|investor notice|investor deadline|deadline alert|class action|lead plaintiff|securities (?:fraud )?(?:lawsuit|litigation|investigation|claims)|investigation notice|shareholder investigation|investors? (?:with|who) (?:substantial )?losses|losses in excess of|encourages? investors|reminds? (?:investors|shareholders|purchasers)|urges? .{0,60}investors|notifies investors|contact (?:the )?(?:law )?firm)\b|\bmarket (?:size |share )?(?:to (?:reach|hit|grow|surpass)|forecast|report|worth)\b|\bmarket research\b/i;

/** Syndicated copy on an aggregator's feed carries its writer's mark in the text, not in the outlet field. */
const SYNDICATED: Array<{ re: RegExp; where: "title" | "snippet" | "both"; name: string; tier: Tier; why: string }> = [
  { re: /^key points/i, where: "snippet", name: "The Motley Fool", tier: 0, why: "stock-pick pieces written to sell a service, not reporting" },
  { re: /\bzacks\b/i, where: "both", name: "Zacks", tier: 0, why: "templated picks and rank notices" },
  { re: /\(rttnews\)/i, where: "snippet", name: "RTTNews", tier: 2, why: "a markets wire: short factual items" },
  { re: /\b(?:etf (?:in|out)flows?|(?:in|out)flows? detected|option activity|ex-dividend (?:date|reminder)|dow movers|s&p 500 movers|nasdaq 100 movers|daily dividend report|crosses (?:above|below)|oversold|overbought|analyst(?:s)? (?:target|forecast)s? (?:implies|of))\b/i, where: "title", name: "templated market screens", tier: 0, why: "machine-written screens, not reporting" },
  { re: /\bhere(?:'s| is) why .{2,60} is a (?:strong|top|great) (?:growth|value|momentum|dividend|income) stock\b|\(.{1,6}\) (?:is a trending stock|upgraded to (?:strong )?buy|outpaced the stock market|rises higher than market|stock (?:declines|drops|sinks|dips|moves) (?:while|despite|as) market|laps the stock market|down .{2,8} since last earnings|up .{2,8} since last earnings)\b|\b(?:stock declines while market improves|drops despite market gains|rises higher than market|outpaced the stock market today|since last earnings report)\b/i, where: "title", name: "Zacks", tier: 0, why: "templated picks and rank notices" },
];

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

/**
 * Which outlet this is, its tier and whose voice it is. `title` and `snippet` are optional: with them, a paid third-
 * party release is told from a company's own, and syndicated copy on an aggregator feed (Nasdaq.com) gets its
 * writer's tier.
 */
export function outletOf(outlet: string, sourceId: string, url: string, title = "", snippet = ""): OutletRead {
  const host = hostOf(url);
  // "CNBC on MSN" is CNBC's article re-hosted: the outlet named first is the one that reported it.
  const who = String(outlet ?? "").replace(/\s+on MSN$/i, "");
  const key = `${who} ${/^board:|^yahoo-company$|^news-board$|^supply-shock$|^google-news$/.test(sourceId) ? "" : sourceId} ${/msn\.com$|yahoo\.com$|google\.com$|bing\.com$/.test(host) ? "" : host}`.toLowerCase();
  const rule = OUTLET_RULES.find((r) => r.match.test(key));
  const base: OutletRead = rule
    ? { name: rule.name, tier: rule.tier, voice: rule.voice ?? "media", official: rule.voice === "official", group: rule.name, why: rule.why }
    : { name: null, tier: 3, voice: "media", official: false, group: norm(who) || host || "unknown", why: "not on the checked-in list of established sources" };
  if (base.voice === "company") {
    if (PROMOTER_TITLE.test(title)) return { ...base, name: "third-party release", voice: "promoter", group: "third-party release", why: "a third party's paid release about the company (a law firm's alert, a research vendor's notice), not the company and not reporting" };
    return base;
  }
  if (base.voice !== "media") return base;
  // An aggregator feed: the writer is named by a mark in the text.
  if (/nasdaq-ticker|nasdaq\.com/.test(key) || base.name === "Yahoo Finance" || base.name === null) {
    for (const s of SYNDICATED) {
      const hit = (s.where !== "snippet" && s.re.test(title)) || (s.where !== "title" && s.re.test(snippet.trim()));
      if (hit) return { name: s.name, tier: s.tier, voice: "media", official: false, group: s.name, why: s.why };
    }
    if (/nasdaq-ticker|nasdaq\.com/.test(key)) return { name: "Nasdaq.com (syndicated)", tier: 3, voice: "media", official: false, group: "Nasdaq.com (syndicated)", why: "syndicated copy; the feed does not name the writer" };
  }
  return base;
}

export const TIER_WORD: Record<Tier, string> = { 0: "not counted", 1: "top tier", 2: "established", 3: "less established" };
export const VOICE_WORD: Record<Voice, string> = { media: "media", company: "the company itself", promoter: "a third party's paid release", official: "official", social: "social feed" };
