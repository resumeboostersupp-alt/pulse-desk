# media5: Google News fix, new media sources, news and sentiment everywhere (2026-12-14)

Owner, verbatim, 2026-12-14: "We need to fix our Google news feed and find new media sources. We need better sentiment
media for everything and attach it to each tab bet and asset stock and commodity price".

Base: refs/remotes/origin/builder/integrator 425ca64e. Migrations 0170 (used), 0171-0174 free.

## 1. Why Google News answered 429 (found in the code; the deployed request log could not be read from here)

Four parts of the site asked news.google.com separately, each with its own refusal memory and none with a shared count:

| Caller | File | Searches | Pause rule before media5 |
|---|---|---|---|
| Question page news box | bet-media.server.ts `betMedia` | one per question opened, kept 6 h per question; the live check opens hundreds of question pages a run | none |
| NFL role news | nfl-role-news.server.ts | 96 fixed searches (3 a team), each once a day, 2 a collector run | own kv record, for good |
| Commodities supply-shock watch | supply-shock.server.ts | 16 topics, each every 6 h (up to 64 a day), 3 a run | own kv record, 7 days then retry |
| Connections check | connections.ts `google-news` | a probe every 30 min and on page views (48+ a day) | 30-min memo |
| Bet question search (events) | bet-media/search.server.ts | 1 a run, 30 a day | date pause to 2026-12-15 + holds table |

Together a few hundred searches a day, in bursts, from a hosting provider's shared addresses. The 429 came on
2026-12-08, the evening the question box was replaced by the stored reading (it had been asking on every open). The
pause until 2026-12-15 is kept: nothing in the new reader asks before that moment.

## 2. The fix (stage A, delivered)

`src/lib/outside/google-news.ts` (rules) and `google-news.server.ts` (the one reader). Every caller goes through
`googleNewsFeed(sql, caller, query, days)`:
- cache: each answer kept in `google_news_cache` (migration 0170) for 6 h and served to every caller asking the same
  search (case and spacing folded); kept 72 h as a stale copy for a caller the pause or budget holds back;
- pause: never before 2026-12-15 00:00 UTC; the first refusal (403/418/429/451, a redirect, a web page or a challenge
  where the feed was expected) pauses the host for 7 days, then 14, then 28; never shortened; host_state written too;
- budget, taken in the database BEFORE the request (api_quota): one search per 5-minute slot, 4 an hour, 48 a day
  (about a fifth of what the readers could ask before), with daily shares: bet questions 20, supply watch 14, NFL 14,
  question box 0 (cache only); a database that does not answer means no request (fails closed);
- batching: NFL now asks ONE search a team (the three topics OR-joined: 32, not 96); the supply watch was already one
  search per commodity group; the bet question search is one per story;
- the connections probe for news.google.com is gone (noProbe: one reader per host);
- answers that name a listed company or a coin are copied into news_items (source google-news, outlet kept in the
  snippet), so stock and coin pages read what a bet or commodity search found; sentiment3 weighs the real outlet;
- Data status, request budgets: "Google News search" line: paused until, used today of 48 and this hour of 4, each
  caller's share, kept searches, last answer.

## 3. Source survey (verdict per source)

Checked from the builder's machine on 2026-12-14 with one request at a time per host (robots.txt, the feed, the terms
page), User-Agent PulseDesk/1.0, stopping a host on 403/418/429/451 or a challenge. Earlier verdicts (news-pipeline.ts
NEWS_REFUSED, bet-media/sources.ts, research/sources2-candidates.md, sources4-verdicts.md) were not re-asked.

### Press-release wires
| Source | Host | Verdict | Why |
|---|---|---|---|
| PR Newswire | www.prnewswire.com | IN (existing) | news pipeline, all releases |
| Business Wire | feed.businesswire.com | REFUSED (earlier) | robots disallows /rss/; terms forbid aggregation |
| Accesswire | www.accessnewswire.com | REFUSED (earlier) | 403; robots disallows /rss |
| GlobeNewswire | - | REFUSED HOST | never contacted |
| Newsfile | www.newsfilecorp.com | NOT ADDED | answered 202 with an empty page to robots.txt, the feed and the terms (a bot wall); rules unreadable (owneryes found the same) |
| EIN Presswire | www.einpresswire.com | NOT ADDED | robots allows feeds (crawl delay 30 s) but the feed address redirects to a list page and the terms address answered 404: terms unread |
| PRWeb | www.prweb.com | NOT ADDED | robots allows; the old feed redirects to a PR Newswire-style list; terms address 404: unread |
| Company newsrooms | many | REUSE owneryes | owneryes-deals-newsrooms (newsrooms.ts, migration 0142) reads companies' own release feeds with robots first; media5 does not build a second reader; its stored leads become a source for the block when its patch lands |

### Business and markets news
| Source | Host | Verdict | Why |
|---|---|---|---|
| CNBC | search.cnbc.com | IN (existing) | two feeds; robots allows only Googlebot for other paths: no more feeds added |
| Yahoo Finance per ticker | feeds.finance.yahoo.com | IN (existing) | the sentiment card's company feed (kv sentiment-news) |
| MarketWatch / WSJ | feeds.content.dowjones.io | REFUSED (earlier) | robots 403 |
| Investing.com | www.investing.com | REFUSED (earlier) | robots 403 |
| Seeking Alpha | seekingalpha.com | NOT ADDED (earlier) | terms: personal use only, no automated collection |
| Nasdaq.com, Benzinga | - | REFUSED HOSTS | never contacted |
| Business Insider | feeds.businessinsider.com | NOT ADDED | feed answers (Atom), no robots.txt on the feed host; the publisher's terms are on another host and were not read |
| Motley Fool | www.fool.com | NOT ADDED | the feed address now redirects to a keyed feed (apikey in the address) |
| FXStreet | www.fxstreet.com | NOT ADDED (owner/person to read terms) | robots allows /rss/news and the feed answers; the terms address answered 404, so terms unread |
| OilPrice.com | oilprice.com | NOT ADDED (person to read terms) | robots allows /rss/main and the feed answers; two terms addresses 404, terms unread |
| Mining.com | www.mining.com | REFUSED | robots.txt answered 403; not asked again |

### Crypto news
| Source | Host | Verdict | Why |
|---|---|---|---|
| Decrypt, The Block | decrypt.co, www.theblock.co | IN (existing) | news pipeline |
| CoinDesk | www.coindesk.com | PAUSED (its own refusal) | left alone |
| Cointelegraph | cointelegraph.com | NOT ADDED (earlier) | terms forbid automated pipelines |
| CryptoSlate | cryptoslate.com | NOT ADDED | terms forbid scraping, crawling and bots without written permission |
| Bitcoin Magazine | bitcoinmagazine.com | NOT ADDED | the feed address redirects to an http address; the terms page is a script page with no readable terms |
| Blockworks | blockworks.co | NOT ADDED | every address redirects to blockworks.com (another host); not followed |

### Commodities and energy
| Source | Host | Verdict | Why |
|---|---|---|---|
| EIA press feed | www.eia.gov | NOT ADDED (earlier) | robots disallows /rss |
| USDA latest releases | www.usda.gov | REFUSED | the feed answered 403; not asked again |
| OPEC press room | www.opec.org | REFUSED | the feed answered 403 |
| OilPrice.com | oilprice.com | see markets | terms unread |
| Supply-shock Google searches | news.google.com | IN (through the shared reader) | 16 commodity-group searches |

### Official and agency feeds
| Source | Host | Verdict | Why |
|---|---|---|---|
| Fed, CFTC, BoE, ECB | - | IN (existing) | bet-media official feeds and the news pipeline |
| Treasury | home.treasury.gov | NOT ADDED (earlier) | feed stale since 2023 |
| BIS press releases | www.bis.org | ADD | robots allows /doclist/; feed answers; terms allow download, display and redistribution for non-commercial purposes (this site is personal, non-commercial) |
| Reserve Bank of Australia media releases | www.rba.gov.au | ADD | robots allows /rss/; feed answers; RBA material is CC BY 4.0 with attribution |
| IMF news | www.imf.org | REFUSED | the feed answered 403 |
| Bank of Canada press releases | www.bankofcanada.ca | REFUSED | feed answered, but the terms page answered 403: host stopped |

### Sports and entertainment (bet categories)
| Source | Host | Verdict | Why |
|---|---|---|---|
| Yahoo Sports | sports.yahoo.com | IN (existing) | bet-media |
| NBC Sports (ProFootballTalk) | www.nbcsports.com | NOT ADDED | robots allows (crawl delay 10 s) and the feed answers; NBCUniversal's terms page is a script page, terms unread |
| CBC Sports | www.cbc.ca | NOT ADDED | robots allows; terms on another host, unread |
| Variety, Deadline, THR, Billboard (PMC) | - | OWNER DECISION (earlier) | PMC terms: feeds for personal non-commercial use; tools that aggregate are forbidden |
| ESPN, CBS Sports, MLB | - | REFUSED / TERMS (earlier) | |

### Social
| Source | Verdict | Why |
|---|---|---|
| Stocktwits | NOT ADDED (earlier) | terms (rev. 2026-07-10) forbid automated access |
| Mastodon tags | IN (existing, counts only) | |
| Hacker News | IN (existing) | |
| reddit, Bluesky search, X | REFUSED / need accounts | never |

Net: two official sources added (BIS, RBA). Most commercial outlets either refuse automated reading in their terms or
their terms could not be read; those needing a person to read terms are FXStreet, OilPrice.com, NBC Sports,
CBC Sports, EIN Presswire (owner decision list).

## 4. News and sentiment on every page (stage C plan)

Built on the existing pipelines, no second one:
- Stocks, funds, coins, futures, currencies (market pages): sentiment3's "What people are saying" block gains a
  "News and sentiment" line: the media score now, as it stood 24 hours and 7 days ago (recomputed from the same stored
  stories with only what was stored by then), articles and distinct sources with the largest source's share, each
  headline's match rule (why it matched), and the tested-status label linked to the register.
- Commodities tab: each commodity card gets a folded "News and sentiment" section (loaded on open) with the same
  reading for its futures symbol.
- Bets: the coverage mood line (sentiment4) on every opened card and drawer gains its 24-hour and 7-day change (from
  bet_mood_marks), articles and sources; each story keeps the matcher's reason.
- Labels: "context, not tested" with links to 2026-12-12-sentiment3-media-score-forward, sentiment4-bet-leadlag and the
  new 2026-12-14-media5-lean-next-move (registered before any block or outcome existed).
- Storage: no new per-page table; the 24 h / 7 d figures are recomputed from stored stories and marks; Google answers
  are copied into news_items only when they name a listed company or coin (deduped by title cluster).

## 5. Owner decisions
- Terms a person must read before adding: FXStreet, OilPrice.com, NBC Sports (PFT), CBC Sports, EIN Presswire.
- PMC titles (Variety, Deadline, THR, Billboard) stay an owner decision (earlier).
- None needed for the Google fix.
