# Bet cards: news coverage (betsmedia3 b1, 2026-12-12)

Owner, 2026-12-12: "There's no media on any of the bets and these are popular topics as they are bets. We need media
in each column man. Accurate news and media as well per topic to help us win."

## 1. Measured before this change

From the live site's own summary (kv `bet-media-summary`, 2026-12-12 21:33 UTC; 7,592 stored headlines). "Covered" =
at least one on-question story in 14 days.

| Subject  | Open events | Covered | Share |
|----------|------------:|--------:|------:|
| Politics |         573 |      21 |  3.7% |
| Sports   |       2,989 |     412 | 13.8% |
| Economy  |         651 |      18 |  2.8% |
| Culture  |         274 |       1 |  0.4% |
| Weather  |         198 |      13 |  6.6% |
| Crypto   |         120 |      74 | 61.7% |
| Other    |          33 |      13 | 39.4% |
| All      |       4,838 |     552 | 11.4% |

Why: the store is company releases, finance wires, regulators and three crypto outlets. Crypto questions are covered
because crypto outlets are read; nothing general is.

The first 96 cards of the combined board in its default order (read 22:37 UTC through the signed-in page): 23 covered,
73 not. The first fifty without coverage, with dollars traded a day in thousands (the board puts a few long-dated
events first, then orders by money; the exact most-traded-first list is written by the run from now on as
`uncoveredTop` in the summary):

2028 Republican presidential nominee (K, 54); Time's CEO of the Year 2026 (K, 1); Who will leave the Trump
administration before 2028 (K, 1); TIME's Person of the Year 2027 (K, 1); 2027 Nobel Peace Prize (K, 0); Which AI first
to 1550 on Text Arena (K, 0); Victoria parliamentary election 3rd place (K, 0); Presidential Election Winner 2028 (P,
1,560); Oklahoma St. vs Oklahoma (K, 1,176); St. John's vs Alabama (K, 929); Fed Decision in January (P, 880);
Predict.fun FDV one day after launch (P, 725); Copenhagen: Rincon vs Monday (P, 641); Florida St. vs Texas A&M (K,
613); Counter-Strike: Natus Vincere vs FURIA (P, 525); Warriors vs. Cavaliers (P, 507); Iran full airspace closure by
(P, 436); Counter-Strike: G2 vs THE ONE (P, 397); UFC 335 Oliveira vs Lopes (K, 361); Dreycopp vs Alujas (K, 354);
Austin Peay vs Stephen F. Austin (K, 342); St. John's vs Alabama point total (K, 334); Oklahoma St. vs Oklahoma point
total (K, 330); Winnipeg vs Minnesota (K, 317); Trnava 2: Wiskandt vs Maxted (P, 298); Magic vs. 76ers (P, 274); La
Paz: Da Silva vs Ambrogi (P, 273); UFC 335 Pavlovich vs Pereira (K, 271); Monastir 3: Bennani vs Carballes Baena (P,
265); Hawks vs. Trail Blazers spread (P, 249); Florida St. vs Texas A&M point total (K, 247); Austin Peay vs SFA total
(K, 246); Andrade Da Silva vs Ambrogi (K, 245); EPL 2027 Champion (P, 225); Counter-Strike: Metizport vs Infinite (P,
224); Strait of Hormuz traffic normal by December 31 (P, 224); Milwaukee vs Memphis (K, 216); Hornets vs. Wizards (P,
212); H100 rental price January 2027 (P, 210); Knicks vs. Heat (P, 200); Elon Musk tweets December 8-15 (P, 198); H100
rental price December 2026 (P, 195); South Africa vs Bangladesh T20 (P, 191); Australia vs New Zealand (K, 187); Which
math problems will AI labs announce solving (P, 187); NBA 2027 Champion (P, 182); UEFA Europa League league phase
winner (P, 180); NFC North winner (K, 180); La Paz: Cardoso Alves vs Alvarez (P, 175); UC Riverside vs California point
total (K, 171).

Read plainly: the money is in tonight's games (college basketball, NBA, NHL, tennis challengers, UFC, e-sports) and a
handful of politics and macro questions. No shared feed names a challenger tennis match; a search by name is the only
route, and for many of these there is honestly no article to find.

## 2. What b1 adds: a search for each question (`src/lib/bet-media/search.server.ts`, `searchEventsWide`)

| Reader | Host | Key | Applies to | A run / a day | State at ship |
|---|---|---|---|---|---|
| Bing News search | www.bing.com (through the site's one Bing reader, `outside/news-feeds.ts`) | none | every subject | 2 / 120 | reads |
| Hacker News stories | hn.algolia.com (through `outside/hackernews.ts`) | none | technology, crypto, company questions | 1 / 40 | reads |
| GNews (existing, unchanged) | gnews.io | GNEWS_API_KEY | every subject | 2 / 60 | reads if its key is set |
| The Guardian | content.guardianapis.com | GUARDIAN_API_KEY | all but crypto and weather | 2 / 100 | waiting for a key |
| The New York Times | api.nytimes.com | NYT_API_KEY | politics, economy, culture | 1 / 50 | waiting for a key |
| Google News search | news.google.com (through `bet-media.server.ts`) | none | every subject | 1 / 30 | paused until 2026-12-15 00:00 UTC |

Order: questions with no on-question story; a 5-point day move first, then most traded. An event is asked again by the
same reader after three days (one after a jump). Asks are counted in `bet_news_asks` (claimed before the request).
A 403, 418, 429, 451 or challenge holds that reader 30 days in kv `bet-news-search-hold`; nothing else is tried in its
place. Results go to `bet_news` lane `search` as headline, outlet, time, link, and then through the unchanged matcher:
relevance and outlet quality decide, never the fact of having been searched. Guardian rows are deleted after 24 hours.

Reach, honestly: about 120 to 160 keyless question searches a day against roughly 4,300 uncovered events. The most
traded few hundred get searched inside three days; the long tail does not. No view log is stored, so "by views" is not
possible: money and price jumps order the queue.

Not built in b1: injury and line-up items from the keyed sports readers, National Weather Service discussions on
weather cards (belongs in the forecasts' own reader for that host), raising any budget.

## 3. Keys the owner can add (free tiers; the owner creates the accounts)

- `GNEWS_API_KEY`: https://gnews.io/register
- `GUARDIAN_API_KEY`: https://open-platform.theguardian.com/access/ (read section 6(g) of its terms first: text and
  data analysis, and the 24-hour keeping limit this reader honours)
- `NYT_API_KEY`: https://developer.nytimes.com/get-started
- Alpaca news (`ALPACA_KEY_ID` and `ALPACA_SECRET_KEY`): research only, matched and counted, never shown.

## 4. Feeds held on terms, re-read against "Personal non commercial"

From the notes of the 2026-12-09 reads (the terms pages were not asked again). Question: may the site show headline,
link and date from the public RSS, for personal non-commercial use?

| Outlet | Reading | Why |
|---|---|---|
| Variety, Deadline, Hollywood Reporter (also Billboard) | Showing: permitted. What the site does with it: unclear | PMC offers the feeds for personal non-commercial use through aggregators, headline and link unmodified; the same terms forbid tools that aggregate or analyse. Matching to a question, counting and stance are analysis. |
| BBC | Forbidden as the site uses it | Personal use is not the "business use" that needs permission, but "metadata may not be taken from the feeds for computer analysis", which is what a matcher does. |
| The Guardian (RSS) | Forbidden | Automated collection and text-and-data analysis need written approval. Its keyed Open Platform is the allowed door. |
| The New York Times (RSS) | Unclear | Personal non-commercial use is allowed; collecting content by automated means is forbidden, and a server-side reader is automated. Its keyed API is the allowed door. |
| CNBC search feeds | Forbidden | robots.txt disallows every path for every agent but Googlebot; the terms do not come into it. |
| NPR, Politico, The Hill | Unread | Their terms pages refused the builder's machine on 2026-12-09. The owner can read them in a browser. |

None is switched on by this patch. `BET_NEWS_ON=variety,deadline,thr` (and so on) is the owner's switch.

## 5. Keyless candidates checked on 2026-12-12 (robots.txt once, licence or terms page once, generic client)

| Candidate | Subject | robots.txt | Terms | Result |
|---|---|---|---|---|
| Global Voices | world politics | allowed, crawl delay 10 s | CC BY 3.0, "for any purpose, even commercially" | Added, read every 3 hours |
| ProPublica | politics, economy | allowed | CC republishing; "can't republish ... wholesale, or automatically" | Built, off: owner decision |
| The Conversation | politics, economy, culture | feed path allowed | CC republishing; "can't systematically republish all" | Built, off: owner decision |
| Stateline (States Newsroom) | US state politics | allowed | page answered 403 | Stopped, recorded, not added |
| Sports Illustrated | sports | allowed | address 404 | Terms unread, not added |
| Roll Call | politics | allowed (AI crawlers disallowed) | address 404 | Terms unread, not added |
| People / Entertainment Weekly | culture | allowed for ordinary readers | on another host, unread | Not added |
| Voice of America | world | allowed | own text public domain; AP/Reuters/AFP items may not be redistributed | Not added: owner decision |
| PBS NewsHour | politics | read 12-09 | silent on feed readers | Not added without a clear yes |
| Axios | politics | disallows everything | - | No |
| Al Jazeera, CBS Sports, MLB.com, The Athletic | - | - | forbid automated readers | No |
| Yahoo Sports | sports | allowed | shown as provided | Already read |
| ESPN, AP | - | - | - | Refused hosts: never contacted |
| CoinDesk | crypto | - | - | Its hold is in the live `news-sources-refusals` record, which this builder cannot read: the reason is not known here. The pipeline holds a host after a 403/418/429/451, a redirect, or a web page where a feed was expected. |
