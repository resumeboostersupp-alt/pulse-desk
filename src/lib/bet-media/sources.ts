// The general-news sources read for the event cards (betsmedia, 2026-12-08). The terms and robots.txt of each were read
// on 2026-12-09 from the builder's machine, one request each; the sentences they turn on are quoted in
// research/betsmedia-sources.md. Public RSS only, one feed per host per run, a refusal pauses the host until a person
// clears it. Headline, outlet, time and link are kept; nothing else.
//
// Round 2 (betsmedia2, 2026-12-09): the owner said the site is personal and non-commercial, so sources whose terms
// allow that use are read while site-terms.ts SITE_NONCOMMERCIAL holds; setting SITE_NONCOMMERCIAL=0 stops them all.
// `state: "off"` sources are built but NOT read: their terms could not be read from here, or forbid what the site
// does with a headline. The owner switches one on by adding its id to the BET_NEWS_ON environment variable (comma
// separated), or any source off with BET_NEWS_OFF; nothing in the code or a page can.
//
// The company, crypto and regulator headlines the site already stores (news_items: Benzinga, CoinDesk, The Block,
// Decrypt, Nasdaq.com, the CNBC earnings feed, FDA, Justice Department, Federal Register, ECB, NASA) are read by the
// matcher as they are; this list only adds what those feeds lack.

import { SITE_NONCOMMERCIAL } from "../site-terms.ts";

export type BetNewsSource = {
  id: string;
  outlet: string;
  host: string;
  url: string;
  /** Least minutes between two reads. */
  everyMin: number;
  /** on: read. noncommercial: read while the site is personal and non-commercial (site-terms.ts). off: built, never read until the owner names it in BET_NEWS_ON. */
  state: "on" | "noncommercial" | "off";
  /** The subjects it mostly covers, for the "sources that would cover this" line of an empty card. */
  covers: string[];
  /** An official body's own feed (always displayable: a US government work, or the body's own terms). */
  official?: true;
  /** What the terms and robots.txt said, in a sentence. */
  terms: string;
};

export const BET_NEWS_SOURCES: readonly BetNewsSource[] = [
  // ---- official, public-domain feeds (US government works; robots.txt read 2026-12-09)
  { id: "whitehouse", outlet: "The White House", host: "www.whitehouse.gov", url: "https://www.whitehouse.gov/news/feed/", everyMin: 60, state: "on", covers: ["Politics"], official: true, terms: "robots.txt allows every path; a US government work. Official source for appointments, signings, vetoes and orders." },
  { id: "fed-press", outlet: "Federal Reserve", host: "www.federalreserve.gov", url: "https://www.federalreserve.gov/feeds/press_all.xml", everyMin: 180, state: "on", covers: ["Economy"], official: true, terms: "A US government work; the host has no robots.txt (404) and offers the feed publicly. Switched on 2026-12-09: one more address on a host the site already reads, every three hours." },
  { id: "speaker", outlet: "Speaker of the House", host: "www.speaker.gov", url: "https://www.speaker.gov/feed/", everyMin: 180, state: "on", covers: ["Politics"], official: true, terms: "robots.txt allows the feed; a US government work. The Speaker's own press office: official for what the House schedules and passes, a party's statement on everything else." },
  { id: "cdc-newsroom", outlet: "CDC", host: "tools.cdc.gov", url: "https://tools.cdc.gov/api/v2/resources/media/132608.rss", everyMin: 240, state: "on", covers: ["Economy", "Other", "Culture"], official: true, terms: "robots.txt allows the syndication path; a US government work (CDC's own content-syndication feed of its newsroom). Official source for outbreak and case-count questions." },
  // ---- sources2 (2026-12-14): robots.txt and one sample read from the builder's machine, each once.
  { id: "cftc-press", outlet: "CFTC", host: "www.cftc.gov", url: "https://www.cftc.gov/RSS/RSSGP/rssgp.xml", everyMin: 240, state: "on", covers: ["Economy", "Crypto"], official: true, terms: "robots.txt allows every path for every agent (its content signal says search=yes, ai-train=no: a headline with a link is search use, nothing trains on it); a US government work. The regulator of Kalshi and of event contracts: official for prediction-market rules, crypto and swap regulation, and enforcement actions. Read every four hours." },
  // ---- a personal, non-commercial site may read these (behind the one switch)
  { id: "boe-news", outlet: "Bank of England", host: "www.bankofengland.co.uk", url: "https://www.bankofengland.co.uk/rss/news", everyMin: 240, state: "noncommercial", covers: ["Economy"], official: true, terms: "robots.txt allows the feed. Its legal page lets visitors download, display or print its material \"for personal use or internal use ... for non-commercial purposes\"; other re-use needs its permission. Behind the non-commercial switch." },
  { id: "yahoo-sports", outlet: "Yahoo Sports", host: "sports.yahoo.com", url: "https://sports.yahoo.com/rss/", everyMin: 60, state: "noncommercial", covers: ["Sports"], terms: "robots.txt allows the feed for an ordinary reader. Yahoo's terms allow showing a Yahoo RSS feed's content as provided, with attribution and a link (\"without modification\"); a separate sentence asks permission for automated collection of data. Read as a feed reader showing headline and link, behind the non-commercial switch: the owner can take it off with BET_NEWS_OFF=yahoo-sports." },
  // ---- built, not read
  // ---- betsmedia3 (2026-12-12): one robots.txt and one licence page read from the builder's machine, each once.
  { id: "globalvoices", outlet: "Global Voices", host: "globalvoices.org", url: "https://globalvoices.org/feed/", everyMin: 180, state: "noncommercial", covers: ["Politics"], terms: "robots.txt allows the feed (crawl delay 10 seconds; read at most every three hours). Its republishing page: the whole site is Creative Commons Attribution 3.0, anyone may share it \"for any purpose, even commercially\" with credit and a link. Headline, outlet name and link are shown. Read behind the non-commercial switch like the other added feeds, though its licence does not need it. World politics and elections outside the United States." },
  { id: "propublica", outlet: "ProPublica", host: "www.propublica.org", url: "https://www.propublica.org/feeds/propublica/main", everyMin: 180, state: "noncommercial", covers: ["Politics", "Economy"], terms: "robots.txt allows everything. Its \"Steal Our Stories\" page lets anyone republish articles under a Creative Commons licence, and adds \"You can't republish our material wholesale, or automatically\". A headline with a link is not a republished article, but the sentence names automatic use: The owner decided on 2026-12-14 (\"This is just for me it's not commercial. Yes to anything that adds capabilities to the platform\"): read behind the non-commercial switch, headline, outlet and link only (BET_NEWS_OFF=propublica takes it off)." },
  { id: "conversation", outlet: "The Conversation", host: "theconversation.com", url: "https://theconversation.com/us/articles.atom", everyMin: 180, state: "noncommercial", covers: ["Politics", "Economy", "Culture"], terms: "robots.txt allows the feed path. Its republishing guidelines: free to republish under Creative Commons with its page counter, \"You can't systematically republish all of our articles\", and extracts with a link back are allowed. A headline with a link is less than an extract, but every item would be listed: The owner decided on 2026-12-14 (personal, non-commercial; yes): read behind the non-commercial switch, headline, outlet and link only (BET_NEWS_OFF=conversation takes it off)." },
  // ---- owneryes (2026-12-14): the owner's yes to VOA. The feed list page and the USA feed were read once (not from the builders' Mac).
  { id: "voa-usa", outlet: "Voice of America", host: "www.voanews.com", url: "https://www.voanews.com/api/zqboml-vomx-tpeivmy", everyMin: 1440, state: "noncommercial", covers: ["Politics", "Economy"], terms: "Its terms: VOA's own text is public domain, but the site also carries AP, Reuters and AFP material that \"may not be copied, published or redistributed\", and a feed does not say which item is whose. The owner decided on 2026-12-14 (personal, non-commercial; yes): headline, outlet and link only, behind the non-commercial switch. On 2026-12-14 the USA feed's newest item was from 2025-03-15 (VOA stopped publishing), so it is read once a day and adds nothing until VOA publishes again." },
  { id: "npr-politics", outlet: "NPR", host: "feeds.npr.org", url: "https://feeds.npr.org/1014/rss.xml", everyMin: 60, state: "off", covers: ["Politics", "Economy"], terms: "The feed answers; NPR's terms page refused this machine (403), so the terms are unread. Off until the owner reads them." },
  { id: "politico", outlet: "Politico", host: "rss.politico.com", url: "https://rss.politico.com/politics-news.xml", everyMin: 60, state: "off", covers: ["Politics"], terms: "The feed answers; Politico's terms page refused this machine (403), so the terms are unread. Off until the owner reads them." },
  { id: "thehill", outlet: "The Hill", host: "thehill.com", url: "https://thehill.com/homenews/feed/", everyMin: 60, state: "off", covers: ["Politics"], terms: "robots.txt allows the feed for an ordinary reader but names news aggregators and AI crawlers as disallowed; the terms page refused this machine (403). Off until the owner reads them." },
  { id: "variety", outlet: "Variety", host: "variety.com", url: "https://variety.com/feed/", everyMin: 120, state: "off", covers: ["Culture"], terms: "PMC's terms offer the feeds to visitors who use feed aggregators, headline and link unmodified, for personal non-commercial use, and in the same terms forbid tools that aggregate or analyse the services. The site counts stories and reads their tone, which is analysis: off until the owner decides that clause." },
  { id: "deadline", outlet: "Deadline", host: "deadline.com", url: "https://deadline.com/feed/", everyMin: 120, state: "off", covers: ["Culture"], terms: "PMC's terms (as Variety). Off: owner decision." },
  { id: "thr", outlet: "The Hollywood Reporter", host: "www.hollywoodreporter.com", url: "https://www.hollywoodreporter.com/feed/", everyMin: 120, state: "off", covers: ["Culture"], terms: "PMC's terms (as Variety). Off: owner decision." },
  // ---- media1 (2026-12-21): robots.txt and the feed read once each from the builder's machine; terms read once (not from the Mac).
  { id: "ballotpedia-news", outlet: "Ballotpedia News", host: "news.ballotpedia.org", url: "https://news.ballotpedia.org/feed/", everyMin: 180, state: "off", covers: ["Politics"], terms: "robots.txt disallows only /wp-admin/. Its republication guidelines let stories be republished under its Creative Commons licence, credited to Ballotpedia, but also say \"Don't scrape the website\" and not to republish all articles systematically. The site would keep headline, outlet, time and link only, never a story, but whether a feed reader counts as scraping is the owner's call. Off until the owner names it in BET_NEWS_ON." },
  { id: "pew-research", outlet: "Pew Research Center", host: "www.pewresearch.org", url: "https://www.pewresearch.org/feed/", everyMin: 360, state: "noncommercial", covers: ["Politics", "Economy", "Culture"], terms: "robots.txt disallows only search paths. Its terms license use of content obtained through its RSS feeds with Pew's notices kept and proper attribution to the Center, and forbid reproducing content in principal part: headline, outlet, time and link only." },
  { id: "emerson-polls", outlet: "Emerson College Polling", host: "emersoncollegepolling.com", url: "https://emersoncollegepolling.com/feed/", everyMin: 360, state: "off", covers: ["Politics"], terms: "robots.txt allows every path (crawl delay 10 s; read at most every six hours). The feed carries the pollster's own releases with the figure in the headline (\"President Trump Ends Year with 35% Job Approval\"), but no terms of use page was found (/terms-of-use answered 404), so its terms are unread. Off until the owner names it in BET_NEWS_ON." },
];

/**
 * Readers that are not RSS feeds, with what switches each on. Listed here so the empty card and the Sources page name
 * them from one place.
 */
const ALL_SUBJECTS = ["Politics", "Economy", "Sports", "Culture", "Crypto", "Other"];
export const BET_NEWS_READERS: ReadonlyArray<{ id: string; outlet: string; host: string; needs: "noncommercial+key" | "key" | "noncommercial" | "noncommercial+date"; env: string[]; /** For "noncommercial+date": not read before this instant. */ notBefore?: string; /** Where the owner gets the key (the owner creates the account; the site never does). */ signup?: string; covers: string[]; show: boolean; terms: string }> = [
  // ---- per-question search readers with no key (betsmedia3, 2026-12-12): bet-media/search.server.ts searchEventsWide
  { id: "bing-events", outlet: "Bing News search (many outlets)", host: "www.bing.com", needs: "noncommercial", env: [], covers: ALL_SUBJECTS, show: true, terms: "Bing's public news-search feed (format=rss), which the question page has read on page views since round 1. One search per question, five a run and 400 a day counted in the database, an event again after three days (one after a 5-point price jump). A refusal holds it for 30 days. Behind the non-commercial switch." },
  { id: "hn-events", outlet: "Hacker News story search", host: "hn.algolia.com", needs: "noncommercial", env: [], covers: ["Economy", "Crypto", "Other"], show: true, terms: "The public Algolia search of Hacker News, already read by the outside readers. Technology, crypto and company questions only; a story is kept only when it links to an article, shown under that article's own site. One search a run, 40 a day." },
  { id: "google-news-events", outlet: "Google News search (many outlets)", host: "news.google.com", needs: "noncommercial+date", env: [], notBefore: "2026-12-15T00:00:00Z", covers: ALL_SUBJECTS, show: true, terms: "Paused after it answered 429: not asked before 2026-12-15. From then, one search a run and 30 a day; any refusal holds it until a person clears the hold." },
  { id: "gnews-events", outlet: "GNews search (many outlets)", host: "gnews.io", needs: "noncommercial+key", env: ["GNEWS_API_KEY", "Gnews_API_Key"], covers: ["Politics", "Economy", "Sports", "Culture", "Crypto", "Other"], show: true, terms: "Free plan: 100 requests a day, \"for personal, academic, evaluation, and other non-commercial projects\", articles 12 hours late. One search per event, at most 60 a day counted in the database, most traded events first. Behind the non-commercial switch." },
  { id: "alpaca-news", outlet: "A licensed markets news feed (Alpaca, sourced from Benzinga)", host: "data.alpaca.markets", needs: "key", env: ["ALPACA_KEY_ID", "ALPACA_SECRET_KEY", "Alpaca_Key_Marketdata", "Alpaca_secret_key"], covers: ["Economy", "Crypto"], show: false, terms: "Alpaca's terms for showing its news to the public could not be read from the builder's machine, so it is RESEARCH ONLY: its headlines are matched and counted, and no headline, outlet or link from it is ever shown. Showing them is an owner decision after reading the market-data agreement." },
  { id: "guardian", outlet: "The Guardian (Open Platform)", host: "content.guardianapis.com", needs: "key", env: ["GUARDIAN_API_KEY"], signup: "https://open-platform.theguardian.com/access/", covers: ["Politics", "Economy", "Sports", "Culture"], show: true, terms: "Keyed reader (outside/guardian-news.ts), searched per question from the day its key is set (bet-media/search.server.ts); its developer key is free for non-commercial use, 500 calls a day. Its rows are removed after 24 hours. The Open Platform terms' clause on text and data analysis (6g) is the owner's to read before setting the key." },
  { id: "nyt", outlet: "The New York Times (API)", host: "api.nytimes.com", needs: "key", env: ["NYT_API_KEY"], signup: "https://developer.nytimes.com/get-started", covers: ["Politics", "Economy", "Culture"], show: true, terms: "Keyed reader (outside/nyt-news.ts), searched per question from the day its key is set (bet-media/search.server.ts); its developer terms allow non-commercial use with attribution." },
];

/** Named in the brief and NOT given a reader, with the reason (read 2026-12-09). Shown in research/betsmedia-sources.md. */
export const BET_NEWS_NOT_ADDED: ReadonlyArray<{ name: string; host: string; status: "refused" | "robots" | "terms" | "not found" | "existing reader" | "key"; why: string }> = [
  { name: "Associated Press", host: "apnews.com", status: "refused", why: "The feed address answered 403 to this machine. Not retried, by any route." },
  { name: "State Department, NIH, Commerce Department press feeds", host: "www.state.gov, www.nih.gov, www.commerce.gov", status: "refused", why: "robots.txt answered 403 to the builder's machine on 2026-12-09: the feeds were not asked for." },
  { name: "Supreme Court opinions feed, EIA press feed", host: "www.supremecourt.gov, www.eia.gov", status: "robots", why: "robots.txt disallows the feed paths (/rss/ and /rss)." },
  { name: "Congress.gov \"presented to the President\" feed", host: "www.congress.gov", status: "not found", why: "Allowed and answering, but its items are bill numbers alone (\"H.R.1155\"): nothing a headline matcher can read. The keyed Congress reader already gives bill status." },
  { name: "Treasury (OFAC) feed, FEC updates, USTR and Homeland Security press feeds", host: "home.treasury.gov, www.fec.gov, ustr.gov, www.dhs.gov", status: "not found", why: "Treasury's feed is allowed but its newest item is from 2023; the FEC address answers a web page, not a feed; the USTR and DHS addresses answer 404." },
  { name: "Department of War news feed, National Weather Service headline feed", host: "www.war.gov, www.weather.gov", status: "existing reader", why: "Allowed and answering, not added: feature stories and a one-line national headline, with no open question they would answer. The contracts list and the forecasts are already read." },
  { name: "UN News", host: "news.un.org", status: "terms", why: "Its terms allow copying for personal, non-commercial use \"without any right to resell or redistribute\" or to compile: showing its headlines on a public page is redistribution. Not added." },
  { name: "Federal Register", host: "www.federalregister.gov", status: "refused", why: "Refused: not contacted by this reader. Its stored items (read on the deployed server by an earlier reader) are still matched." },
  { name: "Reuters", host: "-", status: "not found", why: "No public headline feed is offered." },
  { name: "Axios", host: "api.axios.com", status: "robots", why: "robots.txt disallows every path for every agent." },
  { name: "CNBC politics and economy feeds", host: "search.cnbc.com", status: "robots", why: "robots.txt disallows every path for every agent but Googlebot. No feed added; the two CNBC feeds the site already reads on this host are an owner decision." },
  { name: "Bureau of Economic Analysis", host: "apps.bea.gov", status: "robots", why: "robots.txt disallows every path; BEA's release calendar already comes through its own reader." },
  { name: "BBC politics, world, sport and entertainment feeds", host: "feeds.bbci.co.uk", status: "terms", why: "The BBC's terms: business use of its RSS feeds needs its permission, and metadata may not be taken from the feeds for computer analysis. The BBC Business feed the News tab already shows is an owner decision." },
  { name: "The Guardian (RSS)", host: "www.theguardian.com", status: "terms", why: "Its terms forbid automated collection and text-and-data analysis without written approval. Its keyed Open Platform reader exists and waits for a key." },
  { name: "The New York Times (RSS)", host: "rss.nytimes.com", status: "terms", why: "Its terms allow personal, non-commercial use only and forbid collecting content by automated means. Its keyed API reader exists and waits for a key." },
  { name: "The Washington Post", host: "feeds.washingtonpost.com", status: "terms", why: "The terms page did not answer from this machine, so the terms are unread." },
  { name: "CBS News", host: "www.cbsnews.com", status: "terms", why: "Paramount's terms forbid automated gathering of content and building a service on it." },
  { name: "Al Jazeera", host: "www.aljazeera.com", status: "terms", why: "Its terms forbid any automated technology reading or analysing the service." },
  { name: "MLB.com", host: "www.mlb.com", status: "terms", why: "Its terms forbid automated scripts collecting information from its sites." },
  { name: "PBS NewsHour", host: "www.pbs.org", status: "terms", why: "The terms say nothing either way about feed readers; not added without a clear yes." },
  { name: "NHL.com, ABC News, Sky Sports", host: "www.nhl.com, abcnews.go.com, www.skysports.com", status: "not found", why: "The feed address redirected or the terms page was not found; not followed." },
  { name: "MarketWatch, WSJ", host: "feeds.content.dowjones.io", status: "refused", why: "Already refused (news-pipeline.ts NEWS_REFUSED): robots.txt answered 403." },
  // ---- betsmedia3, 2026-12-12 (each host asked once for robots.txt and once for its licence or terms page)
  { name: "Stateline and the States Newsroom papers", host: "stateline.org", status: "refused", why: "robots.txt allows ordinary readers; its republishing page answered 403 to the builder's machine on 2026-12-12. Not asked again, and no feed added." },
  { name: "Sports Illustrated", host: "www.si.com", status: "not found", why: "robots.txt allows ordinary readers; the terms address answered 404 and was not searched for further, so its terms are unread. Not added." },
  { name: "Roll Call", host: "rollcall.com", status: "not found", why: "robots.txt allows ordinary readers and names AI crawlers as disallowed; the terms address answered 404, so its terms are unread. Not added." },
  { name: "People, Entertainment Weekly", host: "people.com, ew.com", status: "terms", why: "People's robots.txt allows ordinary readers and disallows a long list of named crawlers; their publisher's terms are on another host and were not read. Not added without a clear yes." },
  { name: "Billboard", host: "www.billboard.com", status: "terms", why: "A PMC title: the same terms as Variety (feeds for personal non-commercial use; tools that aggregate or analyse forbidden). No feed added; its chart pages are read for chart questions (outside/charts.ts). The same owner decision as Variety." },
  { name: "CBS Sports", host: "www.cbssports.com", status: "terms", why: "A Paramount site: the terms read for CBS News forbid automated gathering of content. No feed added; the NFL role-news reader does read its fantasy news pages." },
  { name: "The Athletic", host: "www.nytimes.com", status: "terms", why: "Part of The New York Times: its terms forbid collecting content by automated means. Not asked." },
  { name: "National Weather Service forecast discussions", host: "api.weather.gov", status: "existing reader", why: "Public domain and allowed, and the right outside source for a temperature question. Not added here: the forecasts' own reader holds this host (one reader per host), so the discussions belong in it as an official own-voice item. Proposed, not built." },
  { name: "Alpaca news", host: "data.alpaca.markets", status: "key", why: "Reader built (bet-media/alpaca-news.ts), research only: matched and counted, never shown, until the owner reads its display terms." },
  { name: "GDELT, reddit, Wikimedia, GlobeNewswire's site, Bluesky search, Google Trends, ESPN, Metaculus, RealClearPolling", host: "-", status: "refused", why: "Refused hosts: never contacted by any route." },
  // ---- betsmedia4, 2026-12-14 (each host asked once for robots.txt and at most once for its terms or feed)
  { name: "Labor Department news releases", host: "www.dol.gov", status: "refused", why: "robots.txt answered 403 to the builder's machine on 2026-12-14. Not asked again; recorded in refused-hosts.ts." },
  { name: "France 24", host: "www.france24.com", status: "terms", why: "robots.txt allows ordinary readers, but France Médias Monde's legal notice forbids collecting, storing or extracting any of the content, automatically or by hand, without authorisation. Not added." },
  { name: "Deutsche Welle", host: "rss.dw.com", status: "terms", why: "robots.txt allows ordinary readers; the terms page found answers contests and comments only, so the feeds' terms are unread. Not added without a clear yes." },
  { name: "MLB Trade Rumors, Pro Football Rumors, Hoops Rumors, Pro Hockey Rumors", host: "www.mlbtraderumors.com and its sister sites", status: "terms", why: "robots.txt allows ordinary readers (crawl delay 1 s); no terms of service page was found (only a privacy policy), so their terms are unread. Not added." },
  { name: "Census Bureau economic indicators feed", host: "www.census.gov", status: "not found", why: "Allowed (US government work) and answering, but each item's title is only the indicator's name (\"New Home Sales\"); the figure is in the item's text, which the site does not store. Not added: nothing a headline matcher can read." },
  // ---- sources2, 2026-12-14 (each host asked once for robots.txt; terms from the providers' pages as summarised by a search)
  { name: "Federal Aviation Administration newsroom", host: "www.faa.gov", status: "refused", why: "robots.txt answered 403 to the builder's machine on 2026-12-14. Not asked again; recorded in refused-hosts.ts." },
  { name: "Fox News", host: "moxie.foxnews.com", status: "robots", why: "The feed host's robots.txt disallows every path for every agent; its RSS terms also limit the headlines to personal, non-commercial use. Not added." },
  { name: "Business Wire", host: "feed.businesswire.com", status: "terms", why: "Its terms forbid using the site to store, aggregate, reproduce or distribute its information without written consent. Not asked; not added." },
  { name: "Cointelegraph", host: "cointelegraph.com", status: "terms", why: "Its terms allow quoting with attribution as fair use and say nothing about feed readers listing every headline. Not asked; not added without a clear yes." },
  { name: "Google News search", host: "news.google.com", status: "refused", why: "Paused after a 429 until 2026-12-15; the event cards never use it, and the question page's old search box is replaced by the stored reading." },
  // ---- media1, 2026-12-21 (robots.txt, then the feed, once each from the builder's machine; a refusal stopped the host)
  { name: "Sabato's Crystal Ball (UVA Center for Politics)", host: "centerforpolitics.org", status: "refused", why: "robots.txt answered 403 with a bot check (\"Just a moment...\") to the builder's machine on 2026-12-21. Not asked again; recorded in refused-hosts.ts." },
  { name: "Silver Bulletin, Polymarket's newsletter (The Oracle)", host: "www.natesilver.net, news.polymarket.com", status: "terms", why: "Both are Substack publications: robots.txt allows the feed, but Substack's acceptable use policy forbids crawling, scraping or spidering any page or portion of Substack by automated means. Not added." },
  { name: "Marist Poll", host: "maristpoll.marist.edu", status: "not found", why: "robots.txt allows (crawl delay 10 s) and the feed answers, but it carries the poll's monthly history column, not its poll releases (newest item 2026-09-14). Not added." },
  { name: "Split Ticket", host: "split-ticket.org", status: "not found", why: "robots.txt allows and the feed answers, but its newest item is from 2025-10-20 (the site moved its writing elsewhere). Not added." },
  { name: "Calculated Risk", host: "www.calculatedriskblog.com", status: "not found", why: "The blog's feed redirects to feeds.feedburner.com and its newest post (2026-01-12) is titled as the blog's last. Not added." },
  { name: "270toWin news", host: "www.270towin.com", status: "not found", why: "robots.txt read (it sets content signals as a condition of access); the guessed feed address answered 404. Not searched further." },
];

/**
 * The feeds read: those that are on, those behind the non-commercial switch while it is set, and any the owner named in
 * BET_NEWS_ON; less any named in BET_NEWS_OFF (both comma separated ids).
 */
export function enabledSources(env: string | undefined, opts: { noncommercial?: boolean; off?: string } = {}): BetNewsSource[] {
  const list = (v: string | undefined) => new Set(String(v ?? "").split(",").map((x) => x.trim().toLowerCase()).filter(Boolean));
  const extra = list(env);
  const off = list(opts.off);
  const nc = opts.noncommercial ?? SITE_NONCOMMERCIAL;
  return BET_NEWS_SOURCES.filter((x) => !off.has(x.id) && (x.state === "on" || (x.state === "noncommercial" && nc) || extra.has(x.id)));
}

/** The sources NOT read that would cover a subject, with why each is off, for the empty card. */
export function offSourcesFor(subject: string, on: ReadonlySet<string>, readersOn: ReadonlySet<string>): Array<{ name: string; why: string }> {
  const out: Array<{ name: string; why: string }> = [];
  // What the owner can switch on with a key comes first: it is the line of an empty card a person can act on.
  for (const r of BET_NEWS_READERS) if (!readersOn.has(r.id) && r.covers.includes(subject) && r.show) out.push({ name: r.outlet, why: r.needs === "noncommercial+date" ? `paused until ${String(r.notBefore ?? "").slice(0, 10)} after a refusal` : r.needs === "noncommercial" ? "off: the site is set as commercial, or the host is held after a refusal" : `waiting for a key (${r.env[0]})` });
  // The feeds held on their terms come before those held only by the non-commercial switch (owneryes: three more joined
  // the switch, and the card keeps ten lines).
  const offFirst = [...BET_NEWS_SOURCES].sort((a, b) => Number(a.state === "noncommercial") - Number(b.state === "noncommercial"));
  for (const x of offFirst) if (!on.has(x.id) && x.covers.includes(subject)) out.push({ name: x.outlet, why: x.state === "noncommercial" ? "off: the site is set as commercial" : /terms page refused|terms are unread/.test(x.terms) ? "its terms could not be read" : "owner decision on its terms" });
  const fixed: Record<string, Array<{ name: string; why: string }>> = {
    Politics: [{ name: "Associated Press", why: "refused this site" }, { name: "Reuters", why: "offers no public feed" }],
    Economy: [{ name: "Associated Press", why: "refused this site" }, { name: "Reuters", why: "offers no public feed" }],
    Sports: [{ name: "ESPN", why: "refused this site" }, { name: "league sites", why: "their terms forbid automated readers" }],
    Culture: [{ name: "Associated Press", why: "refused this site" }],
  };
  out.push(...(fixed[subject] ?? []));
  return out.slice(0, 10);
}
