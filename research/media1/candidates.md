# media1: new media source candidates, ranked (2026-12-21)

Owner, 2026-12-21: "Can we go search for any new media sources as well". Ranked by value to a tab first, then by how
clean the terms are. Earlier verdicts (media5, media6, media7, betsmedia 1 to 4, sources2 to 5, NEWS_REFUSED,
BET_NEWS_NOT_ADDED, refused-hosts.ts) were not re-asked; the refused-host list in RELAUNCH-COMMON.md was not contacted
by any route. How each host was checked is in audit.md.

## Build now (keyless, terms clear) — built

| Rank | Source | Host | Tab it feeds | Terms | Overlap |
|---|---|---|---|---|---|
| 1 | Pew Research Center | www.pewresearch.org | Bets: event cards (Politics, Economy, Culture), "What the media is saying" | Its terms license content obtained "through widgets, RSS feeds, APIs or other similar means" with Pew's notices kept and "proper attribution to the Center"; forbid reproducing content "in principal part" (headline, outlet, time and link only) | none: no Pew feed was read |

## Built, off until the owner names it in BET_NEWS_ON (terms not clear enough to switch on)

| Rank | Source | Host | Tab it would feed | Why off |
|---|---|---|---|---|
| 1 | Emerson College Polling releases | emersoncollegepolling.com | Bets: approval, primary and Senate/governor race cards; the poll's figure is in the headline ("President Trump Ends Year with 35% Job Approval") | Highest value of the pass, but no terms-of-use page exists (/terms-of-use answered 404); robots.txt allows every path |
| 2 | Ballotpedia News | news.ballotpedia.org | Bets: elections, ballot measures, court maps | Its republication guidelines allow republishing under Creative Commons with credit, but also say "Don't scrape the website"; whether a feed reader listing headlines counts is the owner's call |

## Owner key needed (not built, no account made)

| Source | Env var | What it would add | Open question |
|---|---|---|---|
| Marketaux | MARKETAUX_API_TOKEN | Ticker-tagged news for stock and coin pages | Terms page not found at /terms; the free-tier size (about 100 requests a day) is from general knowledge, not a page read |

## Rejected

| Source | Host | Reason |
|---|---|---|
| Sabato's Crystal Ball | centerforpolitics.org | robots.txt answered 403 with a bot check; host added to refused-hosts.ts (builder machine) |
| Kraken blog: asset listings | blog.kraken.com | Feed answers (one post per new coin), but Kraken's terms (they bind every site visitor) forbid bots, scraping and making content available to third parties |
| Finnhub company news | finnhub.io | Key already saved, but every plan is personal use and redistributing data or derived results is forbidden |
| Silver Bulletin; Polymarket's newsletter | www.natesilver.net; news.polymarket.com | Substack's acceptable use policy forbids crawling or scraping any part of Substack by automated means (Silver Bulletin's robots.txt also blocks AI crawlers by name) |
| Marist Poll | maristpoll.marist.edu | The feed carries a monthly history column, not poll releases |
| Split Ticket | split-ticket.org | Newest item 2025-10-20 |
| Calculated Risk | www.calculatedriskblog.com | Feed redirects to feedburner; the newest post (2026-01-12) is the blog's last |
| 270toWin news | www.270towin.com | Guessed feed address 404; not searched further |
| OPEC press releases | www.opec.org | No feed offered (search: only third-party feed builders); not contacted |
| USDA press releases | www.usda.gov | usda.gov refused the site's read on 2026-12-06 (403, commodities.tsx); not contacted |
| European Commission competition news | competition-policy.ec.europa.eu | No feed address confirmed by search; not contacted |
| MLB Trade Rumors, Pro Football Rumors, Hoops Rumors | www.mlbtraderumors.com and sister sites | Already in BET_NEWS_NOT_ADDED (betsmedia4: no terms page); the feed was read once more here by mistake before that entry was found, so no new verdict |

## Categories in the brief with nothing new

- Company press-release and IR feeds: the newsroom reader (owneryes) already reads band companies' own feeds; PR
  Newswire and Cision Canada are carried; Business Wire, Accesswire, GlobeNewswire refused.
- Regulators and central banks: Fed, ECB, BoE, BoJ, SNB, RBA, BIS, CFTC, CFPB, FDA, DOJ, EMA, UK regulators carried; Bank
  of Canada, NY Fed, Treasury hosts already have readers (one reader per host); Riksbank, FCA terms; Norges Bank, OCC no
  feed; FDIC, CPSC, NRC, NHTSA, FERC, DOL refused.
- Exchange notices: Nasdaq Trader halts already read (halts.ts); Cboe refused; NYSE has no notices feed.
- League injury feeds: nflverse and MySportsFeeds injuries carried; ESPN, cdn.nba.com refused; MLB.com terms.
- Open news APIs: GNews, Guardian, NYT readers wait for keys; NewsAPI, TheNewsAPI, NewsData, Mediastack judged in
  betsmedia2; Finnhub rejected above.
