// The news pipeline (media round 2, 2026-12-07): free press-release, regulator, markets and crypto feeds read into one
// normalised store, tagged with tickers and coins, grouped when the same story is printed by several sources, and
// sorted into event kinds by fixed rules. Pure: no network and no database here (news-pipeline.server.ts reads, stores
// and serves). news-pipeline.test.ts pins every parser to a saved copy of each feed.
//
// SOURCES (every one live-checked once from the build machine on 2026-12-07, robots.txt read; see NEWS_SOURCES and the
// refusals in NEWS_REFUSED). One reader per host: each source names its host, a run asks a host at most once, and a
// refusal (403, 418, 429, 451, or a web page where a feed was expected) pauses that host until a person clears it.
// Headlines, links and at most 300 characters of each item's own summary are kept; no article page is ever fetched.
//
// TAGS. high: the release itself names the listing ("(NASDAQ: ABC)", "(NYSE: ABC)", a cashtag, GlobeNewswire's stock
// categories, Benzinga's ticker links, Nasdaq's ticker list when it names five or fewer). medium: the exact company
// name from the site's listing files (the $1B+ universe and the $100M+ cheap list), case kept, never a fuzzy guess; a
// one-word name counts only with its corporate suffix ("Target Corporation") or when the word cannot be an ordinary
// English word (internal capitals, as in "PayPal"). Coins: their names or tickers, the short or ambiguous ones only in
// the crypto lane or as a cashtag.
//
// EVENT KINDS are fixed word rules (EVENT_RULES) on the headline and summary. They are labels for reading. Nothing here
// scores an item, and nothing in this file is a forecast: whether three of the kinds are followed by different returns
// is the forward record 2026-12-07-news-press-events-forward (written before outcomes, judged later).

export type NewsLane = "press" | "regulator" | "markets" | "crypto";
export const LANE_WORD: Record<NewsLane, string> = {
  press: "Press releases",
  regulator: "Regulators and government",
  markets: "Markets news",
  crypto: "Crypto news",
};

export type EventKind = "earnings" | "guidance" | "contract" | "fda" | "mna" | "offering" | "buyback" | "legal" | "exec" | "partnership" | "launch" | "rating";
export const EVENT_WORD: Record<EventKind, string> = {
  earnings: "Earnings",
  guidance: "Guidance",
  contract: "Contract / award",
  fda: "FDA",
  mna: "M&A",
  offering: "Offering / dilution",
  buyback: "Buyback",
  legal: "Lawsuit / investigation",
  exec: "Executive change",
  partnership: "Partnership",
  launch: "Product launch",
  rating: "Rating change",
};
export const EVENT_KINDS = Object.keys(EVENT_WORD) as EventKind[];

export type SourceFormat = "rss" | "fedreg";
export type NewsSource = {
  id: string;
  name: string;
  host: string;
  /** The feed's address. `{symbol}` is filled per read for a per-ticker feed. */
  url: string;
  lane: NewsLane;
  format: SourceFormat;
  /** Least minutes between two reads of this feed (each host's own crawl delay is far shorter than a collector run). */
  everyMin: number;
  /** Sectors every item from this source belongs to (the listing files' sector words). */
  sectors?: string[];
  /** Kinds every item from this source carries (the Department of War's daily contracts list is always "contract"). */
  kinds?: EventKind[];
  /** Kinds never given to this source's items (a Justice Department case is not a company contract or launch). */
  drop?: EventKind[];
  /** One ticker per read, rotated through the site's lists. */
  perTicker?: true;
  /** What robots.txt and the terms said when the source was added. */
  terms: string;
  /** The CONNECTIONS id (connections.ts) for this source. */
  connection: string;
  /** Hours without a successful read before the source watch calls it stale. */
  maxAgeHours: number;
};

const ROBOTS_OK = "robots.txt allows the feed path";
const TERMS_PAGE_REFUSED = "the terms page refused this machine (403/429), so the terms are unverified; the feed itself is offered publicly";

export const NEWS_SOURCES: readonly NewsSource[] = [
  // ------------------------------------------------------------ press releases (primary sources)
  { id: "globenewswire", name: "GlobeNewswire (public companies)", host: "www.globenewswire.com", url: "https://www.globenewswire.com/RssFeed/orgclass/1/feedTitle/GlobeNewswire%20-%20News%20about%20Public%20Companies", lane: "press", format: "rss", everyMin: 10, terms: `${ROBOTS_OK}; ${TERMS_PAGE_REFUSED}. Issuer releases meant for wide distribution.`, connection: "globenewswire", maxAgeHours: 48 },
  { id: "prnewswire", name: "PR Newswire (all releases)", host: "www.prnewswire.com", url: "https://www.prnewswire.com/rss/news-releases-list.rss", lane: "press", format: "rss", everyMin: 10, terms: `${ROBOTS_OK}; PR Newswire publishes its RSS feeds for readers and aggregators (its RSS page).`, connection: "prnewswire", maxAgeHours: 48 },
  // media7 (2026-12-20, research/media7-sources.md): Cision's Canadian wire, the same company and RSS offer as PR Newswire
  // above (a different host, so its own reader): Canadian issuers, many also listed in New York ("(NYSE: MKL)").
  { id: "newswire-ca", name: "Cision Canada newswire (all releases)", host: "www.newswire.ca", url: "https://www.newswire.ca/rss/news-releases-list.rss", lane: "press", format: "rss", everyMin: 15, terms: `${ROBOTS_OK} (it disallows only /search/); Cision's RSS page offers its feeds to readers and aggregators, and newswire.ca links Cision's PR Newswire terms of use.`, connection: "newswire-ca", maxAgeHours: 48 },
  // ------------------------------------------------------------ regulators and government (public domain)
  { id: "fda-press", name: "FDA press announcements", host: "www.fda.gov", url: "https://www.fda.gov/about-fda/contact-fda/stay-informed/rss-feeds/press-releases/rss.xml", lane: "regulator", format: "rss", everyMin: 60, sectors: ["Health Care"], kinds: ["fda"], terms: `${ROBOTS_OK} (crawl delay 30 s: one FDA feed per run); US government work.`, connection: "fda-rss", maxAgeHours: 168 },
  { id: "fda-medwatch", name: "FDA MedWatch safety alerts", host: "www.fda.gov", url: "https://www.fda.gov/about-fda/contact-fda/stay-informed/rss-feeds/medwatch/rss.xml", lane: "regulator", format: "rss", everyMin: 120, sectors: ["Health Care"], kinds: ["fda"], terms: `${ROBOTS_OK} (crawl delay 30 s: one FDA feed per run); US government work.`, connection: "fda-rss", maxAgeHours: 336 },
  { id: "doj-press", name: "Justice Department press releases", host: "www.justice.gov", url: "https://www.justice.gov/news/rss?type=press_release&m=1", lane: "regulator", format: "rss", everyMin: 60, kinds: ["legal"], drop: ["contract", "launch", "guidance", "earnings", "mna"], terms: `${ROBOTS_OK} (crawl delay 10 s); US government work.`, connection: "doj-rss", maxAgeHours: 96 },
  { id: "war-contracts", name: "Department of War daily contracts (formerly defense.gov)", host: "www.war.gov", url: "https://www.war.gov/DesktopModules/ArticleCS/RSS.ashx?ContentType=400&Site=945&max=10", lane: "regulator", format: "rss", everyMin: 180, sectors: ["Industrials"], kinds: ["contract"], terms: `${ROBOTS_OK}; US government work. Only the daily list's headline and link: the article page refused this machine (403) on 2026-12-07, so the companies in it are not read.`, connection: "war-contracts", maxAgeHours: 120 },
  { id: "nasa-releases", name: "NASA news releases", host: "www.nasa.gov", url: "https://www.nasa.gov/news-release/feed/", lane: "regulator", format: "rss", everyMin: 180, sectors: ["Industrials"], terms: `${ROBOTS_OK}; NASA material is generally not copyrighted.`, connection: "nasa-rss", maxAgeHours: 168 },
  { id: "federal-register", name: "Federal Register (rules and notices naming companies)", host: "www.federalregister.gov", url: "https://www.federalregister.gov/api/v1/documents.json?per_page=100&order=newest&fields%5B%5D=title&fields%5B%5D=type&fields%5B%5D=abstract&fields%5B%5D=html_url&fields%5B%5D=publication_date&fields%5B%5D=agencies&fields%5B%5D=document_number", lane: "regulator", format: "fedreg", everyMin: 120, terms: `${ROBOTS_OK}; the public, keyless API of the Office of the Federal Register. Its site showed a bot check to a builder's machine, and the source survey marked it not to be used.`, connection: "federal-register", maxAgeHours: 96 },
  { id: "ecb-press", name: "European Central Bank press", host: "www.ecb.europa.eu", url: "https://www.ecb.europa.eu/rss/press.html", lane: "regulator", format: "rss", everyMin: 180, terms: `${ROBOTS_OK} (crawl delay 5 s); the ECB's own RSS, reuse with source named.`, connection: "ecb-press", maxAgeHours: 240 },
  // media5 (2026-12-14, research/media5-sources.md): two more central-bank press feeds, robots.txt and terms read.
  { id: "bis-press", name: "Bank for International Settlements press releases", host: "www.bis.org", url: "https://www.bis.org/doclist/all_pressrels.rss", lane: "regulator", format: "rss", everyMin: 240, terms: `${ROBOTS_OK}; the BIS terms let users download, display and redistribute BIS material for non-commercial purposes (this site is personal and non-commercial), the BIS named as source.`, connection: "bis-press", maxAgeHours: 336 },
  { id: "rba-media", name: "Reserve Bank of Australia media releases", host: "www.rba.gov.au", url: "https://www.rba.gov.au/rss/rss-cb-media-releases.xml", lane: "regulator", format: "rss", everyMin: 240, terms: `${ROBOTS_OK}; RBA material is licensed CC BY 4.0, the RBA named as source.`, connection: "rba-media", maxAgeHours: 336 },
  // media6 (2026-12-14): two more central banks (the yen and franc pages) and the US consumer-finance regulator (banks,
  // card issuers, lenders and fintechs it names). Checked one request at a time: robots.txt, the feed, the terms.
  { id: "boj-news", name: "Bank of Japan: what's new", host: "www.boj.or.jp", url: "https://www.boj.or.jp/en/rss/whatsnew.xml", lane: "regulator", format: "rss", everyMin: 240, terms: "robots.txt answered 404 (no rules); the Bank of Japan's copyright page lets its information be copied or reproduced with the Bank named as source, except for commercial purposes (this site is personal and non-commercial).", connection: "boj-news", maxAgeHours: 336 },
  { id: "snb-press", name: "Swiss National Bank press releases", host: "www.snb.ch", url: "https://www.snb.ch/public/rss/en/pressrel", lane: "regulator", format: "rss", everyMin: 240, terms: "robots.txt has no rules for any agent; the SNB's copyright page lets its information be saved, transmitted or used for non-commercial purposes with the source named.", connection: "snb-press", maxAgeHours: 336 },
  { id: "cfpb-news", name: "Consumer Financial Protection Bureau newsroom", host: "www.consumerfinance.gov", url: "https://www.consumerfinance.gov/about-us/newsroom/feed/", lane: "regulator", format: "rss", everyMin: 180, sectors: ["Finance"], terms: `${ROBOTS_OK}; US government work.`, connection: "cfpb-news", maxAgeHours: 336 },
  // media7 (2026-12-20): two more regulators, each checked one request at a time (robots.txt, the feed, the terms). The
  // EU medicines agency's opinions on new medicines, and one GOV.UK feed for four UK bodies whose acts name companies:
  // the Competition and Markets Authority (mergers, cartels, big tech), the medicines regulator (approvals and recalls),
  // the Serious Fraud Office and the energy regulator Ofgem.
  { id: "ema-medicines", name: "European Medicines Agency: new medicines and opinions", host: "www.ema.europa.eu", url: "https://www.ema.europa.eu/en/new-human-medicine-new.xml", lane: "regulator", format: "rss", everyMin: 360, sectors: ["Health Care"], terms: `${ROBOTS_OK}; EMA's legal notice lets its pages be reproduced for non-commercial and commercial purposes with EMA named as the source.`, connection: "ema-medicines", maxAgeHours: 336 },
  { id: "ukgov-regulators", name: "UK regulators on GOV.UK (CMA, MHRA, Serious Fraud Office, Ofgem)", host: "www.gov.uk", url: "https://www.gov.uk/search/news-and-communications.atom?organisations%5B%5D=competition-and-markets-authority&organisations%5B%5D=medicines-and-healthcare-products-regulatory-agency&organisations%5B%5D=serious-fraud-office&organisations%5B%5D=ofgem", lane: "regulator", format: "rss", everyMin: 180, terms: `${ROBOTS_OK} (it disallows only /search/all and print pages); GOV.UK content is Crown copyright under the Open Government Licence, the source named.`, connection: "ukgov-regulators", maxAgeHours: 168 },
  // ------------------------------------------------------------ markets news
  { id: "nasdaq-ticker", name: "Nasdaq.com news by ticker", host: "www.nasdaq.com", url: "https://www.nasdaq.com/feed/rssoutbound?symbol={symbol}", lane: "markets", format: "rss", everyMin: 20, perTicker: true, terms: `${ROBOTS_OK} (crawl delay 30 s: one ticker per run); a different host from the api.nasdaq.com reader. The source survey records that nasdaq.com's terms bar automated capture.`, connection: "nasdaq-rss", maxAgeHours: 48 },
  { id: "benzinga", name: "Benzinga (all news)", host: "www.benzinga.com", url: "https://www.benzinga.com/feed", lane: "markets", format: "rss", everyMin: 15, terms: `${ROBOTS_OK}; ${TERMS_PAGE_REFUSED}.`, connection: "benzinga", maxAgeHours: 48 },
  { id: "cnbc-earnings", name: "CNBC earnings feed", host: "search.cnbc.com", url: "https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=15839135", lane: "markets", format: "rss", everyMin: 30, kinds: [], terms: "Its robots.txt disallows every path for every program but Googlebot (read 2026-12-09); stopped by the owner on 2026-12-28, so it is no longer asked.", connection: "cnbc", maxAgeHours: 72 },
  // ------------------------------------------------------------ crypto
  { id: "coindesk", name: "CoinDesk", host: "www.coindesk.com", url: "https://www.coindesk.com/arc/outboundfeeds/rss/", lane: "crypto", format: "rss", everyMin: 20, terms: `${ROBOTS_OK}; ${TERMS_PAGE_REFUSED}.`, connection: "coindesk", maxAgeHours: 48 },
  { id: "theblock", name: "The Block", host: "www.theblock.co", url: "https://www.theblock.co/rss.xml", lane: "crypto", format: "rss", everyMin: 30, terms: `${ROBOTS_OK}; ${TERMS_PAGE_REFUSED}.`, connection: "theblock", maxAgeHours: 48 },
  { id: "decrypt", name: "Decrypt", host: "decrypt.co", url: "https://decrypt.co/feed", lane: "crypto", format: "rss", everyMin: 30, terms: `${ROBOTS_OK}; no terms page found at /terms or /terms-of-use (404).`, connection: "decrypt", maxAgeHours: 48 },
];

/**
 * Google News search results, stored by the site's one Google News reader (outside/google-news.server.ts) when a bet,
 * commodity or NFL search answers (media5). Not in NEWS_SOURCES: the collector never reads it on its own; it is here so
 * the stored rows are named and tagged like every other source. The outlet that wrote the story is kept in the snippet
 * ("Reported by X."), since the link is Google's.
 */
export const GOOGLE_NEWS_SOURCE: NewsSource = { id: "google-news", name: "Google News search (many outlets)", host: "news.google.com", url: "https://news.google.com/rss/search", lane: "markets", format: "rss", everyMin: 0, terms: "Read only through the shared Google News reader's budget and pause (outside/google-news.ts); headline, link and outlet only.", connection: "google-news", maxAgeHours: 168 };
/**
 * Companies' own newsrooms (media6): the recent items the small-company deals newsroom step already reads
 * (smalldeals/newsrooms.server.ts, robots.txt first, one request at a time per host), stored as headlines tagged with the
 * company's own ticker (media6/newsroom-rows.ts). Not in NEWS_SOURCES: the collector never reads it on its own.
 */
export const NEWSROOM_SOURCE: NewsSource = { id: "newsroom", name: "Companies' own newsrooms", host: "(each company's own site)", url: "https://(each company's own site)/", lane: "press", format: "rss", everyMin: 0, terms: "Read only by the small-company deals newsroom step (owneryes): robots.txt first, one request at a time per host, a 403/418/429/451 or a bot check holds the company for good; headline, link, day and at most 300 characters of the feed's own summary.", connection: "newsrooms", maxAgeHours: 336 };
/**
 * Federal Register documents from GovInfo (src21, 2026-12-28), in place of federalregister.gov: taken from the daily issue
 * the GovInfo reader downloads anyway (src21/fr-news.ts). Not in NEWS_SOURCES: the collector never reads it on its own.
 */
export const GOVINFO_FR_SOURCE: NewsSource = { id: "govinfo-fr", name: "Federal Register, from GovInfo (rules and notices naming companies)", host: "api.govinfo.gov", url: "https://api.govinfo.gov/collections/FR", lane: "regulator", format: "fedreg", everyMin: 0, terms: "Read only by the GovInfo step with the owner's key: robots.txt allows every path (read 2026-12-28); US government works are in the public domain (govinfo.gov policies page).", connection: "govinfo", maxAgeHours: 120 };
/** Every stored source's display name, the shared readers' sources included. */
export const NEWS_SOURCE_NAMES: ReadonlyMap<string, string> = new Map([...NEWS_SOURCES, GOOGLE_NEWS_SOURCE, NEWSROOM_SOURCE, GOVINFO_FR_SOURCE].map((s) => [s.id, s.name]));

/** Every source the brief named that is NOT read, and why (checked 2026-12-07). Shown on the News sources table. */
export const NEWS_REFUSED: ReadonlyArray<{ name: string; host: string; why: string; status: "refused" | "terms" | "key" | "not found" | "existing reader" | "skipped" }> = [
  { name: "Business Wire", host: "feed.businesswire.com", status: "refused", why: "robots.txt disallows /rss/ for every agent, and the home feed answered 'deactivated by the administrator'." },
  { name: "Accesswire (ACCESS Newswire)", host: "www.accessnewswire.com", status: "refused", why: "The feed answered 403 to this machine; robots.txt disallows /rss and /api. Not retried." },
  { name: "Cointelegraph", host: "cointelegraph.com", status: "terms", why: "Its terms forbid automated scraping and independent content pipelines without written permission." },
  { name: "Seeking Alpha", host: "seekingalpha.com", status: "terms", why: "Its terms allow the content for personal, non-commercial use only." },
  { name: "MarketWatch", host: "feeds.content.dowjones.io", status: "refused", why: "robots.txt answered 403, so the robots rules could not be read; Dow Jones feeds are for personal use." },
  { name: "Wall Street Journal markets", host: "feeds.a.dj.com", status: "refused", why: "robots.txt answered 403, so the robots rules could not be read; Dow Jones feeds are for personal use." },
  { name: "Investing.com", host: "www.investing.com", status: "refused", why: "robots.txt answered 403, so the robots rules could not be read." },
  { name: "Financial Times", host: "www.ft.com", status: "terms", why: "The headline feed answers and robots.txt allows it, but the terms page could not be read (a script page) and FT licenses its content tightly; not added." },
  { name: "Reuters, AP, Bloomberg", host: "-", status: "not found", why: "No free public headline feed that their terms allow." },
  { name: "FCC headlines", host: "www.fcc.gov", status: "not found", why: "The documented headlines feed redirects to a web page; no feed to read." },
  { name: "Federal Reserve, Treasury and Bank of England press releases", host: "www.federalreserve.gov, home.treasury.gov, www.bankofengland.co.uk", status: "existing reader", why: "Each host already has a reader (FOMC calendar and H.4.1; the par yield curve; Bank Rate, yield curves and MPC dates). One reader per host: the press feeds wait until they can go through those readers." },
  { name: "Department of War contract articles", host: "www.war.gov", status: "refused", why: "The daily article page answered 403; only the list's headline is read, so contract winners are not named." },
  { name: "FTC press releases", host: "www.ftc.gov", status: "refused", why: "Since 2026-12-07 ftc.gov answers every automated request, its robots.txt and its documented feed address included, with a blank 'Page Not Found' page; the address has not moved, so there is no new feed to read. FTC rules still arrive through the Federal Register." },
  { name: "Product Hunt", host: "api.producthunt.com", status: "key", why: "Its API needs a developer token." },
  { name: "USPTO", host: "developer.uspto.gov", status: "key", why: "The patent APIs need a key." },
  { name: "arXiv", host: "export.arxiv.org", status: "skipped", why: "Papers rarely map to a listed company (brief: probably skip)." },
  { name: "Newsfile", host: "www.newsfilecorp.com", status: "skipped", why: "Asked for by the owner's deals brief (2026-12-14). Its robots.txt and feed page returned no readable content to the builder, so neither its rules nor its terms could be read; not added until a person reads both. Business Wire and Accesswire stay refused (above); GlobeNewswire is refused." },
  // media7 (2026-12-20, research/media7-sources.md): checked one request at a time and not added.
  { name: "Fierce Biotech", host: "www.fiercebiotech.com", status: "refused", why: "robots.txt allows feeds, but its home page answered 403 to this machine on 2026-12-20; not asked again." },
  { name: "BioSpace", host: "www.biospace.com", status: "terms", why: "robots.txt allows and the feed answers, but its terms page is a script page with no readable text, so the terms are unverified." },
  { name: "TheNewswire", host: "www.thenewswire.com", status: "skipped", why: "robots.txt allows and the feed answers, but no terms page was found, and its releases are mostly Canadian junior miners the site does not list." },
  { name: "OFAC sanctions programs", host: "ofac.treasury.gov", status: "skipped", why: "Its feed lists sanctions programme pages (newest 2025-02), not dated actions naming companies." },
  { name: "Department of Energy and EPA newsrooms", host: "www.energy.gov, www.epa.gov", status: "not found", why: "robots.txt read; no news feed address answered (the EPA search feed returned an empty 202)." },
  { name: "STAT News", host: "www.statnews.com", status: "terms", why: "robots.txt allows its feed, but its terms forbid collecting its content by automated means." },
  { name: "The Register", host: "www.theregister.com", status: "refused", why: "robots.txt disallows every path for every agent but a named list of search engines." },
  { name: "GeekWire", host: "www.geekwire.com", status: "refused", why: "robots.txt allows, but its terms page answered 403 to this machine on 2026-12-20; not asked again." },
  { name: "Sky News business", host: "feeds.skynews.com", status: "terms", why: "robots.txt allows its feeds, but Sky's terms page is a script page with no readable text, so the terms are unverified." },
  { name: "Electrek", host: "electrek.co", status: "terms", why: "robots.txt allows its feed, but no terms page was found (/terms-of-use answered 404)." },
  { name: "Commerce export controls (BIS) and CMS newsrooms", host: "www.bis.gov, www.cms.gov", status: "not found", why: "robots.txt read; neither newsroom offers a feed (each guessed feed address answered 404)." },
  { name: "Google News", host: "news.google.com", status: "existing reader", why: "Read only by the site's one Google News reader (outside/google-news.server.ts), whose answers are stored here as source google-news; not given a second reader." },
  // media1 (2026-12-21)
  { name: "Kraken blog: asset listings", host: "blog.kraken.com", status: "terms", why: "robots.txt allows and its listings feed answers (one item per new coin), but Kraken's terms, which bind anyone using its sites, forbid bots, scraping and making its content available to third parties without written consent. Not added." },
  { name: "Finnhub company news", host: "finnhub.io", status: "terms", why: "The site has a free key, but Finnhub's terms make every listed plan personal use and forbid redistributing data or results derived from it: headlines may not be shown on a public page. Not built." },
  { name: "Marketaux", host: "api.marketaux.com", status: "key", why: "Ticker-tagged news with a free key (MARKETAUX_API_TOKEN, about 100 requests a day); its terms page was not found at /terms, so display rules are unread. Owner decision before any key." },
];

// ------------------------------------------------------------------ feed text

/** Undo XML escapes and CDATA, drop markup, squeeze spaces. */
export function feedText(s: string): string {
  return String(s ?? "")
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;|&#34;/g, '"')
    .replace(/&#39;|&apos;|&#8217;|&#x27;/g, "'")
    .replace(/&nbsp;|&#160;/g, " ")
    .replace(/&#(\d+);/g, (_, n) => safeCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => safeCodePoint(parseInt(n, 16)))
    .replace(/&amp;/g, "&")
    .replace(/<[^>]*>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
}
const safeCodePoint = (n: number) => (Number.isInteger(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : " ");

/** A short summary: at most 300 characters, cut at a word, with an ellipsis when cut. */
export function snippetOf(text: string, max = 300): string {
  const t = feedText(text);
  if (t.length <= max) return t;
  const cut = t.slice(0, max - 1);
  const at = cut.lastIndexOf(" ");
  return `${(at > max * 0.6 ? cut.slice(0, at) : cut).replace(/[\s,;:.-]+$/, "")}…`;
}

export type RawItem = {
  title: string;
  url: string;
  /** ISO time or null. */
  published: string | null;
  /** The item's own summary, as given (markup kept, so ticker links can be read); never stored whole. */
  body: string;
  /** Ticker hints the feed itself carries: GlobeNewswire stock categories, Nasdaq's ticker list. */
  feedTickers: Array<{ symbol: string; exchange: string | null }>;
};

function tag(block: string, name: string): string | null {
  const esc = name.replace(/:/g, "\\:");
  const m = block.match(new RegExp(`<${esc}(?:\\s[^>]*)?>([\\s\\S]*?)</${esc}>`, "i"));
  return m ? m[1] : null;
}

function isoOf(s: string | null | undefined): string | null {
  if (!s) return null;
  const raw = feedText(s);
  // "Thu, 03 Dec 2026 11:11:03 EST" parses; "Mon, 07 Dec 2026 08:30:00 Z" needs the Z read as UTC.
  const t = Date.parse(raw.replace(/\s+Z$/, " GMT").replace(/\s+UT$/, " GMT"));
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
}

/** Fixed US exchange words in feeds: "Nasdaq", "NYSE", "NYSE American", "NYSE Arca", "Cboe", "OTC". */
const US_EXCHANGE = /^(nasdaq(?:\s*(?:gs|gm|cm|global select|global market|capital market))?|nyse(?:\s*(?:american|arca|mkt))?|amex|cboe(?:\s*bzx)?|bats|other otc|otc(?:qx|qb|\s*markets|\s*pink)?)$/i;

/** Every item of an RSS 2.0 or Atom feed, with the ticker hints the feed carries. Items without a title or an https link are dropped. */
export function parseRss(xml: string): RawItem[] {
  const out: RawItem[] = [];
  const text = String(xml ?? "");
  for (const m of text.matchAll(/<(item|entry)(?:\s[^>]*)?>([\s\S]*?)<\/\1>/gi)) {
    const block = m[2];
    // The SNB starts every title with its date ("2026-12-14 - SNB adjusts ..."): the date is the item's time, not its headline.
    const title = feedText(tag(block, "title") ?? "").replace(/^\d{4}-\d{2}-\d{2} - (?=\S)/, "");
    let url = feedText(tag(block, "link") ?? "");
    if (!url) url = block.match(/<link[^>]*href="([^"]+)"/i)?.[1] ?? "";
    if (!url) {
      const guid = feedText(tag(block, "guid") ?? "");
      if (/^https?:\/\//.test(guid)) url = guid;
    }
    url = url.trim().replace(/^http:\/\//, "https://").replace(/^(https:\/\/[^/]+)\/\/+/, "$1/");
    const published = isoOf(tag(block, "pubDate") ?? tag(block, "published") ?? tag(block, "updated") ?? tag(block, "dc:date"));
    const body = String(tag(block, "description") ?? tag(block, "summary") ?? tag(block, "content") ?? "").replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1");
    const feedTickers: RawItem["feedTickers"] = [];
    for (const c of block.matchAll(/<category[^>]*domain="[^"]*\/rss\/stock"[^>]*>([\s\S]*?)<\/category>/gi)) {
      const v = feedText(c[1]);
      const at = v.lastIndexOf(":");
      if (at <= 0) continue;
      const exchange = v.slice(0, at).trim();
      const symbol = v.slice(at + 1).trim().toUpperCase();
      if (US_EXCHANGE.test(exchange) && /^[A-Z][A-Z0-9.]{0,6}$/.test(symbol)) feedTickers.push({ symbol, exchange });
    }
    const nq = tag(block, "nasdaq:tickers");
    if (nq) {
      const list = [...new Set(feedText(nq).split(",").map((s) => s.trim().toUpperCase()).filter((s) => /^[A-Z][A-Z0-9.]{0,6}$/.test(s)))];
      // A market wrap names dozens; only a short list says what the story is about.
      if (list.length <= 5) for (const symbol of list) feedTickers.push({ symbol, exchange: "Nasdaq list" });
    }
    if (!title || !/^https:\/\/[^\s]+$/.test(url)) continue;
    out.push({ title, url, published, body, feedTickers });
  }
  return out;
}

/** Agencies whose rules move listed companies; their rules and proposed rules are kept even when no company is named. */
export const MARKET_AGENCIES = /securities and exchange commission|commodity futures trading commission|food and drug administration|federal communications commission|federal energy regulatory commission|federal aviation administration|comptroller of the currency|federal reserve system|federal deposit insurance|consumer financial protection|treasury department|environmental protection agency|nuclear regulatory commission|federal trade commission|antitrust/i;

/** Federal Register documents: kept when they name a listed company (decided later by tagging) or are a rule of a market agency. */
export function parseFedReg(json: unknown): Array<RawItem & { keepAlways: boolean }> {
  const res = (json as { results?: unknown })?.results;
  if (!Array.isArray(res)) return [];
  const out: Array<RawItem & { keepAlways: boolean }> = [];
  for (const r of res as Array<Record<string, unknown>>) {
    const title = feedText(String(r.title ?? ""));
    const url = String(r.html_url ?? "");
    if (!title || !/^https:\/\//.test(url)) continue;
    const type = String(r.type ?? "");
    const agencies = Array.isArray(r.agencies) ? (r.agencies as Array<{ name?: unknown; raw_name?: unknown }>).map((a) => `${a?.name ?? ""} ${a?.raw_name ?? ""}`).join(" ") : "";
    const date = typeof r.publication_date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(r.publication_date) ? `${r.publication_date}T12:00:00.000Z` : null;
    out.push({ title, url, published: date, body: String(r.abstract ?? ""), feedTickers: [], keepAlways: /^(Rule|Proposed Rule)$/.test(type) && MARKET_AGENCIES.test(agencies) });
  }
  return out;
}

// ------------------------------------------------------------------ refusals

/** A refusal: the host said no or answered with a web page (a block or a challenge) where a feed was expected. */
export function refusalOf(status: number, contentType: string | null, bodyStart: string, format: SourceFormat): string | null {
  if (status === 403 || status === 418 || status === 429 || status === 451) return `answered ${status}`;
  if (status >= 300 && status < 400) return `redirected (${status})`;
  if (status === 200) {
    const ct = String(contentType ?? "").toLowerCase();
    const head = String(bodyStart ?? "").slice(0, 600).toLowerCase();
    const page = ct.includes("text/html") || /^\s*(<!doctype html|<html)/.test(head);
    if (page && (format === "rss" ? !/<rss|<feed|<\?xml/.test(head) : !head.trim().startsWith("{"))) return "answered a web page instead of the feed (a block or challenge page)";
  }
  return null;
}

// ------------------------------------------------------------------ tagging

export type Confidence = "high" | "medium";
export type TickerTag = { symbol: string; confidence: Confidence; how: string };
export type ListedCompany = { symbol: string; name: string; sector?: string | null; last?: number | null };

const SUFFIX_RE = /\s*,?\s*\b(incorporated|inc|corporation|corp|company|co|plc|ltd|limited|holdings?|group|n\.?v|s\.?a|ag|se|lp|l\.?p|llc|class [a-c]|common stock|ordinary shares|american depositary shares|depositary shares|capital stock)\b\.?/gi;
const ONE_WORD_SUFFIX = "(?:,?\\s+(?:Inc\\.?|Incorporated|Corp\\.?|Corporation|Company|Co\\.|plc|PLC|Ltd\\.?|Limited|Holdings|Group|N\\.V\\.|S\\.A\\.|AG|SE))";

/** A company name as matched in text: legal suffixes and class words dropped, "The" dropped, spaces squeezed. */
export function cleanCompanyName(name: string): string {
  let s = String(name ?? "").replace(/\s*\(.*?\)\s*/g, " ");
  for (let i = 0; i < 3; i++) s = s.replace(SUFFIX_RE, " ");
  return s.replace(/^the\s+/i, "").replace(/[\s,.-]+$/, "").replace(/\s+/g, " ").trim();
}

/** A one-word name that cannot be an ordinary English word: internal capitals or digits (PayPal, NVIDIA, 3M). */
const distinctiveWord = (w: string) => /[a-z][A-Z]/.test(w) || /^[A-Z0-9&]{4,}$/.test(w) || /\d/.test(w);

export type NameIndex = {
  /** cleaned multi-word or distinctive name → symbol (first listed wins, so the larger company keeps a shared name). */
  exact: Map<string, string>;
  /** one-word plain names → symbol: these match only with a corporate suffix. */
  suffixOnly: Map<string, string>;
  /** symbol → sector and last price. */
  info: Map<string, { sector: string | null; last: number | null; name: string }>;
  /** Longest name, in words. */
  maxWords: number;
};

/** Words that make a cleaned name too generic to match on its own even when it has two words. */
const GENERIC = new Set(["united states", "first financial", "american national", "national bank", "community bank", "first national", "global industries", "financial institutions", "general american", "public service", "first bancorp", "federal agricultural"]);

export function buildNameIndex(list: readonly ListedCompany[]): NameIndex {
  const exact = new Map<string, string>();
  const suffixOnly = new Map<string, string>();
  const info = new Map<string, { sector: string | null; last: number | null; name: string }>();
  let maxWords = 1;
  for (const c of list) {
    const symbol = String(c.symbol ?? "").toUpperCase();
    if (!symbol || info.has(symbol)) continue;
    info.set(symbol, { sector: c.sector ?? null, last: typeof c.last === "number" && Number.isFinite(c.last) ? c.last : null, name: c.name });
    const clean = cleanCompanyName(c.name);
    if (clean.length < 3) continue;
    const words = clean.split(" ");
    if (words.length >= 2) {
      if (GENERIC.has(clean.toLowerCase())) continue;
      if (!exact.has(clean)) exact.set(clean, symbol);
      maxWords = Math.max(maxWords, words.length);
    } else if (distinctiveWord(clean)) {
      if (!exact.has(clean)) exact.set(clean, symbol);
      // "NVIDIA" is written "Nvidia" in most headlines.
      const title = clean[0] + clean.slice(1).toLowerCase();
      if (/^[A-Z]{5,}$/.test(clean) && !exact.has(title)) exact.set(title, symbol);
    } else if (!suffixOnly.has(clean)) suffixOnly.set(clean, symbol);
  }
  return { exact, suffixOnly, info, maxWords: Math.min(maxWords, 8) };
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const EXCH_PATTERN = /\(\s*(?:NASDAQ|Nasdaq|NYSE(?:\s+American|\s+Arca|\s+MKT)?|NYSE American|Cboe(?:\s+BZX)?|OTCQX|OTCQB|OTC Pink|OTC|NASDAQ(?:\s*(?:GS|GM|CM))?)\s*:\s*([A-Z]{1,5}(?:\.[A-Z])?)\s*(?:[;,)]|and)/g;
const BZ_LINK = /data-ticker="([A-Z][A-Z0-9.]{0,6})"\s+data-exchange="(NASDAQ|NYSE|NYSEAMERICAN|AMEX|ARCA|OTC|BATS|CBOE)"/gi;
const CASHTAG = /(^|[\s(])\$([A-Z]{1,5})(?![A-Za-z0-9])/g;

/**
 * The listed companies an item names, each with its confidence. `text` is the headline and the item's own summary
 * (markup kept). Exchange patterns and feed hints are high; exact listing-file names are medium; nothing else counts.
 */
export function tagTickers(title: string, body: string, feedTickers: RawItem["feedTickers"], index: NameIndex | null): TickerTag[] {
  const found = new Map<string, TickerTag>();
  const add = (symbol: string, confidence: Confidence, how: string) => {
    // sentiment5 (2026-12-22-sentiment5-inputs-fresh-and-matched, rule 2): a class share is stored as the site writes it
    // (BRK.B to BRK-B), so the readers that ask for "BRK-B" find it.
    const s = symbol.toUpperCase().replace(/\.$/, "").replace(/^([A-Z]{1,4})\.([A-Z])$/, "$1-$2");
    const was = found.get(s);
    if (!was || (was.confidence === "medium" && confidence === "high")) found.set(s, { symbol: s, confidence, how });
  };
  for (const t of feedTickers) add(t.symbol, "high", t.exchange === "Nasdaq list" ? "Nasdaq's ticker list" : `feed category ${t.exchange}`);
  // Only the item's lead counts: a whole article (Benzinga sends one) names dozens of companies in passing.
  const lead = leadOf(body);
  const raw = `${title} \n ${lead.replace(/&#34;|&quot;/g, '"')}`;
  for (const m of raw.matchAll(BZ_LINK)) add(m[1], "high", "ticker link");
  const plain = `${title} \n ${feedText(lead).slice(0, 600)}`;
  for (const m of plain.matchAll(EXCH_PATTERN)) add(m[1], "high", "exchange and ticker in the text");
  for (const m of plain.matchAll(CASHTAG)) {
    // A cashtag counts only for a listing the site knows: "$US" and "$AI" are not tickers.
    if (index?.info.has(m[2])) add(m[2], "high", "cashtag");
  }
  // A headline in capitals ("MAKE IT MERRY") would read every all-capitals company name as a match, so only its summary is searched.
  const letters = title.replace(/[^A-Za-z]/g, "");
  const shouting = letters.length >= 12 && letters.replace(/[^A-Z]/g, "").length / letters.length > 0.6;
  if (index) for (const t of nameMatches(`${shouting ? "" : title} \n ${snippetOf(body)}`, index)) add(t, "medium", "exact company name");
  return [...found.values()];
}

/** The first paragraph of an item's summary (markup kept), or its first 1,500 characters. */
export function leadOf(body: string): string {
  const b = String(body ?? "").replace(/&lt;/g, "<").replace(/&gt;/g, ">");
  const end = b.search(/<\/p>/i);
  return end > 0 && end < 3000 ? b.slice(0, end) : b.slice(0, 1500);
}

/** Words that, right after a one-word company name, say the name is the company: "Salesforce stock", "Dell's", "Disney beats". */
const COMPANY_CONTEXT = "(?:'s|’s|s'|s’|\\s+(?:stock|shares|Inc\\.?|Corp\\.?|CEO|CFO|earnings|revenue|sales|beats|misses|reports|announces|said|says|shareholders|investors))\\b";

/** Listing-file names found in the text, case kept. */
export function nameMatches(text: string, index: NameIndex): string[] {
  const out = new Set<string>();
  const words = text.split(/[^A-Za-z0-9&.'-]+/).map((w) => w.replace(/^[.'-]+|[.'-]+$/g, "").replace(/'s$/, "")).filter(Boolean);
  for (let i = 0; i < words.length; i++) {
    for (let n = Math.min(index.maxWords, words.length - i); n >= 1; n--) {
      const phrase = words.slice(i, i + n).join(" ");
      const sym = index.exact.get(phrase);
      if (sym) {
        out.add(sym);
        break;
      }
    }
  }
  for (const [name, sym] of index.suffixOnly) {
    if (!text.includes(name)) continue;
    if (new RegExp(`\\b${esc(name)}(?:${ONE_WORD_SUFFIX}(?![A-Za-z])|${COMPANY_CONTEXT})`).test(text)) out.add(sym);
  }
  return [...out];
}

/** Coins: names anywhere; short or ambiguous names and bare tickers only in the crypto lane or as a cashtag. */
const COIN_NAMES: Array<[string, RegExp, boolean]> = [
  ["BTC", /\bBitcoin\b(?! Cash)|\bBTC\b/, false],
  ["ETH", /\bEthereum\b|\bEther\b|\bETH\b/, false],
  ["SOL", /\bSolana\b/, false],
  ["XRP", /\bXRP\b/, false],
  ["DOGE", /\bDogecoin\b|\bDOGE\b/, false],
  ["ADA", /\bCardano\b/, false],
  ["LTC", /\bLitecoin\b/, false],
  ["LINK", /\bChainlink\b/, false],
  ["DOT", /\bPolkadot\b/, false],
  ["SHIB", /\bShiba Inu\b/, false],
  ["BNB", /\bBNB\b/, false],
  ["USDC", /\bUSDC\b/, false],
  ["USDT", /\bTether\b|\bUSDT\b/, false],
  ["HYPE", /\bHyperliquid\b/, false],
  ["TON", /\bToncoin\b/, false],
  ["AVAX", /\bAvalanche\b|\bAVAX\b/, true],
  ["TRX", /\bTron\b|\bTRX\b/, true],
  ["SUI", /\bSui\b|\bSUI\b/, true],
  ["XLM", /\bStellar\b|\bXLM\b/, true],
  ["SOL", /\bSOL\b/, true],
  ["ADA", /\bADA\b/, true],
  ["LTC", /\bLTC\b/, true],
  // Every other coin on the Crypto tab (owner 2026-12-07: the developer table's news column was empty for most coins
  // because only the names above were known). Distinctive names anywhere; ordinary words and tickers in the crypto lane only.
  ["BCH", /\bBitcoin Cash\b|\bBCH\b/, false],
  ["UNI", /\bUniswap\b/, false],
  ["ATOM", /\bCosmos Hub\b|\bATOM\b/, true],
  ["ATOM", /\bCosmos\b/, true],
  ["NEAR", /\bNEAR Protocol\b|\bNear Protocol\b/, false],
  ["NEAR", /\bNEAR\b/, true],
  ["APT", /\bAptos\b/, false],
  ["ZEC", /\bZcash\b|\bZEC\b/, false],
  ["TAO", /\bBittensor\b/, false],
  ["TAO", /\bTAO\b/, true],
  ["STRK", /\bStarknet\b|\bStarkNet\b|\bSTRK\b/, false],
  ["HBAR", /\bHedera\b|\bHBAR\b/, false],
  ["ALGO", /\bAlgorand\b|\bALGO\b/, false],
  ["AERO", /\bAerodrome\b/, false],
  ["AAVE", /\bAave\b|\bAAVE\b/, false],
  ["LIGHTER", /\bLighter\b/, true],
  ["ICP", /\bInternet Computer\b|\bDfinity\b|\bDFINITY\b/, false],
  ["ICP", /\bICP\b/, true],
  ["MON", /\bMonad\b/, true],
  ["INJ", /\bInjective\b/, false],
  ["ZRO", /\bLayerZero\b|\bZRO\b/, false],
  ["COMP", /\bCompound (?:Finance|Protocol|DAO|III|v3)\b|\bCOMP\b/, false],
  ["MANTLE", /\bMantle\b|\bMNT\b/, true],
  ["FET", /\bArtificial Superintelligence Alliance\b|\bFetch\.ai\b/, false],
  ["FET", /\bFET\b|\bASI\b/, true],
  ["MORPHO", /\bMorpho\b/, false],
  ["SKY", /\bSky (?:Protocol|Ecosystem|Money)\b|\bMakerDAO\b|\bUSDS\b/, false],
  ["SKY", /\bSky\b/, true],
  ["DRV", /\bDerive\b|\bLyra\b/, true],
  ["CRV", /\bCurve Finance\b|\bCRV\b/, false],
  ["CRV", /\bCurve\b/, true],
  ["WLD", /\bWorldcoin\b|\bWLD\b|\bWorld Network\b/, false],
  ["ARB", /\bArbitrum\b/, false],
  ["ARB", /\bARB\b/, true],
  ["FIL", /\bFilecoin\b/, false],
  ["POL", /\bPolygon\b|\bPOL\b|\bMATIC\b/, true],
  ["QNT", /\bQuant Network\b|\bQNT\b/, false],
  ["PEPE", /\bPEPE\b|\bPepecoin\b/, true],
  ["ENA", /\bEthena\b/, false],
  ["ONDO", /\bOndo\b/, false],
  ["PUMP", /\bPump\.fun\b|\bPumpfun\b/, false],
  ["RENDER", /\bRender Network\b|\bRNDR\b/, false],
  ["TRUMP", /\bTRUMP (?:coin|token|memecoin|meme coin)\b|\$TRUMP\b/i, false],
  ["FARTCOIN", /\bFartcoin\b/i, false],
  ["WLFI", /\bWorld Liberty Financial\b|\bWLFI\b/, false],
  ["PENGU", /\bPudgy Penguins\b|\bPENGU\b/, false],
  ["XPL", /\bPlasma\b|\bXPL\b/, true],
  ["WIF", /\bdogwifhat\b/i, false],
  ["VVV", /\bVenice (?:AI|Token)\b|\bVVV\b/, false],
];
export const COIN_CODES = [...new Set(COIN_NAMES.map(([c]) => c))];

export function tagCoins(text: string, lane: NewsLane): string[] {
  const out = new Set<string>();
  for (const [code, re, cryptoOnly] of COIN_NAMES) if ((!cryptoOnly || lane === "crypto") && re.test(text)) out.add(code);
  for (const m of text.matchAll(CASHTAG)) if (COIN_CODES.includes(m[2])) out.add(m[2]);
  return [...out];
}

// ------------------------------------------------------------------ event kinds

/** The fixed rules, applied to the headline and the stored summary. An item may carry several kinds. */
export const EVENT_RULES: ReadonlyArray<[EventKind, RegExp]> = [
  ["earnings", /\bearnings\b|\b(?:Q[1-4]|quarterly|(?:first|second|third|fourth)[- ]quarter|full[- ]year|fiscal(?: year)? 20\d\d|interim) (?:results|report|revenue|sales|profit|loss)\b|\breports? (?:results|quarterly)\b|\bbeats?\b[^.]{0,30}\bestimates\b|\bEPS\b|\brevenue (?:beat|miss)\b/i],
  ["guidance", /\b(?:raises|raised|lowers|lowered|cuts|reaffirms|reaffirmed|reiterates|withdraws|updates|initiates|issues|boosts|trims|hikes|hiked|ups)\b[^.]{0,40}\b(?:guidance|outlook|forecast)s?\b|\b(?:guidance|outlook)\b[^.]{0,20}\b(?:raised|lowered|cut|reaffirmed|withdrawn|underwhelms|disappoints|comes in light)\b|\b(?:weak|strong|light|soft|upbeat|downbeat)\b[^.]{0,15}\b(?:guidance|outlook|forecast)\b/i],
  ["contract", /\b(?:awarded|awards?|wins?|won|secures?|secured|selected for|lands?|receives?|received)\b[^.]{0,60}\b(?:contract|task order|purchase order|delivery order|government order|award)s?\b|\bcontracts? (?:valued|worth)\b|\$[\d.,]+\s?(?:million|billion|M|B)\b[^.]{0,30}\bcontract\b|\bdaily contracts\b|\bContracts for\b/i],
  ["fda", /\bFDA\b|\bFood and Drug Administration\b|\bPDUFA\b|\b510\(k\)|\bcomplete response letter\b|\b(?:breakthrough therapy|fast track|orphan drug|priority review) designation\b|\b(?:BLA|NDA|sNDA|IND) (?:submission|filing|acceptance|approval)\b/],
  ["mna", /\b(?:to acquire|acquires|acquired|acquisition of|completes acquisition|merger|merge with|merges with|takeover|tender offer|definitive agreement to (?:be )?acqui|agrees to buy|buyout|take[- ]private|go(?:ing)? private|divests?|divestiture|spin[- ]?off)\b/i],
  ["offering", /\b(?:public offering|private placement|registered direct|at[- ]the[- ]market|ATM (?:program|offering|facility)|pricing of|prices? (?:its |an |a |the )?(?:upsized |proposed )?(?:underwritten )?(?:public |secondary )?offering|proposed offering|notes? offering|secondary offering|shelf registration|warrants? (?:exercise|inducement)|equity financing|equity raise|share issuance)\b/i],
  ["buyback", /\b(?:buyback|share repurchase|stock repurchase|repurchase (?:program|authorization|plan)|repurchases? (?:of )?(?:up to )?\$?[\d.,]+\s?(?:million|billion)? (?:of )?(?:its )?(?:common )?shares)\b/i],
  ["legal", /\b(?:lawsuit|sues|sued|class action|settles (?:with|lawsuit|claims|charges|case|allegations|suit)|settled (?:with|lawsuit|claims|charges|case|allegations)|settlement with|investigation|probe|subpoena|indicted|indictment|antitrust|securities fraud|shareholder alert|investor alert|lead plaintiff|consent decree|fined|penalty|recall(?:s|ed)?|charged with|pleads? guilty|sentenced)\b/i],
  ["exec", /\b(?:CEO|CFO|COO|CTO|chief executive|chief financial|chief operating|chair(?:man|woman)?|board of directors)\b[^.]{0,40}\b(?:appointed|named|resigns?|resigned|steps? down|stepping down|retires?|retiring|departs?|departure|successor|transition)\b|\b(?:appoints?|names|hires?|promotes?)\b[^.]{0,40}\b(?:CEO|CFO|COO|CTO|chief [a-z]+ officer|chair(?:man|woman)?|to (?:its|the) board)\b/i],
  ["partnership", /\b(?:partnership|partners with|partnering with|collaborat(?:es|ion) with|strategic alliance|joint venture|teams up with|strategic agreement|licensing agreement|license agreement|memorandum of understanding)\b/i],
  ["launch", /\b(?:launch(?:es|ed)?|unveil(?:s|ed)?|introduces|introduced|debuts?|rolls out|now available|general availability)\b/i],
  ["rating", /\b(?:upgrade[sd]?|downgrade[sd]?)\b[^.]{0,40}\b(?:to|from) (?:buy|sell|hold|neutral|outperform|underperform|overweight|underweight|market perform|equal[- ]weight|strong buy)\b|\b(?:initiates?|initiated|starts?|resumes?) coverage\b|\bprice (?:target|forecast)\b|\banalysts? (?:upgrade|downgrade)|\b(?:Bank of America|BofA|Morgan Stanley|Goldman Sachs|JPMorgan|Citi(?:group)?|Barclays|UBS|Wells Fargo|Jefferies|Bernstein|Evercore(?: ISI)?|Piper Sandler|Mizuho|Deutsche Bank|KeyBanc|Wedbush|Needham|Oppenheimer|BMO|RBC|TD Cowen|Raymond James|Truist|Stifel|Baird|HSBC)\b[^.]{0,20}\b(?:upgrade[sd]?|downgrade[sd]?)\b/i],
];

/** Guidance is a company's own money forecast: a regulator's "guidance" document is not. */
const MONEY_WORDS = /\b(?:revenue|sales|earnings|EPS|profit|fiscal|full[- ]year|quarter|EBITDA|margin|capex|outlook)\b/i;

export function eventKinds(title: string, snippet: string, fixed: readonly EventKind[] = []): EventKind[] {
  const text = `${title}. ${snippet}`;
  const out = new Set<EventKind>(fixed);
  for (const [kind, re] of EVENT_RULES) if (re.test(text)) out.add(kind);
  if (out.has("guidance") && !fixed.includes("guidance") && !MONEY_WORDS.test(text.replace(/\bguidance\b/gi, ""))) out.delete("guidance");
  return EVENT_KINDS.filter((k) => out.has(k));
}

/** An offering that adds shares (not a plain debt deal): the Under $10 lists flag these loudly. */
export function isDilutive(title: string, snippet: string, kinds: readonly EventKind[]): boolean {
  if (!kinds.includes("offering")) return false;
  const t = `${title}. ${snippet}`;
  return /\b(?:common stock|common shares|ordinary shares|shares|units|warrants|at[- ]the[- ]market|registered direct|private placement|convertible|ADS|American depositary)\b/i.test(t);
}

// ------------------------------------------------------------------ the normalised item

export type NewsRow = {
  id: string;
  source: string;
  lane: NewsLane;
  url: string;
  title: string;
  titleNorm: string;
  snippet: string;
  published: string | null;
  fetched: string;
  tickers: string[];
  tags: TickerTag[];
  coins: string[];
  sectors: string[];
  kinds: EventKind[];
  dilutive: boolean;
};

/** The words of a title for grouping syndicated copies: lower case, punctuation and an outlet tail dropped. */
export function normTitle(title: string): string {
  return String(title ?? "")
    .replace(/\s+[-|–—]\s+[^-|–—]{2,40}$/u, "")
    .toLowerCase()
    .replace(/[’']/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/** A stable id from the link: FNV-1a over host and path (query kept only when it names the item), 16 hex digits. */
export function itemId(url: string): string {
  let key = url;
  try {
    const u = new URL(url);
    const keep = [...u.searchParams.entries()].filter(([k]) => /^(id|p|article|story|symbol)$/i.test(k)).map(([k, v]) => `${k}=${v}`).join("&");
    key = `${u.hostname.replace(/^www\./, "")}${u.pathname.replace(/\/+$/, "")}${keep ? `?${keep}` : ""}`.toLowerCase();
  } catch {
    key = String(url).toLowerCase();
  }
  let h1 = 0x811c9dc5, h2 = 0x01000193 ^ 0x5bd1e995;
  for (let i = 0; i < key.length; i++) {
    const c = key.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ c, 0x5bd1e995) >>> 0;
  }
  return h1.toString(16).padStart(8, "0") + h2.toString(16).padStart(8, "0");
}

/** A published time is used only when it is believable: not after it was fetched (plus five minutes) and not before by a year. */
export function publishedOrNull(published: string | null, fetchedMs: number): string | null {
  const t = published ? Date.parse(published) : NaN;
  if (!Number.isFinite(t) || t > fetchedMs + 5 * 60_000 || t < fetchedMs - 365 * 86400_000) return null;
  return new Date(t).toISOString();
}

/**
 * sentiment6: the Federal Register gives a publication DAY only (parseFedReg stamps it 12:00 UTC). Read before noon UTC on
 * that day (or a document listed ahead of its publication day), the stamp was after the fetch, so publishedOrNull dropped
 * it: 144 of its 151 stored items were undated on 2026-12-22. A day stamp at most three days after the fetch is moved back
 * to the fetch time, so the item is dated no later than the site first saw it (no lookahead). Any other value is unchanged.
 */
export function dayStampAt(published: string | null, fetchedMs: number): string | null {
  if (!published || !/^\d{4}-\d{2}-\d{2}T12:00:00\.000Z$/.test(published)) return published;
  const t = Date.parse(published);
  if (!Number.isFinite(t) || t <= fetchedMs) return published;
  // The list also carries documents filed for public inspection ahead of their publication day (up to two days ahead).
  return t - fetchedMs <= 3 * 86400_000 ? new Date(fetchedMs).toISOString() : published;
}

/** One feed item made into a stored row. Returns null for a Federal Register document that names no company and is not a market rule. */
export function normalise(raw: RawItem & { keepAlways?: boolean }, source: NewsSource, index: NameIndex | null, fetchedMs: number): NewsRow | null {
  const tags = tagTickers(raw.title, raw.body, raw.feedTickers, index);
  if (source.format === "fedreg" && !tags.length && !raw.keepAlways) return null;
  const snippet = snippetOf(raw.body);
  const coins = tagCoins(`${raw.title} ${snippet}`, source.lane);
  const sectors = new Set(source.sectors ?? []);
  if (index) for (const t of tags) {
    const s = index.info.get(t.symbol)?.sector;
    if (s && s !== "Miscellaneous" && s !== "Other") sectors.add(s);
  }
  // A rocket launch or a regulator's new web page is not a product launch.
  const kinds = eventKinds(raw.title, snippet, source.kinds ?? []).filter((k) => !(k === "launch" && source.lane === "regulator") && !(source.drop ?? []).includes(k));
  return {
    id: itemId(raw.url),
    source: source.id,
    lane: source.lane,
    url: raw.url,
    title: raw.title.slice(0, 400),
    titleNorm: normTitle(raw.title),
    snippet,
    published: publishedOrNull(source.format === "fedreg" ? dayStampAt(raw.published, fetchedMs) : raw.published, fetchedMs),
    fetched: new Date(fetchedMs).toISOString(),
    tickers: tags.map((t) => t.symbol),
    tags,
    coins,
    sectors: [...sectors],
    kinds,
    dilutive: isDilutive(raw.title, snippet, kinds),
  };
}

// ------------------------------------------------------------------ syndicated copies

export const SAME_STORY_HOURS = 24;

/**
 * Groups copies of one story: the same normalised title (at least four words) within 24 hours. Each row's cluster is the
 * id of the earliest row of its group (press releases first when two are equally early). `existing` are stored rows of
 * the last two days, so a copy that arrives a run later joins the group already there.
 */
export function assignClusters<T extends { id: string; titleNorm: string; lane: NewsLane; published: string | null; fetched: string }>(rows: readonly T[], existing: ReadonlyArray<{ id: string; titleNorm: string; cluster: string; at: string }>): Map<string, string> {
  const out = new Map<string, string>();
  const groups = new Map<string, Array<{ id: string; at: number; cluster: string }>>();
  for (const e of existing) {
    if (e.titleNorm.split(" ").length < 4) continue;
    const list = groups.get(e.titleNorm) ?? [];
    list.push({ id: e.id, at: Date.parse(e.at), cluster: e.cluster });
    groups.set(e.titleNorm, list);
  }
  const time = (r: T) => Date.parse(r.published ?? r.fetched);
  const sorted = [...rows].sort((a, b) => time(a) - time(b) || (a.lane === "press" ? -1 : 0) - (b.lane === "press" ? -1 : 0));
  for (const r of sorted) {
    if (r.titleNorm.split(" ").length < 4) {
      out.set(r.id, r.id);
      continue;
    }
    const list = groups.get(r.titleNorm) ?? [];
    const near = list.find((g) => Math.abs(g.at - time(r)) <= SAME_STORY_HOURS * 3600_000);
    const cluster = near ? near.cluster : r.id;
    out.set(r.id, cluster);
    list.push({ id: r.id, at: time(r), cluster });
    groups.set(r.titleNorm, list);
  }
  return out;
}

// ------------------------------------------------------------------ the read plan

export type SourceState = { /** weak47: reads in a row that got no usable answer (a good read ends the run). */ fails?: number; lastTry?: string; lastOk?: string; lastCount?: number; lastNew?: number; note?: string; cursor?: number; days?: Record<string, number> };
/** audit21: `type` and `sample` (audit21/pause-sample.ts) keep the answer that caused the pause; pauses written before have neither. */
export type Refusals = Record<string, { status: number | null; at: string; why: string; source: string; type?: string; sample?: string }>;

/**
 * weak47: how long a source waits after `fails` reads in a row with no usable answer: its own interval for the first two,
 * then doubled each time, up to a week. www.nasdaq.com was asked 44 times on 2026-12-28 and failed every time.
 */
export const waitMinutes = (everyMin: number, fails: number | undefined): number => Math.max(everyMin, Math.min(7 * 1440, everyMin * 2 ** Math.min(20, Math.max(0, (fails ?? 0) - 2))));

/**
 * The sources to read on this run: due by their own interval, host not paused, at most one per host, at most `max`.
 * The longest-waiting first, so a slow feed is never starved by a fast one.
 */
export function dueSources(sources: readonly NewsSource[], state: Record<string, SourceState>, refusals: Refusals, nowMs: number, max = 8): NewsSource[] {
  const hosts = new Set<string>();
  const due = sources
    .filter((s) => !refusals[s.host])
    .map((s) => ({ s, last: Date.parse(state[s.id]?.lastTry ?? "") }))
    .filter(({ s, last }) => !Number.isFinite(last) || nowMs - last >= waitMinutes(s.everyMin, state[s.id]?.fails) * 60_000 - 30_000)
    .sort((a, b) => (Number.isFinite(a.last) ? a.last : 0) - (Number.isFinite(b.last) ? b.last : 0));
  const out: NewsSource[] = [];
  for (const { s } of due) {
    if (hosts.has(s.host) || out.length >= max) continue;
    hosts.add(s.host);
    out.push(s);
  }
  return out;
}

/** The ticker for a per-ticker read: the cursor walks the list and wraps. */
export function rotate<T>(list: readonly T[], cursor: number | undefined): { pick: T | null; next: number } {
  if (!list.length) return { pick: null, next: 0 };
  const i = Number.isInteger(cursor) && (cursor as number) >= 0 ? (cursor as number) % list.length : 0;
  return { pick: list[i], next: (i + 1) % list.length };
}

/** Items per day over the last `days` days, from the per-day counts a source state keeps (newest days kept, 14 at most). */
export function perDay(state: SourceState | undefined, nowMs: number, days = 7): number | null {
  const d = state?.days;
  if (!d) return null;
  let sum = 0;
  let seen = 0;
  for (let i = 0; i < days; i++) {
    const key = new Date(nowMs - i * 86400_000).toISOString().slice(0, 10);
    if (key in d) {
      sum += Number(d[key]) || 0;
      seen++;
    }
  }
  return seen ? sum / seen : null;
}

export function bumpDay(days: Record<string, number> | undefined, nowMs: number, n: number): Record<string, number> {
  const key = new Date(nowMs).toISOString().slice(0, 10);
  const next = { ...(days ?? {}), [key]: (Number(days?.[key]) || 0) + n };
  return Object.fromEntries(Object.entries(next).sort(([a], [b]) => (a < b ? 1 : -1)).slice(0, 14));
}

// ------------------------------------------------------------------ what a page shows

export type StreamItem = {
  id: string;
  source: string;
  sourceName: string;
  lane: NewsLane;
  url: string;
  title: string;
  snippet: string;
  /** Published, else first seen. */
  at: string;
  tags: TickerTag[];
  coins: string[];
  sectors: string[];
  kinds: EventKind[];
  dilutive: boolean;
  /** Other sources that printed the same story within 24 hours. */
  alsoOn: string[];
  /** Under $10 at the last listing-file build, for the loud dilution flag. */
  under10: string[];
};

export type SourceRow = { id: string; name: string; host: string; lane: NewsLane; lastRead: string | null; lastOk: string | null; perDay: number | null; status: "reading" | "paused" | "failing" | "waiting"; note: string; terms: string };

export type NewsStream = {
  at: string;
  items: StreamItem[];
  sources: SourceRow[];
  refused: typeof NEWS_REFUSED;
  /** How many stored items the stream was cut from. */
  total: number;
  note: string;
};

export const STREAM_NOTE =
  "Headlines, links and short summaries from free public feeds. Tickers are tagged high (the release names the listing) or medium (the exact company name); event chips come from fixed word rules. None of this is scored or used in any pick; whether three of the event kinds precede different returns is a forward record that has judged nothing yet.";

/** A source's status words for the table. */
export function sourceRow(s: NewsSource, st: SourceState | undefined, refusal: Refusals[string] | undefined, nowMs: number): SourceRow {
  const lastOk = st?.lastOk ?? null;
  const fresh = lastOk ? nowMs - Date.parse(lastOk) <= s.maxAgeHours * 3600_000 : false;
  const status: SourceRow["status"] = refusal ? "paused" : !st?.lastTry ? "waiting" : fresh ? "reading" : "failing";
  const note = refusal ? `Paused ${refusal.at.slice(0, 10)}: ${refusal.why}. Not asked again until a person clears it.` : st?.note ?? "Not read yet.";
  return { id: s.id, name: s.name, host: s.host, lane: s.lane, lastRead: st?.lastTry ?? null, lastOk, perDay: perDay(st, nowMs), status, note, terms: s.terms };
}

/** Chart flags for one asset: one per day, the kinds seen that day. Pure. */
export function chartFlags(items: ReadonlyArray<Pick<StreamItem, "at" | "kinds" | "title">>): Array<{ t: number; text: string }> {
  const byDay = new Map<number, { kinds: Set<EventKind>; n: number; first: string }>();
  for (const i of items) {
    if (!i.kinds.length) continue;
    const t = Date.parse(i.at);
    if (!Number.isFinite(t)) continue;
    const day = Date.UTC(new Date(t).getUTCFullYear(), new Date(t).getUTCMonth(), new Date(t).getUTCDate());
    const cur = byDay.get(day) ?? { kinds: new Set<EventKind>(), n: 0, first: i.title };
    i.kinds.forEach((k) => cur.kinds.add(k));
    cur.n++;
    byDay.set(day, cur);
  }
  return [...byDay.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([t, v]) => ({ t, text: `News: ${[...v.kinds].map((k) => EVENT_WORD[k]).join(", ")} (${v.n} item${v.n === 1 ? "" : "s"}; first: ${v.first.slice(0, 90)})` }));
}

// ------------------------------------------------------------------ the seams other builders read

/**
 * For the sentiment builder's headline tone and attention code (owned there, not here): the stored headlines for a
 * symbol, newest first, and the count per New York day. news-pipeline.server.ts fills these from the store.
 */
export type ToneSeamItem = { title: string; snippet: string; at: string; source: string; lane: NewsLane; confidence: Confidence };
export type DailyNewsCount = { day: string; items: number; stories: number };

/** For catalysts: recent event-kind items for a symbol (past events, not upcoming dates, so not a CatalystKind yet). */
export type RecentNewsEvent = { symbol: string; kind: EventKind; at: string; title: string; url: string; source: string; confidence: Confidence };
