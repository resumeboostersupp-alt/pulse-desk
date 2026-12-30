# sent1: where sentiment comes from, and three new readers

First of twenty rounds. Registered as `2026-12-30-sent1-how-a-voice-source-is-added`. Nothing here is a signal: no price was read beside any of it and it feeds no BUY. The map itself is `sources.json` (120 rows, made by `sources.mjs`).

## What we had

Read from the live site on 2026-12-30 at 23:01 UTC, over 37 days.

- **News is wide but mostly companies about themselves.** 12,614 stories: 7,087 from companies, 836 promoters, 733 officials, 3,958 media. 1,788 stocks were named in at least one story; only 931 had an independent one and 309 had three.
- **Large stocks are covered, small ones are not.** At least one independent story: 483 of 904 large, 201 of 1,063 mid-size, 119 of 1,376 small, 24 of 594 very small.
- **Speed.** PR Newswire, Benzinga, The Block and CoinDesk are read within about half an hour of their own time. Nasdaq.com's headlines come about 33 hours late. Yahoo headlines are kept for 1,817 companies, 709 read within 48 hours.
- **Quiet or stopped.** Google News is paused after a refusal, and so is the commodity shock news. CNBC earnings and the Federal Register feed stopped on 19 December. The Block's newest story is of 26 December. The football role news is late.
- **Matching a story to its subject**, measured in earlier rounds: stocks 0.97, coins 0.82, stock indexes 0.83 (11 pairs only), commodities 0.47, currencies 0.10.
- **Gauges and positions, on and fresh:** VIX family, put/call, New York Fed and Michigan surveys, crypto fear and greed, DVOL, stablecoins, CFTC positions, bitcoin fund flows, FINRA short interest and volume, coin funding.
- **People talking:** only counts under ten Mastodon tags. No words, so nothing about what was said.
- **Stored and unused:** the mood figure per story that Alpha Vantage offers (key held, never asked); CFTC history now being filled; option prices, from which a fear gauge for each stock can be worked out; the Alpaca headline archive, for research only, whose times are half-hour batches (99 in 100) and not the writer's.

### What the tests said

| Input | Answer so far |
|---|---|
| Options lean on stocks | Passed in part: one cell, 20 sessions |
| Fear gauges, history | 1 of 36 cells passed; about 0.4 expected by chance |
| Coin drivers | Passed for the size of tomorrow's range only, not direction |
| Headline scorer (media7, v4) | Passed as a reader: 0.549 against 0.496. It reads better; that is not a gain in price |
| Bitcoin fund flows | Did not pass |
| Attention on bets; bet stance and asset stance models; media6 scorer | Did not pass |
| Company news after the event (rise4, earn3, cause6) | Did not pass |
| Kalshi price in the 24 hours after a leaning story | Moved with the lean 58.7% of the time (752 stories). Descriptive only |
| Polymarket, the same | 53.9%. Descriptive only |
| CFTC hedging pressure | Void |
| Tone, coverage spikes, attention, expert blend, disagreement, bet mood | Still running; most are judged in 2027 |

## The map in short

120 sources. 19 in use, 4 added, 13 to add next, 10 need a free key, 36 need the owner's word or a terms page we could not find, 15 not allowed, 15 refused, 8 not worth it. For 55 of them the publisher's own page was read this round; the other rows say "terms not read" or rest on an earlier round's note.

The big places for stock talk are closed to us: Reddit, X, StockTwits, Bluesky, TradingView. What is open is smaller, and leans to technology companies and coins.

### Ranked list

Subjects x independent voices x speed x history, less cost. The ratings are our own judgement on a scale of 0 to 3; they order the list and prove nothing.

| Rank | Source | Score | State |
|---|---|---|---|
| 1 | YouTube titles | 96 | free key |
| 1 | European Commission surveys | 96 | add next |
| 1 | Fear gauge per stock from stored options | 96 | add next |
| 1 | Economic policy uncertainty | 96 | add next |
| 1 | Geopolitical risk | 96 | add next |
| 6 | Hacker News comments | 72 | add next |
| 6 | Alpha Vantage news mood | 72 | key held; terms unclear |
| 6 | Action Forex, Abnormal Returns, Dallas Fed surveys | 72 | terms page not found |
| 6 | Massive news | 72 | owner: licence for own use only |
| 6 | Census business outlook | 72 | add next |
| 12 | San Francisco Fed news mood | 64 | terms page not found |
| 13 | Mastodon, BIS speeches, Fed speeches | 48 | added |
| 13 | Guardian, New York Times | 48 | free key; readers built |
| | Lemmy | 36 | added |

The full order is what `node research/sent/sources.mjs` prints. We began with people and central banks although gauges score higher, because the lean asks for what is said about stocks and assets.

## What was added

Three readers, four sources. All are off. Each has a dry route that stores nothing.

| Reader | Pace | What it gives |
|---|---|---|
| Mastodon | 7 of 35 tags each half hour | posts naming a stock, coin, commodity or currency |
| Lemmy | 1 of 6 communities each half hour | the same, from comments |
| Speeches | BIS and the Federal Reserve, every six hours | title, bank and day |

- **Privacy.** No name or handle is stored. The writer is a hash whose salt changes every day; it is cleared within 47 hours, the words within 71. The cleaner runs even when the readers are off.
- **Kept:** per source, subject and hour: items, writers, links passed on, posts by programs, doubles, good and bad words.
- **Room:** about 6 MB a month by our estimate, not measured. Ceilings: 40,000 posts, 400,000 hourly rows, 20,000 speeches; a reader stops at its ceiling.

## What the first sample showed

Read on 2026-12-30: 1,506 Mastodon posts, of which 1,169 were kept (different, and of the last seven days).

| Written first | Found |
|---|---|
| Under 150 posts a day name a listed company | Not settled. #Apple alone has 150 to 245 posts a day, but many are not about the company |
| Coins get more than stocks | Wrong on this sample: 117 stock pairs against 54 coin pairs in the fresh lot. We chose the tags, so this says little about the network |
| 3 in 10 only pass on a link | Wrong: 75 of 1,169 |
| Matching right about 8 in 10 | Wrong at first: stocks 39 of 152 |
| No five minutes hold more than 20 in 100 | Right: 15. The times are the writer's own |

314 of the 1,169 came from accounts that say they are programs. They are counted apart.

### Is the post really about that stock?

An AI reader judged each pair, not a person. The headline matcher failed on posts, so it was mended once and judged on fresh pairs. The bar, set beforehand: at least 30 pairs, 80 in 100 right, low end 70.

| Subject | First lot | Fresh lot | Low end | May be shown |
|---|---|---|---|---|
| Coins | 19 of 21 | 45 of 54 | 0.73 | yes |
| Stocks | 39 of 152 | 88 of 117 (0.75) | 0.68 | no |
| Currencies | 4 of 6 | 20 of 30 | | no |
| Stock indexes | 1 of 3 | 14 of 19 | | too few |
| Commodities | 5 of 17 | 14 of 26 | | too few |
| Rates | 1 of 1 | 0 of 2 | | too few |

The fresh lot is the first 200 in the drawn order plus top-ups for the rarer kinds. The same reader wrote the mend and judged the pairs, which flatters the result. Until a kind passes, its counts are kept and shown nowhere.

**Lemmy:** 317 comments held only 4 that name a subject, so there was nothing to judge. Its clock is not settled either. The lot is ready: once 200 pairs are stored, `/api/jobs?mode=voices-lot&feed=lemmy` draws them in the registered order. The sheet has four columns: place number, subject, answer (about it / only names it / something else), reason in a few words. If four weeks do not bring 200 pairs, Lemmy should go.

**Speeches:** BIS gives a day, not a minute, and arrives one day to three weeks late. A Fed speech can appear in both feeds; the two are not yet joined.

## Rounds 2 to 9

| Round | Content |
|---|---|
| 2 People on stocks: discussion | Mend stock matching on Mastodon under a new entry and judge it on 200 new pairs. Add Hacker News comments, then Tildes. Read what is said: reason, direction, time span, how sure |
| 3 People on stocks: commentary | The commentary inside headlines we already hold (Benzinga, Nasdaq.com, Yahoo): who says what, and why. Alpha Vantage's mood figures if its terms allow. Abnormal Returns, Wolf Street, A Wealth of Common Sense, MishTalk only if a terms page is found |
| 4 People on coins | Coins from Mastodon, the one kind that passed. Ethereum Magicians. One round, not two: the coin forums forbid programs |
| 5 Commodities, currencies, rates: what is said | The central bank speeches added now, ECB texts, Liberty Street Economics. farmdoc daily, Action Forex, investingLive, Econbrowser if their terms are found |
| 6 Fear by market | A gauge per stock from stored options; economic policy uncertainty; geopolitical risk |
| 7 Talk on bets | Mastodon tags on politics and sport; Manifold comments; Polymarket comments if its terms allow. Matching a voice to a bet, on a read sample |
| 8 Surveys with their release times | European Commission, Census business outlook, Chicago Fed; Dallas, Philadelphia, Kansas City, Atlanta, Cleveland, ZEW and the San Francisco news mood if their terms are found |
| 9 Attention and keys | Whatever the owner has keyed: YouTube first, Guardian, New York Times, Podcast Index, Cloudflare Radar. App ranks, Tranco and fund flows if allowed |

This moves fear gauges (15) and surveys (13) of the first plan forward, because page views, search interest and most forums are closed to us.

## Left out as low value

- Governance forums of single coins: forbidden, and one coin each.
- Event Registry: its free requests do not renew.
- GfK: the Commission's survey covers it.
- 4chan's finance board: its two rule pages disagree, and much of it is abuse.
- Small foreign news sites: one country each, and no terms page found.

## Changelog lines

- feature: The Sentiment tab now shows where our sentiment comes from: each source, whether it is on, and when it was last read.
- data: Three new readers are built and wait to be switched on: public posts on Mastodon, comments on Lemmy, and speeches by central banks. No names are kept and the words are deleted within three days.
- data: We checked whether posts are really about the stock they seem to name. Coins passed (45 of 54). Stocks did not (88 of 117), so stock counts from posts are shown nowhere yet.
