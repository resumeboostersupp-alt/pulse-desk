// The general-news sources read for the event cards (betsmedia, 2026-12-08). The terms and robots.txt of each were read
// on 2026-12-09 from the builder's machine, one request each; the sentences they turn on are quoted in
// research/betsmedia-sources.md. Public RSS only, one feed per host per run, a refusal pauses the host until a person
// clears it. Headline, outlet, time and link are kept; nothing else.
//
// `on: false` sources are built but NOT read: their terms could not be read from here, or allow a feed reader to show
// headlines but restrict other use, so switching them on is an owner step. The owner switches one on by adding its id to
// the BET_NEWS_ON environment variable (comma separated); nothing in the code or a page can.
//
// The company, crypto and regulator headlines the site already stores (news_items: Benzinga, CoinDesk, The Block,
// Decrypt, Nasdaq.com, the CNBC earnings feed, FDA, Justice Department, Federal Register, ECB, NASA) are read by the
// matcher as they are; this list only adds what those feeds lack.

export type BetNewsSource = {
  id: string;
  outlet: string;
  host: string;
  url: string;
  /** Least minutes between two reads. */
  everyMin: number;
  on: boolean;
  /** What the terms and robots.txt said, in a sentence. */
  terms: string;
};

export const BET_NEWS_SOURCES: readonly BetNewsSource[] = [
  { id: "whitehouse", outlet: "The White House", host: "www.whitehouse.gov", url: "https://www.whitehouse.gov/news/feed/", everyMin: 60, on: true, terms: "robots.txt allows every path; a US government work. Official source for appointments, signings, vetoes and orders." },
  { id: "fed-press", outlet: "Federal Reserve", host: "www.federalreserve.gov", url: "https://www.federalreserve.gov/feeds/press_all.xml", everyMin: 120, on: false, terms: "A US government work and the feed is offered publicly; OFF because the host already has readers (the FOMC calendar and H.4.1) and the site keeps one reader per host: an owner or integrator step to route it through them." },
  { id: "npr-politics", outlet: "NPR", host: "feeds.npr.org", url: "https://feeds.npr.org/1014/rss.xml", everyMin: 60, on: false, terms: "The feed answers; NPR's terms page refused this machine (403), so the terms are unread. Off until the owner reads them." },
  { id: "politico", outlet: "Politico", host: "rss.politico.com", url: "https://rss.politico.com/politics-news.xml", everyMin: 60, on: false, terms: "The feed answers; Politico's terms page refused this machine (403), so the terms are unread. Off until the owner reads them." },
  { id: "thehill", outlet: "The Hill", host: "thehill.com", url: "https://thehill.com/homenews/feed/", everyMin: 60, on: false, terms: "robots.txt allows the feed for an ordinary reader but names news aggregators and AI crawlers as disallowed; the terms page refused this machine (403). Off until the owner reads them." },
  { id: "yahoo-sports", outlet: "Yahoo Sports", host: "sports.yahoo.com", url: "https://sports.yahoo.com/rss/", everyMin: 60, on: false, terms: "Yahoo's terms allow showing a Yahoo RSS feed's content unmodified with attribution and a link, and separately forbid collecting data by automated means without permission. Off: the owner decides whether a headline reader falls under the first sentence." },
  { id: "variety", outlet: "Variety", host: "variety.com", url: "https://variety.com/feed/", everyMin: 120, on: false, terms: "PMC's terms offer the feeds to visitors who use feed aggregators, headline and link unmodified, for personal non-commercial use, and forbid tools that aggregate or analyse the services. Off: owner decision." },
  { id: "deadline", outlet: "Deadline", host: "deadline.com", url: "https://deadline.com/feed/", everyMin: 120, on: false, terms: "PMC's terms (as Variety). Off: owner decision." },
  { id: "thr", outlet: "The Hollywood Reporter", host: "www.hollywoodreporter.com", url: "https://www.hollywoodreporter.com/feed/", everyMin: 120, on: false, terms: "PMC's terms (as Variety). Off: owner decision." },
];

/** Named in the brief and NOT given a reader, with the reason (read 2026-12-09). Shown in research/betsmedia-sources.md. */
export const BET_NEWS_NOT_ADDED: ReadonlyArray<{ name: string; host: string; status: "refused" | "robots" | "terms" | "not found" | "existing reader" | "key"; why: string }> = [
  { name: "Associated Press", host: "apnews.com", status: "refused", why: "The feed address answered 403 to this machine. Not retried, by any route." },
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
  { name: "Alpaca news", host: "data.alpaca.markets", status: "key", why: "Needs the owner's key and its news terms read; no reader is built for it here (media3 brief)." },
  { name: "GDELT, reddit, Wikimedia, GlobeNewswire's site, Bluesky search, Google Trends, ESPN, Metaculus, RealClearPolling", host: "-", status: "refused", why: "Refused hosts: never contacted by any route." },
  { name: "Google News search", host: "news.google.com", status: "refused", why: "Paused after a 429 until 2026-12-15; the event cards never use it, and the question page's old search box is replaced by the stored reading." },
];

/** The sources switched on: the list's own `on`, plus ids the owner named in BET_NEWS_ON. */
export function enabledSources(env: string | undefined): BetNewsSource[] {
  const extra = new Set(String(env ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean));
  return BET_NEWS_SOURCES.filter((s) => s.on || extra.has(s.id));
}
