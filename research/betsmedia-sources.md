# Sources for "What the media is saying" on the bet cards (betsmedia, 2026-12-08)

Read from the builder's machine on 2026-12-09 (UTC), one request each, user agent `PulseDesk/1.0`: each candidate
host's `robots.txt`, one read of its public feed, and its terms page. A host that answered 403 was not asked again by
any route. Nothing was signed up for, no key was entered and no terms were accepted. Where a terms page is quoted, the
quote is a few words, enough to find the sentence; the page itself is the authority.

Rule used: a source is switched ON only when (1) robots.txt allows the feed path for an ordinary agent, (2) its terms
were read and allow an automated reader to show its headlines with a link, and (3) no other reader on the site already
asks that host. Everything else is OFF (built, never read) or not built. The owner switches an OFF source on by adding
its id to the `BET_NEWS_ON` environment variable; nothing else can.

What is kept for any source: headline, outlet, time and link. No summary, no article text. No article page is fetched.

## Already stored and read by the matcher (no new request)

| Store | Sources | Used for the cards |
|---|---|---|
| `news_items`, lane markets | Benzinga, Nasdaq.com by ticker, CNBC earnings feed | yes |
| `news_items`, lane crypto | CoinDesk, The Block, Decrypt | yes |
| `news_items`, lane regulator | FDA (two feeds), Justice Department, Department of War contracts list, NASA, Federal Register, ECB | yes (official sources) |
| `news_items`, lane press | PR Newswire, GlobeNewswire | NO: a party's own release is not reporting (quality rule) |
| Yahoo company feed, News board (BBC Business, CNBC top news, Bing News search, Hacker News, GNews) | read when a page is opened, not stored | no: not stored; see owner decisions |
| Fed and BLS/BEA release calendars, NWS, league and agency feeds | figures and dates, not headlines | no |
| Question page's old Google News search | news.google.com | removed from the question page by this patch; the host is paused until 2026-12-15 and is not used |

## Added

| id | Feed | State | robots.txt | Terms |
|---|---|---|---|---|
| `whitehouse` | https://www.whitehouse.gov/news/feed/ | **ON** | `User-agent: *` with an empty `Disallow:` (two search-query patterns excluded) | A US government work; official source for appointments, signings, vetoes, orders |
| `fed-press` | https://www.federalreserve.gov/feeds/press_all.xml | OFF | no robots.txt (404) | A US government work. OFF because the host already has readers (FOMC calendar, H.4.1) and the site keeps one reader per host: integrator step |
| `npr-politics` | https://feeds.npr.org/1014/rss.xml | OFF | none on the feed host (404) | https://www.npr.org/about-npr/179876898/terms-of-use answered 403 to this machine: unread |
| `politico` | https://rss.politico.com/politics-news.xml | OFF | none on the feed host (404) | https://www.politico.com/terms-of-service answered 403: unread |
| `thehill` | https://thehill.com/homenews/feed/ | OFF | allows the feed for `*`; names NewsNow, news-please and AI crawlers as fully disallowed | https://thehill.com/terms-of-use/ answered 403: unread |
| `yahoo-sports` | https://sports.yahoo.com/rss/ | OFF | allows the feed for `*`; AI crawlers and several aggregators fully disallowed | https://legal.yahoo.com/us/en/yahoo/terms/otos/index.html : a Yahoo RSS feed may be shown as provided, with attribution and a link ("without modification"), and separately automated collection of data needs permission. Owner decides which sentence a headline reader falls under |
| `variety`, `deadline`, `thr` | https://variety.com/feed/ , https://deadline.com/feed/ , https://www.hollywoodreporter.com/feed/ | OFF | allow the feed for `*`; AI crawlers fully disallowed | https://www.pmc.com/terms-of-use : feeds of story headlines are offered to people using feed aggregators, to be shown unmodified with a working link; the same terms limit use to personal, non-commercial and forbid tools that aggregate or analyse the services. Owner decision |

## Named in the brief and NOT added

| Source | Why |
|---|---|
| Associated Press (apnews.com) | The feed address answered **403**. Refused: not retried, by any route |
| Reuters | No public headline feed offered |
| Axios (api.axios.com) | robots.txt: `User-agent: *` `Disallow: /` |
| CNBC politics and economy feeds (search.cnbc.com) | robots.txt: `User-agent: *` `Disallow: /` (only Googlebot is allowed). Not added. The site's two existing CNBC readers on this host predate this finding: owner decision |
| BEA (apps.bea.gov) | robots.txt disallows every path |
| BBC politics, world, sport, entertainment feeds | https://www.bbc.co.uk/usingthebbc/terms/can-i-use-bbc-content/ : "For business use of our RSS feeds" permission is needed, and taking metadata from the feeds for computer analysis needs permission. Not added. The BBC Business feed the News tab shows: owner decision |
| The Guardian RSS | Terms forbid any automated tool collecting or mining its content without written approval. The keyed Open Platform reader already exists and waits for a key |
| New York Times RSS | Terms: personal, non-commercial use; no collecting content by automated means. The keyed API reader exists and waits for a key |
| Washington Post | The terms page did not answer (timeout): unread |
| CBS News | Paramount's terms forbid automated gathering and building a service on the content |
| Al Jazeera | Terms forbid automated technology reading or analysing the service |
| MLB.com | Terms forbid automated scripts collecting information |
| PBS NewsHour | Terms say nothing either way about feed readers: not added without a clear yes |
| NHL.com, ABC News, Sky Sports | Feed address redirected (not followed) or the terms page was not found |
| MarketWatch, WSJ | Already refused (news-pipeline.ts) |
| Alpaca news | Needs the owner's key and its news terms: no reader built here (media3 brief) |
| GDELT, reddit, Wikimedia, GlobeNewswire's site, Bluesky search, Google Trends, ESPN, Metaculus, RealClearPolling | Refused hosts: never contacted |
| Google News search | Paused after a 429 until 2026-12-15: not contacted, not used |
| Polling and odds aggregators | Other crowds' prices are market sentiment, not media; none added here |

## Source quality tiers

The checked-in list is `src/lib/bet-media/quality.ts` `SOURCE_TIERS`, each entry with its reason. Tier 1: wire services,
outlets with their own desks and a corrections policy, the trade press of a subject, and official sources that settle a
question. Tier 2: established national, regional and specialist outlets. Tier 3: everything else, shown only when
nothing better exists and labelled. Excluded: stock-pick and content mills, betting-affiliate and tipster sites,
press-release wires, social-feed desks. The tiers are about reliability of reporting, never political lean; nothing
ranks by lean.

## A language-model summary of the articles (owner step; not built)

Design: once per event per day, only for events with at least three shown stories, send the shown HEADLINES (not
article text, which the site never holds) with the event title and ask for two neutral sentences and one "what would
change this" line; store it beside the reading with the model and prompt version; label it "written by a language
model from the headlines above". Cost at the counts measured on 2026-12-09 (about 140 events with coverage, about 250
input and 80 output tokens each): about 35,000 input and 11,000 output tokens a day, which is a few cents a day on a
small model and under a dollar a day on a large one. It needs a paid key (owner step) and a decision that headlines may
be sent to the model's provider. No call is built.

## Owner decisions

1. Switch on NPR, Politico and The Hill (read their three terms pages; this machine was refused them).
2. Yahoo Sports and the three PMC trade titles: their terms allow a feed reader to show headlines with a link; whether
   counting them and reading their tone is allowed is your call.
3. The Fed press feed through the existing Federal Reserve reader (one reader per host).
4. CNBC (robots.txt disallows every path) and BBC (business use needs permission): both are already read by the News
   board. Keep, ask permission, or drop.
5. Keys: Guardian Open Platform and New York Times API (readers exist, waiting), Alpaca news.
6. Language-model summaries (above).
7. Is the site non-commercial? Several terms above turn on it.


---

# Round 2 (betsmedia2, 2026-12-09): more lawful supply, and other crowds

Owner decision 2026-12-09, in the owner's words: "Personal non commercial". The site is a personal, non-commercial
site. `src/lib/site-terms.ts` holds the one switch (`SITE_NONCOMMERCIAL`, on unless the environment says `0`); every
source below marked "switch" is read only while it is on. Each host's `robots.txt` and one read of its feed were asked
for once from the builder's machine on 2026-12-09, user agent `PulseDesk/1.0`; a 403 was not asked again.

## News sources now

| id | Source | State | robots.txt | Terms, in a few words |
|---|---|---|---|---|
| `whitehouse` | White House news | ON | allows every path | US government work |
| `fed-press` | Federal Reserve press releases | **ON (new)** | none (404) | US government work; one more address on a host already read, every 3 hours |
| `speaker` | Speaker of the House press | **ON (new)** | allows the feed | US government work; an office-holder's own statements |
| `cdc-newsroom` | CDC newsroom (its syndication feed) | **ON (new)** | allows the path | US government work |
| `boe-news` | Bank of England news | **ON behind the switch (new)** | allows the feed | may be displayed "for personal use or internal use ... for non-commercial purposes" |
| `yahoo-sports` | Yahoo Sports | **ON behind the switch** | allows the feed | a Yahoo RSS feed may be shown as provided with attribution and a link ("without modification"); a separate sentence asks permission for automated collection. Owner can switch it off: `BET_NEWS_OFF=yahoo-sports` |
| `gnews-events` | GNews search, one per event | **ON behind the switch, needs `GNEWS_API_KEY`** | API | free plan: "personal, academic, evaluation, and other non-commercial projects"; 100 a day (the site uses at most 60, counted in the database), 12 hours late |
| `alpaca-news` | Alpaca news (Benzinga-sourced) | **RESEARCH ONLY, needs the Alpaca keys** | API | its terms for public display could not be read (three pages tried: a redirect, a 404, a marketing page): headlines are matched and counted, never shown |
| `npr-politics`, `politico`, `thehill` | NPR, Politico, The Hill | OFF | as round 1 | terms pages refused the builder's machine: unread |
| `variety`, `deadline`, `thr` | PMC trade titles | OFF | as round 1 | personal non-commercial feed display is offered, but the same terms forbid tools that "aggregate or analyse": the site counts stories and reads tone. Owner decision on that clause |
| Guardian, NYT keyed readers | | OFF until keys | API | readers exist |

## Checked and not added (round 2)

| Source | Why |
|---|---|
| State Department, NIH, Commerce press feeds | `robots.txt` answered **403** to the builder's machine: the feeds were not asked for |
| Supreme Court opinions feed, EIA press feed | `robots.txt` disallows `/rss/` and `/rss` |
| BEA feed | redirects to apps.bea.gov, whose robots.txt disallows every path (round 1) |
| Congress.gov "presented to the President" | allowed and answering, but each item is a bill number alone ("H.R.1155"): nothing a headline matcher can read |
| Treasury (OFAC) feed | allowed; its newest item is from 2023 |
| FEC updates, USTR, Homeland Security | no feed at the address tried (a web page, 404, 404) |
| Department of War news, NWS national headline | allowed; feature stories and a one-line headline that answer no open question |
| UN News | terms: personal, non-commercial copying "without any right to resell or redistribute": a public page is redistribution |
| Federal Register | refused: not contacted by this reader |
| AP, GDELT, reddit, Wikimedia, Google News (paused to 2026-12-15), ESPN, Metaculus, RealClearPolling, betfair | refused: never contacted |

## Other crowds ("What outside sources say")

| Source | What is read | How often | Terms |
|---|---|---|---|
| Manifold | three public lists of open markets (most liquid, most traded today, most popular; 1,000 each, 20+ traders kept) and the answers of a multiple-choice market whose wording already agrees with an event | each list every 6 hours; at most 4 answer reads a run | public API, play money; already an allowed host |
| PredictIt | the one all-markets feed | hourly | already read by the question page |
| The other exchange | the board's own word-for-word pairing | stored | no request |
| Stored references | bet_refs: Fed funds futures, options-implied, weather models, bookmakers' lines | stored | no request |

Not read as crowds: Metaculus, betfair, RealClearPolling (refused); Smarkets, bookmakers' futures and specials (no
stored list to match against; the question page's live reader still asks Smarkets for one question at a time).

## Owner decisions (round 2)

1. Alpaca news: read its market-data agreement; if it allows showing headlines publicly, one flag makes them visible.
2. PMC (Variety, Deadline, THR): is counting stories and reading tone "analysing" their feed? If not, switch on.
3. NPR, Politico, The Hill: read their terms (this machine is refused them).
4. Yahoo Sports is ON under its RSS sentence; say if you read its automated-collection sentence the other way.
5. A paid news API: `research/betsmedia2-paid-news-apis.md`.
6. The three official hosts that refused the builder's machine (state.gov, nih.gov, commerce.gov) may answer the
   deployed server; they were not tried from there.
