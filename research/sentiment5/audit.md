# sentiment5 audit: how the site obtains sentiment, scores it and uses it (2026-12-22)

Owner, 2026-12-22: "Let's upgrade our buy signals and indicators and let's upgrade how we obtain sentiment and use it on
each stock asset commodities and bets." Base: refs/remotes/origin/main 93a0cf12 (bets12 merged). No outside host was
asked by this builder. Store reads happened once, in the 18:30Z database window, through the site's read-only routes
(/api/sentiment3 parts coverage and gaps, 16 asset views, and /api/jobs?sentiment=status and media6=status). The copies
are kept outside the repo. No outcome of any test was read.

In short: the stock media score was already careful (it folds copies of a story, weighs outlets by tier, halves weight
every 7 days, caps any one outlet at 40% and never counts a story published after the decision time). Its real
weaknesses were in where its stories come from and in what the pages leave unsaid:
- the company headline feed was stale for most large stocks;
- class shares (BRK-B) matched nothing;
- no page said how old the newest story behind a score was;
- three places read a sentiment input with no stale guard.
This round fixes those, adds one front door that states the score and its as-of for every asset class, and registers
one new test.

## 1. Sources (obtain)

Coverage counts come from the 18:30Z read. "Writer" says which job keeps the copy fresh. "Page view" means the copy
is only refreshed when someone opens the page.

| Source | Host | Licence / terms (as recorded in code) | Cadence | Age at 18:30Z | Coverage | Writer | Matching |
|---|---|---|---|---|---|---|---|
| News pipeline (23 feeds: wires, regulators, agencies, Nasdaq.com by ticker, Benzinga, CNBC, crypto trade press) | each feed's own | per feed in NEWS_SOURCES; refused or unclear terms in NEWS_REFUSED | 10 min to 6 h per feed, at most 8 a run | store read 0.4 h | 10,057 stories in 37 days: 1,564 stocks tagged, 832 with an independent story, 281 with three; 30 coins | collector "news sources" | ticker tags (exchange patterns, cashtags, exact names) for stocks; coin tags; futures and FX match by name in the title |
| Yahoo per-company headlines | feeds.finance.yahoo.com | keyless RSS; a refusal stops it for good | once per session window, at most 40 reads and 20 s a run | 295 of 1,531 stored reads under 48 h; stale on AMZN, NVDA, JPM, PFE, PLTR, TSLA, XOM | stocks | collector "sentiment", but only for that session's option lists. Otherwise page view. **Fixed below.** | per-ticker feed |
| Bet event news (official feeds, outlets' RSS, Bing 400 a day, Hacker News, GNews 90 a day) | many | per source in BET_NEWS_SOURCES | 30 min to 24 h | stance scoring 0.5 h old; 28 runs a day; 4,820 pairs scored, 0 failed; 989 moods | bet questions (betsread: 18.5% of the 200 most traded events had 3+ articles) | bets step "bet media"; Actions "Bet stance scoring" | bet-media relevance v5/v6 (precision 0.915 to 0.950, betsread) |
| News tab board; a bet question's news box | BBC, CNBC search, Bing, HN | BBC an owner decision | in memory 10 min; kv 6 h | n/a | general; bets | **page view only** | text filter; readMedia |
| Fear gauges: VIX, VIX9D, VIX3M, SKEW, VVIX | query1.finance.yahoo.com | index values with attribution | 90 min | collector | market | warm "sentiment" and step "sentiment gauges" | n/a |
| OCC put/call | stored OCC file | public report | each run | collector | market | step "sentiment gauges" | n/a |
| NY Fed SCE, UMich | newyorkfed.org, sca.isr.umich.edu | royalty-free with attribution; published tables | 24 h, 12 h | collector | market | warm jobs | n/a |
| Mastodon tag counts | mastodon.social | counts only, no post text kept | 12 h per tag | collector | 7 stock tags, BTC, ETH | warm "sentiment" | fixed tag list |
| Crypto Fear and Greed; BTC fund flows (bitbo, TFTC) | api.alternative.me, bitbo.io, www.tftc.io | free API with attribution; TFTC CC BY 4.0 | 1 h; 1 h; 3 h | collector (pipeline13 moved the mood block to kept copies) | coins | warm "crypto mood", "etf flows" | n/a |
| CFTC positioning (TFF, COT) | publicreporting.cftc.gov | US government | 12 h | collector | futures, FX, BTC/ETH | steps "macro markets", "commodities" | CFTC code maps |
| Crypto funding, open interest, DVOL, options | deribit, okx, hyperliquid, bitfinex, kraken | public APIs | 10 min to 6 h | collector | coins | warm jobs | n/a |
| Per-coin trade tape and OKX history | api.exchange.coinbase.com, okx | public | 1 min, 30 min | n/a | coins | **page view only** (the hourly record writes its own copy) | n/a |
| Short interest (FINRA) | api.finra.org | refusal pause | each run | collector | stocks | step "short interest" | symbol |
| Stock option flow and skew | api.nasdaq.com | refusal stops for good | 40 chains a pass | collector, plus page view | stocks | step "options flow" | symbol |
| media6 entity features | none (computed) | n/a | daily, 13:00Z | 827 rows from 9,791 stories, 1,597 entities on 12-22 | all classes | Actions media6-features | media6/entity.ts |
| Reddit, X, StockTwits, Bluesky search, GDELT, Google Trends, AAII, CNN Fear and Greed | refused or terms disallow | n/a | n/a | n/a | n/a | not read | n/a |

### Matching precision: hand check of 100 headlines

I drew 100 headlines at random (seed 20261222, at most 7 per asset) from those the matcher marked "about" the asset
on 16 asset pages (8 stocks, 3 coins, 4 futures, 1 currency). I labelled each by hand.

| Class | About the asset | Precision |
|---|---|---|
| Stocks | 51 of 53 (misses: "Lumana ... with NVIDIA technologies"; "SpaceX could make this AI stock a winner (hint: it's not Tesla)") | 0.96 |
| Coins | 20 of 20 | 1.00 |
| Natural gas | 5 of 7 | 0.71 |
| Corn | 5 of 6 (miss: a rice import story) | 0.83 |
| Crude oil | 0 of 1 | n/a |
| **Gold** | **0 of 7**: company names that contain "Gold" (i-80 Gold, 1911 Gold, U.S. GoldMining, Gold House Labs), "Gold Star", a wine's "Double Gold", NASA's "A Gold View" | **0.00** |
| EUR/USD | 4 of 6 (misses: Euro Manganese, a property report priced in euros) | 0.67 |
| All | 85 of 100 | 0.85 |

Stocks and coins match well. Commodities and currencies do not, and gold is the worst. The commodity and currency lean
is not worded on the pages (its stance gate is closed), so the harm today is limited to the counts and the listed stories
on the commodity fold. This round does not patch the matcher. Gold failed on a 7-case sample, and the corpus-first rule
means it needs at least 300 real labelled gold, oil, gas and grain headlines first, then a registered relevance
check. Listed under "left".

### Fixed (amendment 2026-12-22-sentiment5-inputs-fresh-and-matched, committed before the code)
1. **Stale Yahoo company headlines.** After its unchanged order, the collector's Yahoo step now reads the 300 largest
   stocks whose stored read is more than a day old, oldest first. It stays inside the same caps (40 reads, 20 s, its
   window, one host, the shared refusal record). The forward record's candidates are still read first, so that record
   is unchanged. Test: sentiment.server.test.ts "the freshness tail". The run note says
   "largest-stock tail N read, M over a day old left".
2. **Unmatched class shares.** tagTickers now stores BRK.B as BRK-B, the form every reader asks for. Stored rows age
   out within 37 days. Test: news-pipeline.test.ts.
3. **Best bets' news-and-price reason was not stale-guarded.** It now treats an event's bet_media reading older than
   2 hours as no reading. Before, a stopped media step would have read as "no news" on every moved question.
   Tests: best-bets.test.ts.

Not changed, and flagged: the frozen confluence-v1 rule (evidence.ts newsFamily) judges headline freshness by the time
the feed was READ, not the newest headline's publish time. A read today of a feed whose newest story is two weeks old
counts as fresh news. The rule is registered (2026-12-12-confluence-forward), so changing it needs a new version and a
new entry. Integrator or owner item.

Undated news items: news_items.published is null when the feed's time is not believable. Readers then use the time
the site first saw the item. That time is never later than the story, so it adds no lookahead. It does start the
7-day decay late. The share of undated items per source is in the new audit route (below); it was not readable here.

## 2. The one score (score)

src/lib/sentiment5/score.ts is the single front door. It does not change the arithmetic, because running forward
records are graded on it.
- **Stocks, funds, coins, commodities, currencies** use sentiment-core/aggregate.ts through sentiment3 buildView.
  - Score: -100 to +100 = 100 x sum(w x lean) / sum(w), over stories ABOUT the asset from counted media outlets.
  - Weight w = tier (1 / 0.6 / 0.3) x 0.5^(age in days / 7). A company's own or paid release, and tier 0, never count.
  - Copies of one story are folded within 72 hours; the higher-tier copy stands.
  - One outlet group of two or more stories carries at most 40% of the weight.
  - At least 3 counted stories are needed; the window is 37 days.
  - Nothing published after the decision time counts.
  - The stance reader is rules v4.
- **Bet questions** use sentiment4/mood.ts.
  - Stance toward the outcome by rules v1.
  - Half-life is a quarter of the time to close, clamped to 6 h to 7 d.
  - Copies are folded at word-pair Jaccard >= 0.6 within 72 h.
  - At most 2 stories per outlet; tier weights 1 / 0.7 / 0.4.
  - A story counts from the first time the site saw it linked.
- **AS OF** = the publish time of the newest counted story, never the time a feed was read.
- **Stale guard:** the newest counted story older than 7 days (stocks, funds, commodities, currencies, bets) or 3 days
  (coins). A stale score is labelled stale and no lean is worded from it.
- **Evidence line**, on every surface, in ratings4's order: n counted stories, outlets, the as-of and its age, then the
  tested status with its record start, first grade and judging date. Examples:
  - "10 counted stories from 5 outlets. As of Dec 22, 12:20 UTC, ... Not tested yet: a forward record since Dec 14,
    2026 (2026-12-12-sentiment3-media-score-forward); first grades from Dec 21, 2026, judged Jun 30, 2027."
  - Bets cite 2026-12-14-sentiment4-bet-leadlag, first grades from Dec 16, 2026.

## 3. Use

| Surface | What it now shows | Lookahead | Stale check |
|---|---|---|---|
| Every market page's "What people are saying" (stocks, funds, coins, futures, FX) | the media score with its evidence line; "stale: mostly older news" in place of the lean word when stale | buildView drops stories after the view's time | new: 7 d / 3 d |
| Commodities tab fold (News and sentiment) | the same line, compact | same | same |
| Bet cards and question pages (MoodLine) | mood line, its as-of (newest counted story) and tested line; stale replaces the lean | marks join prices strictly after the mark (registered) | new: 7 d |
| Sentiment gauges (short-end fear VIX9D / VIX and the rest) | no zone, and so no "extreme fear" firing, from a newest value older than 6 days (daily), 3 (crypto) or 75 (monthly); the note says why | the history test's fear flag uses the ratio dated t (scripts/backtest-picks-models.mjs): as of t's close, no lookahead | new |
| Combined passed-signals model (Model picks, uses the fear flag) | history test only; no live implementation found | flag dated t, label after t | n/a (not live) |
| Best bets divergence | as before, but only from a bet_media reading under 2 h | price and reading from the same picks run | new: 2 h |
| Confluence-v1 news family | unchanged (frozen) | reads stored slots on or before D | freshness by read time: flagged above |
| crypto drivers model (Fear and Greed, stablecoins, funding) | unchanged | inputs on UTC day D, written D+1 | per feed (feed-cadence) |

## 4. Tests

- **Registered** (sentiment5-a.mbox, before any scorer or figure): 2026-12-22-sentiment5-btc-fund-flows-history.
  - Question: do 5-session US spot bitcoin fund flows, as a share of fund assets, rank BTC's next 5 days (primary) and
    20 days?
  - Bars: NW t >= 2.4, IC > 0 in both halves, top fifth beats all days after 0.2%, placebo <= 5% of 200 shifts, at
    least 30 non-overlapping windows. Counted in the whole-register BH family.
  - Expected answer: no edge.
- **Scored once, 2026-12-22, GitHub Actions run 51144804906 at commit 9f466306: did not pass.**
  - H5: IC 0.120, NW t 0.99 over 156 days (33 windows). Halves 0.066 and 0.183. Top fifth -0.60% after costs against
    -0.78% on all days. Placebo 12.5%. Verdict NO EDGE.
  - H20: IC 0.371, t 1.80, 11 windows. Verdict TOO FEW TO TELL.
  - Described only: flows against the PAST 5 days give IC 0.642. The flows follow the price more than they lead it.
  - Why so few rows: 345 of TFTC's 755 sessions carry no fund-asset total. Per the registration those sessions were
    skipped, not filled, so after the 250-value warm-up only 2026 remains. This is not re-run with other knobs. Any
    longer test would be a new entry, with assets taken from a source that has them.
  - The Crypto tab's flow figure (bitbo.io) now carries this verdict line.
- **Amendment:** 2026-12-22-sentiment5-inputs-fresh-and-matched (above).
- Not registered, and why:
  - de-duplicated story counts with publish times: sentiment4-asset-ic S2/S3 and media6-entity-features-forward
    already test them;
  - bet mood against price: sentiment4 bet-leadlag, bet-gap and calibration, plus bestbets-divergence;
  - crowd prices on company questions: ratings6's cell;
  - the 36 gauge cells: not re-run.
  Three slots unused on purpose.

## 5. Dry-run route (integrator, on the deployed server)

`GET /api/sentiment3?part=sources` (the public store-only route beside part=coverage and part=gaps; database window only, otherwise 409; read only; kept 10 minutes). After deploy it should
print:
- `news[]` per source, with items, stories, undated, stockTagged, coinTagged, newestPublished, newestSeen and
  lagP50Hours. Expect nasdaq-ticker about 2,265, prnewswire about 1,175 and benzinga about 491 over 37 days.
- `betNews[]` over 7 days.
- `yahoo` with stored, within24h, within48h, within7d, largest: 300 and largestWithin24h. Today about 295 of 1,531 are
  under 48 h. After a day of the tail, largestWithin24h should approach 300.
- `betMedia` (within2h near stored), `betMood`, `links7d`, `features`.
- `kept[]` with each sentiment copy's age.

## Changelog lines (integrator: English only)
- fix: Large stocks' company headlines are re-read when a day old, so a stock page's news score no longer rests on stories a week or more old.
- fix: Headlines about class shares such as Berkshire Hathaway B now reach their pages (they were stored as BRK.B and the pages ask for BRK-B).
- fix: Best bets' "price moved with no news" reason no longer fires when the site's news reading for that question is over 2 hours old.
- fix: Every news sentiment score says when its newest counted story was published, and a score whose newest story is over a week old (three days for coins) is marked stale instead of worded as a lean.
- fix: A fear gauge whose newest value is days old no longer shows a zone such as "extreme fear".
- model: The bitcoin fund-flow figures on the Crypto tab were tested once on their history: five sessions of money in did not rank bitcoin's next five days (did not pass); the tab says so.
- feature: One line beside every news score says how many stories and outlets it rests on, its as-of time and its tested status with the dates.
