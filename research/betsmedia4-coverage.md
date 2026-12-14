# Bets: outside media per bet, coverage on the deployed store (betsmedia4 phase 1, 2026-12-14)

Owner, 2026-12-13: "lets make our polymarket and kalshi tabs have enough outside media per bet".

## How this was measured

Read from the deployed site (build f307ff8) on 2026-12-14 between 00:11 and 00:22 UTC: every page of the Kalshi and
Polymarket event boards, in board order, through the board's own server function, one request at a time (about 330
requests). Each card carries its STORED media reading (`bet_media`, rewritten by the bets run every 30 minutes), so the
counts below are the site's own: `n14` = stories that passed the relevance rules (matcher v3) and the quality rules,
with syndicated copies folded into one, in the last 14 days. No guess and no local re-run. Events: 3,971 (Kalshi 3,363;
Polymarket 608: the store keeps its 600 most traded events). A "news question" is one the matcher does not set aside as
not-news (3,062). Volume tiers use dollars traded a day: median $405, top 10% above $15,975. The raw pull, the analysis
script and the labelled sample are kept in ~/.config/pulse-desk/research/betsmedia4-data/ (not committed: they hold
headlines).

## 1. Coverage now

Share of events by number of good articles in 14 days:

| group | events | 0 | 1-2 | 3-5 | 6+ | >=3 share |
|---|---:|---:|---:|---:|---:|---:|
| all | 3971 | 87.6% | 8.8% | 0.7% | 3.0% | 3.6% |
| group | events | 0 | 1-2 | 3-5 | 6+ | >=3 share |
|---|---:|---:|---:|---:|---:|---:|
| kalshi | 3363 | 87.4% | 9.3% | 0.5% | 2.8% | 3.3% |
| polymarket | 608 | 88.7% | 5.9% | 1.5% | 3.9% | 5.4% |

| group | events | 0 | 1-2 | 3-5 | 6+ | >=3 share |
|---|---:|---:|---:|---:|---:|---:|
| news questions | 3062 | 83.9% | 11.4% | 0.8% | 3.9% | 4.7% |

By category (categories finer than the site's subjects: company, science/tech and world split out of Economy/Politics/Other
by title words; definitions in analyse.mjs):

| group | events | 0 | 1-2 | 3-5 | 6+ | >=3 share |
|---|---:|---:|---:|---:|---:|---:|
| company | 45 | 75.6% | 13.3% | 11.1% | 0.0% | 11.1% |
| crypto | 115 | 32.2% | 31.3% | 0.0% | 36.5% | 36.5% |
| culture | 342 | 99.7% | 0.3% | 0.0% | 0.0% | 0.0% |
| economics/rates | 471 | 97.2% | 1.7% | 0.2% | 0.8% | 1.1% |
| other | 28 | 53.6% | 46.4% | 0.0% | 0.0% | 0.0% |
| politics | 485 | 93.6% | 4.7% | 1.6% | 0.0% | 1.6% |
| science/tech | 118 | 99.2% | 0.0% | 0.8% | 0.0% | 0.8% |
| sports | 2036 | 83.6% | 12.4% | 0.5% | 3.5% | 4.0% |
| weather | 207 | 95.7% | 4.3% | 0.0% | 0.0% | 0.0% |
| world | 124 | 98.4% | 0.8% | 0.0% | 0.8% | 0.8% |

By volume tier:

| group | events | 0 | 1-2 | 3-5 | 6+ | >=3 share |
|---|---:|---:|---:|---:|---:|---:|
| 1 below median | 1985 | 90.9% | 6.4% | 0.3% | 2.4% | 2.7% |
| 2 median-p90 | 1588 | 85.9% | 9.8% | 1.0% | 3.3% | 4.3% |
| 3 top 10% | 398 | 77.9% | 16.6% | 1.3% | 4.3% | 5.5% |

By days to close:

| group | events | 0 | 1-2 | 3-5 | 6+ | >=3 share |
|---|---:|---:|---:|---:|---:|---:|
| a <=1 day | 199 | 85.4% | 9.0% | 0.5% | 5.0% | 5.5% |
| b 2-7 days | 1460 | 76.6% | 17.5% | 0.3% | 5.5% | 5.9% |
| c 8-30 days | 931 | 91.9% | 5.6% | 0.2% | 2.3% | 2.5% |
| d 31-180 days | 726 | 97.5% | 1.0% | 1.5% | 0.0% | 1.5% |
| e >180 days | 655 | 95.6% | 2.4% | 1.1% | 0.9% | 2.0% |

Above-median volume, news questions only (the target population):

| group | events | 0 | 1-2 | 3-5 | 6+ | >=3 share |
|---|---:|---:|---:|---:|---:|---:|
| company | 19 | 47.4% | 26.3% | 26.3% | 0.0% | 26.3% |
| crypto | 69 | 23.2% | 33.3% | 0.0% | 43.5% | 43.5% |
| culture | 72 | 98.6% | 1.4% | 0.0% | 0.0% | 0.0% |
| economics/rates | 152 | 94.7% | 3.3% | 0.7% | 1.3% | 2.0% |
| other | 9 | 44.4% | 55.6% | 0.0% | 0.0% | 0.0% |
| politics | 167 | 86.8% | 9.6% | 3.6% | 0.0% | 3.6% |
| science/tech | 49 | 98.0% | 0.0% | 2.0% | 0.0% | 2.0% |
| sports | 871 | 76.7% | 18.1% | 0.9% | 4.2% | 5.2% |
| weather | 117 | 94.0% | 6.0% | 0.0% | 0.0% | 0.0% |
| world | 71 | 97.2% | 1.4% | 0.0% | 1.4% | 1.4% |

Read plainly: 9 in 10 open bets show no article at all. Only crypto (37%) and company results (13%) reach three articles
on any real share of bets. Sports is the bulk (2,036 events, 51%) and has 4% with three or more. Long-dated questions
(over a month out) are almost never covered (2%), because the window is 14 days.

## 2. Why zero: what the code says

1. **The per-question search almost never runs (a bug in our own scheduling).** Of 3,971 cards, only SIX show any
   search for their question in 14 days (Bing 1, Hacker News 1, GNews 4, two of them 429). The search readers were
   built to ask 120 (Bing) + 40 (HN) + 60 (GNews) a day. Cause, in `runBetMedia` (media.server.ts): the whole bets-media
   step has 15 s; the search is given only the uncovered list that `matchBetMedia` fills when THIS run took the
   30-minute matching turn. On the other runs the list is empty, so the search says "nothing to ask this run"; on the
   turn, matching (up to 8 s) + outside readings (6 s) + feeds leave under 3.5 s, so it is skipped "out of time".
   Measured effect: 65.5% of all zero-article events (2,278) were never searched.
2. **Game profiles fall back to bare city names.** 316 of the 666 Kalshi NFL/NBA/NHL/MLB game events get a search and a
   match rule of plain cities ("new york" AND "seattle", "los angeles" AND "las vegas"): the exchange's one-letter tail
   ("Los Angeles C", "New York G") is stripped before the team table is asked, and a pair like Houston vs Chicago fits two
   leagues, so no nickname is added. 227 of those 316 have no article. The league is in the event id (KXNFLGAME,
   KXNBAGAME...), which the matcher never sees.
3. **News questions set aside as "not a news question".** 911 events (23%) get no matching at all; 309 of the 392 above
   the volume median say "the title names no subject and question": division winners, playoff qualifiers, conference
   and cup champions, season stat races, drafts, "Russia x Ukraine ceasefire by...", "AI bubble burst by...", "US
   anti-cartel operation on foreign soil", core CPI, diesel prices, Rotten Tomatoes scores. These are covered by the
   press daily; the profile simply has no kind for them.
4. **One-word queries** for awards and some generic questions ("mvp", "grammys", "person of the year").
5. **Weather and coin prices are not searched by design** (214 zero events): right for temperature buckets (no news
   answers them; the forecasts are the outside source), questionable for coins.
6. **Sources refused or paused**: Google News is paused to 2026-12-15 (not touched); GNews answered 429 on two of its
   four asks. No other reader shows a hold.

## 3. Hand-labelled: 120 zero-article bets

Sample: 90 drawn at random from zero-article events at or above the volume median, 30 from below (seed 20261214). Each
labelled by me from the title, outcomes, the query the site would build, the searches recorded and the background
headlines stored beside it. One labeller; the labels are judgements and are listed in zero-labels.json.

| True reason | n | share | mostly |
|---|---:|---:|---|
| Search never asked (step starved) | 41 | 34% | games of major leagues and big European football, rate decisions, Kash Patel, China/Taiwan, impeachment, awards |
| Profile or query built badly | 38 | 32% | NFL/NBA/NHL games with city-only names (18), division/playoff/season-stat/draft questions set aside (11), ceasefire, AI bubble, cartel op, "mvp" |
| No source covers it | 27 | 22% | challenger tennis, minor esports, low-major college games, niche data series (Panama Canal traffic, Miller Lite sales) |
| Not a news question | 12 | 10% | temperature buckets (6), view counts, words said on a call, Santa |
| Relevance filter dropped a good stored article | 2 | 2% | "Hubbard, Cook lead Week 14 fantasy football running back rankings" on the Week 14 RB top-5 card |
| Source refused or paused | 0 | 0% | |

Above the median only (90): starved 30, built badly 26, no source 20, not news 12, filter 2.

So two thirds of the zeros are our own losses (66%: starved search plus bad profiles and queries), a fifth are genuinely
uncovered, a tenth are not news questions. The relevance filter is not the bottleneck: it drops a good stored article
rarely; the store simply does not hold one.

## 4. Target (stated before any fix)

**At least 3 good articles (relevant, quality-passing, de-duplicated, 14 days; 30 days for questions closing more than
30 days out, shown with the newest article's date) on 60% of news-question bets with volume at or above the board
median, and on 80% of those in politics, economics/rates, world and the four major US leagues plus the big European
football leagues.** Today: 4.7% overall, ~5% above median. Challenger tennis, minor esports and niche data series are
expected to stay thin and will say so plainly ("Few outside sources cover this question"). The quality bar does not
move: relevance precision stays at or above the registered 0.8 on the 300-pair set and on a new labelled set.

## 5. Plan (stage A, our own losses, in order of measured size)

1. Give the question search its own time: run it on every bets run against a stored queue of uncovered events (not only
   on the matching turn), with its own share of the step's time; allowances per reader unchanged (Bing 120/day is the
   owner's budget decision).
2. One search per story, not per event: a game's main, spread, totals and player-prop events share one search; the
   search for a person serves every question about them.
3. Game profiles from the event id's league and the subtitle's abbreviations (LAC vs LV), so the Chargers and Raiders are
   named, not "los angeles" (MATCH_VERSION 4, registered before its forward record).
4. New question kinds for season outcomes (division/conference/cup winners, playoff qualifiers, season stat races,
   draft order, awards with outcome names), geopolitical "by date" questions (ceasefire, invasion, operation) and macro
   data releases (CPI, jobs, diesel), each needing an outcome or subject named plus its own question words.
5. Longer look-back (30 days) for questions closing more than 30 days out.
6. Queries from outcome names and rule text (bet_rules) where the title is generic.
Each measured before/after on the same stored events by a coverage figure the bets run writes to its summary (kv, a few
kilobytes), plus precision on the labelled sets.

## Storage

Nothing new stored by phase 1. Stages A to C add about 2 KB to the existing summary row and one kv row of about 60 KB (the search queue, rewritten in place), and at
most one row per search in the existing bet_news_asks; no new table.

## 6. What was built (stages A to C, 2026-12-14)

| Plan item | Done | Measured |
|---|---|---|
| 1. Search every run from a queue | Yes: the matching turn writes kv `bet-media-queue` (no stories first, then fewer than three; one entry per search; at most 200 entries with four outcomes each, about 60 KB in one row rewritten every half hour); every bets run asks from it with the same readers and daily limits | Only on the deployed store: `bet-media-summary.queue` and the run log line "(from the queue of N)" |
| 2. One search per story | Partly: the queue keeps one entry per distinct query, so a game's spread, totals and player events share one search | as above |
| 3. Game profiles from the league | Yes (matcher version 4): the event id's league (KXNFL/NBA/NHL/MLB) or the title's ("Pro Football") names both teams from the exchange's own city spelling; a city shared by two teams is never a name alone | 300 live pairs: precision 0.854, the same as version 3 (0 relevant pairs dropped) |
| 4. New question kinds | Yes: season races, conflicts between named countries, named topics, US data releases (CPI and others) | new set `data/fixtures/betsmedia4-recall.json`, 79 pairs version 4 adds: 42 of the 46 it still shows are relevant (0.913); IN SAMPLE (rules adjusted on these pairs after labelling) |
| 5. 30-day look-back | Yes, for questions closing more than 30 days out; the forward record keeps counting 14 days | |
| 6. Queries from rule text | No: left for a later round | |
| Company news already stored | Yes: a question naming a listed company reads the Yahoo company-feed headlines the stock pages keep in kv (`sentiment-news:`, `cheap-growth-news:`, `explosive-news:`), last 30 days; 86 of the 3,971 open events of December 14 name one | nothing fetched or stored |
| Coverage by bucket | Yes: `bet-media-summary.coverage` (all, news questions at or above the median, by subject; about 2 KB) | the before/after figure on the deployed store |

Offline check on the same 484 headlines the deployed cards held on December 14 (no search, no new source): events with
no story 88.0% to 83.9%; 1-2 stories 8.4% to 9.0%; 3 or more 3.6% to 7.1%. The search queue is expected to do most of
the rest and can only be measured on the deployed store; the target (section 4) is not claimed as met.

Stance and the outside-evidence families keep version 3's profile: their rules were measured on it.

### New keyless sources (stage B)

Five hosts checked, one robots.txt each and at most one terms page or feed: none added. The Labor Department answered
403 (recorded in `refused-hosts.ts`, not asked again); France 24's owner forbids collecting or extracting any content;
Deutsche Welle's and the Trade Rumors sites' terms could not be found, so they are unread; the Census Bureau's indicator
feed is allowed but its titles are only indicator names. Details in `src/lib/bet-media/sources.ts` BET_NEWS_NOT_ADDED.

### Display (stage C)

Each card's media section opens with the number of good articles in its window and the newest one's day; below three
it says "Few outside sources cover this question." (plain kit: `src/lib/plain/say-b.ts` coverageWords). Each board line
carries the count as 0 / 1-2 / 3-5 / 6+ articles, and the board has a Coverage filter (fewer than three; three or more)
that reads two small fields of each stored reading, only while the filter is on.

### Owner decisions (keyed or budgeted sources; nothing is switched on)

| Source | What it costs | What it would add |
|---|---|---|
| Bing News search allowance | No key; the site's own cap of 120 searches a day (2 a run) | The largest lever for games and season races: at 120 a day the queue of about 3,000 uncovered questions takes weeks to go round. Raising it is a politeness decision toward one host, not a price |
| GNews | Free plan 100 requests a day for non-commercial use (reader built, waits for `GNEWS_API_KEY`); paid plans per gnews.io, price not read here | about 60 more question searches a day, many outlets, 12 hours late on the free plan |
| Guardian Open Platform | Free developer key (non-commercial); reader built, waits for `GUARDIAN_API_KEY` | politics, world, UK and European football |
| New York Times API | Free developer key; reader built, waits for `NYT_API_KEY` | politics, economy, culture |
| Event Registry (newsapi.ai) | Paid; price per its site, not read here; no reader built | broad world coverage with event clustering |
| Google News search | Paused until 2026-12-15 after a 429; needs an integrator check after that date, not resumed here | many outlets for every subject |
